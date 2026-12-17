// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The programmatic API (createLibrarian): parity with the CLI (`search --json`, `ask --json`) and with the MCP read operation, the options and their errors, list / refresh / doctor / open, the neural leg
// (through a fake embedding server on 127.0.0.1), the answer model (a fake chat server on 127.0.0.1) and the sensitive-library rule. Synthetic libraries only (world.ts).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { CONTRACT_VERSION, createLibrarian, LibrarianError, openLibrary, type LibrarianHit } from '../../src/index.js';
import { runReadOp } from '../../src/ops.js';
import { embedIndex } from '../../src/neural.js';
import { resetCaches } from '../../src/store.js';
import { FakeEmbeddingServer } from '../embedding/fakeEmbeddingServer.js';
import { makeFx, PARAPHRASE, w } from '../embedding/fixture.js';
import { ole2Fixture } from '../extract/helpers.js';
import { makeWorld, Q, type World } from './world.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let cliFile: string; let wd: World;
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-facade-'))); cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
beforeEach(() => { resetCaches(); wd = makeWorld({ docx: true }); wd.writeRegistry(); });
afterEach(() => wd.cleanup());
const lib = (o: Parameters<typeof createLibrarian>[0] = {}) => createLibrarian({ env: wd.env, cwd: wd.tmp, ...o });
const cli = (args: string[]) => { const r = spawnSync(process.execPath, [cliFile, ...args], { cwd: wd.tmp, env: wd.env, encoding: 'utf8', timeout: 30000 }); if (r.status !== 0) throw new Error(`cli ${args.join(' ')} exited ${r.status}: ${r.stderr}`); return JSON.parse(r.stdout) as Record<string, any>; };
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** the hits as `search --json` prints them: the API's own additions (docKey, alsoIn) taken off, after checking docKey is the library-relative path of the original file */
// The facade differs from the CLI's `search --json` in two ways: `docKey` (added in 0.4.0) and, since 0.6.0, a `cite` on EVERY hit (the CLI and MCP outputs give a text passage no `cite`). Both are taken off here so the rest is still compared field for field; the new `cite` has its own golden (tests/contract/golden/v1-pdfcopy/textCite.json) and test (tests/pdfcopy/facade.test.ts).
const asCli = (hits: LibrarianHit[]) => hits.map(({ docKey, alsoIn: _a, ...h }) => { void _a; expect(docKey).toBe(h.rel); if (!h.loc) { expect(typeof h.cite === 'string' && h.cite.length > 0).toBe(true); const { cite: _c, ...rest } = h; void _c; return rest; } return h; });
const caught = async (p: Promise<unknown> | (() => unknown)): Promise<LibrarianError> => { try { await (typeof p === 'function' ? p() : p); } catch (e) { if (e instanceof LibrarianError) return e; throw e; } throw new Error('did not throw'); };

describe('contract version and the typed error', () => {
  it('CONTRACT_VERSION is 1; a LibrarianError carries its code and serialises to {code, message}', () => {
    expect(CONTRACT_VERSION).toBe(1);
    const e = new LibrarianError('failed', 'x'); expect(e).toBeInstanceOf(Error); expect(e.name).toBe('LibrarianError'); expect(JSON.parse(JSON.stringify(e))).toEqual({ code: 'failed', message: 'x' });
  });
});

