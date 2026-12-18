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
import { createHash } from 'node:crypto';
import { resetSofficeVersions, converterEnv, sofficeVersion } from '../../src/pdfCopyConvert.js';
import { PDF_COPY_FORMAT_VERSION } from '../../src/pdfCopyConfig.js';
import { fontNamesOfDocx, fontSignature, FONT_RULE_VERSION, resetFontCache, pdfFontNames, embeddedStandsFor, formatFontReportLines, isResolved, METRIC_COMPATIBLE, NO_FREE_EQUIVALENT, type FontReport } from '../../src/pdfCopyFonts.js';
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
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy!.fonts).toEqual({ state: 'unresolved', checked: 4, unresolved: [{ name: 'Calibri', documents: 2, resolvedTo: 'DejaVu Sans' }], installable: [{ name: 'Calibri', documents: 2, resolvedTo: 'DejaVu Sans', equivalent: 'Carlito' }], noFreeEquivalent: [], notKnown: [] });   // (Symbol is never listed; Garamond is installed as itself)
    const line = 'pdf copies: fonts: 1 named font has no metric-compatible face here (Calibri x2): page numbers may differ from Word; install Carlito for Calibri'; const L = lib(w);
    const sum = await (await import('../../src/setup.js')).refreshCorpus('policies', { env: w.env, config: w.cfg }); expect(formatPdfCopySummary(sum[0]!.pdfCopy!)).toContain(line);
    const d = await L.doctor('policies'); expect(formatDoctor(d)).toContain(line); expect(d.corpora[0]!.pdfCopy!.fonts).toMatchObject({ state: 'unresolved', unresolved: [{ name: 'Calibri', documents: 2 }] });
    expect(JSON.parse(JSON.stringify(d)).corpora[0].pdfCopy.fonts.checked).toBe(4);
  });
  it('two unresolved fonts are listed most documents first; all resolved: the summary is quiet and doctor says so', async () => {
    const w = world({ docs: fonts(), fcMap: { Calibri: 'DejaVu Sans', Arial: 'Liberation Sans', Cambria: 'DejaVu Serif', Garamond: 'Garamond' } }); const r = await lib(w).refresh('policies');
    expect(r.pdfCopy!.fonts!.unresolved.map((u) => `${u.name} x${u.documents}`)).toEqual(['Calibri x2', 'Cambria x1']); expect(formatDoctor(await lib(w).doctor('policies'))).toContain('pdf copies: fonts: 2 named fonts have no metric-compatible face here (Calibri x2, Cambria x1): page numbers may differ from Word; install Carlito for Calibri, Caladea for Cambria');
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

describe('the font report counts only the fonts a document is set in', () => {
  it('a font table that lists MS Gothic, MS Mincho and Aptos, runs only in Aptos and Calibri: the report lists Aptos only (checked: 2)', async () => {
    const w = world({ docs: { 'A.docx': { ...small('ka', ['Aptos', 'Calibri']), unused: ['MS Gothic', 'MS Mincho'] } }, fcMap: { Calibri: 'Carlito' } });   // (every other name resolves to DejaVu Sans)
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy!.fonts).toMatchObject({ state: 'unresolved', checked: 2, unresolved: [{ name: 'Aptos', documents: 1, resolvedTo: 'DejaVu Sans' }], notKnown: [{ name: 'Aptos', documents: 1 }], installable: [], noFreeEquivalent: [] });
    expect(formatDoctor(await lib(w).doctor('policies'))).toContain('pdf copies: fonts: Aptos x1: not available here, and whether a free metric-compatible face exists is not known: page numbers may differ from Word');
    expect(w.fc!.calls().map((c) => (c as { name: string }).name).sort()).not.toContain('MS Gothic');   // (a font nobody uses is not even looked up)
  });
  it('a document with a Japanese run in MS Gothic lists MS Gothic', async () => {
    const jp = '<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="MS Gothic"/></w:rPr><w:t>\u65e5\u672c\u8a9e\u306e\u6587\u66f8</w:t></w:r></w:p>';
    const w = world({ docs: { 'A.docx': { ...small('kb', ['Calibri']), extraBody: jp } }, fcMap: { Calibri: 'Carlito' } });
    const r = await lib(w).refresh('policies'); expect(r.pdfCopy!.fonts).toMatchObject({ state: 'unresolved', checked: 2, unresolved: [{ name: 'MS Gothic', documents: 1, resolvedTo: 'DejaVu Sans' }] });
  });
  it('an index made under the older rule is read again: no re-render when nothing else changed, the unused names drop out of the report, the entry is marked', async () => {
    const w = world({ docs: { 'A.docx': { ...small('kc', ['Aptos', 'Calibri']), unused: ['MS Gothic', 'MS Mincho'] } }, fcMap: { Calibri: 'Carlito' } });
    const first = await lib(w).refresh('policies'); expect(first.pdfCopy).toMatchObject({ converted: 1, rendered: 1 });
    const jfile = path.join(w.store, 'policies', 'pdfcopy.json'); const doc = JSON.parse(fs.readFileSync(jfile, 'utf8')) as { entries: Record<string, { sha: string; key: string; fonts?: string[]; fontsRule?: number }> };
    const e = doc.entries['A.docx']!; expect(e.fontsRule).toBe(FONT_RULE_VERSION); expect(e.fonts).toEqual(['Aptos', 'Calibri']);
    // what the previous release stored: every name of the font table, no rule mark, and the key those names gave
    const cenv = converterEnv(w.env); const legacyNames = ['Aptos', 'Calibri', 'MS Gothic', 'MS Mincho'];
    const version = sofficeVersion(w.fake.bin, cenv); const legacyKey = createHash('sha256').update(`${e.sha}\0libreoffice\0${version ?? ''}\0${PDF_COPY_FORMAT_VERSION}\0${fontSignature(legacyNames, cenv)}`).digest('hex').slice(0, 32);
    const newKey = e.key; e.fonts = legacyNames; e.key = legacyKey; delete e.fontsRule; fs.writeFileSync(jfile, JSON.stringify(doc)); resetCaches(); resetFontCache();
    const calls = w.fake.calls().length; const again = await lib(w).refresh('policies');
    expect(again.pdfCopy).toMatchObject({ converted: 0, unchanged: 1, rendered: 1 }); expect(w.fake.calls().length).toBe(calls);   // the stored copy is still the one these fonts give
    expect(again.pdfCopy!.fonts).toMatchObject({ state: 'unresolved', checked: 2, unresolved: [{ name: 'Aptos', documents: 1, resolvedTo: 'DejaVu Sans' }] });
    const after = (JSON.parse(fs.readFileSync(jfile, 'utf8')) as typeof doc).entries['A.docx']!; expect(after).toMatchObject({ fonts: ['Aptos', 'Calibri'], fontsRule: FONT_RULE_VERSION, key: newKey });
    // the same legacy entry with a key that does not fit its names (the fonts changed since it was rendered): the file is rendered again
    after.fonts = legacyNames; after.key = 'stale'; delete after.fontsRule; fs.writeFileSync(jfile, JSON.stringify({ ...doc, entries: { 'A.docx': after } })); resetCaches(); resetFontCache();
    expect((await lib(w).refresh('policies')).pdfCopy).toMatchObject({ converted: 1, rendered: 1 });
  });
});

describe('the font report separates the fonts a server can fix from the ones nothing can fix', () => {
  const many = (tag: string, fonts: string[]): DocSpec => ({ paras: Array.from({ length: Math.max(4, fonts.length) }, (_, i) => marked(tag, i, 1)), fonts });
  const docs = (): Record<string, DocSpec> => ({
    'A.docx': many('ma', ['Calibri Light', 'Cambria Math', 'Arial Narrow']), 'B.docx': many('mb', ['Segoe UI', 'Segoe UI Symbol', 'Open Sans', 'Aptos']),
    'C.docx': many('mc', ['Tahoma']), 'D.docx': many('md', ['Tahoma']), 'E.docx': many('me', ['Tahoma']),
  });
  const fcMap = { 'Calibri Light': 'DejaVu Sans', 'Cambria Math': 'Caladea', 'Arial Narrow': 'DejaVu Sans Condensed', 'Open Sans': 'Open Sans' };   // (the rest resolves to DejaVu Sans)
  it('the table: Calibri Light and Cambria Math have the faces of Calibri and Cambria; Arial Narrow has Liberation Sans Narrow; Tahoma and Segoe UI have none', () => {
    expect(METRIC_COMPATIBLE['calibri light']).toEqual(['Carlito']); expect(METRIC_COMPATIBLE['cambria math']).toEqual(['Caladea']); expect(METRIC_COMPATIBLE['arial narrow']).toEqual(['Liberation Sans Narrow']);
    expect(isResolved('Calibri Light', ['Carlito'])).toBe(true); expect(isResolved('Cambria Math', ['Caladea'])).toBe(true); expect(isResolved('Arial Narrow', ['Liberation Sans Narrow'])).toBe(true); expect(isResolved('Calibri Light', ['DejaVu Sans'])).toBe(false);
    expect(isResolved('Tahoma', ['Verdana'])).toBe(false); expect(isResolved('Tahoma', ['DejaVu Sans'])).toBe(false); expect(isResolved('Tahoma', ['Tahoma'])).toBe(true); expect(isResolved('Segoe UI', ['Segoe UI'])).toBe(true);   // (installed as itself: nothing to report)
    for (const n of ['tahoma', 'segoe ui', 'segoe ui symbol']) { expect(NO_FREE_EQUIVALENT).toContain(n); expect(METRIC_COMPATIBLE[n]).toBeUndefined(); }
    for (const n of Object.keys(METRIC_COMPATIBLE)) expect(NO_FREE_EQUIVALENT).not.toContain(n);   // (a font is in one table or the other, never both)
  });
  it('refresh, doctor, the index summary and --json: three groups, each in its own words; installing is suggested only where a face exists', async () => {
    const w = world({ docs: docs(), fcMap }); const r = await lib(w).refresh('policies'); const f = r.pdfCopy!.fonts!;
    expect(f.state).toBe('unresolved'); expect(f.checked).toBe(8);   // (Calibri Light, Cambria Math, Arial Narrow, Segoe UI, Segoe UI Symbol, Open Sans, Aptos, Tahoma; Cambria Math resolves to Caladea and Open Sans is installed)
    expect(f.unresolved.map((u) => `${u.name} x${u.documents}`)).toEqual(['Tahoma x3', 'Aptos x1', 'Arial Narrow x1', 'Calibri Light x1', 'Segoe UI x1', 'Segoe UI Symbol x1']);
    expect(f.installable).toEqual([{ name: 'Arial Narrow', documents: 1, resolvedTo: 'DejaVu Sans Condensed', equivalent: 'Liberation Sans Narrow' }, { name: 'Calibri Light', documents: 1, resolvedTo: 'DejaVu Sans', equivalent: 'Carlito' }]);
    expect(f.noFreeEquivalent!.map((u) => `${u.name} x${u.documents}`)).toEqual(['Tahoma x3', 'Segoe UI x1', 'Segoe UI Symbol x1']); expect(f.notKnown!.map((u) => `${u.name} x${u.documents}`)).toEqual(['Aptos x1']);
    const doctor = formatDoctor(await lib(w).doctor('policies')); const lines = [
      'pdf copies: fonts: 2 named fonts have no metric-compatible face here (Arial Narrow x1, Calibri Light x1): page numbers may differ from Word; install Liberation Sans Narrow for Arial Narrow, Carlito for Calibri Light',
      'pdf copies: fonts: Tahoma x3, Segoe UI x1, Segoe UI Symbol x1: no free metric-compatible face exists: page numbers for these documents may differ from Word whatever fonts the server has',
      'pdf copies: fonts: Aptos x1: not available here, and whether a free metric-compatible face exists is not known: page numbers may differ from Word'];
    for (const l of lines) expect(doctor).toContain(l); expect(doctor.indexOf(lines[0]!)).toBeLessThan(doctor.indexOf(lines[1]!)); expect(doctor.indexOf(lines[1]!)).toBeLessThan(doctor.indexOf(lines[2]!));
    const install = doctor.split('\n').filter((l) => /pdf copies: fonts.*; install /.test(l)); expect(install.length).toBe(1); expect(install[0]).not.toMatch(/Tahoma|Segoe|Aptos/);   // (the install hint names only fonts that have a face)
    const sum = formatPdfCopySummary((await (await import('../../src/setup.js')).refreshCorpus('policies', { env: w.env, config: w.cfg }))[0]!.pdfCopy!); for (const l of lines) expect(sum).toContain('\n  ' + l);   // (one line each, indented under the library's line)
    const d = JSON.parse(JSON.stringify(await lib(w).doctor('policies'))).corpora[0].pdfCopy.fonts; expect(d).toMatchObject({ state: 'unresolved', installable: [{ name: 'Arial Narrow', equivalent: 'Liberation Sans Narrow' }, { name: 'Calibri Light', equivalent: 'Carlito' }], noFreeEquivalent: [{ name: 'Tahoma', documents: 3 }, { name: 'Segoe UI' }, { name: 'Segoe UI Symbol' }], notKnown: [{ name: 'Aptos' }] });
  });
  it('a font nobody knows (Open Sans) is resolved when it is installed and "not known" when it is not: no claim, no install hint', async () => {
    const w = world({ docs: { 'A.docx': many('na', ['Open Sans']) }, fcMap: { 'Open Sans': 'Open Sans' } }); expect((await lib(w).refresh('policies')).pdfCopy!.fonts).toEqual({ state: 'ok', checked: 1, unresolved: [] });
    const v = world({ docs: { 'A.docx': many('nb', ['Open Sans']) }, fcMap: {} }); const f = (await lib(v).refresh('policies')).pdfCopy!.fonts!; expect(f.notKnown).toEqual([{ name: 'Open Sans', documents: 1, resolvedTo: 'DejaVu Sans' }]); expect(f.installable).toEqual([]); expect(f.noFreeEquivalent).toEqual([]);
    const text = formatDoctor(await lib(v).doctor('policies')); const fl = text.split('\n').map((l) => l.trim()).filter((l) => /pdf copies: fonts/.test(l)); expect(fl).toEqual(['pdf copies: fonts: Open Sans x1: not available here, and whether a free metric-compatible face exists is not known: page numbers may differ from Word']);
  });
  it('only fonts with no free face: the plain statement, and nothing that says "install"; Tahoma installed as itself: not reported at all', async () => {
    const w = world({ docs: { 'A.docx': many('oa', ['Tahoma']), 'B.docx': many('ob', ['Tahoma']) } }); await lib(w).refresh('policies');
    const fl = formatDoctor(await lib(w).doctor('policies')).split('\n').map((l) => l.trim()).filter((l) => /pdf copies: fonts/.test(l)); expect(fl).toEqual(['pdf copies: fonts: Tahoma x2: no free metric-compatible face exists: page numbers for these documents may differ from Word whatever fonts the server has']);
    const own = world({ docs: { 'A.docx': many('oc', ['Tahoma']) }, fcMap: { Tahoma: 'Tahoma' } }); expect((await lib(own).refresh('policies')).pdfCopy!.fonts).toEqual({ state: 'ok', checked: 1, unresolved: [] });
  });
  it('a report without the groups (one built by hand, or by an older caller) prints the single line it always printed', () => {
    const r: FontReport = { state: 'unresolved', checked: 2, unresolved: [{ name: 'Calibri', documents: 3 }, { name: 'Cambria', documents: 1 }] };
    expect(formatFontReportLines(r)).toEqual(['pdf copies: fonts: 2 named fonts have no metric-compatible face here (Calibri x3, Cambria x1): page numbers may differ from Word']);
    expect(formatFontReportLines({ state: 'ok', checked: 3, unresolved: [] }, { quiet: true })).toEqual([]); expect(formatFontReportLines(undefined)).toEqual([]);
    expect(formatFontReportLines({ state: 'unavailable', checked: 1, unresolved: [], reason: 'fc-match not found' })).toEqual(['pdf copies: font check not possible (fc-match not found)']);
  });
});

describe('reading font names: the fonts the body is SET IN, not every font Word lists', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const R = (text: string, rPr = ''): string => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
  const P = (runs: string, pStyle = ''): string => `<w:p>${pStyle ? `<w:pPr><w:pStyle w:val="${pStyle}"/></w:pPr>` : ''}${runs}</w:p>`;
  const rf = (n: string, more = ''): string => `<w:rFonts w:ascii="${n}" w:hAnsi="${n}"${more}/>`;
  const table = (...n: string[]): string => `<w:fonts ${W}>${n.map((x) => `<w:font w:name="${x}"/>`).join('')}</w:fonts>`;
  const styles = (inner: string): string => `<w:styles ${W}>${inner}</w:styles>`;
  const names = (body: string, extra: Record<string, string> = {}): string[] => fontNamesOfDocx(docxFixture({ body, extra }));

  it('direct run fonts, the document defaults, the theme\'s Latin font and an entity in a name are counted; the font table, symbol fonts, an empty run and a font nothing uses are not', () => {
    const extra = {
      'word/fontTable.xml': table('Calibri', 'Wingdings', 'Symbol', 'Fish &amp; Chips', 'MS Gothic', 'MS Mincho'),
      'word/styles.xml': styles(`<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="MS Mincho"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Fancy"><w:name w:val="Fancy"/><w:rPr>${rf('Garamond')}</w:rPr></w:style>`),
      'word/theme/theme1.xml': `<a:theme ${W}><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Cambria"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Jpan" typeface="MS Gothic"/></a:majorFont><a:minorFont><a:latin typeface="Times New Roman"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
    };
    const body = P(R('direct', rf('Courier New'))) + P(R('defaults only')) + P(R('theme', '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>')) + P(R('entity', rf('Fish &amp; Chips'))) + P(R('symbol', rf('Wingdings'))) + P(R('', rf('Verdana')));
    expect(names(body, extra)).toEqual(['Arial', 'Cambria', 'Courier New', 'Fish & Chips']);   // (Times New Roman is the minor theme font: no run uses it; Garamond is a style no run uses; Calibri, MS Gothic and MS Mincho are only in the font table / defaults)
    expect(fontNamesOfDocx(new Uint8Array([1, 2, 3]))).toEqual([]); expect(names('')).toEqual([]);
  });
  it('a font table that lists MS Gothic, MS Mincho and Aptos, with runs only in Aptos and Calibri: Aptos and Calibri', () => {
    expect(names(P(R('one', rf('Aptos'))) + P(R('two', rf('Calibri'))), { 'word/fontTable.xml': table('MS Gothic', 'MS Mincho', 'Aptos', 'Calibri') })).toEqual(['Aptos', 'Calibri']);
    expect(names(P(R('one', rf('Aptos'))), { 'word/fontTable.xml': table('MS Gothic', 'MS Mincho', 'Aptos'), 'word/styles.xml': styles(`<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:eastAsia="MS Mincho" w:hAnsi="Aptos" w:cs="Times New Roman"/></w:rPr></w:rPrDefault></w:docDefaults>`) })).toEqual(['Aptos']);
  });
  it('styles: a run takes its character style, else its paragraph style (the default paragraph style when it names none), over the table style, over the document defaults; each style over the one it is based on', () => {
    const s = styles(`<w:docDefaults><w:rPrDefault><w:rPr>${rf('Arial')}</w:rPr></w:rPrDefault></w:docDefaults>
      <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
      <w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body"/><w:basedOn w:val="Normal"/><w:rPr>${rf('Calibri')}</w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Body2"><w:name w:val="Body2"/><w:basedOn w:val="Body"/><w:rPr><w:rFonts w:eastAsia="MS Mincho"/></w:rPr></w:style>
      <w:style w:type="character" w:styleId="Emph"><w:name w:val="Emph"/><w:rPr>${rf('Garamond')}</w:rPr></w:style>
      <w:style w:type="table" w:styleId="Grid"><w:name w:val="Grid"/><w:rPr>${rf('Verdana')}</w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Ghost"><w:name w:val="Ghost"/><w:rPr>${rf('Impact')}</w:rPr></w:style>`);
    const tbl = `<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/></w:tblPr><w:tr><w:tc>${P(R('cell'))}</w:tc></w:tr></w:tbl>`;
    expect(names(P(R('a'), 'Body2'), { 'word/styles.xml': s })).toEqual(['Calibri']);                       // Body2 is based on Body: Calibri comes through the chain
    expect(names(P(R('b', '<w:rStyle w:val="Emph"/>')), { 'word/styles.xml': s })).toEqual(['Garamond']);   // the character style wins over the default paragraph style (and over the document defaults)
    expect(names(tbl, { 'word/styles.xml': s })).toEqual(['Verdana']);                                       // the table style wins over the document defaults
    expect(names(P(R('d')), { 'word/styles.xml': s })).toEqual(['Arial']);                                   // no style at all: the document defaults (Ghost, which no paragraph names, is not counted)
    expect(names(P(R('e', rf('Georgia')), 'Body'), { 'word/styles.xml': s })).toEqual(['Georgia']);          // the run's own fonts win over every style
  });
  it('East Asian and complex-script fonts count only for a run that holds characters of that script', () => {
    const ea = (text: string): string => P(R(text, `<w:rFonts w:ascii="Aptos" w:hAnsi="Aptos" w:eastAsia="MS Gothic" w:cs="Tahoma"/>`));
    const cases: Array<[string, string, string[]]> = [
      ['Latin text only: neither the East Asian nor the complex-script font', 'Hello world 123', ['Aptos']],
      ['a Japanese run (kana and kanji): the East Asian font, no Latin letters so not Aptos', 'こんにちは世界', ['MS Gothic']],
      ['a Chinese run (ideographs only)', '文件控制程序', ['MS Gothic']],
      ['a Korean run (Hangul)', '문서 관리', ['MS Gothic']],
      ['a run of both: the Latin and the East Asian font', 'Procedure 手順書', ['Aptos', 'MS Gothic']],
      ['an Arabic run: the complex-script font', 'مرحبا بالعالم', ['Tahoma']],
      ['a Hebrew run', 'שלום עולם', ['Tahoma']],
      ['a Hindi run (Devanagari)', 'नमस्ते दुनिया', ['Tahoma']],
      ['a run of spaces and punctuation only is set in the Latin font', ' - ', ['Aptos']],
    ];
    for (const [name, text, want] of cases) expect(names(ea(text)), name).toEqual(want);
    // theme slots: the East Asian theme font of a run with kana is the theme's Japanese font; the same slot on a Latin run counts nothing
    const theme = { 'word/theme/theme1.xml': `<a:theme ${W}><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Aptos Display"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Aptos"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Jpan" typeface="Yu Mincho"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>` };
    const th = (text: string): string => P(R(text, '<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia"/>'));
    expect(names(th('日本語'), theme)).toEqual(['Yu Mincho']); expect(names(th('plain'), theme)).toEqual(['Aptos']);
  });
  it('a run inside a text box is read as well', () => {
    const box = `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>${P(R('boxed', rf('Georgia')))}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r></w:p>`;
    expect(names(box)).toEqual(['Georgia']);
  });
  it('the fonts a PDF embeds (subset prefix removed), and whether they stand for the font asked', () => {
    const pdf = new TextEncoder().encode('<< /Type /Font /BaseFont /ABCDEF+Carlito-Regular >> << /BaseFont /GHIJKL+LiberationSans >> << /BaseFont /XYZABC+DejaVuSans >> << /BaseFont /TimesNewRomanPSMT >>');
    const names = pdfFontNames(pdf); expect(names).toEqual(['Carlito-Regular', 'LiberationSans', 'DejaVuSans', 'TimesNewRomanPSMT']);
    expect(embeddedStandsFor('Calibri', names)).toBe(true); expect(embeddedStandsFor('Arial', names)).toBe(true); expect(embeddedStandsFor('Times New Roman', names)).toBe(true); expect(embeddedStandsFor('Cambria', names)).toBe(false); expect(embeddedStandsFor('Calibri', ['DejaVuSans'])).toBe(false);
  });
});
