// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The neural leg, three faces: the QUERY side (embed the question, scan the stored vectors; the outcome of every call is recorded per library, like sgrep's), the REPORT side (what `status` and `doctor`
 *  say about it, with and without probing the endpoint) and the INDEX side (`nexus-librarian index` embeds incrementally, shows an estimate and refuses to send passages off this machine without --yes).
 *  Everything here is reached only when an `embedding` block applies to the library; without one no function of this file runs. */
import path from 'node:path';
import type { Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig, SemanticEngine } from './config.js';
import { DEFAULT_RATE_LIMIT_WAIT_MS, embedQuery, embedTexts, EmbedError, engineOf, resolveEmbedding, safeToEmbed, toEmbedError, joinedInput, type EmbedPassage, type EmbeddingSettings } from './embed.js';
import type { RedactionNotice, ScanContext } from './redact/index.js';
import { aboveOf } from './carry.js';
import { withinOf } from './wholeDocument.js';
import { guarding, noticeOf, passageContext, type Guarding } from './redaction.js';
import { metaView } from './metaStore.js';
import { coldWaitOf, getLocalEmbedder, DEFAULT_LOAD_TIMEOUT_MS, type LocalOpts } from './embed/localEmbedder.js';
import { localFacts, localProblem, type LocalFacts } from './embed/localStatus.js';
import { embedderIdentityOf } from './embed/identity.js';
import { sgrepBinary, type SgrepHint } from './sgrep.js';
import { buildIndex } from './store.js';
import { alignChunks, chunkKeys, embedParts, encodeRow, localIdentityMismatch, readVectors, taskOf, topK, vectorCompat, vectorReusable, writeVectors, type EmbedderIdentity, type FoundIdentity, type VectorMeta, type VectorRow, type VectorTask } from './vectors.js';
import { documentTitles } from './embedTitle.js';

export interface NeuralCtx { /** the redaction policy and tally of this search (default: read from the environment) */ guarding?: Guarding; /** one question is embedded once per search, whatever the number of libraries that share the endpoint */ queries: Map<string, Promise<Float32Array>>; fetchFn?: typeof fetch; sleep?: (ms: number) => Promise<void>; /** how the built-in embedder is run (tests, hosts) */ local?: LocalOpts; }

/** How the last neural call for a library went. `absent` = no vector for any current passage (run `index`); `reindex` = vectors exist but cannot answer (model, dimension, prefix or endpoint changed, or the file is damaged). */
export type NeuralOutcomeState = 'ok' | 'absent' | 'reindex' | 'timeout' | 'error';
export interface NeuralOutcome { state: NeuralOutcomeState; ms: number; hits: number; at: string; /** why, for a state that is not ok */ message?: string; /** the built-in embedder only: the one thing to do about it */ fix?: string; /** set when the built-in embedder (not an endpoint) answered or failed */ provider?: 'local'; /** ok only: passages without a vector yet, and the number of passages */ missing?: number; total?: number }
const health = new Map<string, NeuralOutcome>();
const MAX_LIBS = 50;
function record(id: string, o: Omit<NeuralOutcome, 'at'>): NeuralOutcome {
  const full = { ...o, at: new Date().toISOString() }; health.delete(id); health.set(id, full);
  while (health.size > MAX_LIBS) { const oldest = health.keys().next().value; if (oldest === undefined) break; health.delete(oldest); }
  return full;
}
/** The recorded outcome of the last neural call per library (a copy). Per process and per worker thread. */
export function neuralHealth(): Record<string, NeuralOutcome> { return Object.fromEntries([...health].map(([k, v]) => [k, { ...v }])); }
export function resetNeuralHealth(): void { health.clear(); }

/** The context of every passage to be embedded, by content key: `passageContext`, the same parts every other route builds it from. The same words under two lead-ins are one passage to the embedder: any label above one of
 *  them counts. */
