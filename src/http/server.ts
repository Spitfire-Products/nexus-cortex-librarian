// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `nexus-librarian serve`: the same library functions as the CLI and the MCP server, reached over HTTP with API keys. Node's own `http` module, no dependency, no TLS (put a reverse proxy in front for that).
 *
 *  What it is: a thin layer. Every request that reaches a library goes through `createLibrarian({ allowedCorpora: <the key's libraries> })` (api.ts, allow.ts): a library the key may not read does not exist for that request, so
 *  it is listed, searched, answered from and opened exactly like one that was never registered. Answers follow `Library.ask`: a model answer only when the configuration allows it, and a `sensitive` library never reaches an
 *  endpoint outside this machine or a private network. The server never writes to a library's documents or its configuration (no refresh, add, remove or scope over HTTP). It does write two things of its own: the librarian's index store (a search of a library whose stored index is missing,
 *  stale or unreadable rebuilds that index under the store folder, as the command line does) and the day a key was last used (a second file next to the key file).
 *
 *  Routes (JSON): GET / (the search page), GET /health (no key: only that it runs, the version and the contract version), GET /v1/libraries, GET /v1/status (the level summary of the key's own libraries), GET|POST /v1/search, GET|POST /v1/answer, GET /v1/open?hit=<token> (README: "Serve it over HTTP").
 *  With a `graph` block configured (and only then): search and answer also carry `graph` and `related`, and GET /v1/entity/<id> returns one entity of a library the key may read (a library the key may not read has no entities: 404, as for an id that never existed).
 *  Nothing that leaves the server names a path on the server: hits carry the path INSIDE the library (`rel`) and the citation; `open` is a token the server issued for a hit of a library the same key may read, never a path. */
import { excludeProblem } from '../exclude.js';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createLibrarian, CONTRACT_VERSION, type AnswerResult, type Librarian, type LibrarianHit, type LibrarianSearchOptions, type SearchResult } from '../api.js';
import { loadConfig, storeRoot, type LibrarianConfig } from '../config.js';
import { graphActive } from '../graphQuery.js';
import { guarding, noticeOf, redactStrings, type Reader } from '../redaction.js';
import { LibrarianError } from '../errors.js';
import { libraryStatus } from '../status.js';
import { VERSION } from '../version.js';
import { KeyStore, type AuthKey } from './keys.js';
import { RateLimiter } from './limits.js';
import { PAGE_CSP, PAGE_HTML } from './page.js';

export interface HttpLimits {
  /** largest request body, bytes (413 above) */ bodyBytes: number;
  /** longest question, characters (400 above) */ queryChars: number;
  /** most passages one request may ask for (400 above) */ maxK: number;
  /** requests a minute per key, per address (requests that present a key; requests without one have a counter of the same size of their own), and failed sign-ins a minute per address (a request that PRESENTED a key that does not open; 429 above, with Retry-After) */ ratePerKey: number; ratePerAddress: number; failedPerAddress: number;
  /** requests a minute per address that were refused before any key was looked at (a foreign browser origin, a host name this server does not answer to): a bucket of their own, so they never use up the budget of a request that carries a key (429 above) */ refusedPerAddress: number;
  /** the rate window, milliseconds */ windowMs: number;
  /** a request that takes longer is answered 504 (the work in flight cannot be stopped: searches run on this process's thread) */ requestTimeoutMs: number;
  /** a connection that has not finished sending its request headers within this long is closed (408); one that has not finished the whole request (headers and body) within `requestTimeoutMs` is closed; an idle keep-alive connection is closed after `keepAliveMs`; at most `maxConnections` connections are open at once (a new one over the cap is closed at once) */ headersTimeoutMs: number; keepAliveMs: number; maxConnections: number;
  /** how long an `open` token lives, how many one key may hold, how many all keys together may hold */ openTtlMs: number; openPerKey: number; openTotal: number;
}
export const DEFAULT_LIMITS: HttpLimits = { bodyBytes: 64 * 1024, queryChars: 500, maxK: 20, ratePerKey: 60, ratePerAddress: 120, failedPerAddress: 20, refusedPerAddress: 60, windowMs: 60_000, requestTimeoutMs: 30_000, headersTimeoutMs: 5_000, keepAliveMs: 5_000, maxConnections: 128, openTtlMs: 15 * 60_000, openPerKey: 500, openTotal: 20_000 };
export const DEFAULT_PORT = 7437;

