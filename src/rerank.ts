// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Optional reranking: the settings of a top-level `rerank` block (validated, privacy-checked), the client of a `cohere-compatible` (`POST {baseUrl}/rerank` with `{ model, query, documents, top_n }`), `tei`
 *  (`{ query, texts }`) or `workers-ai` (0.13.1: `POST {baseUrl}/{model}` with `{ query, contexts: [{ text }] }`) endpoint, and the arithmetic that puts the reranker's opinion next to the fused order. Nothing here runs unless a block is configured, and only on the asynchronous search path
 *  (`Library.searchAsync` / `ask`): the synchronous search is never touched. The API key is read from the environment variable NAMED by `apiKeyEnv` at call time, sent in the Authorization header and nowhere
 *  else (never logged, never stored, never in an error message or a result). Package-level kill switch: LIBRARIAN_NO_RERANK=1. A reranker that fails in any way leaves the fused order as it is, and says so. */
import path from 'node:path';
import { isPrivateEndpoint } from './answer.js';
import type { CorpusConfig, LibrarianConfig, RerankConfig } from './config.js';
import { LocalEmbedError } from './embed/localBackend.js';
import { getLocalReranker, type LocalOpts } from './embed/localEmbedder.js';
import { loadRerankFacts, localRerankFacts, type LocalRerankFacts, type LocalRerankSettings } from './embed/rerankStatus.js';
import { runtimeTelemetryLine } from './embed/runtimeTelemetry.js';
import { SIMILARITY, type Hit } from './retrieve.js';
import type { ScanContext } from './redact/index.js';
import { forModel, guarding, hitContext, maskPassage, sourceKey, type Guarding, type PassageParts } from './redaction.js';

export const DEFAULT_RERANK_TOP_N = 24;
export const DEFAULT_RERANK_BLEND = 0.5;
export const DEFAULT_RERANK_MAX_CHARS = 2000;
export const DEFAULT_RERANK_TIMEOUT_MS = 6000;
/** 0.13.1, `provider: "workers-ai"`: the default address, `{accountId}` filled from the block. */
export const WORKERS_AI_BASE_URL = 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run';
/** 0.13.1: the most `keepFused` may be. */
export const MAX_KEEP_FUSED = 20;
/** The default of `documentSlots`: how many of the first documents of a one-result-per-document search are sure of a passage in the reranker's window. Never more than half of `topN`, rounded down (0.13.4; 0.13.3's default was
 *  half of `topN`, which is what `"half"` still means, and it cost a long document the places of its later passages). */
export const DEFAULT_RERANK_DOCUMENT_SLOTS = 4;
/** The built-in reranker (`provider: "local"`, 0.12.0): the weights file a cross-encoder export is usually called, 2 threads and pairs of at most 256 tokens (measured: 0.6 s for 12 passages of about 200 tokens), the best 12 passages, and a time limit
 *  that is a second more than a rerank takes on a loaded machine. Pairs go through the model 8 at a time (a larger batch only costs memory). */
export const DEFAULT_LOCAL_RERANK_MODEL_FILE = 'model_int8.onnx';
export const DEFAULT_LOCAL_RERANK_THREADS = 2;
export const DEFAULT_LOCAL_RERANK_MAX_TOKENS = 256;
export const DEFAULT_LOCAL_RERANK_TOP_N = 12;
export const DEFAULT_LOCAL_RERANK_TIMEOUT_MS = 2500;
export const LOCAL_RERANK_BATCH = 8;
/** The host name shown for a reranker that runs inside this process. */
export const LOCAL_RERANK_HOST = 'in-process';
/** 0.13.4: the places of the reranker's window a one-result-per-document search keeps for candidates under the embedding floor, however long the list is (never more than `documentSlots`). */
export const RERANK_RESERVED_CANDIDATES = 4;
/** How many of the best passages of the FUSED order are always kept in the answer window, whatever the reranker thinks (a table scores near zero with a reranker); at most half of the window. */
export const RERANK_FUSED_KEEP = 3;
/** The most candidates under the embedding floor (not admitted by the search) that a reranker may let into one result, however many it likes (0.12.0). */
export const RERANK_MAX_ADMITTED = 2;
/** The fewest passages the search DID admit that the reranker's window must hold before any candidate under the floor may be let in (0.12.1). With one or two the bar is a single score and can be very low: in a thin list a passage the reranker scored far below zero came in. */
export const RERANK_MIN_LISTED_TO_ADMIT = 3;
const MAX_REPLY_BYTES = 1_000_000;
const MAX_QUERY_CHARS = 2000;

export interface RerankSettings {
  provider: 'cohere-compatible' | 'tei' | 'local' | 'workers-ai'; /** 0.13.1, only when set to "similarity" */ blendBy?: 'similarity'; /** 0.13.1, only when set: in place of RERANK_FUSED_KEEP */ keepFused?: number; /** 0.13.3: the number of places (`"half"` and the libraries' own values worked out; absent = the default) */ documentSlots?: number; /** only with provider "local" */ local?: LocalRerankSettings; /** empty for the built-in reranker */ baseUrl: string; /** host[:port] of baseUrl: all that is ever stored or printed of it (a URL may carry a path or a token) */ host: string; /** loopback or private network */ private: boolean;
  model?: string; apiKeyEnv?: string; topN: number; blend: number; maxChars: number; timeoutMs: number;
}
/** none = no `rerank` block (nothing to report, ever); off = a block exists but is not used (reason; `killed` = the package kill switch, worth a note); invalid = the block cannot be used (reason; `refusal` = the privacy rule). */
export type ResolvedRerank =
  | { kind: 'none' }
  | { kind: 'off'; reason: string; killed?: true }
  | { kind: 'invalid'; reason: string; refusal?: true }
  | { kind: 'on'; s: RerankSettings };

