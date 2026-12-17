// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Field findings folded into the programmatic API: (A) a given configuration is ISOLATED (the global registry, a project file, $LIBRARIAN_CONFIG and the built-in docs are not merged in); (B) the hit fields a serve layer needs
// (docKey, loc.page / pageEnd); (C) dedupe by document or by file-name stem (twin .docx / .pdf); (D) the sgrep path (option > configuration > $SGREP > the usual places), (E) with doctor and the level lines saying which one was used.
// Synthetic libraries, a fake sgrep script and an isolated HOME only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { applySgrepPath, builtinCorpus, builtinCorpusDir, createLibrarian, formatDoctor, libraryStatus, formatStatus, LibrarianError, loadConfig, semanticHealth, resetSemanticHealth, type LibrarianConfig } from '../../src/index.js';
import { resetCaches } from '../../src/store.js';
import { docxFixture, pdfFixture, wp } from '../extract/helpers.js';
import { makeWorld, Q, type World } from './world.js';

const CANARY = 'ZQCANARY7731'; const DENIED = `engineering-${CANARY.toLowerCase()}`;
let wd: World;
beforeEach(() => { resetCaches(); resetSemanticHealth(); wd = makeWorld({ canary: CANARY }); wd.writeRegistry(); });
afterEach(() => wd.cleanup());
const caught = async (p: Promise<unknown> | (() => unknown)): Promise<LibrarianError> => { try { await (typeof p === 'function' ? p() : p); } catch (e) { if (e instanceof LibrarianError) return e; throw e; } throw new Error('did not throw'); };
const two = (): LibrarianConfig => ({ corpora: wd.cfg.corpora.filter((c) => c.id === 'sales' || c.id === 'support'), storeDir: wd.store, builtin: false });
const w = (p: string, data: string | Uint8Array): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
const pdfOk = Number(process.versions.node.split('.')[0]) >= 22;   // the PDF reader needs Node.js 22

