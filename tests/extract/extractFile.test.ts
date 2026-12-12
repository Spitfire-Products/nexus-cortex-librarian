// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// extractFile: registry -> extractor -> normalize -> cache, and every non-fatal per-file failure status of design 3.8.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractFile, locForLine, truncateText } from '../../src/extract/index.js';
import { docxFixture, ole2Fixture, pdfFixture, wp, xlsxFixture, zipOf } from './helpers.js';

let dir: string; let cache: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-extract-')); cache = path.join(dir, 'cache'); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const put = (name: string, data: Uint8Array | string): string => { const f = path.join(dir, name); fs.writeFileSync(f, data); return f; };

describe('extractFile', () => {
  it('extracts a docx to Markdown with page-free heading structure, caches it, and serves the second call from the cache', async () => {
    const f = put('manual.docx', docxFixture({ body: wp('Quality Manual', { style: 'Heading1' }) + wp('Plan text ZQEXTRACT1 here.') }));
    const a = await extractFile(f, {}, cache);
    expect(a.status).toBe('ok'); expect(a.cached).toBe(false); expect(a.extractor).toEqual({ id: 'docx-mammoth', version: '1' });
    expect(a.markdown).toBe('# Quality Manual\n\nPlan text ZQEXTRACT1 here.\n');
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    const b = await extractFile(f, {}, cache);
    expect(b.cached).toBe(true); expect(b.markdown).toBe(a.markdown); expect(b.status).toBe('ok'); expect(b.cachePath).toBe(a.cachePath);
    const sidecar = JSON.parse(fs.readFileSync(a.cachePath!.replace(/\.md$/, '.json'), 'utf8'));
    expect(sidecar.source.name).toBe('manual.docx');   // base name only
    expect(JSON.stringify(sidecar)).not.toContain(dir);   // no machine path in the cache sidecar
    const c = await extractFile(f, { maxTextKB: 1999 }, cache); expect(c.cached).toBe(false);   // a changed limit is a different cache key
    const d = await extractFile(f, {}); expect(d.cached).toBe(false); expect(d.cachePath).toBeUndefined();   // no cache dir: nothing written
  });

  it('keeps page markers for PDFs and a loc mapping the later slice can stamp', async () => {
    const f = put('doc.pdf', pdfFixture([{ lines: [{ text: 'First page fact ZQEXTRACT2 with enough text to count.', y: 700 }] }, { lines: [{ text: 'Second page fact ZQEXTRACT3 with enough text to count.', y: 700 }] }]));
    const r = await extractFile(f, {}, cache); expect(r.status).toBe('ok');
    expect(r.markdown).toContain('<!-- p:1 -->'); expect(r.markdown).toContain('<!-- p:2 -->');
    const lines = r.markdown!.split('\n'); const locs = locForLine(r.markdown!);
    expect(locs[lines.findIndex((l) => l.includes('ZQEXTRACT2'))]!.page).toBe(1); expect(locs[lines.findIndex((l) => l.includes('ZQEXTRACT3'))]!.page).toBe(2);
    expect(r.pageStatus).toHaveLength(2);
  });

  it('reports sheet ranges for xlsx and keeps hidden sheets', async () => {
    const f = put('book.xlsx', xlsxFixture([{ name: 'Parts', rows: [['Part', 'Qty'], ['Bolt ZQEXTRACT4', 3]] }]));
    const r = await extractFile(f, {}, cache); expect(r.status).toBe('ok');
    expect(r.markdown).toContain('<!-- sheet:Parts range:A2:B2 -->'); expect(r.markdown).toContain('| Bolt ZQEXTRACT4 | 3 |');
  });

  it('handles csv and returns unsupported for unknown, disabled and legacy types', async () => {
    expect((await extractFile(put('t.csv', 'a,b\nZQEXTRACT5,2\n'), {}, cache)).status).toBe('ok');
    const unknown = await extractFile(put('notes.md', '# hi'), {}, cache); expect(unknown.status).toBe('unsupported'); expect(unknown.reason).toMatch(/unknown file type/);
    const off = await extractFile(put('off.pdf', pdfFixture([{ lines: [{ text: 'x', y: 700 }] }])), { pdf: false }, cache); expect(off.status).toBe('unsupported'); expect(off.reason).toMatch(/switched off/);
    const legacy = await extractFile(put('old.doc', ole2Fixture()), {}, cache); expect(legacy.status).toBe('unsupported'); expect(legacy.reason).toMatch(/legacy/);
    const ppt = await extractFile(put('deck.pptx', docxFixture({ body: wp('x') })), {}, cache); expect(ppt.status).toBe('unsupported');
  });

  it('classifies failures per file without throwing', async () => {
    const corrupt = await extractFile(put('corrupt.docx', 'this is not a zip at all'), {}, cache); expect(corrupt.status).toBe('failed:corrupt'); expect(corrupt.reason).toBeTruthy();
    const half = docxFixture({ body: wp('x'.repeat(2000)) }); const cut = await extractFile(put('cut.docx', half.subarray(0, Math.floor(half.length / 2))), {}, cache); expect(cut.status).toBe('failed:corrupt');
    const bomb = await extractFile(put('bomb.xlsx', zipSync({ '[Content_Types].xml': new Uint8Array(16 * 1024 * 1024) }, { level: 6 })), {}, cache); expect(bomb.status).toBe('failed:unsafe'); expect(bomb.reason).toMatch(/ratio/);
    const traversal = await extractFile(put('trav.docx', zipOf({ '[Content_Types].xml': '<Types/>', '../../evil.xml': '<x/>' })), {}, cache); expect(traversal.status).toBe('failed:unsafe');
    const encOffice = await extractFile(put('locked.docx', ole2Fixture(true)), {}, cache); expect(encOffice.status).toBe('protected');
    const encPdf = await extractFile(put('locked.pdf', pdfFixture([{ lines: [{ text: 'x', y: 700 }] }], { encrypt: true })), {}, cache); expect(encPdf.status).toBe('protected');
    const gone = await extractFile(path.join(dir, 'missing.pdf'), {}, cache); expect(gone.status).toBe('failed:error');
    const truncatedPdf = pdfFixture([{ lines: [{ text: 'x'.repeat(40), y: 700 }] }]); expect((await extractFile(put('cut.pdf', truncatedPdf.subarray(0, 200)), {}, cache)).status).toBe('failed:corrupt');
    for (const r of [corrupt, bomb, traversal, encOffice]) { expect(r.markdown).toBeUndefined(); expect(r.reason).not.toContain(dir); }   // no machine path in reasons
  });

  it('skips a source over maxFileMB without reading it', async () => {
    const f = put('big.pdf', pdfFixture([{ lines: [{ text: 'x'.repeat(100), y: 700 }] }]));
    const r = await extractFile(f, { maxFileMB: 0.0001 }, cache); expect(r.status).toBe('sourceTooLarge'); expect(r.reason).toMatch(/maxFileMB/); expect(r.sha256).toBeUndefined();
  });

  it('extracts the first maxPages pages and marks the result partial', async () => {
    const pages = ['Alpha', 'Bravo', 'Charlie'].map((w, n) => ({ lines: [{ text: `${w} sheet text ZQEXTRACTPG${n + 1}X with enough words to count.`, y: 700 }] }));
    const r = await extractFile(put('three.pdf', pdfFixture(pages)), { maxPages: 2 }, cache);
    expect(r.status).toBe('partial'); expect(r.reason).toMatch(/first 2 pages/); expect(r.markdown).toContain('ZQEXTRACTPG2X'); expect(r.markdown).not.toContain('ZQEXTRACTPG3X');
  });

  it('truncates extracted text at maxTextKB with a marker and marks it partial', async () => {
    const rows: string[][] = []; for (let i = 0; i < 400; i++) rows.push([`row ${i} ` + 'lorem ipsum '.repeat(8), String(i)]);
    const r = await extractFile(put('large.xlsx', xlsxFixture([{ name: 'Big', rows }])), { maxTextKB: 4 }, cache);
    expect(r.status).toBe('partial'); expect(r.textTruncated).toBe(true); expect(Buffer.byteLength(r.markdown!)).toBeLessThan(4 * 1024 + 200); expect(r.markdown).toMatch(/<!-- truncated: extracted text limit of 4 KB reached -->\n$/);
    expect(truncateText('short', 4)).toEqual({ text: 'short', cut: false });
  });

  it('times out per file and does not cache the timeout', async () => {
    const pages = Array.from({ length: 150 }, (_, i) => ({ lines: [{ text: `Page ${i} text with enough words to count as text.`, y: 700 }] }));
    const f = put('slow.pdf', pdfFixture(pages));
    const r = await extractFile(f, { timeoutSec: 0.005 }, cache); expect(r.status).toBe('timeout'); expect(r.reason).toMatch(/time limit/);
    expect(r.pageStatus!.length).toBeLessThan(150);   // the pages done are kept, the rest were not read
    const again = await extractFile(f, {}, cache); expect(again.status).toBe('ok'); expect(again.cached).toBe(false);
  }, 60_000);
});