/** LIBRARIAN_NO_RERANK=1 (also true, yes, on): no rerank call is made. A package-level variable, not a harness lever. */
export function rerankKilled(env: NodeJS.ProcessEnv = process.env): boolean { return ['1', 'true', 'yes', 'on'].includes(String(env['LIBRARIAN_NO_RERANK'] ?? '').trim().toLowerCase()); }

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
/** The mistakes both kinds of provider share (the settings that say how many passages, how much weight, how long), as a sentence; null when there is none. */
function commonProblem(b: RerankConfig): string | null {
  if (b.topN !== undefined && !isInt(b.topN, 2, 50)) return 'topN must be a whole number between 2 and 50';
  if (b.blend !== undefined && !isNum(b.blend, 0, 1)) return 'blend must be a number between 0 (the fused order) and 1 (the reranker order)';
  if (b.maxChars !== undefined && !isInt(b.maxChars, 100, 20000)) return 'maxChars must be a whole number between 100 and 20000';
  if (b.timeoutMs !== undefined && !isNum(b.timeoutMs, 100, 600000)) return 'timeoutMs must be between 100 and 600000';
  if (b.blendBy !== undefined && b.blendBy !== 'rank' && b.blendBy !== 'similarity') return 'blendBy must be "rank" or "similarity"';
  if (b.keepFused !== undefined && !isInt(b.keepFused, 0, MAX_KEEP_FUSED)) return `keepFused must be a whole number between 0 and ${MAX_KEEP_FUSED}`;
  return null;
}
/** 0.13.1: the two order settings, as they go into the settings (nothing at all for the defaults). */
const orderSettings = (b: RerankConfig): Pick<RerankSettings, 'blendBy' | 'keepFused'> => ({ ...(b.blendBy === 'similarity' ? { blendBy: 'similarity' as const } : {}), ...(b.keepFused !== undefined && b.keepFused !== RERANK_FUSED_KEEP ? { keepFused: b.keepFused } : {}) });
type Searched = Pick<CorpusConfig, 'sensitive' | 'rerank'> & { id?: string };
const slotsOf = (v: number | 'half', topN: number): number => (v === 'half' ? Math.floor(topN / 2) : Math.min(v, topN));
const defaultSlots = (topN: number): number => Math.min(DEFAULT_RERANK_DOCUMENT_SLOTS, Math.floor(topN / 2));
/** 0.13.3: `documentSlots` of a search: each library it reads says its own value or takes the block's (else the default), and the LARGEST counts, because the reranker is asked once for all of them. A value that cannot be used is a sentence. */
function documentSlotsOf(b: RerankConfig, searched: readonly Searched[], topN: number): { slots: number; own?: Record<string, number> } | { problem: string } {
  const bad = (v: unknown): boolean => v !== undefined && v !== 'half' && !isInt(v, 0, topN); const say = `documentSlots must be "half" or a whole number from 0 to topN (${topN} here)`;
  if (bad(b.documentSlots)) return { problem: say };
  const wrong = searched.find((c) => bad(c.rerank?.documentSlots)); if (wrong) return { problem: `library "${wrong.id ?? ''}": ${say}` };
  const block = b.documentSlots === undefined ? defaultSlots(topN) : slotsOf(b.documentSlots, topN);
  const own = Object.fromEntries(searched.flatMap((c) => (c.rerank?.documentSlots === undefined ? [] : [[c.id ?? '', slotsOf(c.rerank.documentSlots, topN)] as const])));
  const each = searched.map((c) => (c.rerank?.documentSlots === undefined ? block : slotsOf(c.rerank.documentSlots, topN)));
  return { slots: each.length ? Math.max(...each) : block, ...(Object.keys(own).length ? { own } : {}) };
}

/** The built-in reranker: nothing leaves the process, so no privacy rule applies (a `sensitive` library may use it, as with the embedder). `model` is a required NAME, recorded in the reports. */
function resolveLocal(b: RerankConfig, searched: readonly Searched[]): ResolvedRerank {
  const bad = (reason: string): ResolvedRerank => ({ kind: 'invalid', reason });
  if (typeof b.model !== 'string' || !b.model.trim()) return bad('model is required for the "local" provider (a name for the model, shown in the reports, for example "ms-marco-MiniLM-L-12-v2")');
  if (b.model.length > 200) return bad('model must be a text of at most 200 characters');
  if (typeof b.modelDir !== 'string' || !b.modelDir.trim()) return bad('modelDir is required for the "local" provider (the absolute folder that holds the model file and tokenizer.json)');
  if (!path.isAbsolute(b.modelDir)) return bad('modelDir must be an absolute path');
  if (b.runtimeDir !== undefined && (typeof b.runtimeDir !== 'string' || !path.isAbsolute(b.runtimeDir))) return bad('runtimeDir must be an absolute path (a folder whose node_modules holds onnxruntime-node)');
  if (b.modelFile !== undefined && (typeof b.modelFile !== 'string' || !b.modelFile.trim() || b.modelFile !== path.basename(b.modelFile) || b.modelFile.includes('\\'))) return bad('modelFile must be a file name inside modelDir, without a folder');
  if (b.threads !== undefined && !isInt(b.threads, 1, 64)) return bad('threads must be a whole number between 1 and 64');
  if (b.maxTokens !== undefined && !isInt(b.maxTokens, 16, 512)) return bad('maxTokens must be a whole number between 16 and 512');
  const common = commonProblem(b); if (common) return bad(common);
  const ds = documentSlotsOf(b, searched, b.topN ?? DEFAULT_LOCAL_RERANK_TOP_N); if ('problem' in ds) return bad(ds.problem);
  const local: LocalRerankSettings = { modelDir: path.resolve(b.modelDir), modelFile: b.modelFile ?? DEFAULT_LOCAL_RERANK_MODEL_FILE, ...(b.runtimeDir ? { runtimeDir: path.resolve(b.runtimeDir) } : {}), threads: b.threads ?? DEFAULT_LOCAL_RERANK_THREADS, maxTokens: b.maxTokens ?? DEFAULT_LOCAL_RERANK_MAX_TOKENS };
  return { kind: 'on', s: { provider: 'local', local, baseUrl: '', host: LOCAL_RERANK_HOST, private: true, model: b.model.trim(), topN: b.topN ?? DEFAULT_LOCAL_RERANK_TOP_N, blend: b.blend ?? DEFAULT_RERANK_BLEND, maxChars: b.maxChars ?? DEFAULT_RERANK_MAX_CHARS, timeoutMs: b.timeoutMs ?? DEFAULT_LOCAL_RERANK_TIMEOUT_MS, documentSlots: ds.slots, ...orderSettings(b) } };
}

