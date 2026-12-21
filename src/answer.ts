// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Answers: extractive (no model, no network — the best sentences with [n] citations) or any OpenAI-compatible /chat/completions endpoint (Ollama, vLLM, llama.cpp, hosted). Provider failure falls back to extractive. */
import { tokenize } from './bm25.js';
import type { ChunkLoc } from './chunk.js';
import type { AnswerConfig } from './config.js';
import type { Hit } from './retrieve.js';

/** loopback, link-local or private-network host (RFC 1918 / ULA): the only endpoints a `sensitive` library may send passages to. */
export function isPrivateEndpoint(baseUrl: string | undefined): boolean {
  let h: string; try { h = new URL(baseUrl ?? '').hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return false; }
  if (h === 'localhost' || h === '::1' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h); if (m) { const a = Number(m[1]), b = Number(m[2]); return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254); }
  return /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h);
}

export interface Answer { text: string; mode: 'extractive' | 'model'; sources: Array<{ n: number; rel: string; heading: string; start: number; end: number; /** only for an extracted document: page / sheet range / heading path, and the citation to show */ loc?: ChunkLoc; cite?: string; open?: Hit['open'] }>; note?: string; }
const sources = (hits: Hit[]): Answer['sources'] => hits.map((h) => ({ n: h.n, rel: h.rel, heading: h.heading, start: h.start, end: h.end, ...(h.loc ? { loc: h.loc } : {}), ...(h.cite ? { cite: h.cite } : {}), ...(h.open ? { open: h.open } : {}) }));

export function extractiveAnswer(query: string, hits: Hit[], searched?: string[]): Answer {
  // Say WHERE it looked: "nothing matched" must never read like "the library has nothing on this" (a field report: one phrasing declined while another returned passages).
  if (!hits.length) return { text: searched?.length ? `No passage in ${searched.join(', ')} matches that question. The search matches the question's own words and close meanings, so try other words; a passages-only search uses the same engine.` : 'No passage in the library matches that question.', mode: 'extractive', sources: [] };
  const q = new Set(tokenize(query)); const lines: string[] = [];
  // only passages comparable to the best one speak in the answer (found on a customer SOP corpus: a weak 3rd hit put an unrelated sentence in the answer)
  const top = hits[0]!.score;
  for (const h of hits.slice(0, 3).filter((x, i) => i === 0 || x.score >= top * 0.5)) {
    const sentences = h.text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter((s) => s.length > 20);
    const ranked = sentences.map((s, i) => ({ s, i, hit: tokenize(s).filter((t) => q.has(t)).length })).sort((a, b) => b.hit - a.hit || a.i - b.i);
    const take = ranked.filter((r) => r.hit > 0).slice(0, 2).sort((a, b) => a.i - b.i).map((r) => r.s);
    const body = (take.length ? take : sentences.slice(0, 1)).join(' ').slice(0, 420);
    if (body) lines.push(`${body} [${h.n}]`);
  }
  return { text: lines.join('\n\n'), mode: 'extractive', sources: sources(hits) };
}

/** One plain phrase for why the answer model could not be reached. It never repeats the text of the configured address (an address that does not parse would otherwise be echoed back to whoever asked) or any text the endpoint sent. */
function whyUnreachable(e: any): string {
  const text = `${String(e?.message ?? '')} ${String(e?.cause?.message ?? '')}`.toLowerCase();
  if (/redirect/.test(text)) return 'the endpoint answered with a redirect, which is never followed';
  if (e?.name === 'TimeoutError' || /timeout|timed out|aborted/.test(text)) return 'no answer within 60 seconds';
  if (/invalid url|failed to parse url|invalid_url/.test(text) || e?.cause?.code === 'ERR_INVALID_URL' || e?.code === 'ERR_INVALID_URL') return 'the endpoint address is not a valid URL';
  return 'the connection failed';
}