export interface HttpServerOptions {
  host?: string; port?: number; env?: NodeJS.ProcessEnv; cwd?: string;
  /** the configuration to serve (default: the usual configuration files, read again on every request, as the CLI does) */ config?: LibrarianConfig;
  /** the key file (default: `~/.cortex/librarian-keys.json`, or `$LIBRARIAN_KEYS_FILE`) */ keysFile: string;
  /** browser origins allowed to call the API (exact match). None = no CORS header is ever sent and OPTIONS is refused */ corsOrigins?: string[];
  /** host names (not addresses of this machine) the server answers to besides 127.0.0.1, localhost and [::1], for a reverse proxy that forwards the public name (`library.example.com`). Without any, and bound to a loopback address, a request whose Host header is anything else is refused (421): DNS rebinding */ allowedHosts?: string[];
  /** put the question text in the access log (default: never) */ logQueries?: boolean;
  /** receives one JSON line per request (default: stderr) */ log?: (line: string) => void;
  limits?: Partial<HttpLimits>; now?: () => number;
}
export interface LibrarianHttpServer { server: http.Server; keys: KeyStore; listen(): Promise<{ host: string; port: number }>; close(): Promise<void> }

/** `https://app.example.com`, `http://localhost:5173`: scheme, host and an optional port, nothing else. `*` and `null` are refused. */
export function parseCorsOrigin(text: string): string {
  const t = text.trim();
  if (t === '*' || t === 'null') throw new Error(`--cors-origin cannot be "${t}": name the exact origin (for example https://app.example.com).`);
  if (/[*\s]/.test(t)) throw new Error(`--cors-origin "${t}" must name one exact origin, without a wildcard.`);
  let u: URL; try { u = new URL(t); } catch { throw new Error(`--cors-origin "${t}" is not an origin (for example https://app.example.com).`); }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.origin !== t.replace(/\/$/, '')) throw new Error(`--cors-origin "${t}" must be just scheme, host and optional port (for example https://app.example.com).`);
  return u.origin;
}
export const isLoopbackHost = (h: string): boolean => h === 'localhost' || h === '::1' || h === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(h);

/** `library.example.com`: a host name (or an IPv6 address in brackets), nothing else: no scheme, port or path. */
export function parseAllowedHost(text: string): string {
  const t = text.trim().toLowerCase();
  if (!/^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)$/.test(t)) throw new Error(`--allowed-host "${text.trim()}" must be a host name (for example library.example.com), without a scheme, a port or a path.`);
  return t;
}
const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** The name and port of a Host header, or null when it is not one. */
function parseHostHeader(h: string | undefined): { name: string; port: number | null } | null {
  if (typeof h !== 'string' || h.length > 255) return null;
  const m = /^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9][A-Za-z0-9.-]*)(?::(\d{1,5}))?$/.exec(h.trim()); if (!m) return null;
  return { name: m[1]!.toLowerCase(), port: m[2] !== undefined ? Number(m[2]) : null };
}

/** Who reads what this server sends: a key holder, in the role `serve`. A network caller may be a program or an agent: it sees no more than the policy grants that role (`roles.serve`), and without that nothing. */
const SERVE_READER: Reader = { point: 'person', role: 'serve' };

// ---- the open tokens --------------------------------------------------------------------------------------------------------------------------------------------------------------------

interface OpenEntry { kid: string; library: string; rel: string; cite: string; heading: string; headingPath?: string[]; start: number; end: number; page?: number; pageEnd?: number; sheet?: string; range?: string; hint: string; text: string; expires: number }
/** What a hit's `open.token` stands for: a snapshot the server took when it issued the token, for the key it issued it to. The token is 18 random bytes: it cannot be derived or forged, and another key (or a library the key may not read) finds nothing. */
class OpenTokens {
  private m = new Map<string, OpenEntry>();
  constructor(private readonly ttl: number, private readonly perKey: number, private readonly total: number, private readonly now: () => number) {}
  issue(e: Omit<OpenEntry, 'expires'>): string {
    const t = this.now(); const token = 'ot_' + crypto.randomBytes(18).toString('base64url');
    let mine = 0; for (const v of this.m.values()) if (v.kid === e.kid) mine++;
    if (mine >= this.perKey) for (const [k, v] of this.m) if (v.kid === e.kid) { this.m.delete(k); break; }
    if (this.m.size >= this.total) { for (const [k, v] of this.m) if (v.expires <= t) this.m.delete(k); if (this.m.size >= this.total) this.m.delete(this.m.keys().next().value as string); }
    this.m.set(token, { ...e, expires: t + this.ttl }); return token;
  }
  get(kid: string, token: string): OpenEntry | null {
    const e = this.m.get(token); if (!e) return null; if (e.expires <= this.now()) { this.m.delete(token); return null; }
    return e.kid === kid ? e : null;
  }
}
const TOKEN_RE = /^ot_[A-Za-z0-9_-]{24}$/;

// ---- request helpers --------------------------------------------------------------------------------------------------------------------------------------------------------------------