/** A model name that may stand in a path: segments of letters, digits, `.`, `_` and `-`, a leading `@` allowed; no `.` or `..` segment. */
const MODEL_PATH = /^@?[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** `provider: "workers-ai"`: the block with its address filled in (`baseUrl` without the model), or why it cannot be. The account is used in the path only and never stored or printed. */
function workersAiBlock(b: RerankConfig, env: NodeJS.ProcessEnv): { block: RerankConfig } | { problem: string } {
  if (typeof b.model !== 'string' || !b.model.trim()) return { problem: 'model is required for the "workers-ai" provider (for example "@cf/baai/bge-reranker-base")' };
  const model = b.model.trim();
  if (!MODEL_PATH.test(model) || model.split('/').some((x) => x === '.' || x === '..')) return { problem: 'model must be a model name such as "@cf/baai/bge-reranker-base"' };
  if (b.accountIdEnv !== undefined && (typeof b.accountIdEnv !== 'string' || !ENV_NAME.test(b.accountIdEnv))) return { problem: 'accountIdEnv must be the NAME of an environment variable' };
  const base = typeof b.baseUrl === 'string' && b.baseUrl ? b.baseUrl : WORKERS_AI_BASE_URL;
  if (!base.includes('{accountId}')) return { block: { ...b, baseUrl: base } };
  let account: string | undefined = typeof b.accountId === 'string' ? b.accountId.trim() : undefined;
  if (!account && b.accountIdEnv) { account = env[b.accountIdEnv]?.trim(); if (!account) return { problem: 'the variable named in accountIdEnv is not set' }; }
  if (!account) return { problem: 'accountId (or accountIdEnv, the name of a variable that holds it) is required for the "workers-ai" provider' };
  if (!ACCOUNT_ID.test(account)) return { problem: 'the account id must be 1 to 64 letters, digits, "-" or "_"' };
  return { block: { ...b, baseUrl: base.replaceAll('{accountId}', account) } };
}

/** The settings for a search that reads `searched`. Privacy: an endpoint on this machine or a private network is used as it is; any other endpoint needs `"private": false` AND https, and is never used when a library that
 *  is read is marked `sensitive` (nothing lifts that). The sentences name no host: a search result may reach a caller who must not learn where the reranker is (`doctor` shows the host). */
export function resolveRerank(cfg: LibrarianConfig, searched: readonly Searched[], env: NodeJS.ProcessEnv = process.env): ResolvedRerank {
  let b: RerankConfig | undefined = cfg.rerank;
  if (!b) return { kind: 'none' };
  if (rerankKilled(env)) return { kind: 'off', reason: 'switched off with LIBRARIAN_NO_RERANK=1', killed: true };
  const bad = (reason: string): ResolvedRerank => ({ kind: 'invalid', reason });
  if (b.provider !== undefined && b.provider !== 'cohere-compatible' && b.provider !== 'tei' && b.provider !== 'local' && b.provider !== 'workers-ai') return bad('provider must be "cohere-compatible", "tei", "workers-ai" or "local"');
  if (b.provider === 'local') return resolveLocal(b, searched);
  const provider = b.provider ?? 'cohere-compatible';
  if (provider === 'workers-ai') { const w = workersAiBlock(b, env); if ('problem' in w) return bad(w.problem); b = w.block; }
  if (typeof b.baseUrl !== 'string' || !b.baseUrl) return bad('baseUrl is required (for example http://127.0.0.1:8080)');
  let url: URL; try { url = new URL(b.baseUrl); } catch { return bad('baseUrl is not a valid URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return bad('baseUrl must start with http:// or https://');
  if (url.username || url.password) return bad('baseUrl must not contain a user name or password (put the key in an environment variable and name it in apiKeyEnv)');
  if (provider === 'cohere-compatible' && (typeof b.model !== 'string' || !b.model.trim())) return bad('model is required for the "cohere-compatible" provider');
  if (b.model !== undefined && (typeof b.model !== 'string' || b.model.length > 200)) return bad('model must be a text of at most 200 characters');
  if (b.apiKeyEnv !== undefined && (typeof b.apiKeyEnv !== 'string' || !ENV_NAME.test(b.apiKeyEnv))) return bad('apiKeyEnv must be the NAME of an environment variable (the key itself must never be written in a configuration file)');
  { const common = commonProblem(b); if (common) return bad(common); }
  const ds = documentSlotsOf(b, searched, b.topN ?? DEFAULT_RERANK_TOP_N); if ('problem' in ds) return bad(ds.problem);
  if (b.private !== undefined && typeof b.private !== 'boolean') return bad('private must be true or false');
  const isPrivate = isPrivateEndpoint(b.baseUrl);
  if (!isPrivate) {
    if (searched.some((c) => c.sensitive === true)) return { kind: 'invalid', refusal: true, reason: 'a library read by this search is marked sensitive: its passages may only go to a rerank endpoint on this machine or a private network (no setting lifts this)' };
    if (b.private !== false) return { kind: 'invalid', refusal: true, reason: 'the endpoint is not on this machine or a private network, and "private" is true (the default): the passages of every search would be sent there. Use a local or private-network server, or set "private": false if you accept that' };
    if (url.protocol !== 'https:') return { kind: 'invalid', refusal: true, reason: 'an endpoint outside this machine and private networks needs https' };
  }
  const s: RerankSettings = {
    provider, baseUrl: b.baseUrl.replace(/\/+$/, ''), host: url.host, private: isPrivate, ...(typeof b.model === 'string' && b.model.trim() ? { model: b.model.trim() } : {}), ...(b.apiKeyEnv ? { apiKeyEnv: b.apiKeyEnv } : {}),
    topN: b.topN ?? DEFAULT_RERANK_TOP_N, blend: b.blend ?? DEFAULT_RERANK_BLEND, maxChars: b.maxChars ?? DEFAULT_RERANK_MAX_CHARS, timeoutMs: b.timeoutMs ?? DEFAULT_RERANK_TIMEOUT_MS, documentSlots: ds.slots, ...orderSettings(b),
  };
  return { kind: 'on', s };
}

// ---- the client ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** timeout = the endpoint did not answer in time; error = anything else (refused, HTTP error, a reply that is not a list of scores for these passages). The message never contains the key. */
export class RerankError extends Error { constructor(readonly state: 'timeout' | 'error', message: string, readonly status?: number, /** the one thing to do about it (the built-in reranker: an install line, the files to copy) */ readonly fix?: string) { super(message); this.name = 'RerankError'; } }

export interface RerankCall { env: NodeJS.ProcessEnv; fetchFn?: typeof fetch; /** the built-in reranker: how the worker is run (tests, hosts: where its worker file is, a stand-in runtime) */ local?: LocalOpts; /** the redaction policy and tally of this search (default: read from `env`) */ guarding?: Guarding; /** what is known about each passage (same order) and its name in the tally */ contexts?: ReadonlyArray<ScanContext | undefined>; sources?: ReadonlyArray<string>; /** cut each passage to this many characters AFTER it passed the policy */ maxChars?: number; /** filled with the positions of the passages that were not sent (the policy withholds them): their score is the lowest of the others */ withheld?: Set<number> }

const redact = (msg: string, key: string | undefined): string => { let m = msg; if (key && key.length >= 4) m = m.split(key).join('***'); return m.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 160); };
const isAbort = (e: unknown): boolean => { const n = (e as { name?: string } | null)?.name; return n === 'TimeoutError' || n === 'AbortError'; };
const secs = (ms: number): string => `${Math.round(ms / 100) / 10} s`.replace(/\.0 s$/, ' s');

async function readCapped(res: Response): Promise<string> {
  const rd = res.body?.getReader();
  if (!rd) { const t = await res.text(); if (t.length > MAX_REPLY_BYTES) throw new RerankError('error', 'the reply is too large'); return t; }
  const parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > MAX_REPLY_BYTES) { try { await rd.cancel(); } catch { /* closing */ } throw new RerankError('error', 'the reply is too large'); } parts.push(value); }
  return Buffer.concat(parts).toString('utf8');
}

/** One score per document, in the order the documents were sent. Accepts the cohere shape `{ results: [{ index, relevance_score }] }`, the TEI shape `[{ index, score }]` and `{ results: [{ index, score }] }`.
 *  Every document must be scored exactly once with a finite number: anything else is an error (a half-trusted reply would order passages by chance). */