describe('search and answer give what the CLI gives', () => {
  beforeEach(async () => { await lib().refresh('policies'); });   // the Word library is extracted before anything searches it
  it('search: the hits are those of `nexus-librarian search --json`, field for field, text passages and a Word passage alike', async () => {
    const l = lib();
    for (const [q, cliArgs, opts] of [[Q.sales, [], {}], [Q.policy, [], {}], [Q.eng, ['--corpus', 'engineering'], { corpus: 'engineering' }], [Q.support, ['-k', '2', '--all'], { k: 2, all: true }], ['calibration records ten years', [], {}]] as Array<[string, string[], Record<string, unknown>]>) {
      const want = cli(['search', q, '--json', ...cliArgs]); const got = await l.search(q, opts);
      expect(asCli(got.hits), q).toEqual(want['hits']); expect(got.searched, q).toEqual(want['searched']); expect(got.notSearched).toEqual((want['notSearched'] as Array<{ id: string }>).map((x) => x.id));
      expect(got.query).toBe(q); expect(got.hits.length, q).toBeGreaterThan(0);
    }
    const doc = (await l.search(Q.policy)).hits[0]!; expect(doc).toMatchObject({ corpus: 'policies', rel: 'Quality Policy.docx', cite: 'Quality Policy.docx › Calibration › Gauges', loc: { headingPath: ['Calibration', 'Gauges'] }, open: { path: path.join(wd.dirs['policies']!, 'Quality Policy.docx') } });
  });
  it('search: the same passages as the MCP read operation (corpus_search), mapped field for field', async () => {
    const l = lib(); const tool = await runReadOp(openLibrary(wd.cfg, wd.env), 'search', { query: Q.policy, all: true }) as { searched: string[]; hits: Array<Record<string, unknown>> };
    const got = await l.search(Q.policy);
    expect(got.hits.map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: h.text.slice(0, 700), ...(h.loc ? { loc: h.loc, ...(h.cite ? { cite: h.cite } : {}), open: h.open } : {}) }))).toEqual(tool.hits);
    expect(got.searched).toEqual(tool.searched);
  });
  it('answer: the answer, its sources and its hits are those of `nexus-librarian ask --json`', async () => {
    const l = lib(); const want = cli(['ask', Q.policy, '--json']); const got = await l.answer(Q.policy);
    expect(got.answer).toEqual(want['answer']); expect(got.sources).toEqual(want['sources']); expect(asCli(got.hits)).toEqual(want['hits']); expect(got.searched).toEqual(want['searched']);
    expect(got.answer.mode).toBe('extractive'); expect(got.answer.text).toMatch(/twelve month/); expect(got.sources[0]).toMatchObject({ cite: 'Quality Policy.docx › Calibration › Gauges' });
    const none = await l.answer('recipe for sourdough bread with rye flour'); expect(none.hits).toEqual([]); expect(none.answer.text).toMatch(/No passage in /);
  });
  it('results are copies: changing one never changes what the next search returns', async () => {
    const l = lib(); const a = await l.search(Q.policy); a.hits[0]!.loc!.headingPath!.push('x'); a.hits[0]!.text = 'changed'; a.hits[0]!.via.push('semantic');
    const b = await l.search(Q.policy); expect(b.hits[0]!.loc!.headingPath).toEqual(['Calibration', 'Gauges']); expect(b.hits[0]!.text).not.toBe('changed'); expect(b.hits[0]!.via).toEqual(['bm25']);
  });
});

describe('the scope rule', () => {
  it('without an allow-list a library that is not in scope from the working directory is left out, named in notSearched, and reachable with all / corpus', async () => {
    const reg = JSON.parse(fs.readFileSync(path.join(wd.home, '.cortex', 'corpora.json'), 'utf8')) as { corpora: Array<Record<string, unknown>> };
    reg.corpora.push({ id: 'handbook', paths: [wd.dirs['support']!], root: wd.dirs['support']!, semantic: false, extensions: ['.md'] }); wd.writeRegistry(reg.corpora as never);
    const l = lib(); const r = await l.search(Q.support); expect(r.searched).not.toContain('handbook'); expect(r.notSearched).toEqual(['handbook']); expect(r.hits.every((h) => h.corpus === 'support')).toBe(true);
    expect((await l.search(Q.support, { all: true })).searched).toContain('handbook'); expect((await l.search(Q.support, { corpus: 'handbook' })).searched).toEqual(['handbook']);
    const inside = createLibrarian({ env: wd.env, cwd: wd.dirs['support']! }); expect((await inside.search(Q.support)).searched).toContain('handbook');
    const info = (await l.list()).find((x) => x.id === 'handbook')!; expect(info).toMatchObject({ inScope: false, everywhere: false, root: wd.dirs['support'] });
  });
  it('with an allow-list every library on it is searched, whatever the directory (the list is the scope), and nothing else', async () => {
    const reg = JSON.parse(fs.readFileSync(path.join(wd.home, '.cortex', 'corpora.json'), 'utf8')) as { corpora: Array<Record<string, unknown>> };
    reg.corpora.push({ id: 'handbook', paths: [wd.dirs['support']!], root: wd.dirs['support']!, semantic: false, extensions: ['.md'] }); wd.writeRegistry(reg.corpora as never);
    const l = lib({ allowedCorpora: ['handbook', 'sales'] }); const r = await l.search(Q.support); expect(r.searched).toEqual(['sales', 'handbook']); expect(r.notSearched).toEqual([]); expect(r.hits[0]).toMatchObject({ corpus: 'handbook' });
    expect((await l.list()).every((x) => x.inScope)).toBe(true);
    expect((await l.search(Q.sales, { corpus: 'sales' })).notSearched).toEqual([]);   // named: as in the CLI, nothing is second-guessed
  });
});

