// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Heading-aware chunking: a section is a chunk; a long section splits on paragraph boundaries (≤ maxChars). Keeps file line ranges so a citation can point at the lines. */
import { locForLine, locForRange } from './extract/normalize.js';
import { isMarkdownExt, markdownLines } from './mdHygiene.js';

/** Where a passage of an EXTRACTED document sits in the original (design 3.2). `src` = the original file; the chunk's own `file` is then the mirror text file. Only chunks of extracted documents carry one. */
export interface ChunkLoc { page?: number; pageEnd?: number; headingPath?: string[]; sheet?: string; range?: string; ocr?: boolean; src: string; /** only a Word passage of a library with a `pdfCopy` block, once `index` rendered the file: where `page` / `pageEnd` come from. `pdf-copy` = the pages of the PDF copy of the file; `word` = the page the Word file itself recorded (kept by `pages: "fallback"`) */ pageSource?: 'pdf-copy' | 'word'; /** only with `pageSource: 'pdf-copy'`: true = the page is a guess (too few of the passage's own words were found in the copy, or none) */ pageApprox?: boolean; /** only a Word passage that is the file's header / footer text, in a library with a `pdfCopy` block: `header` (its page is page 1 of the PDF copy, exact: no body page holds it) */ kind?: 'header'; /** only with `ocr`: the vision model that read the page from its picture (reading scanned pages; the passage is cited `(OCR)`) */ readBy?: string; }
export interface Chunk { id: string; file: string; heading: string; start: number; end: number; text: string; /** only for an extracted document (docx, xlsx, pdf, csv): page / sheet range / heading path in the original */ loc?: ChunkLoc; }
/** `src` set = `raw` is the normalized Markdown of an extracted document: each chunk is stamped with its running location from the page / sheet markers and the marker lines are dropped from its text. */
export interface ChunkOptions { src?: string; /** the index build sets it: for a Markdown file (never with `src`) front matter, HTML comments and empty anchors are not passage text; line numbers stay those of the file (mdHygiene.ts) */ hygiene?: boolean }
const MARKER_LINE = /^<!-- (?:p:(?:\d+|-)(?: ocr)?|sheet:.* range:[A-Za-z]+\d+(?::[A-Za-z]+\d+)?|truncated:.*) -->$/;

const MAX = 1200;
const MD_HEADING = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;
const ADOC_HEADING = /^(={1,6})\s+(.*\S)\s*$/;   // AsciiDoc `= Title`, `== Section` (a set-up corpus can hold .adoc files)

export function stripHtml(src: string): string {
  return src.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, l, t) => '\n' + '#'.repeat(Number(l)) + ' ' + String(t).replace(/<[^>]+>/g, '') + '\n')
    .replace(/<\/(p|div|li|tr|br)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ');
}

export function chunkText(file: string, raw: string, ext = '.md', maxChars = MAX, opts: ChunkOptions = {}): Chunk[] {
  const src = ext === '.html' || ext === '.htm' ? stripHtml(raw) : raw;
  const written = src.split(/\r?\n/); const out: Chunk[] = []; const trail: string[] = [];
  const lines: Array<string | null> = opts.hygiene === true && opts.src === undefined && isMarkdownExt(ext) ? markdownLines(written) : written;   // `null` = a line that holds nothing to show: it is skipped, its number stays counted
  let buf: Array<string | null> = []; let start = 1; let heading = '';
  const flush = (endLine: number): void => {
    const sec = buf; const base = start; buf = []; start = endLine + 1;   // `sec[i]` is source line `base + i`
    const text = sec.filter((l) => l !== null).join('\n').trim();
    // (the floor: a section whose own words are short, and were long enough only with what was removed from it, stays a passage; a bare heading does not)
    if (text.length < 20 && !(written.slice(base - 1, endLine).join('\n').trim().length >= 20 && sec.some((l) => !!l?.trim() && !MD_HEADING.test(l)))) return;
    // paragraphs = runs of lines between EMPTY lines (the same cut as splitting the section text on `\n{2,}`); each keeps the source lines it covers, so a pack's range is its own first and last line, whatever blank lines lie between the paragraphs
    const paras: Array<{ text: string; s?: number; e?: number }> = []; let run: number[] = [];
    const close = (): void => {
      if (!run.length) return;
      let s: number | undefined; let e: number | undefined;
      for (const i of run) if (sec[i]!.trim()) { if (s === undefined) s = base + i; e = base + i; }
      paras.push({ text: run.map((i) => sec[i]!).join('\n'), ...(s !== undefined ? { s, e } : {}) }); run = [];
    };
    sec.forEach((l, i) => { if (l === null) return; if (l === '') close(); else run.push(i); }); close();
    if (!paras.length) return;
    paras[0]!.text = paras[0]!.text.replace(/^\s+/, ''); paras[paras.length - 1]!.text = paras[paras.length - 1]!.text.replace(/\s+$/, '');
    // long section → paragraph packs (a pack closes when the next paragraph would pass maxChars; one paragraph longer than maxChars stays whole)
    let cur: typeof paras = []; let len = 0;
    const push = (): void => {
      const t = cur.map((p) => p.text).join('\n\n').trim();
      const first = cur.find((p) => p.s !== undefined); const last = [...cur].reverse().find((p) => p.e !== undefined);
      if (t && first && last) out.push({ id: '', file, heading, start: first.s!, end: last.e!, text: t });
    };
    for (const p of paras) {
      if (cur.length && len + p.text.length + 2 > maxChars) { push(); cur = []; len = 0; }
      len = cur.length ? len + 2 + p.text.length : p.text.length; cur.push(p);
    }
    push();
  };
  lines.forEach((line, i) => {
    const m = line === null ? null : (ext === '.adoc' ? ADOC_HEADING : MD_HEADING).exec(line);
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
