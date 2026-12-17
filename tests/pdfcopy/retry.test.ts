// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A failed conversion does not stick: every `index` / `refresh` tries the failed files again (only they go back through the converter), counting `attempts` and `lastAttempt` in `pdfcopy.json`; after 3 failed attempts the entry is left alone (the converter is NOT run for it)
// until the file changes or `index --force`; a Word file that is certainly unreadable is recorded once and never tried. Fake soffice; the run counts are the converter processes the fake saw.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, type Librarian } from '../../src/index.js';
import { formatDoctor } from '../../src/doctor.js';
import { refreshCorpus } from '../../src/setup.js';
import { resetCaches, readIndexFile, indexPath } from '../../src/store.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { resetFontCache } from '../../src/pdfCopyFonts.js';
import { MAX_ATTEMPTS, wordFileProblem, formatPdfCopySummary } from '../../src/pdfCopyPhase.js';
import { pdfCopyJsonPath, readPdfCopyFile } from '../../src/pdfCopyStore.js';
import { docxFixture, zipOf } from '../extract/helpers.js';
import { makePdfWorld, marked, docxOf, type DocSpec, type PdfWorld } from './world.js';

const worlds: PdfWorld[] = [];
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); resetCaches(); resetSofficeVersions(); resetFontCache(); });
const world = (...a: Parameters<typeof makePdfWorld>): PdfWorld => { const w = makePdfWorld(...a); worlds.push(w); return w; };
const lib = (w: PdfWorld, cfg = w.cfg): Librarian => createLibrarian({ env: w.env, cwd: w.tmp, config: cfg });
const doc = (tag: string, n = 6): DocSpec => ({ paras: Array.from({ length: n }, (_, i) => marked(tag, i, 1)) });
const entries = (w: PdfWorld) => readPdfCopyFile(pdfCopyJsonPath(w.store, 'policies'), 'policies')!.entries;

describe('a failed conversion is tried again', () => {
  it('fails once, succeeds on the next index: the copy appears, the passages get their pages, the attempt count is gone', async () => {
    const w = world({ docs: { 'A.docx': doc('ra') }, fake: { mode: 'exit1' } });
    const r1 = await lib(w).refresh('policies'); expect(r1.pdfCopy).toMatchObject({ rendered: 0, failed: 1, gaveUp: 0 }); expect(entries(w)['A.docx']).toMatchObject({ status: 'failed', attempts: 1 }); expect(entries(w)['A.docx']!.lastAttempt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/);
    expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy', 'A.docx.pdf'))).toBe(false); expect((await lib(w).search('zqra2x')).hits[0]!.loc!.pageSource).toBeUndefined();
    w.fake.set({ perPage: 4 }); const calls = w.fake.calls().length; const r2 = await lib(w).refresh('policies');
    expect(w.fake.calls().length).toBe(calls + 1); expect(r2.pdfCopy).toMatchObject({ rendered: 1, converted: 1, failed: 0, gaveUp: 0 });
    const e = entries(w)['A.docx']!; expect(e.status).toBe('ok'); expect(e).not.toHaveProperty('attempts'); expect(e).not.toHaveProperty('lastAttempt'); expect(e).not.toHaveProperty('reason');
    expect(fs.existsSync(path.join(w.store, 'policies', 'pdfcopy', 'A.docx.pdf'))).toBe(true); expect((await lib(w).search('zqra2x')).hits[0]!.loc).toMatchObject({ pageSource: 'pdf-copy' });
    const again = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(calls + 1); expect(again.pdfCopy).toMatchObject({ unchanged: 1, converted: 0 });   // rendered: zero converter runs
  });

  it('fails 3 times, then it is left alone: the converter is not run on the 4th index (zero calls), rendered files cost nothing either, doctor says it gave up', async () => {
    const w = world({ docs: { 'Bad.docx': doc('rb'), 'Good.docx': doc('rg') }, fake: { perPage: 3, failWhen: 'zqrb0x' } });
    const seen: number[] = []; for (let i = 1; i <= MAX_ATTEMPTS; i++) { const r = await lib(w).refresh('policies'); seen.push(entries(w)['Bad.docx']!.attempts!); expect(r.pdfCopy).toMatchObject({ rendered: 1, failed: 1, gaveUp: i === MAX_ATTEMPTS ? 1 : 0 }); }
    expect(seen).toEqual([1, 2, 3]); expect(w.fake.calls().map((c) => c.inputs)).toEqual([2, 1, 1, 1]);   // the batch and its one-by-one retry, then only the failed file, twice
    const settled = w.fake.calls().length; for (let i = 0; i < 2; i++) { const r = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(settled); expect(r.pdfCopy).toMatchObject({ rendered: 1, failed: 1, gaveUp: 1, converted: 0, unchanged: 2, batches: 0 }); }   // 4th and 5th index: zero converter calls
    expect(entries(w)['Bad.docx']).toMatchObject({ status: 'failed', attempts: 3 }); expect(entries(w)['Bad.docx']!.reason).toMatch(/exited with code 1/);
    const d = await lib(w).doctor('policies'); expect(formatDoctor(d)).toContain('pdf copies: 1 of 2 Word files rendered (1 failed (1 gave up after 3 attempts), 0 absent converter)'); expect(d.corpora[0]!.pdfCopy).toMatchObject({ failed: 1, gaveUp: 1, unreadable: 0 });
    w.fake.set({ perPage: 3 }); await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(settled);   // even a converter that works now is not asked: the entry waits for the file to change or `index --force`
    expect(formatPdfCopySummary((await refreshCorpus('policies', { env: w.env, config: w.cfg }))[0]!.pdfCopy!)).toContain('1 failed (1 gave up after 3 attempts or cannot be read)');
  });

  it('a changed file starts again from none', async () => {
    const w = world({ docs: { 'A.docx': doc('rc') }, fake: { mode: 'exit1' } }); for (let i = 0; i < 4; i++) await lib(w).refresh('policies'); const calls = w.fake.calls().length; expect(calls).toBe(3); expect(entries(w)['A.docx']!.attempts).toBe(3);
    w.fake.set({ perPage: 4 }); w.write('A.docx', doc('rc', 8)); const r = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(calls + 1); expect(r.pdfCopy).toMatchObject({ rendered: 1, failed: 0 }); expect(entries(w)['A.docx']).not.toHaveProperty('attempts');
  });

  it('index --force renders again and starts the count from none, also when it fails again', async () => {
    const w = world({ docs: { 'A.docx': doc('rd') }, fake: { mode: 'exit1' } }); for (let i = 0; i < 3; i++) await lib(w).refresh('policies'); const calls = w.fake.calls().length; expect(entries(w)['A.docx']!.attempts).toBe(3);
    const f1 = await refreshCorpus('policies', { env: w.env, config: w.cfg, force: true }); expect(w.fake.calls().length).toBe(calls + 1); expect(f1[0]!.pdfCopy).toMatchObject({ failed: 1, gaveUp: 0 }); expect(entries(w)['A.docx']!.attempts).toBe(1);   // the count restarted: 1, not 4
    const next = await lib(w).refresh('policies'); expect(w.fake.calls().length).toBe(calls + 2); expect(next.pdfCopy).toMatchObject({ gaveUp: 0 }); expect(entries(w)['A.docx']!.attempts).toBe(2);   // and it is tried again by the next ordinary index
    w.fake.set({ perPage: 4 }); const f2 = await refreshCorpus('policies', { env: w.env, config: w.cfg, force: true }); expect(f2[0]!.pdfCopy).toMatchObject({ rendered: 1, failed: 0, converted: 1 }); expect(entries(w)['A.docx']).not.toHaveProperty('attempts');
  });

  it('no converter: a failed entry is kept as it is and nothing is run or counted', async () => {
    const w = world({ docs: { 'A.docx': doc('re') }, fake: { mode: 'exit1' } }); await lib(w).refresh('policies'); const calls = w.fake.calls().length;
    const gone = { ...w.cfg, pdfCopy: { soffice: path.join(w.tmp, 'nowhere', 'soffice') } }; const r = await lib(w, gone).refresh('policies'); expect(w.fake.calls().length).toBe(calls); expect(r.pdfCopy).toMatchObject({ failed: 1, converter: 'absent' }); expect(entries(w)['A.docx']!.attempts).toBe(1);
  });
});

