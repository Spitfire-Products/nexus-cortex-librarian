// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What `status` and `doctor` say about the documents of an extracted type: per file type, how many files were extracted, failed (by status), are protected, were skipped (and why), are still waiting for `index`,
 *  and how many PDF pages have no text layer. The "unindexed pages" number is the honesty number: coverage is never reported complete while a file or a page was left out. Read-only; never extracts. */
import fs from 'node:fs';
import path from 'node:path';
import type { CorpusConfig } from './config.js';
import { isExtractExt } from './extractFormats.js';
import { scanDirectory } from './scan.js';
import { indexPath, listFiles, readIndexFile } from './store.js';

export interface FormatCoverage {
  /** file type, with the dot (`.pdf`) */ ext: string;
  /** files of this type in the corpus (extraction candidates) */ files: number;
  /** extracted: status ok or partial */ extracted: number;
  /** of those, cut short (first pages only, text cap, rows) */ partial: number;
  /** read, but no text in them (a scan, or an empty file) */ empty: number;
  protected: number;
  /** failed, by status (`failed:corrupt` ...) */ failed: Record<string, number>;
  /** a type the librarian cannot read, or a link / secret-looking name (status unsupported / skipped) */ skipped: Record<string, number>;
  /** the per-file time limit stopped it; the pages done are kept */ timedOut: number;
  /** no up-to-date extraction yet: run `nexus-librarian index` */ pending: number;
  /** PDF pages with no text layer, and pages beyond maxPages that were not read */ pagesNoText: number; pagesCut: number;
  /** PDF pages with 1 to 24 characters of text: indexed, but possibly scans that carry only a page number */ pagesSparse: number;
  /** only when some were read: PDF pages with no text layer that a model read from their pictures (a library with an enabled `vision` block); they are indexed and are not in `pagesNoText` */ pagesRead?: number;
}
export interface ExtractionCoverage {
  formats: FormatCoverage[];
  /** PDF pages that are not in the index (no text layer, or beyond maxPages) */ unindexedPages: number;
  /** files over `extract.maxFileMB`, never opened (per corpus, all types) */ sourceTooLarge: number;
  /** files of a switched-off format */ switchedOff: number;
  /** false whenever any file or page was left out or is pending */ complete: boolean;
}

export function extractionCoverage(corpus: CorpusConfig, storeDir: string): ExtractionCoverage | undefined {
  const idx = readIndexFile(indexPath(storeDir, corpus.id));
  const listed = listFiles(corpus).filter((f) => isExtractExt(path.extname(f)));
  let sourceTooLarge = 0; let switchedOff = 0;
  if (corpus.root && !corpus.builtin) { try { const sc = scanDirectory(corpus.root, { extensions: corpus.extensions ?? [], exclude: corpus.exclude ?? [], enforceCaps: false, ...(corpus.extract ? { extract: corpus.extract } : {}) }); sourceTooLarge = sc.skipped.sourceTooLarge; switchedOff = Object.values(sc.switchedOff).reduce((a, b) => a + b, 0); } catch { /* folder gone */ } }
  if (!listed.length && !sourceTooLarge && !switchedOff) return undefined;
  const by = new Map<string, FormatCoverage>();
  const fmt = (ext: string): FormatCoverage => { let f = by.get(ext); if (!f) { f = { ext, files: 0, extracted: 0, partial: 0, empty: 0, protected: 0, failed: {}, skipped: {}, timedOut: 0, pending: 0, pagesNoText: 0, pagesCut: 0, pagesSparse: 0 }; by.set(ext, f); } return f; };
  for (const f of listed) {
    const ext = path.extname(f).toLowerCase(); const c = fmt(ext); c.files++;
    let st: fs.Stats | null = null; try { st = fs.statSync(f); } catch { /* vanished */ }
    const e = idx?.files[f];
    if (!e || !e.status || !st || e.mtimeMs !== st.mtimeMs || e.size !== st.size) { c.pending++; continue; }
    const s = e.status;
    if (s === 'ok' || s === 'partial') { c.extracted++; if (s === 'partial') c.partial++; }
    else if (s === 'empty') c.empty++;
    else if (s === 'protected') c.protected++;
    else if (s === 'timeout') c.timedOut++;
    else if (s.startsWith('failed')) c.failed[s] = (c.failed[s] ?? 0) + 1;
    else c.skipped[s] = (c.skipped[s] ?? 0) + 1;
    if (e.pages) { const read = Math.min(e.pageRead?.done ?? 0, e.pages.noText); c.pagesNoText += e.pages.noText - read; if (read) c.pagesRead = (c.pagesRead ?? 0) + read; c.pagesCut += e.pages.cut ?? 0; c.pagesSparse += e.pages.sparse ?? 0; }
  }
  const formats = [...by.values()].sort((a, b) => (a.ext < b.ext ? -1 : 1));
  const unindexedPages = formats.reduce((n, f) => n + f.pagesNoText + f.pagesCut, 0);
  const left = formats.some((f) => f.pending || f.protected || f.empty || f.timedOut || f.partial || Object.keys(f.failed).length || Object.keys(f.skipped).length);
  return { formats, unindexedPages, sourceTooLarge, switchedOff, complete: !left && unindexedPages === 0 && sourceTooLarge === 0 };
}

