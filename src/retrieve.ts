// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Retrieval: BM25 over the incremental index, fused (reciprocal-rank fusion) with sgrep's semantic ranking when sgrep is installed. */
import fs from 'node:fs';
import path from 'node:path';
import { Bm25, stripAnswerInstruction } from './bm25.js';
import { formatCite, openAt, type OpenAt } from './cite.js';
import { pdfCopyPathFor } from './pdfCopyStore.js';
import type { Chunk, ChunkLoc } from './chunk.js';
import { frontMatterLines, isMarkdownExt } from './mdHygiene.js';
import { DEFAULT_WORD_DEPTH, poolSettings, sgrepHintOf, withPool, type CorpusConfig, type LibrarianConfig } from './config.js';
import { engineOf, resolveEmbedding } from './embed.js';
import { fallbackLabel, neuralHits, neuralNote, type NeuralCtx } from './neural.js';
import { sgrepSearch, type SgrepHint, type SgrepHit } from './sgrep.js';
import { buildIndex, indexPath, perf } from './store.js';
import type { DocumentMeta } from './metaTypes.js';
import { ABOVE, aboveOf } from './carry.js';
import { WHOLE, type PassageOf } from './wholeDocument.js';
import { goneFiles, without } from './exclude.js';

const headCache = new Map<string, boolean>();
function headerMatches(file: string, pattern: string): boolean {
  const k = file + '|' + pattern; const got = headCache.get(k); if (got !== undefined) return got;
  let hit = false; try { const fd = fs.openSync(file, 'r'); try { const buf = Buffer.alloc(1500); const n = fs.readSync(fd, buf, 0, 1500, 0); hit = new RegExp(pattern).test(buf.toString('utf8', 0, n)); } finally { fs.closeSync(fd); } } catch { hit = false; }
  headCache.set(k, hit); return hit;
}
const bm25Cache = new WeakMap<Chunk[], Map<string, Bm25>>();   // keyed by the (cached) chunk array identity: a changed corpus yields a new array
function bm25For(chunks: Chunk[], corpus: CorpusConfig): Bm25 {
  const k = `${corpus.minMass ?? ''}|${corpus.stem === true}`; const m = bm25Cache.get(chunks) ?? bm25Cache.set(chunks, new Map()).get(chunks)!;
  const got = m.get(k); if (got) return got;
  const b = new Bm25(chunks, 1.2, 0.75, corpus.minMass, corpus.stem === true); m.set(k, b); perf.bm25Builds++; return b;
}

/** 0.13.1: the meaning similarity the neural leg gave a passage, carried on a hit for a `rerank` block with `blendBy: "similarity"`. A symbol: it is copied with the hit and is in no output. 0 = the leg answered and did not score the passage; absent = no neural leg answered for its library. */
export const SIMILARITY = Symbol('nexus-librarian.similarity');
/** a passage's hit carries what stood above it in its document (carry.ts), for the redaction rules */
const carried = (chunks: Chunk[], c: Chunk): { [ABOVE]?: string; [WHOLE]?: PassageOf } => { const above = aboveOf(chunks, c); return { ...(above === undefined ? {} : { [ABOVE]: above }), [WHOLE]: { chunks, chunk: c } }; };
export interface Hit { [SIMILARITY]?: number; [ABOVE]?: string; [WHOLE]?: PassageOf; n: number; corpus: string; file: string; rel: string; /** only in a search result list: the PDF copies of this text file that are not listed again (copies.ts) */ copies?: string[]; heading: string; start: number; end: number; text: string; score: number; via: Array<'bm25' | 'semantic'>; /** share (0..1) of the question's rarity mass the passage's own words cover (0 = found by meaning only) */ cover: number; /** only a passage of an extracted document (docx, xlsx, pdf, csv): page / sheet range / heading path in the original; `file` is then the original and start/end are lines of its extracted text */ loc?: ChunkLoc; /** only with `loc`: the citation to show, e.g. `Quality Manual.pdf, p.7` */ cite?: string; /** only with `loc`: where to open the original (file, page or sheet and range, one sentence for a person) */ open?: OpenAt; /** only set by the programmatic API's dedupe by file-name stem: the relative paths of the sibling files (X.docx / X.pdf) that were folded into this hit */ alsoIn?: string[]; /** only when a `metadata` block applies to the library and the document was read by `index` / `refresh`: its document metadata */ meta?: DocumentMeta; /** only a passage that a reranker let into the list although the 0.11.1 admission rule would not (a neural score under `semanticMin`, or found only by the second word pass): `rerank`. Absent everywhere else. */ admittedBy?: 'rerank'; /** only when a `rerank` block is configured and the passage was one of the fused top passages the reranker scored: the reranker's own score (its scale is the endpoint's: 0 to 1 or a logit; only the order of the scores means something). `score` stays the fused score. */ rerankScore?: number; }

