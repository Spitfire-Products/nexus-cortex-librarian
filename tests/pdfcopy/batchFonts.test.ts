// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The converter in BATCHES (one process per chunk of at most 25 files, a failed chunk tried file by file), the environment it runs in (what is kept, what is stripped, the `fontconfig` setting), a private profile per process (two runs at once never share one),
// and the FONT REPORT (a font a document names that has no metric-compatible face here is listed with the number of documents; no fc-match = said so; installing the fonts renders the documents again). All with the fake soffice and the fake fc-match.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, type Librarian } from '../../src/index.js';
import { formatDoctor } from '../../src/doctor.js';
import { resetCaches } from '../../src/store.js';
import { resetSofficeVersions, converterEnv } from '../../src/pdfCopyConvert.js';
import { fontNamesOfDocx, resetFontCache, pdfFontNames, embeddedStandsFor } from '../../src/pdfCopyFonts.js';
import { formatPdfCopySummary } from '../../src/pdfCopyPhase.js';
import { docxFixture } from '../extract/helpers.js';
import { makePdfWorld, marked, type DocSpec, type PdfWorld } from './world.js';

const worlds: PdfWorld[] = [];
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); resetCaches(); resetSofficeVersions(); resetFontCache(); });
const world = (...a: Parameters<typeof makePdfWorld>): PdfWorld => { const w = makePdfWorld(...a); worlds.push(w); return w; };
const lib = (w: PdfWorld, cfg = w.cfg): Librarian => createLibrarian({ env: w.env, cwd: w.tmp, config: cfg });
const small = (tag: string, fonts?: string[]): DocSpec => ({ paras: Array.from({ length: 4 }, (_, i) => marked(tag, i, 1)), ...(fonts ? { fonts } : {}) });

describe('batches', () => {
  it('30 changed files go through 2 converter processes (25 + 5); nothing is converted twice', async () => {
    const docs: Record<string, DocSpec> = {}; for (let i = 0; i < 30; i++) docs[`D${String(i).padStart(2, '0')}.docx`] = small(`b${i}x`);
    const w = world({ docs }); const r = await lib(w).refresh('policies');
    expect(r.pdfCopy).toMatchObject({ words: 30, rendered: 30, converted: 30, failed: 0, batches: 2 }); expect(w.fake.calls().map((c) => c.inputs)).toEqual([25, 5]); expect(w.fake.files()).toBe(30);
    const again = await lib(w).refresh('policies'); expect(again.pdfCopy).toMatchObject({ unchanged: 30, converted: 0, batches: 0 }); expect(w.fake.calls().length).toBe(2);
  });
  it('a batch that fails as a whole is tried file by file: every good file is rendered, the bad one is the only failure', async () => {
    const w = world({ docs: { 'A.docx': small('ba'), 'B.docx': small('bb'), 'C.docx': small('bc') }, fake: { perPage: 2, batchFail: true, failWhen: 'zqbb0x' } });
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy).toMatchObject({ words: 3, rendered: 2, failed: 1, converted: 2 }); expect(w.fake.calls().map((c) => c.inputs)).toEqual([3, 1, 1, 1]);
    expect((await lib(w).documents('policies')).map((d) => [d.rel, d.pdfCopy?.status])).toEqual([['A.docx', 'ok'], ['B.docx', 'failed'], ['C.docx', 'ok']]);
  });
  it('a batch that ends well but leaves a file without a PDF: only that file is tried alone', async () => {
    const w = world({ docs: { 'A.docx': small('ca'), 'B.docx': small('cb'), 'C.docx': small('cc') }, fake: { perPage: 2, failWhen: 'zqcb0x' } });
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy).toMatchObject({ rendered: 2, failed: 1 }); expect(w.fake.calls().map((c) => c.inputs)).toEqual([3, 1]);
  });
  it('a batch that never ends is stopped after the per-file limit summed over its files, then each file is tried alone; all of it ends, nothing is left running', async () => {
    const w = world({ docs: { 'A.docx': small('da'), 'B.docx': small('db') }, fake: { mode: 'hang' } }); w.cfg.pdfCopy = { soffice: w.fake.bin, timeoutSec: 1 };
    const t0 = Date.now(); const r = await lib(w).refresh('policies'); expect(Date.now() - t0).toBeLessThan(30000); expect(r.pdfCopy).toMatchObject({ failed: 2, rendered: 0 }); expect(w.fake.calls().map((c) => c.inputs)).toEqual([2, 1, 1]);
    await new Promise((res) => setTimeout(res, 300)); for (const pid of w.fake.pids()) expect(() => process.kill(pid, 0)).toThrow();
  });
});