export function parseScores(json: unknown, want: number): number[] {
  const rows = Array.isArray(json) ? json : (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(rows)) throw new RerankError('error', 'the reply holds no list of scores');
  if (rows.length !== want) throw new RerankError('error', `the reply holds ${rows.length} scores for ${want} passages`);
  const out = new Array<number>(want).fill(Number.NaN); const seen = new Set<number>();
  for (const r of rows) {
    const o = (r ?? {}) as { index?: unknown; relevance_score?: unknown; score?: unknown };
    if (typeof o.index !== 'number' || !Number.isInteger(o.index) || o.index < 0 || o.index >= want) throw new RerankError('error', 'a score names a passage that was not sent');
    if (seen.has(o.index)) throw new RerankError('error', 'a passage is scored twice');
    const sc = typeof o.relevance_score === 'number' ? o.relevance_score : o.score;
    if (typeof sc !== 'number' || !Number.isFinite(sc)) throw new RerankError('error', 'a score is not a number');
    seen.add(o.index); out[o.index] = sc;
  }
  return out;
}

/** The `workers-ai` reply: `{ result: { response: [{ id, score }] } }` (the REST address wraps the model's output) or the bare `{ response: [...] }`; `id` is the position of the context in the request. Held to the same rules as the other shapes. */
export function parseWorkersAiScores(json: unknown, want: number): number[] {
  const j = json as { success?: unknown; response?: unknown; result?: { response?: unknown } } | null;
  if (j?.success === false) throw new RerankError('error', 'the endpoint answered that the request failed');
  const rows = j?.result?.response ?? j?.response;
  if (!Array.isArray(rows)) throw new RerankError('error', 'the reply holds no list of scores');
  return parseScores(rows.map((r) => ({ index: (r as { id?: unknown } | null)?.id, score: (r as { score?: unknown } | null)?.score })), want);
}

/** POST {baseUrl}/rerank (`workers-ai`: POST {baseUrl}/{model}); returns one score per document, in order. One call, no retry (a search waits for it); redirects are never followed. Throws RerankError. */
export async function rerankScores(s: RerankSettings, query: string, unsafe: Array<string | PassageParts>, o: RerankCall): Promise<number[]> {
  // the hard line: the question and every passage pass the policy before anything is sent; a passage is guarded WHOLE and cut afterwards
  const g = o.guarding ?? guarding(o.env); const to = s.provider === 'local' ? { inProcess: true } : { url: s.baseUrl };
  const asked = forModel(g, to, query, {}, 'query');
  if (asked.refused || asked.blocked) throw new RerankError('error', asked.refused ?? 'the question may not be sent to this reranker (redaction policy)');
  const sent: number[] = []; const docs: string[] = [];
  unsafe.forEach((text, i) => {
    const r = maskPassage(g, { model: to }, typeof text === 'string' ? { text } : text, o.contexts?.[i] ?? {}, o.sources?.[i] ?? `rerank:${i}`);
    if (r.refused) throw new RerankError('error', r.refused);
    if (r.blocked) { o.withheld?.add(i); return; }
    const doc = r.heading ? `${r.heading}\n${r.text}` : r.text;   // (joined after the guard)
    sent.push(i); docs.push(o.maxChars === undefined ? doc : doc.slice(0, o.maxChars));
  });
  if (!docs.length && unsafe.length) throw new RerankError('error', 'no passage may be sent to this reranker (the redaction policy or a library marked sensitive)');
  const scores = await sendScores(s, asked.text, docs, o);
  if (docs.length === unsafe.length) return scores;
  const out = new Array<number>(unsafe.length).fill(Math.min(...scores)); sent.forEach((from, at) => { out[from] = scores[at]!; });
  return out;
}

async function sendScores(s: RerankSettings, query: string, docs: string[], o: RerankCall): Promise<number[]> {
  if (s.provider === 'local') return localScores(s, query, docs, o);
  const fetchFn = o.fetchFn ?? fetch; const key = s.apiKeyEnv ? o.env[s.apiKeyEnv] : undefined; const q = query.slice(0, MAX_QUERY_CHARS);
  const workers = s.provider === 'workers-ai';
  const body = JSON.stringify(workers ? { query: q, contexts: docs.map((text) => ({ text })) } : s.provider === 'tei' ? { query: q, texts: docs, truncate: true } : { model: s.model, query: q, documents: docs, top_n: docs.length });
  const url = s.baseUrl + (workers ? `/${s.model}` : '/rerank');
  const timeoutMsg = `the endpoint did not answer within ${secs(s.timeoutMs)}`;
  const ctl = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
  const dead = new Promise<never>((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new RerankError('timeout', timeoutMsg)); }, s.timeoutMs); });
  const work = (async (): Promise<number[]> => {
    let res: Response;
    try { res = await fetchFn(url, { method: 'POST', redirect: 'error', signal: ctl.signal, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body }); }
    catch (e) {
      if (isAbort(e)) throw new RerankError('timeout', timeoutMsg);
      const cause = (e as { cause?: { code?: string; errors?: Array<{ code?: string }> } } | null)?.cause; const code = cause?.code ?? cause?.errors?.[0]?.code;
      throw new RerankError('error', redact(`cannot reach the endpoint${code ? ` (${code})` : ''}`, key));
    }
    if (!res.ok) { try { await res.arrayBuffer(); } catch { /* the body of an error is not used */ } throw new RerankError('error', res.status === 401 || res.status === 403 ? `HTTP ${res.status}: the endpoint refused the credentials (is the variable named in apiKeyEnv set?)` : `HTTP ${res.status} from the endpoint`, res.status); }
    let json: unknown;
    try { json = JSON.parse(await readCapped(res)); } catch (e) { if (e instanceof RerankError) throw e; if (isAbort(e)) throw new RerankError('timeout', timeoutMsg); throw new RerankError('error', 'the endpoint answered with something that is not JSON'); }
    return workers ? parseWorkersAiScores(json, docs.length) : parseScores(json, docs.length);
  })();
  work.catch(() => undefined);
  try { return await Promise.race([work, dead]); } finally { if (timer) clearTimeout(timer); }
}

/** One raw logit per passage from the cross-encoder that runs in this process (a worker thread, behind the embedder's queue). A timeout, a missing file or runtime, a failed run: a RerankError with the one-line fix. */
async function localScores(s: RerankSettings, query: string, docs: string[], o: RerankCall): Promise<number[]> {
  const l = s.local!; const rr = getLocalReranker({ modelDir: l.modelDir, modelFile: l.modelFile, threads: l.threads, ...(l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}) }, { ...(o.local ?? {}) });
  try { return await rr.score(query.slice(0, MAX_QUERY_CHARS), docs, { maxTokens: l.maxTokens, batch: LOCAL_RERANK_BATCH, timeoutMs: s.timeoutMs, ...(o.local?.coldWaitMs !== undefined ? { coldWaitMs: o.local.coldWaitMs } : {}) }); }
  catch (e) {
    if (e instanceof LocalEmbedError) throw new RerankError(e.kind === 'timeout' ? 'timeout' : 'error', e.message.slice(0, 300), undefined, e.fix?.replace('embedding.runtimeDir', 'rerank.runtimeDir'));
    throw new RerankError('error', String((e as Error)?.message ?? e).slice(0, 160));
  }
}

