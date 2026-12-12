// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// chunkText stamps each chunk of an EXTRACTED document with its running location (page, pageEnd, sheet + range, heading path, src) from the markers of the normalized Markdown.
import { describe, expect, it } from 'vitest';
import { chunkText } from '../../src/chunk.js';

const SRC = '/docs/Quality Manual.pdf'; const MIRROR = '/store/c/mirror/Quality Manual.pdf.md';

describe('chunkText with loc', () => {
  it('stamps the page of a one-page chunk and drops the marker line from the passage text', () => {
    const md = '<!-- p:1 -->\n# Scope\n\nThis procedure covers incoming inspection of purchased parts.\n\n<!-- p:2 -->\n# Records\n\nInspection records are kept for seven years in the quality file.\n';
    const c = chunkText(MIRROR, md, '.md', 1200, { src: SRC });
    expect(c.map((x) => x.loc)).toEqual([{ page: 1, headingPath: ['Scope'], src: SRC }, { page: 2, headingPath: ['Records'], src: SRC }]);
    expect(c.every((x) => !x.text.includes('<!--'))).toBe(true);
    expect(c.map((x) => x.file)).toEqual([MIRROR, MIRROR]);   // the chunk points at the mirror copy, the original is in loc.src
    expect(c[0]!.id).toBe(MIRROR + '#0');
  });
  it('gives pageEnd when one chunk runs across a page boundary', () => {
    const md = '<!-- p:7 -->\n# Gauges\n\nGauges are calibrated every twelve months by the lab.\n\n<!-- p:8 -->\n\nThe calibration sticker shows the next due date clearly.\n';
    const [c] = chunkText(MIRROR, md, '.md', 1200, { src: SRC }); expect(c!.loc).toEqual({ page: 7, pageEnd: 8, headingPath: ['Gauges'], src: SRC });
  });
  it('splits a long section on paragraphs and each part keeps its own page', () => {
    const para = (t: string) => `${t} `.repeat(40).trim();
    const md = `<!-- p:3 -->\n# Long\n\n${para('alpha words')}\n\n<!-- p:4 -->\n\n${para('beta words')}\n`;
    const c = chunkText(MIRROR, md, '.md', 500, { src: SRC }); expect(c.length).toBe(2);
    expect(c.map((x) => [x.loc!.page, x.loc!.pageEnd])).toEqual([[3, undefined], [4, undefined]]);
  });
  it('stamps sheet and range, and a heading path built from nested headings', () => {
    const md = '<!-- sheet:Parts range:A1:C3 -->\n# Parts\n\n| Part | Qty | Bin |\n| --- | --- | --- |\n| P-100 | 4 | A1 |\n';
    const [s] = chunkText('/m/Parts List.xlsx.md', md, '.md', 1200, { src: '/docs/Parts List.xlsx' }); expect(s!.loc).toEqual({ headingPath: ['Parts'], sheet: 'Parts', range: 'A1:C3', src: '/docs/Parts List.xlsx' });
    const doc = '# 4 Calibration\n\nIntro text to the calibration chapter, long enough.\n\n## 4.2 Gauges\n\nGauges are checked against the master set every month.\n';
    const c = chunkText('/m/WI14.docx.md', doc, '.md', 1200, { src: '/docs/WI14.docx' });
    expect(c.map((x) => x.loc!.headingPath)).toEqual([['4 Calibration'], ['4 Calibration', '4.2 Gauges']]);
    expect(c[1]!.heading).toBe('4 Calibration › 4.2 Gauges');
    expect(c.every((x) => x.loc!.page === undefined)).toBe(true);
  });
  it('a first page with no text layer does not appear in the citation of the passage that follows it (field report 0.2.0)', () => {
    const md = '<!-- p:1 -->\n\n<!-- p:2 -->\nThe pressure vessel inspection interval is five years for this class.\n';
    const [c] = chunkText(MIRROR, md, '.md', 1200, { src: SRC }); expect(c!.loc).toEqual({ page: 2, src: SRC });
  });
  it('a trailing page with no text does not extend the page range', () => {
    const md = '<!-- p:3 -->\nThe torque audit is performed annually by the quality lead.\n\n<!-- p:4 -->\n\n';
    const [c] = chunkText(MIRROR, md, '.md', 1200, { src: SRC }); expect(c!.loc).toEqual({ page: 3, src: SRC });
  });
  it('a section that is only markers produces no chunk', () => {
    const md = '# A\n\n<!-- p:2 -->\n<!-- p:3 -->\n<!-- p:4 -->\n\n# B\n\nReal text of the second section is here for sure.\n';
    expect(chunkText(MIRROR, md, '.md', 1200, { src: SRC }).map((x) => x.heading)).toEqual(['B']);
  });
});
