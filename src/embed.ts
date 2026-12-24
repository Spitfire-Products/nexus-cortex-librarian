// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Optional neural embeddings: the settings of an `embedding` block (validated, merged top-level < per-library), the client of an OpenAI-compatible `POST {baseUrl}/embeddings` endpoint and (0.13.0, `provider: "gemini"`) of Google's own `:batchEmbedContents` / `:embedContent` methods, which carry a task type
 *  (a local server or a hosted one) and, for `provider: "local"`, the dispatch to the embedder that runs inside this process (embed/localEmbedder.ts). Nothing here runs unless a block is configured. The API key is read from the environment variable NAMED by `apiKeyEnv` at call time: it is sent in the
 *  Authorization header and nowhere else (never logged, never stored, never in an error message). Package-level kill switch: LIBRARIAN_EMBEDDING=off. */
import path from 'node:path';
import { isPrivateEndpoint } from './answer.js';
import type { CorpusConfig, EmbeddingConfig, LibrarianConfig, SemanticEngine } from './config.js';
import { LocalEmbedError } from './embed/localBackend.js';
import { DEFAULT_MODEL_FILE } from './embed/localFiles.js';
import { getLocalEmbedder, type LocalOpts } from './embed/localEmbedder.js';
import { l2normalize } from './embed/vecmath.js';
import type { ScanContext } from './redact/index.js';
import { beside, forModel, guarding, maskPassage, type Guarding, type PassageParts } from './redaction.js';

export const DEFAULT_QUERY_TIMEOUT_MS = 4000;
export const DEFAULT_INDEX_TIMEOUT_MS = 30000;
export const DEFAULT_BATCH = 32;
export const DEFAULT_SEMANTIC_MIN = 0.30;
/** 0.12.0: the neural leg takes this many candidates (a reranker or the fusion needs a pool of about this size), and a word search that found nothing is repeated with this share of the question's rarity mass required. Measured on the invented shop library (README: "0.12.0"). */
export const DEFAULT_NEURAL_DEPTH = 24;
export const DEFAULT_WORDS_FLOOR = 0.2;
/** The built-in embedder's defaults, from the measurements on a 4-core machine: 2 threads, batches of 8 (larger batches only cost memory), 512 tokens (the model's limit). A question may wait behind a running batch, so its limit is longer than an endpoint's. */
export const DEFAULT_LOCAL_THREADS = 2;
export const DEFAULT_LOCAL_BATCH = 8;
export const DEFAULT_LOCAL_MAX_TOKENS = 512;
export const DEFAULT_LOCAL_QUERY_TIMEOUT_MS = 8000;
export const DEFAULT_LOCAL_INDEX_TIMEOUT_MS = 120000;
/** 0.13.0, `provider: "gemini"`: the API's own address (a `baseUrl` replaces it, for a proxy), the task types sent, and the limits of one request. */
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_DOCUMENT_TASK = 'RETRIEVAL_DOCUMENT';
export const GEMINI_QUERY_TASK = 'RETRIEVAL_QUERY';
export const GEMINI_MAX_BATCH = 100;
export const GEMINI_MAX_TEXT_CHARS = 8000;
export const GEMINI_MAX_TITLE_CHARS = 200;
/** 0.13.0: how long one `index` run of a library waits in all for a rate limit (`embedding.rateLimitWaitMs`). */
export const DEFAULT_RATE_LIMIT_WAIT_MS = 600000;
/** The host name recorded in the vectors of the built-in embedder (there is no endpoint). */
export const LOCAL_HOST = 'in-process';

/** The settings of the built-in embedder (`provider: "local"`). */
export interface LocalSettings {
  /** absolute folder holding the weights file and tokenizer.json */ modelDir: string; /** the weights file inside it */ modelFile: string; /** absolute folder whose node_modules holds onnxruntime-node (else it is looked for where the librarian is installed, then in the current project) */ runtimeDir?: string;
  threads: number; maxTokens: number; pooling: 'cls' | 'mean'; /** a label for the weights (for example "fp16-optimised"), recorded in the vector file */ precision?: string;
}

