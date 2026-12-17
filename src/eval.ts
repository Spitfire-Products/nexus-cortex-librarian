// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Retrieval evaluation (same method as the recall tuner: labelled queries, target-in-top-K, negatives that should surface nothing). cases.tsv: query<TAB>file basenames joined by | (or - for none). */
import fs from 'node:fs';
import path from 'node:path';
import type { Hit } from './retrieve.js';

export interface EvalCase { query: string; expected: string[]; }
export interface EvalResult { cases: number; positives: number; negatives: number; hitAtK: number; hitAt1: number; negFire: number; misses: Array<{ query: string; expected: string[]; got: string[] }>; }

export function parseCases(tsv: string): EvalCase[] {
  return tsv.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).map((l) => { const [q, exp = '-'] = l.split('\t'); return { query: q!.trim(), expected: exp.trim() === '-' ? [] : exp.split('|').map((x) => x.trim()).filter(Boolean) }; });
}

export function evaluate(cases: EvalCase[], run: (q: string) => Hit[], k: number, minScore = 0): EvalResult {
  let pos = 0, neg = 0, hitK = 0, hit1 = 0, fire = 0; const misses: EvalResult['misses'] = [];
  for (const c of cases) {
    const got = run(c.query).filter((h) => h.score >= minScore).slice(0, k).map((h) => path.basename(h.file));
    if (!c.expected.length) { neg++; if (got.length) fire++; continue; }
    pos++; if (c.expected.includes(got[0] ?? '')) hit1++;
    if (got.some((g) => c.expected.includes(g))) hitK++; else misses.push({ query: c.query, expected: c.expected, got });
  }
  return { cases: cases.length, positives: pos, negatives: neg, hitAtK: hitK, hitAt1: hit1, negFire: fire, misses };
}
/** `evaluate` for a search that is asynchronous (the neural leg embeds the question over the network): the questions are asked first, one at a time, then scored by the same code. */
export async function evaluateAsync(cases: EvalCase[], run: (q: string) => Promise<Hit[]>, k: number, minScore = 0): Promise<EvalResult> {
  const answers = new Map<string, Hit[]>(); for (const c of cases) if (!answers.has(c.query)) answers.set(c.query, await run(c.query));
  return evaluate(cases, (q) => answers.get(q) ?? [], k, minScore);
}
export const loadCases = (file: string): EvalCase[] => parseCases(fs.readFileSync(file, 'utf8'));