class HttpError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }
const bad = (code: string, message: string): HttpError => new HttpError(400, code, message);
const UNAUTHORIZED = { error: 'unauthorized', message: 'A valid API key is required (Authorization: Bearer <key>).' };
const ORIGIN_REFUSED = { error: 'origin_not_allowed', message: 'That origin is not allowed.' };
const HOST_REFUSED = { error: 'host_not_allowed', message: 'This server does not answer to that host name.' };
const NOT_FOUND = { error: 'not_found', message: 'No such route.' };
const NO_HIT = { error: 'not_found', message: 'No such hit (it may have expired: search again).' };
const NO_ENTITY = { error: 'not_found', message: 'No such entity.' };

const asInt = (v: unknown, what: string, max: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,6}$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1) throw bad('invalid_argument', `${what} must be a whole number of at least 1.`);
  if (n > max) throw bad('invalid_argument', `${what} must be at most ${max}.`);
  return n;
};
const asFlag = (v: unknown, what: string): boolean => {
  if (typeof v === 'boolean') return v; if (v === '1' || v === 'true') return true; if (v === '0' || v === 'false') return false;
  throw bad('invalid_argument', `${what} must be true or false.`);
};

interface Params { query: string; library?: string; k?: number; dedupe?: 'none' | 'document' | 'stem'; perDocument?: number; allCopies?: boolean; lexical: boolean; answer: boolean; extractive: boolean; hosted: boolean; exclude?: string[] }
function parseParams(src: Record<string, unknown>, limits: HttpLimits, wantAnswer: boolean): Params {
  const first = (...names: string[]): unknown => { for (const n of names) if (src[n] !== undefined) return src[n]; return undefined; };
  const q = first('query', 'q', 'question');
  if (typeof q !== 'string' || !q.trim()) throw bad('invalid_argument', 'A question is required (query).');
  if (q.length > limits.queryChars) throw bad('query_too_long', `The question must be at most ${limits.queryChars} characters.`);
  const p: Params = { query: q, lexical: false, answer: wantAnswer, extractive: false, hosted: false };
  const lib = first('library', 'corpus'); if (lib !== undefined) { if (typeof lib !== 'string' || !lib || lib.length > 200) throw bad('invalid_argument', 'library must be a library id (a non-empty string).'); p.library = lib; }
  if (src['k'] !== undefined) p.k = asInt(src['k'], 'k', limits.maxK);
  if (src['dedupe'] !== undefined) { if (src['dedupe'] !== 'none' && src['dedupe'] !== 'document' && src['dedupe'] !== 'stem') throw bad('invalid_argument', "dedupe must be 'none', 'document' or 'stem'."); p.dedupe = src['dedupe']; }
  if (src['perDocument'] !== undefined) p.perDocument = asInt(src['perDocument'], 'perDocument', limits.maxK);
  if (src['allCopies'] !== undefined) p.allCopies = asFlag(src['allCopies'], 'allCopies');
  if (src['lexical'] !== undefined) p.lexical = asFlag(src['lexical'], 'lexical');
  if (!wantAnswer && src['answer'] !== undefined) p.answer = asFlag(src['answer'], 'answer');
  if (src['exclude'] !== undefined) { const why = excludeProblem(src['exclude']); if (why) throw bad('invalid_argument', why); p.exclude = src['exclude'] as string[]; }
  if (src['mode'] !== undefined) { if (src['mode'] !== 'auto' && src['mode'] !== 'extractive') throw bad('invalid_argument', "mode must be 'auto' (the library's configuration decides, as on the command line) or 'extractive' (never ask a model)."); p.extractive = src['mode'] === 'extractive'; }
  if (src['shape'] !== undefined) { if (src['shape'] !== 'hosted') throw bad('invalid_argument', "shape must be 'hosted' or absent."); p.hosted = true; }
  return p;
}

