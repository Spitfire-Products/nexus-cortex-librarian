// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The text side of page reading: the marker `<!-- p:N ocr -->` the normaliser writes for a block read from a picture, how a read page is put into (and taken out of) the extracted text, and how the passages, their location and their citation follow.
// A block that is not read from a picture writes exactly the text it always did.
import { describe, expect, it } from 'vitest';
import { chunkText } from '../../src/chunk.js';
import { formatCite } from '../../src/cite.js';
import { locForLine, locForRange, normalize } from '../../src/extract/normalize.js';
import type { Block } from '../../src/extract/types.js';
import { cleanPageText, mergeOcrPages, ocrSection, stripOcrPages } from '../../src/pageReadPhase.js';

const para = (text: string, page: number, ocr?: boolean): Block => ({ kind: 'para', text, anchor: { page, ...(ocr ? { ocr: true } : {}) } });

describe('the normaliser and the ocr marker', () => {
  it('a block with anchor.ocr writes <!-- p:N ocr -->; a page change or an ocr change writes a new marker; no ocr, no change in the text', () => {
    expect(normalize({ blocks: [para('A one', 1), para('B two', 2, true), para('B more', 2, true), para('C three', 3)] })).toBe('<!-- p:1 -->\nA one\n\n<!-- p:2 ocr -->\nB two\n\nB more\n\n<!-- p:3 -->\nC three\n');
    expect(normalize({ blocks: [para('same page typed', 4), para('same page read', 4, true)] })).toBe('<!-- p:4 -->\nsame page typed\n\n<!-- p:4 ocr -->\nsame page read\n');
    // without any ocr anchor the output is what it was before the producer existed (the cache key of every stored extraction depends on it)
    const plain: Block[] = [{ kind: 'heading', level: 1, text: 'Title', anchor: { page: 1 } }, para('Body', 1), { kind: 'list', items: ['a', 'b'], ordered: true, anchor: { page: 2 } }, { kind: 'note', text: 'Header/footer: x', anchor: { page: 1 } }, para('no page', 0)];
    plain[4] = { kind: 'para', text: 'no page', anchor: {} };
    expect(normalize({ blocks: plain })).toBe('<!-- p:1 -->\n# Title\n\nBody\n\n<!-- p:2 -->\n1. a\n2. b\n\n<!-- p:1 -->\n> Header/footer: x\n\n<!-- p:- -->\nno page\n');
  });

  it('the marker is read back: locForLine carries ocr for the lines under it and drops it at the next page marker', () => {
    const md = '<!-- p:1 -->\ntyped\n\n<!-- p:2 ocr -->\nread\n\n<!-- p:3 -->\ntyped again\n'; const l = locForLine(md);
    expect(l[1]).toMatchObject({ page: 1 }); expect(l[1]!.ocr).toBeUndefined(); expect(l[4]).toMatchObject({ page: 2, ocr: true }); expect(l[7]!.ocr).toBeUndefined();
  });

  it('a passage is flagged ocr when ANY of its text was read from a picture, and its page range runs over every page it holds', () => {
    const md = '<!-- p:1 -->\ntyped text of the first page\n\n<!-- p:2 ocr -->\nread text of the second page\n\n<!-- p:3 -->\ntyped text of the third page\n';
    const locs = locForLine(md); const all = locForRange(locs, 1, 11); expect(all).toMatchObject({ page: 1, pageEnd: 3, ocr: true });
    expect(locForRange(locs, 1, 3).ocr).toBeUndefined(); expect(locForRange(locs, 7, 11)).toMatchObject({ page: 3 }); expect(locForRange(locs, 7, 11).ocr).toBeUndefined(); expect(locForRange(locs, 4, 6)).toMatchObject({ page: 2, ocr: true });
  });

  it('the chunker stamps loc.ocr and the citation says (OCR)', () => {
    const typed = 'The calibration interval is twelve months and the record is kept by the quality office. '.repeat(14); const read = 'Torque the bolt to the value on the drawing and sign the form after the check. '.repeat(14);
    const md = `<!-- p:1 -->\n${typed}\n\n<!-- p:2 ocr -->\n${read}\n`; const chunks = chunkText('/store/mirror/Manual.pdf.md', md, '.md', undefined, { src: '/docs/Manual.pdf' });
    expect(chunks).toHaveLength(2); expect(chunks[0]!.loc).toEqual({ page: 1, src: '/docs/Manual.pdf' }); expect(chunks[1]!.loc).toEqual({ page: 2, ocr: true, src: '/docs/Manual.pdf' }); expect(chunks[1]!.text).not.toContain('<!--');
    expect(formatCite('Manual.pdf', chunks[0]!.loc!)).toBe('Manual.pdf, p.1'); expect(formatCite('Manual.pdf', chunks[1]!.loc!)).toBe('Manual.pdf, p.2 (OCR)'); expect(formatCite('Manual.pdf', { ...chunks[1]!.loc!, pageEnd: 4 })).toBe('Manual.pdf, p.2-4 (OCR)');
  });
});

