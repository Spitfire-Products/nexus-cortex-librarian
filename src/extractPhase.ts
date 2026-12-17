// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The extraction phase (design 3.4): `nexus-librarian index`, `add` and `refresh` read the docx / xlsx / pdf / csv files of a corpus HERE, one at a time, with progress, a per-file time limit and a hash cache
 *  (extract/cache.ts) that makes an interrupted run resume where it stopped. A search never does this: store.ts reports those files as pending instead. The outcome of every file (ok, partial, empty,
 *  protected, failed:corrupt, ...) is recorded in the index entry and is retried only when the file or its extractor version changes. Each extracted file also gets a text copy under
 *  `<store>/<corpus-id>/mirror/` (relative path kept, `.md` appended) so the semantic search, which walks directories, can see it; the chunks point at that copy and carry the original in `loc.src`.
 *  Runs in the calling process (a child process or worker pool is a later step); the per-file limit is cooperative, see extractFile. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chunkText } from './chunk.js';
import type { CorpusConfig } from './config.js';
import { isExtractExt, resolveExtractConfig } from './extractFormats.js';
import { MAX_CANDIDATE_BYTES, isSecretLike } from './scan.js';
import { LOC_RULE_VERSION, forgetIndex, indexPath, isUnderDir, listFiles, pdfCopyDir, readIndexFile, writeIndexFile, type FileEntry } from './store.js';

export interface ExtractProgress { done: number; total: number; file: string; rel: string; status: string; cached: boolean; ms: number }
export interface ExtractPhaseOptions { /** re-extract even when the file is unchanged (the cache still answers when the bytes and the extractor are the same) */ force?: boolean; onProgress?: (p: ExtractProgress) => void; /** rewrite the index every N files (default 20) so an interrupted run keeps its progress */ flushEvery?: number; }
export interface ExtractPhaseSummary { corpus: string; /** files of an extracted type in the corpus */ total: number; /** files read in this run */ processed: number; /** files whose recorded extraction was current and not read again */ unchanged: number; /** of the processed files: served from the extraction cache */ cacheHits: number; byStatus: Record<string, number>; /** extracted text would pass the 200 MB cap: the rest was not extracted */ overCap?: string; ms: number; mirrorDir: string }

const entryBytes = (e: FileEntry): number => e.chunks.reduce((n, c) => n + c.text.length, 0);
const inside = (dir: string, p: string): boolean => { const r = path.relative(dir, p); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); };

/** <store>/<corpus-id>/mirror/<path relative to the corpus folder>.md ; a file outside every corpus folder gets a hashed name. */
export function mirrorPathFor(corpus: CorpusConfig, storeDir: string, file: string): string {
  const mirrorDir = path.join(path.dirname(indexPath(storeDir, corpus.id)), 'mirror');
  for (const root of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) {
    const rel = path.relative(root, file);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) { const out = path.join(mirrorDir, rel + '.md'); if (inside(mirrorDir, out)) return out; }
  }
  return path.join(mirrorDir, '_external', createHash('sha256').update(file).digest('hex').slice(0, 12) + '-' + path.basename(file) + '.md');
}