describe('A: a given configuration is isolated', () => {
  it('config object: the global registry (with a canary library), a project file there and $LIBRARIAN_CONFIG are not merged in; naming the canary id is unknown_corpus', async () => {
    const proj = path.join(wd.tmp, 'proj'); w(path.join(proj, '.cortex', 'corpora.json'), JSON.stringify({ corpora: [{ id: 'project-extra', paths: [wd.dirs['engineering']!], semantic: false }] }));
    const other = path.join(wd.tmp, 'other.json'); w(other, JSON.stringify({ corpora: [{ id: 'env-extra', paths: [wd.dirs['engineering']!], semantic: false }] }));
    // control: the merged view (no config) sees everything
    const merged = createLibrarian({ env: { ...wd.env, LIBRARIAN_CONFIG: other } as NodeJS.ProcessEnv, cwd: proj }); expect((await merged.list()).map((x) => x.id).sort()).toEqual([DENIED, 'env-extra', 'project-extra', 'sales', 'support'].sort());
    const l = createLibrarian({ env: { ...wd.env, LIBRARIAN_CONFIG: other } as NodeJS.ProcessEnv, cwd: proj, config: two() });
    expect((await l.list()).map((x) => x.id)).toEqual(['sales', 'support']);
    const seen: string[] = [JSON.stringify(await l.list()), JSON.stringify(await l.search(Q.eng)), JSON.stringify(await l.search(Q.eng, { all: true })), JSON.stringify(await l.answer(Q.eng)), JSON.stringify(await l.doctor())];
    expect(seen.join('').toLowerCase()).not.toContain(CANARY.toLowerCase()); expect(seen.join('')).not.toMatch(/engineering|env-extra|project-extra/);
    const e = await caught(l.search(Q.eng, { corpus: DENIED })); expect(e.code).toBe('unknown_corpus'); expect(e.message.split(DENIED).join('<ID>')).toBe('No library "<ID>". Known: sales, support.');
    expect((await caught(l.refresh(DENIED))).code).toBe('unknown_corpus'); expect((await caught(l.doctor(DENIED))).code).toBe('unknown_corpus');
    expect((await l.doctor()).configRead).toEqual([]);   // no configuration file was read
    expect(fs.existsSync(path.join(wd.store, DENIED))).toBe(false);
  });
  it('the built-in docs are there only when the given configuration lists them', async () => {
    const dir = builtinCorpusDir(); if (!dir) return;   // (no docs snapshot built in this checkout)
    wd.writeRegistry(JSON.parse(fs.readFileSync(path.join(wd.home, '.cortex', 'corpora.json'), 'utf8')).corpora); fs.writeFileSync(path.join(wd.home, '.cortex', 'corpora.json'), JSON.stringify({ storeDir: wd.store, corpora: wd.cfg.corpora }));   // a registry that does NOT switch the built-in docs off
    expect((await createLibrarian({ env: wd.env, cwd: wd.tmp }).list()).map((x) => x.id)).toContain('cortex-docs');
    expect((await createLibrarian({ env: wd.env, cwd: wd.tmp, config: { corpora: [two().corpora[0]!], storeDir: wd.store } }).list()).map((x) => x.id)).toEqual(['sales']);
    const listed = await createLibrarian({ env: wd.env, cwd: wd.tmp, config: { corpora: [two().corpora[0]!, builtinCorpus(dir)], storeDir: wd.store } }).list(); expect(listed.map((x) => x.id)).toEqual(['sales', 'cortex-docs']); expect(listed[1]).toMatchObject({ builtin: true });
  });
  it('configFile: only that file is read (relative paths from its folder), again on every call; a missing or broken file is a failed error', async () => {
    const serve = path.join(wd.tmp, 'serve'); w(path.join(serve, 'config.json'), JSON.stringify({ builtin: false, storeDir: wd.store, corpora: [{ id: 'sales', paths: [path.join(wd.tmp, 'docs', 'sales')], semantic: false }, { id: 'rel', paths: ['../docs/support'], semantic: false }] }));
    const l = createLibrarian({ env: wd.env, cwd: wd.tmp, configFile: 'serve/config.json' });
    expect((await l.list()).map((x) => x.id)).toEqual(['sales', 'rel']); expect((await l.list())[1]!.paths).toEqual([wd.dirs['support']]);
    expect((await l.search(Q.support)).hits[0]).toMatchObject({ corpus: 'rel', rel: 'escalation.md' }); expect((await l.doctor()).configRead).toEqual([path.join(serve, 'config.json')]);
    w(path.join(serve, 'config.json'), JSON.stringify({ builtin: false, storeDir: wd.store, corpora: [{ id: 'sales', paths: [wd.dirs['sales']!], semantic: false }] })); expect((await l.list()).map((x) => x.id)).toEqual(['sales']);   // read again
    const missing = await caught(createLibrarian({ env: wd.env, cwd: wd.tmp, configFile: 'nope.json' }).list()); expect(missing.code).toBe('failed'); expect(missing.message).toBe(`Cannot read the configuration file ${path.join(wd.tmp, 'nope.json')} (not found).`);
    w(path.join(serve, 'bad.json'), '{ not json'); expect((await caught(createLibrarian({ env: wd.env, cwd: wd.tmp, configFile: 'serve/bad.json' }).search(Q.sales))).message).toMatch(/not valid JSON/);
    w(path.join(serve, 'arr.json'), '[1]'); expect((await caught(createLibrarian({ env: wd.env, cwd: wd.tmp, configFile: 'serve/arr.json' }).doctor())).message).toMatch(/not a JSON object/);
  });
  it('isolated: false is the merged view with the given configuration laid on top (it wins by id); isolated: true with nothing to isolate to is refused; so are two sources and a bad value', async () => {
    const override = { corpora: [{ id: 'sales', title: 'Sales (override)', paths: [wd.dirs['sales']!], semantic: false }, { id: 'extra', paths: [wd.dirs['support']!], semantic: false }], builtin: false } as LibrarianConfig;
    const m = createLibrarian({ env: wd.env, cwd: wd.tmp, config: override, isolated: false }); const ids = (await m.list()).map((x) => x.id); expect(ids.sort()).toEqual([DENIED, 'extra', 'sales', 'support'].sort()); expect((await m.list()).find((x) => x.id === 'sales')!.title).toBe('Sales (override)');
    expect((await m.doctor()).configRead).toEqual([path.join(wd.home, '.cortex', 'corpora.json')]);
    expect((await createLibrarian({ env: wd.env, cwd: wd.tmp, config: override }).list()).map((x) => x.id)).toEqual(['sales', 'extra']);   // the default for a given configuration is isolated
    for (const o of [{ isolated: true }, { config: override, configFile: 'x.json' }, { config: override, isolated: 'yes' }, { config: { corpora: 'x' } }, { config: [] }]) expect((await caught(() => createLibrarian({ env: wd.env, cwd: wd.tmp, ...(o as object) }))).code, JSON.stringify(o)).toBe('invalid_argument');
  });
  it('the allow-list applies on top of an isolated configuration', async () => {
    const l = createLibrarian({ env: wd.env, cwd: wd.tmp, config: wd.cfg, allowedCorpora: ['support', DENIED, 'ghost'] }); expect((await l.list()).map((x) => x.id)).toEqual([DENIED, 'support']);
    const l2 = createLibrarian({ env: wd.env, cwd: wd.tmp, config: two(), allowedCorpora: [DENIED, 'support'] }); expect((await l2.list()).map((x) => x.id)).toEqual(['support']);   // the canary is not in the given configuration: allowing its id does not bring it in
  });
});

