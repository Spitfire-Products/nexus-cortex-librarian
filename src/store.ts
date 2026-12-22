// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Incremental corpus index: files are re-chunked only when (mtime,size) changed (or, for a corpus with an indexKey, when that key changed). Stored as JSON under <store>/<corpus-id>/index.json (nothing leaves the machine). */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chunkText, type Chunk } from './chunk.js';
import { DEFAULT_EXTENSIONS, type CorpusConfig } from './config.js';
import { formatSwitchedOff, isExtractExt, resolveExtractConfig } from './extractFormats.js';
import { frontMatterLines, isMarkdownExt, MD_HYGIENE_VERSION, mayHideTopBlock, opensWithRuleLine, showsMarkdownNoise } from './mdHygiene.js';
import { LEGACY_SETUP_EXTENSIONS, MAX_FILE_BYTES, scanDirectory } from './scan.js';

/** One file of the index. A TEXT file has only (mtimeMs, size, chunks). A file of an extracted type (docx, xlsx, pdf, csv) is written by the extraction phase (extractPhase.ts, `nexus-librarian index`), never by a search, and also records how
 *  the extraction went: `hash` = SHA-256 of the source bytes, `extractor` = who read it, `status` / `reason` = the outcome (ok, partial, empty, protected, failed:corrupt, ...), `mirror` = the text file sgrep sees, `pages` = PDF pages seen / without a text layer. */
export interface FileEntry { mtimeMs: number; size: number; chunks: Chunk[]; extractor?: { id: string; version: string }; hash?: string; status?: string; reason?: string; mirror?: string; pages?: { total: number; noText: number; sparse?: number; cut?: number }; textTruncated?: true; /** only a text file's entry: the rule version of its line ranges (CHUNK_RULE_VERSION) */ chunkv?: number; /** only a Markdown entry whose passages show a comment, an anchor or a leading `---` because it is code or not front matter: the rules of mdHygiene.ts have been applied to it */ mdv?: number; /** only a Markdown entry whose file opens with a `---` line: the MD_HYGIENE_VERSION under which its top was last cut or checked */ fmv?: number; /** only with a `pdfCopy` block: the key of the PDF copy and mapping this entry's chunks were last given their pages from (pdfCopyPhase.ts); an entry without it (or with another one) is mapped again by the next `index` */ pdfStamp?: string; /** only with an enabled `vision` block, once pages of this PDF that have no text layer were read from their pictures (pageReadPhase.ts): the key of that reading (so it is made again only when it changes), the model, how many of those pages are covered (blank pages included), the pages that hold text, and the status and reason the extraction had given, kept to put back when the reading is switched off */ pageRead?: { stamp: string; model: string; done: number; pages: number[]; plain: { status: string; reason?: string } }; /** rule version of the page / range stamping of the chunks (chunk.ts); an entry with an older one is re-chunked from the extraction cache by the next `index` run */ locv?: number; }
/** Bump when the way a chunk's location (page range, sheet range) is computed changes: 2 = pages without text no longer appear in a passage's page range (0.2.1). */
export const LOC_RULE_VERSION = 2;
/** Rule version of the line ranges of a TEXT file's chunks (chunk.ts). 2 (0.8.1): the `end` of every pack after the first in one section is its own last line (0.1 to 0.8.0 stored an `end` too large, and a `start` that missed blank lines). A text entry without this stamp, or with an older one, is re-read and re-chunked by the next build (search or `index`); nothing is deleted and no extracted file is touched. */
export const CHUNK_RULE_VERSION = 2;
/** Version 2 (0.2.0) added `extractor` and `hash` to FileEntry. A version 1 index is ignored and rebuilt; it is never an error. */
export const INDEX_VERSION = 2;
export interface IndexFile { version: 2; corpus: string; builtAt: number; files: Record<string, FileEntry>; key?: string; }
export interface CorpusIndex { corpus: CorpusConfig; chunks: Chunk[]; reused: number; reparsed: number; removed: number;
  /** files of an extracted type in the corpus, and how many of them have no up-to-date extraction yet (a search never extracts: `nexus-librarian index` does) */ extractTotal: number; pending: number;
  /** only for a library written by hand that holds a link whose real path leaves the library: the path of each such link inside the library. They are skipped, never indexed (listFilesDetailed) */ skippedLinks?: string[]; }

