// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// PDF extractor (text layer): lines from coordinates, pages, repeated header/footer demoted, empty pages reported, encrypted/truncated files, page cap.
import { describe, expect, it } from 'vitest';
import { buildLines, pdfExtractor } from '../../src/extract/pdf.js';
import { ExtractError, type Block, type ExtractedDocument } from '../../src/extract/types.js';
import { ctxOf, pdfFixture, type PdfPage } from './helpers.js';

const run = (bytes: Uint8Array, cfg: Parameters<typeof ctxOf>[2] = {}, signal?: AbortSignal): Promise<ExtractedDocument> => pdfExtractor.extract(ctxOf(bytes, 'f.pdf', cfg, signal));
const find = (d: ExtractedDocument, token: string): Block => { const b = d.blocks.find((x) => JSON.stringify(x).includes(token)); if (!b) throw new Error('token not found: ' + token + ' in ' + JSON.stringify(d.blocks)); return b; };
const page = (n: number, body: string[], extra: PdfPage['lines'] = []): PdfPage => ({ lines: [{ text: `ACME Quality Manual rev B`, y: 760, size: 9 }, ...extra, ...body.map((t, i) => ({ text: t, y: 700 - i * 16 })), { text: `Page ${n} of 2`, y: 40, size: 9 }] });

describe('pdf extractor', () => {
  it('extracts per page text, demotes a repeated header/footer to one note, and guesses a heading from font size', async () => {
    const bytes = pdfFixture([
      page(1, ['The pump seal ZQPDFSEAL1 is replaced yearly.', 'Torque ZQPDFTORQ2 is 40 Nm.'], [{ text: 'Maintenance Procedure', y: 735, size: 22 }]),
      page(2, ['Second page fact ZQPDFPAGE2 sits here.']),
    ]);
    const d = await run(bytes);
    expect(d.meta).toMatchObject({ format: 'pdf', pages: 2 });
    expect(find(d, 'ZQPDFSEAL1')).toMatchObject({ kind: 'para', anchor: { page: 1, headingPath: ['Maintenance Procedure'] } });
    expect(find(d, 'ZQPDFTORQ2').anchor.page).toBe(1);   // same page: joined into the first paragraph or its neighbour
    expect(find(d, 'ZQPDFPAGE2')).toMatchObject({ kind: 'para', anchor: { page: 2 } });
    const h = d.blocks.find((b) => b.kind === 'heading')!; expect(h).toMatchObject({ text: 'Maintenance Procedure', anchor: { page: 1 } });
    const notes = d.blocks.filter((b) => b.kind === 'note'); expect(notes.length).toBe(2);   // banner + "Page n of 2" (digits ignored), once each
    expect(notes.map((n) => (n as any).text).sort()).toEqual(['Header/footer: ACME Quality Manual rev B', 'Header/footer: Page 1 of 2']);
    expect(notes.every((n) => n.anchor.page === 1 && n.anchor.pageEnd === 2)).toBe(true);
    expect(d.blocks.filter((b) => b.kind === 'para' && JSON.stringify(b).includes('ACME Quality Manual')).length).toBe(0);   // not repeated as body text
    expect(d.pageStatus).toEqual([{ page: 1, chars: expect.any(Number), status: 'text' }, { page: 2, chars: expect.any(Number), status: 'text' }]);
    expect(d.quality).toBe('native');
  });

  it('a page with NO text is empty (document partial); a page with a little text is sparse: indexed and not counted as unreadable (0.2.2)', async () => {
    const d = await run(pdfFixture([page(1, ['Real page text ZQPDFREAL1 with enough words to count as text.']), { lines: [{ text: 'tiny', y: 400 }] }, { lines: [] }]));
    expect(d.pageStatus!.map((p) => p.status)).toEqual(['text', 'sparse', 'empty']); expect(d.quality).toBe('partial');
    expect(d.warnings.join(' ')).toMatch(/1 of 3 page\(s\) have no usable text layer.*: 3/);
    expect(d.warnings.join(' ')).toMatch(/1 of 3 page\(s\) have very little text.*: 2/);
    expect(JSON.stringify(d.blocks)).toContain('tiny');   // the short page's text IS in the document
    const short = await run(pdfFixture([page(1, ['Real page text ZQPDFREAL2 with enough words to count as text.']), { lines: [{ text: 'Appendix B', y: 400 }] }]));
    expect(short.pageStatus!.map((p) => p.status)).toEqual(['text', 'sparse']); expect(short.quality).toBe('native');   // a short title page does not make the file "partial"
    const none = await run(pdfFixture([{ lines: [] }, { lines: [] }]));
    expect(none.quality).toBe('empty'); expect(none.blocks).toHaveLength(0); expect(none.pageStatus!.every((p) => p.status === 'empty')).toBe(true);
  });

  it('extracts only the first maxPages pages and says so', async () => {
    const d = await run(pdfFixture([page(1, ['one ZQPDFCAP1 text text text text']), page(2, ['two ZQPDFCAP2 text text text text']), page(3, ['three ZQPDFCAP3 text text text text'])]), { maxPages: 2 });
    expect(d.truncated).toBe('maxPages'); expect(d.quality).toBe('partial'); expect(d.meta.pages).toBe(3);
    expect(JSON.stringify(d.blocks)).toContain('ZQPDFCAP2'); expect(JSON.stringify(d.blocks)).not.toContain('ZQPDFCAP3');
    expect(d.warnings.join(' ')).toMatch(/first 2 of 3 pages/);
  });

  it('keeps the pages done when the time limit fires', async () => {
    const ac = new AbortController(); ac.abort();
    const d = await run(pdfFixture([page(1, ['text ZQPDFTO1 text text text text'])]), {}, ac.signal);
    expect(d.truncated).toBe('timeout'); expect(d.blocks).toHaveLength(0);
  });

  it('reports /Encrypt as protected without opening the file', async () => {
    const code = await run(pdfFixture([page(1, ['secret ZQPDFENC1 text'])], { encrypt: true })).then(() => 'no error', (e) => (e instanceof ExtractError ? e.code : 'other:' + e));
    expect(code).toBe('protected');
  });

  it('reports a truncated or junk file as corrupt (observed with the pinned pdf.js: every cut that loses the trailer fails the same way)', async () => {
    const full = pdfFixture([page(1, ['alpha ZQPDFTRUNC1 text text text']), page(2, ['beta ZQPDFTRUNC2 text text text'])]);
    const code = (b: Uint8Array): Promise<string> => run(b).then(() => 'no error', (e) => (e instanceof ExtractError ? e.code : 'other:' + e));
    for (const cut of [20, Math.floor(full.length * 0.4), Math.floor(full.length * 0.8), full.length - 30]) expect(await code(full.subarray(0, cut))).toBe('corrupt');
    expect(await code(new TextEncoder().encode('%PDF-1.4\nthis is not a pdf body'))).toBe('corrupt');
  });

  it('rebuilds lines from item coordinates (order, gaps, tolerance)', () => {
    const lines = buildLines([
      { str: 'world', x: 60, y: 700, w: 30, size: 12 }, { str: 'Hello', x: 10, y: 700, w: 30, size: 12 },   // same line, out of order, a gap between
      { str: 'second', x: 10, y: 684, w: 36, size: 12 }, { str: 'Top', x: 10, y: 740.4, w: 18, size: 12 }, { str: 'glued', x: 28, y: 740, w: 30, size: 12 },
    ]);
    expect(lines.map((l) => l.text)).toEqual(['Topglued', 'Hello world', 'second']);
  });
});