/** sgrep reads the files as they are on disk, front matter included: a match that lies wholly in the front matter of a Markdown file is no match (it would otherwise stand for the file's first passage). The file is read only for a match that ends before the first passage begins. */
function inFrontMatter(h: { file: string; end: number }, first: Chunk | undefined): boolean {
  if (!first || first.loc || h.end >= first.start || !isMarkdownExt(path.extname(h.file).toLowerCase())) return false;
  try { return h.end <= frontMatterLines(fs.readFileSync(h.file, 'utf8').split(/\r?\n/)); } catch { return false; }
}

/** sgrep's hits for one folder, `ask` of them. With files left out of the call they are filtered INSIDE the fetch: sgrep has no such option, so it is asked for that many more, and then twice as many again, until `ask` hits of the other files
 *  are there or it returns fewer than it was asked for (it has no more: so the runs end, after at most log2 of the folder's hits). A run that fails or returns nothing keeps what the one before it found. */
function semanticFetch(query: string, root: string, ask: number, left: number, gone: ReadonlySet<string>, cacheDir: string, env: NodeJS.ProcessEnv, hint?: SgrepHint): SgrepHit[] {
  if (!gone.size) return sgrepSearch(query, root, ask, cacheDir, env, hint);
  let n = ask + Math.min(left, 500); let all = sgrepSearch(query, root, n, cacheDir, env, hint); let rest = all.filter((h) => !gone.has(h.file));
  while (rest.length < ask && all.length >= n) { n *= 2; const more = sgrepSearch(query, root, n, cacheDir, env, hint); if (!more.length) break; all = more; rest = all.filter((h) => !gone.has(h.file)); }
  return rest.slice(0, ask);
}

/** The metadata of a library for one search (library.ts builds it, only for a library with a `metadata` block): the stored reading of each document by the path of the original file, and, with a filter, the test a document must pass: the search then looks ONLY at passages of documents that pass (before the cut to k, so a filter never leaves the result short). */
export interface SearchMeta { docs: Map<string, DocumentMeta>; test?: (m: DocumentMeta | undefined) => boolean }
const origOf = (c: Chunk): string => c.loc?.src ?? c.file;
const allowOf = (mo: SearchMeta | undefined): ((c: Chunk) => boolean) | undefined => { const t = mo?.test; return t ? (c) => t(mo.docs.get(origOf(c))) : undefined; };
const metaOf = (mo: SearchMeta | undefined, c: Chunk): { meta?: DocumentMeta } => { const m = mo?.docs.get(origOf(c)); return m ? { meta: structuredClone(m) } : {}; };
const RRF_K = 60;
/** Where the passages that only the second word pass found stand among a reranker's candidates: behind every neural filler (their score is this over the rank term; a filler's is at least 0.0119). */
const SECOND_PASS_SCORE = 0.01;