// ---- the arithmetic ------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The order of the candidates (indices into the fused list, best first) after blending the fused order with the reranker's, BY RANK: the fused score (a reciprocal-rank sum, about 0.03 to 0.05) and a reranker
 *  score (0 to 1, or a logit) are on unrelated scales, so neither is added to the other. Each candidate gets, in each list, `1 - rank / (n - 1)` (1 for the first, 0 for the last; ties of the reranker break
 *  by fused order), and `total = (1 - blend) * fused + blend * reranker`. Best total first; equal totals: the higher reranker score, then the better fused rank. blend 0 = the fused order exactly, 1 = the reranker order. */
export function blendOrder(scores: readonly number[], blend: number): number[] {
  const n = scores.length; const idx = scores.map((_, i) => i);
  const byRerank = [...idx].sort((a, b) => scores[b]! - scores[a]! || a - b); const rr = new Array<number>(n); byRerank.forEach((c, pos) => { rr[c] = pos; });
  const norm = (rank: number): number => (n > 1 ? 1 - rank / (n - 1) : 1);
  const total = idx.map((i) => (1 - blend) * norm(i) + blend * norm(rr[i]!));
  return idx.sort((a, b) => total[b]! - total[a]! || scores[b]! - scores[a]! || a - b);
}

/** 0.13.1, `blendBy: "similarity"`: the order (indices, best first) by `(1 - blend) * similarity + blend * score`, both AS THEY COME (no ranks, no scaling), so it means what it says only when the two are on comparable scales
 *  (a cosine similarity and a score of 0 to 1; a logit outweighs the similarity). Equal totals: the higher reranker score, then the better fused rank. */
export function blendValues(similarities: readonly number[], scores: readonly number[], blend: number): number[] {
  const total = scores.map((s, i) => (1 - blend) * (similarities[i] ?? 0) + blend * s);
  return scores.map((_, i) => i).sort((a, b) => total[b]! - total[a]! || scores[b]! - scores[a]! || a - b);
}

/** Which passages, in which order, a search of `k` returns. `order` = the blend order of the reranked head (indices 0..head-1 of the fused list); the fused list continues after it (`pool` passages in all, in fused order).
 *  THE TABLE RULE: the first `min(keep, floor(k / 2), head)` (`keep` = RERANK_FUSED_KEEP unless the block says otherwise) passages of the FUSED order are always in the result, wherever the reranker puts them (a reranker scores a table near zero); the other places are
 *  filled from the blend order, best first. The result is shown in blend order. So the result is the union of (the top by blend) and (the top by fused rank). */
export function arrangeWindow(order: readonly number[], pool: number, k: number, keep: number = RERANK_FUSED_KEEP): number[] {
  const head = order.length; const full = [...order, ...Array.from({ length: Math.max(0, pool - head) }, (_, i) => head + i)];
  const g = Math.max(0, Math.min(keep, Math.floor(k / 2), head)); const take = new Set<number>(); for (let i = 0; i < g; i++) take.add(i);
  for (const i of full) { if (take.size >= k) break; take.add(i); }
  return full.filter((i) => take.has(i));
}

// ---- reranking a result ---------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** How a search's reranking went (present on a result only when a `rerank` block is configured). `order`: `blend` = the passages are in blend order (the first `candidates` were reranked), `fused` = the fused order, untouched.
 *  The reason names no host and no model. */
export interface RerankInfo { state: 'ok' | 'failed' | 'off' | 'skipped'; order: 'blend' | 'fused'; /** why, for a state that is not ok */ reason?: string; /** 0.12.0, the built-in reranker only, a state that is not ok: the one thing to do about it */ fix?: string; /** ok only */ blend?: number; /** ok only: how many passages were sent */ candidates?: number; /** 0.13.1, ok only, when the order is the blend of meaning similarity and reranker score (`blendBy: "similarity"`) */ blendBy?: 'similarity'; /** 0.13.2, ok only, when the search asked for the per-document step (`perDocument` / `dedupe`): that step ran AFTER the reranker, on the reranked order (without the field it ran on the fused order) */ perDocumentAfter?: true; /** 0.13.3, ok only, with the per-document step: how many of the first `documentSlots` documents of the list have their best passage in the window; absent when none */ documentSlots?: number }
export interface Reranked { hits: Hit[]; info: RerankInfo; /** only when the reranker is configured and did not answer (or is switched off): the sentence for the result's `note` */ note?: string }

const cut = (pool: Hit[], k: number): Hit[] => pool.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
const fusedKept = (reason: string, state: RerankInfo['state'], hits: Hit[], k: number, note?: string, fix?: string): Reranked => ({ hits: cut(hits, k), info: { state, order: 'fused', reason, ...(fix ? { fix } : {}) }, ...(note ? { note } : {}) });

/** 0.13.2: the per-document step on a RERANKED list, then the cut to `k` with the table rule. `ordered` = every passage, the reranked ones in blend order and the rest behind them in fused order; `window` = the reranked
 *  passages in FUSED order. A document is represented by the passages of it that stand highest in `ordered`. The table rule protects what it protected before the step moved: the places the first
 *  `min(keep, floor(k / 2))` passages of the REDUCED fused window have. (0.13.3) What is protected is the DOCUMENT of such a passage: its best passage after reranking takes the place, also when the step keeps more than
 *  one passage of a document (before, the fused passage itself was taken then, and a better one of the same document could be left out). */
function reduceReranked(reduce: (hits: Hit[]) => Hit[], ordered: Hit[], window: Hit[], k: number, keep: number): Hit[] {
  const kept = reduce(ordered); const take = new Set<number>();
  const claim = (is: (h: Hit) => boolean): void => { const i = kept.findIndex((h, at) => !take.has(at) && is(h)); if (i >= 0) take.add(i); };
  for (const p of reduce(window).slice(0, Math.max(0, Math.min(keep, Math.floor(k / 2))))) claim((h) => h.corpus === p.corpus && (h.rel === p.rel || h.alsoIn?.includes(p.rel) === true));
  for (let i = 0; i < kept.length && take.size < k; i++) take.add(i);
  return kept.filter((_, i) => take.has(i));
}

/** The reranker's window of a search with the per-document step. `all` = the passages of the list (`listed` of them, fused order) followed by the candidates the search did not admit (meaning only, under the floor);
 *  `owed` = how many of those candidates 0.13.1 would have sent (its window held the list AFTER the step, so there was room). Returns the positions in `all`, ascending (the order they are sent in) and how many of
 *  the first `slots` documents have their best passage in the window.
 *  (1) The candidates get the places the list leaves, and at least min(`slots`, RERANK_RESERVED_CANDIDATES) of the owed ones get one even when it leaves fewer (0.13.4); that reserve never leaves the list fewer than
 *  RERANK_MIN_LISTED_TO_ADMIT places (none of them could be let in then).
 *  (2) The list fills the other places in fused order.
 *  (3) Then each of the first `slots` documents of the list that has no passage there gets one: its best passage takes the place of the LOWEST-ranked passage of the document with the most passages in the window.
 *  A candidate never counts as a document here (0.13.4: in 0.13.3 it did, and candidates could fill most of the window). `slots` 0 = the first `topN` of `all`. */
