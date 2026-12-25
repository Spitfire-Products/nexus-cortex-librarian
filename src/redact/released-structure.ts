// COPIED from packages/redact/src/released-structure.ts by scripts/sync-redact.mjs: do not edit here
// A VERBATIM COPY of the librarian 0.14.0 reading (structure.ts as published), imports renamed. DO NOT CHANGE IT: what it masks stays masked for every reader but a person at the command line (guard.ts).
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** Structure: the columns of pipe tables and of CSV / TSV blocks. A column whose HEADER is declared (rules.ts `headerClass`, or a policy label) makes every cell under it that class, which closes the gap of a password or an address standing bare in a column. */
import { cellsOfLine, headerClass, normalizeHeader } from './released-rules.js';
export { headerClass, normalizeHeader, type HeaderClass } from './released-rules.js';

export interface Cell { /** the normalised header of its column */ header: string; start: number; end: number }

const SEPARATOR_ROW = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const EMPTY_VALUE = /^(?:|-+|–|—|n\/?a|none|tbd|\.\.\.)$/i;

/** Split one CSV / TSV line; returns the fields with their offsets (quotes left outside the span). */
function fieldsOfLine(line: string, sep: string): Array<{ text: string; start: number; end: number }> {
  const out: Array<{ text: string; start: number; end: number }> = []; let i = 0;
  while (i <= line.length) {
    let start = i; let end: number;
    while (line[start] === ' ') start++;
    if (line[start] === '"') {
      let j = start + 1; while (j < line.length && !(line[j] === '"' && line[j + 1] !== '"')) j += line[j] === '"' ? 2 : 1;
      out.push({ text: line.slice(start + 1, j), start: start + 1, end: Math.min(j, line.length) });
      const next = line.indexOf(sep, j); if (next < 0) break; i = next + 1; continue;
    }
    const next = line.indexOf(sep, start); end = next < 0 ? line.length : next;
    const raw = line.slice(start, end).trimEnd(); out.push({ text: raw, start, end: start + raw.length });
    if (next < 0) break; i = next + 1;
  }
  return out;
}