function writePrivate(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, data, { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

export async function extractCorpus(corpus: CorpusConfig, storeDir: string, o: ExtractPhaseOptions = {}): Promise<ExtractPhaseSummary> {
  const t0 = Date.now(); const cfg = resolveExtractConfig(corpus); const file = indexPath(storeDir, corpus.id);
  const mirrorDir = path.join(path.dirname(file), 'mirror'); const cacheDir = path.join(path.dirname(file), 'extract');
  const copies = pdfCopyDir(storeDir, corpus.id); const list = listFiles(corpus).filter((f) => !isUnderDir(copies, f)); const xs = list.filter((f) => isExtractExt(path.extname(f)));
  const empty: ExtractPhaseSummary = { corpus: corpus.id, total: xs.length, processed: 0, unchanged: 0, cacheHits: 0, byStatus: {}, ms: 0, mirrorDir };
  if (!xs.length) return { ...empty, ms: Date.now() - t0 };
  let prev = readIndexFile(file); if (prev && corpus.indexKey && prev.key !== corpus.indexKey) prev = null;
  const files: Record<string, FileEntry> = {}; const listed = new Set(list);
  for (const f of list) { const e = prev?.files[f]; if (e) files[f] = e; }   // every current entry is kept; the ones this run replaces are overwritten below
  const reg = await import('./extract/registry.js'); const { extractFile } = await import('./extract/index.js');
  let textBytes = Object.entries(files).reduce((n, [, e]) => n + entryBytes(e), 0);
  const summary: ExtractPhaseSummary = { ...empty }; const flushEvery = Math.max(1, o.flushEvery ?? 20); let sinceFlush = 0; let done = 0;
  const flush = (): void => { writeIndexFile(file, corpus, files); forgetIndex(storeDir, corpus.id); sinceFlush = 0; };
  const report = (f: string, status: string, cached: boolean, ms: number): void => { done++; o.onProgress?.({ done, total: xs.length, file: f, rel: relOf(corpus, f), status, cached, ms }); };
  for (const f of xs) {
    const t1 = Date.now(); const ext = path.extname(f).toLowerCase();
    let st: fs.Stats; try { st = fs.lstatSync(f); } catch { delete files[f]; report(f, 'vanished', false, 0); continue; }
    // secret-looking names and symbolic links are decided BEFORE the file is opened (the safe scanner already skipped them for a set-up corpus; an older hand-written corpus did not)
    if (st.isSymbolicLink() || !st.isFile() || isSecretLike(path.basename(f))) {
      const reason = st.isSymbolicLink() ? 'symbolic link; never followed' : !st.isFile() ? 'not a regular file' : 'secret-looking file name; never read';
      files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: [], status: 'skipped', reason }; summary.processed++; report(f, 'skipped', false, 0); sinceFlush++; continue;
    }
    const old = files[f]; const version = reg.extractorForExtension(ext)?.version;
    // an `unsupported` outcome can be the runtime (PDF reading on Node.js 20), not the file: it is tried again on every run (it fails fast) so a Node upgrade is picked up without --force
    if (!o.force && old && old.status && old.status !== 'unsupported' && old.mtimeMs === st.mtimeMs && old.size === st.size && (!old.extractor || old.extractor.version === version) && (old.status !== 'ok' && old.status !== 'partial' || old.locv === LOC_RULE_VERSION)) { summary.unchanged++; report(f, old.status, true, 0); continue; }
    if (!o.force && textBytes > MAX_CANDIDATE_BYTES && !old?.status) { summary.overCap = `extracted text passed ${Math.round(MAX_CANDIDATE_BYTES / 1024 / 1024)} MB; the remaining files were not extracted (narrow the folder, or confirm with force)`; break; }
    const r = await extractFile(f, cfg, cacheDir);
    let mirror: string | undefined; let chunks: FileEntry['chunks'] = [];
    if (r.markdown && r.markdown.trim()) {
      mirror = mirrorPathFor(corpus, storeDir, f);
      try { writePrivate(mirror, r.markdown); chunks = chunkText(mirror, r.markdown, '.md', undefined, { src: f }); } catch (e) { r.warnings.push('mirror write failed: ' + (e as Error).message.slice(0, 80)); mirror = undefined; }
    }
    textBytes += chunks.reduce((n, c) => n + c.text.length, 0) - (old ? entryBytes(old) : 0);
    const ps = r.pageStatus; const pages = ps ? { total: r.meta?.pages ?? ps.length, noText: ps.filter((p) => p.status === 'empty').length, ...(ps.some((p) => p.status === 'sparse') ? { sparse: ps.filter((p) => p.status === 'sparse').length } : {}), ...((r.meta?.pages ?? ps.length) > ps.length ? { cut: (r.meta?.pages ?? ps.length) - ps.length } : {}) } : undefined;
    files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks, locv: LOC_RULE_VERSION, ...(r.extractor ? { extractor: r.extractor } : {}), ...(r.sha256 ? { hash: r.sha256 } : {}), status: r.status, ...(r.reason ? { reason: r.reason } : {}), ...(mirror ? { mirror } : {}), ...(pages ? { pages } : {}), ...(r.textTruncated ? { textTruncated: true as const } : {}) };
    summary.processed++; if (r.cached) summary.cacheHits++;
    report(f, r.status, r.cached, Date.now() - t1);
    if (++sinceFlush >= flushEvery) flush();
  }
  // mirror copies of files that left the corpus (only paths this librarian wrote, recorded in the previous index)
  for (const [f, e] of Object.entries(prev?.files ?? {})) if (!listed.has(f) && e.mirror && inside(mirrorDir, e.mirror)) { try { fs.unlinkSync(e.mirror); } catch { /* already gone */ } }
  flush();
  for (const f of xs) { const s = files[f]?.status; if (s) summary.byStatus[s] = (summary.byStatus[s] ?? 0) + 1; }
  return { ...summary, ms: Date.now() - t0 };
}

function relOf(corpus: CorpusConfig, f: string): string {
  for (const r of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) { const x = path.relative(r, f); if (x && !x.startsWith('..') && !path.isAbsolute(x)) return x; }
  return path.basename(f);
}

/** One line per progress event or a short summary; shared by the CLI and the set-up summary. */
export function formatExtractSummary(s: ExtractPhaseSummary): string {
  const parts = Object.entries(s.byStatus).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`);
  return `${s.corpus}: extracted ${s.processed} of ${s.total} document files (${s.unchanged} unchanged, ${s.cacheHits} from the cache) in ${s.ms} ms${parts.length ? ` — ${parts.join(', ')}` : ''}${s.overCap ? `. ${s.overCap}` : ''}`;
}
