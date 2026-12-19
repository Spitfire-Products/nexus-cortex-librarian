// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Blocks to normalized Markdown (design 3.2): `#` headings, pipe tables, one marker line per page (`<!-- p:7 -->`) and per sheet range (`<!-- sheet:Parts range:A1:F40 -->`). The existing chunker can chunk the result unchanged; `locForLine` / `locForRange` give a later slice the running location of every line so chunks can be stamped with page, heading path, sheet and range. */
import { parseRange, rangeText, renderRow, renderTable, separatorRow } from './tableRender.js';
import type { Block, ExtractedDocument } from './types.js';

/** Bump when the Markdown layout changes: it is part of the cache key. */
export const NORMALIZE_VERSION = '1';

/** Lines (1-based, of the returned text) one block produced. `rows`: the line of every table grid row / list item. */
export interface BlockLines { first: number; last: number; rows?: number[] }
export interface NormalizeOptions {
  /** A table whose rendered Markdown exceeds this is split by row groups, the header row repeated. */ maxGroupChars?: number;
  /** Filled in (same index as `doc.blocks`) with the lines each block took. Changes nothing in the text. */
  lines?: Array<BlockLines | undefined>;
}
export const DEFAULT_GROUP_CHARS = 1000;

export interface Loc {
  page?: number; pageEnd?: number; headingPath?: string[]; sheet?: string; range?: string; ocr?: boolean;
  /** Set only on the Loc of an empty line: it carries the running state but no text. */
  blank?: boolean;
  /** Set only on the Loc of a marker line (`<!-- p:N -->`, `<!-- sheet:... -->`). `locForRange` skips marker lines at the edges of a chunk; consumers ignore the flag. */
  marker?: true;
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();
const safeName = (s: string): string => oneLine(s).replace(/-->/g, '--&gt;');
/** A text line that the chunker or the marker parser could take for structure gets a backslash. */
const guard = (line: string): string => (/^(#|<!--)/.test(line) ? '\\' + line : line);

type Group = { text: string; range?: string; from?: number; to?: number };
function groupTable(b: Extract<Block, { kind: 'table' }>, maxChars: number): Group[] {
  const grid = b.grid;
  if (!grid || !grid.length) return [{ text: b.markdown }];
  const cols = Math.max(1, ...grid.map((r) => r.length)); const hasHeader = b.header !== false;
  const headRows = hasHeader ? [grid[0]!] : []; const data = hasHeader ? grid.slice(1) : grid; const dataStart = hasHeader ? 1 : 0;
  const head = renderRow(headRows[0] ?? [], cols) + '\n' + separatorRow(cols);
  const rowNo = (i: number): number | undefined => (b.rowNums ? b.rowNums[i] : b.origin ? b.origin.row + i : undefined);
  const rangeOf = (from: number, to: number): string | undefined => {
    const r1 = rowNo(from), r2 = rowNo(to); if (r1 === undefined || r2 === undefined || !b.origin) return undefined;
    return rangeText(r1, b.origin.col, r2, b.origin.col + cols - 1);
  };
  if (!data.length) { const r = rangeOf(0, 0); return [{ text: renderTable(grid, hasHeader), ...(r ? { range: r } : {}) }]; }
  const out: Group[] = []; let lines: string[] = []; let size = head.length; let first = 0;
  const flush = (end: number): void => { if (!lines.length) return; const r = rangeOf(dataStart + first, dataStart + end); out.push({ text: head + '\n' + lines.join('\n'), from: dataStart + first, to: dataStart + end, ...(r ? { range: r } : {}) }); lines = []; };
  data.forEach((row, i) => {
    const line = renderRow(row, cols);
    if (lines.length && size + line.length + 1 > maxChars) { flush(i - 1); size = head.length; first = i; }
    lines.push(line); size += line.length + 1;
  });
  flush(data.length - 1);
  return out;
}

export function normalize(doc: Pick<ExtractedDocument, 'blocks'>, opts: NormalizeOptions = {}): string {
  const maxChars = opts.maxGroupChars ?? DEFAULT_GROUP_CHARS;
  const out: string[] = []; let lc = 0; let lastPage: number | undefined; let lastOcr = false; let lastSheet = '';
  const put = (...xs: string[]): void => { for (const x of xs) { out.push(x); lc += 1 + (x.includes('\n') ? x.split('\n').length - 1 : 0); } };   // lc = lines written so far (a table group is one entry of several lines)
  // `ocr` = the text of this block was read from a picture of the page by a model (reading scanned pages, pageRead*.ts): the marker says so (`<!-- p:7 ocr -->`) and the passage is cited `(OCR)`. A block without it writes exactly the marker it always did.
  const mark = (page: number | undefined, ocr?: boolean): void => {
    const o = ocr === true && page !== undefined;
    if (page !== undefined && (page !== lastPage || o !== lastOcr)) { put(`<!-- p:${page}${o ? ' ocr' : ''} -->`); lastPage = page; lastOcr = o; }
    else if (page === undefined && lastPage !== undefined) { put('<!-- p:- -->'); lastPage = undefined; lastOcr = false; }
  };
  const sheetMark = (sheet: string, range: string | undefined): void => {
    const k = sheet + '\u0000' + (range ?? ''); if (k === lastSheet) return; lastSheet = k;
    put(`<!-- sheet:${safeName(sheet)} range:${range ?? 'A1'} -->`);
  };
  const para = (lines: string[]): void => { put(...lines); put(''); };
  const listRun = { at: -2, top: 0 };   // the last numbered list block and the number its top level reached
  for (const [bi, b] of doc.blocks.entries()) {
    const done = (first: number, rows?: number[]): void => { if (opts.lines) opts.lines[bi] = { first, last: Math.max(lc - 1, first), ...(rows ? { rows } : {}) }; };
    if (b.kind === 'heading') {
      mark(b.anchor.page, b.anchor.ocr); if (b.anchor.sheet) sheetMark(b.anchor.sheet, b.anchor.range);
      const f = lc + 1; para(['#'.repeat(b.level) + ' ' + oneLine(b.text)]); done(f);
    } else if (b.kind === 'para') {
      mark(b.anchor.page, b.anchor.ocr); const f = lc + 1; para(b.text.split(/\r?\n+/).map((l) => guard(l.trimEnd())).filter(Boolean)); done(f);
    } else if (b.kind === 'note') {
      mark(b.anchor.page, b.anchor.ocr); const f = lc + 1; para(b.text.split(/\r?\n+/).map((l) => '> ' + l.trimEnd()).filter((l) => l !== '> ')); done(f);
    } else if (b.kind === 'list') {
      mark(b.anchor.page, b.anchor.ocr); const f = lc + 1; const counters: number[] = []; const lines: string[] = [];
      // A numbered list that directly follows another numbered list is the SAME list in the source, cut in two by something that left no text (a picture
      // between two steps): its numbering goes on instead of starting at 1 again. Text, a heading or a table in between starts a new count.
      const prev = bi > 0 ? doc.blocks[bi - 1] : undefined;
      if (b.ordered && prev && prev.kind === 'list' && prev.ordered && listRun.at === bi - 1) counters[0] = listRun.top;
      for (const raw of b.items) {
        const lead = raw.length - raw.trimStart().length; const depth = Math.floor(lead / 2); counters.length = depth + 1; counters[depth] = (counters[depth] ?? 0) + 1;
        lines.push(' '.repeat(depth * 2) + (b.ordered ? `${counters[depth]}. ` : '- ') + oneLine(raw));
      }
      if (b.ordered) { listRun.at = bi; listRun.top = counters[0] ?? 0; }
      para(lines); done(f, lines.map((_, k) => f + k));
    } else if (b.kind === 'table') {
      let f = 0; const rows: number[] = [];
      for (const g of groupTable(b, maxChars)) {
        mark(b.anchor.page, b.anchor.ocr);
        if (b.anchor.sheet) { lastSheet = ''; sheetMark(b.anchor.sheet, g.range ?? b.anchor.range); }
        const start = lc + 1; if (!f) f = start;
        put(g.text, '');
        if (g.from !== undefined && g.to !== undefined) { if (rows[0] === undefined) rows[0] = start; for (let r = g.from; r <= g.to; r++) rows[r] = start + 2 + (r - g.from); }
      }
      if (f) done(f, rows.length ? rows : undefined);
    }
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n') + (out.length ? '\n' : '');
}

const P_MARK = /^<!-- p:(\d+|-)(?: ocr)? -->$/;
const S_MARK = /^<!-- sheet:(.*) range:([A-Za-z]+\d+(?::[A-Za-z]+\d+)?) -->$/;
const MD_HEADING = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;

/** Running location of every line (index 0 = line 1) of a normalized Markdown text. Marker lines and the heading line itself already carry the new state. Heading paths follow the chunker's own trail rule, so `headingPath.join(' › ')` equals a chunk's `heading`. */
export function locForLine(markdown: string): Loc[] {
  const lines = markdown.split(/\r?\n/); const locs: Loc[] = [];
  let page: number | undefined; let sheet: string | undefined; let range: string | undefined; let ocr = false; const trail: string[] = [];
  let cur: Loc = {};
  const rebuild = (): Loc => { const l: Loc = {}; if (page !== undefined) l.page = page; const hp = trail.filter(Boolean); if (hp.length) l.headingPath = hp; if (sheet !== undefined) { l.sheet = sheet; if (range) l.range = range; } if (ocr) l.ocr = true; return l; };
  for (const line of lines) {
    let m: RegExpExecArray | null; let changed = false; let isMarker = false;
    if ((m = P_MARK.exec(line))) { page = m[1] === '-' ? undefined : Number(m[1]); ocr = / ocr -->$/.test(line); changed = true; isMarker = true; }
    else if ((m = S_MARK.exec(line))) { sheet = m[1]!; range = m[2]!; changed = true; isMarker = true; }
    else if ((m = MD_HEADING.exec(line))) { const depth = m[1]!.length; trail.length = depth - 1; trail[depth - 1] = m[2]!.trim(); changed = true; }
    if (changed) cur = rebuild();
    locs.push(isMarker ? { ...cur, marker: true } : line.trim() === '' ? { ...cur, blank: true } : cur);
  }
  return locs;
}

/**
 * Location of a chunk covering lines `start..end` (1-based, inclusive): the loc at its first content line, `pageEnd` when it runs onto later pages, and for one sheet the bounding box of the ranges it covers.
 * Marker lines at either edge are skipped: a marker at the head is already part of the state of the first content line, and a marker at the tail belongs to whatever follows (the chunker ends a section just before the next heading, after that heading's marker).
 */
export function locForRange(locs: Loc[], start: number, end: number): Loc {
  let s = Math.max(0, start - 1); let e = Math.min(locs.length, end);
  // a passage is located by its TEXT lines: marker lines and blank lines at either end belong to no page of the passage (a first page without a text layer must not appear in the citation)
  const noText = (l: Loc): boolean => !!l.marker || !!l.blank;
  while (s < e && noText(locs[s]!)) s++;
  while (e > s && noText(locs[e - 1]!)) e--;
  if (s >= e) { s = Math.max(0, start - 1); e = Math.min(locs.length, end); }
  const { marker: _m, blank: _b, ...first } = locs[s] ?? {}; void _m; void _b; const out: Loc = { ...first };
  // a passage with ANY text read from a picture of the page is flagged `ocr`: it can run on from a page with a text layer into a read one
  let maxPage = first.page; let box = first.range ? parseRange(first.range) : null; let anyOcr = first.ocr === true;
  for (let i = s; i < e; i++) {
    const l = locs[i]!; if (noText(l)) continue; if (l.ocr) anyOcr = true; if (l.page !== undefined && (maxPage === undefined || l.page > maxPage)) maxPage = l.page;
    if (l.sheet === first.sheet && l.range) { const r = parseRange(l.range); if (r) box = box ? { r1: Math.min(box.r1, r.r1), c1: Math.min(box.c1, r.c1), r2: Math.max(box.r2, r.r2), c2: Math.max(box.c2, r.c2) } : r; }
  }
  if (anyOcr) out.ocr = true;
  if (first.page !== undefined && maxPage !== undefined && maxPage > first.page) out.pageEnd = maxPage;
  if (box && first.sheet !== undefined) out.range = rangeText(box.r1, box.c1, box.r2, box.c2);
  return out;
}