describe('a read page goes into the extracted text, and comes out of it', () => {
  const plain = '<!-- p:1 -->\nfirst typed\n\n<!-- p:4 -->\nfourth typed\n\n<!-- p:1 -->\n> Header/footer: Acme\n';
  it('each read page is put before the first marker of a later page (at the end when there is none), in page order', () => {
    const m = mergeOcrPages(plain, [{ page: 6, text: 'six' }, { page: 2, text: 'two' }, { page: 3, text: 'three\n\nmore three' }, { page: 5, text: 'five' }]);
    expect([...m.matchAll(/^<!-- p:(\d+)( ocr)? -->$/gm)].map((x) => x[1] + (x[2] ? 'o' : ''))).toEqual(['1', '2o', '3o', '4', '1', '5o', '6o']);   // (pages after the last page marker go to the very end, after the header note that is anchored to page 1)
    expect(m).toContain('<!-- p:3 ocr -->\nthree\n\nmore three\n\n<!-- p:4 -->');
  });
  it('a page after the last marker goes to the end; an empty text adds nothing; the text of a PDF with no typed page is the read pages alone', () => {
    expect(mergeOcrPages('<!-- p:1 -->\ntyped\n', [{ page: 2, text: 'two' }, { page: 3, text: 'three' }])).toBe('<!-- p:1 -->\ntyped\n\n<!-- p:2 ocr -->\ntwo\n\n<!-- p:3 ocr -->\nthree\n');
    expect(mergeOcrPages(plain, [{ page: 2, text: '' }, { page: 3, text: '  \n ' }])).toBe(plain); expect(mergeOcrPages('', [{ page: 1, text: 'only' }])).toBe('<!-- p:1 ocr -->\nonly\n'); expect(mergeOcrPages('', [])).toBe('');
  });
  it('the text is put before the truncation marker when the extraction was cut', () => {
    const cut = '<!-- p:1 -->\ntyped\n\n<!-- truncated: extracted text limit of 2000 KB reached -->\n'; const m = mergeOcrPages(cut, [{ page: 5, text: 'five' }]);
    expect(m).toBe('<!-- p:1 -->\ntyped\n\n<!-- p:5 ocr -->\nfive\n\n<!-- truncated: extracted text limit of 2000 KB reached -->\n'); expect(stripOcrPages(m)).toBe(cut);
  });
  it('stripOcrPages is the exact inverse of mergeOcrPages, wherever the pages stand', () => {
    for (const base of [plain, '<!-- p:1 -->\ntyped\n', '', '<!-- p:3 -->\nthird\n\n<!-- p:7 -->\nseventh\n']) for (const pages of [[2], [1, 5], [2, 3, 8], [9], [4, 5, 6]]) {
      const merged = mergeOcrPages(base, pages.map((p) => ({ page: p, text: `read ${p}\n\nsecond paragraph ${p}` }))); expect(stripOcrPages(merged), JSON.stringify({ base, pages })).toBe(base);
    }
    expect(stripOcrPages(plain)).toBe(plain); expect(stripOcrPages('<!-- p:1 ocr -->\nx\n')).toBe('');
  });
  it('a line of the read text that looks like a heading or a marker is escaped, so it can neither start a section nor end the page', () => {
    const sec = ocrSection(3, '# Heading-like\n<!-- p:9 -->\n<!-- p:4 ocr -->\nnormal'); expect(sec).toEqual(['<!-- p:3 ocr -->', '\\# Heading-like', '\\<!-- p:9 -->', '\\<!-- p:4 ocr -->', 'normal', '']);
    const merged = mergeOcrPages('<!-- p:1 -->\ntyped\n', [{ page: 3, text: '# Heading-like\n<!-- p:9 -->' }]); expect(stripOcrPages(merged)).toBe('<!-- p:1 -->\ntyped\n'); expect(locForLine(merged).filter((l) => l.marker).length).toBe(2);
  });
  it('cleanPageText: line ends unified, control characters out, one enclosing code fence taken off, trimmed, cut at 60 000 characters', () => {
    expect(cleanPageText('  line one\r\nline two\u0000\u0007 \r\n')).toBe('line one\nline two'); expect(cleanPageText('```markdown\nthe page\nsecond\n```')).toBe('the page\nsecond'); expect(cleanPageText('```\n```')).toBe(''); expect(cleanPageText('   ')).toBe('');
    expect(cleanPageText('a'.repeat(70000))).toHaveLength(60000); expect(cleanPageText('keep\ttab and é ü 日本')).toBe('keep\ttab and é ü 日本');
  });
});