const sum = (r: Record<string, number>): number => Object.values(r).reduce((a, b) => a + b, 0);
const list = (r: Record<string, number>): string => Object.entries(r).map(([k, n]) => `${n} ${k}`).join(', ');

/** Plain lines, one per file type, then the unindexed-pages line and the verdict. */
export function formatCoverage(c: ExtractionCoverage, indent = '  '): string[] {
  const lines: string[] = [];
  for (const f of c.formats) {
    const bits = [`${f.extracted} extracted${f.partial ? ` (${f.partial} partial)` : ''}`];
    if (f.empty) bits.push(`${f.empty} with no text`);
    if (f.protected) bits.push(`${f.protected} password-protected (never opened)`);
    if (sum(f.failed)) bits.push(`${sum(f.failed)} failed (${list(f.failed)})`);
    if (sum(f.skipped)) bits.push(`${sum(f.skipped)} skipped (${list(f.skipped)})`);
    if (f.timedOut) bits.push(`${f.timedOut} stopped at the time limit`);
    if (f.pending) bits.push(`${f.pending} not yet extracted`);
    lines.push(`${indent}${f.ext} ${f.files} ${f.files === 1 ? 'file' : 'files'}: ${bits.join(', ')}`);
  }
  if (c.sourceTooLarge) lines.push(`${indent}skipped: ${c.sourceTooLarge} over the source size limit (extract.maxFileMB), never opened`);
  if (c.switchedOff) lines.push(`${indent}skipped: ${c.switchedOff} of a format switched off in the configuration (extract.<format>: false)`);
  const noText = c.formats.reduce((n, f) => n + f.pagesNoText, 0); const cut = c.formats.reduce((n, f) => n + f.pagesCut, 0);
  const read = c.formats.reduce((n, f) => n + (f.pagesRead ?? 0), 0);
  if (noText) lines.push(`${indent}unindexed pages: ${noText} (no text layer; a scanned page is read only when a "vision" block is on: README "Reading scanned pages (optional)")`);
  if (read) lines.push(`${indent}pages read from the page image: ${read} (read by a model: about 5 percent of words can be wrong; check the passages cited (OCR))`);
  if (cut) lines.push(`${indent}unindexed pages: ${cut} (beyond extract.maxPages; raise it to read them)`);
  const sparse = c.formats.reduce((n, f) => n + (f.pagesSparse ?? 0), 0);
  if (sparse) lines.push(`${indent}pages with very little text: ${sparse} (under 25 characters each; indexed; check whether they are scanned pages)`);
  const pend = c.formats.reduce((n, f) => n + f.pending, 0);
  lines.push(c.complete ? `${indent}coverage: every document file and page is indexed` : `${indent}coverage is NOT complete: ${pend ? `${pend} file${pend === 1 ? '' : 's'} not yet extracted (run nexus-librarian index); ` : ''}answers come only from what was extracted`);
  return lines;
}