export function passageContexts(corpus: CorpusConfig, store: string, chunks: Chunk[], keys: readonly string[]): Map<string, ScanContext> {
  const meta = metaView(store, corpus.id)?.docs; const out = new Map<string, ScanContext>();
  chunks.forEach((c, i) => {
    const above = aboveOf(chunks, c); const within = withinOf(chunks, c); const have = out.get(keys[i]!);
    if (have) {
      const more = within ? { within: [...(have.within ?? []), ...within] } : {};
      if ((above !== undefined && have.above === undefined) || within) out.set(keys[i]!, { ...have, ...(above !== undefined && have.above === undefined ? { above } : {}), ...more });
      return;
    }
    const file = c.loc?.src ?? c.file; const m = meta?.get(file);
    out.set(keys[i]!, passageContext({ library: corpus.id, path: corpus.paths.map((r) => path.relative(r, file)).find((x) => !x.startsWith('..')) ?? file, heading: c.heading, ...(c.loc?.headingPath ? { headingPath: c.loc.headingPath } : {}), ...(m?.department ? { department: m.department } : {}), ...(m?.class ? { documentClass: m.class } : {}), ...(corpus.sensitive === true ? { sensitive: true } : {}), ...(above !== undefined ? { above } : {}), ...(within ? { within } : {}) }));
  });
  return out;
}

/** The passages the neural leg proposes for a question (best first) and how the call went. The best `depth` by similarity are candidates; those under `semanticMin` carry `fill`: retrieve.ts keeps them out of the list and out of the fusion and offers them to a reranker; they are returned only when at least one passage cleared the floor (a question the library has nothing on gets nothing). `outcome.hits` counts the passages that cleared the floor. Never throws: every failure is an outcome. */
export async function neuralHits(corpus: CorpusConfig, s: EmbeddingSettings, query: string, chunks: Chunk[], store: string, env: NodeJS.ProcessEnv, ctx: NeuralCtx, depth: number, allow?: (c: Chunk) => boolean): Promise<{ hits: Array<{ chunk: Chunk; score: number; /** under `semanticMin`: a candidate that only fills the pool */ fill?: true }>; outcome: NeuralOutcome }> {
  const t0 = Date.now(); const done = (state: NeuralOutcomeState, hits: number, extra: Partial<NeuralOutcome> = {}): NeuralOutcome => record(corpus.id, { state, ms: Date.now() - t0, hits, ...extra });
  const rd = readVectors(store, corpus.id);
  if (rd.state === 'absent') return { hits: [], outcome: done('absent', 0, { message: 'no vectors are built for this library yet' }) };
  if (rd.state === 'corrupt') return { hits: [], outcome: done('reindex', 0, { message: rd.reason }) };
  const set = rd.set; const why = vectorCompat(set.meta, s); if (why) return { hits: [], outcome: done('reindex', 0, { message: why, ...(s.provider === 'local' ? { provider: 'local' as const, fix: reindexFix(corpus.id, why) } : {}) }) };
  const al = alignChunks(set, corpus, store, chunks); if (al.embedded === 0) return { hits: [], outcome: done('absent', 0, { message: 'no stored vector matches a current passage' }) };
  const local = s.provider === 'local'; const mark: Partial<NeuralOutcome> = local ? { provider: 'local' } : {};
  // the question passes the policy before it is embedded, for the library that is being searched
  const g = ctx.guarding ?? guarding(env); const context = { library: corpus.id, ...(corpus.sensitive === true ? { librarySensitive: true } : {}) };
  const asked = safeToEmbed(s, query, g, context, 'query');
  if (asked.refused || asked.blocked) return { hits: [], outcome: done('error', 0, { ...mark, message: asked.refused ?? 'the question may not be sent to this endpoint (redaction policy)' }) };
  const id = `${s.provider ?? ''}|${s.baseUrl}|${s.model}|${s.dimensions ?? ''}|${s.queryPrefix}|${local ? `${s.local!.modelDir}|${s.local!.modelFile}|${s.local!.pooling}|${s.local!.maxTokens}|` : ''}${asked.text}`;
  const p = ctx.queries.get(id) ?? (() => { const q = embedQuery(s, query, { env, guarding: g, context, ...(ctx.fetchFn ? { fetchFn: ctx.fetchFn } : {}), ...(ctx.sleep ? { sleep: ctx.sleep } : {}), ...(ctx.local ? { local: ctx.local } : {}) }); q.catch(() => undefined); ctx.queries.set(id, q); return q; })();
  let qv: Float32Array;
  try { qv = await p; } catch (e) { const ee = e as EmbedError; return { hits: [], outcome: done(ee.state === 'timeout' ? 'timeout' : 'error', 0, { ...mark, message: ee instanceof EmbedError ? ee.message : local ? 'the local embedder failed' : 'the endpoint failed', ...(ee instanceof EmbedError && ee.fix ? { fix: ee.fix } : {}) }) }; }
  // the weights, the tokenizer and the runtime are known once the model has loaded: rows made by another embedder are never searched, even when the model name is the same
  if (local) { const why2 = vectorCompat(set.meta, s, foundOf(s, ctx.local)); if (why2) return { hits: [], outcome: done('reindex', 0, { ...mark, message: why2, fix: reindexFix(corpus.id, why2) }) }; }
  if (qv.length !== set.dim) return { hits: [], outcome: done('reindex', 0, { ...mark, message: `wrong dimension: the ${local ? 'model' : 'endpoint'} returned ${qv.length} numbers and the stored vectors have ${set.dim}` }) };
  const all = topK(set, qv, al, depth, -1, allow ? (i) => allow(chunks[i]!) : undefined); const cleared = all.filter((t) => t.score >= s.semanticMin).length; const top = cleared ? all : [];
  return { hits: top.map((t) => ({ chunk: chunks[t.index]!, score: Math.round(t.score * 1e4) / 1e4, ...(t.score < s.semanticMin ? { fill: true as const } : {}) })), outcome: done('ok', cleared, { missing: al.total - al.embedded, total: al.total }) };
}

