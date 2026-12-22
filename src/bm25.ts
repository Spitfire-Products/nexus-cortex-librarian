// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Pure-TS BM25 over chunks. No native dependencies: it must work on any machine the package is installed on. */
import type { Chunk } from './chunk.js';

const STOP = new Set(['is', 'of', 'to', 'in', 'on', 'at', 'be', 'it', 'as', 'by', 'or', 'an', 'do', 'if', 'we', 'my', 'me', 'so', 'no', 'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'was', 'with', 'this', 'that', 'from', 'have', 'what', 'how', 'does', 'into', 'its', 'our', 'out', 'who', 'where', 'which', 'when', 'there', 'their', 'than', 'then', 'them', 'been', 'will', 'would', 'should', 'could']);
/** The library size, in passages, below which the coverage mass is weighed as if the library had this many (see `search`). */
const MASS_MIN_N = 3;
const MIN_MASS = Number(process.env['LIBRARIAN_MIN_MASS'] ?? 0.5);   // calibrate per corpus with `nexus-librarian eval`
/** Whole tokens (as before: identifiers like CORTEX_QA_MAX stay one token so exact-name queries keep their rare match) PLUS the words inside snake_case and camelCase identifiers, so a concept query ("questions per round") reaches the lever named CORTEX_..._MAX_QUESTIONS (knowledge-loop 12-06). */
/** Light, deterministic suffix folding for plain alphabetic words only (no model, no dictionary). OFF by default: on the lever reference it added hits but also false positives; per-corpus opt-in. */
const stemWord = (w: string): string => {
  if (!/^[a-z]{5,}$/.test(w)) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('ing') && w.length > 6) { const r = w.slice(0, -3); return /([^aeiou])\1$/.test(r) ? r.slice(0, -1) : r; }
  if (w.endsWith('ed') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 5 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
};
export const tokenize = (s: string, stem = false): string[] => {
  const st = (w: string): string => (stem ? stemWord(w) : w);
  const out: string[] = [];
  for (const raw of s.match(/[A-Za-z0-9_][A-Za-z0-9_.-]*[A-Za-z0-9_]|[A-Za-z0-9_]/g) ?? []) {
    const whole = raw.toLowerCase(); if (whole.length >= 2 && !STOP.has(whole)) out.push(st(whole));
    if (!/[_]|[a-z][A-Z]/.test(raw)) continue;
    for (const part of raw.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[_.-]+/)) if (part.length >= 2 && part !== whole && !STOP.has(part)) out.push(st(part));
  }
  return out;
};

/**
 * Drop a trailing instruction about the FORM of the answer ("… Answer with the host name only.", "Reply in one word.") before lexical search.
 * Such a tail is addressed to whoever answers, not to the library: its words are usually absent from the documents, so they swell the query's
 * rarity mass and push a real match under the coverage floor (functional pass 2026-12-10: a right passage came back as "No passage").
 * Only whole trailing sentences that open with an answer-format verb are removed, and never the whole question.
 */
const FORM_TAIL = /^(?:please\s+)?(?:answer|reply|respond|give|return|output|state|say|write|keep|be)\b[^.?!]*\b(?:only|just|one|single|short|brief|briefly|concise|word|words|sentence|sentences|number|name|yes or no|format|json)\b[^.?!]*[.!]?$/i;
export function stripAnswerInstruction(query: string): string {
  const parts = query.trim().split(/(?<=[.?!])\s+/);
  while (parts.length > 1 && FORM_TAIL.test(parts[parts.length - 1]!.trim())) parts.pop();
  return parts.join(' ');
}

export interface Scored { chunk: Chunk; score: number; /** share (0..1) of the query's rarity mass that this chunk's words cover: how much of the QUESTION the passage answers, whatever its score */ cover: number; }
export class Bm25 {
  private tf: Array<Map<string, number>> = []; private len: number[] = []; private df = new Map<string, number>(); private avg = 0;
  constructor(private chunks: Chunk[], private k1 = 1.2, private b = 0.75, private minMass = MIN_MASS, private stem = false) {
    let total = 0;
    for (const c of chunks) {
      const toks = tokenize(c.heading + ' ' + c.heading + ' ' + c.text, stem);   // the heading counts double: it names the section
      const m = new Map<string, number>(); for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1);
      this.tf.push(m); this.len.push(toks.length); total += toks.length;
      for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    }
    this.avg = chunks.length ? total / chunks.length : 0;
  }
  /** `minMass` (0.12.0): the coverage floor of THIS call, default the one the index was built with; the second word pass of a search with a neural leg (retrieve.ts) lowers it. `allow` (metadata filter): only the passages it accepts are scored; the statistics of the whole library still weigh the words, so scores stay comparable with an unfiltered search. */
  search(query: string, k = 10, allow?: (c: Chunk) => boolean, minMass: number = this.minMass): Scored[] {
    const q = [...new Set(tokenize(query, this.stem))]; const N = this.chunks.length; const out: Scored[] = [];
    if (!N || !q.length) return out;
    // The rarity MASS (what share of the question a passage covers) weighs a word by how rare it is in the library. In a library of 1 or 2 passages every word is in "all" of them, so a word the passage has weighs about a fifth of one it lacks (0.29 against 1.39 at N = 1) and a passage that holds 3 of the 4 words of a question fell under the coverage floor (0.8.0 and older: `hits: []`, while the same passage in a library of 6 documents was returned). For the mass only, a library counts as at least MASS_MIN_N passages, so the 1- and 2-passage libraries weigh words as a library of 3 does; the BM25 score below and every library of 3 passages or more are unchanged.
    const Nm = Math.max(N, MASS_MIN_N);
    const idfOf = (t: string): number => Math.log(1 + (Nm - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
    const idfAll = q.reduce((a, t) => a + idfOf(t), 0);
    for (let i = 0; i < N; i++) {
      if (allow && !allow(this.chunks[i]!)) continue;
      let s = 0; let matched = 0; let idfHit = 0;
      for (const t of q) {
        const f = this.tf[i]!.get(t); if (!f) continue;
        matched++; idfHit += idfOf(t);
        const idf = Math.log(1 + (N - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
        s += idf * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * this.len[i]! / (this.avg || 1)));
      }
      // coverage floor: a question of 3+ terms must match at least 2 of them (one stray shared word is not an answer)
      // (and the matched terms must carry >= 35% of the query's rarity mass — a stray common word is not an answer)
      if (s > 0 && (q.length < 2 || (matched >= (q.length < 3 ? 1 : 2) && idfHit / idfAll >= minMass))) out.push({ chunk: this.chunks[i]!, score: s, cover: idfAll > 0 ? Math.round((idfHit / idfAll) * 1000) / 1000 : 1 });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, k);
  }
}