describe('B and C: hit fields, and dedupe by document or by file-name stem', () => {
  const GAUGES = ['Pin gauges follow the twelve month calibration interval and are tagged after every check.', 'Ring gauges follow the twelve month calibration interval and are cleaned before every check.'];
  let l: ReturnType<typeof createLibrarian>; let dir: string;
  beforeEach(async () => {
    dir = path.join(wd.tmp, 'docs', 'manuals');
    w(path.join(dir, 'Gauge Manual.docx'), docxFixture({ body: wp('Pin gauges', { style: 'Heading1' }) + wp(GAUGES[0]!) + wp('Ring gauges', { style: 'Heading1' }) + wp(GAUGES[1]!) }));
    if (pdfOk) w(path.join(dir, 'Gauge Manual.pdf'), pdfFixture([{ lines: [{ text: GAUGES[0]!, y: 700 }, { text: GAUGES[1]!, y: 680 }] }, { lines: [{ text: 'Page two repeats that the twelve month calibration interval applies to every gauge.', y: 700 }] }]));
    w(path.join(dir, 'Other Manual.docx'), docxFixture({ body: wp('Torque', { style: 'Heading1' }) + wp('Torque wrenches follow the calibration interval of six months, shorter than the gauges.') }));
    w(path.join(dir, 'sub', 'Gauge Manual.docx'), docxFixture({ body: wp('Pin gauges', { style: 'Heading1' }) + wp('The workshop copy: pin gauges follow the twelve month calibration interval too.') }));
    l = createLibrarian({ env: wd.env, cwd: wd.tmp, config: { corpora: [{ id: 'manuals', paths: [dir], root: dir, everywhere: true, extensions: ['.docx', '.pdf'], semantic: false, stem: true, minMass: 0.35 }], storeDir: wd.store, builtin: false } });
    await l.refresh('manuals');
  });
  const Qg = 'gauges twelve month calibration interval';

  it('B: a hit carries rel (relative to the library folder), text, heading, score, via, docKey (the original file, never the mirror path), and loc.page / pageEnd when there are pages', async () => {
    const r = await l.search(Qg, { k: 20 }); expect(r.hits.length).toBeGreaterThan(2);
    for (const h of r.hits) { expect(h.docKey).toBe(h.rel); expect(h.file).toBe(path.join(dir, h.rel)); expect(h.docKey).not.toContain('mirror'); expect(typeof h.text).toBe('string'); expect(typeof h.heading).toBe('string'); expect(typeof h.score).toBe('number'); expect(h.via).toContain('bm25'); }
    const docx = r.hits.find((h) => h.rel === 'Gauge Manual.docx')!; expect(docx.heading).toMatch(/gauges/i); expect(docx.loc).toMatchObject({ headingPath: expect.any(Array), src: path.join(dir, 'Gauge Manual.docx') });
    expect(r.hits.some((h) => h.rel === 'sub/Gauge Manual.docx')).toBe(true);   // the same name in another folder is another document
    if (pdfOk) { const pdf = r.hits.find((h) => h.rel === 'Gauge Manual.pdf')!; expect(pdf.loc).toMatchObject({ page: expect.any(Number) }); expect(pdf.cite).toMatch(/Gauge Manual\.pdf, p\.\d/); expect(pdf.docKey).toBe('Gauge Manual.pdf'); }
    expect(Object.keys(r.hits[0]!)).toEqual(expect.arrayContaining(['n', 'corpus', 'file', 'rel', 'heading', 'start', 'end', 'text', 'score', 'docKey', 'via', 'cover']));
  });
  it('B: a passage that runs across a page break carries loc.page and loc.pageEnd (a Word file with saved page marks), and open() passes both on', async () => {
    w(path.join(dir, 'Record.docx'), docxFixture({ body: wp('First paragraph about ZQPAGESPAN verification of every gauge on the shop floor.') + wp('Second paragraph continues the ZQPAGESPAN verification record on the next page.', { lr: true }) })); await l.refresh('manuals');
    const h = (await l.search('ZQPAGESPAN verification record', { k: 20 })).hits.find((x) => x.rel === 'Record.docx')!; expect(h.loc).toMatchObject({ page: 1, pageEnd: 2, src: path.join(dir, 'Record.docx') }); expect(h.cite).toContain('p.1 approx.');
    expect(l.open(h)).toMatchObject({ path: path.join(dir, 'Record.docx'), page: 1 });
    if (pdfOk) { const pdf = (await l.search(Qg, { k: 20 })).hits.find((x) => x.rel === 'Gauge Manual.pdf')!; expect(l.open({ ...pdf, loc: { ...pdf.loc!, page: 7, pageEnd: 8 } }).hint).toBe('Open Gauge Manual.pdf at page 7 (the passage continues to page 8).'); }
  });
  it('C: none (the default) is today\'s result; the same question gives the same passages with or without the option spelled out', async () => {
    expect(await l.search(Qg)).toEqual(await l.search(Qg, { dedupe: 'none' })); expect(await l.answer(Qg)).toEqual(await l.answer(Qg, { dedupe: 'none' }));
    const all = (await l.search(Qg, { k: 20 })).hits; expect(all.filter((h) => h.rel === 'Gauge Manual.docx').length).toBeGreaterThan(1); expect(all.some((h) => h.alsoIn)).toBe(false);
  });
  it('C: document keeps the best passage of each original file, after ranking and before k', async () => {
    const all = (await l.search(Qg, { k: 20 })).hits; const byDoc = (await l.search(Qg, { k: 20, dedupe: 'document' })).hits;
    expect(new Set(byDoc.map((h) => h.docKey)).size).toBe(byDoc.length); expect(byDoc.map((h) => h.rel).sort()).toEqual([...new Set(all.map((h) => h.rel))].sort());
    for (const h of byDoc) expect(h.score).toBe(all.find((x) => x.rel === h.rel)!.score);   // the best passage of the file, with its own score
    expect(byDoc.map((h) => h.n)).toEqual(byDoc.map((_, i) => i + 1)); expect(byDoc.some((h) => h.alsoIn)).toBe(false);
    const two = (await l.search(Qg, { k: 2, dedupe: 'document' })).hits; expect(two).toHaveLength(2); expect(new Set(two.map((h) => h.rel)).size).toBe(2);   // k counts documents, not passages
  });
  it('C: stem folds Gauge Manual.docx and Gauge Manual.pdf into one hit that names the sibling in alsoIn; the same name in another folder stays', async () => {
    if (!pdfOk) return; const r = await l.search(Qg, { k: 20, dedupe: 'stem' }); const rels = r.hits.map((h) => h.rel);
    expect(rels.filter((x) => /^Gauge Manual\.(docx|pdf)$/.test(x))).toHaveLength(1); expect(rels).toContain('sub/Gauge Manual.docx'); expect(rels).toContain('Other Manual.docx');
    const kept = r.hits.find((h) => /^Gauge Manual\.(docx|pdf)$/.test(h.rel))!; const sibling = kept.rel.endsWith('.docx') ? 'Gauge Manual.pdf' : 'Gauge Manual.docx'; expect(kept.alsoIn).toEqual([sibling]);
    expect(r.hits.filter((h) => h.alsoIn).length).toBe(1);
    const two = (await l.search(Qg, { k: 2, dedupe: 'stem' })).hits; expect(new Set(two.map((h) => h.rel.replace(/\.\w+$/, ''))).size).toBe(2);
    expect(JSON.parse(JSON.stringify(kept)).alsoIn).toEqual([sibling]);
    const a = await l.answer(Qg, { dedupe: 'stem', k: 4 }); expect(new Set(a.hits.map((h) => h.rel.replace(/\.\w+$/, ''))).size).toBe(a.hits.length); expect(a.sources.length).toBe(a.hits.length);
  });
  it('C: a bad value is refused', async () => { expect((await caught(l.search(Qg, { dedupe: 'folder' as never }))).code).toBe('invalid_argument'); expect((await caught(l.search(Qg, { dedupe: 1 as never }))).message).toBe("dedupe must be 'none', 'document' or 'stem'."); });
});

