// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The metadata step of `nexus-librarian index`, `refresh` and `add` (and of the programmatic `refresh()`): it runs AFTER the extraction and the index build, for a library that has a `metadata` block, and reads each document's header / first page / sidecar into fields (metaRead.ts).
 *  A document is read again only when its content changed (the key of the stored reading), its sidecar data changed or the settings changed; with only the settings changed the stored text (`meta.src.json`) is read again, not the file. A search never does any of this.
 *  A library without a block is not touched except that metadata files an earlier configuration left are deleted. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { isExtractExt, resolveExtractConfig } from './extractFormats.js';
import { resolveMetadata } from './metaConfig.js';
import { interpretSources } from './metaRead.js';
import { forgetMetaView, META_FILE_VERSION, metaPath, metaSrcPath, readMetaFile, readSrcFile, writePrivateJson, type MetaDocEntry, type MetaFile, type MetaSrcEntry, type MetaSrcFile } from './metaStore.js';
import type { MetaSummary } from './metaTypes.js';
import { isSecretLike } from './scan.js';
import { indexPath, isUnderDir, listFiles, pdfCopyDir, readIndexFile } from './store.js';
import { chunkText } from './chunk.js';
import { READER_VERSION } from './metaConfig.js';

/** Counters the tests read to prove the cache works. */
export const metaPerf = { sourceReads: 0, interpretations: 0 };
const sha = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 24);
const unlinkQuiet = (f: string): void => { try { fs.unlinkSync(f); } catch { /* not there */ } };

/** Read the metadata of every document of `corpus` that needs it. Returns null when no metadata block applies (and removes what an earlier configuration stored). */
export async function metaCorpus(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o: { force?: boolean } = {}): Promise<MetaSummary | null> {
  const t0 = Date.now(); const rm = resolveMetadata(cfg, corpus); const mfile = metaPath(store, corpus.id); const sfile = metaSrcPath(store, corpus.id);
  if (!rm) { if (fs.existsSync(mfile) || fs.existsSync(sfile)) { unlinkQuiet(mfile); unlinkQuiet(sfile); forgetMetaView(store, corpus.id); } return null; }
  const { SidecarReader, readSource } = await import('./metaSource.js');
  const idx = readIndexFile(indexPath(store, corpus.id)); const files = listFiles(corpus);
  const prev = readMetaFile(mfile, corpus.id); const prevSrc = readSrcFile(sfile, corpus.id);
  const roots = [...new Set([...(corpus.root ? [corpus.root] : []), ...corpus.paths])]; const sc = new SidecarReader(roots);
  const maxBytes = resolveExtractConfig(corpus).maxFileMB * 1024 * 1024; const needSource = rm.sources.some((s) => s !== 'sidecar');
  const docs: Record<string, MetaDocEntry> = {}; const srcs: Record<string, MetaSrcEntry> = {}; let unchanged = 0; let opened = 0; let made = 0; let sinceYield = 0;
  const declared = new Set(rm.fields.map((f) => f.name.toLowerCase())); const ignored = new Set<string>(); const held = new Set<string>(); let heldObjects = false; const useSidecar = rm.sources.includes('sidecar');
  for (const f of files) {
    let st: fs.Stats; try { st = fs.lstatSync(f); } catch { continue; }
    if (st.isSymbolicLink() || !st.isFile() || isSecretLike(path.basename(f))) continue;
    const entry = idx?.files[f]; const old = prev?.docs[f]; const oldSrc = o.force ? undefined : prevSrc?.docs[f];
    // a file the index has not (re)read since it changed is left alone: the reading it had stays until `index` has read it
    if (!entry || entry.mtimeMs !== st.mtimeMs || entry.size !== st.size || entry.status === 'skipped') { if (old) docs[f] = old; if (oldSrc) srcs[f] = oldSrc; continue; }
    const key = isExtractExt(path.extname(f)) && entry.hash ? entry.hash : `${st.mtimeMs}:${st.size}`;
    const side = sc.for(f); const sig = sha([rm.sig, key, side.sig].join('|'));
    // a key that is no declared field: one that holds a list or an object can never be read as a field, so it is counted apart and nobody is told to declare it
    if (useSidecar) for (const [k, v] of Object.entries(side.obj ?? {})) if (!declared.has(k.toLowerCase())) { if (v !== null && typeof v === 'object') { held.add(k); if (!Array.isArray(v)) heldObjects = true; } else ignored.add(k); }
    if (!o.force && old && old.sig === sig) { docs[f] = old; if (oldSrc) srcs[f] = oldSrc; unchanged++; continue; }
    let src = needSource && oldSrc && oldSrc.key === key ? oldSrc.src : undefined;
    if (needSource && !src) { src = await readSource(f, rm, maxBytes); metaPerf.sourceReads++; opened++; if (++sinceYield % 10 === 0) await new Promise<void>((r) => setImmediate(r)); }
    if (needSource && src) srcs[f] = { key, src };
    const { meta, found } = interpretSources(rm, { sidecar: side.obj, ...(src?.header ? { header: src.header } : {}), ...(src?.page1 ? { page1: src.page1, page1Pdf: path.extname(f).toLowerCase() === '.pdf' } : {}) });
    metaPerf.interpretations++; made++;
    docs[f] = { key, sig, found, meta };
  }
  const undeclared = [...ignored].sort(); const lists = [...held].filter((k) => !ignored.has(k)).sort();
  const keyNotes = { ...(undeclared.length ? { undeclared } : {}), ...(lists.length ? { lists, ...(heldObjects ? { listsHoldObjects: true as const } : {}) } : {}) };
  const same = !!prev && prev.cfg === rm.sig && JSON.stringify([prev.undeclared ?? [], prev.lists ?? [], !!prev.listsHoldObjects]) === JSON.stringify([undeclared, lists, lists.length > 0 && heldObjects]) && Object.keys(prev.docs).length === Object.keys(docs).length && Object.keys(docs).every((f) => prev.docs[f] !== undefined);
  if (made > 0 || !same) {
    const file: MetaFile = { version: META_FILE_VERSION, corpus: corpus.id, builtAt: Date.now(), cfg: rm.sig, docs, ...keyNotes }; writePrivateJson(mfile, file);
    if (needSource) { const sf: MetaSrcFile = { version: META_FILE_VERSION, reader: READER_VERSION, corpus: corpus.id, docs: srcs }; writePrivateJson(sfile, sf); } else unlinkQuiet(sfile);
    forgetMetaView(store, corpus.id);
  }
  const have = files.filter((f) => docs[f]); const read = have.filter((f) => docs[f]!.found).length; const withPlaceholders = have.filter((f) => docs[f]!.meta.placeholders.length > 0).length;
  const problems = [...new Set([...rm.problems, ...sc.problems])].slice(0, 10);
  return { corpus: corpus.id, documents: files.length, read, withPlaceholders, withoutBlock: files.length - read, unchanged, opened, ...(problems.length ? { problems } : {}), ms: Date.now() - t0 };
}