function documentWindow(all: Hit[], listed: number, owed: number, reduce: (hits: Hit[]) => Hit[], topN: number, slots: number): { picked: number[]; covered: number } {
  const left = Math.max(0, topN - listed);
  const reserve = Math.max(0, Math.min(owed, slots, RERANK_RESERVED_CANDIDATES, topN - RERANK_MIN_LISTED_TO_ADMIT));
  const held = Math.max(Math.min(left, all.length - listed), reserve);
  const picked = new Set<number>(); for (let i = 0; i < Math.min(listed, topN - held); i++) picked.add(i);
  for (let i = listed; i < listed + held; i++) picked.add(i);
  let covered = 0;
  if (slots > 0) {
    const list = all.slice(0, listed); const kept = reduce(list);   // (best first; what the step keeps says which files are one document)
    const file = (h: Hit, rel = h.rel): string => `${h.corpus}\u0000${rel}`; const passage = (h: Hit): string => `${file(h)}\u0000${h.start}\u0000${h.end}`;
    const sameAs = new Map<string, string>(); for (const h of kept) for (const rel of h.alsoIn ?? []) sameAs.set(file(h, rel), file(h));
    const documentOf = (h: Hit): string => sameAs.get(file(h)) ?? file(h);
    const at = new Map<string, number>(); list.forEach((h, i) => { if (!at.has(passage(h))) at.set(passage(h), i); });
    const best = new Map<string, number>(); for (const h of kept) { if (best.size >= slots) break; const i = at.get(passage(h)); if (i !== undefined && !best.has(documentOf(h))) best.set(documentOf(h), i); }
    for (const [document, i] of best) {
      const places = new Map<string, number[]>(); for (const j of [...picked].sort((a, b) => a - b)) if (j < listed) { const d = documentOf(all[j]!); places.set(d, [...(places.get(d) ?? []), j]); }
      if (!places.has(document)) {
        const most = [...places.values()].sort((a, b) => b.length - a.length || b[b.length - 1]! - a[a.length - 1]!)[0];
        if (!most || most.length < 2) break;   // (every document in the window has one passage there: nothing to give up without losing another)
        picked.delete(most[most.length - 1]!); picked.add(i);
      }
      covered++;
    }
  }
  return { picked: [...picked].sort((a, b) => a - b), covered };
}

/** Rerank the fused top of `pool` (all passages, best first, already deduplicated) and return at most `k`. Never throws: every failure keeps the fused order and is reported in `info` and `note`.
 *  `o.extra` (0.12.0): candidates the admission rule of the search did NOT let into `pool` (a neural score under `semanticMin`, a passage only the second word pass found), best first. They join the window behind the pool as
 *  candidates only, and after the blend one is shown ONLY when the window holds at least RERANK_MIN_LISTED_TO_ADMIT pool passages (0.12.1) and the reranker's own score puts it above their median, and at most RERANK_MAX_ADMITTED (the two it scores highest); the others are dropped. A shown one
 *  carries `admittedBy: 'rerank'`. Whenever the reranker is not used or does not answer, the result is `pool` alone, as the search admitted it.
 *  `o.perDocument` (0.13.2): the per-document step of the search. `candidates` = the passages before that step (best first; `pool` is what the step made of them). The window is then cut from `candidates` (0.13.3:
 *  `documentWindow`, which makes sure the first `documentSlots` documents have a passage in it), and the step runs on the reranked order (`reduceReranked`). A passage of `candidates` that is not sent follows the reranked ones in
 *  fused order. Every path on which the reranker is not used or does not answer still returns `pool`. */
export async function rerankHits(resolved: ResolvedRerank, query: string, pool: Hit[], k: number, o: RerankCall & { lexical?: boolean; extra?: Hit[]; perDocument?: { candidates: Hit[]; reduce: (hits: Hit[]) => Hit[] } }): Promise<Reranked> {
  if (resolved.kind === 'none') return { hits: cut(pool, k), info: { state: 'skipped', order: 'fused' } };
  if (resolved.kind === 'off') return fusedKept(resolved.reason, 'off', pool, k, `rerank: off (${resolved.reason}); the fused order is kept.`);
  if (resolved.kind === 'invalid') return fusedKept(resolved.reason, 'failed', pool, k, `rerank: failed (${resolved.refusal ? 'refused: ' : 'settings: '}${resolved.reason}); the fused order is kept.`);
  const s = resolved.s;
  if (o.lexical) return fusedKept('words-only search', 'skipped', pool, k);
  const list = o.perDocument?.candidates ?? pool;   // the passages the window is cut from: with a per-document step, those BEFORE it (topN passages, not topN documents)
  const extra = list.length ? (o.extra ?? []) : [];   // nothing admitted = nothing to rerank, and no candidate is let in on its own
  const all = [...list, ...extra];
  const window = o.perDocument
    ? documentWindow(all, list.length, Math.min(extra.length, Math.max(0, s.topN - pool.length)), o.perDocument.reduce, s.topN, s.documentSlots ?? defaultSlots(s.topN))
    : { picked: all.slice(0, s.topN).map((_, i) => i), covered: 0 };
  const head = window.picked.map((i) => all[i]!); const admitted = window.picked.filter((i) => i < list.length).length;   // (the list's passages come first in the window, the candidates behind them)
  if (head.length < 2 || admitted < 1) return fusedKept('fewer than two passages', 'skipped', pool, k);
  try {
    const withheld = new Set<number>();
    const scores = await rerankScores(s, query, head.map((h) => ({ heading: h.heading, text: h.text })), { ...o, maxChars: s.maxChars, contexts: head.map((h) => hitContext(h)), sources: head.map(sourceKey), withheld });
    // a candidate the search did not admit stays only when at least RERANK_MIN_LISTED_TO_ADMIT passages of the list are in the window and the reranker's own score puts it above their MEDIAN,
    // and only the RERANK_MAX_ADMITTED the reranker scores highest stay
    const own = scores.slice(0, admitted).sort((a, b) => a - b); const mid = Math.floor(own.length / 2);
    const bar = own.length < RERANK_MIN_LISTED_TO_ADMIT ? Number.POSITIVE_INFINITY : own.length % 2 ? own[mid]! : (own[mid - 1]! + own[mid]!) / 2;
    const passing = Array.from({ length: head.length - admitted }, (_, j) => admitted + j).filter((i) => scores[i]! > bar).sort((a, b) => scores[b]! - scores[a]! || a - b).slice(0, RERANK_MAX_ADMITTED);
    const dropped = new Set<number>(); for (let i = admitted; i < head.length; i++) if (!passing.includes(i)) dropped.add(i);
    const keep = head.map((_, i) => i).filter((i) => !dropped.has(i)); const remap = new Map(keep.map((from, to) => [from, to]));
    const sent = new Set(window.picked);
    const items = [...keep.map((i) => head[i]!), ...list.filter((_, i) => !sent.has(i))];
    // (0.13.1) by similarity only when the neural leg said something about these passages; without that (no embedding block, the leg did not answer) the ranks are blended as always, and that is said
    const bySim = s.blendBy === 'similarity' && head.some((h) => h[SIMILARITY] !== undefined);
    const blended = bySim ? blendValues(head.map((h) => h[SIMILARITY] ?? 0), scores, s.blend) : blendOrder(scores, s.blend);
    const order = blended.filter((i) => !dropped.has(i)).map((i) => remap.get(i)!);
    const scored = (i: number): Hit => ({ ...items[i]!, ...(i < keep.length && !withheld.has(keep[i]!) ? { rerankScore: Math.round(scores[keep[i]!]! * 1e5) / 1e5 } : {}), ...(i < keep.length && keep[i]! >= admitted ? { admittedBy: 'rerank' as const } : {}) });
    const picked = o.perDocument
      ? reduceReranked(o.perDocument.reduce, [...order, ...items.map((_, i) => i).slice(order.length)].map(scored), keep.map((_, i) => scored(i)), k, s.keepFused ?? RERANK_FUSED_KEEP)
      : arrangeWindow(order, items.length, k, s.keepFused).map(scored);
    const hits = picked.map((h, pos): Hit => ({ ...h, n: pos + 1 }));
    return { hits, info: { state: 'ok', order: 'blend', blend: s.blend, candidates: head.length, ...(bySim ? { blendBy: 'similarity' as const } : {}), ...(o.perDocument ? { perDocumentAfter: true as const } : {}), ...(window.covered > 0 ? { documentSlots: window.covered } : {}) }, ...(s.blendBy === 'similarity' && !bySim ? { note: 'rerank: no meaning similarity for these passages (no neural embedding leg answered), so the ranks were blended, not the similarity and the score.' } : {}) };
  } catch (e) {
    const reason = e instanceof RerankError ? e.message : 'the reranker failed'; const fix = e instanceof RerankError ? e.fix : undefined;
    return fusedKept(reason, 'failed', pool, k, `rerank: failed (${reason}); the fused order is kept.${fix ? ` fix: ${fix}` : ''}`, fix);
  }
}

