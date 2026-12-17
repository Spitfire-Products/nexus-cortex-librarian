// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The caller-scoped allow-list (`allowedCorpora`) of the programmatic API: a library outside the list behaves EXACTLY like one that does not exist. A unique canary string sits in the denied library's id,
// title, folder and one file's text; it must appear in NOTHING any API returns or throws. The libraries are synthetic (tests/api/world.ts).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addCorpus, createLibrarian, describeScope, doctorReport, libraryStatus, formatStatus, LibrarianError, loadConfig, refreshCorpus, removeCorpus, restrictConfig, setCorpusScope, SetupError, type Librarian, type LibrarianHit } from '../../src/index.js';
import { semanticHealth, resetSemanticHealth } from '../../src/sgrep.js';
import { resetCaches } from '../../src/store.js';
import { makeWorld, Q, type World } from '../api/world.js';

const CANARY = 'ZQCANARY7731'; const DENIED = `engineering-${CANARY.toLowerCase()}`;
let wd: World;
beforeEach(() => { resetCaches(); resetSemanticHealth(); wd = makeWorld({ canary: CANARY, docx: true }); wd.writeRegistry(); });
afterEach(() => wd.cleanup());
const make = (allowed: readonly string[] | undefined, extra: Partial<Parameters<typeof createLibrarian>[0]> = {}): Librarian => createLibrarian({ env: wd.env, cwd: wd.tmp, ...(allowed ? { allowedCorpora: allowed } : {}), ...extra });
const caught = async (p: Promise<unknown> | (() => unknown)): Promise<LibrarianError> => { try { await (typeof p === 'function' ? p() : p); } catch (e) { if (e instanceof LibrarianError) return e; throw e; } throw new Error('did not throw'); };

