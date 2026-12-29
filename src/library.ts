// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The core every face (CLI, MCP, later HTTP and the TUI /ask) calls: pick corpora, search, answer. No presentation here. */
import fs from 'node:fs';
import path from 'node:path';
import { answer as makeAnswer, answerReads, isPrivateEndpoint, type Answer } from './answer.js';
import { loadConfig, poolSettings, storeRoot, withPool, type CorpusConfig, type LibrarianConfig } from './config.js';
import type { NeuralCtx } from './neural.js';
import type { LocalOpts } from './embed/localEmbedder.js';
import { search as searchCorpus, searchAsync as searchCorpusAsync, type Hit, type SearchMeta } from './retrieve.js';
import { rerankHits, resolveRerank, type RerankInfo } from './rerank.js';
import type { RedactionNotice } from './redact/index.js';
import { composed, fieldLabels, forReader, guardHit, guarding, hitContext, noticeOf, sourceKey, withheldSentence, type Guarding, type Reader, type Viewer } from './redaction.js';
import { buildIndex } from './store.js';
import { pendingWithout, resolveExclusion, type Exclusion } from './exclude.js';
import { entityOf, graphForHits, relatedOf } from './graphQuery.js';
import type { EntityResult, GraphView, RelatedResult } from './graphTypes.js';
import { resolveMetadata } from './metaConfig.js';
import { compileMetaFilter } from './metaFilter.js';
import { metaView } from './metaStore.js';
import type { MetaFilter } from './metaTypes.js';

/** The libraries whose names, entities and file names may be shown to this reader: a library marked `sensitive` is nothing for an agent (its reader is a hosted model). */
export function openToReader(cfg: LibrarianConfig, ids: readonly string[], reader: Reader | undefined): string[] {
  return reader?.point === 'agent' ? ids.filter((id) => cfg.corpora.find((c) => c.id === id)?.sensitive !== true) : [...ids];
}
/** The passages as this reader may see them, numbered again; withheld ones are not in the list (the tally counts them). */
export function shownTo(cfg: LibrarianConfig, hits: readonly Hit[], g: Guarding, reader: Reader): Hit[] {
  return hits.flatMap((h) => { const c = cfg.corpora.find((x) => x.id === h.corpus); const safe = guardHit(h, g, reader, c, h.meta ? fieldLabels(cfg, c) : undefined); return safe ? [safe] : []; }).map((h, i) => ({ ...h, n: i + 1 }));
}