/** Keys of the request body the package owns: an installer cannot set them through `answer.params`. */
const OWN_FIELDS: ReadonlySet<string> = new Set(['model', 'messages', 'stream', 'tools', 'temperature']);
const MAX_PARAMS = 8;
export interface AnswerSettings { temperature?: number; params: Record<string, string | number | boolean>; /** the first mistake in `temperature` or `params`, as a sentence; the block is not used while there is one */ problem?: string }
/** The optional request settings of an `answer` block (0.11.1), checked. Nothing is sent that was not set: with neither key the request carries no temperature. */
export function answerSettings(cfg: Pick<AnswerConfig, 'temperature' | 'params'> | undefined): AnswerSettings {
  const out: AnswerSettings = { params: {} }; if (!cfg) return out; const bad = (problem: string): AnswerSettings => ({ params: {}, problem });
  if (cfg.temperature !== undefined) { if (typeof cfg.temperature !== 'number' || !Number.isFinite(cfg.temperature) || cfg.temperature < 0 || cfg.temperature > 2) return bad('"temperature" in the "answer" block must be a number from 0 to 2'); out.temperature = cfg.temperature; }
  if (cfg.params !== undefined) {
    const p = cfg.params as unknown; if (typeof p !== 'object' || p === null || Array.isArray(p)) return bad('"params" in the "answer" block must be an object of extra request fields, for example { "reasoning_effort": "none" }');
    const keys = Object.keys(p); if (keys.length > MAX_PARAMS) return bad(`"params" in the "answer" block may hold at most ${MAX_PARAMS} fields`);
    for (const k of keys) {
      if (!/^[a-z_]{1,40}$/.test(k)) return bad('a name in "params" of the "answer" block must be 1 to 40 lower-case letters or underscores');
      if (OWN_FIELDS.has(k)) return bad(`"${k}" cannot be set in "params" of the "answer" block (${k === 'temperature' ? 'use "temperature" in the block' : 'the package sets it'})`);
      const v = (p as Record<string, unknown>)[k]; if (!(typeof v === 'string' && v.length <= 200) && !(typeof v === 'number' && Number.isFinite(v)) && typeof v !== 'boolean') return bad(`the value of "${k}" in "params" of the "answer" block must be text (up to 200 characters), a number or true/false`);
      out.params[k] = v as string | number | boolean;
    }
  }
  return out;
}
/** Names only, never values: what the doctor and status lines say about the optional settings, ` (temperature 0.2; extra settings: reasoning_effort)`, or nothing. */
export function settingsLabel(s: AnswerSettings): string {
  const parts = [...(s.temperature !== undefined ? [`temperature ${s.temperature}`] : []), ...(Object.keys(s.params).length ? [`extra settings: ${Object.keys(s.params).join(', ')}`] : [])]; return parts.length ? ` (${parts.join('; ')})` : '';
}
/** Which of the settings we sent an HTTP 400 body names. Only OUR names are ever returned (the endpoint's own words are read to find them and never kept). `param` of an OpenAI-style error comes first. */
function refusedSettings(body: string, sent: string[]): string[] {
  let named = ''; try { const j = JSON.parse(body) as { error?: { param?: unknown } }; if (typeof j?.error?.param === 'string') named = j.error.param; } catch { /* not JSON: the words are searched */ }
  const lower = body.toLowerCase(); const hit = sent.filter((k) => k === named || new RegExp(`(^|[^a-z_])${k}([^a-z_]|$)`).test(lower)); return hit;
}

export async function answer(query: string, hits: Hit[], cfg: AnswerConfig | undefined, env: NodeJS.ProcessEnv = process.env, fetchFn: typeof fetch = fetch, searched?: string[]): Promise<Answer> {
  const base = extractiveAnswer(query, hits, searched);
  if (!hits.length || cfg?.provider !== 'openai-compatible' || !cfg.baseUrl || !cfg.model) return base;
  const max = cfg.maxContextChars ?? 9000; let used = 0; const ctx: string[] = [];
  for (const h of hits) { const block = `[${h.n}] ${h.cite ?? `${h.rel}${h.heading ? ' › ' + h.heading : ''}`}\n${h.text}`; if (used + block.length > max) break; ctx.push(block); used += block.length; }
  const set = answerSettings(cfg); if (set.problem) return { ...base, note: `the answer model is not used: ${set.problem}; showing the extracted passages` };
  try {
    const key = cfg.apiKeyEnv ? env[cfg.apiKeyEnv] : undefined; const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
    const messages = [
      { role: 'system', content: 'Answer the question using ONLY the numbered passages. Cite every claim as [n]. If the passages do not contain the answer, say so. Be brief.' },
      { role: 'user', content: `Passages:\n\n${ctx.join('\n\n')}\n\nQuestion: ${query}` } ];
    const names = [...(set.temperature !== undefined ? ['temperature'] : []), ...Object.keys(set.params)];
    const send = (withSettings: boolean): Promise<Response> => fetchFn(url, {
      method: 'POST', signal: AbortSignal.timeout(60_000), redirect: 'error',   // (a redirect is never followed: the passages go to the endpoint that was configured and judged private, never to the host it points to)
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: cfg.model, ...(withSettings ? { ...(set.temperature !== undefined ? { temperature: set.temperature } : {}), ...set.params } : {}), messages }),
    });
    let res = await send(true); let retried: string | undefined;
    if (res.status === 400 && names.length) {
      // the endpoint refused the request and it carried optional settings: ask once more without them; the body is read only to find which of OUR setting names it complains about
      let text = ''; try { text = (await res.text()).slice(0, 4000); } catch { /* unreadable: every setting is named */ }
      const named = refusedSettings(text, names); const which = (named.length ? named : names).slice(0, 3).join(', ').slice(0, 120);
      res = await send(false);
      if (res.ok) retried = `the answer model refused the setting${(named.length ? named : names).length === 1 ? '' : 's'} ${which}; remove ${(named.length ? named : names).slice(0, 3).map((k) => `"${k}"`).join(', ')} from the answer block (this answer was made without ${(named.length ? named : names).length === 1 ? 'it' : 'them'})`.slice(0, 220);
    }
    if (!res.ok) return { ...base, note: `answer model returned HTTP ${res.status}; showing the extracted passages` };
    const body = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const text = body.choices?.[0]?.message?.content?.trim();
    return text ? { text, mode: 'model', sources: sources(hits), ...(retried ? { note: retried } : {}) } : { ...base, note: 'answer model returned no text; showing the extracted passages' };
  } catch (e: any) { return { ...base, note: `answer model unreachable (${whyUnreachable(e)}); showing the extracted passages` }; }
}