describe('the canary of a denied library appears nowhere', () => {
  it('list, search, answer, doctor, refresh, open and every error from a "sales" instance', async () => {
    const all = make(undefined); await all.refresh(DENIED);   // the denied library really has an index on disk
    const idx = path.join(wd.store, DENIED, 'index.json'); const before = fs.statSync(idx).mtimeMs;
    resetCaches();
    const sales = make(['sales']); const seen: string[] = []; const rec = <T,>(x: T): T => { seen.push(JSON.stringify(x)); return x; };
    rec(await sales.list());
    const own = rec(await sales.search(Q.sales)); expect(own.hits.length).toBeGreaterThan(0); expect(own.searched).toEqual(['sales']);
    rec(await sales.search(Q.eng)); rec(await sales.search('secret marker lives in this library only')); rec(await sales.search(Q.eng, { all: true, lexical: true }));
    rec(await sales.answer(Q.eng)); rec(await sales.answer(Q.sales, { k: 3 }));
    // a question that contains the canary itself: the caller typed it, so the echoed `query` is left out of the scan; everything else must still be free of it
    const probe = await sales.search(`${CANARY} secret marker rollback`); expect(probe.hits).toEqual([]); rec({ ...probe, query: '' });
    const probeAnswer = await sales.answer(`what is the secret marker ${CANARY}`); expect(probeAnswer.hits).toEqual([]); rec({ ...probeAnswer, query: '' });
    rec(await sales.doctor()); rec(await sales.doctor('sales')); rec(await sales.refresh('sales')); rec(sales.open(own.hits[0]!));
    // every call that NAMES the denied library: the error says nothing but the id the caller typed
    const errors = [await caught(sales.search(Q.eng, { corpus: DENIED })), await caught(sales.answer(Q.eng, { corpus: DENIED })), await caught(sales.refresh(DENIED)), await caught(sales.doctor(DENIED)),
      await caught(sales.search(Q.eng, { filter: { corpora: ['sales', DENIED] } })), await caught(() => sales.open({ ...own.hits[0]!, corpus: DENIED }))];
    for (const e of errors) { expect(e.code).toBe('unknown_corpus'); expect(e.message.split(DENIED).join('<ID>')).toBe('No library "<ID>". Known: sales.'); seen.push(e.message.split(DENIED).join('<ID>')); }
    for (const s of seen) { expect(s.toLowerCase()).not.toContain(CANARY.toLowerCase()); expect(s).not.toMatch(/engineering/i); expect(s).not.toContain('deploy.md'); expect(s).not.toContain(wd.dirs['engineering']!); }
    expect(fs.statSync(idx).mtimeMs).toBe(before);   // the denied library's stored index was never opened for writing
    expect(seen.join('')).not.toContain('support');   // the other library that is not on the list is just as invisible
  });

  it('control: without a list the same calls DO find the library (so the scan above is not vacuous)', async () => {
    const all = make(undefined); const r = await all.search(Q.eng); expect(r.hits[0]!.corpus).toBe(DENIED);
    const s = JSON.stringify([r, await all.list(), await all.doctor()]).toLowerCase(); expect(s).toContain(CANARY.toLowerCase()); expect(s).toContain('engineering');
  });

  it('a denied library that was never indexed gets no store directory: nothing of it is opened or created', async () => {
    const sales = make(['sales']);
    await sales.list(); await sales.search(Q.sales); await sales.answer(Q.sales); await sales.doctor(); await sales.refresh('sales'); await caught(sales.refresh(DENIED));
    expect(fs.existsSync(path.join(wd.store, DENIED))).toBe(false); expect(fs.existsSync(path.join(wd.store, 'support'))).toBe(false); expect(fs.existsSync(path.join(wd.store, 'sales'))).toBe(true);
  });

  it('naming a denied library gives the very error of an id that was never registered (every call)', async () => {
    const sales = make(['sales']); const MADE = 'no-such-library'; const hit = (await sales.search(Q.sales)).hits[0]!;
    const calls: Array<(id: string) => Promise<unknown> | unknown> = [(id) => sales.search(Q.eng, { corpus: id }), (id) => sales.answer(Q.eng, { corpus: id }), (id) => sales.refresh(id), (id) => sales.doctor(id), (id) => sales.search(Q.eng, { filter: { corpora: [id] } }), (id) => sales.open({ ...hit, corpus: id })];
    for (const call of calls) {
      const a = await caught(async () => call(DENIED)); const b = await caught(async () => call(MADE));
      expect(a.code).toBe('unknown_corpus'); expect(b.code).toBe('unknown_corpus'); expect(a.name).toBe(b.name);
      expect(a.message.split(DENIED).join('<ID>')).toBe(b.message.split(MADE).join('<ID>'));
    }
  });
});