describe('the converter\'s environment and profile', () => {
  it('keeps PATH, HOME, LANG, FONTCONFIG_FILE and the rest; strips proxy variables and secret-looking names', () => {
    const e = converterEnv({ PATH: '/p', HOME: '/h', LANG: 'xx', TMPDIR: '/t', FONTCONFIG_FILE: '/f', FONTCONFIG_PATH: '/fp', KEEP_ME: '1', HTTP_PROXY: 'x', https_proxy: 'x', NO_PROXY: 'x', MY_API_KEY: 'k', GITHUB_TOKEN: 't', DB_PASSWORD: 'p', SSH_AUTH_SOCK: 's', MY_SECRET: 's' } as NodeJS.ProcessEnv);
    expect(Object.keys(e).sort()).toEqual(['FONTCONFIG_FILE', 'FONTCONFIG_PATH', 'HOME', 'KEEP_ME', 'LANG', 'PATH', 'TMPDIR']);
    expect(converterEnv({ PATH: '/p', FONTCONFIG_FILE: '/old' } as NodeJS.ProcessEnv, '/new/fonts.conf')['FONTCONFIG_FILE']).toBe('/new/fonts.conf');
  });
  it('the converter and the font check run with that environment; `fontconfig` sets FONTCONFIG_FILE for both', async () => {
    const w = world({ docs: { 'A.docx': small('ea', ['Calibri']) } }); const env = { ...w.env, HTTP_PROXY: 'http://proxy.invalid:3128', FAKE_API_TOKEN: 'abc', MY_SECRET: 'xyz', KEEP_ME: '1', LANG: 'xx_XX.UTF-8', FONTCONFIG_FILE: path.join(w.tmp, 'from-env.conf') } as NodeJS.ProcessEnv;
    await createLibrarian({ env, cwd: w.tmp, config: w.cfg }).refresh('policies'); const c = w.fake.calls()[0]!.env;
    expect(c).toMatchObject({ HTTP_PROXY: null, TOKEN: null, SECRETISH: null, KEEP: '1', LANG: 'xx_XX.UTF-8', HOME: w.home, FONTCONFIG_FILE: path.join(w.tmp, 'from-env.conf') }); expect(w.fc!.calls().every((x) => x.FONTCONFIG_FILE === path.join(w.tmp, 'from-env.conf'))).toBe(true); expect(w.fc!.calls().length).toBeGreaterThan(0);
    const conf = path.join(w.tmp, 'fonts.conf'); fs.writeFileSync(conf, '<fontconfig/>'); const cfg = { ...w.cfg, pdfCopy: { soffice: w.fake.bin, fontconfig: conf } };
    await (await import('../../src/setup.js')).refreshCorpus('policies', { env, config: cfg, force: true }); const last = w.fake.calls().at(-1)!.env; expect(last['FONTCONFIG_FILE']).toBe(conf); expect(w.fc!.calls().at(-1)!.FONTCONFIG_FILE).toBe(conf);
    w.fake.set({ perPage: 4 }); const d = await createLibrarian({ env, cwd: w.tmp, config: cfg }).doctor('policies'); expect(d.corpora[0]!.pdfCopy!.fontconfig).toBe(conf); expect(w.fc!.calls().at(-1)!.FONTCONFIG_FILE).toBe(conf);
  });
  it('a fontconfig file that does not exist is named, not fatal', async () => {
    const w = world({ docs: { 'A.docx': small('fa') } }); const cfg = { ...w.cfg, pdfCopy: { soffice: w.fake.bin, fontconfig: path.join(w.tmp, 'nowhere', 'fonts.conf') } }; const r = await lib(w, cfg).refresh('policies');
    expect(r.pdfCopy!.rendered).toBe(1); expect(r.pdfCopy!.problems!.join(' ')).toMatch(/fontconfig.*fonts\.conf was not found/);
  });
  it('every converter process gets a profile folder of its own: two refreshes at once share none', async () => {
    const w = world({ docs: { 'A.docx': small('ga'), 'B.docx': small('gb') }, fake: { perPage: 4, delayMs: 500 } }); const other = path.join(w.tmp, 'docs', 'other'); fs.mkdirSync(other, { recursive: true });
    const { docxOf } = await import('./world.js'); fs.writeFileSync(path.join(other, 'C.docx'), docxOf(small('gc'))); fs.writeFileSync(path.join(other, 'D.docx'), docxOf(small('gd')));
    const cfg = { ...w.cfg, corpora: [...w.cfg.corpora, { ...w.corpus, id: 'other', paths: [other], root: other }] }; const L = lib(w, cfg);
    const t0 = Date.now(); await Promise.all([L.refresh('policies'), L.refresh('other')]); const profiles = w.fake.calls().map((c) => c.args.find((a) => a.startsWith('-env:UserInstallation=file://'))!);
    expect(w.fake.calls().length).toBe(2); expect(profiles.every(Boolean)).toBe(true); expect(new Set(profiles).size).toBe(2); expect(Date.now() - t0).toBeLessThan(15000);
    for (const p of profiles) expect(fs.existsSync(p.replace('-env:UserInstallation=file://', ''))).toBe(false);   // removed afterwards
  });
});

