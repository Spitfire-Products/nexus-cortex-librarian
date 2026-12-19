// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// End to end over a generated folder: .docx, .xlsx, 2-page .pdf and .md, each with a planted token. A search never extracts; the extraction phase does; then every token is found with the right citation.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describePlan, formatAnswer, openLibrary } from '../../src/library.js';
import { runReadOp } from '../../src/ops.js';
import { extractCorpus, mirrorPathFor, type ExtractProgress } from '../../src/extractPhase.js';
import { resetCaches } from '../../src/store.js';
import { doctorReport, formatDoctor } from '../../src/doctor.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { docxFixture, ole2Fixture, pdfFixture, wp, xlsxFixture } from './helpers.js';

let tmp: string; let docs: string; let store: string; let env: NodeJS.ProcessEnv;
const corpus = () => ({ id: 'plant', title: 'Plant', paths: [docs], root: docs, extensions: ['.md', '.docx', '.xlsx', '.pdf', '.csv'], semantic: false, minMass: 0.35 });
const cfg = () => ({ corpora: [corpus()], storeDir: store });
const lib = () => openLibrary(cfg(), env);
const put = (name: string, data: Uint8Array | string) => fs.writeFileSync(path.join(docs, name), data);

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-e2e-'))); docs = path.join(tmp, 'docs'); store = path.join(tmp, 'store'); fs.mkdirSync(docs);
  env = { HOME: tmp, SGREP: path.join(tmp, 'no-sgrep') } as NodeJS.ProcessEnv;
  put('Quality Manual.pdf', pdfFixture([{ lines: Array.from({ length: 24 }, (_, i) => ({ text: `Line ${i} of the Quality Manual first page about scope and purpose of the whole system.`, y: 740 - i * 14 })) }, { lines: [{ text: 'Second page describes the ZQPDFTOKEN escalation procedure for nonconforming product', y: 700 }] }]));
  put('Work Instruction 14.docx', docxFixture({ body: wp('4 Calibration', { style: 'Heading1' }) + wp('Intro to calibration for every shop gauge in use.') + wp('4.2 Gauges', { style: 'Heading2' }) + wp('Pin gauges follow the ZQDOCXTOKEN twelve month interval.') }));
  put('Parts List.xlsx', xlsxFixture([{ name: 'Parts', rows: [['Part', 'Bin'], ['ZQXLSXTOKEN', 'A1'], ['P-200', 'B2']] }]));
  put('notes.md', '# Shop notes\n\nThe ZQMDTOKEN reminder is printed on the board by the door.\n');
  put('locked.docx', ole2Fixture(true)); put('broken.pdf', '%PDF-1.4\ntruncated garbage');
  put('Blank Page.pdf', pdfFixture([{ lines: [{ text: 'Page one of the blank page file has plenty of readable words', y: 700 }] }, { lines: [] }]));
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('search before index', () => {
  it('answers from the text files, extracts nothing, and says how many files wait for index', () => {
    resetCaches(); const l = lib();
    expect(l.search('ZQMDTOKEN reminder', { corpus: 'plant' }).map((h) => h.rel)).toEqual(['notes.md']);
    expect(l.search('ZQPDFTOKEN escalation', { corpus: 'plant' })).toEqual([]);
    const plan = l.plan({ corpus: 'plant' }); const pend = l.pending(plan);
    expect(pend).toEqual([{ corpus: 'plant', pending: 6, total: 6 }]);
    const text = describePlan(plan, 'cli', null, pend).join('\n'); expect(text).toContain('6 of 6 document files in plant are not extracted yet'); expect(text).toContain('nexus-librarian index plant');
    expect(describePlan(plan, 'tool', null, pend).join('\n')).toContain('corpus_refresh');
    expect(fs.existsSync(path.join(store, 'plant', 'mirror'))).toBe(false); expect(fs.existsSync(path.join(store, 'plant', 'extract'))).toBe(false);   // a search never extracts
  });
});

