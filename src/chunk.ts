// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Heading-aware chunking: a section is a chunk; a long section splits on paragraph boundaries (≤ maxChars). Keeps file line ranges so a citation can point at the lines. */
import { locForLine, locForRange } from './extract/normalize.js';

/** Where a passage of an EXTRACTED document sits in the original (design 3.2). `src` = the original file; the chunk's own `file` is then the mirror text file. Only chunks of extracted documents carry one. */
export interface ChunkLoc { page?: number; pageEnd?: number; headingPath?: string[]; sheet?: string; range?: string; ocr?: boolean; src: string; /** only a Word passage of a library with a `pdfCopy` block, once `index` rendered the file: where `page` / `pageEnd` come from. `pdf-copy` = the pages of the PDF copy of the file; `word` = the page the Word file itself recorded (kept by `pages: "fallback"`) */ pageSource?: 'pdf-copy' | 'word'; /** only with `pageSource: 'pdf-copy'`: true = the page is a guess (too few of the passage's own words were found in the copy, or none) */ pageApprox?: boolean; /** only a Word passage that is the file's header / footer text, in a library with a `pdfCopy` block: `header` (its page is page 1 of the PDF copy, exact: no body page holds it) */ kind?: 'header'; /** only with `ocr`: the vision model that read the page from its picture (reading scanned pages; the passage is cited `(OCR)`) */ readBy?: string; }
export interface Chunk { id: string; file: string; heading: string; start: number; end: number; text: string; /** only for an extracted document (docx, xlsx, pdf, csv): page / sheet range / heading path in the original */ loc?: ChunkLoc; }
/** `src` set = `raw` is the normalized Markdown of an extracted document: each chunk is stamped with its running location from the page / sheet markers and the marker lines are dropped from its text. */
export interface ChunkOptions { src?: string }
const MARKER_LINE = /^<!-- (?:p:(?:\d+|-)(?: ocr)?|sheet:.* range:[A-Za-z]+\d+(?::[A-Za-z]+\d+)?|truncated:.*) -->$/;

const MAX = 1200;
const MD_HEADING = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;
const ADOC_HEADING = /^(={1,6})\s+(.*\S)\s*$/;   // AsciiDoc `= Title`, `== Section` (a set-up corpus can hold .adoc files)

function stripHtml(src: string): string {
  return src.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, l, t) => '\n' + '#'.repeat(Number(l)) + ' ' + String(t).replace(/<[^>]+>/g, '') + '\n')
    .replace(/<\/(p|div|li|tr|br)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ');
}

export function chunkText(file: string, raw: string, ext = '.md', maxChars = MAX, opts: ChunkOptions = {}): Chunk[] {
  const src = ext === '.html' || ext === '.htm' ? stripHtml(raw) : raw;
  const lines = src.split(/\r?\n/); const out: Chunk[] = []; const trail: string[] = [];
  let buf: string[] = []; let start = 1; let heading = '';
  const flush = (endLine: number): void => {
    const text = buf.join('\n').trim(); buf = [];
    if (text.length < 20) { start = endLine + 1; return; }
    // long section → paragraph packs
    const paras = text.split(/\n{2,}/); let cur = ''; let curStart = start; let used = 0;
    const push = (): void => { if (cur.trim()) out.push({ id: '', file, heading, start: curStart, end: Math.min(endLine, curStart + cur.split('\n').length - 1 + (opts.src === undefined ? used : 0)), text: cur.trim() }); };   // (the `+ used` of the 0.1 text path over-extends the end of every pack after the first in a section; it is kept as it was for text, and left out for an extracted document, where its pages would leak into the page range)
    for (const p of paras) {
      if (cur && cur.length + p.length + 2 > maxChars) { push(); used += cur.split('\n').length + 1; curStart = start + used; cur = ''; }
      cur = cur ? cur + '\n\n' + p : p;
    }
    push(); start = endLine + 1;
  };
  lines.forEach((line, i) => {
    const m = (ext === '.adoc' ? ADOC_HEADING : MD_HEADING).exec(line);
    if (m) { flush(i); const depth = m[1]!.length; trail.length = depth - 1; trail[depth - 1] = m[2]!.trim(); heading = trail.filter(Boolean).join(' › '); }
    buf.push(line);
  });
  flush(lines.length);
  if (opts.src === undefined) return out.map((c, n) => ({ ...c, id: file + '#' + n }));
  const locs = locForLine(src); const srcFile = opts.src; const stamped: Chunk[] = [];
  for (const c of out) {
    const text = c.text.split('\n').filter((l) => !MARKER_LINE.test(l)).join('\n').trim(); if (text.length < 20) continue;   // a section that was only page / sheet markers (the chunker's own 20-character floor, applied after the markers are dropped)
    const l = locForRange(locs, c.start, c.end);
    const loc: ChunkLoc = { ...(l.page !== undefined ? { page: l.page } : {}), ...(l.pageEnd !== undefined ? { pageEnd: l.pageEnd } : {}), ...(l.headingPath?.length ? { headingPath: l.headingPath } : {}), ...(l.sheet !== undefined ? { sheet: l.sheet } : {}), ...(l.range ? { range: l.range } : {}), ...(l.ocr ? { ocr: true } : {}), src: srcFile };
    stamped.push({ ...c, text, loc });
  }
  return stamped.map((c, n) => ({ ...c, id: file + '#' + n }));
}