const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', '.cache']);

/** The real path when it can be resolved, else the lexical one. */
const realOrSelf = (p: string): string => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const within = (outer: string, inner: string): boolean => inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : outer + path.sep);

/** The files of a library and the links it does NOT follow. A library SET UP by `add` (it has a `root`) is walked by the safe scanner: no symlinks at all. A library written by hand (`paths` only) keeps following a link that stays inside its own
 *  folders, but a link whose real path leaves every folder of the library (a file or folder somewhere else on the machine) is skipped and named in `skippedLinks` (the path inside the library, `rel`), as `add` would never have followed it:
 *  the text of a file outside the library is never indexed, so it can never be searched, answered from or opened by any face (CLI, MCP, the programmatic API, HTTP). */
export function listFilesDetailed(corpus: CorpusConfig): { files: string[]; skippedLinks: string[] } {
  // A corpus SET UP by addCorpus (it has a root) is walked by the safe scanner: no symlinks, no dot-directories, no secret-looking files, git ignore rules.
  if (corpus.root) return { files: scanDirectory(corpus.root, { extensions: corpus.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: corpus.exclude ?? [], enforceCaps: false, ...(corpus.extract ? { extract: corpus.extract } : {}) }).files, skippedLinks: [] };
  const exts = new Set((corpus.extensions ?? DEFAULT_EXTENSIONS).map((e) => e.toLowerCase()));
  const excl = (corpus.exclude ?? []).map((e) => e.toLowerCase());
  const out: string[] = []; const skippedLinks: string[] = [];
  const roots = corpus.paths.map(realOrSelf);
  const walk = (p: string, base: string, ancestors: readonly string[]): void => {
    let st: fs.Stats; try { st = fs.lstatSync(p); } catch { return; }
    let real: string | undefined;
    if (st.isSymbolicLink()) {
      real = realOrSelf(p);
      if (!roots.some((r) => within(r, real!))) { skippedLinks.push(path.relative(base, p).split(path.sep).join('/') || path.basename(p)); return; }   // (a link that leaves the library)
      try { st = fs.statSync(p); } catch { return; }
    }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(path.basename(p))) return;
      const here = real ?? realOrSelf(p);
      if (ancestors.includes(here)) return;   // (a link back to a folder it is already inside: a loop)
      let names: string[] = []; try { names = fs.readdirSync(p).sort(); } catch { return; }
      for (const n of names) walk(path.join(p, n), base, [...ancestors, here]);
    } else if (st.isFile() && exts.has(path.extname(p).toLowerCase()) && (isExtractExt(path.extname(p)) ? st.size <= resolveExtractConfig(corpus).maxFileMB * 1024 * 1024 && !formatSwitchedOff(path.extname(p), corpus) : st.size <= MAX_FILE_BYTES)) {
      const low = p.toLowerCase(); if (!excl.some((e) => low.includes(path.sep + e + path.sep) || low.endsWith(path.sep + e))) out.push(p);
    }
  };
  for (const root of corpus.paths) walk(root, root, []);
  return { files: out, skippedLinks };
}
/** The one line that names the links a hand-written library does not follow (the doctor report and `index` print it). */
export function formatSkippedLinks(links: readonly string[]): string {
  const shown = links.slice(0, 5).join(', ');
  return `skipped: a link that leaves the library (${links.length}): ${shown}${links.length > 5 ? `, and ${links.length - 5} more` : ''}. A link is followed only when it points inside the library's own folders.`;
}
export function listFiles(corpus: CorpusConfig): string[] { return listFilesDetailed(corpus).files; }