export interface EmbeddingSettings {
  /** absent = openai-compatible (settings built by hand before the built-in embedder existed) */ provider?: 'openai-compatible' | 'local' | 'gemini'; /** endpoints only: the most `index` waits for a rate limit in one run (default 600000 ms) */ rateLimitWaitMs?: number; /** only with provider "local" */ local?: LocalSettings;
  /** empty for the built-in embedder */ baseUrl: string; /** host[:port] of baseUrl: all that is ever stored or printed of it (a URL may carry a path or a token) */ host: string; /** loopback or private network: passages may go there without --yes (the built-in embedder: always, nothing leaves the process) */ private: boolean;
  model: string; apiKeyEnv?: string; dimensions?: number; queryPrefix: string; documentPrefix: string; batch: number;
  /** the time one embedding call may take: the configured timeoutMs, else 4 s for a query and 30 s for an indexing batch */ queryTimeoutMs: number; indexTimeoutMs: number;
  quantize: 'int8' | 'float32'; semanticMin: number; engine: SemanticEngine; /** how many neural candidates are taken (0.12.0) */ depth: number; /** the coverage floor of the second word pass (0.12.0) */ wordsFloor: number;
}
/** none = no embedding block applies (nothing to report, ever); off = a block exists but is not used (reason; `killed` = the package kill switch, worth a note); invalid = the block cannot be used (reason; `refusal` = a sensitive library and an endpoint outside this machine / private network). */
export type ResolvedEmbedding =
  | { kind: 'none' }
  | { kind: 'off'; reason: string; killed?: true }
  | { kind: 'invalid'; reason: string; refusal?: true }
  | { kind: 'on'; s: EmbeddingSettings };

/** LIBRARIAN_EMBEDDING=off (also 0, false, no): no embedding call is made and no stored vector is read. A package-level variable, not a harness lever. */
export function embeddingKilled(env: NodeJS.ProcessEnv = process.env): boolean { return ['off', '0', 'false', 'no'].includes(String(env['LIBRARIAN_EMBEDDING'] ?? '').trim().toLowerCase()); }

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const ENGINES: SemanticEngine[] = ['auto', 'sgrep', 'embedding', 'both'];

/** The engine a library uses: its own `semantic.engine`, else the top-level one, else auto. An unknown value is auto. */
export function engineOf(cfg: LibrarianConfig, corpus: CorpusConfig): SemanticEngine {
  const own = typeof corpus.semantic === 'object' && corpus.semantic ? corpus.semantic.engine : undefined;
  const e = own ?? cfg.semantic?.engine; return e && ENGINES.includes(e) ? e : 'auto';
}