/** The one line `index` and `refresh` print (and the lines for a mistake in the settings, when there is one). */
export function formatMetaSummary(s: MetaSummary): string {
  const line = `${s.corpus}: metadata read for ${s.read} of ${s.documents} documents (${s.withPlaceholders} with placeholders, ${s.withoutBlock} without a block)`;
  return s.problems?.length ? `${line}\n${s.problems.map((p) => `  metadata: ${p}`).join('\n')}` : line;
}

/** What `doctor` says about the metadata of one library: counts from the stored readings (nothing is read from a document). Undefined when no block applies. */
export interface MetaReport { documents: number; read: number; withPlaceholders: number; withoutBlock: number; /** the settings changed since the last `index` (or `index` has not run with a block yet): run `nexus-librarian index <id>` */ outOfDate?: true; /** only when not zero: files a search finds that are new or changed since the metadata was last read (a search never reads metadata): run `nexus-librarian index <id>` */ unread?: number; /** only when the last `index` saw sidecar keys that are no declared field: their names */ undeclaredKeys?: string[]; /** only when the last `index` saw undeclared sidecar keys that hold lists or objects (never read as fields): their names */ listKeys?: string[]; listKeysHoldObjects?: true; problems?: string[] }
/** The files of the stored index that a search finds and whose metadata has no reading, or one of an earlier content of the file. Nothing is opened: the index, meta.json and the file times are compared. (A sidecar that alone was edited is seen by the next `index`, not here.) */
function unreadFiles(store: string, corpus: CorpusConfig, docs: Record<string, MetaDocEntry>): number {
  let n = 0;
  for (const [f, e] of Object.entries(readIndexFile(indexPath(store, corpus.id))?.files ?? {})) {
    if (!e.chunks.length || e.status === 'skipped' || isSecretLike(path.basename(f))) continue;
    let st: fs.Stats; try { st = fs.lstatSync(f); } catch { continue; }
    if (st.isSymbolicLink() || !st.isFile()) continue;   // (the metadata step leaves these alone too)
    const extracted = isExtractExt(path.extname(f)) && !!e.hash;
    if (extracted && (st.mtimeMs !== e.mtimeMs || st.size !== e.size)) continue;   // (a search does not find a changed document until `index` has extracted it: the extraction lines say so)
    if (docs[f]?.key !== (extracted ? e.hash : `${st.mtimeMs}:${st.size}`)) n++;
  }
  return n;
}
/** Text files added since the stored index was written: the next search finds them, and their metadata is not read. Only these new files are opened. (A new document of an extracted type is not found until `index` has read it; a library with no index yet says `not indexed yet`.) */
function newFiles(store: string, corpus: CorpusConfig): number {
  const stored = readIndexFile(indexPath(store, corpus.id))?.files; if (!stored) return 0;
  const copies = pdfCopyDir(store, corpus.id); let n = 0; let files: string[]; try { files = listFiles(corpus); } catch { return 0; }
  for (const f of files) {
    const ext = path.extname(f).toLowerCase(); if (stored[f] || isExtractExt(ext) || isUnderDir(copies, f) || isSecretLike(path.basename(f))) continue;
    try { if (fs.lstatSync(f).isFile() && chunkText(f, fs.readFileSync(f, 'utf8'), ext, undefined, { hygiene: true }).length) n++; } catch { /* gone or unreadable: a search does not find it */ }
  }
  return n;
}
/** For `status`: how many files of a library a search finds without current metadata; 0 for a library without a `metadata` block. */
export function metaUnread(cfg: LibrarianConfig, corpus: CorpusConfig, store: string): number {
  return resolveMetadata(cfg, corpus) ? unreadFiles(store, corpus, readMetaFile(metaPath(store, corpus.id), corpus.id)?.docs ?? {}) + newFiles(store, corpus) : 0;
}
/** The sentence of `doctor` and `status` for such files. */
export const formatUnread = (id: string, n: number): string => `${n} ${n === 1 ? 'file is found but its metadata is' : 'files are found but their metadata is'} not read yet: run nexus-librarian index ${id}`;
export function metaReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, documents: number): MetaReport | undefined {
  const rm = resolveMetadata(cfg, corpus); if (!rm) return undefined;
  const mf = readMetaFile(metaPath(store, corpus.id), corpus.id); const e = Object.values(mf?.docs ?? {});
  const read = Math.min(documents, e.filter((x) => x.found).length); const withPlaceholders = Math.min(read, e.filter((x) => x.meta.placeholders.length > 0).length);
  const outOfDate = !mf || mf.cfg !== rm.sig; const unread = outOfDate ? 0 : unreadFiles(store, corpus, mf.docs);   // (with other settings every file is to be read again: the line above already says so)
  return { documents, read, withPlaceholders, withoutBlock: Math.max(0, documents - read), ...(outOfDate ? { outOfDate: true as const } : {}), ...(unread ? { unread } : {}), ...(mf?.undeclared?.length ? { undeclaredKeys: mf.undeclared } : {}), ...(mf?.lists?.length ? { listKeys: mf.lists, ...(mf.listsHoldObjects ? { listKeysHoldObjects: true as const } : {}) } : {}), ...(rm.problems.length ? { problems: rm.problems.slice(0, 10) } : {}) };
}
export function formatMetaReport(id: string, r: MetaReport): string {
  const lines = [`metadata: ${r.read} of ${r.documents} documents have a header block (${r.withPlaceholders} with placeholders, ${r.withoutBlock} without a block)${r.outOfDate ? `; not read with the current settings: run nexus-librarian index ${id}` : ''}`];
  if (r.unread) lines.push(formatUnread(id, r.unread));
  const keys = r.undeclaredKeys ?? [];
  if (keys.length) lines.push(`${keys.length} sidecar ${keys.length === 1 ? 'key is not declared and was' : 'keys are not declared and were'} ignored: ${keys.slice(0, 10).map((k) => k.slice(0, 40)).join(', ')}${keys.length > 10 ? `, and ${keys.length - 10} more` : ''} (declare a field under metadata.fields to read it)`);
  const lk = r.listKeys ?? []; const what = r.listKeysHoldObjects ? 'lists or objects' : 'lists';
  if (lk.length) lines.push(`${lk.length} ${lk.length === 1 ? `key holds ${r.listKeysHoldObjects ? 'a list or an object' : 'a list'} and is not read as a field` : `keys hold ${what} and are not read as fields`}: ${lk.slice(0, 10).map((k) => k.slice(0, 40)).join(', ')}${lk.length > 10 ? `, and ${lk.length - 10} more` : ''}`);
  for (const p of r.problems ?? []) lines.push(`  metadata: ${p}`);
  return lines.join('\n');
}