export function search(corpus: CorpusConfig, query: string, k: number, storeDir: string, env: NodeJS.ProcessEnv = process.env, mo?: SearchMeta, /** `exclude`: files left out of this call */ drop?: ReadonlySet<string>): Hit[] {
  const idx = buildIndex(corpus, storeDir); const chunks = without(idx.chunks, drop); if (!chunks.length) return []; const allow = allowOf(mo);
  const gone = goneFiles(idx.chunks, drop);
  // FIXED candidate depth: the fused order must not depend on k (a bigger k used to pull more neighbours into the fusion and could lower hit@1)
  const LEX = Number(env['LIBRARIAN_LEX_DEPTH'] ?? poolSettings(corpus).wordDepth ?? DEFAULT_WORD_DEPTH), SEM = Number(env['LIBRARIAN_SEM_DEPTH'] ?? 8);
  const lex = bm25For(chunks, corpus).search(stripAnswerInstruction(query), LEX, allow);
  const score = new Map<string, { chunk: Chunk; s: number; via: Set<'bm25' | 'semantic'>; sem: number; cover: number }>();
  const LEXW = corpus.lexWeight ?? Number(env['LIBRARIAN_LEX_W'] ?? 2);   // weight of the lexical leg in the fusion (exact words / identifiers); the semantic leg keeps 1
  const add = (c: Chunk, rank: number, via: 'bm25' | 'semantic', sem = 0, cover = 0): void => {
    const e = score.get(c.id) ?? { chunk: c, s: 0, via: new Set(), sem: 0, cover: 0 }; e.sem = Math.max(e.sem, sem); e.cover = Math.max(e.cover, cover); e.s += (via === 'bm25' ? LEXW : 1) / (RRF_K + rank); e.via.add(via); score.set(c.id, e);
  };
  lex.forEach((h, i) => add(h.chunk, i + 1, 'bm25', 0, h.cover));
  if (corpus.semantic !== false) {
    const byFile = new Map<string, Chunk[]>(); for (const c of chunks) (byFile.get(c.file) ?? byFile.set(c.file, []).get(c.file)!).push(c);
    const floor = corpus.semanticMin ?? 0.30;   // below it a nearest-neighbour is noise, not a match (negatives topped out at 0.24, real hits >= 0.32)
    // One sgrep run PER corpus folder (a common parent of two distant folders would make sgrep index everything between them), each asked
    // for more than we keep and re-sorted here: the incremental sgrep build returns new / changed files as a second sorted run, so a small
    // -n could cut the hits of exactly the files that just changed.
    const ASK = Math.max(SEM * 5, 40);
    // extracted documents are searched through their text copies: the mirror folder is one more root (it exists only after `index` extracted something)
    const mirror = path.join(path.dirname(indexPath(storeDir, corpus.id)), 'mirror'); const semRoots = fs.existsSync(mirror) ? [...corpus.paths, mirror] : corpus.paths;
    const semHits = semRoots.flatMap((root) => semanticFetch(query, root, ASK, idx.chunks.length - chunks.length, gone, path.join(storeDir, '.sgrep-cache'), env, sgrepHintOf(corpus)));
    const semUse = allow ? semHits.filter((h) => { const cs = byFile.get(h.file); return !!cs && allow(cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0]!); }) : semHits;
    rankSemantic(semUse.filter((h) => !inFrontMatter(h, byFile.get(h.file)?.[0])), floor, SEM).forEach((h, i) => {
      const cs = byFile.get(h.file); if (!cs) return;
      const best = cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0]!; add(best, i + 1, 'semantic', h.score);
    });
  }
  const wt = (c: Chunk): number => {
    let m = 1; const file = c.file; const base = path.basename(c.loc?.src ?? file);
    for (const x of corpus.weights ?? []) { try { if (new RegExp(x.match).test(base)) { m = x.w; break; } } catch { /* bad pattern: ignored */ } }
    if (corpus.demoteHeader) { try { if (headerMatches(file, corpus.demoteHeader.pattern)) m *= corpus.demoteHeader.w; } catch { /* unreadable */ } }
    return m;
  };
  const roots = corpus.paths;
  const semOnlyMin = corpus.semanticOnlyMin ?? Number(env['LIBRARIAN_SEM_ONLY_MIN'] ?? 0.50);   // a neighbour the words do not also support must clear a higher bar (off-topic questions topped out at 0.325 on the lever reference)
  return [...score.values()].filter((e) => e.via.has('bm25') || e.sem >= semOnlyMin).map((e) => ({ ...e, s: e.s * wt(e.chunk) })).sort((a, b) => b.s - a.s).slice(0, k).map((e, i) => ({
    n: i + 1, corpus: corpus.id, file: e.chunk.loc?.src ?? e.chunk.file, rel: relTo(roots, e.chunk.loc?.src ?? e.chunk.file), heading: e.chunk.heading, start: e.chunk.start, end: e.chunk.end,
    ...carried(chunks, e.chunk), text: e.chunk.text, score: Math.round(e.s * 1e5) / 1e5, via: [...e.via], cover: e.cover,
    ...(e.chunk.loc ? locFields(corpus, storeDir, roots, e.chunk.loc) : {}),
    ...metaOf(mo, e.chunk),
  }));
}