export function resolveEmbedding(cfg: LibrarianConfig, corpus: CorpusConfig, env: NodeJS.ProcessEnv = process.env): ResolvedEmbedding {
  const own = corpus.embedding;
  if (!cfg.embedding && !(own && typeof own === 'object')) return { kind: 'none' };
  if (own === false) return { kind: 'off', reason: 'switched off for this library ("embedding": false)' };
  if (corpus.semantic === false) return { kind: 'off', reason: 'semantic search is off for this library' };
  if (embeddingKilled(env)) return { kind: 'off', reason: 'switched off with LIBRARIAN_EMBEDDING=off', killed: true };
  const engine = engineOf(cfg, corpus);
  if (engine === 'sgrep') return { kind: 'off', reason: 'the engine for this library is sgrep' };
  const b: EmbeddingConfig = { ...cfg.embedding, ...(own && typeof own === 'object' ? own : {}) };
  const bad = (reason: string): ResolvedEmbedding => ({ kind: 'invalid', reason });
  if (b.provider !== undefined && b.provider !== 'openai-compatible' && b.provider !== 'local' && b.provider !== 'gemini') return bad('provider must be "openai-compatible", "gemini" or "local"');
  const local = b.provider === 'local'; const gemini = b.provider === 'gemini'; let url: URL | undefined;
  if (gemini && (b.baseUrl === undefined || b.baseUrl === '')) b.baseUrl = GEMINI_BASE_URL;
  if (!local) {
    if (typeof b.baseUrl !== 'string' || !b.baseUrl) return bad('baseUrl is required (for example http://127.0.0.1:11434/v1)');
    try { url = new URL(b.baseUrl); } catch { return bad('baseUrl is not a valid URL'); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return bad('baseUrl must start with http:// or https://');
    if (url.username || url.password) return bad('baseUrl must not contain a user name or password (put the key in an environment variable and name it in apiKeyEnv)');
  }
  if (typeof b.model !== 'string' || !b.model.trim()) return bad('model is required');
  const model = gemini ? b.model.trim().replace(/^models\//, '') : b.model.trim();
  if (gemini && /^gemini-embedding-2/.test(model)) return bad(`${model} takes no task type, so provider "gemini" cannot use it: use gemini-embedding-001, or provider "openai-compatible"`);
  if (b.apiKeyEnv !== undefined && (typeof b.apiKeyEnv !== 'string' || !ENV_NAME.test(b.apiKeyEnv))) return bad('apiKeyEnv must be the NAME of an environment variable (the key itself must never be written in a configuration file)');
  if (b.dimensions !== undefined && !isInt(b.dimensions, 1, 16384)) return bad('dimensions must be a whole number between 1 and 16384');
  if (b.batch !== undefined && !isInt(b.batch, 1, 512)) return bad('batch must be a whole number between 1 and 512');
  if (gemini && b.batch !== undefined && b.batch > GEMINI_MAX_BATCH) return bad(`batch must be at most ${GEMINI_MAX_BATCH} for provider "gemini"`);
  if (b.rateLimitWaitMs !== undefined && !isNum(b.rateLimitWaitMs, 0, 86400000)) return bad('rateLimitWaitMs must be between 0 and 86400000');
  if (b.timeoutMs !== undefined && !isNum(b.timeoutMs, 100, 600000)) return bad('timeoutMs must be between 100 and 600000');
  if (b.quantize !== undefined && b.quantize !== 'int8' && b.quantize !== 'float32') return bad('quantize must be "int8" or "float32"');
  if (b.semanticMin !== undefined && !isNum(b.semanticMin, -1, 1)) return bad('semanticMin must be a number between -1 and 1');
  if (b.depth !== undefined && !isInt(b.depth, 1, 200)) return bad('depth must be a whole number between 1 and 200');
  if (b.wordsFloor !== undefined && !isNum(b.wordsFloor, 0, 1)) return bad('wordsFloor must be a number between 0 and 1');
  for (const k of ['queryPrefix', 'documentPrefix'] as const) if (b[k] !== undefined && (typeof b[k] !== 'string' || (b[k] as string).length > 200)) return bad(`${k} must be a text of at most 200 characters`);
  let ls: LocalSettings | undefined;
  if (local) {
    if (typeof b.modelDir !== 'string' || !b.modelDir.trim()) return bad('modelDir is required for the local provider (the absolute folder that holds the model file and tokenizer.json)');
    if (!path.isAbsolute(b.modelDir)) return bad('modelDir must be an absolute path');
    if (b.runtimeDir !== undefined && (typeof b.runtimeDir !== 'string' || !path.isAbsolute(b.runtimeDir))) return bad('runtimeDir must be an absolute path (a folder whose node_modules holds onnxruntime-node)');
    if (b.modelFile !== undefined && (typeof b.modelFile !== 'string' || !b.modelFile.trim() || b.modelFile !== path.basename(b.modelFile) || b.modelFile.includes('\\'))) return bad('modelFile must be a file name inside modelDir, without a folder');
    if (b.threads !== undefined && !isInt(b.threads, 1, 64)) return bad('threads must be a whole number between 1 and 64');
    if (b.maxTokens !== undefined && !isInt(b.maxTokens, 8, 512)) return bad('maxTokens must be a whole number between 8 and 512');
    if (b.pooling !== undefined && b.pooling !== 'cls' && b.pooling !== 'mean') return bad('pooling must be "cls" or "mean"');
    if (b.precision !== undefined && (typeof b.precision !== 'string' || b.precision.length > 40)) return bad('precision must be a label of at most 40 characters');
    ls = { modelDir: path.resolve(b.modelDir), modelFile: b.modelFile ?? DEFAULT_MODEL_FILE, ...(b.runtimeDir ? { runtimeDir: path.resolve(b.runtimeDir) } : {}), threads: b.threads ?? DEFAULT_LOCAL_THREADS, maxTokens: b.maxTokens ?? DEFAULT_LOCAL_MAX_TOKENS, pooling: b.pooling ?? 'cls', ...(b.precision ? { precision: b.precision } : {}) };
  }
  // an embedder inside this process sends nothing anywhere: it is private by construction (a sensitive library may use it); an endpoint is judged by its host name
  const isPrivate = local ? true : isPrivateEndpoint(b.baseUrl);
  if (!local && corpus.sensitive === true && !isPrivate) return { kind: 'invalid', refusal: true, reason: `this library is marked sensitive: its passages and questions may only go to an embedding endpoint on this machine or a private network (${url!.host} is not)` };
  // (gemini: a block changed over from Google's OpenAI-compatible address still works; its `/openai` part is left off)
  const s: EmbeddingSettings = {
    provider: local ? 'local' : gemini ? 'gemini' : 'openai-compatible', ...(ls ? { local: ls } : {}), rateLimitWaitMs: b.rateLimitWaitMs ?? DEFAULT_RATE_LIMIT_WAIT_MS,
    baseUrl: local ? '' : gemini && url!.host === new URL(GEMINI_BASE_URL).host ? b.baseUrl!.replace(/\/+$/, '').replace(/\/openai$/, '') : b.baseUrl!.replace(/\/+$/, ''),
    host: local ? LOCAL_HOST : url!.host, private: isPrivate, model, ...(b.apiKeyEnv ? { apiKeyEnv: b.apiKeyEnv } : {}), ...(b.dimensions ? { dimensions: b.dimensions } : {}),
    queryPrefix: b.queryPrefix ?? '', documentPrefix: b.documentPrefix ?? '', batch: b.batch ?? (local ? DEFAULT_LOCAL_BATCH : DEFAULT_BATCH),
    queryTimeoutMs: b.timeoutMs ?? (local ? DEFAULT_LOCAL_QUERY_TIMEOUT_MS : DEFAULT_QUERY_TIMEOUT_MS), indexTimeoutMs: b.timeoutMs ?? (local ? DEFAULT_LOCAL_INDEX_TIMEOUT_MS : DEFAULT_INDEX_TIMEOUT_MS), quantize: b.quantize ?? 'int8', semanticMin: b.semanticMin ?? DEFAULT_SEMANTIC_MIN, engine, depth: b.depth ?? DEFAULT_NEURAL_DEPTH, wordsFloor: b.wordsFloor ?? DEFAULT_WORDS_FLOOR,
  };
  return { kind: 'on', s };
}

/** timeout = the endpoint did not answer in time; error = anything else (refused, HTTP error, a reply that is not an embedding list, the wrong dimension). The message never contains the key. */
export class EmbedError extends Error { /** 0.13.0: a rate limit handed back to `index`, which waits it out */ rateLimited?: true; /** 0.13.0, only with `rateLimited`: how long the endpoint asked to wait */ retryAfterMs?: number; constructor(readonly state: 'timeout' | 'error', message: string, readonly status?: number, /** the one thing to do about it (the built-in embedder: an install line, the files to copy) */ readonly fix?: string) { super(message); this.name = 'EmbedError'; } }

export interface EmbedCall {
  /** the built-in embedder: a question goes ahead of indexing batches (default index) */ priority?: 'query' | 'index'; /** the built-in embedder: how it is run (tests, hosts) */ local?: LocalOpts;
  env: NodeJS.ProcessEnv; /** the whole call, retries included */ timeoutMs: number; /** extra tries after a 429 or a 5xx (default 2) */ retries?: number; /** first wait before a retry, doubled each time (default 400) */ backoffMs?: number;
  fetchFn?: typeof fetch; sleep?: (ms: number) => Promise<void>;
  /** 0.13.0, `provider: "gemini"`: what the texts are (default: passages of documents) and, for passages, the title of the document each one is from */ task?: 'query' | 'document'; titles?: ReadonlyArray<string | undefined>;
  /** 0.13.0: hand a rate limit (429, or 503 with a time to come back) back at once, with `retryAfterMs`, instead of retrying it here (`index` waits those out itself) */ deferRateLimit?: boolean;
  /** the redaction policy and tally of this operation (default: read from `env`), and what is known about each text (same order) and its name in the tally */ guarding?: Guarding; contexts?: ReadonlyArray<ScanContext | undefined>; sources?: ReadonlyArray<string>;
}

export { l2normalize } from './embed/vecmath.js';

const redact = (msg: string, key: string | undefined): string => { let m = msg; if (key && key.length >= 4) m = m.split(key).join('***'); return m.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 160); };
const isAbort = (e: unknown): boolean => { const n = (e as { name?: string } | null)?.name; return n === 'TimeoutError' || n === 'AbortError'; };

/** How long a 429 / 503 asks to be left alone, in ms (undefined = it did not say): the `Retry-After` header (seconds or a date), else the `retryDelay` of a Google error body. Only that number is ever taken from the body. */
export function retryAfterOf(header: string | null, body: string, now: number = Date.now()): number | undefined {
  const h = header?.trim();
  if (h) { if (/^\d+(\.\d+)?$/.test(h)) return Math.round(Number(h) * 1000); const at = Date.parse(h); if (Number.isFinite(at)) return Math.max(0, at - now); }
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body); return m ? Math.round(Number(m[1]) * 1000) : undefined;
}