/** A line that continues a delimited block: as many fields, short ones, with a digit or a symbol among them (a new header line has names only; a sentence ends with a full stop). */
export function dataRow(line: string, sep: string, columns: number): boolean {
  if (/[.!?]$/.test(line.trimEnd())) return false; const fields = fieldsOfLine(line, sep);
  return fields.length === columns && fields.every((f) => f.text.split(/\s+/).length <= 5) && fields.some((f) => /[\d@!#$%^&*+=]|[a-z][A-Z]/.test(f.text));
}
/** A line that names the columns of a delimited block with a column the built-in headers declare: what a passage cut from the block is read under. */
export function delimitedHeader(line: string): { sep: string; columns: number } | undefined {
  // (cheap tests first: a line with no separator, or without a word any declared header holds, is none)
  if (line.length > 400 || !/[,;\t]/.test(line) || !/pass|pwd|secret|token|key|cred|pin|comb|code|phone|tel|mobile|contact|address|birth|dob|mail|ssn|social|national/i.test(line) || /^[ \t]*[|#{[]|"[ \t]*:/.test(line)) return undefined;
  for (const sep of [',', '\t', ';']) {
    const names = fieldsOfLine(line.replace(/\r$/, ''), sep);
    if (names.length >= 2 && names.every((n) => n.text.split(/\s+/).length <= 4 && !/[\d:=.!?{}]/.test(n.text)) && names.some((n) => headerClass(normalizeHeader(n.text)))) return { sep, columns: names.length };
  }
  return undefined;
}

/** Every cell of the text that stands under a header `wanted` says it cares about. Pipe tables (with a separator row) and CSV / TSV / semicolon blocks whose first line holds such a header. */
export function declaredCells(text: string, wanted: (header: string) => boolean): Cell[] {
  const lines = text.split('\n'); const offsets: number[] = []; let at = 0;
  for (const l of lines) { offsets.push(at); at += l.length + 1; }
  const out: Cell[] = []; const used = new Array<boolean>(lines.length).fill(false);
  // the next line that holds anything (found once for a run of blank lines)
  let blankFrom = -1; let blankTo = -1;
  const afterBlanks = (j: number): number => { if (j >= blankFrom && j < blankTo) return blankTo; let k = j; while (k < lines.length && !lines[k]!.trim()) k++; blankFrom = j; blankTo = k; return k; };
  // pipe tables: a header line, a separator line, then rows while they hold a pipe
  for (let i = 1; i < lines.length; i++) {
    if (!SEPARATOR_ROW.test(lines[i]!) || !lines[i]!.includes('-') || !lines[i - 1]!.includes('|')) continue;
    const headers = cellsOfLine(lines[i - 1]!).map((c) => normalizeHeader(c.text)); used[i - 1] = used[i] = true;
    const mine = headers.map((h) => (h && wanted(h) ? h : null));
    let j = i + 1;
    for (; j < lines.length; j++) {
      // blank lines do not end a table when what follows has as many columns and no header row of its own (an export broken every so many rows)
      if (!lines[j]!.trim()) { const k = afterBlanks(j); if (lines[k]?.trim().startsWith('|') && cellsOfLine(lines[k]!).length === headers.length && !SEPARATOR_ROW.test(lines[k + 1] ?? '')) { j = k - 1; continue; } break; }
      if (!lines[j]!.includes('|')) break;
      used[j] = true;
      cellsOfLine(lines[j]!).forEach((c, k) => { const h = mine[k]; if (h && !EMPTY_VALUE.test(c.text)) out.push({ header: h, start: offsets[j]! + c.start, end: offsets[j]! + c.end }); });
    }
    i = j - 1;
  }
  // delimited blocks: the first line of a block names the columns
  for (let i = 0; i < lines.length; i++) {
    if (used[i]) continue;
    const head = lines[i]!.replace(/\r$/, ''); if (!head.trim() || head.trim().startsWith('|')) continue;
    for (const sep of [',', '\t', ';']) {
      const names = fieldsOfLine(head, sep); if (names.length < 2) continue;
      // a header line is made of short names: a sentence with commas is not one, nor is a line of JSON
      if (/"\s*:|^\s*[{[]/.test(head)) continue;
      if (names.some((n) => n.text.split(/\s+/).length > 5 || /[.!?]$/.test(n.text) && !/\bno\.$/i.test(n.text))) continue;
      if (names.some((n) => /[:=](?!\s*$)|[{}]/.test(n.text))) continue;   // a header names its columns; `token: session.token,` is a line of a program
      const mine = names.map((n) => { const h = normalizeHeader(n.text); return h && wanted(h) ? h : null; });
      if (!mine.some(Boolean)) continue;
      let j = i + 1;
      for (; j < lines.length && !used[j]; j++) {
        const row = lines[j]!.replace(/\r$/, '');
        if (!row.trim()) { const k = afterBlanks(j); if (k < lines.length && !used[k] && dataRow(lines[k]!.replace(/\r$/, ''), sep, names.length)) { j = k - 1; continue; } break; }
        const fields = fieldsOfLine(row, sep); if (fields.length < 2 || Math.abs(fields.length - names.length) > 1) break;
        used[j] = true;
        fields.forEach((f, k) => { const h = mine[k]; if (h && !EMPTY_VALUE.test(f.text)) out.push({ header: h, start: offsets[j]! + f.start, end: offsets[j]! + f.end }); });
      }
      used[i] = true; i = j - 1; break;
    }
  }
  return out;
}

/** A vertical key / value table: `| Home address | ... |` rows where the FIRST cell is a declared header. */
export function declaredRows(text: string, wanted: (header: string) => boolean): Cell[] {
  const lines = text.split('\n'); let at = 0; const out: Cell[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!; const lineAt = at; at += line.length + 1;
    const t = line.trim(); if (!t.startsWith('|') || !t.endsWith('|')) continue;
    if (SEPARATOR_ROW.test(lines[i + 1] ?? '')) continue;   // a header row
    const cells = cellsOfLine(line); if (cells.length !== 2) continue;
    const h = normalizeHeader(cells[0]!.text); const v = cells[1]!;
    if (h && wanted(h) && !EMPTY_VALUE.test(v.text) && !wanted(normalizeHeader(v.text))) out.push({ header: h, start: lineAt + v.start, end: lineAt + v.end });
  }
  return out;
}
