// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Synthetic document text for the PDF-copy tests: a seeded generator (the same words every run), the paragraph-per-page oracle, and the accuracy measure. Every word and sentence is invented.
export function rng(seed: number): () => number { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000; }; }

const SUBJ = ['The operator', 'The inspector', 'A supervisor', 'The quality team', 'Each technician', 'The line lead', 'The auditor', 'Maintenance staff', 'The planner', 'A trained employee'];
const VERB = ['records', 'verifies', 'signs', 'reviews', 'files', 'reports', 'checks', 'stores', 'updates', 'approves'];
const OBJ = ['the gauge reading', 'the batch record', 'the calibration tag', 'the shift log', 'the torque value', 'the supplier certificate', 'the cleaning checklist', 'the lot number', 'the inspection result', 'the change request'];
const TAIL = ['before the next shift starts', 'within two working days', 'in the controlled binder', 'at the end of every cycle', 'when a deviation is found', 'after each tool change', 'during the weekly walk', 'for every released order', 'in the electronic register', 'under the control plan'];
/** A sentence that is unique for (n): the four word lists give 10 000 combinations, and `n` is spread over them with strides that are coprime with 10. */
export function sentence(n: number): string { return `${SUBJ[n % 10]} ${VERB[(n * 3 + 1) % 10]} ${OBJ[(n * 7 + 2) % 10]} ${TAIL[(n * 9 + Math.floor(n / 10)) % 10]} ref ${1000 + n}.`; }
export const para = (n: number, sentences = 2): string => Array.from({ length: sentences }, (_, k) => sentence(n * 7 + k * 131)).join(' ');

export interface Layout { /** the pages as the converter would print them */ pages: string[]; /** page of each paragraph (1-based) */ pageOfPara: number[] }
/** Pages of `perPage` paragraphs; `decorate` wraps a page body (header, footer). */
export function paginate(paras: readonly string[], perPage: number, decorate: (body: string, page: number, total: number) => string = (b) => b): Layout {
  const total = Math.ceil(paras.length / perPage); const pages: string[] = []; const pageOfPara: number[] = [];
  for (let p = 0; p < total; p++) pages.push(decorate(paras.slice(p * perPage, (p + 1) * perPage).join('\n'), p + 1, total));
  paras.forEach((_, i) => pageOfPara.push(Math.floor(i / perPage) + 1));
  return { pages, pageOfPara };
}
/** Passages of 1 to `max` consecutive paragraphs (joined by a blank line, as the Markdown chunker does), and what each should map to. */
export function groupPassages(paras: readonly string[], layout: Layout, max = 3, seed = 5): Array<{ text: string; page: number; pageEnd?: number }> {
  const r = rng(seed); const out: Array<{ text: string; page: number; pageEnd?: number }> = []; let i = 0;
  while (i < paras.length) { const n = Math.min(paras.length - i, 1 + Math.floor(r() * max)); const page = layout.pageOfPara[i]!; const end = layout.pageOfPara[i + n - 1]!; out.push({ text: paras.slice(i, i + n).join('\n\n'), page, ...(end > page ? { pageEnd: end } : {}) }); i += n; }
  return out;
}
export interface Accuracy { passages: number; exact: number; wrong: number; approx: number; pctExact: number; pctApprox: number }
/** How many passages got exactly the expected page (and last page): the figure the report quotes. */
export function accuracy(got: Array<{ page?: number; pageEnd?: number; approx: boolean }>, want: Array<{ page: number; pageEnd?: number }>): Accuracy {
  let exact = 0, approx = 0; got.forEach((g, i) => { if (g.page === want[i]!.page && g.pageEnd === want[i]!.pageEnd) exact++; if (g.approx) approx++; });
  const n = want.length; return { passages: n, exact, wrong: n - exact, approx, pctExact: Math.round((1000 * exact) / n) / 10, pctApprox: Math.round((1000 * approx) / n) / 10 };
}