/** What the built-in embedder has loaded in this process: the hashes and the runtime (undefined until the model has loaded: nothing is hashed just to answer a question). */
export function foundOf(s: EmbeddingSettings, local?: LocalOpts): FoundIdentity | undefined {
  if (s.provider !== 'local' || !s.local) return undefined;
  const info = getLocalEmbedder(s.local, local).loadedInfo; return info ? { runtime: info.runtime, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256 } : undefined;
}
/** The one line that says what to do about stored vectors the built-in embedder cannot use. */
function reindexFix(id: string, why: string): string {
  return /built through an embedding service/.test(why) ? `run nexus-librarian index ${id} --verify-adopt to keep them if the built-in embedder reproduces them, otherwise nexus-librarian index ${id} --force` : `run nexus-librarian index ${id}${/changed/.test(why) ? ' --force' : ''}`;
}

/** What a search says when the neural leg did not (fully) answer; null when it did. `fallback` names what answered instead. */
export function neuralNote(id: string, o: NeuralOutcome, fallback: string): string | null {
  if (o.state === 'ok') return o.missing ? `${o.missing} of ${o.total} passages of ${id} have no embedding yet and are found by words only (run nexus-librarian index ${id}).` : null;
  const fix = o.fix ? ` Fix: ${o.fix}.` : '';
  const why = o.state === 'timeout' ? o.message : o.state === 'absent' ? `${o.message ?? 'no vectors'} (run nexus-librarian index ${id})` : o.state === 'reindex' ? `the stored vectors cannot be used (${o.message}); ${o.fix ?? `run nexus-librarian index ${id}`}` : `${o.provider === 'local' ? 'the built-in embedder could not run' : 'the endpoint failed'}: ${o.message}`;
  return `Neural embeddings were not used for ${id}: ${why}; ${fallback}.${o.state === 'error' ? fix : ''}`;
}
/** The sentence part for what answers instead of the neural leg. */
export const fallbackLabel = (engine: SemanticEngine, env: NodeJS.ProcessEnv, hint?: SgrepHint): string => (engine !== 'embedding' && sgrepBinary(env, hint) ? 'semantic matching used sgrep' : 'results use word matching only');

// ---- the report side (status, doctor) -------------------------------------------------------------------------------------------------------------------------------------------------------------

/** none = no embedding block applies; off = a block exists but is not used (reason); invalid = it cannot be used (reason); absent = no vectors yet; reindex = vectors that cannot answer (reason); ready = vectors match
 *  (endpoint not probed); stale = some passages have no vector yet; ok = the endpoint answered a probe and every passage has a vector; timeout | error = the probe failed. */
export type NeuralState = 'none' | 'off' | 'invalid' | 'absent' | 'reindex' | 'ready' | 'stale' | 'ok' | 'timeout' | 'error';
export interface NeuralReport {
  state: NeuralState; engine: SemanticEngine; reason?: string; model?: string; host?: string; dim?: number; quantize?: 'int8' | 'float32'; /** passages with a vector / passages */ embedded: number; total: number;
  /** 0.13.0, only with `provider: "gemini"`: the task types these settings send */ task?: VectorTask;
  /** a key variable is named and is (not) set in the environment: its value is never shown */ keySet?: boolean; probe?: { state: 'ok' | 'timeout' | 'error'; ms: number; message?: string };
  /** only with the built-in embedder (`provider: "local"`): */ provider?: 'local'; /** the one thing to do about a state that is not ready or ok */ fix?: string; /** the files and runtime found, what the vectors recorded, what is loaded */ local?: LocalFacts;
}