describe('options and errors', () => {
  it('k, lexical, corpus and the query are validated; a code and a stable message come back', async () => {
    const l = lib();
    for (const q of ['', '   ', 5, null, undefined, 'x'.repeat(2001)] as unknown[]) expect((await caught(l.search(q as string))).code, String(q).slice(0, 10)).toBe('invalid_argument');
    for (const o of [{ k: 0 }, { k: 1.5 }, { k: '3' }, { lexical: 'yes' }, { all: 1 }, { corpus: '' }, { corpus: 7 }, { filter: 'x' }, { filter: { corpora: 'sales' } }, { filter: { corpora: [1] } }, 'x', [1]]) expect((await caught(l.search(Q.sales, o as never))).code, JSON.stringify(o)).toBe('invalid_argument');
    expect((await caught(l.search(Q.sales, { k: 0 }))).message).toBe('k must be a whole number of at least 1.');
    expect((await l.search(Q.sales, { k: 500 })).hits.length).toBeLessThanOrEqual(20); expect((await l.search(Q.sales, { k: 1 })).hits).toHaveLength(1);
    for (const id of ['', 5, null] as unknown[]) { expect((await caught(l.refresh(id as string))).code).toBe('invalid_argument'); expect((await caught(l.doctor(id as string))).code).toBe('invalid_argument'); }
    expect((await caught(l.search(Q.sales, { corpus: 'nope' }))).message).toBe('No library "nope". Known: engineering, sales, support, policies.');
    expect((await caught(() => createLibrarian(null as never))).code).toBe('invalid_argument');
  });
  it('refresh under LIBRARIAN_READONLY=1 is read_only; a library whose folder is gone fails with failed', async () => {
    const ro = createLibrarian({ env: { ...wd.env, LIBRARIAN_READONLY: '1' } as NodeJS.ProcessEnv, cwd: wd.tmp }); const e = await caught(ro.refresh('sales')); expect(e.code).toBe('read_only'); expect(e.message).toMatch(/read-only/);
    expect((await ro.search(Q.sales)).hits.length).toBeGreaterThan(0);   // reading is fine
    fs.rmSync(wd.dirs['policies']!, { recursive: true, force: true }); const gone = await caught(lib().refresh('policies')); expect(gone.code).toBe('failed'); expect(gone.message).toMatch(/no longer exists/);
  });
});

describe('list, refresh, doctor, open', () => {
  it('list: one entry per visible library with its state; refresh makes the numbers appear', async () => {
    const l = lib(); const before = await l.list(); expect(before.map((x) => x.id)).toEqual(['engineering', 'sales', 'support', 'policies']);
    expect(before.find((x) => x.id === 'sales')).toMatchObject({ title: 'Sales handbook', files: null, chunks: null, lastIndexed: null, level: 1, inScope: true, everywhere: true });
    expect(before.find((x) => x.id === 'policies')).toMatchObject({ root: wd.dirs['policies'], everywhere: true }); expect(before.find((x) => x.id === 'sales')).not.toHaveProperty('root'); expect(before.find((x) => x.id === 'sales')).not.toHaveProperty('builtin');
    await l.refresh('sales'); const after = (await l.list()).find((x) => x.id === 'sales')!; expect(after).toMatchObject({ files: 1, level: 1 }); expect(after.chunks).toBeGreaterThan(0); expect(after.lastIndexed).toMatch(/^\d{4}-\d\d-\d\dT/); expect(after.levelNote).toContain('word matching');
  });
  it('refresh: counts files, extracted, unchanged, chunks and unreadable; a second run reads nothing', async () => {
    fs.writeFileSync(path.join(wd.dirs['policies']!, 'locked.docx'), ole2Fixture(true)); const l = lib();
    const a = await l.refresh('policies'); expect(a).toMatchObject({ id: 'policies', files: 3, extracted: 2, unchanged: 0, unreadable: 1 }); expect(a.chunks).toBeGreaterThan(2); expect(typeof a.ms).toBe('number');
    const b = await l.refresh('policies'); expect(b).toMatchObject({ files: 3, extracted: 0, unchanged: 3, unreadable: 1, chunks: a.chunks });
    fs.appendFileSync(path.join(wd.dirs['policies']!, 'notes.md'), '\n## More\nThe certificates of the measuring tools are renewed every spring by an outside laboratory.\n');
    const c = await l.refresh('policies'); expect(c).toMatchObject({ files: 3, extracted: 0, unchanged: 2 }); expect(c.chunks).toBeGreaterThan(a.chunks);
    expect((await l.search('certificates measuring tools renewed spring outside laboratory')).hits[0]).toMatchObject({ corpus: 'policies', rel: 'notes.md' });
  });
  it('doctor: the doctor JSON, for every visible library or for one', async () => {
    const l = lib(); const d = await l.doctor(); expect(d.ok).toBe(true); expect(d.libraries.map((x) => x.id)).toEqual(['engineering', 'sales', 'support', 'policies']); expect(d.corpora.map((x) => x.id)).toEqual(['engineering', 'sales', 'support', 'policies']);
    const one = await l.doctor('sales'); expect(one.corpora.map((x) => x.id)).toEqual(['sales']); expect(one.libraries.find((x) => x.id === 'engineering')).toMatchObject({ checked: false, state: 'not-checked' });
    expect(d.configRead).toEqual([path.join(wd.home, '.cortex', 'corpora.json')]);   // without an allow-list the files that were read are listed, as in the CLI
  });
  it('open: where to open the original of a Word hit and of a text hit', async () => {
    const l = lib(); await l.refresh('policies'); const doc = (await l.search(Q.policy)).hits[0]!; const t = l.open(doc);
    expect(t).toEqual({ path: path.join(wd.dirs['policies']!, 'Quality Policy.docx'), headingPath: ['Calibration', 'Gauges'], hint: 'Open Quality Policy.docx and find the heading "Gauges".' });
    const txt = (await l.search(Q.sales)).hits[0]!; expect(l.open(txt)).toEqual({ path: path.join(wd.dirs['sales']!, 'pricing.md'), headingPath: ['Pricing rules', 'Discount approval'], hint: `Open pricing.md and find the heading "Discount approval" (lines ${txt.start}-${txt.end}).` });
    const paged = { ...doc, loc: { src: doc.loc!.src, page: 7 } } as LibrarianHit; expect(l.open(paged)).toMatchObject({ path: doc.loc!.src, page: 7 }); expect(l.open(paged).hint).toContain('around page 7');
  });
});