describe('the list itself', () => {
  it('an empty list allows nothing: not "everything"', async () => {
    const none = make([]);
    expect(await none.list()).toEqual([]);
    const s = await none.search(Q.sales); expect(s).toMatchObject({ hits: [], searched: [], notSearched: [] });
    const a = await none.answer(Q.sales); expect(a.hits).toEqual([]); expect(a.searched).toEqual([]);
    const d = await none.doctor(); expect(d.libraries).toEqual([]); expect(d.corpora).toEqual([]);
    expect((await caught(none.refresh('sales'))).code).toBe('unknown_corpus'); expect((await caught(none.search(Q.sales, { corpus: 'sales' }))).code).toBe('unknown_corpus');
    expect(await none.search(Q.sales, { all: true })).toMatchObject({ hits: [], searched: [], notSearched: [] });
    expect((await caught(none.refresh('sales'))).message).toBe('No library "sales". Known: (none).');
  });

  it('an entry that names no registered library is accepted, matches nothing else, and starts to match when the library appears', async () => {
    const l = make(['sales', 'ghost']); expect((await l.list()).map((x) => x.id)).toEqual(['sales']);
    wd.writeRegistry([...JSON.parse(fs.readFileSync(path.join(wd.home, '.cortex', 'corpora.json'), 'utf8')).corpora, { id: 'ghost', paths: [wd.dirs['support']!], semantic: false }, { id: 'ghost2', paths: [wd.dirs['support']!], semantic: false }, { id: 'Ghost', paths: [wd.dirs['support']!], semantic: false }]);
    expect((await l.list()).map((x) => x.id).sort()).toEqual(['ghost', 'sales']);   // ghost2 and Ghost are not ghost
  });

  it('matching is exact: no patterns, no prefix, no case folding, no look-alike letters', async () => {
    wd.writeRegistry([...JSON.parse(fs.readFileSync(path.join(wd.home, '.cortex', 'corpora.json'), 'utf8')).corpora, ...['sales-eu', 'SALES', 'Sales', 'sales ', 'sаles'].map((id) => ({ id, paths: [wd.dirs['support']!], semantic: false }))]);   // the last id has a Cyrillic а
    for (const entry of ['sales*', 'sale', 'sales-', '*', 'sa?es', 'SaLeS', ' sales', 'sales/', './sales', '../sales', 'sales\u0000']) expect((await make([entry]).list()).map((x) => x.id), entry).toEqual([]);
    expect((await make(['sales']).list()).map((x) => x.id)).toEqual(['sales']);
    expect((await make(['SALES']).list()).map((x) => x.id)).toEqual(['SALES']);
    expect((await make(['sаles']).list()).map((x) => x.id)).toEqual(['sаles']);   // only the look-alike entry matches the look-alike library
  });

  it('a list that is not an array of strings is refused, never read as "everything"', () => {
    for (const bad of ['sales', null, 7, {}, new Set(['sales']), [1], ['sales', null], [undefined], [['sales']]]) {
      let e: unknown; try { createLibrarian({ allowedCorpora: bad as never, env: wd.env, cwd: wd.tmp }); } catch (x) { e = x; }
      expect(e, String(bad)).toBeInstanceOf(LibrarianError); expect((e as LibrarianError).code).toBe('invalid_argument');
    }
  });

  it('the caller\'s array can change afterwards without changing what the instance may reach', async () => {
    const list = ['sales']; const l = make(list); list.push('support', DENIED); list.length = 3;
    expect((await l.list()).map((x) => x.id)).toEqual(['sales']);
  });
});

