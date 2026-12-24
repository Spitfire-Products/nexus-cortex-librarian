// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Answers: extractive (no model, no network — the best sentences with [n] citations) or any OpenAI-compatible /chat/completions endpoint (Ollama, vLLM, llama.cpp, hosted). Provider failure falls back to extractive. */
import { createTokenMap, Tally, type RedactionNotice, type ScanContext } from './redact/index.js';
import { tokenize } from './bm25.js';
import type { ChunkLoc } from './chunk.js';
import type { AnswerConfig } from './config.js';
import { forModel, guardedCite, guarding, hitContext, maskPassage, noticeOf, sourceKey, type Guarding, type Reader } from './redaction.js';
import type { Hit } from './retrieve.js';

/** loopback, link-local or private-network host (RFC 1918 / ULA): the only endpoints a `sensitive` library may send passages to. */
export function isPrivateEndpoint(baseUrl: string | undefined): boolean {
  let h: string; try { h = new URL(baseUrl ?? '').hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return false; }
  if (h === 'localhost' || h === '::1' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h); if (m) { const a = Number(m[1]), b = Number(m[2]); return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254); }
  return /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h);
}

export interface Answer { text: string; mode: 'extractive' | 'model'; /** the passages the answer was made from; a model's answer lists only those it was sent (0.13.1) */ sources: Array<{ n: number; rel: string; heading: string; start: number; end: number; /** only for an extracted document: page / sheet range / heading path, and the citation to show */ loc?: ChunkLoc; cite?: string; open?: Hit['open'] }>; note?: string; /** only when something was masked or withheld */ redaction?: RedactionNotice; }
const sources = (hits: Hit[]): Answer['sources'] => hits.map((h) => ({ n: h.n, rel: h.rel, heading: h.heading, start: h.start, end: h.end, ...(h.loc ? { loc: h.loc } : {}), ...(h.cite ? { cite: h.cite } : {}), ...(h.open ? { open: h.open } : {}) }));