export function indexPath(storeDir: string, corpusId: string): string { return path.join(storeDir, corpusId.replace(/[^A-Za-z0-9_.-]/g, '_'), 'index.json'); }
/** `<store>/<corpus-id>/pdfcopy`: the PDF copies of the library's Word files (pdfCopyPhase.ts). It is the librarian's own folder and never part of a library: a file in it is not listed, extracted or indexed (no twin hit for a Word file). */
export const pdfCopyDir = (storeDir: string, corpusId: string): string => path.join(path.dirname(indexPath(storeDir, corpusId)), 'pdfcopy');
export const isUnderDir = (dir: string, f: string): boolean => f === dir || f.startsWith(dir + path.sep);

/** Counters the tests (and `eval`) read to prove the caches work; resetCaches() clears them with the caches. */
export const perf = { indexReads: 0, indexWrites: 0, bm25Builds: 0 };
interface Cached { sig: string; index: CorpusIndex; }
const memo = new Map<string, Cached>();
/** Forget the in-memory index of one corpus (the extraction phase rewrote its index file). */
export function forgetIndex(storeDir: string, corpusId: string): void { memo.delete(indexPath(storeDir, corpusId)); }
export function resetCaches(): void { memo.clear(); perf.indexReads = 0; perf.indexWrites = 0; perf.bm25Builds = 0; }

/** The first characters of a file (enough for its first line); '' when it cannot be read. */
function headOf(file: string): string {
  try { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(64); return b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); } } catch { return ''; }
}

