// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The PDF-copy step end to end, with the FAKE soffice (tests/pdfcopy/fakeSoffice.ts): exact pages, the stored copy and `pdfcopy.json`, per-file failures that never stop the run, the content-keyed cache (zero converter runs on the second index),
// replaced / removed files, a removed block, the `pages` modes, an absent converter, and a store folder that sits inside a library (no twin hit). The expected page of every passage comes from the paragraph-per-page layout the fake prints, not from the mapping code.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, type Librarian } from '../../src/index.js';
import { refreshCorpus } from '../../src/setup.js';
import { readIndexFile, indexPath, resetCaches, type FileEntry } from '../../src/store.js';
import { pdfCopyJsonPath, readPdfCopyFile } from '../../src/pdfCopyStore.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { accuracy } from './synth.js';
import { makePdfWorld, marked, type DocSpec, type PdfWorld } from './world.js';

const worlds: PdfWorld[] = [];
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); resetCaches(); resetSofficeVersions(); });
const world = (...a: Parameters<typeof makePdfWorld>): PdfWorld => { const w = makePdfWorld(...a); worlds.push(w); return w; };
const lib = (w: PdfWorld, cfg = w.cfg): Librarian => createLibrarian({ env: w.env, cwd: w.tmp, config: cfg });
const entryOf = (w: PdfWorld, name: string): FileEntry => readIndexFile(indexPath(w.store, 'policies'))!.files[w.file(name)]!;
const docOf = (tag: string, n: number, o: Partial<DocSpec> = {}): DocSpec => ({ paras: Array.from({ length: n }, (_, i) => marked(tag, i)), ...o });