/** The state of the neural leg from the configuration and the stored vectors alone: no network, no embedding call. */
export function neuralReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, env: NodeJS.ProcessEnv, chunks: Chunk[], local?: LocalOpts): NeuralReport {
  const engine = engineOf(cfg, corpus); const r = resolveEmbedding(cfg, corpus, env); const base = { engine, embedded: 0, total: chunks.length };
  if (r.kind === 'none') return { ...base, state: 'none' };
  if (r.kind === 'off') return { ...base, state: 'off', reason: r.reason };
  if (r.kind === 'invalid') return { ...base, state: 'invalid', reason: r.reason };
  const s = r.s; const task = taskOf(s); const id = { model: s.model, host: s.host, ...(task ? { task } : {}), ...(s.apiKeyEnv ? { keySet: !!env[s.apiKeyEnv] } : {}) };
  const rd = readVectors(store, corpus.id);
  if (s.provider === 'local') return localReport(corpus, s, { ...base, ...id }, rd, store, chunks, local);
  if (rd.state === 'absent') return { ...base, ...id, state: 'absent', reason: 'no vectors are built yet' };
  if (rd.state === 'corrupt') return { ...base, ...id, state: 'reindex', reason: rd.reason };
  const meta = rd.set.meta; const why = vectorCompat(meta, s);
  const shown = { ...base, ...id, dim: meta.dim, quantize: meta.quantize };
  if (why) return { ...shown, state: 'reindex', reason: why };
  const al = alignChunks(rd.set, corpus, store, chunks);
  if (chunks.length && al.embedded === 0) return { ...shown, state: 'absent', reason: 'no stored vector matches a current passage' };
  return { ...shown, embedded: al.embedded, state: al.embedded < al.total ? 'stale' : 'ready' };
}

/** The report of a library that uses the built-in embedder: what is missing on this machine comes first (nothing can be embedded without it), then the state of the stored vectors, each with its one-line fix. Loads nothing. */
function localReport(corpus: CorpusConfig, s: EmbeddingSettings, base: Pick<NeuralReport, 'engine' | 'embedded' | 'total' | 'model' | 'host'>, rd: ReturnType<typeof readVectors>, store: string, chunks: Chunk[], local?: LocalOpts): NeuralReport {
  const meta = rd.state === 'ok' ? rd.set.meta : undefined; const facts = localFacts(s, meta, { ...(local ? { local } : {}) }); const mk = { provider: 'local' as const, local: facts };
  const shown = { ...base, ...mk, ...(meta ? { dim: meta.dim, quantize: meta.quantize } : {}) };
  const bad = localProblem(facts); if (bad) return { ...shown, state: 'error', reason: bad.reason, fix: bad.fix };
  if (rd.state === 'absent') return { ...shown, state: 'absent', reason: 'no vectors are built yet', fix: `run nexus-librarian index ${corpus.id}` };
  if (rd.state === 'corrupt') return { ...shown, state: 'reindex', reason: rd.reason, fix: `run nexus-librarian index ${corpus.id} --force` };
  const why = vectorCompat(rd.set.meta, s, facts.found);
  if (why) return { ...shown, state: 'reindex', reason: why, fix: reindexFix(corpus.id, why) };
  const al = alignChunks(rd.set, corpus, store, chunks);
  if (chunks.length && al.embedded === 0) return { ...shown, state: 'absent', reason: 'no stored vector matches a current passage', fix: `run nexus-librarian index ${corpus.id}` };
  return { ...shown, embedded: al.embedded, state: al.embedded < al.total ? 'stale' : 'ready', ...(al.embedded < al.total ? { fix: `run nexus-librarian index ${corpus.id}` } : {}) };
}