/** Where a passage is cut into sentences: at the white space after `.`, `!` or `?`, but not after an abbreviation that is followed by its number or by a bracket (`No. 4`, `no. SOP-101`, `Rev. 3`, `Fig. (a)`, `Sec. 2`) (0.12.1). */
const SENTENCE_BREAK = /(?<=[.!?])(?<!\b(?:No|no|Rev|Fig|Sec)\.(?=\s+(?:[(\[]|[^\s|]*\d)))\s+/;

/** A field of a header line that names its label (`Owner: ...`, `Revision`, `Approved`, `Issued`, ...). */
const LABEL = /^(?:[A-Za-z][A-Za-z .\/-]{0,24}:\s*\S|(?:document|doc|revision|rev|owner|issued|approved|approver|author|version|page|date|status|effective|supersedes|next review|classification)\b)/i;
/** The labels of document control: what tells a header from a list of specifications (`Torque: 165 Nm`). */
const CONTROL = /^(?:document|doc|revision|rev|owner|issued|approved|approver|author|version|page|date|status|effective|supersedes|next review|classification)\b/i;
const DOCUMENT_NUMBER = /^(?:document|doc)\b\.?\s*(?:no\b|number\b|#)/i;
const wordsOf = (f: string): number => f.split(/\s+/).filter(Boolean).length;
const fieldsOf = (line: string): string[] => line.split('|').map((f) => f.trim()).filter(Boolean);
const isHeaderField = (f: string): boolean => wordsOf(f) <= 6 && (!/[.!?]$/.test(f) || /\b(?:no|rev)\.$/i.test(f)) && (LABEL.test(f) || /\d/.test(f));

/** Which lines of a passage are header material and not prose (0.12.1): a markdown heading; a run of lines made of short header fields that holds the document's number or at least two document control fields (owner, revision,
 *  issued ...); and the short line without end punctuation just before such a run (its title). Blank lines do not end a run. */
function headerLines(lines: readonly string[]): boolean[] {
  const head = lines.map((l) => /^#{1,6}\s/.test(l)); const field = lines.map((l, i) => !head[i] && fieldsOf(l).length > 0 && fieldsOf(l).every(isHeaderField));
  for (let i = 0; i < lines.length; i++) {
    if (!field[i]) continue;
    const run = [i]; let j = i + 1; for (; j < lines.length && (field[j] || !lines[j]); j++) if (field[j]) run.push(j);
    const fields = run.flatMap((k) => fieldsOf(lines[k]!));
    if (fields.some((f) => DOCUMENT_NUMBER.test(f)) || fields.filter((f) => CONTROL.test(f)).length >= 2) {
      for (const k of run) head[k] = true;
      let p = i - 1; while (p >= 0 && !lines[p]) p--;
      if (p >= 0 && wordsOf(lines[p]!) <= 8 && !/[.!?:]$/.test(lines[p]!)) head[p] = true;
    }
    i = j - 1;
  }
  return head;
}

/** The sentences of a passage that can lead an answer: whole sentences of more than 20 characters. `header` marks a header-only fragment: no part of it comes from a line of prose (`headerLines`). */
function sentencesOf(text: string): Array<{ s: string; header: boolean }> {
  const flat = text.replace(/\s+/g, ' '); const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()); const head = headerLines(lines);
  const prose: Array<[number, number]> = []; let at = 0;   // where the lines of prose sit in the flattened text
  lines.forEach((l, i) => { if (!l) return; const start = flat.indexOf(l, at); at = start + l.length; if (!head[i]) prose.push([start, at]); });
  let from = 0;
  return flat.split(SENTENCE_BREAK).filter((s) => s.length > 20).map((s) => { const start = flat.indexOf(s, from); from = start + s.length; return { s, header: !prose.some(([a, b]) => a < from && b > start) }; });
}

/** True when a passage is mostly a HEADER BLOCK: a document number, a revision, an owner, dates, an approver (`Document no. SOP-101 | Revision B | Owner: Quality office | Issued 2025-01-15 | ...`), with little or no prose.
 *  The title line is not counted. At least three short fields (up to six words, set apart by `|` or by line breaks) that name a label (`Owner: ...`, `Revision`, `Approved`, `Issued`, ...) or hold a digit, and these fields are at
 *  least 60 % of the words of the text. A short list of plain items ("Wear gloves", "Check the guard") is not a header block: its lines name no label and hold no digit. */
export function isHeaderBlock(text: string): boolean {
  const body = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'); const fields = body.split(/\s*\|\s*|\s*\n+\s*/).map((f) => f.trim()).filter(Boolean);
  const total = fields.reduce((n, f) => n + wordsOf(f), 0); if (fields.length < 3 || total === 0) return false;
  const head = fields.filter((f) => wordsOf(f) <= 6 && !/[.!?]$/.test(f) && (LABEL.test(f) || /\d/.test(f))); return head.length >= 3 && head.reduce((n, f) => n + wordsOf(f), 0) >= total * 0.6;
}

/** The extractive answer: the best sentences of the best passages, each with its [n]. The passages are taken IN THE ORDER THEY ARE GIVEN, which is the order of the result: the order after reranking when a reranker ran, the fused order
 *  otherwise (0.12.0; before, the same, but a header block could lead). So the first line comes from the first passage that can speak, and
 *   - a passage that is mostly a header block (`isHeaderBlock`) is skipped as a source of sentences when a LATER passage of the same document has prose (it stays in `sources`, with its number); when no later passage of its document has prose it speaks as before;
 *   - a header-only fragment (a title with its document number, a heading alone: `sentencesOf`) is never taken while ANY of the passages has a sentence of prose, whatever their order; a passage with nothing else takes no place. When header material is all there is, it speaks (0.12.1);
 *   - at most three passages speak, and one whose fused score is under half of the best fused score among the first three is left out (the first passage that speaks is never left out; without a reranker the first passage has the best score, as before);
 *  inside a passage the sentences are chosen as before (the most words of the question, up to two, in text order; with no shared word the first sentence). */
export function extractiveAnswer(query: string, hits: Hit[], searched?: string[]): Answer {
  // Say WHERE it looked: "nothing matched" must never read like "the library has nothing on this" (a field report: one phrasing declined while another returned passages).
  if (!hits.length) return { text: searched?.length ? `No passage in ${searched.join(', ')} matches that question. The search matches the question's own words and close meanings, so try other words; a passages-only search uses the same engine.` : 'No passage in the library matches that question.', mode: 'extractive', sources: [] };
  const q = new Set(tokenize(query)); const lines: string[] = [];
  // only passages comparable to the best one speak in the answer (found on a customer SOP corpus: a weak 3rd hit put an unrelated sentence in the answer)
  const top = Math.max(...hits.slice(0, 3).map((h) => h.score)); let used = 0;   // `used` = the places of the answer (three) taken so far, by a passage that spoke or was left out for its score
  const cuts = hits.map((h) => sentencesOf(h.text)); const proseOf = cuts.map((c) => c.filter((x) => !x.header).map((x) => x.s)); const anyProse = proseOf.some((p) => p.length > 0);
  for (let i = 0; i < hits.length && used < 3; i++) {
    const h = hits[i]!;
    if (isHeaderBlock(h.text) && hits.some((x, j) => j > i && x.file === h.file && !isHeaderBlock(x.text) && proseOf[j]!.length > 0)) continue;   // a header block gives way to prose of its own document; it takes no place
    if (anyProse && cuts[i]!.length > 0 && proseOf[i]!.length === 0) continue;   // header fragments only, and there is prose to be had: it takes no place either
    const first = used === 0; used++; if (!first && h.score < top * 0.5) continue;
    const sentences = anyProse ? proseOf[i]! : cuts[i]!.map((x) => x.s);
    const ranked = sentences.map((s, k) => ({ s, i: k, hit: tokenize(s).filter((t) => q.has(t)).length })).sort((a, b) => b.hit - a.hit || a.i - b.i);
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

/** `answer.passages` is at most this, as `k` is. */
export const MAX_ANSWER_PASSAGES = 20;
/** The smallest `answer.maxPassageChars`: less than this is not a passage any more. */
export const MIN_PASSAGE_CHARS = 100;
/** `k` when nobody says otherwise, and `answer.maxContextChars` when it is not set. */
export const DEFAULT_ANSWER_PASSAGES = 6;
export const DEFAULT_CONTEXT_CHARS = 9000;
/** What an answer reads (0.13.0): the effective values of `answer.passages`, `answer.maxPassageChars` and `answer.maxContextChars`. */
export interface AnswerReads { /** passages an `ask` without its own `k` is made from */ passages: number; /** true = from `answer.passages`; false = the default */ passagesSet: boolean; /** characters of each passage sent to the answer model; null = no cut */ maxPassageChars: number | null; /** characters of all passages together sent to the answer model */ maxContextChars: number; /** settings that cannot be used (the default applies to each), as sentences */ problems: string[] }
/** The one place that reads the two 0.13.0 settings: a value that cannot be used is named in `problems` and the default applies. */
export function answerReads(cfg: Pick<AnswerConfig, 'passages' | 'maxPassageChars' | 'maxContextChars'> | undefined): AnswerReads {
  const out: AnswerReads = { passages: DEFAULT_ANSWER_PASSAGES, passagesSet: false, maxPassageChars: null, maxContextChars: cfg?.maxContextChars ?? DEFAULT_CONTEXT_CHARS, problems: [] };
  const k = cfg?.passages as unknown; if (k !== undefined) { if (typeof k === 'number' && Number.isInteger(k) && k >= 1 && k <= MAX_ANSWER_PASSAGES) { out.passages = k; out.passagesSet = true; } else out.problems.push(`"passages" in the "answer" block must be a whole number from 1 to ${MAX_ANSWER_PASSAGES}`); }
  const c = cfg?.maxPassageChars as unknown; if (c !== undefined) { if (typeof c === 'number' && Number.isInteger(c) && c >= MIN_PASSAGE_CHARS) out.maxPassageChars = c; else out.problems.push(`"maxPassageChars" in the "answer" block must be a whole number of at least ${MIN_PASSAGE_CHARS}`); }
  return out;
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

/** How the request to the answer model is guarded. Without it the policy of `env` applies and the context of a passage is what the passage itself says. */
export interface AnswerGuard { guarding: Guarding; contextFor?: (h: Hit) => ScanContext; /** when `hits` are a reader's copies: the passage as it is stored (the model's copy is masked from THAT, never from a masked one) and who the reader is */ storedFor?: (h: Hit) => Hit; reader?: Reader; /** the reader may see personal details: they are sent as placeholders with letters and mapped back in the model's answer */ mapBack?: boolean; /** false = what stands in the question gets no way back (a network caller: its passages were masked for its role already, its question was not) */ ownQuestion?: boolean }

export async function answer(query: string, hits: Hit[], cfg: AnswerConfig | undefined, env: NodeJS.ProcessEnv = process.env, fetchFn: typeof fetch = fetch, searched?: string[], guard?: AnswerGuard): Promise<Answer> {
  const base = extractiveAnswer(query, hits, searched);
  if (!hits.length || cfg?.provider !== 'openai-compatible' || !cfg.baseUrl || !cfg.model) return base;
  const reads = answerReads(cfg); const max = reads.maxContextChars; const cut = reads.maxPassageChars; let used = 0; const ctx: string[] = [];
  const ignored = reads.problems.length ? `${reads.problems.join('; ')} (ignored)` : undefined;
  const set = answerSettings(cfg); if (set.problem) return { ...base, note: `the answer model is not used: ${set.problem}; showing the extracted passages` };
  // Everything that goes to the answer model passes the policy first (redaction.ts): a secret never goes, personal details go as placeholders, a withheld passage does not go at all. The text is guarded WHOLE and cut afterwards.
  const rg = guard?.guarding ?? guarding(env); const g: Guarding = { get policy() { return rg.policy; }, tally: new Tally() }; const to = { url: cfg.baseUrl }; const tokens = guard?.mapBack ? createTokenMap() : undefined;
  const told = (a: Answer): Answer => { const n = noticeOf(g); rg.tally.merge(g.tally); return n ? { ...a, redaction: n } : a; };
  const fallBack = (why: string): Answer => told({ ...base, note: why });
  const question = forModel(g, to, query, {}, 'query', guard?.ownQuestion === false ? undefined : tokens);
  if (question.refused) return fallBack(`the answer model is not used: ${question.refused}; showing the extracted passages`);
  if (question.blocked) return fallBack('the answer model is not used: the question itself may not be sent to it; showing the extracted passages');
  const sent: Hit[] = [];
  for (const h of hits) {
    const s = guard?.storedFor?.(h) ?? h; const context = guard?.contextFor?.(s) ?? hitContext(s); const source = sourceKey(s);
    const body = maskPassage(g, { model: to }, { heading: s.heading, text: s.text, ...(guard?.reader ? { reader: guard.reader } : {}) }, context, source, tokens);
    const cited = guardedCite(g, { model: to }, s, context, source, tokens);
    // (the head is composed from guarded parts: the path on its own, the heading trail as headings)
    const head = cited ? cited.cite : `${maskPassage(g, { model: to }, { text: s.rel }, {}, source, tokens).text}${s.heading ? ' › ' + body.heading : ''}`;
    if (body.refused) return fallBack(`the answer model is not used: ${body.refused}; showing the extracted passages`);
    if (body.blocked) continue;
    const block = `[${h.n}] ${head}\n${cut === null ? body.text : body.text.slice(0, cut)}`; if (used + block.length > max) break; ctx.push(block); sent.push(h); used += block.length;
  }
  if (!sent.length && g.tally.counts().blocked) return fallBack('no passage may be sent to the answer model (the redaction policy or a library marked sensitive); showing the extracted passages');
  try {
    const key = cfg.apiKeyEnv ? env[cfg.apiKeyEnv] : undefined; const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
    const messages = [
      { role: 'system', content: 'Answer the question using ONLY the numbered passages. Cite every claim as [n]. If the passages do not contain the answer, say so. Be brief.' },
      { role: 'user', content: `Passages:\n\n${ctx.join('\n\n')}\n\nQuestion: ${question.text}` } ];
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
    if (!res.ok) return fallBack(`answer model returned HTTP ${res.status}; showing the extracted passages`);
    const body = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const text = body.choices?.[0]?.message?.content?.trim();
    const said = [retried, ignored].filter(Boolean).join('; ');
    // (0.13.1) `sources` = the passages the model was sent: those `maxContextChars` left out (the last ones, so the numbers stay) were not read and cannot be cited. The passages returned (`hits`) stay whole
    return text ? told({ text: tokens ? tokens.restore(text) : text, mode: 'model', sources: sources(sent), ...(said ? { note: said } : {}) }) : fallBack('answer model returned no text; showing the extracted passages');
  } catch (e: any) { return fallBack(`answer model unreachable (${whyUnreachable(e)}); showing the extracted passages`); }
}