describe('D and E: the sgrep path, and doctor / status saying which sgrep answered', () => {
  const sysSgrep = fs.existsSync('/usr/local/bin/sgrep');
  let tools: string; let bare: NodeJS.ProcessEnv; const fake = (name: string, dir = tools): string => { const f = path.join(dir, name); w(f, `#!/bin/sh\necho '[{"path":"pricing.md","start":1,"end":6,"scores":{"semantic":0.9}}]'\n`); fs.chmodSync(f, 0o755); return f; };
  const semantic = (extra: Partial<LibrarianConfig> = {}, own: Record<string, unknown> = {}): LibrarianConfig => ({ corpora: wd.cfg.corpora.filter((c) => c.id === 'sales' || c.id === 'support').map(({ semantic: _s, ...c }) => ({ ...c, ...(own[c.id] ?? {}) })), storeDir: wd.store, builtin: false, ...extra });
  beforeEach(() => { tools = path.join(wd.tmp, 'tools'); fs.mkdirSync(tools, { recursive: true }); bare = { HOME: wd.home, PATH: process.env.PATH ?? '' } as NodeJS.ProcessEnv; });   // an isolated HOME: no ~/.cortex/bin, no $SGREP
  const NOWORDS = 'xyzzy plugh';

  it('the option: a fake binary at a temp path answers (a hit found by meaning only), and doctor / status / list say so', async () => {
    const bin = fake('my-sgrep'); const l = createLibrarian({ env: bare, cwd: wd.tmp, config: semantic(), sgrepPath: bin });
    const r = await l.search(NOWORDS, { corpus: 'sales' }); expect(r.hits[0]).toMatchObject({ rel: 'pricing.md', via: ['semantic'], cover: 0 });
    const d = await l.doctor(); expect(d.sgrep).toMatchObject({ binary: bin, source: 'option', configured: { path: bin, from: 'option', usable: true } }); expect(d.ok).toBe(true); expect(d.corpora.every((c) => c.status === 'ok' && c.levelNote === 'word matching + sgrep ok')).toBe(true);
    expect(formatDoctor(d)).toContain(`sgrep path ${bin} (from the sgrepPath option): in use`); expect(Object.values(semanticHealth()).every((h) => h.binary === bin)).toBe(true);
    expect((await l.list()).every((x) => x.levelNote === 'word matching + sgrep installed')).toBe(true);
    const st = libraryStatus(wd.tmp, { env: bare }, applySgrepPath(semantic(), bin)); expect(st.libraries[0]!.sgrep).toMatchObject({ binary: bin, source: 'option', configured: { usable: true } }); expect(formatStatus(st)).toContain(`sgrep path ${bin} (from the sgrepPath option): in use`);
  });
  it('the configuration key: top level for every library, a library\'s own key wins for that library; relative to the file, ~/ is the home directory', async () => {
    const a = fake('sgrep-a'); const b = fake('sgrep-b');
    const l = createLibrarian({ env: bare, cwd: wd.tmp, config: semantic({ semantic: { sgrepPath: a } }, { support: { semantic: { sgrepPath: b } } }) });
    const d = await l.doctor(); expect(d.sgrep).toMatchObject({ binary: a, source: 'config', configured: { path: a, from: 'config', usable: true } });
    expect(d.corpora.find((c) => c.id === 'sales')).not.toHaveProperty('sgrep'); expect(d.corpora.find((c) => c.id === 'support')!.sgrep).toMatchObject({ binary: b, source: 'config' });
    expect(formatDoctor(d)).toContain(`sgrep path ${a} (from the configuration (semantic.sgrepPath)): in use`); expect(formatDoctor(d)).toMatch(new RegExp(`support[^\\n]*\\n\\s+sgrep path ${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    // a file: relative paths are taken from the folder of the file
    const serve = path.join(wd.tmp, 'serve'); fake('sgrep-rel', path.join(serve, 'bin')); fs.mkdirSync(path.join(wd.home, '.cortex', 'bin'), { recursive: true });
    w(path.join(serve, 'config.json'), JSON.stringify({ builtin: false, storeDir: wd.store, semantic: { sgrepPath: './bin/sgrep-rel' }, corpora: [{ id: 'sales', paths: [wd.dirs['sales']!] }, { id: 'tilde', paths: [wd.dirs['support']!], semantic: { sgrepPath: '~/.cortex/bin/own' } }] }));
    fake('own', path.join(wd.home, '.cortex', 'bin'));
    const f = await createLibrarian({ env: bare, cwd: wd.tmp, configFile: path.join(serve, 'config.json') }).doctor();
    expect(f.sgrep.binary).toBe(path.join(serve, 'bin', 'sgrep-rel')); expect(f.corpora.find((c) => c.id === 'tilde')!.sgrep).toMatchObject({ binary: path.join(wd.home, '.cortex', 'bin', 'own') });
    // the merged loader (the CLI path) reads the same keys
    w(path.join(wd.home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: wd.store, semantic: { sgrepPath: a }, corpora: [{ id: 'sales', paths: [wd.dirs['sales']!] }] }));
    expect(loadConfig(bare, wd.tmp, null).corpora[0]!.semantic).toEqual({ sgrepPath: a, sgrepFrom: 'config' }); expect(libraryStatus(wd.tmp, { env: bare, builtinDir: null }).libraries[0]!.sgrep).toMatchObject({ binary: a, source: 'config' });
  });
  it('precedence: option > library key > top-level key > $SGREP > ~/.cortex/bin; a path that cannot be used is skipped and doctor says so', async () => {
    const opt = fake('opt'); const cfgA = fake('cfg'); const env = fake('env'); const home = fake('sgrep', path.join(wd.home, '.cortex', 'bin'));
    const withEnv = { ...bare, SGREP: env } as NodeJS.ProcessEnv; const used = async (o: Parameters<typeof createLibrarian>[0]) => (await createLibrarian({ cwd: wd.tmp, ...o }).doctor()).sgrep;
    expect(await used({ env: withEnv, config: semantic({ semantic: { sgrepPath: cfgA } }), sgrepPath: opt })).toMatchObject({ binary: opt, source: 'option' });
    expect(await used({ env: withEnv, config: semantic({ semantic: { sgrepPath: cfgA } }) })).toMatchObject({ binary: cfgA, source: 'config' });
    const noHint = await used({ env: withEnv, config: semantic() }); expect(noHint).toMatchObject({ binary: env }); expect(noHint).not.toHaveProperty('source'); expect(noHint).not.toHaveProperty('configured');   // without a path named the report is what it always was
    const viaHome = await used({ env: bare, config: semantic() }); expect(viaHome).toEqual({ binary: home, timeoutMs: 8000 });
    const missing = path.join(tools, 'not-there'); const skipped = await used({ env: withEnv, config: semantic(), sgrepPath: missing }); expect(skipped).toMatchObject({ binary: env, source: 'SGREP', configured: { path: missing, from: 'option', usable: false } });
    expect(formatDoctor(await createLibrarian({ env: withEnv, cwd: wd.tmp, config: semantic(), sgrepPath: missing }).doctor())).toContain(`sgrep path ${missing} (from the sgrepPath option): not found or not executable; ${env} is used instead (SGREP)`);
    const notExec = path.join(tools, 'plain'); w(notExec, 'x'); fs.chmodSync(notExec, 0o644); expect((await used({ env: withEnv, config: semantic(), sgrepPath: notExec })).configured).toMatchObject({ usable: false });
  });
  it.skipIf(sysSgrep)('a path that cannot be used and nothing else installed: no sgrep, level 1 word matching only, said plainly', async () => {
    const missing = path.join(tools, 'not-there'); const l = createLibrarian({ env: bare, cwd: wd.tmp, config: semantic(), sgrepPath: missing });
    const d = await l.doctor(); expect(d.sgrep).toMatchObject({ binary: null, configured: { path: missing, usable: false } }); expect(d.sgrep).not.toHaveProperty('source'); expect(d.ok).toBe(false);
    expect(d.corpora.every((c) => c.status === 'degraded' && c.degraded === 'absent' && c.levelNote === 'word matching only: sgrep absent')).toBe(true);
    expect(formatDoctor(d)).toContain(`sgrep path ${missing} (from the sgrepPath option): not found or not executable; no sgrep is installed, so word matching only`);
    expect((await l.list()).every((x) => x.level === 1 && x.levelNote === 'word matching only: sgrep absent')).toBe(true); expect((await l.search(NOWORDS)).hits).toEqual([]);
  });
  it('a library with "semantic": false is left alone by the path, and a bad option is refused', async () => {
    const bin = fake('my-sgrep'); const cfg = semantic({}, { support: { semantic: false } }); const d = await createLibrarian({ env: bare, cwd: wd.tmp, config: cfg, sgrepPath: bin }).doctor();
    expect(d.corpora.find((c) => c.id === 'support')).toMatchObject({ semantic: false, status: 'off' }); expect(d.corpora.find((c) => c.id === 'support')).not.toHaveProperty('sgrep');
    for (const bad of ['', '  ', 5, null]) expect((await caught(() => createLibrarian({ sgrepPath: bad as never }))).code, String(bad)).toBe('invalid_argument');
  });
});

