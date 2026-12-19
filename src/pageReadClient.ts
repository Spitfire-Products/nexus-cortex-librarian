// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The one HTTP shape the page reader speaks: an OpenAI-compatible `POST <endpoint>/chat/completions` with the prompt and the page as an `image_url` data URL (`data:image/png;base64,...`), temperature 0, no streaming. The reply's text is the page.
 *  `probeEndpoint` is a GET of `<endpoint>/models` and never carries a page. The key is read from the environment variable the block NAMES, sent as a bearer header, and never written to a message, a file or a log. Redirects are refused (a redirect
 *  must not carry a page to another host). Every failure is a PageReadError with a one-line reason that holds no key and no body of the reply. */
import type { VisionSettings } from './pageReadConfig.js';

/** CONNECTION-LEVEL (the reader did not answer at all; the page is NOT counted as an attempt): `noreply` = refused, reset, unknown host, or no reply byte at all within the time limit.
 *  ONE EXCEPTION, decided by the caller (pageReadPhase.ts), not here: a `noreply` that is a plain TIMEOUT (`timedOut`, no byte before `timeoutSec`) is ambiguous (a dead reader, or a live one that is still working: a non-streamed reply sends no byte until the page is done), so the caller asks the
 *  endpoint's model list once; when ANY HTTP reply arrives the page counts as a try (`no answer within N s while the reader is running ... raise timeoutSec`), when none does it stays connection-level and the page is not counted.
 *  REPLY-LEVEL (the request was accepted; the page IS counted): `timeout` = the reply started and did not finish in time; `http` = an HTTP error status; `auth` = 401 / 403 (the run stops: every page would fail the same way); `cut` / `format` = the reply could not be used. */
export type PageReadErrorKind = 'noreply' | 'timeout' | 'http' | 'auth' | 'cut' | 'format';
/** Did the reader answer at all? false = a connection-level failure: it does not count against the page. */
export const isConnectionLevel = (e: unknown): boolean => e instanceof PageReadError && e.kind === 'noreply';
export class PageReadError extends Error { constructor(readonly kind: PageReadErrorKind, message: string, readonly status?: number, /** `noreply` only: the cause was the time limit (no reply byte in time), not a refused connection or an unknown host */ readonly timedOut = false) { super(message); this.name = 'PageReadError'; } }

/** The output limit of one page (tokens). A reply that stops at it is not used (a half page must never look like a whole one). */
export const PAGE_MAX_TOKENS = 4096;
const MAX_REPLY_BYTES = 4 * 1024 * 1024;
const isAbort = (e: unknown): boolean => { const n = (e as { name?: string } | null)?.name; return n === 'TimeoutError' || n === 'AbortError'; };
const redact = (msg: string, key: string | undefined): string => { let m = msg; if (key && key.length >= 4) m = m.split(key).join('***'); return m.replace(/Bearer\s+\S+/gi, 'Bearer ***').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120); };
const keyOf = (s: VisionSettings, env: NodeJS.ProcessEnv): string | undefined => (s.apiKeyEnv ? env[s.apiKeyEnv] || undefined : undefined);

export interface AskOptions { env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch; signal?: AbortSignal }