describe('the font report', () => {
  const fonts = (): Record<string, DocSpec> => ({ 'A.docx': small('ha', ['Calibri', 'Arial', 'Symbol']), 'B.docx': small('hb', ['Calibri', 'Cambria', 'Garamond']) });
  it('lists the named fonts that have no metric-compatible face here, with the number of documents; the summary, doctor and the JSON say it', async () => {
    const w = world({ docs: fonts(), fcMap: { Calibri: 'DejaVu Sans', Arial: 'Liberation Sans', Cambria: 'Caladea', Garamond: 'Garamond' } });
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy!.fonts).toEqual({ state: 'unresolved', checked: 4, unresolved: [{ name: 'Calibri', documents: 2, resolvedTo: 'DejaVu Sans' }] });   // (Symbol is never listed; Garamond is installed as itself)
    const line = 'pdf copies: fonts: 1 named font has no metric-compatible face here (Calibri x2): page numbers may differ from Word'; const L = lib(w);
    const sum = await (await import('../../src/setup.js')).refreshCorpus('policies', { env: w.env, config: w.cfg }); expect(formatPdfCopySummary(sum[0]!.pdfCopy!)).toContain(line);
    const d = await L.doctor('policies'); expect(formatDoctor(d)).toContain(line); expect(d.corpora[0]!.pdfCopy!.fonts).toMatchObject({ state: 'unresolved', unresolved: [{ name: 'Calibri', documents: 2 }] });
    expect(JSON.parse(JSON.stringify(d)).corpora[0].pdfCopy.fonts.checked).toBe(4);
  });
  it('two unresolved fonts are listed most documents first; all resolved: the summary is quiet and doctor says so', async () => {
    const w = world({ docs: fonts(), fcMap: { Calibri: 'DejaVu Sans', Arial: 'Liberation Sans', Cambria: 'DejaVu Serif', Garamond: 'Garamond' } }); const r = await lib(w).refresh('policies');
    expect(r.pdfCopy!.fonts!.unresolved.map((u) => `${u.name} x${u.documents}`)).toEqual(['Calibri x2', 'Cambria x1']); expect(formatDoctor(await lib(w).doctor('policies'))).toContain('pdf copies: fonts: 2 named fonts have no metric-compatible face here (Calibri x2, Cambria x1)');
    w.fc!.set({ Calibri: 'Carlito', Arial: 'Liberation Sans', Cambria: 'Caladea', Garamond: 'Garamond' }); resetFontCache();
    const fixed = await lib(w).refresh('policies'); expect(fixed.pdfCopy).toMatchObject({ converted: 2, unchanged: 0 });   // installing the fonts rendered both documents again (what they resolve to is part of the key)
    expect(fixed.pdfCopy!.fonts).toEqual({ state: 'ok', checked: 4, unresolved: [] }); expect(formatPdfCopySummary((await (await import('../../src/setup.js')).refreshCorpus('policies', { env: w.env, config: w.cfg }))[0]!.pdfCopy!)).not.toMatch(/fonts:/); expect(w.fake.files()).toBe(4);
    expect(formatDoctor(await lib(w).doctor('policies'))).toContain('pdf copies: fonts: all 4 named fonts have a metric-compatible face here');
  });
  it('no fc-match on the machine: "font check not possible (fc-match not found)", nothing else changes', async () => {
    const w = world({ docs: fonts(), fc: false }); const r = await lib(w).refresh('policies'); expect(r.pdfCopy).toMatchObject({ rendered: 2, fonts: { state: 'unavailable', reason: 'fc-match not found' } });
    expect(formatDoctor(await lib(w).doctor('policies'))).toContain('pdf copies: font check not possible (fc-match not found)'); expect(formatPdfCopySummary((await (await import('../../src/setup.js')).refreshCorpus('policies', { env: w.env, config: w.cfg }))[0]!.pdfCopy!)).toContain('font check not possible (fc-match not found)');
  });
  it('a library whose documents name no fonts has no font line at all', async () => {
    const w = world({ docs: { 'A.docx': small('ia') } }); const r = await lib(w).refresh('policies'); expect(r.pdfCopy!.fonts).toBeUndefined(); expect(formatDoctor(await lib(w).doctor('policies'))).not.toMatch(/fonts:|font check/);
  });
});

