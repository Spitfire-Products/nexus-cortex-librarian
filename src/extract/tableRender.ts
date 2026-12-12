// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Pipe-Markdown table renderer shared by the extractors and the normalizer, plus A1 cell-address helpers. */

export function escCell(s: string): string {
  return s.replace(/\r?\n|\r/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

/** One table row as a pipe line. */
export function renderRow(r: string[], cols: number): string { return '| ' + Array.from({ length: cols }, (_, i) => escCell(r[i] ?? '')).join(' | ') + ' |'; }
export function separatorRow(cols: number): string { return '|' + ' --- |'.repeat(cols); }

/** Render a grid as a pipe table. `header` false = the first row is data and an empty header row is written. */
export function renderTable(grid: string[][], header = true): string {
  const cols = Math.max(1, ...grid.map((r) => r.length));
  const lines: string[] = [];
  if (header && grid.length) { lines.push(renderRow(grid[0]!, cols), separatorRow(cols)); for (const r of grid.slice(1)) lines.push(renderRow(r, cols)); }
  else { lines.push(renderRow([], cols), separatorRow(cols)); for (const r of grid) lines.push(renderRow(r, cols)); }
  return lines.join('\n');
}

/** 1-based column number to letters: 1 -> A, 27 -> AA. */
export function colLetters(n: number): string {
  let s = ''; let x = n;
  while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); }
  return s || 'A';
}
/** Letters to 1-based column number: A -> 1. Returns 0 for non-letters. */
export function colNumber(letters: string): number {
  let n = 0; for (const c of letters.toUpperCase()) { const v = c.charCodeAt(0) - 64; if (v < 1 || v > 26) return 0; n = n * 26 + v; }
  return n;
}
export function a1(row: number, col: number): string { return colLetters(col) + row; }
export function parseA1(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref.trim()); if (!m) return null;
  const col = colNumber(m[1]!); const row = parseInt(m[2]!, 10); return col && row ? { row, col } : null;
}
/** `A1:F40` (or a single `A1`) to a box; null when it does not parse. */
export function parseRange(range: string): { r1: number; c1: number; r2: number; c2: number } | null {
  const [x, y] = range.split(':'); const a = parseA1(x ?? ''); const b = parseA1(y ?? x ?? ''); if (!a || !b) return null;
  return { r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) };
}
export function rangeText(r1: number, c1: number, r2: number, c2: number): string { return `${a1(r1, c1)}:${a1(r2, c2)}`; }