/** Run one real embedding call (the fixed probe question) against a report that is `ready` or `stale`; any other report is returned as it is. */
export async function probeNeural(cfg: LibrarianConfig, corpus: CorpusConfig, env: NodeJS.ProcessEnv, report: NeuralReport, probeQuery: string, o: { fetchFn?: typeof fetch; sleep?: (ms: number) => Promise<void>; local?: LocalOpts } = {}): Promise<NeuralReport> {
  if (report.state !== 'ready' && report.state !== 'stale') return report;
  const r = resolveEmbedding(cfg, corpus, env); if (r.kind !== 'on') return report;
  const t0 = Date.now();
  if (r.s.provider === 'local') return probeLocal(corpus.id, r.s, report, probeQuery, o.local, t0);
  try {
    const v = await embedQuery(r.s, probeQuery, { env, ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), ...(o.sleep ? { sleep: o.sleep } : {}) }); const ms = Date.now() - t0;
    if (report.dim !== undefined && v.length !== report.dim) return { ...report, state: 'reindex', reason: `wrong dimension: the endpoint returned ${v.length} numbers and the stored vectors have ${report.dim}`, probe: { state: 'error', ms, message: 'wrong dimension' } };
    return { ...report, state: report.state === 'stale' ? 'stale' : 'ok', probe: { state: 'ok', ms } };
  } catch (e) {
    const ee = e as EmbedError; const timeout = ee instanceof EmbedError && ee.state === 'timeout';
    return { ...report, state: timeout ? 'timeout' : 'error', probe: { state: timeout ? 'timeout' : 'error', ms: Date.now() - t0, message: ee instanceof EmbedError ? ee.message : 'the endpoint failed' } };
  }
}

/** The probe of the built-in embedder: load the model (the one slow step, paid here so `doctor` shows what a first question would wait for), compare the weights and tokenizer with what the vectors recorded, then embed the fixed question. */
async function probeLocal(id: string, s: EmbeddingSettings, report: NeuralReport, probeQuery: string, local: LocalOpts | undefined, t0: number): Promise<NeuralReport> {
  const em = getLocalEmbedder(s.local!, local);
  try {
    await em.prepare({ retry: true, timeoutMs: DEFAULT_LOAD_TIMEOUT_MS, ...coldWaitOf(local) });
    const facts = localFacts(s, undefined, { ...(local ? { local } : {}) }); const rec = report.local?.recorded; const found = foundOf(s, local);
    const why = rec ? localIdentityMismatch({ ...(rec.pooling ? { pooling: rec.pooling as 'cls' | 'mean' } : {}), ...(rec.maxTokens !== undefined ? { maxTokens: rec.maxTokens } : {}), ...(rec.precision ? { precision: rec.precision } : {}), ...(rec.modelSha256 ? { modelSha256: rec.modelSha256 } : {}), ...(rec.tokenizerSha256 ? { tokenizerSha256: rec.tokenizerSha256 } : {}), ...(rec.runtime ? { runtime: rec.runtime } : {}) }, s, found) : null;
    const withFacts = { ...report, local: { ...facts, ...(report.local?.recorded ? { recorded: report.local.recorded } : {}) } };
    if (why) return { ...withFacts, state: 'reindex', reason: why, fix: reindexFix(id, why), probe: { state: 'error', ms: Date.now() - t0, message: why } };
    const t1 = Date.now(); const v = await embedQuery(s, probeQuery, { env: {}, ...(local ? { local } : {}) }); const ms = Date.now() - t1;
    if (report.dim !== undefined && v.length !== report.dim) return { ...withFacts, state: 'reindex', reason: `wrong dimension: the model returned ${v.length} numbers and the stored vectors have ${report.dim}`, probe: { state: 'error', ms, message: 'wrong dimension' } };
    return { ...withFacts, state: report.state === 'stale' ? 'stale' : 'ok', probe: { state: 'ok', ms } };
  } catch (e) {
    const ee = toEmbedError(e); const timeout = ee.state === 'timeout';
    return { ...report, state: timeout ? 'timeout' : 'error', reason: ee.message, ...(ee.fix ? { fix: ee.fix } : {}), probe: { state: timeout ? 'timeout' : 'error', ms: Date.now() - t0, message: ee.message } };
  }
}