// ---- the report side (status, doctor) ------------------------------------------------------------------------------------------------------------------------------------------------------

/** off = switched off (reason); invalid = the block cannot be used (reason); configured = settings are valid (the endpoint is not probed: `status`); ok | timeout | error = the endpoint answered a probe or not (`doctor`). The built-in reranker is also `error` (with `fix`) when a file or the runtime is missing, which `status` can see without loading anything. */
export type RerankState = 'off' | 'invalid' | 'configured' | 'ok' | 'timeout' | 'error';
export interface RerankReport {
  state: RerankState; reason?: string; provider?: 'cohere-compatible' | 'tei' | 'local' | 'workers-ai'; /** 0.13.1, only when set to "similarity" */ blendBy?: 'similarity'; /** 0.13.1, only when not the default */ keepFused?: number; /** 0.13.3, only when `documentSlots` is set (in the block or by a library): the places a one-result-per-document search over these libraries gives to one passage of a document each */ documentSlots?: number; /** 0.13.3, only when a library sets its own: those values, by library id */ libraryDocumentSlots?: Record<string, number>; /** 0.13.4, only when libraries set their own and the value in force is none of them: where it comes from */ documentSlotsFrom?: 'block' | 'default'; host?: string; private?: boolean; model?: string; topN?: number; blend?: number; maxChars?: number; timeoutMs?: number;
  /** a key variable is named and is (not) set in the environment: its value is never shown */ keySet?: boolean; probe?: { state: 'ok' | 'timeout' | 'error'; ms: number; message?: string };
  /** only with the built-in reranker (`provider: "local"`): the one thing to do about a state that is not ready or ok */ fix?: string; /** the files and runtime found, the hashes and the load time of what is loaded */ local?: LocalRerankFacts;
}

/** The state of reranking from the configuration alone (no network, no model load); undefined when no `rerank` block exists. `libraries` are the libraries the report covers (a sensitive one forbids a public endpoint). `local`: how the built-in reranker is run (tests, hosts). */
export function rerankReport(cfg: LibrarianConfig, libraries: readonly Searched[], env: NodeJS.ProcessEnv = process.env, local?: LocalOpts): RerankReport | undefined {
  const r = resolveRerank(cfg, libraries, env); if (r.kind === 'none') return undefined;
  const b = cfg.rerank!; const safeHost = ((): string | undefined => { try { return new URL(b.baseUrl || (b.provider === 'workers-ai' ? WORKERS_AI_BASE_URL : '')).host || undefined; } catch { return undefined; } })();
  const named = { ...(b.provider === 'tei' || b.provider === 'cohere-compatible' || b.provider === 'local' || b.provider === 'workers-ai' ? { provider: b.provider } : {}), ...(b.provider === 'local' ? { host: LOCAL_RERANK_HOST } : safeHost ? { host: safeHost } : {}) };
  if (r.kind === 'off') return { state: 'off', reason: r.reason, ...named };
  if (r.kind === 'invalid') return { state: 'invalid', reason: r.reason, ...named };
  const s = r.s; const ds = documentSlotsOf(b, libraries, s.topN); const own = 'own' in ds ? ds.own : undefined; const slotsSet = b.documentSlots !== undefined || own !== undefined;   // (unset = the lines and the JSON of 0.13.2, as for blendBy and keepFused)
  const fromBlock = own !== undefined && s.documentSlots !== undefined && !Object.values(own).includes(s.documentSlots) ? (b.documentSlots !== undefined ? 'block' as const : 'default' as const) : undefined;
  const base = { provider: s.provider, host: s.host, private: s.private, ...(s.model ? { model: s.model } : {}), topN: s.topN, ...(slotsSet && s.documentSlots !== undefined ? { documentSlots: s.documentSlots } : {}), ...(own ? { libraryDocumentSlots: own } : {}), ...(fromBlock ? { documentSlotsFrom: fromBlock } : {}), blend: s.blend, maxChars: s.maxChars, timeoutMs: s.timeoutMs, ...(s.blendBy ? { blendBy: s.blendBy } : {}), ...(s.keepFused !== undefined ? { keepFused: s.keepFused } : {}) };
  if (s.provider === 'local') {
    const facts = localRerankFacts(s.local!, { ...(local ? { local } : {}) });
    return facts.problem ? { state: 'error', reason: facts.problem.reason, fix: facts.problem.fix, ...base, local: facts } : { state: 'configured', ...base, local: facts };
  }
  return { state: 'configured', ...base, ...(s.apiKeyEnv ? { keySet: !!env[s.apiKeyEnv] } : {}) };
}