describe('reading font names', () => {
  it('from the font table, the styles, the runs of the body and the theme; symbol fonts left out; garbage gives none', () => {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
    const bytes = docxFixture({ body: '<w:p><w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/></w:rPr><w:t>x</w:t></w:r></w:p>', extra: {
      'word/fontTable.xml': `<w:fonts ${W}><w:font w:name="Calibri"/><w:font w:name="Wingdings"/><w:font w:name="Symbol"/><w:font w:name="Fish &amp; Chips"/></w:fonts>`,
      'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="MS Mincho"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
      'word/theme/theme1.xml': `<a:theme ${W}><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Cambria"/></a:majorFont><a:minorFont><a:latin typeface="Times New Roman"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>` } });
    expect(fontNamesOfDocx(bytes)).toEqual(['Arial', 'Calibri', 'Cambria', 'Courier New', 'Fish & Chips', 'Times New Roman']); expect(fontNamesOfDocx(new Uint8Array([1, 2, 3]))).toEqual([]);
  });
  it('the fonts a PDF embeds (subset prefix removed), and whether they stand for the font asked', () => {
    const pdf = new TextEncoder().encode('<< /Type /Font /BaseFont /ABCDEF+Carlito-Regular >> << /BaseFont /GHIJKL+LiberationSans >> << /BaseFont /XYZABC+DejaVuSans >> << /BaseFont /TimesNewRomanPSMT >>');
    const names = pdfFontNames(pdf); expect(names).toEqual(['Carlito-Regular', 'LiberationSans', 'DejaVuSans', 'TimesNewRomanPSMT']);
    expect(embeddedStandsFor('Calibri', names)).toBe(true); expect(embeddedStandsFor('Arial', names)).toBe(true); expect(embeddedStandsFor('Times New Roman', names)).toBe(true); expect(embeddedStandsFor('Cambria', names)).toBe(false); expect(embeddedStandsFor('Calibri', ['DejaVuSans'])).toBe(false);
  });
});
