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

export async function answer(query: string, hits: Hit[], cfg: AnswerConfig | undefined, env: NodeJS.ProcessEnv = process.env, fetchFn: typeof fetch = fetch, searched?: string[]): Promise<Answer> {
  const base = extractiveAnswer(query, hits, searched);
  if (!hits.length || cfg?.provider !== 'openai-compatible' || !cfg.baseUrl || !cfg.model) return base;
  const max = cfg.maxContextChars ?? 9000; let used = 0; const ctx: string[] = [];
  for (const h of hits) { const block = `[${h.n}] ${h.cite ?? `${h.rel}${h.heading ? ' › ' + h.heading : ''}`}\n${h.text}`; if (used + block.length > max) break; ctx.push(block); used += block.length; }
  try {
    const key = cfg.apiKeyEnv ? env[cfg.apiKeyEnv] : undefined;
    const res = await fetchFn(cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(60_000), redirect: 'error',   // (a redirect is never followed: the passages go to the endpoint that was configured and judged private, never to the host it points to)
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: cfg.model, temperature: 0.1, messages: [
        { role: 'system', content: 'Answer the question using ONLY the numbered passages. Cite every claim as [n]. If the passages do not contain the answer, say so. Be brief.' },
        { role: 'user', content: `Passages:\n\n${ctx.join('\n\n')}\n\nQuestion: ${query}` } ] }),
    });
    if (!res.ok) return { ...base, note: `answer model returned HTTP ${res.status}; showing the extracted passages` };
    const body = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const text = body.choices?.[0]?.message?.content?.trim();
    return text ? { text, mode: 'model', sources: sources(hits) } : { ...base, note: 'answer model returned no text; showing the extracted passages' };
  } catch (e: any) { return { ...base, note: `answer model unreachable (${whyUnreachable(e)}); showing the extracted passages` }; }
}