/** The request of one call: the OpenAI-compatible shape, or Google's own (one question = `:embedContent`, everything else `:batchEmbedContents`). The key goes into a header, never into the address. */
function requestOf(s: EmbeddingSettings, texts: string[], o: EmbedCall, key: string | undefined): { url: string; headers: Record<string, string>; body: string; single?: true } {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (s.provider !== 'gemini') { if (key) headers['authorization'] = `Bearer ${key}`; return { url: s.baseUrl + '/embeddings', headers, body: JSON.stringify({ model: s.model, input: texts, ...(s.dimensions ? { dimensions: s.dimensions } : {}) }) }; }
  if (key) headers['x-goog-api-key'] = key;
  const taskType = o.task === 'query' ? GEMINI_QUERY_TASK : GEMINI_DOCUMENT_TASK; const size = s.dimensions ? { outputDimensionality: s.dimensions } : {}; const method = `${s.baseUrl}/models/${encodeURIComponent(s.model)}`;
  const content = (t: string): { parts: Array<{ text: string }> } => ({ parts: [{ text: t.slice(0, GEMINI_MAX_TEXT_CHARS) }] });
  if (o.task === 'query' && texts.length === 1) return { url: `${method}:embedContent`, headers, body: JSON.stringify({ content: content(texts[0]!), taskType, ...size }), single: true };
  return { url: `${method}:batchEmbedContents`, headers, body: JSON.stringify({ requests: texts.map((t, i) => ({ model: `models/${s.model}`, content: content(t), taskType, ...(o.task !== 'query' && o.titles?.[i] ? { title: o.titles[i]!.slice(0, GEMINI_MAX_TITLE_CHARS) } : {}), ...size })) }) };
}
/** Google's replies (`{ embedding: { values } }`, `{ embeddings: [{ values }] }`) as the list the reader below takes. */
function fromGemini(json: unknown, single: boolean): unknown {
  const j = json as { embedding?: { values?: unknown }; embeddings?: unknown } | null; const rows = single ? [j?.embedding] : j?.embeddings;
  return { data: Array.isArray(rows) ? rows.map((r) => ({ embedding: (r as { values?: unknown } | undefined)?.values })) : undefined };
}