export interface ListedCorpus { id: string; title: string; paths: string[]; builtin?: true; /** only when the configuration has set-up corpora (any `root`): the directory this corpus was made from */ root?: string; /** only when the configuration has set-up corpora: is it searched by default from the current directory? */ inScope?: boolean; /** only when the configuration has set-up corpora: true = searched from every directory (added with --everywhere / `scope <id> --everywhere`) */ everywhere?: boolean; }
export interface SearchOptions { corpus?: string; k?: number; perFile?: number; /** words only: no semantic leg, no sgrep process (fast, deterministic) */ lexical?: boolean; /** search every corpus the default rule would reach, whatever the directory */ all?: boolean; /** the working directory to scope from (default: process.cwd() at call time) */ cwd?: string; /** (programmatic API) take this many passages per library, at most 60, before `refine` and the cut to `k` (default: k) */ pool?: number; /** (programmatic API) applied to the merged candidates, best first, BEFORE the cut to `k` (the dedupe by document); returns the ones to keep, in the same order, and may set `alsoIn`. With a reranker that answers (`searchAsync` / `ask`) it is applied to the reranked order (0.13.2) */ refine?: (hits: Hit[]) => Hit[]; /** only passages of documents whose metadata matches (a library without a `metadata` block has none: it is left out, and `note` says so); the field names are NOT checked here (the faces check them) */ meta?: MetaFilter; /** (`search`, `searchAsync` and `ask`) who reads the result: the passages are then masked or withheld by the redaction policy for that reader. Absent = the caller is this program and gets the passages as they are (requests to models are guarded either way) */ reader?: Reader; /** internal: the policy and tally of the operation that called */ guarding?: Guarding; /** `exclude`: the documents left out of this call, from `Library.exclusion` */ excluding?: Exclusion | undefined; }
export interface Better { corpus: string; title: string; rel: string; /** share of the question's rarity mass its words cover there */ cover: number; /** true = not a BETTER match: the out-of-scope built-in docs match the question about as well as what was searched (named so a user library never hides them) */ also?: true }
export interface Library { cfg: LibrarianConfig; list(opts?: { cwd?: string }): ListedCorpus[]; search(query: string, opts?: SearchOptions): Hit[]; /** the same search for a caller that can await, with the neural embedding leg when an `embedding` block applies to a library (see retrieve.ts searchAsync); without one the passages are exactly those of `search`. `note` is present only when a block applies and its leg did not fully answer. */ searchAsync(query: string, opts?: SearchOptions): Promise<{ hits: Hit[]; note?: string; /** only when something was masked or withheld */ redaction?: RedactionNotice; /** only when a top-level `rerank` block is configured: how the reranking went (see rerank.ts); the passages are then in blend order when `order` is `blend` */ rerank?: RerankInfo }>; /** which libraries a search with these options reads, and which registered ones it does not (scope) */ plan(opts?: { corpus?: string; all?: boolean; cwd?: string }): SearchPlan; /** when the passages found are weak and a library that was NOT searched here (the built-in docs included) matches the question clearly better: where to ask instead */ better(query: string, hits: Hit[], plan: SearchPlan, excluding?: Exclusion): Better | null; /** what `exclude` names, for one call with these options: hand it to `searchAsync` / `ask` (as `excluding`), `better`, `pending` and `graph`. Undefined = nothing to leave out */ exclusion(names: readonly string[] | undefined, opts?: Pick<SearchOptions, 'corpus' | 'all' | 'cwd' | 'reader' | 'guarding'>): Exclusion | undefined; /** the searched libraries that hold document files (docx, xlsx, pdf, csv) with no up-to-date extraction yet: a search never extracts them, `nexus-librarian index` does */ pending(plan: SearchPlan, excluding?: Exclusion): PendingExtraction[]; /** the small graph and the related documents of passages a search returned (only for a library with a usable `graph` block; null = none of the searched libraries has one: no graph field is shown) */ graph(hits: Hit[], plan: SearchPlan, viewer?: Viewer, excluding?: Exclusion): GraphView | null; /** one entity of the libraries with a `graph` block, by id or by name (README: "Optional entity graph (rules)"); `only` limits it to these library ids */ entity(ref: string, only?: readonly string[], viewer?: Viewer): EntityResult; /** the entities and related documents of a document (`<library>:<path>` or the path) or of one passage of it (`...:<line>` or `...:<first>-<last>`) */ related(target: string, only?: readonly string[], viewer?: Viewer): RelatedResult; ask(query: string, opts?: Omit<SearchOptions, 'perFile'>): Promise<{ answer: Answer; hits: Hit[]; plan: SearchPlan; better: Better | null; /** only when something was masked or withheld */ redaction?: RedactionNotice; /** only when an `embedding` block applies and its leg did not fully answer, or a configured reranker did not answer */ note?: string; /** only when a top-level `rerank` block is configured */ rerank?: RerankInfo }>; }

/** The real path when it can be resolved, else the lexical one (a vanished root must not throw). */
const canon = (p: string): string => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
/** Is `inner` the same directory as `outer` or below it? */
export function isInside(outer: string, inner: string): boolean { const rel = path.relative(outer, inner); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); }

export interface Scope { /** the corpora a question without --corpus searches: set-up corpora whose root contains the directory (deepest root first), then hand-written corpora (no root) */ corpora: CorpusConfig[]; /** 'directory' = the user's corpora that apply here; 'all' = --all (every registered library, the built-in docs included); 'builtin' = none of the user's corpora applies here (or there are none), so only the built-in docs (when present) */ reason: 'directory' | 'all' | 'builtin'; }

/** The default-search rule (one place; the CLI, the MCP tools, `list` and `describeScope` all call it).
 *   1. `all`  → EVERY registered library, the built-in docs included (0.1.2; before, the built-in docs were left out whenever the user had a library of their own).
 *   2. else the user corpora whose `root` contains `cwd` (deepest root first) plus every corpus WITHOUT a root (an older hand-written entry is always in scope).
 *   3. if that is empty → only the built-in docs (when present). A project's documents do not answer questions asked from an unrelated directory; `--all` reaches them.
 *  For a configuration with no `root` anywhere, rule 2 is exactly "every user corpus" and rule 3 "the built-in docs when there is no user corpus": identical to the earlier behaviour. */