describe('the neural leg through the API', () => {
  const server = new FakeEmbeddingServer();
  beforeAll(async () => { await server.start(); }); afterAll(async () => { await server.stop(); });
  it('a paraphrase only the vectors can find is found by search() and answer(); an endpoint that fails gives a note, not an error', async () => {
    const fx = makeFx(scratch, server.baseUrl); const cfg = fx.cfg(); await embedIndex(cfg.corpora[0]!, cfg, fx.store, fx.env, { sleep: async () => undefined });
    const l = createLibrarian({ env: fx.env, cwd: fx.home });
    const r = await l.search(PARAPHRASE); expect(r.hits[0]).toMatchObject({ rel: 'fire.md', via: ['semantic'], cover: 0 }); expect(r.note).toBeUndefined();
    expect((await l.answer(PARAPHRASE)).hits[0]).toMatchObject({ rel: 'fire.md' });
    expect((await l.search(PARAPHRASE, { lexical: true })).hits).toEqual([]);
    server.mode = 'status500'; const down = await l.search(PARAPHRASE); expect(down.hits).toEqual([]); expect(down.note).toMatch(/Neural embeddings were not used for handbook: the endpoint failed/); server.mode = 'ok';
    expect((await l.list())[0]).toMatchObject({ id: 'handbook', level: 2 }); expect((await l.doctor('handbook')).corpora[0]).toMatchObject({ level: 2, neural: { state: 'ok' } });
  });
});

describe('the answer model and the sensitive rule', () => {
  let chat: http.Server; let port = 0; const seen: string[] = [];
  beforeAll(async () => { chat = http.createServer((req, res) => { const b: Buffer[] = []; req.on('data', (c: Buffer) => b.push(c)); req.on('end', () => { seen.push(Buffer.concat(b).toString('utf8')); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'Quotes above ten percent need the regional director [1].' } }] })); }); }); await new Promise<void>((r) => chat.listen(0, '127.0.0.1', r)); port = (chat.address() as { port: number }).port; });
  afterAll(async () => { chat.closeAllConnections?.(); await new Promise<void>((r) => chat.close(() => r())); });
  it('a configured answer model on this machine writes the answer (mode "model"); the sources stay the numbered passages', async () => {
    const l = createLibrarian({ env: wd.env, cwd: wd.tmp, config: { ...wd.cfg, answer: { provider: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'fake' } } });
    const a = await l.answer(Q.sales); expect(a.answer).toMatchObject({ mode: 'model', text: 'Quotes above ten percent need the regional director [1].' }); expect(a.sources[0]!.rel).toBe('pricing.md'); expect(seen.at(-1)).toContain('regional director');
  });
  it('a sensitive library never sends a passage to a model outside this machine or a private network: the answer stays extractive and says so (no request is made)', async () => {
    const n = seen.length; const cfg = { ...wd.cfg, answer: { provider: 'openai-compatible' as const, baseUrl: 'http://answers.example.invalid/v1', model: 'fake' }, corpora: wd.cfg.corpora.map((c) => (c.id === 'sales' ? { ...c, sensitive: true } : c)) };
    const l = createLibrarian({ env: wd.env, cwd: wd.tmp, config: cfg }); const a = await l.answer(Q.sales, { corpus: 'sales' });
    expect(a.answer.mode).toBe('extractive'); expect(a.answer.note).toMatch(/marked sensitive/); expect((await l.list()).find((x) => x.id === 'sales')).toMatchObject({ sensitive: true }); expect(seen.length).toBe(n);
  });
});
