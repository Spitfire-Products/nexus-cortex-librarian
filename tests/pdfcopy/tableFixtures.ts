// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Synthetic table forms for the 0.6.7 page-map tests (round067.test.ts). Every word is invented (the sentences come from synth.ts).
import { para } from './synth.js';

export type Want = { page: number; pageEnd?: number };
/** A passage as the extraction phase writes a table: a pipe table, a rule under the first row. */
export const md = (rows: string[][]): string => rows.map((r, i) => `| ${r.join(' | ')} |` + (i === 0 ? `\n| ${r.map(() => '---').join(' | ')} |` : '')).join('\n');

/** The real shape of the audit checklist: 25 tables of 3 to 6 rows, each chunk starts with a title row (6 words in the first cell, the 4 others empty) and its rows are [a 2-word cell, 9 to 40 words, 40 to 78 words, empty, empty]; the two long cells are drawn from a small pool of common phrases that repeat all over the copy. */
const TITLE = 'Audit checklist for the quality process area';
export function checklist(o: { restart: boolean; pool: number; rpp: number; title: 'each' | 'orphan'; between?: boolean }) {
  const sizes = [3, 5, 4, 6, 4]; const tabs = Array.from({ length: 25 }, (_, k) => sizes[k % 5]!); const N = tabs.reduce((a, b) => a + b, 0);
  const pool2 = Array.from({ length: o.pool }, (_, j) => para(500 + j, 1 + (j % 3)));      // 14 to 42 words
  const pool3 = Array.from({ length: o.pool }, (_, j) => para(600 + j, 4 + (j % 3) * 2));  // 56 to 84 words
  const rows: string[][] = []; const first: number[] = [];
  tabs.forEach((n) => { first.push(rows.length); for (let j = 0; j < n; j++) { const i = rows.length; rows.push([`Item ${o.restart ? j + 1 : i + 1}`, pool2[(i * 7 + j) % o.pool]!, pool3[(i * 3 + 1) % o.pool]!, '', '']); } });
  const titleOf = (k: number): string => (o.title === 'each' ? TITLE : `Audit checklist section ${k + 1} quality process area`);
  const pageOfRow = (i: number): number => 3 + Math.floor(i / o.rpp); const nBody = Math.ceil(N / o.rpp);
  const lines: string[][] = Array.from({ length: nBody }, () => []);
  rows.forEach((r, i) => {
    const k = first.indexOf(i); const p = Math.floor(i / o.rpp);
    if (k >= 0) { if (o.title === 'orphan' && p > 0 && i % o.rpp === 0) lines[p - 1]!.push(titleOf(k)); else lines[p]!.push(titleOf(k)); }   // (an orphan title stands at the foot of the page before its first row)
    lines[p]!.push(`${r[0]} ${r[1]} ${r[2]}`);
    const k2 = first.indexOf(i + 1); if (o.between && k2 > 0) lines[p]!.push('Reviewer note ' + para(700 + k2 - 1));   // (the note that stands between table k2 - 1 and table k2)
  });
  const pages = [para(1), para(2), ...lines.map((l) => l.join('\n')), para(91), para(92)];
  const texts: string[] = [para(1), para(2)]; const at: number[] = []; const want: Want[] = []; let aligned = 0;
  tabs.forEach((n, k) => {
    const a = first[k]!; at.push(texts.length); texts.push(md([[titleOf(k), '', '', '', ''], ...rows.slice(a, a + n)]));
    want.push({ page: pageOfRow(a), ...(pageOfRow(a + n - 1) > pageOfRow(a) ? { pageEnd: pageOfRow(a + n - 1) } : {}) }); if (a % o.rpp === 0 && a > 0) aligned++;
    if (o.between && k < tabs.length - 1) texts.push('Reviewer note ' + para(700 + k));
  });
  texts.push(para(91), para(92));
  return { pages, texts, at, want, aligned, nPages: pages.length };
}