export function resolveScope(cfg: LibrarianConfig, cwd: string = process.cwd(), all = false): Scope {
  if (cfg.allowedCorpora) return { corpora: cfg.corpora, reason: 'all' };   // a caller limited to an allow-list (allow.ts): the list IS its scope, whatever the directory
  const own = cfg.corpora.filter((c) => !c.builtin);
  if (all) return { corpora: cfg.corpora, reason: 'all' };
  const here = canon(cwd);
  const rooted = own.filter((c) => c.root && !c.everywhere && isInside(canon(c.root), here)).sort((a, b) => canon(b.root!).length - canon(a.root!).length);
  // always in scope: older hand-written entries (no root) and libraries added as `everywhere` (a company-wide library, e.g. SOPs)
  const scoped = [...rooted, ...own.filter((c) => !c.root || c.everywhere)];
  return scoped.length ? { corpora: scoped, reason: 'directory' } : { corpora: cfg.corpora.filter((c) => c.builtin), reason: 'builtin' };
}

/** Document files of a library that a search could not read because `index` has not extracted them yet. */
export interface PendingExtraction { corpus: string; pending: number; total: number }

/** One library in a search plan. */
export interface PlanEntry { id: string; title: string; root?: string; builtin?: true; everywhere?: true }
/** What one search reads (`searched`) and which registered libraries it does NOT read because they are out of scope here (`notSearched`; the built-in docs are listed too, marked built-in). */
export interface SearchPlan { searched: PlanEntry[]; notSearched: PlanEntry[]; reason: Scope['reason'] | 'corpus' }
const entry = (c: CorpusConfig): PlanEntry => ({ id: c.id, title: c.title ?? c.id, ...(c.root ? { root: c.root } : {}), ...(c.builtin ? { builtin: true as const } : {}), ...(c.everywhere ? { everywhere: true as const } : {}) });

/** The scope of ONE search, as data: the same rule `resolveScope` applies, plus the registered libraries it leaves out. */
export function planSearch(cfg: LibrarianConfig, opts: { corpus?: string; all?: boolean; cwd?: string } = {}): SearchPlan {
  if (opts.corpus) return { searched: cfg.corpora.filter((c) => c.id === opts.corpus).map(entry), notSearched: [], reason: 'corpus' };
  const scope = resolveScope(cfg, opts.cwd ?? process.cwd(), opts.all === true); const ids = new Set(scope.corpora.map((c) => c.id));
  return { searched: scope.corpora.map(entry), notSearched: cfg.corpora.filter((c) => !ids.has(c.id)).map(entry), reason: scope.reason };
}