// ---- the index side ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface EmbedIndexOptions {
  /** the person agreed that passages leave this machine for an endpoint that is not on a private network */ yes?: boolean; /** print the estimate, send nothing, write nothing */ dryRun?: boolean; /** ignore the stored vectors and embed everything again */ force?: boolean;
  onProgress?: (p: { done: number; total: number; ms: number }) => void; /** 0.13.0: called before each wait for a rate limit */ onWait?: (w: RateLimitWait) => void; fetchFn?: typeof fetch; sleep?: (ms: number) => Promise<void>; /** how the built-in embedder is run (tests, hosts) */ local?: LocalOpts; /** write what is embedded so far every N batches (default 10) so an interrupted run keeps its progress */ flushEvery?: number;
}
export interface EmbedEstimate { passages: number; chars: number; tokens: number }
/** 0.13.0: one wait for a rate limit: the status the endpoint answered with, how long this wait is, how long the run has waited before it, the limit, and the passages done. */
export interface RateLimitWait { status: number; waitMs: number; waitedMs: number; limitMs: number; done: number; total: number }
/** 0.13.0: the waits for a rate limit are never shorter than what the endpoint asks for, and never shorter than a backoff that starts here, doubles and stops here. */
export const RATE_LIMIT_FIRST_WAIT_MS = 2000;
export const RATE_LIMIT_MAX_BACKOFF_MS = 60000;
/** The one line of a wait (the command line prints it on stderr). */
export const rateLimitLine = (w: RateLimitWait): string => `  embedding: HTTP ${w.status} from the endpoint, waiting ${secondsOf(w.waitMs)} (${secondsOf(w.waitedMs)} of ${secondsOf(w.limitMs)} waited so far); ${w.done} of ${w.total} passages done`;
const secondsOf = (ms: number): string => `${Math.round(ms / 100) / 10} s`;
export interface EmbedIndexResult {
  corpus: string; state: 'none' | 'off' | 'invalid' | 'up-to-date' | 'dry-run' | 'refused' | 'embedded' | 'failed'; /** unique passages (by content key) */ total: number; reused: number; embedded: number; estimate?: EmbedEstimate;
  /** the lines `index` prints (nothing at all when no embedding block applies) */ lines: string[]; /** 0 ok; 1 the endpoint failed; 3 refused, or the settings are unusable */ exitCode: number; ms: number; /** only when something was masked before it was embedded, or withheld from the embedder */ redaction?: RedactionNotice;
}
const num = (n: number): string => n.toLocaleString('en-US');

/** Embed the passages of one library that have no stored vector, in batches, reusing every vector whose content key is unchanged. A first run against an endpoint outside this machine and private networks prints
 *  the estimate and stops unless `yes`; a `sensitive` library never sends anything to such an endpoint. */