describe('widening attempts', () => {
  it('all, everywhere, cwd and unknown option keys change nothing', async () => {
    const l = make(['sales']);
    for (const o of [{ all: true }, { all: true, everywhere: true }, { everywhere: true, cwd: wd.tmp }, { cwd: wd.dirs['engineering'] }, { corpus: undefined, scope: 'all', includeAll: true }, { filter: {} }, { filter: { everything: true } }]) {
      const r = await l.search(Q.eng, o as never); expect(r.searched, JSON.stringify(o)).toEqual(['sales']); expect(r.notSearched).toEqual([]); expect(r.hits.every((h) => h.corpus === 'sales')).toBe(true);
    }
  });
  it('a filter that names a library outside the list fails as a whole (nothing is searched "for the rest")', async () => {
    const l = make(['sales', 'support']);
    expect((await caught(l.search(Q.sales, { filter: { corpora: ['sales', DENIED] } }))).code).toBe('unknown_corpus');
    expect((await l.search(Q.sales, { filter: { corpora: ['sales'] } })).searched).toEqual(['sales']);
    expect((await l.search(Q.sales, { filter: { corpora: ['sales'] } })).notSearched).toEqual([]);
    expect((await caught(l.search(Q.sales, { corpus: 'sales', filter: { corpora: ['sales'] } }))).code).toBe('invalid_argument');
    expect(await l.search(Q.sales, { filter: { corpora: [] } })).toMatchObject({ hits: [], searched: [], notSearched: [] });
  });
  it('the working directory of the instance, a project configuration there and an explicit config cannot widen the list', async () => {
    // a project registry in the working directory that registers the denied library under its own id and another one under a new id
    const proj = path.join(wd.tmp, 'proj'); fs.mkdirSync(path.join(proj, '.cortex'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.cortex', 'corpora.json'), JSON.stringify({ corpora: [{ id: DENIED, paths: [wd.dirs['engineering']!], semantic: false }, { id: 'sneaky', paths: [wd.dirs['engineering']!], semantic: false }] }));
    const viaFiles = createLibrarian({ allowedCorpora: ['sales'], env: wd.env, cwd: proj }); expect((await viaFiles.list()).map((x) => x.id)).toEqual(['sales']);
    const viaConfig = createLibrarian({ allowedCorpora: ['sales'], env: wd.env, cwd: wd.dirs['engineering']!, config: wd.cfg }); expect((await viaConfig.list()).map((x) => x.id)).toEqual(['sales']);
    expect((await viaConfig.search(Q.eng)).hits).toEqual([]);
  });
  it('ids with path separators, other cases and look-alike letters name nothing, in every call', async () => {
    const l = make(['sales']); const hit = (await l.search(Q.sales)).hits[0]!;
    const ids = ['../' + DENIED, 'sales/../' + DENIED, './sales', 'sales/', '/sales', 'sales\\', 'SALES', 'Sales', 'sаles', 'sales\u0000', 'sales\n', ' sales', 'sales ', '*', 'sales*', 'sal', DENIED.toUpperCase(), 'sales' + '\u200b'];
    for (const id of ids) {
      for (const f of [() => l.search(Q.sales, { corpus: id }), () => l.answer(Q.sales, { corpus: id }), () => l.refresh(id), () => l.doctor(id), () => l.open({ ...hit, corpus: id })]) {
        const e = await caught(async () => f()); expect(e.code, JSON.stringify(id)).toBe('unknown_corpus');
        expect(e.message.startsWith('No library "') && e.message.endsWith('". Known: sales.'), JSON.stringify(e.message)).toBe(true);   // the id the caller typed, and the one library it may see
      }
    }
  });
});

describe('open() with a hit the caller made up', () => {
  it('refuses a hit of another library, a hit whose file lies outside its library, a link out of the library, and a malformed hit', async () => {
    const l = make(['sales']); const good = (await l.search(Q.sales)).hits[0]!; const secret = path.join(wd.dirs['engineering']!, 'deploy.md');
    expect(l.open(good).path).toBe(good.file);
    expect((await caught(() => l.open({ ...good, corpus: DENIED }))).code).toBe('unknown_corpus');
    expect((await caught(() => l.open({ ...good, corpus: 'support' }))).code).toBe('unknown_corpus');
    const outside = await caught(() => l.open({ ...good, file: secret })); expect(outside.code).toBe('invalid_argument'); expect(outside.message).toBe('That hit does not belong to library "sales".'); expect(outside.message).not.toContain('engineering');
    expect((await caught(() => l.open({ ...good, loc: { src: secret, page: 3 } }))).code).toBe('invalid_argument');
    expect((await caught(() => l.open({ ...good, file: path.join(wd.dirs['sales']!, '..', 'engineering-' + CANARY.toLowerCase(), 'deploy.md') }))).code).toBe('invalid_argument');
    fs.symlinkSync(wd.dirs['engineering']!, path.join(wd.dirs['sales']!, 'out'));   // a link inside the library that leads to another one
    expect((await caught(() => l.open({ ...good, file: path.join(wd.dirs['sales']!, 'out', 'deploy.md') }))).code).toBe('invalid_argument');
    for (const bad of [null, undefined, 5, 'x', {}, { corpus: 'sales' }, { corpus: 5, file: good.file }, { corpus: 'sales', file: good.file, loc: {} }, { corpus: 'sales', file: good.file, loc: { src: 5 } }]) expect((await caught(() => l.open(bad as never))).code, JSON.stringify(bad)).toBe('invalid_argument');
  });
  it('a hit that says it is "open"-able elsewhere is not believed: only the location and the file count', async () => {
    const l = make(['sales']); const good = (await l.search(Q.sales)).hits[0]!; const forged = { ...good, open: { path: path.join(wd.dirs['engineering']!, 'deploy.md'), hint: 'x' } } as LibrarianHit;
    expect(l.open(forged).path).toBe(good.file);
  });
});

describe('instances in one process', () => {
  it('different lists, concurrent calls, shared module state (the sgrep health record, the index and BM25 caches): nothing leaks across', async () => {
    // a semantic leg that really runs, so the module-level health record fills with both instances' folders
    const sgrep = path.join(wd.tmp, 'sgrep-ok'); fs.writeFileSync(sgrep, '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
    const env = { ...wd.env, SGREP: sgrep } as NodeJS.ProcessEnv; const config = { ...wd.cfg, corpora: wd.cfg.corpora.map((c) => { const { semantic: _s, ...rest } = c; void _s; return rest; }) };
    const mk = (allowed: string[]) => createLibrarian({ allowedCorpora: allowed, env, cwd: wd.tmp, config });
    const A = mk([DENIED]); const B = mk(['sales']); const C = mk(['support', 'sales']); const rounds = 4;
    const jobs: Array<Promise<unknown>> = [];
    for (let i = 0; i < rounds; i++) jobs.push(A.search(Q.eng), B.search(Q.sales), C.answer(Q.support), A.list(), B.list(), C.list(), B.doctor(), A.doctor(), C.search(Q.sales), B.answer(Q.eng), A.search(Q.sales));
    const out = (await Promise.all(jobs)).map((x) => JSON.stringify(x));
    const of = (n: number) => out.filter((_, i) => i % 11 === n);
    // A = [DENIED] (jobs 0, 3, 7, 10); B = ['sales'] (1, 4, 6, 9); C = ['support','sales'] (2, 5, 8)
    for (const j of [0, 3, 7, 10]) for (const s of of(j)) { expect(s).toContain(DENIED); expect(s).not.toMatch(/docs\/(sales|support)\b/); expect(s).not.toContain('"id":"sales"'); }
    for (const j of [1, 4, 6, 9]) for (const s of of(j)) { expect(s).not.toMatch(/engineering/i); expect(s).not.toMatch(/docs\/support\b/); expect(s.toLowerCase()).not.toContain(CANARY.toLowerCase()); }
    for (const j of [2, 5, 8]) for (const s of of(j)) { expect(s).not.toMatch(/engineering/i); expect(s.toLowerCase()).not.toContain(CANARY.toLowerCase()); }
    // the module-level record has seen every folder the instances probed ...
    const roots = Object.keys(semanticHealth()); expect(roots.some((r) => r.includes('engineering'))).toBe(true); expect(roots.some((r) => r.endsWith(path.join('docs', 'sales')))).toBe(true);
    // ... and still no instance reports a folder of a library it may not see
    const d = await B.doctor(); expect(JSON.stringify(d)).not.toMatch(/engineering/i); expect(d.corpora.map((c) => c.id)).toEqual(['sales']); expect(d.libraries.map((l) => l.id)).toEqual(['sales']);
    expect(d.configRead).toEqual([]);
  });
});

describe('one instance, its own copy of the world', () => {
  it('two instances over different explicit configs do not share a configuration', async () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-api-other-')); try {
      fs.writeFileSync(path.join(other, 'a.md'), '# Alpha\n\nThe alpha handbook says the zebra crossing opens at nine every morning without exception.\n');
      const one = createLibrarian({ config: { corpora: [{ id: 'alpha', paths: [other], semantic: false }], storeDir: path.join(other, 'store') }, env: wd.env, cwd: wd.tmp });
      const two = createLibrarian({ config: wd.cfg, allowedCorpora: ['sales'], env: wd.env, cwd: wd.tmp });
      expect((await one.list()).map((x) => x.id)).toEqual(['alpha']); expect((await two.list()).map((x) => x.id)).toEqual(['sales']);
      expect((await one.search('zebra crossing opens at nine')).hits[0]?.corpus).toBe('alpha'); expect((await two.search('zebra crossing opens at nine')).hits).toEqual([]);
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  });
});

describe('the lower-level functions take the same list (the choke point is below the API)', () => {
  it('loadConfig, libraryStatus, doctorReport, describeScope and refreshCorpus see only the allowed libraries; add, remove and scope are refused and write nothing', async () => {
    const reg = path.join(wd.home, '.cortex', 'corpora.json'); const before = fs.readFileSync(reg, 'utf8'); const opt = { env: wd.env, cwd: wd.tmp, builtinDir: null as null };
    expect(loadConfig(wd.env, wd.tmp, null, ['sales']).corpora.map((c) => c.id)).toEqual(['sales']); expect(loadConfig(wd.env, wd.tmp, null, []).corpora).toEqual([]); expect(loadConfig(wd.env, wd.tmp, null).corpora).toHaveLength(4);
    const st = libraryStatus(wd.tmp, { ...opt, allowedCorpora: ['sales'] }); expect(st.registered).toBe(1); expect(st.libraries.map((l) => l.id)).toEqual(['sales']); const text = formatStatus(st) + JSON.stringify(st); expect(text).not.toMatch(/engineering|support/i);
    const cfg = loadConfig(wd.env, wd.tmp, null); const d = doctorReport(cfg, { env: wd.env, cwd: wd.tmp, allowedCorpora: ['sales'] }); expect(d.libraries.map((l) => l.id)).toEqual(['sales']); expect(JSON.stringify(d)).not.toMatch(/engineering|support/i); expect(d.configRead).toEqual([]);
    const sc = describeScope(wd.tmp, { ...opt, allowedCorpora: ['sales'] }); expect(sc.corpora.map((c) => c.id)).toEqual(['sales']); expect(sc.message).not.toMatch(/engineering|support/i);
    const r = await refreshCorpus(undefined, { ...opt, allowedCorpora: ['sales'] }); expect(r.map((x) => x.id)).toEqual(['sales']); expect(fs.existsSync(path.join(wd.store, 'support'))).toBe(false);
    await expect(refreshCorpus(DENIED, { ...opt, allowedCorpora: ['sales'] })).rejects.toThrow(/^No corpus ".*" is registered\. Known: sales\.$/s);
    for (const f of [() => addCorpus({ path: wd.dirs['support']!, id: 'extra', ...opt, allowedCorpora: ['sales'] }), () => removeCorpus('sales', { ...opt, allowedCorpora: ['sales'] }), () => removeCorpus(DENIED, { ...opt, allowedCorpora: ['sales'] }), () => setCorpusScope('sales', true, { ...opt, allowedCorpora: ['sales'] })]) {
      const e = await f().then(() => null, (x: unknown) => x); expect(e).toBeInstanceOf(SetupError); expect((e as SetupError).code).toBe('read-only'); expect((e as SetupError).message).toBe(((e as SetupError).message.match(/^The librarian is limited to a fixed set of libraries here, so it will not .+\.$/) ?? [''])[0]);
    }
    expect(fs.readFileSync(reg, 'utf8')).toBe(before);   // nothing was written
  });
  it('restrictConfig only narrows: a second, wider list cannot widen a restricted configuration', () => {
    const base = loadConfig(wd.env, wd.tmp, null); const once = restrictConfig(base, ['sales']); const twice = restrictConfig(once, ['sales', 'support']);
    expect(twice.corpora.map((c) => c.id)).toEqual(['sales']); expect(twice.allowedCorpora).toEqual(['sales']); expect(restrictConfig(base, undefined)).toBe(base); expect(restrictConfig(once, undefined)).toBe(once);
  });
});