/** Where the texts of these settings go (the built-in embedder: nowhere). */
export const embeddingDestination = (s: EmbeddingSettings): { url?: string; inProcess?: boolean } => (s.provider === 'local' ? { inProcess: true } : { url: s.baseUrl });
/** A passage to embed: the configured prefix, its heading trail and its text, apart. */
export interface EmbedPassage extends PassageParts { prefix: string }
/** The one string a passage is sent as: the prefix, the heading trail, then the text (vectors.ts `embedInput`). */
export const joinedInput = (p: EmbedPassage): string => p.prefix + (p.heading ? p.heading + '\n' : '') + p.text;
/** One text (a question) or passage as it may be embedded. A passage is guarded by parts, with its context, and joined afterwards. The configured prefix is not part of the document (a table header must stay at the start of
 *  its line), so it is put back after the guard. */
export function safeToEmbed(s: EmbeddingSettings, text: string | EmbedPassage, g: Guarding, context: ScanContext, source: string): { text: string; blocked?: true; refused?: string } {
  if (typeof text !== 'string') {
    const r = maskPassage(g, { model: embeddingDestination(s) }, text, context, source);
    return r.blocked || r.refused !== undefined ? { text: '', ...(r.blocked ? { blocked: true as const } : {}), ...(r.refused !== undefined ? { refused: r.refused } : {}) } : { text: joinedInput({ prefix: text.prefix, heading: r.heading, text: r.text }) };
  }
  const prefix = [s.documentPrefix, s.queryPrefix].filter((p) => p && text.startsWith(p)).sort((a, b) => b.length - a.length)[0] ?? '';
  const r = forModel(g, embeddingDestination(s), text.slice(prefix.length), context, source);
  return r.blocked || r.refused ? r : { text: prefix + r.text };
}
/** The hard line in front of every embedding request: what is sent has passed the policy; a text that may not be sent makes the call fail, and nothing of it is sent. */
function safeTexts(s: EmbeddingSettings, unsafe: Array<string | EmbedPassage>, o: EmbedCall): { texts: string[]; o: EmbedCall } {
  const g = o.guarding ?? guarding(o.env);
  const texts = unsafe.map((t, i) => {
    const r = safeToEmbed(s, t, g, o.contexts?.[i] ?? {}, o.sources?.[i] ?? `embed:${i}`);
    if (r.refused) throw new EmbedError('error', r.refused);
    if (r.blocked) throw new EmbedError('error', 'a text may not be sent to this embedding endpoint (the redaction policy or a library marked sensitive)');
    return r.text;
  });
  const titles = o.titles?.map((t, i) => { if (t === undefined) return t; const r = forModel(g, embeddingDestination(s), t, beside(o.contexts?.[i] ?? {}), o.sources?.[i] ?? `embed:${i}`); return r.blocked || r.refused ? undefined : r.text; });
  return { texts, o: titles ? { ...o, titles } : o };
}

