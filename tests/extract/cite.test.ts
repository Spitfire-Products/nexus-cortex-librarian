// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Citation strings and `open` records (design 3.6).
import { describe, expect, it } from 'vitest';
import { formatCite, openAt } from '../../src/cite.js';

describe('formatCite', () => {
  it('PDF: page, page range across a boundary, OCR marker', () => {
    expect(formatCite('Quality Manual.pdf', { page: 7, src: '/d/Quality Manual.pdf' })).toBe('Quality Manual.pdf, p.7');
    expect(formatCite('Quality Manual.pdf', { page: 7, pageEnd: 8, src: '/d/Quality Manual.pdf' })).toBe('Quality Manual.pdf, p.7-8');
    expect(formatCite('Scan.pdf', { page: 2, ocr: true, src: '/d/Scan.pdf' })).toBe('Scan.pdf, p.2 (OCR)');
  });
  it('DOCX: heading path, approximate page when there is one', () => {
    expect(formatCite('Work Instruction 14.docx', { headingPath: ['4 Calibration', '4.2 Gauges'], page: 5, src: '/d/Work Instruction 14.docx' })).toBe('Work Instruction 14.docx › 4 Calibration › 4.2 Gauges (p.5 approx.)');
    expect(formatCite('a.docx', { headingPath: ['Intro'], src: '/d/a.docx' })).toBe('a.docx › Intro');
    expect(formatCite('a.docx', { src: '/d/a.docx' })).toBe('a.docx');
  });
  it('XLSX / CSV: sheet and cell range', () => {
    expect(formatCite('Parts List.xlsx', { sheet: 'Parts', range: 'A12:F18', src: '/d/Parts List.xlsx' })).toBe('Parts List.xlsx › Parts!A12:F18');
    expect(formatCite('Parts List.xlsx', { sheet: 'Parts', src: '/d/Parts List.xlsx' })).toBe('Parts List.xlsx › Parts');
  });
});
describe('openAt', () => {
  it('names the file and the page, or the sheet and range, or the heading', () => {
    expect(openAt({ page: 7, src: '/d/M.pdf' })).toMatchObject({ path: '/d/M.pdf', page: 7 });
    expect(openAt({ page: 7, src: '/d/M.pdf' }).hint).toContain('page 7');
    expect(openAt({ sheet: 'Parts', range: 'A1:C3', src: '/d/P.xlsx' })).toMatchObject({ sheet: 'Parts', range: 'A1:C3' });
    expect(openAt({ headingPath: ['4 Calibration', '4.2 Gauges'], src: '/d/W.docx' }).hint).toContain('"4.2 Gauges"');
  });
});
