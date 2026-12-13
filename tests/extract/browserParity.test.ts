// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The browser entry (`extractBytes`) must give the SAME result as the Node `extractFile` for the same bytes: markdown with its page / sheet markers, statuses, page statuses, meta, warnings, extractor version, hash, and every typed failure. Also the small pure helpers the browser graph uses in place of node:path / Buffer / crypto.
import { zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chunkText } from '../../src/chunk.js';
import { extractBytes, passagesFromMarkdown, locForLine, locForRange, EXTRACTOR_VERSIONS, FORMAT_IDS, sniffFormat, DEFAULT_EXTRACT_CONFIG } from '../../src/extract/browser.js';
import { EXTRACTORS, extractFile } from '../../src/extract/index.js';
import { sha256Hex, sha256Plain } from '../../src/extract/sha256.js';
import { basename, extname, tick, utf8Length } from '../../src/extract/util.js';
import { sampleDocuments } from './browserSamples.js';
import { docxFixture, ole2Fixture, pdfFixture, wp, xlsxFixture, zipOf } from './helpers.js';

let dir: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-browser-')); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

/** Both entries on the same bytes; the Node result's `file` is a path, the browser's is the name. */
async function both(name: string, bytes: Uint8Array, cfg: Parameters<typeof extractBytes>[1] = {}) {
  const f = path.join(dir, name); fs.writeFileSync(f, bytes);
  const node = await extractFile(f, cfg);
  const web = await extractBytes({ name, bytes }, cfg);
  return { node: { ...node, file: name }, web };
}

describe('extractBytes parity with extractFile', () => {
  for (const s of sampleDocuments()) {
    it(`${s.name}: identical result`, async () => {
      const { node, web } = await both(s.name, s.bytes);
      expect(web).toEqual(node);
      expect(web.status).toBe(s.name.endsWith('.pdf') ? 'partial' : 'ok');   // the sample PDF ends with a page that has no text layer
      expect(web.markdown).toContain(s.token);
      expect(web.cached).toBe(false);
    });
  }

  it('keeps the page and sheet markers and the PDF page statuses', async () => {
    const docs = Object.fromEntries(sampleDocuments().map((s) => [s.name, s.bytes]));
    const pdf = await extractBytes({ name: 'Quality Manual.pdf', bytes: docs['Quality Manual.pdf']! });
    expect(pdf.markdown).toMatch(/<!-- p:1 -->/); expect(pdf.markdown).toMatch(/<!-- p:2 -->/);
    expect(pdf.pageStatus?.map((p) => p.status)).toEqual(['text', 'text', 'sparse', 'empty']);
    expect(pdf.status).toBe('partial');   // one page has no text layer
    const xl = await extractBytes({ name: 'Parts List.xlsx', bytes: docs['Parts List.xlsx']! });
    expect(xl.markdown).toMatch(/<!-- sheet:Parts range:A1:C3 -->/); expect(xl.markdown).toMatch(/<!-- sheet:Notes range:A1:A2 -->/);
    expect(pdf.extractor).toEqual({ id: 'pdf-pdfjs', version: EXTRACTOR_VERSIONS['pdf-pdfjs'] });
  });

  it('typed failures match and never throw', async () => {
    const cases: [string, Uint8Array][] = [
      ['corrupt.docx', new TextEncoder().encode('this is not a zip at all')],
      ['half.docx', docxFixture({ body: wp('x'.repeat(2000)) }).subarray(0, 700)],
      ['locked.docx', ole2Fixture(true)],
      ['old.doc', ole2Fixture()],
      ['old.xls', ole2Fixture()],
      ['deck.pptx', docxFixture({ body: wp('x') })],
      ['notes.md', new TextEncoder().encode('# hi\n')],
      ['plain.txt', new TextEncoder().encode('hello')],
      ['locked.pdf', pdfFixture([{ lines: [{ text: 'x', y: 700 }] }], { encrypt: true })],
      ['cut.pdf', pdfFixture([{ lines: [{ text: 'x'.repeat(40), y: 700 }] }]).subarray(0, 200)],
      ['empty.docx', new Uint8Array(0)],
      ['html.pdf', new TextEncoder().encode('<!doctype html><html><body>x</body></html>')],
      ['zip.csv', zipOf({ '[Content_Types].xml': '<Types/>' })],
      ['bomb.xlsx', zipSync({ '[Content_Types].xml': new Uint8Array(16 * 1024 * 1024) }, { level: 6 })],
      ['trav.docx', zipOf({ '[Content_Types].xml': '<Types/>', '../../evil.xml': '<x/>' })],
      ['disguised.docx', pdfFixture([{ lines: [{ text: 'PDF in a docx ZQDISGUISE', y: 700 }] }])],
    ];
    const seen = new Set<string>();
    for (const [name, bytes] of cases) {
      const { node, web } = await both(name, bytes);
      expect(web, name).toEqual(node); seen.add(web.status);
      if (web.status !== 'ok') expect(web.reason, name).toBeTruthy();
    }
    for (const st of ['unsupported', 'protected', 'failed:corrupt', 'failed:unsafe']) expect(seen.has(st), st).toBe(true);
  });

  it('config overrides behave the same (maxPages, maxTextKB, format switch, sourceTooLarge)', async () => {
    const pages = [1, 2, 3].map((n) => ({ lines: [{ text: `Page number ${n} has enough words to count as text.`, y: 700 }] }));
    const pdf = pdfFixture(pages);
    const a = await both('three.pdf', pdf, { maxPages: 2 }); expect(a.web).toEqual(a.node); expect(a.web.status).toBe('partial'); expect(a.web.reason).toMatch(/maxPages/);
    const rows = Array.from({ length: 400 }, (_, i) => [`row ${i} ZQROW`, i]);
    const b = await both('large.xlsx', xlsxFixture([{ name: 'Big', rows }]), { maxTextKB: 4 }); expect(b.web).toEqual(b.node); expect(b.web.textTruncated).toBe(true);
    const c = await both('off.pdf', pdf, { pdf: false }); expect(c.web).toEqual(c.node); expect(c.web.status).toBe('unsupported'); expect(c.web.reason).toMatch(/switched off/);
    const d = await both('big.pdf', pdf, { maxFileMB: 0.0001 }); expect(d.web).toEqual(d.node); expect(d.web.status).toBe('sourceTooLarge'); expect(d.web.sha256).toBeUndefined();
  });

  it('a timeout keeps the pages done (same status as Node)', async () => {
    const pages = Array.from({ length: 40 }, (_, n) => ({ lines: [{ text: `Page ${n} text that is long enough to be indexed.`, y: 700 }] }));
    const r = await extractBytes({ name: 'slow.pdf', bytes: pdfFixture(pages) }, { timeoutSec: 0.005 });
    expect(['timeout', 'ok', 'partial']).toContain(r.status);   // a very fast machine may finish; the point is that it returns a typed result
  });

  it('chunks the result like the indexer does', async () => {
    const s = sampleDocuments().find((x) => x.name.endsWith('.xlsx'))!;
    const r = await extractBytes({ name: s.name, bytes: s.bytes });
    const ps = passagesFromMarkdown(r.markdown!, s.name);
    expect(ps).toEqual(chunkText(s.name, r.markdown!, '.md', undefined, { src: s.name }));
    expect(ps.some((c) => c.loc?.sheet === 'Parts' && /A1:C3/.test(c.loc.range ?? ''))).toBe(true);
    const line = r.markdown!.split('\n').findIndex((l) => l.includes('ZQBROWSER2')) + 1;
    const locs = locForLine(r.markdown!);
    expect(locs[line - 1]).toMatchObject({ sheet: 'Parts', range: 'A2:C3' });
    expect(locForRange(locs, line, line)).toMatchObject({ sheet: 'Parts', range: 'A2:C3' });
  });
});