describe('a Word file that is certainly unreadable is never tried', () => {
  it('found before the converter is started: recorded once as permanent, no process, not counted down, doctor says so', async () => {
    const w = world({ docs: {}, block: { soffice: path.join('/nonexistent', 'soffice') } }); const f = w.write('P.docx', doc('rf')); const sec = 1_700_000_000; fs.utimesSync(f, sec, sec);
    await lib(w).refresh('policies');   // extracted; no converter yet, so no entry
    const size = fs.statSync(f).size; fs.writeFileSync(f, Buffer.alloc(size, 0x41)); fs.utimesSync(f, sec, sec);   // the same size and time, no longer a zip package (the index still holds the extraction of the real file)
    expect(readIndexFile(indexPath(w.store, 'policies'))!.files[f]!.status).toBe('ok');
    const r = await lib(w, { ...w.cfg, pdfCopy: { soffice: w.fake.bin } }).refresh('policies'); expect(w.fake.calls().length).toBe(0);
    expect(r.pdfCopy).toMatchObject({ words: 1, rendered: 0, failed: 1, gaveUp: 1 }); expect(entries(w)['P.docx']).toMatchObject({ status: 'failed', permanent: true, attempts: 1 }); expect(entries(w)['P.docx']!.reason).toMatch(/not a zip package/);
    await lib(w, { ...w.cfg, pdfCopy: { soffice: w.fake.bin } }).refresh('policies'); expect(w.fake.calls().length).toBe(0); expect(entries(w)['P.docx']!.attempts).toBe(1);
    const d = await lib(w, { ...w.cfg, pdfCopy: { soffice: w.fake.bin } }).doctor('policies'); expect(formatDoctor(d)).toContain('(1 not retried: the Word file cannot be read)'); expect(d.corpora[0]!.pdfCopy).toMatchObject({ failed: 1, unreadable: 1, gaveUp: 0 });
  });
  it('wordFileProblem: a real package passes; bytes that are not a zip, a zip with no document part and a damaged zip are named', () => {
    expect(wordFileProblem(docxFixture({ body: '<w:p/>' }))).toBeUndefined(); expect(wordFileProblem(docxOf(doc('rg')))).toBeUndefined();
    expect(wordFileProblem(new TextEncoder().encode('hello'))).toMatch(/not a zip package/); expect(wordFileProblem(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toMatch(/not a zip package/); expect(wordFileProblem(new Uint8Array(0))).toMatch(/not a zip package/);
    expect(wordFileProblem(zipOf({ 'readme.txt': 'x' }))).toMatch(/no word\/document\.xml/); expect(wordFileProblem(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]))).toMatch(/corrupt Word file/);
  });
});