describe('after the extraction phase', () => {
  let events: ExtractProgress[];
  it('extracts every readable file, records protected and corrupt ones with their reason, and keeps going', async () => {
    events = []; const s = await extractCorpus(corpus(), store, { onProgress: (p) => events.push(p) });
    expect(s.total).toBe(6); expect(s.processed).toBe(6); expect(s.byStatus).toMatchObject({ ok: 3, partial: 1, protected: 1, 'failed:corrupt': 1 });
    expect(events.map((e) => e.done)).toEqual([1, 2, 3, 4, 5, 6]); expect(events.find((e) => e.rel === 'locked.docx')!.status).toBe('protected'); expect(events.find((e) => e.rel === 'broken.pdf')!.status).toBe('failed:corrupt');
    const idx = JSON.parse(fs.readFileSync(path.join(store, 'plant', 'index.json'), 'utf8')); expect(idx.version).toBe(2);
    const e = idx.files[path.join(docs, 'Quality Manual.pdf')]; expect(e.extractor).toEqual({ id: 'pdf-pdfjs', version: '2' }); expect(e.hash).toMatch(/^[0-9a-f]{64}$/); expect(e.status).toBe('ok');
    expect(idx.files[path.join(docs, 'locked.docx')].reason).toMatch(/password/i);
  });
  it('finds each planted token in the right file with the right citation', () => {
    resetCaches(); const l = lib();
    const top = (q: string) => l.search(q, { corpus: 'plant' })[0]!;
    const pdf = top('ZQPDFTOKEN escalation procedure'); expect(pdf.rel).toBe('Quality Manual.pdf'); expect(pdf.cite).toBe('Quality Manual.pdf, p.2'); expect(pdf.file).toBe(path.join(docs, 'Quality Manual.pdf')); expect(pdf.loc).toMatchObject({ page: 2, src: path.join(docs, 'Quality Manual.pdf') });
    const docx = top('ZQDOCXTOKEN twelve month interval'); expect(docx.rel).toBe('Work Instruction 14.docx'); expect(docx.cite).toBe('Work Instruction 14.docx › 4 Calibration › 4.2 Gauges');
    const xlsx = top('ZQXLSXTOKEN'); expect(xlsx.rel).toBe('Parts List.xlsx'); expect(xlsx.cite).toMatch(/^Parts List\.xlsx › Parts!A\d+:B\d+$/);
    const md = top('ZQMDTOKEN reminder'); expect(md.rel).toBe('notes.md'); expect(md.cite).toBeUndefined(); expect(md.loc).toBeUndefined();   // text passages keep the old form
    expect(pdf.text).not.toContain('<!--');
  });
  it('the MCP/CLI shapes carry loc, cite and open for documents and only the old keys for text', async () => {
    resetCaches(); const l = lib();
    const r = await runReadOp(l, 'search', { query: 'ZQPDFTOKEN escalation', corpus: 'plant' }) as { hits: Array<Record<string, any>>; note?: string };
    expect(r.hits[0]).toMatchObject({ file: 'Quality Manual.pdf', cite: 'Quality Manual.pdf, p.2', loc: { page: 2 }, open: { path: path.join(docs, 'Quality Manual.pdf'), page: 2 } }); expect(r.hits[0]!.open.hint).toContain('page 2'); expect(r.note ?? '').not.toContain('not extracted');
    const t = await runReadOp(l, 'search', { query: 'ZQMDTOKEN reminder', corpus: 'plant' }) as { hits: Array<Record<string, any>> };
    expect(Object.keys(t.hits[0]!).sort()).toEqual(['corpus', 'file', 'heading', 'lines', 'n', 'passage', 'score']);
    const a = await l.ask('what is the ZQPDFTOKEN escalation procedure', { corpus: 'plant' });
    expect(a.answer.sources[0]).toMatchObject({ cite: 'Quality Manual.pdf, p.2', loc: { page: 2 } }); expect(formatAnswer(a.answer)).toContain('[1] Quality Manual.pdf, p.2');
  });
  it('writes the mirror copies private (files 0600, folders 0700) and chunks point at them', () => {
    const m = mirrorPathFor(corpus(), store, path.join(docs, 'Quality Manual.pdf')); expect(m).toBe(path.join(store, 'plant', 'mirror', 'Quality Manual.pdf.md'));
    expect(fs.statSync(m).mode & 0o777).toBe(0o600); expect(fs.statSync(path.dirname(m)).mode & 0o777).toBe(0o700); expect(fs.readFileSync(m, 'utf8')).toContain('ZQPDFTOKEN');
    expect(fs.existsSync(path.join(store, 'plant', 'mirror', 'locked.docx.md'))).toBe(false);   // nothing was extracted from the protected / corrupt files
  });
  it('is resumable: a second run reads nothing; a changed file is pending and its old text is no longer searched', async () => {
    const s = await extractCorpus(corpus(), store); expect(s.processed).toBe(0); expect(s.unchanged).toBe(6);
    const f = path.join(docs, 'Work Instruction 14.docx'); put('Work Instruction 14.docx', docxFixture({ body: wp('Replaced', { style: 'Heading1' }) + wp('A ZQNEWTOKEN paragraph replaces the old content here.') }));
    const t = new Date(Date.now() + 5000); fs.utimesSync(f, t, t);
    resetCaches(); const l = lib(); expect(l.pending(l.plan({ corpus: 'plant' }))).toEqual([{ corpus: 'plant', pending: 1, total: 6 }]);
    expect(l.search('ZQDOCXTOKEN twelve month', { corpus: 'plant' }).map((h) => h.rel)).not.toContain('Work Instruction 14.docx');   // stale text is not served
    const again = await extractCorpus(corpus(), store); expect(again.processed).toBe(1); resetCaches();
    expect(lib().search('ZQNEWTOKEN replaces', { corpus: 'plant' })[0]!.rel).toBe('Work Instruction 14.docx');
  });
});

describe('status and doctor', () => {
  it('count extracted, failed (by status), protected and unindexed pages, and never read as complete', () => {
    resetCaches(); const c = cfg(); const st = libraryStatus(docs, { env, builtinDir: null }, c); const x = st.libraries[0]!.extraction!;
    const pdf = x.formats.find((f) => f.ext === '.pdf')!; const dx = x.formats.find((f) => f.ext === '.docx')!;
    expect(pdf).toMatchObject({ files: 3, extracted: 2, partial: 1, pagesNoText: 1 }); expect(pdf.failed).toEqual({ 'failed:corrupt': 1 }); expect(dx).toMatchObject({ files: 2, extracted: 1, protected: 1 });
    expect(x.unindexedPages).toBe(1); expect(x.complete).toBe(false);
    const text = formatStatus(st); expect(text).toContain('unindexed pages: 1 (no text layer; a scanned page is read only when a "vision" block is on'); expect(text).toContain('failed:corrupt'); expect(text).toContain('password-protected'); expect(text).toContain('coverage is NOT complete');
    const d = doctorReport(c, { env, all: true, cwd: docs }); expect(d.corpora[0]!.extraction!.unindexedPages).toBe(1);
    expect(formatDoctor(d)).toContain('unindexed pages: 1'); expect(formatDoctor(d)).toContain('coverage is NOT complete');
  });
});