/** The index build as a generator: it yields after every file it had to re-chunk, so an async driver can give the event loop back (an in-process MCP server must not freeze the TUI). The sync buildIndex drives it to the end. */
/** Read the stored index; null when there is none, it is unreadable, or it is not version 2 (a version 1 index from 0.1.x is rebuilt). */
export function readIndexFile(file: string): IndexFile | null {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')) as IndexFile; return j && j.version === INDEX_VERSION && j.files && typeof j.files === 'object' ? j : null; } catch { return null; }
}
export function writeIndexFile(file: string, corpus: CorpusConfig, files: Record<string, FileEntry>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;   // (a name of its own: a search that re-chunks a text file and an `index` run may write the index at the same moment)
  try { fs.writeFileSync(tmp, JSON.stringify({ version: INDEX_VERSION, corpus: corpus.id, builtAt: Date.now(), files, ...(corpus.indexKey ? { key: corpus.indexKey } : {}) } satisfies IndexFile), { mode: 0o600 }); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

function* buildSteps(corpus: CorpusConfig, storeDir: string): Generator<void, CorpusIndex, void> {
  const file = indexPath(storeDir, corpus.id); const key = file;
  // cheap signature of the corpus: (path, mtime, size) of every file — the only per-call disk work when nothing changed
  const copies = pdfCopyDir(storeDir, corpus.id); const listed = listFilesDetailed(corpus); const list = listed.files.filter((f) => !isUnderDir(copies, f)); const stats = new Map<string, fs.Stats>();
  for (const f of list) { try { const st = corpus.root ? fs.lstatSync(f) : fs.statSync(f); if (corpus.root && !st.isFile()) continue; stats.set(f, st); } catch { /* vanished */ } }   // (a set-up corpus: a file swapped for a link after the scan is not read)
  const isX = (f: string): boolean => isExtractExt(path.extname(f)); const extractTotal = [...stats.keys()].filter(isX).length;
  const sigBase = [...stats].map(([f, st]) => `${f}|${st.mtimeMs}|${st.size}`).join('\n') + '\n#' + JSON.stringify([corpus.paths, corpus.extensions, corpus.exclude, corpus.indexKey ?? null, listed.skippedLinks]);
  // a corpus with extracted types also depends on the index file itself: `nexus-librarian index` (another process) may have rewritten it
  const ixSig = (): string => { if (!extractTotal) return ''; try { return '|ix' + fs.statSync(file).mtimeMs; } catch { return '|ix-'; } };
  const sig = sigBase + ixSig();
  const hit = memo.get(key); if (hit && hit.sig === sig) return { ...hit.index, reused: hit.index.chunks.length ? stats.size - hit.index.pending : 0, reparsed: 0, removed: 0 };
  let prev: IndexFile | null = readIndexFile(file); if (prev) perf.indexReads++;
  if (prev && corpus.indexKey && prev.key !== corpus.indexKey) prev = null;   // content key changed (a new package version): ignore the stored index, mtimes inside node_modules cannot be trusted
  const files: Record<string, FileEntry> = {}; const stale = new Set<string>(); let reused = 0; let reparsed = 0; let stamped = 0;
  for (const [f, st] of stats) {
    const old = prev?.files[f];
    const current = !!old && old.mtimeMs === st.mtimeMs && old.size === st.size;
    if (isX(f)) {   // an extracted type: a search never extracts. Up to date = used; changed or never extracted = pending (a stale entry stays in the file but its passages are not searched)
      if (current) { files[f] = old!; reused++; } else if (old) { files[f] = old; stale.add(f); }
      continue;
    }
    const ext = path.extname(f).toLowerCase(); const md = isMarkdownExt(ext);
    // (a text entry cut by an older chunker is read again; so is a Markdown entry from before 0.12.3 whose stored passages show what is no longer passage text. No rule version is bumped for that: every other entry is used as it is)
    let raw: string | undefined;
    if (current && old!.chunkv === CHUNK_RULE_VERSION && !(md && old!.mdv !== MD_HYGIENE_VERSION && showsMarkdownNoise(old!.chunks))) {
      // (0.13.0) the rules leave more blocks as text than before: an entry that hides one at the top is looked at once. Still front matter = the entry is kept as it is and stamped; else it is cut again
      if (!(md && old!.mdv !== MD_HYGIENE_VERSION && old!.fmv !== MD_HYGIENE_VERSION && mayHideTopBlock(old!.chunks) && opensWithRuleLine(headOf(f)))) { files[f] = old!; reused++; continue; }
      try { raw = fs.readFileSync(f, 'utf8'); } catch { files[f] = old!; reused++; continue; }
      if (frontMatterLines(raw.split(/\r?\n/)) > 0) { files[f] = { ...old!, fmv: MD_HYGIENE_VERSION }; reused++; stamped++; continue; }
    }
    if (raw === undefined) { try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; } }
    const cut = chunkText(f, raw, ext, undefined, { hygiene: true });
    files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: cut, chunkv: CHUNK_RULE_VERSION, ...(md && showsMarkdownNoise(cut) ? { mdv: MD_HYGIENE_VERSION } : {}), ...(md && opensWithRuleLine(raw.slice(0, 64)) ? { fmv: MD_HYGIENE_VERSION } : {}) }; reparsed++;
    yield;
  }
  const removed = prev ? Object.keys(prev.files).filter((f) => !(f in files)).length : 0;
  if (!prev || reparsed > 0 || removed > 0 || stamped > 0) {   // rewrite only when something changed (a full-file write per query was the other half of the slowness)
    writeIndexFile(file, corpus, files); perf.indexWrites++;
  }
  const pending = [...stats.keys()].filter((f) => isX(f) && !(f in files && !stale.has(f))).length;
  const chunks = Object.entries(files).filter(([f]) => !stale.has(f)).flatMap(([, e]) => e.chunks);
  const index: CorpusIndex = { corpus, chunks, reused, reparsed, removed, extractTotal, pending, ...(listed.skippedLinks.length ? { skippedLinks: listed.skippedLinks } : {}) };
  memo.set(key, { sig: sigBase + ixSig(), index }); return index;
}

export function buildIndex(corpus: CorpusConfig, storeDir: string): CorpusIndex {
  const g = buildSteps(corpus, storeDir);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}

/** The same build, giving the event loop back every ~`sliceMs` of work. */
export async function buildIndexAsync(corpus: CorpusConfig, storeDir: string, sliceMs = 20): Promise<CorpusIndex> {
  const g = buildSteps(corpus, storeDir); let t = Date.now();
  for (;;) {
    const r = g.next(); if (r.done) return r.value;
    if (Date.now() - t >= sliceMs) { await new Promise<void>((res) => setImmediate(res)); t = Date.now(); }
  }
}