// ---- the server ------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export function createHttpServer(o: HttpServerOptions): LibrarianHttpServer {
  const limits: HttpLimits = { ...DEFAULT_LIMITS, ...o.limits }; const env = o.env ?? process.env; const now = o.now ?? Date.now; const host = o.host ?? '127.0.0.1';
  const cors = new Set((o.corsOrigins ?? []).map(parseCorsOrigin)); const allowedHosts = new Set((o.allowedHosts ?? []).map(parseAllowedHost));
  // The Host header is checked when the server is bound to this machine only (or when host names were named): a page on another site can point its own name at 127.0.0.1 (DNS rebinding) and then reads the answers as if they were its own. A server bound to another address is reached by whatever name the network gives it, so it is not checked unless names were given.
  const strictHost = isLoopbackHost(host) || allowedHosts.size > 0; const tlsFront = !isLoopbackHost(host) || allowedHosts.size > 0;
  const emit = o.log ?? ((line: string): void => { process.stderr.write(line + '\n'); });
  const keys = new KeyStore(o.keysFile, now);
  const byAddress = new RateLimiter(limits.ratePerAddress, limits.windowMs, now); const anonymous = new RateLimiter(limits.ratePerAddress, limits.windowMs, now); const refused = new RateLimiter(limits.refusedPerAddress, limits.windowMs, now); const byKey = new RateLimiter(limits.ratePerKey, limits.windowMs, now); const failed = new RateLimiter(limits.failedPerAddress, limits.windowMs, now);
  const tokens = new OpenTokens(limits.openTtlMs, limits.openPerKey, limits.openTotal, now);
  const config = (): LibrarianConfig => o.config ?? loadConfig(env, o.cwd ?? process.cwd());
  const librarianFor = (key: AuthKey, extractiveOnly = false): { lib: Librarian; cfg: LibrarianConfig } => {
    const cfg0 = config(); let cfg = cfg0; if (extractiveOnly) { const { answer: a, ...rest } = cfg0; cfg = a?.passages !== undefined ? { ...rest, answer: { provider: 'extractive', passages: a.passages } } : rest; }   // (no model, but the number of passages still holds)
    return { lib: createLibrarian({ config: cfg, env, allowedCorpora: key.libraries, reader: SERVE_READER, ...(o.cwd ? { cwd: o.cwd } : {}) }), cfg: cfg0 };
  };

  /** a path on this server, as the text of a note or an error would show it, made harmless */
  const scrub = (text: string, cfg: LibrarianConfig): string => {
    const roots = [...cfg.corpora.flatMap((c) => [c.root, ...c.paths]), storeRoot(cfg, env), env.HOME, env.CORTEX_HOME].filter((x): x is string => typeof x === 'string' && x.length > 3).sort((a, b) => b.length - a.length);
    let t = text; for (const r of roots) t = t.split(r).join('<server path>'); return t;
  };

  /** What a stranger may learn from the server: that it runs, and which version. Nothing about the install (no count of libraries, no model endpoint, no level): that is behind a key (`/v1/status`) and limited to the key's own libraries. */
  const graphOn = (): boolean => { try { return graphActive(config(), env); } catch { return false; } };   // (the `/v1/entity` route exists only while a `graph` block is configured)
  const health = (): unknown => ({ ok: true, version: VERSION, contractVersion: CONTRACT_VERSION });
  /** The level summary of the libraries ONE key may read (counts, how answers are made), cached for ten seconds per key. */
  const statusCache = new Map<string, { at: number; body: unknown }>();
  const statusOf = (key: AuthKey): unknown => {
    const t = now(); const hit = statusCache.get(key.id); if (hit && t - hit.at < 10_000) return hit.body;
    let level: unknown = null; try { const s = libraryStatus(o.cwd ?? process.cwd(), { env, light: true, allowedCorpora: key.libraries }, config()).levelSummary; if (s) level = { level: s.level, atLevel: s.atLevel, answers: s.answers }; } catch { /* an unreadable configuration is shown as no level */ }
    const body = { level }; if (statusCache.size >= 1000) statusCache.clear(); statusCache.set(key.id, { at: t, body }); return body;
  };

  // ---- shaping what leaves the server
  const locOf = (l: NonNullable<LibrarianHit['loc']>): Record<string, unknown> => { const { src: _s, ...rest } = l; void _s; return rest; };
  const shapeHit = (h: LibrarianHit, lib: Librarian, key: AuthKey, cfg: LibrarianConfig): Record<string, unknown> => {
    let hint = `Open ${h.rel.split('/').pop()}.`; let target: { page?: number; sheet?: string; range?: string; kind?: string; headingPath?: string[] } = {};
    try { const t = lib.open(h); hint = t.hint; target = { ...(t.page !== undefined ? { page: t.page } : {}), ...(t.sheet !== undefined ? { sheet: t.sheet } : {}), ...(t.range !== undefined ? { range: t.range } : {}), ...(t.kind ? { kind: t.kind } : {}), ...(t.headingPath ? { headingPath: t.headingPath } : {}) }; } catch { /* a hint is a convenience */ }
    const token = tokens.issue({ kid: key.id, library: h.corpus, rel: h.rel, cite: h.cite, heading: h.heading, ...(target.headingPath ? { headingPath: target.headingPath } : {}), start: h.start, end: h.end, ...(h.loc?.page !== undefined ? { page: h.loc.page } : {}), ...(h.loc?.pageEnd !== undefined ? { pageEnd: h.loc.pageEnd } : {}), ...(h.loc?.sheet !== undefined ? { sheet: h.loc.sheet } : {}), ...(h.loc?.range !== undefined ? { range: h.loc.range } : {}), hint: scrub(hint, cfg), text: h.text });
    return { n: h.n, library: h.corpus, rel: h.rel, docKey: h.docKey, heading: h.heading, start: h.start, end: h.end, text: h.text, score: h.score, via: h.via, cover: h.cover, cite: h.cite, ...(h.copies?.length ? { copies: h.copies } : {}), ...(h.loc ? { loc: locOf(h.loc) } : {}), open: { token, hint: scrub(hint, cfg), ...(target.page !== undefined ? { page: target.page } : {}), ...(target.sheet !== undefined ? { sheet: target.sheet } : {}), ...(target.range !== undefined ? { range: target.range } : {}), ...(target.kind ? { kind: target.kind } : {}) }, ...(h.alsoIn ? { alsoIn: h.alsoIn } : {}), ...(h.rerankScore !== undefined ? { rerankScore: h.rerankScore } : {}) };
  };
  /** the result shape of the hosted search service this route is modelled on (chunkId, documentId, title, kind, page, heading, passage, drivePath, score), for a client that already reads it */
  const hostedResult = (h: Record<string, unknown>): Record<string, unknown> => {
    const rel = String(h['rel']); const name = rel.split('/').pop() ?? rel; const dot = name.lastIndexOf('.'); const loc = h['loc'] as { page?: number } | undefined;
    return { chunkId: `${String(h['library'])}:${rel}:${String(h['start'])}-${String(h['end'])}`, documentId: `${String(h['library'])}:${rel}`, title: dot > 0 ? name.slice(0, dot) : name, kind: dot > 0 ? name.slice(dot + 1).toLowerCase() : '', ...(loc?.page !== undefined ? { page: loc.page } : {}), heading: h['heading'], passage: h['text'], drivePath: rel, score: h['score'], cite: h['cite'], ...(h['rerankScore'] !== undefined ? { rerank: h['rerankScore'] } : {}) };
  };
  const notes = (r: { note?: string; redaction?: object; rerank?: { state: string; order: string; reason?: string; blend?: number; candidates?: number }; notExtracted?: Array<{ corpus: string; pending: number; total: number }> }, cfg: LibrarianConfig): Record<string, unknown> => ({ ...(r.note ? { note: scrub(r.note, cfg) } : {}), ...(r.redaction ? { redaction: r.redaction } : {}), ...(r.rerank ? { rerank: { ...r.rerank } } : {}), ...(r.notExtracted?.length ? { notExtracted: r.notExtracted.map((x) => ({ library: x.corpus, pending: x.pending, total: x.total })) } : {}) });

  /** Everything that goes out to a key holder passes the policy once more, string by string (paths, titles, hints, entity names; the passages were masked with their library known). The open token is ours and is left as it is. */
  const forPerson = <T extends object>(body: T): T => {
    const g = guarding(env, o.cwd ?? process.cwd()); const tokens: unknown[] = [];
    const hold = (v: unknown): unknown => (Array.isArray(v) ? v.map(hold) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'token' && typeof x === 'string' ? tokens.push(x) - 1 : hold(x)])) : v);
    const back = (v: unknown): unknown => (Array.isArray(v) ? v.map(back) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'token' && typeof x === 'number' ? tokens[x] : back(x)])) : v);
    const out = back(redactStrings(hold(body), g, SERVE_READER)) as T & { redaction?: unknown }; const redaction = noticeOf(g);
    return redaction && !out.redaction ? { ...out, redaction } : out;
  };
  const graphFields = (r: { graph?: unknown; related?: unknown; graphNote?: string }): Record<string, unknown> => (r.graph ? { graph: r.graph, related: r.related ?? [], ...(r.graphNote ? { graphNote: r.graphNote } : {}) } : {});
  const doSearch = async (key: AuthKey, p: Params, withAnswer: boolean): Promise<Record<string, unknown>> => {
    const t0 = now(); const { lib, cfg } = librarianFor(key, p.extractive);
    const opts: LibrarianSearchOptions = { ...(p.k ? { k: p.k } : {}), ...(p.library ? { corpus: p.library } : {}), ...(p.dedupe ? { dedupe: p.dedupe } : {}), ...(p.perDocument ? { perDocument: p.perDocument } : {}), ...(p.allCopies ? { allCopies: true } : {}), ...(p.lexical ? { lexical: true } : {}), ...(p.exclude ? { exclude: p.exclude } : {}) };
    const common = { query: p.query, library: p.library ?? null, corpus: p.library ?? null, corpora: [...key.libraries] };
    if (!withAnswer) {
      const r: SearchResult = await lib.search(p.query, opts); const hits = r.hits.map((h) => shapeHit(h, lib, key, cfg));
      return { ...common, searched: r.searched, hits, ...(p.hosted ? { results: hits.map(hostedResult) } : {}), ...(r.excludedUnknown ? { excludedUnknown: r.excludedUnknown } : {}), ...notes(r, cfg), ...graphFields(r), took: now() - t0 };
    }
    const r: AnswerResult = await lib.answer(p.query, opts); const hits = r.hits.map((h) => shapeHit(h, lib, key, cfg)); const tokenOf = (n: number): unknown => (hits[n - 1]?.['open'] as { token?: string } | undefined)?.token;
    const sources = r.sources.map((s) => ({ n: s.n, rel: s.rel, heading: s.heading, start: s.start, end: s.end, cite: s.cite, ...(s.loc ? { loc: locOf(s.loc) } : {}), ...(tokenOf(s.n) ? { open: { token: tokenOf(s.n) } } : {}) }));
    const answer = { text: r.answer.text, mode: r.answer.mode, ...(r.answer.mode === 'model' && cfg.answer?.model ? { model: cfg.answer.model } : {}), sources, ...(r.answer.note ? { note: scrub(r.answer.note, cfg) } : {}) };
    return { ...common, searched: r.searched, hits, answer, ...(p.hosted ? { results: hits.map(hostedResult) } : {}), ...(r.excludedUnknown ? { excludedUnknown: r.excludedUnknown } : {}), ...notes(r, cfg), ...graphFields(r), took: now() - t0 };
  };

  const hostOk = (req: http.IncomingMessage): boolean => {
    if (!strictHost) return true;
    const h = parseHostHeader(req.headers.host); if (!h) return false;
    if (allowedHosts.has(h.name)) return true;
    const port = req.socket.localPort; return LOOPBACK_NAMES.has(h.name) && (h.port === port || (h.port === null && port === 80));
  };
  /** Is this a request from a browser page that is not this server's own page and not one of the `--cors-origin` pages? An `Origin` header names the page that sent it: this server's own origin (`http://<the Host it was reached by>`) or an origin named with --cors-origin is fine, anything else (a page on another site, `null`) is not. A command-line client sends no `Origin` and passes. A browser sends no `Origin` on a plain cross-site GET, but it does send `Sec-Fetch-Site`: a cross-site or same-site request that is not a page navigation is refused too. */
  const foreignOrigin = (req: http.IncomingMessage, origin: string | undefined): boolean => {
    if (typeof origin === 'string') {
      if (cors.has(origin)) return false;
      const h = req.headers.host; return !(typeof h === 'string' && (origin === `http://${h.toLowerCase()}` || (tlsFront && origin === `https://${h.toLowerCase()}`)));
    }
    const site = req.headers['sec-fetch-site'];
    return (site === 'cross-site' || site === 'same-site') && req.headers['sec-fetch-mode'] !== 'navigate';
  };

  // ---- one request
  const handle = async (req: http.IncomingMessage, res: http.ServerResponse, ctx: { key?: string; query?: string }): Promise<void> => {
    const method = req.method ?? 'GET';
    const send = (status: number, body: unknown, extra: Record<string, string | number> = {}): void => { if (res.headersSent) return; const text = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", ...extra }); res.end(text); };
    // headers every answer carries
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Vary', 'Authorization, Origin'); res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const addr = req.socket.remoteAddress ?? 'unknown'; const origin = req.headers.origin;
    // A refusal that happens before any key is looked at (a host name this server does not answer to, a foreign browser origin) is counted in a bucket of its own, never in the budget of the request that carries a key: a web page open in the user's browser can send requests to this address, and it must not be able to use up the legitimate user's allowance or lock the address out.
    const refuse = (status: number, body: unknown): void => { const r = refused.hit(addr); if (!r.ok) return send(429, { error: 'rate_limited', message: 'Too many refused requests from this address.' }, { 'Retry-After': r.retryAfterSec }); return send(status, body); };
    if (!hostOk(req)) return refuse(421, HOST_REFUSED);
    if (method !== 'GET' && method !== 'POST' && !(method === 'OPTIONS' && cors.size)) return send(405, { error: 'method_not_allowed', message: 'Only GET and POST are served.' }, { Allow: cors.size ? 'GET, POST, OPTIONS' : 'GET, POST' });
    if ((req.url ?? '').length > 2048) return send(414, { error: 'uri_too_long', message: 'The address is too long.' });
    // The route is the path exactly as it was sent, up to the first `?`, and only an exact known path is a route: `//x/v1/libraries`, `/v1//libraries`, `/v1/libraries/`, an encoded name and an absolute-form target (`GET http://other.example/v1/libraries`) are all 404, never read as something else.
    const target = req.url ?? '/'; const qAt = target.indexOf('?'); const route = qAt < 0 ? target : target.slice(0, qAt); const params = new URLSearchParams(qAt < 0 ? '' : target.slice(qAt + 1));
    if (foreignOrigin(req, origin)) return refuse(403, ORIGIN_REFUSED);
    // CORS: only for an origin named with --cors-origin, matched exactly; no credentials header is ever sent (the key travels in the Authorization header)
    if (cors.size && typeof origin === 'string' && cors.has(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'); res.setHeader('Access-Control-Max-Age', '600'); }
    const allowed: Record<string, string[]> = { '/v1/libraries': ['GET'], '/v1/corpora': ['GET'], '/v1/search': ['GET', 'POST'], '/v1/answer': ['GET', 'POST'], '/v1/open': ['GET'], '/v1/status': ['GET'] };
    // Two counters per address: requests that PRESENT a key (the per-address limit), and every other request (a counter of the same size, of its own). A request without a key can then never use up what a request with one is allowed.
    const entityId = route.startsWith('/v1/entity/') && graphOn() ? route.slice('/v1/entity/'.length) : undefined;   // the route of one entity: the id is the rest of the path, exactly as sent
    const presenting = !!(allowed[route] ?? (entityId !== undefined ? ['GET'] : undefined)) && typeof req.headers.authorization === 'string' && req.headers.authorization.trim() !== '';
    const a = (presenting ? byAddress : anonymous).hit(addr); if (!a.ok) return send(429, { error: 'rate_limited', message: 'Too many requests from this address.' }, { 'Retry-After': a.retryAfterSec });
    if (method === 'OPTIONS') { if (typeof origin === 'string' && cors.has(origin)) { res.writeHead(204, { 'content-length': 0 }); res.end(); return; } return send(403, ORIGIN_REFUSED); }

    // routes that need no key
    if (route === '/') { if (method !== 'GET') return send(405, { error: 'method_not_allowed', message: 'Use GET.' }, { Allow: 'GET' }); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': Buffer.byteLength(PAGE_HTML), 'content-security-policy': PAGE_CSP }); res.end(PAGE_HTML); return; }
    if (route === '/health') { if (method !== 'GET') return send(405, { error: 'method_not_allowed', message: 'Use GET.' }, { Allow: 'GET' }); return send(200, health()); }
    const methods = allowed[route] ?? (entityId !== undefined ? ['GET'] : undefined); if (!methods) return send(404, NOT_FOUND);
    if (!methods.includes(method)) return send(405, { error: 'method_not_allowed', message: `Use ${methods.join(' or ')}.` }, { Allow: methods.join(', ') });

    // the key: the same answer and the same steps whatever is wrong with a key that was presented. A request that presents NO key is answered 401 and is not a failed sign-in (a web page can send those from the user's own browser).
    if (!presenting) return send(401, UNAUTHORIZED, { 'WWW-Authenticate': 'Bearer realm="librarian"' });
    if (failed.full(addr)) return send(429, { error: 'rate_limited', message: 'Too many failed attempts from this address.' }, { 'Retry-After': Math.ceil(limits.windowMs / 1000) });
    const m = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(typeof req.headers.authorization === 'string' ? req.headers.authorization : '');
    const key = keys.check(m?.[1]);
    if (!key) { failed.hit(addr); return send(401, UNAUTHORIZED, { 'WWW-Authenticate': 'Bearer realm="librarian"' }); }
    ctx.key = key.id;
    const k = byKey.hit(key.id); if (!k.ok) return send(429, { error: 'rate_limited', message: 'Too many requests for this key.' }, { 'Retry-After': k.retryAfterSec });

    try {
      if (route === '/v1/libraries' || route === '/v1/corpora') {
        const { lib } = librarianFor(key); const list = await lib.list();
        const libraries = list.map((l) => ({ id: l.id, title: l.title, files: l.files, passages: l.chunks, lastIndexed: l.lastIndexed, level: l.level, answer: l.answerLeg.mode, ...(l.builtin ? { builtin: true } : {}) }));
        return send(200, { libraries, corpora: libraries.map((l) => l.id), default: libraries[0]?.id ?? null });
      }
      if (route === '/v1/status') return send(200, statusOf(key));
      if (route === '/v1/open') {
        const t = params.get('hit') ?? ''; const e = TOKEN_RE.test(t) ? tokens.get(key.id, t) : null;
        // the token must have been issued to THIS key, and the key must still read that library: anything else is "no such hit"
        if (!e || !key.libraries.includes(e.library)) return send(404, NO_HIT);
        return send(200, { library: e.library, rel: e.rel, cite: e.cite, heading: e.heading, ...(e.headingPath ? { headingPath: e.headingPath } : {}), start: e.start, end: e.end, ...(e.page !== undefined ? { page: e.page } : {}), ...(e.pageEnd !== undefined ? { pageEnd: e.pageEnd } : {}), ...(e.sheet !== undefined ? { sheet: e.sheet } : {}), ...(e.range !== undefined ? { range: e.range } : {}), hint: e.hint, text: e.text });
      }
      if (entityId !== undefined) {
        if (params.has('exclude')) throw bad('invalid_argument', 'This route does not take exclude.');
        let id = ''; try { id = decodeURIComponent(entityId); } catch { return send(404, NO_ENTITY); }
        if (!id || id.length > 300 || /[\u0000-\u001f\u007f]/.test(id)) return send(404, NO_ENTITY);
        const r = await librarianFor(key).lib.entity(id);   // (through the key's own allow-list: an entity of another library does not exist for it)
        if (!r.entity && !r.matches && !r.withheld) return send(404, NO_ENTITY);
        const { note, ...rest } = r; return send(200, forPerson({ ...rest, ...(note ? { note: scrub(note, config()) } : {}) }));
      }
      // /v1/search and /v1/answer: the parameters come from the query string (GET) or a JSON body (POST)
      let src: Record<string, unknown>;
      // (`exclude` is a list: a GET repeats the parameter, a POST holds it in its body; one in the address of a POST would be dropped, so it is refused)
      if (method === 'GET') src = { ...Object.fromEntries(params.entries()), ...(params.has('exclude') ? { exclude: params.getAll('exclude') } : {}) };
      else {
        if (params.has('exclude')) throw bad('invalid_argument', 'Send exclude in the JSON body of a POST.');
        const type = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
        if (type !== 'application/json') throw new HttpError(415, 'unsupported_media_type', 'Send the request as application/json.');
        const raw = await readBody(req, limits.bodyBytes); let j: unknown; try { j = JSON.parse(raw.toString('utf8')); } catch { throw bad('invalid_json', 'The body is not valid JSON.'); }
        if (!j || typeof j !== 'object' || Array.isArray(j)) throw bad('invalid_json', 'The body must be a JSON object.');
        src = j as Record<string, unknown>;
      }
      const p = parseParams(src, limits, route === '/v1/answer'); if (o.logQueries) ctx.query = p.query;
      return send(200, forPerson(await doSearch(key, p, p.answer)));
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.code, message: e.message }, e.status === 413 ? { Connection: 'close' } : {});
      if (e instanceof LibrarianError && e.code === 'unknown_corpus') return send(404, { error: 'unknown_library', message: scrub(e.message, config()) });
      if (e instanceof LibrarianError && e.code === 'invalid_argument') return send(400, { error: 'invalid_argument', message: scrub(e.message, config()) });
      emit(JSON.stringify({ time: new Date(now()).toISOString(), level: 'error', route, error: e instanceof LibrarianError ? e.code : (e as Error)?.name ?? 'Error' }));
      return send(500, { error: 'internal_error', message: 'The request failed on the server.' });
    }
  };

  // Slow connections: Node checks its timeouts on a timer that defaults to every 30 seconds, so a connection that never finishes its headers or its body could be held for a minute. The timer runs often enough here for the limits below to hold to the second or so.
  const headersTimeout = Math.min(limits.headersTimeoutMs, limits.requestTimeoutMs); const requestTimeout = limits.requestTimeoutMs;
  const server = http.createServer({ connectionsCheckingInterval: Math.max(50, Math.min(1000, Math.floor(headersTimeout / 2))), headersTimeout, requestTimeout, keepAliveTimeout: limits.keepAliveMs }, (req, res) => {
    const t0 = now(); const ctx: { key?: string; query?: string } = {}; let timer: NodeJS.Timeout | undefined;
    res.on('close', () => {
      if (timer) clearTimeout(timer);
      const route = (req.url ?? '').split('?')[0]!.slice(0, 120);
      emit(JSON.stringify({ time: new Date(t0).toISOString(), key: ctx.key ?? null, method: req.method, route, status: res.statusCode, ms: now() - t0, ...(ctx.query !== undefined ? { query: ctx.query.slice(0, 200) } : {}) }));
    });
    const timeout = new Promise<void>((resolve) => { timer = setTimeout(() => { if (!res.headersSent) { const t = JSON.stringify({ error: 'timeout', message: 'The request took too long.' }); res.writeHead(504, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(t), 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }); res.end(t); } resolve(); }, limits.requestTimeoutMs); timer.unref(); });
    void Promise.race([handle(req, res, ctx), timeout]).catch(() => { if (!res.headersSent) { res.writeHead(500, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }); res.end(JSON.stringify({ error: 'internal_error', message: 'The request failed on the server.' })); } });
  });
  server.maxHeadersCount = 50; server.maxConnections = limits.maxConnections;
  return {
    server, keys,
    listen: () => new Promise((resolve, reject) => { server.once('error', reject); server.listen({ host, port: o.port ?? DEFAULT_PORT }, () => { server.off('error', reject); const a = server.address() as AddressInfo; resolve({ host: a.address, port: a.port }); }); }),
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}

/** The body of a request, at most `limit` bytes: a larger one is refused with 413 before it is read to the end. */
function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']); const tooBig = (): HttpError => new HttpError(413, 'payload_too_large', `The request body must be at most ${limit} bytes.`);
    if (Number.isFinite(declared) && declared > limit) { req.resume(); reject(tooBig()); return; }
    const chunks: Buffer[] = []; let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size > limit) { chunks.length = 0; req.removeAllListeners('data'); req.resume(); reject(tooBig()); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', () => reject(bad('bad_request', 'The request could not be read.')));
  });
}