/** The fixed probe: two tiny passages and the doctor's neutral question. Only a report that is `configured` is probed; any other report is returned as it is. The built-in reranker is LOADED here (the one slow step, paid by `doctor` so it shows what a first question would wait for). */
export async function probeRerank(cfg: LibrarianConfig, libraries: readonly Searched[], env: NodeJS.ProcessEnv, report: RerankReport, probeQuery: string, o: { fetchFn?: typeof fetch; local?: LocalOpts } = {}): Promise<RerankReport> {
  if (report.state !== 'configured') return report;
  const r = resolveRerank(cfg, libraries, env); if (r.kind !== 'on') return report;
  const t0 = Date.now();
  if (r.s.provider === 'local') {
    try {
      const facts = await loadRerankFacts(r.s.local!, { ...(o.local ? { local: o.local } : {}), timeoutMs: Math.max(r.s.timeoutMs, 60_000) }); const t1 = Date.now();
      await rerankScores(r.s, probeQuery, ['an overview of the main topics', 'a list of unrelated items'], { env, ...(o.local ? { local: o.local } : {}) });
      return { ...report, state: 'ok', local: facts, probe: { state: 'ok', ms: Date.now() - t1 } };
    } catch (e) {
      const facts = localRerankFacts(r.s.local!, { ...(o.local ? { local: o.local } : {}) }); const ee = e instanceof RerankError ? e : e instanceof LocalEmbedError ? new RerankError(e.kind === 'timeout' ? 'timeout' : 'error', e.message.slice(0, 300), undefined, e.fix?.replace('embedding.runtimeDir', 'rerank.runtimeDir')) : new RerankError('error', 'the reranker failed');
      return { ...report, state: ee.state, local: facts, ...(ee.fix ? { fix: ee.fix } : {}), probe: { state: ee.state, ms: Date.now() - t0, message: ee.message } };
    }
  }
  try { await rerankScores(r.s, probeQuery, ['an overview of the main topics', 'a list of unrelated items'], { env, ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}) }); return { ...report, state: 'ok', probe: { state: 'ok', ms: Date.now() - t0 } }; }
  catch (e) { const ee = e as RerankError; const timeout = ee instanceof RerankError && ee.state === 'timeout'; return { ...report, state: timeout ? 'timeout' : 'error', probe: { state: timeout ? 'timeout' : 'error', ms: Date.now() - t0, message: ee instanceof RerankError ? ee.message : 'the endpoint failed' } }; }
}

/** 0.13.3: the document slots on the settings line. When libraries set their own: where the value in force (the largest) comes from, then the libraries that say a smaller one (0.13.4). */
function slotsLabel(r: RerankReport): string {
  if (r.documentSlots === undefined) return '';
  const own = Object.entries(r.libraryDocumentSlots ?? {}); if (!own.length) return `, document slots ${r.documentSlots}`;
  const say = (list: typeof own): string => list.map(([id, n]) => `library ${id}: ${n}`).join(', ');
  const by = own.filter(([, n]) => n === r.documentSlots); const smaller = own.filter(([, n]) => n !== r.documentSlots);
  const from = by.length ? `set by ${say(by)}` : r.documentSlotsFrom === 'block' ? 'set by the rerank block' : 'the default';
  return `, document slots ${r.documentSlots} (${from}${smaller.length ? `; ${say(smaller)}, and the largest counts` : ''})`;
}
/** ` of similarity and score, keeps 0 of the fused order`: only what is not the default is said. */
const orderLabel = (r: RerankReport): string => `${r.blendBy === 'similarity' ? ' of meaning similarity and reranker score' : ''}${r.keepFused !== undefined ? `, first ${r.keepFused} of the fused order always kept` : ''}`;
const mb = (b: number): string => `${Math.round(b / 104857.6) / 10} MB`;
const hash12 = (h: string | undefined): string => (h ? h.slice(0, 12) : 'not computed');
/** The lines about the built-in reranker: what it is, the model folder and runtime found (and where it looked), what is loaded (hashes, load time, thread, resident memory) and, for a problem, the one-line fix. Passages never leave the process. */
function formatLocalRerank(r: RerankReport): string[] {
  const l = r.local; if (!l) return [];
  const ms = r.probe ? `${String(r.probe.ms).padStart(6)} ms  ` : ''; const what = `built-in cross-encoder ${r.model ?? ''} (in this process: passages stay inside it)`;
  const detail = `${l.modelFile} ${l.modelFileFound ? mb(l.modelBytes ?? 0) : 'NOT FOUND'}; ${l.threads} threads, top ${r.topN} passages of up to ${l.maxTokens} tokens, blend ${r.blend}${orderLabel(r)}${slotsLabel(r)}`;
  const out: string[] = [];
  switch (r.state) {
    case 'timeout': case 'error': out.push(`rerank ${r.state}  ${ms}${r.probe?.message ?? r.reason ?? 'the reranker did not work'} (${what}): results keep the fused order.`); break;
    default: out.push(`rerank ${r.state}  ${ms}${what}: ${detail}${r.state === 'configured' ? '; the model was not loaded (nexus-librarian doctor loads it)' : ''}`);
  }
  if (r.fix) out.push(`  fix: ${r.fix}`);
  out.push(`    model folder ${l.modelDir}: ${l.modelFile} ${l.modelFileFound ? mb(l.modelBytes ?? 0) : 'NOT FOUND'}, tokenizer.json ${l.tokenizerFound ? 'found' : 'NOT FOUND'}`);
  out.push(l.runtime.found ? `    runtime onnxruntime-node ${l.runtime.version}${l.runtime.path ? ` at ${l.runtime.path}` : ''} (${l.runtime.via})` : `    runtime NOT FOUND; looked in: ${l.runtime.looked.join('; ')}`);
  if (l.runtimeTelemetry) out.push(`    ${runtimeTelemetryLine(l.runtimeTelemetry)}`);
  if (l.loaded) out.push(`    loaded in ${l.loaded.loadMs} ms (hashing ${l.loaded.hashMs} ms), running in ${l.loaded.thread === 'worker' ? 'a worker thread' : 'the calling thread'}; weights ${hash12(l.found?.modelSha256)}, tokenizer ${hash12(l.found?.tokenizerSha256)}; resident memory of the process ${l.loaded.rssMb} MB`);
  else if (l.loading) out.push(`    the model is loading (${Math.round(l.loading.ms / 100) / 10} s so far)`);
  else out.push('    not loaded in this process (the weights and tokenizer are hashed when the model loads)');
  return out;
}

/** The lines `doctor` and `status` print for the reranking of the install (nothing when no block exists). */
export function formatRerank(r: RerankReport | undefined): string[] {
  if (!r) return [];
  if (r.provider === 'local' && r.local) return formatLocalRerank(r);
  const where = r.host ? `${r.model ? `${r.model} at ` : ''}${r.host}${r.private === false ? ' (NOT a private network: the passages of every search are sent there)' : ''}` : '';
  const ms = r.probe ? `${String(r.probe.ms).padStart(6)} ms  ` : '';
  switch (r.state) {
    case 'off': return [`rerank off: ${r.reason ?? 'not used'}`];
    case 'invalid': return [`rerank invalid: the settings cannot be used: ${r.reason}. Results keep the fused order meanwhile.`];
    case 'timeout': case 'error': return [`rerank ${r.state}  ${ms}${r.probe?.message ?? 'the endpoint did not work'} (${where}): results keep the fused order.`];
    default: return [`rerank ${r.state}  ${ms}${where} (top ${r.topN} passages of at most ${r.maxChars} characters, blend ${r.blend}${orderLabel(r)}${slotsLabel(r)})${r.state === 'configured' ? '; the endpoint is not probed here (nexus-librarian doctor)' : ''}${r.keySet === false ? '; the variable named in apiKeyEnv is not set' : ''}`];
  }
}