/** The text the model read from one page picture (PNG bytes). Throws PageReadError. */
export async function askPage(s: VisionSettings, png: Uint8Array, o: AskOptions = {}): Promise<string> {
  const env = o.env ?? process.env; const fetchFn = o.fetchFn ?? fetch; const key = keyOf(s, env);
  const promptPart = { type: 'text', text: s.prompt }; const imagePart = { type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from(png).toString('base64')}` } };
  const body = JSON.stringify({ model: s.model, temperature: 0, max_tokens: PAGE_MAX_TOKENS, stream: false, messages: [{ role: 'user', content: s.imageFirst ? [imagePart, promptPart] : [promptPart, imagePart] }] });
  const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(s.timeoutSec * 1000)]) : AbortSignal.timeout(s.timeoutSec * 1000);
  let res: Response;
  try { res = await fetchFn(s.chatUrl, { method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body }); }
  catch (e) {
    if (isAbort(e)) throw new PageReadError('noreply', `no answer within ${s.timeoutSec} s; the request was stopped`, undefined, true);
    if (/redirect/i.test(String((e as { cause?: { message?: string } })?.cause?.message ?? ''))) throw new PageReadError('http', 'the endpoint answered with a redirect, which is not followed');   // (it answered: a reply-level failure)
    throw new PageReadError('noreply', `the endpoint did not answer (${redact(String((e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.message ?? e), key)})`);
  }
  if (res.status === 401 || res.status === 403) { void res.body?.cancel().catch(() => undefined); throw new PageReadError('auth', `the endpoint refused the request (HTTP ${res.status}): check apiKeyEnv`, res.status); }
  if (!res.ok) { void res.body?.cancel().catch(() => undefined); throw new PageReadError('http', `the endpoint answered HTTP ${res.status}`, res.status); }
  let text: string;
  try { text = await res.text(); } catch (e) { throw isAbort(e) ? new PageReadError('timeout', `no complete answer within ${s.timeoutSec} s; the request was stopped`) : new PageReadError('format', 'the reply could not be read (the connection ended before it was complete)'); }
  if (text.length > MAX_REPLY_BYTES) throw new PageReadError('format', 'the reply is larger than 4 MB');
  let j: { choices?: Array<{ message?: { content?: unknown }; finish_reason?: string }> };
  try { j = JSON.parse(text); } catch { throw new PageReadError('format', 'the reply is not JSON (is the endpoint an OpenAI-compatible chat server?)'); }
  const c = j?.choices?.[0]; if (!c) throw new PageReadError('format', 'the reply has no choices');
  if (c.finish_reason === 'length') throw new PageReadError('cut', `the reply stopped at the output limit (${PAGE_MAX_TOKENS} tokens): the page is not used`);
  const content = c.message?.content;
  const out = typeof content === 'string' ? content : Array.isArray(content) ? content.map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : '')).join('') : undefined;
  if (out === undefined) throw new PageReadError('format', 'the reply has no text');
  return out;
}

/** `ok` = the server is usable (an HTTP reply that is not a refused key or a server error); `answered` = ANY HTTP reply arrived, whatever its status (the server is there), false when nothing did. */
export interface ProbeResult { ok: boolean; answered: boolean; ms: number; message?: string }
/** Is the endpoint answering? A GET of `<endpoint>/models` with a short time limit; no page is sent. Any HTTP answer other than a refusal of the key or a server error counts as reachable (a server may have no model list: 404). */
export async function probeEndpoint(s: VisionSettings, o: AskOptions & { timeoutMs?: number } = {}): Promise<ProbeResult> {
  const env = o.env ?? process.env; const fetchFn = o.fetchFn ?? fetch; const key = keyOf(s, env); const t0 = Date.now(); const limit = o.timeoutMs ?? 3000;
  try {
    const res = await fetchFn(s.modelsUrl, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(limit), headers: { ...(key ? { authorization: `Bearer ${key}` } : {}) } });
    void res.body?.cancel().catch(() => undefined); const ms = Date.now() - t0;
    if (res.status === 401 || res.status === 403) return { ok: false, answered: true, ms, message: `the server refused the key (HTTP ${res.status}): check apiKeyEnv` };
    if (res.status >= 500) return { ok: false, answered: true, ms, message: `the server answered HTTP ${res.status}` };
    return { ok: true, answered: true, ms, ...(res.status === 404 ? { message: 'answered (it has no model list)' } : {}) };
  } catch (e) {
    const ms = Date.now() - t0;
    if (/redirect/i.test(String((e as { cause?: { message?: string } })?.cause?.message ?? ''))) return { ok: false, answered: true, ms, message: 'the server answered with a redirect, which is not followed' };
    return { ok: false, answered: false, ms, message: isAbort(e) ? `no answer within ${Math.round(limit / 100) / 10} s` : `did not answer (${redact(String((e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.message ?? e), key)})` };
  }
}