/** POST {baseUrl}/embeddings with `{ model, input: [...], dimensions? }` (provider `gemini`: Google's own shape, see `requestOf`); returns one L2-normalised vector per input, in order. 429 and 5xx are retried with a doubling wait (bounded by the call's time limit and `retries`);
 *  nothing else is retried. Throws EmbedError. */
export async function embedTexts(s: EmbeddingSettings, unsafe: Array<string | EmbedPassage>, call: EmbedCall): Promise<Float32Array[]> {
  const { texts, o } = safeTexts(s, unsafe, call);
  if (s.provider === 'local') return embedLocal(s, texts, o);
  const fetchFn = o.fetchFn ?? fetch; const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const retries = o.retries ?? 2; const backoff = o.backoffMs ?? 400; const key = s.apiKeyEnv ? o.env[s.apiKeyEnv] : undefined;
  const deadline = Date.now() + o.timeoutMs; const { url, headers, body, single } = requestOf(s, texts, o, key);
  for (let attempt = 0; ; attempt++) {
    const left = deadline - Date.now(); if (left <= 0) throw new EmbedError('timeout', `the endpoint did not answer within ${Math.round(o.timeoutMs / 100) / 10} s`);
    let res: Response;
    try {
      res = await fetchFn(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(left), headers, body });
    } catch (e) {
      if (isAbort(e)) throw new EmbedError('timeout', `the endpoint did not answer within ${Math.round(o.timeoutMs / 100) / 10} s`);
      const cause = (e as { cause?: { code?: string; errors?: Array<{ code?: string }> } } | null)?.cause; const code = cause?.code ?? cause?.errors?.[0]?.code; throw new EmbedError('error', redact(`cannot reach the endpoint${code ? ` (${code})` : ''}`, key));
    }
    if (res.status === 429 || res.status >= 500) {
      let text = ''; try { text = (await res.text()).slice(0, 20000); } catch { /* the body of an error is used for nothing but the time it asks for */ }
      // a rate limit is a 429, or a 503 that says when to come back; a 503 that says nothing is an endpoint that is broken, and is treated as before
      if (o.deferRateLimit) {
        const asked = retryAfterOf(res.headers.get('retry-after'), text);
        if (res.status === 429 || (res.status === 503 && asked !== undefined)) { const e = new EmbedError('error', `HTTP ${res.status} from the endpoint${res.status === 429 ? ' (rate limit)' : ' (not available)'}`, res.status); e.rateLimited = true; if (asked !== undefined) e.retryAfterMs = asked; throw e; }
      }
      if (attempt >= retries) throw new EmbedError('error', `HTTP ${res.status} from the endpoint`, res.status);
      const ra = Number(res.headers.get('retry-after')); const wait = Math.min(5000, Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff * 2 ** attempt);
      if (wait >= deadline - Date.now()) throw new EmbedError('error', `HTTP ${res.status} from the endpoint`, res.status);
      await sleep(wait); continue;
    }
    if (!res.ok) { try { await res.arrayBuffer(); } catch { /* ignore */ } throw new EmbedError('error', res.status === 401 || res.status === 403 ? `HTTP ${res.status}: the endpoint refused the credentials (is the variable named in apiKeyEnv set?)` : `HTTP ${res.status} from the endpoint`, res.status); }
    let json: unknown;
    try { json = await res.json(); } catch (e) { if (isAbort(e)) throw new EmbedError('timeout', `the endpoint did not answer within ${Math.round(o.timeoutMs / 100) / 10} s`); throw new EmbedError('error', 'the endpoint answered with something that is not JSON'); }
    return parseEmbeddings(s, s.provider === 'gemini' ? fromGemini(json, single === true) : json, texts.length);
  }
}