/** The page (and last page) each chunk of a document should have, from the layout: a chunk is a run of consecutive paragraphs, one blank-line-separated piece each (a heading is a piece too). */
function expectedPages(d: DocSpec, chunks: FileEntry['chunks'], perPage: number): Array<{ page: number; pageEnd?: number }> {
  let k = 0; const out: Array<{ page: number; pageEnd?: number }> = [];
  for (const c of chunks) {
    const pieces = c.text.split(/\n{2,}/); const first = k;
    for (const piece of pieces) { expect(piece.replace(/^#+\s+/, '')).toBe(d.paras[k]); k++; }   // the premise of the oracle
    const a = Math.floor(first / perPage) + 1; const b = Math.floor((k - 1) / perPage) + 1; out.push({ page: a, ...(b > a ? { pageEnd: b } : {}) });
  }
  return out;
}

describe('a Word file gets a PDF copy and every passage a page of it', () => {
  it('exact pages for every passage, the copy beside the extracted text, pdfcopy.json, and no twin hit', async () => {
    const d = docOf('a', 24, { headings: [0, 4, 8, 12, 16, 20] }); const w = world({ docs: { 'Control of Documents.docx': d }, fake: { perPage: 4, header: 'ACME Quality Manual Controlled Copy', footer: true } });
    const r = await lib(w).refresh('policies');
    expect(r.pdfCopy).toMatchObject({ words: 1, rendered: 1, converted: 1, unchanged: 0, failed: 0, absent: 0, pending: 0, converter: 'present' });
    const e = entryOf(w, 'Control of Documents.docx'); const want = expectedPages(d, e.chunks, 4);
    expect(e.chunks.map((c) => ({ page: c.loc!.page, ...(c.loc!.pageEnd !== undefined ? { pageEnd: c.loc!.pageEnd } : {}) }))).toEqual(want);
    expect(e.chunks.every((c) => c.loc!.pageSource === 'pdf-copy' && !c.loc!.pageApprox)).toBe(true); expect(r.pdfCopy!.mapped).toBe(e.chunks.length); expect(e.pdfStamp).toMatch(/^[0-9a-f]{32}$/);
    const copy = path.join(w.store, 'policies', 'pdfcopy', 'Control of Documents.docx.pdf'); expect(fs.statSync(copy).size).toBeGreaterThan(500); expect(fs.readFileSync(copy).subarray(0, 5).toString()).toBe('%PDF-');
    const j = readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!; expect(j).toMatchObject({ version: 1, converter: 'libreoffice', sofficeVersion: 'LibreOffice 24.2.0.0 FAKE', pages: 'prefer' });
    expect(j.entries['Control of Documents.docx']).toMatchObject({ status: 'ok', pdf: 'Control of Documents.docx.pdf', pages: 6, mapped: e.chunks.length, passages: e.chunks.length }); expect(j.entries['Control of Documents.docx']!.sha).toMatch(/^[0-9a-f]{64}$/);
    expect(e.chunks.length).toBe(6); expect(e.chunks.every((c) => c.loc!.pageEnd === undefined)).toBe(true);   // (a section is one page: every passage is on one page)
    const L = lib(w); const hit = (await L.search('zqa13x')).hits[0]!;   // paragraph 13 → page 4
    expect(hit.loc).toMatchObject({ page: 4, pageSource: 'pdf-copy' }); expect(hit.loc!.pageApprox).toBeUndefined();
    expect(hit.cite).toBe('Control of Documents.docx, p.4 (PDF copy)'); expect(hit.docKey).toBe('Control of Documents.docx'); expect(hit.file).toBe(w.file('Control of Documents.docx'));
    expect(hit.open).toEqual({ path: copy, page: 4, kind: 'pdf-copy', hint: 'Open the PDF copy at page 4', original: w.file('Control of Documents.docx') });
    expect(L.open(hit)).toEqual({ ...hit.open, headingPath: hit.loc!.headingPath });   // open() is the same plus the heading trail
    const all = await L.search('zqa13x Marker', { k: 20 }); expect(all.hits.every((h) => h.rel === 'Control of Documents.docx' && h.file === w.file('Control of Documents.docx'))).toBe(true);   // the copy is not a document of its own
    expect((await L.documents('policies'))[0]).toMatchObject({ rel: 'Control of Documents.docx', pdfCopy: { status: 'ok', path: copy, pages: 6 } });
  });

  it('a passage across a page break has pageEnd = page + 1, and its cite reads p.3-4', async () => {
    const d = docOf('b', 8); const w = world({ docs: { 'Span.docx': d }, fake: { perPage: 3 } });   // pages: 0-2 | 3-5 | 6-7
    await lib(w).refresh('policies'); const e = entryOf(w, 'Span.docx'); expect(e.chunks.some((c) => c.loc!.pageEnd !== undefined)).toBe(true);
    expect(e.chunks.map((c) => [c.loc!.page, c.loc!.pageEnd])).toEqual(expectedPages(d, e.chunks, 3).map((x) => [x.page, x.pageEnd]));
    const L = lib(w); const hits = (await L.search('Marker', { k: 20 })).hits; const span = hits.find((h) => h.loc!.pageEnd !== undefined)!;
    expect(span.cite).toBe(`Span.docx, p.${span.loc!.page}-${span.loc!.pageEnd} (PDF copy)`); expect(span.open!.hint).toBe(`Open the PDF copy at page ${span.loc!.page} (the passage continues to page ${span.loc!.pageEnd})`);
  });

  it('measured accuracy on three synthetic documents with a header, a footer, hyphenated line ends, a table and repeated phrases', async () => {
    const boiler = 'NOTE: Do not proceed until the previous step has been signed off by the inspector in the log book.';
    const docs: Record<string, DocSpec> = {
      'Plain.docx': docOf('c', 60, { headings: [0, 10, 20, 30, 40, 50] }),
      'Repeats.docx': { paras: Array.from({ length: 48 }, (_, i) => (i % 3 === 2 ? boiler : `The operator records the gauge reading for station ${i % 4} and signs the shift log before the next shift starts, item ${i}.`)) },
      'Long.docx': docOf('d', 150, { headings: [0, 25, 50, 75, 100, 125] }),
    };
    const w = world({ docs, fake: { perPage: 5, header: 'ACME Quality Manual Controlled Copy', footer: true, hyphen: true } }); await lib(w).refresh('policies');
    let passages = 0, exact = 0, approx = 0;
    for (const [name, d] of Object.entries(docs)) {
      const e = entryOf(w, name); const want = expectedPages(d, e.chunks, 5); const a = accuracy(e.chunks.map((c) => ({ page: c.loc!.page, ...(c.loc!.pageEnd !== undefined ? { pageEnd: c.loc!.pageEnd } : {}), approx: c.loc!.pageApprox === true })), want);
      passages += a.passages; exact += a.exact; approx += a.approx; expect(a.pctExact, `${name}: ${JSON.stringify(a)}`).toBeGreaterThanOrEqual(95);
    }
    console.log(`[pdfcopy accuracy] ${exact} of ${passages} passages on the right page (${Math.round((1000 * exact) / passages) / 10} %), ${approx} approximate (${Math.round((1000 * approx) / passages) / 10} %)`);
    expect(exact / passages).toBeGreaterThanOrEqual(0.97);
  });

  it('a table: rows are units of the layout, also when the converter prints the cells in the other order', async () => {
    const rows = Array.from({ length: 24 }, (_, i) => `PN-${3000 + i} Bracket ${i % 5} ${10 + i} mm marker zqt${i}x`);
    const body = rows.map((r) => `<w:tr>${r.split(' ').reduce<string[]>((cells, t, i) => { if (i % 3 === 0) cells.push(t); else cells[cells.length - 1] += ' ' + t; return cells; }, []).map((c) => `<w:tc><w:p><w:r><w:t>${c}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`).join('');
    const w = world({ fake: { perPage: 6, reverseRows: true } }); const { docxFixture } = await import('../extract/helpers.js');
    fs.writeFileSync(w.file('Parts.docx'), docxFixture({ body: `<w:tbl><w:tblPr/>${body}</w:tbl>` })); await lib(w).refresh('policies');
    const L = lib(w); for (const i of [0, 5, 6, 11, 17, 23]) { const h = (await L.search(`zqt${i}x`)).hits[0]!; const want = Math.floor(i / 6) + 1; expect(h.loc!.page! <= want && want <= (h.loc!.pageEnd ?? h.loc!.page!), `row ${i} is on page ${want}: ${JSON.stringify(h.loc)}`).toBe(true); expect(h.loc!.pageSource).toBe('pdf-copy'); }   // (a table passage is a group of rows: the page range holds the row's page; with every row's cells reversed only a third of its words match, so the page is marked approximate)
  });
});

describe('a failure is per file and never stops the run', () => {
  const two = (): Record<string, DocSpec> => ({ 'Bad.docx': docOf('bad', 6), 'Good.docx': docOf('good', 6) });
  it('a converter that exits 1 for one file: that file is recorded as failed with its reason, the other is rendered, the run succeeds', async () => {
    const w = world({ docs: two(), fake: { perPage: 3, failWhen: 'zqbad3x' } }); const r = await lib(w).refresh('policies');
    expect(r.pdfCopy).toMatchObject({ words: 2, rendered: 1, converted: 1, failed: 1 });
    const j = readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!; expect(j.entries['Bad.docx']).toMatchObject({ status: 'failed' }); expect(j.entries['Bad.docx']!.reason).toMatch(/converter exited with code 1.*refusing this document/); expect(j.entries['Good.docx']!.status).toBe('ok');
    expect(entryOf(w, 'Bad.docx').chunks.every((c) => c.loc!.pageSource === undefined)).toBe(true); expect(entryOf(w, 'Good.docx').chunks.every((c) => c.loc!.pageSource === 'pdf-copy')).toBe(true);
    expect((await lib(w).documents('policies')).map((x) => [x.rel, x.pdfCopy?.status])).toEqual([['Bad.docx', 'failed'], ['Good.docx', 'ok']]);
    expect(w.fake.calls().map((c) => c.inputs)).toEqual([2, 1]);   // one batch of both files; the one with no output is tried alone, and its own reason is the one recorded
    expect(j.entries['Bad.docx']).toMatchObject({ attempts: 1 }); expect(j.entries['Bad.docx']!.lastAttempt).toMatch(/^\d{4}-\d\d-\d\dT/); expect(j.entries['Good.docx']).not.toHaveProperty('attempts');
    const before = w.fake.calls().length; const r2 = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(before + 1); expect(w.fake.calls().at(-1)!.inputs).toBe(1); expect(r2.pdfCopy).toMatchObject({ rendered: 1, failed: 1, converted: 0, unchanged: 1, gaveUp: 0 });   // only the failed file goes back through the converter
    w.fake.set({ perPage: 3 }); const r3 = await refreshCorpus('policies', { env: w.env, config: w.cfg, force: true }); expect(r3[0]!.pdfCopy).toMatchObject({ rendered: 2, failed: 0, converted: 2 }); expect(w.fake.calls().length).toBe(before + 2); expect(w.fake.files()).toBe(6);   // force renders both again, in one batch
    expect(readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!.entries['Bad.docx']).not.toHaveProperty('attempts');
  });
  it('a converter that never ends is killed with everything it started, after the time limit; the other files are still done', async () => {
    const w = world({ docs: two(), block: { timeoutSec: 1 }, fake: { perPage: 3 } }); w.cfg.pdfCopy = { soffice: w.fake.bin, timeoutSec: 1 }; w.fake.set({ mode: 'hang' });
    const t0 = Date.now(); const r = await lib(w).refresh('policies'); expect(Date.now() - t0).toBeLessThan(30000);
    expect(r.pdfCopy).toMatchObject({ words: 2, rendered: 0, failed: 2 }); const j = readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!; expect(j.entries['Good.docx']!.reason).toMatch(/did not finish in 1 s and was stopped/);
    await new Promise((res) => setTimeout(res, 300)); expect(w.fake.pids().length).toBe(3); for (const pid of w.fake.pids()) expect(() => process.kill(pid, 0)).toThrow();   // the helper each converter started (the batch and the two retries) is gone too
    expect(fs.readdirSync(path.join(w.store, 'policies')).filter((n) => n === 'pdfcopy').length === 0 || fs.readdirSync(path.join(w.store, 'policies', 'pdfcopy')).length === 0).toBe(true);   // no partial copy left
  });
  it.each([['nofile', /wrote no PDF/], ['corrupt', /PDF that could not be read/], ['notpdf', /not a PDF/], ['exit1', /exited with code 1/]] as const)('a converter that %s: one failed file, a reason, no copy, no crash', async (mode, re) => {
    const w = world({ docs: { 'One.docx': docOf('one', 5) }, fake: { mode } }); const r = await lib(w).refresh('policies');
    expect(r.pdfCopy).toMatchObject({ words: 1, rendered: 0, failed: 1 }); const j = readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!; expect(j.entries['One.docx']!.reason).toMatch(re);
    expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy', 'One.docx.pdf'))).toBe(false); expect((await lib(w).search('zqone2x')).hits[0]!.cite).toBe('One.docx');   // the Word file is found as before
  });
  it('the temporary folders of a conversion are removed, and the library folder is never written to', async () => {
    // a private TMPDIR for this test: other test files running in parallel (the release script runs the whole suite at once) make librarian-pdf-* folders of their own in the shared one
    const priv = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'phase-tmp-')); const oldTmp = process.env.TMPDIR; process.env.TMPDIR = priv;
    try {
    const w = world({ docs: { 'One.docx': docOf('tmp', 5) } }); const before = fs.readdirSync(path.dirname(w.dir)); const ls = (): string[] => fs.readdirSync(w.dir).sort();
    const tmpNow = (): string[] => fs.readdirSync(path.dirname(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'x-')))).filter((n) => n.startsWith('librarian-pdf-') || n.startsWith('librarian-ver-'));
    const x0 = tmpNow().length; const files0 = ls(); await lib(w).refresh('policies'); expect(ls()).toEqual(files0); expect(tmpNow().length).toBeLessThanOrEqual(x0); void before;
    for (const c of w.fake.calls()) { expect(c.args).toEqual(expect.arrayContaining(['--headless', '--norestore', '--nologo', '--nodefault', '--nofirststartwizard', '--convert-to', 'pdf', '--outdir'])); expect(c.args.find((a) => a.startsWith('-env:UserInstallation=file://'))).toBeTruthy(); expect(c.args.at(-1)).toMatch(/document-1\.docx$/); expect(c.args.at(-1)).not.toContain(w.dir); }
    } finally { if (oldTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = oldTmp; }
  });
});

describe('the content-keyed cache', () => {
  it('the second index runs the converter zero times; a changed file runs it once; a removed file loses its copy', async () => {
    const w = world({ docs: { 'A.docx': docOf('ca', 8), 'B.docx': docOf('cb', 8), 'sub/C.docx': docOf('cc', 8) }, fake: { perPage: 4 } });
    const r1 = await lib(w).refresh('policies'); expect(r1.pdfCopy).toMatchObject({ words: 3, rendered: 3, converted: 3, batches: 1 }); expect(w.fake.calls().length).toBe(1); expect(w.fake.files()).toBe(3);   // one converter process for the three files
    const stamp = entryOf(w, 'A.docx').pdfStamp; const r2 = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(1); expect(r2.pdfCopy).toMatchObject({ rendered: 3, converted: 0, unchanged: 3 }); expect(entryOf(w, 'A.docx').pdfStamp).toBe(stamp);
    const copyOfA = path.join(w.store, 'policies', 'pdfcopy', 'A.docx.pdf'); const bytesBefore = fs.readFileSync(copyOfA);
    w.write('A.docx', docOf('ca', 12)); const r3 = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(2); expect(w.fake.files()).toBe(4); expect(r3.pdfCopy).toMatchObject({ converted: 1, unchanged: 2 });
    expect(fs.readFileSync(copyOfA).equals(bytesBefore)).toBe(false); expect(readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!.entries['A.docx']!.pages).toBe(3); const hit11 = (await lib(w).search('zqca11x')).hits[0]!; expect(hit11.loc!.pageSource).toBe('pdf-copy'); expect(hit11.loc!.pageEnd ?? hit11.loc!.page).toBe(3);   // (paragraph 11 is the last of 12 at 4 a page)
    const copyOfC = path.join(w.store, 'policies', 'pdfcopy', 'sub', 'C.docx.pdf'); expect(fs.existsSync(copyOfC)).toBe(true); w.remove('sub/C.docx'); fs.rmdirSync(path.join(w.dir, 'sub'));
    const r4 = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(2); expect(fs.existsSync(copyOfC)).toBe(false); expect(fs.existsSync(path.dirname(copyOfC))).toBe(false); expect(r4.pdfCopy).toMatchObject({ words: 2, rendered: 2 }); expect(Object.keys(readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!.entries).sort()).toEqual(['A.docx', 'B.docx']);
  });
  it('a file saved again with the same content (only its time changed) is not rendered again', async () => {
    const w = world({ docs: { 'A.docx': docOf('cd', 8) } }); await lib(w).refresh('policies'); const t = new Date(Date.now() + 60000); fs.utimesSync(w.file('A.docx'), t, t);
    const r = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(1); expect(r.pdfCopy).toMatchObject({ rendered: 1, converted: 0, unchanged: 1 }); expect(entryOf(w, 'A.docx').chunks.every((c) => c.loc!.pageSource === 'pdf-copy')).toBe(true);   // the new index entry was given its pages again, from the stored copy
  });
  it('a new converter version makes the copies again', async () => {
    const w = world({ docs: { 'A.docx': docOf('ce', 8) } }); await lib(w).refresh('policies'); resetSofficeVersions(); w.fake.set({ perPage: 4, version: 'LibreOffice 25.8.0.0 FAKE' });
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy).toMatchObject({ converted: 1 }); expect(w.fake.calls().length).toBe(2); expect(readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!.sofficeVersion).toBe('LibreOffice 25.8.0.0 FAKE');
  });
});

describe('a removed block, an absent converter, the pages modes', () => {
  it('without a block: no copy, no json, no stamp, and the Word page stays what it was; removing the block takes everything away again', async () => {
    const d: DocSpec = { paras: Array.from({ length: 12 }, (_, i) => marked('f', i)), lr: [6] };   // the Word file itself says: page 2 starts at paragraph 6
    const w = world({ docs: { 'W.docx': d }, block: false }); await lib(w).refresh('policies');
    const noBlock = JSON.stringify(readIndexFile(indexPath(w.store, 'policies'))!.files[w.file('W.docx')]!.chunks); expect(fs.existsSync(pdfCopyJsonPath(w.store, 'policies'))).toBe(false); expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy'))).toBe(false); expect(noBlock).not.toMatch(/pageSource|pdfStamp/); expect(w.fake.calls().length).toBe(0);
    const on = { ...w.cfg, pdfCopy: { soffice: w.fake.bin } }; const r = await lib(w, on).refresh('policies'); expect(r.pdfCopy!.rendered).toBe(1); expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy', 'W.docx.pdf'))).toBe(true);
    const off = await lib(w, w.cfg).refresh('policies'); expect(off.pdfCopy).toBeUndefined();
    expect(fs.existsSync(pdfCopyJsonPath(w.store, 'policies'))).toBe(false); expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy'))).toBe(false);
    const e = entryOf(w, 'W.docx'); expect(e.pdfStamp).toBeUndefined(); expect(JSON.stringify(e.chunks)).toBe(noBlock);   // byte for byte what it was before the block existed
  });
  it('a library with pdfCopy: false is left out of a top-level block, field by field overrides work, and the built-in docs never have one', async () => {
    const w = world({ docs: { 'W.docx': docOf('g', 8) } }); const r = await lib(w, w.with({ top: { soffice: w.fake.bin }, own: false })).refresh('policies'); expect(r.pdfCopy).toBeUndefined(); expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy'))).toBe(false); expect(w.fake.calls().length).toBe(0);
    const r2 = await lib(w, w.with({ top: { soffice: path.join(w.tmp, 'nowhere', 'soffice'), pages: 'fallback' }, own: { soffice: w.fake.bin } })).refresh('policies'); expect(r2.pdfCopy).toMatchObject({ rendered: 1, converter: 'present' }); expect(readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!.pages).toBe('fallback');
  });
  it('no converter: nothing is converted, nothing is written, the search is what it was, and the report says so', async () => {
    const d: DocSpec = { paras: Array.from({ length: 12 }, (_, i) => marked('h', i)), lr: [6] }; const w = world({ docs: { 'W.docx': d }, block: { soffice: '/nonexistent/soffice' } });
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy).toMatchObject({ words: 1, rendered: 0, converter: 'absent', absent: 1, failed: 0 });
    expect(fs.existsSync(pdfCopyJsonPath(w.store, 'policies'))).toBe(false); expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy'))).toBe(false); expect(w.fake.calls().length).toBe(0);
    const h = (await lib(w).search('zqh9x')).hits[0]!; expect(h.loc!.pageSource).toBeUndefined(); expect(h.loc!.page).toBe(2); expect(h.cite).toBe('W.docx › (p.2 approx.)'.replace(' › (p.2 approx.)', ' (p.2 approx.)'));   // the Word file's own page, as before
  });
  it('`prefer`: the copy wins over the page the Word file recorded; `fallback`: a file that recorded pages keeps them, a file that recorded none takes the copy\'s', async () => {
    const marks: DocSpec = { paras: Array.from({ length: 12 }, (_, i) => marked('p', i, 1)), lr: [2, 7] };   // the Word file says: page 2 starts at paragraph 2 and page 3 at paragraph 7; the copy has 4 paragraphs a page
    const bare: DocSpec = { paras: Array.from({ length: 12 }, (_, i) => marked('q', i, 1)) };   // a file that carries no layout marks at all: no page
    const w = world({ docs: { 'Marks.docx': marks, 'Bare.docx': bare }, fake: { perPage: 4 } }); const word = { ...w.cfg, pdfCopy: undefined as never };
    await lib(w, word).refresh('policies'); const wordPages = entryOf(w, 'Marks.docx').chunks.map((c) => c.loc!.page); expect(wordPages.every((p) => p !== undefined)).toBe(true); expect(entryOf(w, 'Bare.docx').chunks.every((c) => c.loc!.page === undefined)).toBe(true);
    const of = (name: string): Array<[number | undefined, string | undefined]> => entryOf(w, name).chunks.map((c) => [c.loc!.page, c.loc!.pageSource]);
    await lib(w).refresh('policies'); expect(of('Marks.docx').every(([, s]) => s === 'pdf-copy')).toBe(true); expect(of('Bare.docx').every(([p, s]) => s === 'pdf-copy' && p !== undefined)).toBe(true); expect(w.fake.files()).toBe(2);
    const fb = { ...w.cfg, pdfCopy: { soffice: w.fake.bin, pages: 'fallback' as const } }; const r = await lib(w, fb).refresh('policies'); expect(r.pdfCopy).toMatchObject({ converted: 0, unchanged: 2 }); expect(w.fake.files()).toBe(2);   // only the mapping is applied again, from the stored copies
    expect(of('Marks.docx').map(([p, s]) => [p, s])).toEqual(wordPages.map((p) => [p, 'word'])); expect(of('Bare.docx').every(([p, s]) => s === 'pdf-copy' && p !== undefined)).toBe(true);
    const back = await lib(w).refresh('policies'); expect(back.pdfCopy).toMatchObject({ converted: 0 }); expect(of('Marks.docx').every(([, s]) => s === 'pdf-copy')).toBe(true);   // and `prefer` again
  });
  it('a Word type the block does not name is not rendered', async () => {
    const w = world({ docs: { 'A.docx': docOf('i', 5) }, block: { soffice: '/x' } }); w.cfg.pdfCopy = { soffice: w.fake.bin, extensions: ['.docm'] }; const r = await lib(w).refresh('policies'); expect(r.pdfCopy).toMatchObject({ words: 0, rendered: 0 }); expect(w.fake.calls().length).toBe(0);
  });
});

describe('the store folder is not part of a library', () => {
  it('a store inside the library folder (with .pdf files read) never lists, extracts or indexes the copies: no twin hit', async () => {
    const w = world({ docs: { 'Policy.docx': docOf('j', 8) } }); const inner = path.join(w.dir, '.librarian-store'); w.cfg.storeDir = inner; w.cfg.corpora = [{ ...w.corpus, extensions: ['.md', '.docx', '.pdf'] }];
    const L = lib(w); await L.refresh('policies'); await L.refresh('policies'); expect(fs.existsSync(path.join(inner, 'policies', 'pdfcopy', 'Policy.docx.pdf'))).toBe(true);
    const hits = (await L.search('Marker', { k: 20 })).hits; expect(hits.length).toBeGreaterThan(0); expect(hits.every((h) => h.rel === 'Policy.docx')).toBe(true); expect(w.fake.calls().length).toBe(1);
  });
});