/** The plain lines that say what a search read and what it did not, in the wording of the face that shows them ('cli' = flags, 'tool' = the MCP arguments). Nothing to say about libraries that were not left out: one line. */
export function describePlan(plan: SearchPlan, how: 'cli' | 'tool' = 'cli', better: Better | null = null, pending: PendingExtraction[] = []): string[] {
  const ids = plan.searched.map((c) => c.id);
  const lines = [ids.length ? `Searched: ${ids.join(', ')}.` : 'Searched: nothing (no library covers this directory).'];
  if (plan.notSearched.length) {
    const names = plan.notSearched.map((c) => c.id + (c.builtin ? ' (built-in)' : '')).join(', '); const userOnes = plan.notSearched.filter((c) => !c.builtin);
    const first = (userOnes[0] ?? plan.notSearched[0])!.id;
    lines.push(how === 'cli'
      ? `Not searched from here (out of scope): ${names}. Include them with --all, or name one with --corpus <id>${userOnes.length ? '; to search one from every directory: nexus-librarian scope <id> --everywhere' : ''}.`
      : `Not searched from here (out of scope): ${names}. Pass all: true to include every library, or corpus: "${first}" to name one${userOnes.length ? '; corpus_scope with everywhere: true makes one searchable from every directory (ask the user first)' : ''}.`);
  }
  for (const p of pending) lines.push(`${p.pending} of ${p.total} document files in ${p.corpus} are not extracted yet, so a search cannot find what is in them: ${how === 'cli' ? `run \`nexus-librarian index ${p.corpus}\`` : `run corpus_refresh with id: "${p.corpus}" (or \`nexus-librarian index ${p.corpus}\` in a terminal)`}.`);
  if (better) lines.push(better.also
    ? (how === 'cli' ? `The built-in nexus-cortex docs also match this question (${better.rel}): ask them with --corpus ${better.corpus}.` : `The built-in nexus-cortex docs also match this question (${better.rel}): ask again with corpus: "${better.corpus}".`)
    : how === 'cli' ? `A better match for this question may be in ${better.corpus} (${better.rel}): ask it with --corpus ${better.corpus}.` : `A better match for this question may be in ${better.corpus} (${better.rel}): ask again with corpus: "${better.corpus}".`);
  return lines;
}

/** The machine-readable form of a plan, shared by the CLI --json output and the MCP tools: which libraries were read and which registered ones were not (built-in marked). */
export function planJson(plan: SearchPlan, hidden: ReadonlySet<string> = new Set()): { searched: string[]; notSearched: Array<{ id: string; root?: string; builtin?: true; sensitive?: true }> } {
  return { searched: plan.searched.map((c) => c.id), notSearched: plan.notSearched.map((c) => ({ id: c.id, ...(hidden.has(c.id) ? { sensitive: true as const } : c.root ? { root: c.root } : {}), ...(c.builtin ? { builtin: true as const } : {}) })) };
}

/** Below this share of the question's words matched, the passages found are "weak": another library may fit better. */
const WEAK_COVER = 0.9;
/** A library that was not searched has to beat the weak result by this much (and clear MIN_COVER itself) before it is suggested. */
const BETTER_MARGIN = 0.15; const BETTER_MIN_COVER = 0.6;
/** An out-of-scope built-in docs library that covers at least this much of the question is named even when the searched passages are strong too (a tie is not "better", so the line says "also matches"). */
const ALSO_MIN_COVER = 0.9;
/** The cross-check behind "a better match may be in X": when the passages found here are weak (or none), the libraries that were NOT searched (the built-in docs too) are probed with
 *  words only (no sgrep: cheap) and one is named if its best passage covers clearly more of the question. 0.1.2: the out-of-scope built-in docs are also named when they cover the question
 *  strongly (>= ALSO_MIN_COVER) even though the searched passages are strong as well: "how do I add a hook?" matched a user's manual on the words "add" and "hook" at full coverage, so the
 *  documented answer was never mentioned. Never changes what was returned; it only says where else to look. */
function betterElsewhere(cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, query: string, hits: Hit[], plan: SearchPlan, excluding?: Exclusion): Better | null {
  if (plan.reason === 'corpus') return null;   // the user named the library: no second-guessing
  const top = hits.reduce((m, h) => Math.max(m, h.cover), 0); const weak = top < WEAK_COVER;
  const searched = new Set(plan.searched.map((c) => c.id)); let best: Better | null = null; let also: Better | null = null;
  for (const c of cfg.corpora) {
    if (searched.has(c.id)) continue;
    if (!weak && !c.builtin) continue;
    let h: Hit | undefined; try { h = searchCorpus({ ...c, semantic: false }, query, 3, store, env, undefined, excluding?.dropped(c))[0]; } catch { continue; }
    if (!h) continue;
    if (weak && h.cover >= BETTER_MIN_COVER && h.cover >= top + BETTER_MARGIN && (!best || h.cover > best.cover)) best = { corpus: c.id, title: c.title ?? c.id, rel: h.rel, cover: h.cover };
    else if (c.builtin && hits.length && h.cover >= ALSO_MIN_COVER) also = { corpus: c.id, title: c.title ?? c.id, rel: h.rel, cover: h.cover, also: true };
  }
  return best ?? also;
}

/** `rerankFetch`: the `fetch` the reranker call uses (tests inject a fake; default: the global one). */
export interface OpenLibraryOptions { rerankFetch?: typeof fetch; /** how the built-in embedder is run (hosts: where its worker file is; tests: a stand-in runtime) */ local?: LocalOpts }

export function openLibrary(cfg: LibrarianConfig = loadConfig(), env: NodeJS.ProcessEnv = process.env, lo: OpenLibraryOptions = {}): Library {
  const store = storeRoot(cfg, env);
  // Default scope (no --corpus): see resolveScope. The built-in nexus-cortex docs join the default scope ONLY when the user has configured no corpus of
  // their own (a fresh install) — a company SOP library must not be answered from the harness manual. `--corpus cortex-docs` always works.
  const pick = (opts: { corpus?: string; all?: boolean; cwd?: string } = {}) => (opts.corpus ? cfg.corpora.filter((c) => c.id === opts.corpus) : resolveScope(cfg, opts.cwd ?? process.cwd(), opts.all === true).corpora);
  /** The metadata a search of this library works with: nothing for a library without a `metadata` block (its hits carry no `meta`), the stored readings for one with a block (and the filter's test when `filter` is given); 'left-out' = a filter was given and this library has no block, so it cannot be searched with it. */
  const metaFor = (c: CorpusConfig, filter: MetaFilter | undefined): SearchMeta | undefined | 'left-out' => {
    const rm = resolveMetadata(cfg, c); if (!rm) return filter ? 'left-out' : undefined;
    return { docs: metaView(store, c.id)?.docs ?? new Map(), ...(filter ? { test: compileMetaFilter(filter, rm) } : {}) };
  };
  /** How many passages one library hands on: what this search would take (`take`), or with a `fusedDepth` that many, never fewer than the `k` asked for (0.13.1). */
  const handOn = (c: CorpusConfig, k: number, take: number): number => { const f = poolSettings(c).fusedDepth; return f === undefined ? take : Math.max(k, f); };
  const search = (query: string, opts: SearchOptions = {}): Hit[] => {
    const k = Math.max(1, Math.min(opts.k ?? 6, 20)); const merged: Hit[] = [];
    // lexical: skip the semantic leg for this call (no sgrep process: a caller on a latency budget, e.g. a per-prompt pointer, must never wait on a cold semantic index)
    const take = Math.max(opts.perFile ? k * 4 : k, opts.pool ? Math.min(Math.floor(opts.pool), 60) : 0);
    for (const c of pick(opts)) { const mo = metaFor(c, opts.meta); if (mo === 'left-out') continue; const p = withPool(cfg, c); merged.push(...searchCorpus(opts.lexical ? { ...p, semantic: false } : p, query, handOn(p, k, take), store, env, mo, opts.excluding?.dropped(c))); }
    const ranked = merged.sort((a, b) => b.score - a.score); const sorted = opts.refine ? opts.refine(ranked) : ranked;
    const kept = opts.perFile ? sorted.filter((h, i) => sorted.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile!) : sorted;
    const found = kept.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
    // a caller that names a reader never gets the passages as they are: the same step as `searchAsync`'s
    return opts.reader ? shownTo(cfg, found, opts.guarding ?? guarding(env, opts.cwd), opts.reader) : found;
  };
  // The same search with the neural leg. It mirrors `search` above (the per-library result comes from retrieve.ts searchAsync, which IS the synchronous search when no embedding block applies); one question is embedded once, however many libraries are read.
  const searchAsync = async (query: string, opts: SearchOptions = {}): Promise<{ hits: Hit[]; note?: string; rerank?: RerankInfo; redaction?: RedactionNotice }> => {
    const g = opts.guarding ?? guarding(env, opts.cwd);
    /** the result as the reader may see it, with what was done said (nothing changes when there was no finding) */
    const out = (r: { hits: Hit[]; note?: string; rerank?: RerankInfo }): { hits: Hit[]; note?: string; rerank?: RerankInfo; redaction?: RedactionNotice } => {
      const hits = opts.reader ? shownTo(cfg, r.hits, g, opts.reader) : r.hits; const redaction = noticeOf(g);
      return { ...r, hits, ...(redaction ? { redaction } : {}) };
    };
    const k = Math.max(1, Math.min(opts.k ?? 6, 20)); const merged: Hit[] = []; const extras: Hit[] = []; const notes: string[] = []; const ctx: NeuralCtx = { queries: new Map(), guarding: g, ...(lo.local ? { local: lo.local } : {}) };
    const picked = pick(opts);
    // a top-level `rerank` block (and only then): the fused top passages are reranked, so the candidate list must be at least that long. Without a block `rr` is `none` and nothing below differs from before.
    const rr = cfg.rerank ? resolveRerank(cfg, picked, env) : ({ kind: 'none' } as const);
    const take = Math.max(opts.perFile ? k * 4 : k, opts.pool ? Math.min(Math.floor(opts.pool), 60) : 0, rr.kind === 'on' && !opts.lexical ? rr.s.topN : 0);
    const none: string[] = []; const unread: string[] = [];
    for (const c of picked) {
      const mo = metaFor(c, opts.meta); if (mo === 'left-out') { none.push(c.id); continue; } if (opts.meta && mo && mo.docs.size === 0) unread.push(c.id);
      const p = withPool(cfg, c); const r = await searchCorpusAsync(opts.lexical ? { ...p, semantic: false } : p, cfg, query, handOn(p, k, take), store, env, ctx, mo, opts.excluding?.dropped(c)); merged.push(...r.hits); if (r.extra) extras.push(...r.extra); if (r.note) notes.push(r.note);
    }
    if (none.length) notes.push(`Not searched because the metadata filter cannot apply (no metadata block): ${none.join(', ')}.`);
    if (unread.length) notes.push(`No document of ${unread.join(', ')} has its metadata read yet, so the metadata filter matched nothing there: run nexus-librarian index.`);
    const ranked = merged.sort((a, b) => b.score - a.score); const sorted = opts.refine ? opts.refine(ranked) : ranked;
    const perFileCut = (list: Hit[]): Hit[] => (opts.perFile ? list.filter((h, i) => list.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile!) : list);
    const kept = perFileCut(sorted);
    if (rr.kind === 'none') return out({ hits: kept.slice(0, k).map((h, i) => ({ ...h, n: i + 1 })), ...(notes.length ? { note: notes.join(' ') } : {}) });
    // (0.13.2) with a reranker the per-document step (`refine`) runs AFTER it, so the reranker's window is cut from the passages before the step; `kept` (the step first) stays what a skipped or failed reranker returns
    const rk = await rerankHits(rr, query, kept, k, { env, guarding: g, ...(opts.refine ? { perDocument: { candidates: perFileCut(ranked), reduce: opts.refine } } : {}), ...(opts.lexical ? { lexical: true } : {}), ...(extras.length ? { extra: extras.sort((a, b) => b.score - a.score) } : {}), ...(lo.rerankFetch ? { fetchFn: lo.rerankFetch } : {}), ...(lo.local ? { local: lo.local } : {}) }); if (rk.note) notes.push(rk.note);
    return out({ hits: rk.hits, ...(notes.length ? { note: notes.join(' ') } : {}), rerank: rk.info });
  };
  return {
    cfg,
    list: (o = {}) => {
      const anyRoot = cfg.corpora.some((c) => c.root);
      const scoped = anyRoot ? new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id)) : null;
      return cfg.corpora.map((c) => ({ id: c.id, title: (c.title ?? c.id) + (c.builtin ? ' (built-in)' : ''), paths: c.paths, ...(c.builtin ? { builtin: true as const } : {}), ...(scoped ? { ...(c.root ? { root: c.root } : {}), inScope: scoped.has(c.id), everywhere: c.everywhere === true } : {}) }));
    },
    search,
    searchAsync,
    graph: (hits, plan, viewer, excluding) => graphForHits(cfg, store, env, hits, plan.searched.map((e) => e.id), viewer, excluding),
    exclusion: (names, opts = {}) => resolveExclusion(cfg, env, names, pick(opts), opts.reader, opts.guarding ?? guarding(env, opts.cwd)),
    entity: (ref, only, viewer) => entityOf(cfg, store, env, ref, only, viewer),
    related: (target, only, viewer) => relatedOf(cfg, store, env, target, only, viewer),
    plan: (opts = {}) => planSearch(cfg, opts),
    better: (query, hits, plan, excluding) => betterElsewhere(cfg, store, env, query, hits, plan, excluding),
    pending: (plan, excluding) => plan.searched.flatMap((p) => { const c = cfg.corpora.find((x) => x.id === p.id); if (!c) return []; const idx = buildIndex(c, store);
      const n = pendingWithout(cfg, env, c, { pending: idx.pending, total: idx.extractTotal }, excluding?.dropped(c), (f, e) => { try { const st = fs.statSync(f); return st.mtimeMs === e.mtimeMs && st.size === e.size; } catch { return false; } });
      return n.pending > 0 ? [{ corpus: c.id, ...n }] : []; }),
    // (0.13.0) a caller that names no `k` gets `answer.passages` passages; without that setting nothing changes
    ask: async (query, o) => { const reads = answerReads(cfg.answer); const asked = o?.k === undefined && reads.passagesSet ? { ...o, k: reads.passages } : o;
      const { reader, ...opts } = (asked ?? {}) as Omit<SearchOptions, 'perFile'>; const g = opts.guarding ?? guarding(env, opts.cwd);
      const found = await searchAsync(query, { ...opts, guarding: g }); const hits = reader ? shownTo(cfg, found.hits, g, reader) : found.hits; const plan = planSearch(cfg, opts);
      let better = betterElsewhere(cfg, store, env, query, found.hits, plan, opts.excluding); if (better && !openToReader(cfg, [better.corpus], reader).length) better = null;
      // a library marked `sensitive` never sends a passage to an answer model that is not on this machine or a private network: the answer stays extractive and says so
      const sens = plan.searched.some((p) => cfg.corpora.find((c) => c.id === p.id)?.sensitive === true); const blocked = sens && cfg.answer?.provider === 'openai-compatible' && !isPrivateEndpoint(cfg.answer.baseUrl);
      // (the answer model's copy of a passage is masked from the stored one, with the reader's limits on top: never from the reader's copy)
      const stored = new Map(found.hits.map((h) => [sourceKey(h), h]));
      let answer = await makeAnswer(query, hits, blocked ? { ...cfg.answer, provider: 'extractive' } : cfg.answer, env, fetch, plan.searched.map((c) => c.id), { guarding: g, contextFor: (h) => hitContext(h, cfg.corpora.find((c) => c.id === h.corpus)), storedFor: (h) => stored.get(sourceKey(h)) ?? h, ...(reader ? { reader } : {}), ...(reader?.point === 'agent' ? {} : { mapBack: true }), ...(reader?.point === 'person' ? { ownQuestion: false } : {}) });
      // (an extractive answer is sentences of passages that have passed the guard above, with their context: it is composed, not source text. A model's words are checked)
      if (reader) answer = found.hits.length && !hits.length ? { text: withheldSentence(g), mode: 'extractive', sources: [] } : answer.mode === 'extractive' ? { ...answer, text: composed(g, reader, answer.text) } : { ...answer, text: forReader(g, reader, answer.text, {}, 'answer') ?? withheldSentence(g) };
      if (blocked) answer = { ...answer, note: 'a library searched here is marked sensitive and the answer model is not on this machine or a private network, so no passage was sent to it; showing the extracted passages' };
      const redaction = noticeOf(g);
      return { hits, plan, better, ...(found.note ? { note: found.note } : {}), ...(found.rerank ? { rerank: found.rerank } : {}), answer: redaction ? { ...answer, redaction } : answer, ...(redaction ? { redaction } : {}) }; },
  };
}

/** One line of an answer's list of sources. */
const sourceLine = (s: Answer['sources'][number]): string => (s.cite ? `[${s.n}] ${s.cite}` : `[${s.n}] ${s.rel}${s.heading ? ' › ' + s.heading : ''}:${s.start}-${s.end}`);
/** The text of an answer as this reader may see it, and the parts of it that are composed from guarded text (a face that checks the printed whole leaves those alone). The sources' paths are checked on their own, then the
 *  lines are composed from the checked parts. */
export function answerForReader(a: Answer, g: Guarding, reader: Reader): { text: string; parts: string[] } {
  const sources = a.sources.map((s) => ({ ...s, rel: forReader(g, reader, s.rel) ?? '[WITHHELD]' }));
  return { text: formatAnswer({ ...a, sources }), parts: [...(a.mode === 'extractive' ? a.text.split('\n') : []), ...sources.map((s) => sourceLine(s))] };
}
export function formatAnswer(a: Answer): string {
  const src = a.sources.map((s) => sourceLine(s)).join('\n');
  return `${a.text}${a.note ? `\n\n(${a.note})` : ''}${a.redaction ? `\n\n(${a.redaction.sentence})` : ''}${src ? `\n\nSources\n${src}` : ''}`;
}
