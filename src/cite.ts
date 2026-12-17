// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Citations of extracted documents (design 3.6): the form a person reads (`Quality Manual.pdf, p.7`, `Work Instruction 14.docx › 4 Calibration › 4.2 Gauges (p.5 approx.)`, `Parts List.xlsx › Parts!A12:F18`)
 *  and the `open` record an agent or a UI uses to take the reader to the place. Text passages have no `loc` and keep the old `file › heading:start-end` form. */
import path from 'node:path';
import type { ChunkLoc } from './chunk.js';

const isPdf = (loc: ChunkLoc): boolean => path.extname(loc.src).toLowerCase() === '.pdf';

/** `p.3`, or `p.3-4` when the passage runs onto the next page. */
const pagesText = (loc: ChunkLoc): string => `p.${loc.page}${loc.pageEnd !== undefined && loc.page !== undefined && loc.pageEnd > loc.page ? '-' + loc.pageEnd : ''}`;

/** The citation line of a passage that has a location in an extracted document; `rel` is the file's path inside its library.
 *  A Word passage whose page comes from the PDF copy of the file says so (`Control of Documents.docx, p.3 (PDF copy)`): that page is the page of the copy LibreOffice made, which can differ from the page Word itself shows. */
export function formatCite(rel: string, loc: ChunkLoc): string {
  if (loc.pageSource === 'pdf-copy' && loc.page !== undefined && loc.sheet === undefined) return `${rel}, ${pagesText(loc)}${loc.pageApprox ? ' approx.' : ''} (PDF copy)`;
  if (loc.sheet !== undefined) return `${rel} › ${loc.sheet}${loc.range ? '!' + loc.range : ''}`;
  if (isPdf(loc) && loc.page !== undefined) return `${rel}, p.${loc.page}${loc.pageEnd !== undefined && loc.pageEnd > loc.page ? '-' + loc.pageEnd : ''}${loc.ocr ? ' (OCR)' : ''}`;
  const trail = (loc.headingPath ?? []).filter(Boolean);
  return `${rel}${trail.length ? ' › ' + trail.join(' › ') : ''}${loc.page !== undefined ? ` (p.${loc.page} approx.)` : ''}`;
}

export interface OpenAt { path: string; page?: number; sheet?: string; range?: string; hint: string; /** only `pdf-copy`: `path` is the PDF copy of the Word file, `page` a page of THAT copy */ kind?: 'pdf-copy'; /** only with `kind`: the Word file the copy was made of (the document of record) */ original?: string }
/** Where to open the original: the file, the page or the sheet and range, and one plain sentence for a person. */
export function openAt(loc: ChunkLoc, copy?: string): OpenAt {
  const name = path.basename(loc.src);
  if (copy !== undefined && loc.pageSource === 'pdf-copy' && loc.page !== undefined && loc.sheet === undefined) return { path: copy, page: loc.page, kind: 'pdf-copy', hint: `Open the PDF copy at page ${loc.page}${loc.pageEnd !== undefined && loc.pageEnd > loc.page ? ` (the passage continues to page ${loc.pageEnd})` : ''}${loc.pageApprox ? ' (the page is approximate)' : ''}`, original: loc.src };
  if (loc.sheet !== undefined) return { path: loc.src, sheet: loc.sheet, ...(loc.range ? { range: loc.range } : {}), hint: `Open ${name}, go to sheet "${loc.sheet}"${loc.range ? ` and select ${loc.range} (Ctrl+G / Go To)` : ''}.` };
  if (isPdf(loc) && loc.page !== undefined) return { path: loc.src, page: loc.page, hint: `Open ${name} at page ${loc.page}${loc.pageEnd !== undefined && loc.pageEnd > loc.page ? ` (the passage continues to page ${loc.pageEnd})` : ''}.` };
  const trail = (loc.headingPath ?? []).filter(Boolean); const last = trail[trail.length - 1];
  return { path: loc.src, ...(loc.page !== undefined ? { page: loc.page } : {}), hint: `Open ${name}${last ? ` and find the heading "${last}"` : ''}${loc.page !== undefined ? ` (around page ${loc.page}; page numbers in Word documents are approximate)` : ''}.` };
}