/** The built-in embedder: the same contract as the endpoint client (one L2-normalised vector per input, EmbedError on failure), no network. */
async function embedLocal(s: EmbeddingSettings, texts: string[], o: EmbedCall): Promise<Float32Array[]> {
  const l = s.local!; const em = getLocalEmbedder(l, o.local);
  let out: Float32Array[];
  try { out = await em.embed(texts, { priority: o.priority ?? 'index', pooling: l.pooling, maxTokens: l.maxTokens, batch: s.batch, timeoutMs: o.timeoutMs, ...(o.local?.coldWaitMs !== undefined ? { coldWaitMs: o.local.coldWaitMs } : {}) }); }
  catch (e) { throw toEmbedError(e); }
  const dim = out[0]?.length ?? 0; if (s.dimensions && dim !== s.dimensions) throw new EmbedError('error', `wrong dimension: ${s.dimensions} were asked for, the model returned ${dim}`);
  return out;
}
/** A failure of the built-in embedder as the error the rest of the package already knows: a timeout stays a timeout, everything else is an error, and the one-line fix travels with it. */
export function toEmbedError(e: unknown): EmbedError {
  if (e instanceof EmbedError) return e;
  if (e instanceof LocalEmbedError) return new EmbedError(e.kind === 'timeout' ? 'timeout' : 'error', e.message, undefined, e.fix);
  return new EmbedError('error', String((e as Error)?.message ?? e).slice(0, 160));
}

function parseEmbeddings(s: EmbeddingSettings, json: unknown, want: number): Float32Array[] {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data) || data.length !== want) throw new EmbedError('error', `the endpoint returned ${Array.isArray(data) ? data.length : 'no'} embeddings for ${want} inputs`);
  const rows = data.map((d, i) => ({ i: typeof (d as { index?: unknown })?.index === 'number' ? (d as { index: number }).index : i, e: (d as { embedding?: unknown })?.embedding }));
  rows.sort((a, b) => a.i - b.i);
  let dim = -1; const out: Float32Array[] = [];
  for (const r of rows) {
    if (!Array.isArray(r.e) || !r.e.length || !r.e.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new EmbedError('error', 'the endpoint returned an embedding that is not a list of numbers');
    if (dim < 0) dim = r.e.length; else if (r.e.length !== dim) throw new EmbedError('error', 'the endpoint returned embeddings of different lengths');
    out.push(l2normalize(r.e as number[]));
  }
  if (s.dimensions && dim !== s.dimensions) throw new EmbedError('error', `wrong dimension: ${s.dimensions} were asked for, the endpoint returned ${dim}`);
  return out;
}

/** The query side: the query prefix, then one embedding; short time limit and one retry (a search waits for it). */
export async function embedQuery(s: EmbeddingSettings, query: string, o: { env: NodeJS.ProcessEnv; fetchFn?: typeof fetch; sleep?: (ms: number) => Promise<void>; local?: LocalOpts; guarding?: Guarding; context?: ScanContext }): Promise<Float32Array> {
  const [v] = await embedTexts(s, [s.queryPrefix + query], { env: o.env, timeoutMs: s.queryTimeoutMs, retries: 1, backoffMs: 150, priority: 'query', task: 'query', sources: ['query'], ...(o.guarding ? { guarding: o.guarding } : {}), ...(o.context ? { contexts: [o.context] } : {}), ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), ...(o.sleep ? { sleep: o.sleep } : {}), ...(o.local ? { local: o.local } : {}) });
  return v!;
}