export async function embedIndex(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, o: EmbedIndexOptions = {}): Promise<EmbedIndexResult> {
  const t0 = Date.now(); const id = corpus.id; const out = (r: Omit<EmbedIndexResult, 'corpus' | 'ms' | 'exitCode' | 'total' | 'reused' | 'embedded' | 'lines'> & Partial<Pick<EmbedIndexResult, 'exitCode' | 'total' | 'reused' | 'embedded' | 'lines'>>): EmbedIndexResult => ({ corpus: id, total: 0, reused: 0, embedded: 0, lines: [], exitCode: 0, ...r, ms: Date.now() - t0 });
  const r = resolveEmbedding(cfg, corpus, env);
  if (r.kind === 'none') return out({ state: 'none' });
  if (r.kind === 'off') return out({ state: 'off', lines: [`${id}: neural embeddings not built (${r.reason})`] });
  if (r.kind === 'invalid') return out({ state: 'invalid', exitCode: 3, lines: [`${id}: neural embeddings not built: ${r.reason}.${r.refusal ? ' --yes does not change this.' : ''}`] });
  const s = r.s; const isLocal = s.provider === 'local'; let found: FoundIdentity | undefined; let ident: EmbedderIdentity | undefined;
  if (isLocal && !o.dryRun) {
    // the built-in embedder: load it first (an explicit `index` pays for it), so a missing runtime or file is reported before any work, and so the vectors can record which weights made them
    try { const info = await getLocalEmbedder(s.local!, o.local).prepare({ retry: true, timeoutMs: DEFAULT_LOAD_TIMEOUT_MS, ...coldWaitOf(o.local) }); found = { runtime: info.runtime, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256 }; ident = embedderIdentityOf(s, info); }
    catch (e) { const ee = toEmbedError(e); return out({ state: 'failed', exitCode: 1, lines: [`${id}: neural embeddings not built: ${ee.message}.`, ...(ee.fix ? [`  Fix: ${ee.fix}.`] : [])] }); }
  } else if (isLocal) found = foundOf(s, o.local);
  const idx = buildIndex(corpus, store); const keys = chunkKeys(corpus, store, idx.chunks);
  const titleOf = s.provider === 'gemini' ? documentTitles(store, id, idx.chunks) : undefined; const titles = new Map<string, string>();
  const entries = new Map<string, EmbedPassage>(); idx.chunks.forEach((c, i) => { if (!entries.has(keys[i]!)) { entries.set(keys[i]!, embedParts(c, s.documentPrefix)); if (titleOf) titles.set(keys[i]!, titleOf(c)); } });
  const prior = readVectors(store, id); const keep = new Map<string, Uint8Array>(); let priorMeta: VectorMeta | null = null;
  if (prior.state === 'ok' && !o.force && vectorReusable(prior.set.meta, s, found)) { priorMeta = prior.set.meta; for (const k of entries.keys()) { const row = prior.set.rowOf.get(k); if (row !== undefined) keep.set(k, prior.set.raw(row).slice()); } }
  // what may go to the embedder (redaction.ts): a withheld passage gets no vector (it is still found by its words); masking itself happens in embedTexts, on every request
  const g = guarding(env); const contexts = passageContexts(corpus, store, idx.chunks, keys);
  let withheld = 0; let refusal: string | undefined;
  const todo = [...entries].filter(([k]) => !keep.has(k)).filter(([k, t]) => { const r = safeToEmbed(s, t, g, contexts.get(k)!, `embed:${k}`); if (r.refused) refusal = r.refused; if (r.blocked) withheld++; return !r.refused && !r.blocked; });
  const guarded = (lines: string[]): { lines: string[]; redaction?: RedactionNotice } => {
    const n = noticeOf(g);
    return { lines: [...lines, ...(withheld ? [`${id}: ${num(withheld)} passages are not sent to this embedder (redaction policy); they are found by words only.`] : []), ...(n ? [`${id}: ${n.sentence}`] : [])], ...(n ? { redaction: n } : {}) };
  };
  if (refusal !== undefined) return out({ state: 'refused', exitCode: 3, total: entries.size, reused: keep.size, lines: [`${id}: not embedded: ${refusal}. Nothing was sent.`] });
  const chars = todo.reduce((n, [, t]) => n + joinedInput(t).length, 0); const estimate: EmbedEstimate = { passages: todo.length, chars, tokens: Math.ceil(chars / 4) };
  const rows = (): VectorRow[] => [...entries.keys()].filter((k) => keep.has(k)).map((k) => ({ key: k, raw: keep.get(k)! }));
  const info = (dim: number) => ({ model: s.model, endpointHost: s.host, dim, quantize: s.quantize, prefixes: { query: s.queryPrefix, document: s.documentPrefix }, ...(taskOf(s) ? { task: taskOf(s)! } : {}), ...(ident ? { embedder: ident } : {}) });
  const where = isLocal ? 'the built-in embedder (nothing leaves this machine)' : s.private ? s.host : `${s.host}, which is outside this machine and private networks`;
  if (priorMeta && priorMeta.endpointHost !== s.host && !s.private && !o.yes) {
    // 0.13.1: a dry run changes nothing either. 0.3.0 to 0.13.0 skipped this check for --dry-run and then recorded the new host below, so the next question went to it without --yes.
    if (o.dryRun) return out({ state: 'dry-run', total: entries.size, reused: keep.size, estimate, lines: [`${id}: the embedding endpoint would change from ${priorMeta.endpointHost} to ${s.host}, which is outside this machine and private networks: questions would be sent there. Nothing was changed. A run without --dry-run needs --yes.`] });
    // a new endpoint outside this machine receives every later question: `index` is where that is confirmed (nothing is sent now, but the stored vectors would be bound to it)
    return out({ state: 'refused', exitCode: 3, total: entries.size, reused: keep.size, estimate, lines: [`${id}: the embedding endpoint changed from ${priorMeta.endpointHost} to ${s.host}, which is outside this machine and private networks: questions would be sent there. Nothing was changed. If you agree, run again with --yes.`] });
  }
  if (!todo.length) {
    // nothing to send; rewrite only when the stored file no longer matches (passages left the library, or the endpoint host or settings were updated)
    if (!o.dryRun && priorMeta && (priorMeta.count !== keep.size || priorMeta.endpointHost !== s.host || priorMeta.prefixes.query !== s.queryPrefix)) writeVectors(store, id, rows(), info(priorMeta.dim));
    const meta = readVectors(store, id); const dim = meta.state === 'ok' ? meta.set.dim : 0;
    return out({ state: 'up-to-date', total: entries.size, reused: keep.size, ...guarded([entries.size ? `${id}: neural embeddings up to date (${num(entries.size - withheld)} passages${dim ? `, ${s.model}, ${dim}-d, ${s.quantize}` : ''})` : `${id}: no passages to embed`]) });
  }
  const est = `${num(todo.length)} of ${num(entries.size)} passages (${num(keep.size)} reused): about ${num(chars)} characters, roughly ${num(estimate.tokens)} tokens, to ${where}`;
  if (o.dryRun) return out({ state: 'dry-run', total: entries.size, reused: keep.size, estimate, lines: [`${id}: would embed ${est}. Nothing was sent.`] });
  if (!s.private && !o.yes) return out({ state: 'refused', exitCode: 3, total: entries.size, reused: keep.size, estimate, lines: [`${id}: not embedded. It would send ${est}.`, `  Nothing was sent. If you agree, run again with --yes (nexus-librarian index ${id} --yes), or point embedding.baseUrl at a server on this machine or a private network.`] });
  const flushEvery = Math.max(1, o.flushEvery ?? 10); let dim = keep.size && priorMeta ? priorMeta.dim : 0; let batches = 0; let done = 0;
  const flush = (): void => { if (dim) writeVectors(store, id, rows(), info(dim)); };
  const limitMs = isLocal ? 0 : s.rateLimitWaitMs ?? DEFAULT_RATE_LIMIT_WAIT_MS; let waited = 0; const sleep = o.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)));
  /** One batch, waiting out a rate limit (429, or 503 with a time) for as long as the run's limit allows; what is embedded is written before every wait. */
  const embedBatch = async (batch: Array<[string, EmbedPassage]>): Promise<Float32Array[]> => {
    for (let step = 0; ; step++) {
      try {
        return await embedTexts(s, batch.map(([, t]) => t), { env, guarding: g, contexts: batch.map(([k]) => contexts.get(k)), sources: batch.map(([k]) => `embed:${k}`), timeoutMs: s.indexTimeoutMs, retries: 3, backoffMs: 400, priority: 'index', ...(titleOf ? { task: 'document' as const, titles: batch.map(([k]) => titles.get(k)) } : {}), ...(limitMs > 0 ? { deferRateLimit: true } : {}), ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), ...(o.sleep ? { sleep: o.sleep } : {}), ...(o.local ? { local: o.local } : {}) });
      } catch (e) {
        if (limitMs <= 0 || !(e instanceof EmbedError) || !e.rateLimited) throw e;
        const asked = e.retryAfterMs ?? 0; const left = limitMs - waited;
        if (Math.max(asked, 1000) > left) throw new EmbedError('error', `${e.message}; waiting ${asked > left ? `the ${secondsOf(asked)} it asks for ` : 'longer '}would pass the limit of ${secondsOf(limitMs)} (embedding.rateLimitWaitMs; ${secondsOf(waited)} already waited)`, e.status);
        const waitMs = Math.min(left, Math.max(asked, Math.min(RATE_LIMIT_MAX_BACKOFF_MS, RATE_LIMIT_FIRST_WAIT_MS * 2 ** step)));
        flush(); o.onWait?.({ status: e.status!, waitMs, waitedMs: waited, limitMs, done, total: todo.length }); await sleep(waitMs); waited += waitMs;
      }
    }
  };
  try {
    for (let i = 0; i < todo.length; i += s.batch) {
      const batch = todo.slice(i, i + s.batch); const tb = Date.now();
      const vecs = await embedBatch(batch);
      const d = vecs[0]!.length;
      if (!dim) dim = d; else if (d !== dim) throw new EmbedError('error', `the ${isLocal ? 'model' : 'endpoint'} returned ${d}-dimension vectors and the stored ones have ${dim}: run nexus-librarian index ${id} --force to embed everything again`);
      batch.forEach(([k], j) => keep.set(k, encodeRow(vecs[j]!, s.quantize))); done += batch.length;
      o.onProgress?.({ done, total: todo.length, ms: Date.now() - tb });
      if (++batches % flushEvery === 0) flush();
    }
  } catch (e) {
    try { flush(); } catch { /* the disk refused the write: the reason for the stop is the one to report */ }
    const msg = e instanceof EmbedError ? e.message : String((e as Error)?.message ?? e).slice(0, 120);
    return out({ state: 'failed', exitCode: 1, total: entries.size, reused: keep.size - done, embedded: done, estimate, lines: [`${id}: embedding stopped after ${num(done)} of ${num(todo.length)} passages: ${msg}. What was embedded is kept; run nexus-librarian index ${id} again to continue.`, ...(e instanceof EmbedError && e.fix ? [`  Fix: ${e.fix}.`] : [])] });
  }
  flush();
  return out({ state: 'embedded', total: entries.size, reused: keep.size - done, embedded: done, estimate, ...guarded([`${id}: embedded ${num(done)} passages (${num(keep.size - done)} reused) with ${s.model}, ${dim}-d ${s.quantize}, ${Date.now() - t0} ms`]) });
}
