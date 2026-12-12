// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Incremental corpus index: files are re-chunked only when (mtime,size) changed (or, for a corpus with an indexKey, when that key changed). Stored as JSON under <store>/<corpus-id>/index.json (nothing leaves the machine). */
import fs from 'node:fs';
import path from 'node:path';
import { chunkText, type Chunk } from './chunk.js';
import { DEFAULT_EXTENSIONS, type CorpusConfig } from './config.js';
import { MAX_FILE_BYTES, SETUP_DEFAULT_EXTENSIONS, scanDirectory } from './scan.js';

interface FileEntry { mtimeMs: number; size: number; chunks: Chunk[]; }
interface IndexFile { version: 1; corpus: string; builtAt: number; files: Record<string, FileEntry>; key?: string; }
export interface CorpusIndex { corpus: CorpusConfig; chunks: Chunk[]; reused: number; reparsed: number; removed: number; }

const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', '.cache']);

export function listFiles(corpus: CorpusConfig): string[] {
  // A corpus SET UP by addCorpus (it has a root) is walked by the safe scanner: no symlinks, no dot-directories, no secret-looking files, git ignore rules.
  if (corpus.root) return scanDirectory(corpus.root, { extensions: corpus.extensions ?? SETUP_DEFAULT_EXTENSIONS, exclude: corpus.exclude ?? [], enforceCaps: false }).files;
  const exts = new Set((corpus.extensions ?? DEFAULT_EXTENSIONS).map((e) => e.toLowerCase()));
  const excl = (corpus.exclude ?? []).map((e) => e.toLowerCase());
  const out: string[] = [];
  const walk = (p: string): void => {
    let st: fs.Stats; try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(path.basename(p))) return;
      let names: string[] = []; try { names = fs.readdirSync(p).sort(); } catch { return; }
      for (const n of names) walk(path.join(p, n));
    } else if (st.isFile() && st.size <= MAX_FILE_BYTES && exts.has(path.extname(p).toLowerCase())) {
      const low = p.toLowerCase(); if (!excl.some((e) => low.includes(path.sep + e + path.sep) || low.endsWith(path.sep + e))) out.push(p);
    }
  };
  for (const root of corpus.paths) walk(root);
  return out;
}

export function indexPath(storeDir: string, corpusId: string): string { return path.join(storeDir, corpusId.replace(/[^A-Za-z0-9_.-]/g, '_'), 'index.json'); }

/** Counters the tests (and `eval`) read to prove the caches work; resetCaches() clears them with the caches. */
export const perf = { indexReads: 0, indexWrites: 0, bm25Builds: 0 };
interface Cached { sig: string; index: CorpusIndex; }
const memo = new Map<string, Cached>();
export function resetCaches(): void { memo.clear(); perf.indexReads = 0; perf.indexWrites = 0; perf.bm25Builds = 0; }

/** The index build as a generator: it yields after every file it had to re-chunk, so an async driver can give the event loop back (an in-process MCP server must not freeze the TUI). The sync buildIndex drives it to the end. */
function* buildSteps(corpus: CorpusConfig, storeDir: string): Generator<void, CorpusIndex, void> {
  const file = indexPath(storeDir, corpus.id); const key = file;
  // cheap signature of the corpus: (path, mtime, size) of every file — the only per-call disk work when nothing changed
  const list = listFiles(corpus); const stats = new Map<string, fs.Stats>();
  for (const f of list) { try { const st = corpus.root ? fs.lstatSync(f) : fs.statSync(f); if (corpus.root && !st.isFile()) continue; stats.set(f, st); } catch { /* vanished */ } }   // (a set-up corpus: a file swapped for a link after the scan is not read)
  const sig = [...stats].map(([f, st]) => `${f}|${st.mtimeMs}|${st.size}`).join('\n') + '\n#' + JSON.stringify([corpus.paths, corpus.extensions, corpus.exclude, corpus.indexKey ?? null]);
  const hit = memo.get(key); if (hit && hit.sig === sig) return { ...hit.index, reused: hit.index.chunks.length ? stats.size : 0, reparsed: 0, removed: 0 };
  let prev: IndexFile | null = null; try { prev = JSON.parse(fs.readFileSync(file, 'utf8')) as IndexFile; perf.indexReads++; } catch { /* first build */ }
  if (prev && corpus.indexKey && prev.key !== corpus.indexKey) prev = null;   // content key changed (a new package version): ignore the stored index, mtimes inside node_modules cannot be trusted
  const files: Record<string, FileEntry> = {}; let reused = 0; let reparsed = 0;
  for (const [f, st] of stats) {
    const old = prev?.files[f];
    if (old && old.mtimeMs === st.mtimeMs && old.size === st.size) { files[f] = old; reused++; continue; }
    let raw = ''; try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; }
    files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: chunkText(f, raw, path.extname(f).toLowerCase()) }; reparsed++;
    yield;
  }
  const removed = prev ? Object.keys(prev.files).filter((f) => !(f in files)).length : 0;
  if (!prev || reparsed > 0 || removed > 0) {   // rewrite only when something changed (a full-file write per query was the other half of the slowness)
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ version: 1, corpus: corpus.id, builtAt: Date.now(), files, ...(corpus.indexKey ? { key: corpus.indexKey } : {}) } satisfies IndexFile)); fs.renameSync(tmp, file); perf.indexWrites++;
  }
  const index: CorpusIndex = { corpus, chunks: Object.values(files).flatMap((e) => e.chunks), reused, reparsed, removed };
  memo.set(key, { sig, index }); return index;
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