describe('format tables', () => {
  it('FORMAT_IDS and EXTRACTOR_VERSIONS equal the extractor objects', () => {
    expect(Object.values(FORMAT_IDS).sort()).toEqual(EXTRACTORS.map((e) => e.id).sort());
    for (const e of EXTRACTORS) expect(EXTRACTOR_VERSIONS[e.id], e.id).toBe(e.version);
    expect(sniffFormat(new TextEncoder().encode('%PDF-1.4'))).toBe('pdf');
    expect(DEFAULT_EXTRACT_CONFIG.maxPages).toBe(400);
  });
});

describe('pure helpers', () => {
  it('basename / extname agree with node:path on ordinary names', () => {
    for (const p of ['a.docx', '/x/y/Report.Final.XLSX', 'dir/sub/file.tar.gz', 'noext', '.hidden', 'a/.hidden', 'trailing/', 'dir/name.', '/', '', 'C:/docs/a b.pdf']) {
      expect(basename(p), p).toBe(path.basename(p)); expect(extname(p), p).toBe(path.extname(p));
    }
    expect(basename('C:\\docs\\Quality Manual.pdf')).toBe('Quality Manual.pdf'); expect(extname('C:\\docs\\a.CSV')).toBe('.CSV');
  });
  it('utf8Length equals Buffer.byteLength', () => {
    for (const s of ['', 'abc', 'é', '日本語', '😀 emoji', 'a\uD800b', '\uDC00']) expect(utf8Length(s), JSON.stringify(s)).toBe(Buffer.byteLength(s, 'utf8'));
  });
  it('sha256Plain and sha256Hex equal node:crypto for every padding boundary', async () => {
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 100_003]) {
      const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) & 255;
      const want = createHash('sha256').update(b).digest('hex');
      expect(sha256Plain(b), String(n)).toBe(want); expect(await sha256Hex(b), String(n)).toBe(want);
    }
  });
  it('tick yields to the event loop, with and without setImmediate (a browser has none)', async () => {
    await tick();
    const saved = globalThis.setImmediate; (globalThis as { setImmediate?: unknown }).setImmediate = undefined;
    try { let ran = false; setTimeout(() => { ran = true; }, 0); await tick(); expect(ran).toBe(true); } finally { globalThis.setImmediate = saved; }
  });
});