/** Semantic hits above the floor, best first, one per (file, line range), cut to `keep`. Exported for tests. */
export function rankSemantic<T extends { file: string; start: number; end: number; score: number }>(hits: T[], floor: number, keep: number): T[] {
  const seen = new Set<string>();
  return hits.filter((h) => h.score >= floor).sort((a, b) => b.score - a.score)
    .filter((h) => { const k = `${h.file}:${h.start}:${h.end}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, keep);
}

export const relTo = (roots: string[], f: string): string => { for (const r of roots) { const x = path.relative(r, f); if (!x.startsWith('..')) return x; } return f; };
/** `loc`, `cite` and `open` of a passage of an extracted document. A Word passage whose page comes from the PDF copy opens the copy (`<store>/<library>/pdfcopy/...`) at that page; every other passage is exactly what it was before PDF copies existed. */
const locFields = (corpus: CorpusConfig, storeDir: string, roots: string[], loc: ChunkLoc): { loc: ChunkLoc; cite: string; open: OpenAt } => ({ loc, cite: formatCite(relTo(roots, loc.src), loc), open: openAt(loc, loc.pageSource === 'pdf-copy' ? pdfCopyPathFor(corpus, storeDir, loc.src) : undefined) });

// ---- the neural-aware search (async) -------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface AsyncSearch { hits: Hit[]; /** 0.12.0, only with a neural leg that answered: candidates that the admission rule of 0.11.1 does not let into `hits` (a neural score under `semanticMin`, or a passage only the second word pass found), best first. They are for a reranker's window and nowhere else: `hits` never holds one. */ extra?: Hit[]; /** only when an `embedding` block applies and the neural leg did not (fully) answer, or was switched off: what happened and what answered instead */ note?: string }

/** The search for a caller that can await. When no embedding block applies to the library it IS the synchronous `search` above, untouched (same function, same result, same order). With a block, the neural leg is
 *  added: the question is embedded (one call), the stored vectors are scanned flat, and the hits are fused with BM25 by the same reciprocal-rank fusion. `semantic.engine` decides what the neural leg does to sgrep:
 *  auto (default) = it REPLACES sgrep while it answers, and sgrep (if installed) or words alone take over when it does not; embedding = neural only (words alone when it fails); both = the two semantic legs together;
 *  sgrep = the embedding block is ignored. Every fallback is recorded (neuralHealth) and returned as `note`. This function mirrors `search`: keep the two in step (the test "an empty neural leg gives search's result" guards it). */
export async function searchAsync(corpus: CorpusConfig, cfg: LibrarianConfig, query: string, k: number, storeDir: string, env: NodeJS.ProcessEnv = process.env, ctx: NeuralCtx = { queries: new Map() }, mo?: SearchMeta, drop?: ReadonlySet<string>): Promise<AsyncSearch> {
  const r = resolveEmbedding(cfg, corpus, env); const engine = engineOf(cfg, corpus);
  corpus = withPool(cfg, corpus);
  if (r.kind === 'none') return { hits: search(corpus, query, k, storeDir, env, mo, drop) };
  if (r.kind === 'off') return { hits: search(corpus, query, k, storeDir, env, mo, drop), ...(r.killed ? { note: `Neural embeddings are switched off (LIBRARIAN_EMBEDDING=off) for ${corpus.id}; ${fallbackLabel(engine === 'embedding' ? 'auto' : engine, env, sgrepHintOf(corpus))}.` } : {}) };
  if (r.kind === 'invalid') return { hits: search(engine === 'embedding' ? { ...corpus, semantic: false } : corpus, query, k, storeDir, env, mo, drop), note: `Neural embeddings were not used for ${corpus.id}: ${r.reason}; ${fallbackLabel(engine, env, sgrepHintOf(corpus))}.` };
  const s = r.s; const idx = buildIndex(corpus, storeDir); const chunks = without(idx.chunks, drop); if (!chunks.length) return { hits: [] }; const allow = allowOf(mo);
  const gone = goneFiles(idx.chunks, drop);
  const LEX = Number(env['LIBRARIAN_LEX_DEPTH'] ?? poolSettings(corpus).wordDepth ?? DEFAULT_WORD_DEPTH), SEM = Number(env['LIBRARIAN_SEM_DEPTH'] ?? 8);
  const lex = bm25For(chunks, corpus).search(stripAnswerInstruction(query), LEX, allow);
  const score = new Map<string, { chunk: Chunk; s: number; via: Set<'bm25' | 'semantic'>; sem: number; nsem: number; cover: number; neu: boolean }>();
  const LEXW = corpus.lexWeight ?? Number(env['LIBRARIAN_LEX_W'] ?? 2);
  const add = (c: Chunk, rank: number, via: 'bm25' | 'semantic', o: { sem?: number; nsem?: number; cover?: number; neu?: boolean; w?: number } = {}): void => {
    const e = score.get(c.id) ?? { chunk: c, s: 0, via: new Set(), sem: 0, nsem: 0, cover: 0, neu: false }; e.sem = Math.max(e.sem, o.sem ?? 0); e.nsem = Math.max(e.nsem, o.nsem ?? 0); e.cover = Math.max(e.cover, o.cover ?? 0); e.neu = e.neu || o.neu === true; e.s += (o.w ?? (via === 'bm25' ? LEXW : 1)) / (RRF_K + rank); e.via.add(via); score.set(c.id, e);
  };
  lex.forEach((h, i) => add(h.chunk, i + 1, 'bm25', { cover: h.cover }));
  // 0.12.0: the neural leg takes `depth` candidates (LIBRARIAN_SEM_DEPTH still overrides it); the sgrep leg below keeps SEM
  const neural = engine === 'sgrep' ? null : await neuralHits(corpus, s, query, chunks, storeDir, env, ctx, env['LIBRARIAN_SEM_DEPTH'] !== undefined ? SEM : s.depth, allow);
  // only the candidates at or above `semanticMin` take part in the fusion, as in 0.11.1 (their ranks are the same as before, deeper ones now count too); the ones under it are `fillers`, kept apart for a reranker's window
  if (neural?.outcome.state === 'ok') neural.hits.filter((h) => !h.fill).forEach((h, i) => add(h.chunk, i + 1, 'semantic', { nsem: h.score }));
  // 0.12.0: a re-worded question shares too few words with the passage for the coverage floor, so the word leg returned nothing. When the neural leg answered, the words are searched once more with a lower floor; what they find is a CANDIDATE for a reranker's window (`extra`), never a hit and never a rank in the fusion
  const second = !lex.length && neural?.outcome.state === 'ok' && neural.hits.length ? bm25For(chunks, corpus).search(stripAnswerInstruction(query), LEX, allow, s.wordsFloor) : [];
  const useSgrep = s.engine === 'both' || (s.engine === 'auto' && neural?.outcome.state !== 'ok');
  if (useSgrep) {
    const byFile = new Map<string, Chunk[]>(); for (const c of chunks) (byFile.get(c.file) ?? byFile.set(c.file, []).get(c.file)!).push(c);
    const floor = corpus.semanticMin ?? 0.30; const ASK = Math.max(SEM * 5, 40);
    const mirror = path.join(path.dirname(indexPath(storeDir, corpus.id)), 'mirror'); const semRoots = fs.existsSync(mirror) ? [...corpus.paths, mirror] : corpus.paths;
    const semHits = semRoots.flatMap((root) => semanticFetch(query, root, ASK, idx.chunks.length - chunks.length, gone, path.join(storeDir, '.sgrep-cache'), env, sgrepHintOf(corpus)));
    const semUse = allow ? semHits.filter((h) => { const cs = byFile.get(h.file); return !!cs && allow(cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0]!); }) : semHits;
    rankSemantic(semUse.filter((h) => !inFrontMatter(h, byFile.get(h.file)?.[0])), floor, SEM).forEach((h, i) => {
      const cs = byFile.get(h.file); if (!cs) return;
      const best = cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0]!; add(best, i + 1, 'semantic', { sem: h.score });
    });
  }
  const wt = (c: Chunk): number => {
    let m = 1; const file = c.file; const base = path.basename(c.loc?.src ?? file);
    for (const x of corpus.weights ?? []) { try { if (new RegExp(x.match).test(base)) { m = x.w; break; } } catch { /* bad pattern: ignored */ } }
    if (corpus.demoteHeader) { try { if (headerMatches(file, corpus.demoteHeader.pattern)) m *= corpus.demoteHeader.w; } catch { /* unreadable */ } }
    return m;
  };
  const roots = corpus.paths;
  const semOnlyMin = corpus.semanticOnlyMin ?? Number(env['LIBRARIAN_SEM_ONLY_MIN'] ?? 0.50);
  const admitted = [...score.values()].filter((e) => e.via.has('bm25') || e.sem >= semOnlyMin || e.nsem >= s.semanticMin).map((e) => ({ ...e, s: e.s * wt(e.chunk) })).sort((a, b) => b.s - a.s);
  // (0.13.1) only a rerank block that blends by similarity needs it; without one the hits are what they always were
  const sims = cfg.rerank?.blendBy === 'similarity' && neural?.outcome.state === 'ok' ? new Map(neural.hits.map((h) => [h.chunk.id, h.score] as const)) : null;
  const toHit = (e: (typeof admitted)[number], i: number): Hit => ({
    ...(sims ? { [SIMILARITY]: sims.get(e.chunk.id) ?? 0 } : {}),
    ...carried(chunks, e.chunk),
    n: i + 1, corpus: corpus.id, file: e.chunk.loc?.src ?? e.chunk.file, rel: relTo(roots, e.chunk.loc?.src ?? e.chunk.file), heading: e.chunk.heading, start: e.chunk.start, end: e.chunk.end,
    text: e.chunk.text, score: Math.round(e.s * 1e5) / 1e5, via: [...e.via], cover: e.cover,
    ...(e.chunk.loc ? locFields(corpus, storeDir, roots, e.chunk.loc) : {}),
    ...metaOf(mo, e.chunk),
  });
  const hits = admitted.slice(0, k).map(toHit);
  // the candidates for a reranker's window: neural fillers by similarity, then the passages only the second word pass found; none that the rule above admitted (even beyond k)
  const taken = new Set(admitted.map((e) => e.chunk.id)); const extraE: typeof admitted = [];
  neural?.hits.forEach((h, i) => { if (h.fill && !taken.has(h.chunk.id)) { taken.add(h.chunk.id); extraE.push({ chunk: h.chunk, s: 1 / (RRF_K + i + 1) * wt(h.chunk), via: new Set<'bm25' | 'semantic'>(['semantic']), sem: 0, nsem: h.score, cover: 0, neu: true }); } });
  second.forEach((h, i) => { if (!taken.has(h.chunk.id)) { taken.add(h.chunk.id); extraE.push({ chunk: h.chunk, s: SECOND_PASS_SCORE / (RRF_K + i + 1) * wt(h.chunk), via: new Set<'bm25' | 'semantic'>(['bm25']), sem: 0, nsem: 0, cover: h.cover, neu: false }); } });
  const extra = extraE.sort((a, b) => b.s - a.s).map(toHit);
  const note = neural ? neuralNote(corpus.id, neural.outcome, fallbackLabel(engine, env, sgrepHintOf(corpus))) : null;
  return { hits, ...(extra.length ? { extra } : {}), ...(note ? { note } : {}) };
}
