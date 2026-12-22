// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.2: with a reranker, one result per document (`perDocument` / `dedupe`) is applied to the RERANKED order, not before the reranker. A library of invented notes, a fake reranker on 127.0.0.1 that scores a passage by the
// marker word in it, and the built-in reranker on a stand-in runtime. Everything lives in folders made with mkdtempSync under os.tmpdir().
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createLibrarian } from '../../src/index.js';
import { loadConfig } from '../../src/config.js';
import { closeLocalEmbedders } from '../../src/embed/localEmbedder.js';
import { openLibrary, type Library, type OpenLibraryOptions } from '../../src/library.js';
import { refineBy } from '../../src/perDocument.js';
import type { Hit } from '../../src/retrieve.js';
import { resetCaches } from '../../src/store.js';
import { fakeFactory, wordsOf, writeModelDir } from '../embedding/fakeLocal.js';
import { FakeRerankServer } from './fakeRerankServer.js';
import { KEY } from './fixture.js';

const Q = 'calibration interval for the pin gauge';
const dense = (n: number): string => 'Calibration interval pin gauge. '.repeat(n);
const section = (title: string, n: number, marker: string): string => `## ${title}\nThe calibration interval for the pin gauge. ${dense(n)}${marker}.\n\n`;
/** The measured case in small: `alpha.md` has a passage the words like best (xxxx) and one they like much less (yyyy); `bravo.md` stands between them in the fused order, `charlie.md` behind them. */
const SMALL: Record<string, string> = {
  'alpha.md': `# Alpha\n\n${section('Part one', 9, 'xxxx')}## Part two\nThe shop record says the pin gauge is checked once a year, and the calibration interval for it is written into the log book by the person on duty that week. yyyy.\n`,
  'bravo.md': `# Bravo\n\n${section('Notes', 3, 'bbbb')}`,
  'charlie.md': '# Charlie\n\n## Notes\nThe calibration interval of the pin gauge is noted on the wall chart of the second room, next to the door of the store, where everybody who comes in and looks up from the bench can read it without asking anybody about it first. cccc.\n',
};
const MARKS: Record<string, number> = { xxxx: 0.06, bbbb: 0.5, yyyy: 0.999, cccc: 0.2 };
/** more documents than a window of three, each with several passages */
const MANY: Record<string, string> = {
  'alpha.md': `# Alpha\n\n${section('A one', 12, 'a1a1')}${section('A two', 10, 'a2a2')}${section('A three', 8, 'a3a3')}`,
  'bravo.md': `# Bravo\n\n${section('B one', 6, 'b1b1')}${section('B two', 5, 'b2b2')}`,
  'charlie.md': `# Charlie\n\n${section('C one', 3, 'c1c1')}`,
  'delta.md': `# Delta\n\n${section('D one', 1, 'd1d1')}`,
};

let scratch: string; const server = new FakeRerankServer(); let marks: Record<string, number> = MARKS;
const markOf = (text: string): string => /\b(\w{4})\.\s*$/.exec(text.trim())?.[1] ?? '';
beforeAll(async () => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pdafter-')); await server.start(); });
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { resetCaches(); marks = MARKS; server.mode = 'ok'; server.shape = 'cohere'; server.reset(); server.scores = (_n, body) => ((body['documents'] ?? body['texts']) as string[]).map((d) => marks[markOf(d)] ?? 0.01); });
afterEach(async () => { await closeLocalEmbedders(); });

interface World { home: string; env: NodeJS.ProcessEnv; lib(o?: OpenLibraryOptions): Library; bare(): Library }
/** a library of `docs` with a `rerank` block (null = none) laid over a cohere-compatible one */
function world(docs: Record<string, string>, rerank: Record<string, unknown> | null = {}, env: Record<string, string> = {}): World {
  const home = fs.mkdtempSync(path.join(scratch, 'home-')); const dir = path.join(home, 'handbook'); fs.mkdirSync(dir); fs.mkdirSync(path.join(home, '.cortex'));
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), text);
  const e = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep'), RERANK_KEY: KEY, LIBRARIAN_NO_WORKER: '1', ...env } as NodeJS.ProcessEnv;
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), ...(rerank === null ? {} : { rerank: { provider: 'cohere-compatible', baseUrl: server.baseUrl, model: 'fake-rr', apiKeyEnv: 'RERANK_KEY', blend: 1, ...rerank } }), corpora: [{ id: 'handbook', paths: [dir], semantic: false, everywhere: true }] }));
  const cfg = () => loadConfig(e, home, null);
  return { home, env: e, lib: (o) => openLibrary(cfg(), e, o), bare: () => { const { rerank: _r, ...rest } = cfg(); void _r; return openLibrary(rest, e); } };
}
const ids = (hits: readonly { rel: string; text: string }[]): string[] => hits.map((h) => `${h.rel.replace('.md', '')}:${markOf(h.text)}`);
const one = { pool: 30, refine: refineBy('document')! };
/** what a per-document search gives without any reranker (0.13.1's result, and what a skipped or failed reranker still gives) */
const before = async (w: World, k = 6, opts: { pool: number; refine: (h: Hit[]) => Hit[] } = one): Promise<Hit[]> => (await w.bare().searchAsync(Q, { k, ...opts })).hits;

describe('one result per document with a reranker: the step runs on the reranked order', () => {
  it('the measured case: the fused order prefers passage X, the reranker passage Y, another document between them: the document is represented by Y, at the rank its score earns', async () => {
    const w = world(SMALL);
    expect(ids((await w.bare().searchAsync(Q, { k: 6 })).hits)).toEqual(['alpha:xxxx', 'bravo:bbbb', 'alpha:yyyy', 'charlie:cccc']);   // (the fused order)
    const r = await w.lib().searchAsync(Q, { k: 6, ...one });
    expect(ids(r.hits)).toEqual(['alpha:yyyy', 'bravo:bbbb', 'charlie:cccc']); expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3]); expect(r.hits[0]!.rerankScore).toBe(0.999);
    expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 4, perDocumentAfter: true, documentSlots: 3 }); expect(r.note).toBeUndefined();
    expect(server.requests).toBe(1); expect((server.seen[0]!.body['documents'] as string[]).map(markOf)).toEqual(['xxxx', 'bbbb', 'yyyy', 'cccc']);   // both passages of alpha were sent
    // at the default blend too (by rank: Y and the document between tie, the higher reranker score first), with the table rule at its default and off
    for (const keepFused of [undefined, 0]) expect(ids((await world(SMALL, { blend: 0.5, ...(keepFused === 0 ? { keepFused } : {}) }).lib().searchAsync(Q, { k: 6, ...one })).hits)).toEqual(['alpha:yyyy', 'bravo:bbbb', 'charlie:cccc']);
  });
  it('a search without the option is unchanged: passages, not documents, and no new field', async () => {
    const r = await world(SMALL).lib().searchAsync(Q, { k: 6 });
    expect(ids(r.hits)).toEqual(['alpha:yyyy', 'bravo:bbbb', 'charlie:cccc', 'alpha:xxxx']); expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 4 });
  });
  it('perDocument 2 keeps the two passages of a document that stand highest after reranking', async () => {
    marks = { a1a1: 0.1, a2a2: 0.8, a3a3: 0.9, b1b1: 0.5, b2b2: 0.4, c1c1: 0.3, d1d1: 0.2 };
    const r = await world(MANY, { keepFused: 0 }).lib().searchAsync(Q, { k: 20, pool: 60, refine: refineBy('none', 2)! });
    expect(ids(r.hits)).toEqual(['alpha:a3a3', 'alpha:a2a2', 'bravo:b1b1', 'bravo:b2b2', 'charlie:c1c1', 'delta:d1d1']);
  });
  it('twin copies of one document (stem): the copy with the passage the reranker rates highest is the one kept, the other is named in alsoIn', async () => {
    const w = world({ 'alpha.md': `# Alpha\n\n${section('Part', 9, 'xxxx')}`, 'alpha.txt': 'The calibration interval of the pin gauge is written into the log book of the shop by the person on duty that week. yyyy.\n', 'bravo.md': SMALL['bravo.md']! });
    const stem = { pool: 30, refine: refineBy('stem')! };
    expect((await before(w, 6, stem)).map((h) => [h.rel, h.alsoIn])).toEqual([['alpha.md', ['alpha.txt']], ['bravo.md', undefined]]);
    const r = await w.lib().searchAsync(Q, { k: 6, ...stem }); expect(r.hits.map((h) => [h.rel, h.alsoIn])).toEqual([['alpha.txt', ['alpha.md']], ['bravo.md', undefined]]);
    // the table rule follows the document to its other copy
    marks = { xxxx: 0.01, yyyy: 0.4, bbbb: 0.9 }; const k2 = await w.lib().searchAsync(Q, { k: 2, ...stem }); expect(k2.hits.map((h) => h.rel)).toEqual(['bravo.md', 'alpha.txt']);
  });
});

describe('without a reranker that answers, the per-document result is what it was', () => {
  const expected = ['alpha:xxxx', 'bravo:bbbb', 'charlie:cccc'];
  it('no `rerank` block: the best passage of each document in the fused order, no `rerank` object', async () => {
    const w = world(SMALL, null); const r = await w.lib().searchAsync(Q, { k: 6, ...one });
    expect(ids(r.hits)).toEqual(expected); expect(r).toEqual({ hits: w.lib().search(Q, { k: 6, ...one }) }); expect(server.requests).toBe(0);
  });
  it.each(['status500', 'status429', 'notjson', 'short'] as const)('a reranker that fails (%s): the fused per-document list, the same objects as without a reranker', async (mode) => {
    server.mode = mode; const w = world(SMALL); const r = await w.lib().searchAsync(Q, { k: 6, ...one });
    expect(r.hits).toEqual(await before(w)); expect(ids(r.hits)).toEqual(expected); expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused' }); expect(r.rerank).not.toHaveProperty('perDocumentAfter');
  });
  it('switched off, an unusable block, a words-only search: the same', async () => {
    const off = world(SMALL, {}, { LIBRARIAN_NO_RERANK: '1' }); const a = await off.lib().searchAsync(Q, { k: 6, ...one }); expect(a.hits).toEqual(await before(off)); expect(a.rerank).toMatchObject({ state: 'off' });
    const bad = world(SMALL, { topN: 999 }); const b = await bad.lib().searchAsync(Q, { k: 6, ...one }); expect(b.hits).toEqual(await before(bad)); expect(b.rerank).toMatchObject({ state: 'failed' });
    const lex = world(SMALL); const c = await lex.lib().searchAsync(Q, { k: 6, lexical: true, ...one }); expect(c.hits).toEqual(await before(lex)); expect(c.rerank).toMatchObject({ state: 'skipped' });
    for (const r of [a, b, c]) { expect(ids(r.hits)).toEqual(expected); expect(r.rerank).not.toHaveProperty('perDocumentAfter'); }
    expect(server.requests).toBe(0);
  });
  it('one document with two passages: the reranker is asked and chooses (before, one passage was left and nothing was sent)', async () => {
    const w = world({ 'alpha.md': SMALL['alpha.md']! }); const r = await w.lib().searchAsync(Q, { k: 6, ...one });
    expect(ids(r.hits)).toEqual(['alpha:yyyy']); expect(server.requests).toBe(1); expect(r.rerank).toMatchObject({ state: 'ok', candidates: 2, perDocumentAfter: true });
    server.reset(); server.mode = 'status500'; const f = await w.lib().searchAsync(Q, { k: 6, ...one }); expect(ids(f.hits)).toEqual(['alpha:xxxx']);
  });
});

describe('k, topN and keepFused', () => {
  const MARK_MANY = { a1a1: 0.1, a2a2: 0.2, a3a3: 0.9, b1b1: 0.3, b2b2: 0.7, c1c1: 0.8, d1d1: 0.4 };
  beforeEach(() => { marks = MARK_MANY; });
  it('k smaller and larger than the number of documents in the window', async () => {
    const w = world(MANY, { keepFused: 0 });
    expect(ids((await w.bare().searchAsync(Q, { k: 20 })).hits)).toEqual(['alpha:a1a1', 'alpha:a2a2', 'alpha:a3a3', 'bravo:b1b1', 'bravo:b2b2', 'charlie:c1c1', 'delta:d1d1']);
    const full = ['alpha:a3a3', 'charlie:c1c1', 'bravo:b2b2', 'delta:d1d1'];
    for (const k of [1, 2, 4, 10]) expect(ids((await w.lib().searchAsync(Q, { k, ...one })).hits), `k ${k}`).toEqual(full.slice(0, k));
  });
  it('the window is topN PASSAGES, not topN documents: one request, and documents beyond it follow in fused order without a score', async () => {
    const w = world(MANY, { keepFused: 0, topN: 4 }); const r = await w.lib().searchAsync(Q, { k: 6, ...one });
    expect(server.requests).toBe(1); expect((server.seen[0]!.body['documents'] as string[]).map(markOf)).toEqual(['a1a1', 'a2a2', 'a3a3', 'b1b1']); expect(r.rerank).toMatchObject({ candidates: 4 });
    expect(ids(r.hits)).toEqual(['alpha:a3a3', 'bravo:b1b1', 'charlie:c1c1', 'delta:d1d1']); expect(r.hits.map((h) => h.rerankScore !== undefined)).toEqual([true, true, false, false]); expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3, 4]);
  });
  it('keepFused keeps its meaning: the first documents of the fused order stay in the list, each with the passage the reranker rates highest', async () => {
    marks = { a1a1: 0.01, a2a2: 0.02, a3a3: 0.03, b1b1: 0.3, b2b2: 0.7, c1c1: 0.8, d1d1: 0.9 };
    const k2 = async (keepFused?: number): Promise<string[]> => ids((await world(MANY, keepFused === undefined ? {} : { keepFused }).lib().searchAsync(Q, { k: 2, ...one })).hits);
    expect(await k2(0)).toEqual(['delta:d1d1', 'charlie:c1c1']);
    expect(await k2()).toEqual(['delta:d1d1', 'alpha:a3a3']);   // default 3, never more than half of k: one place for the first document of the fused order
    expect(ids((await world(MANY).lib().searchAsync(Q, { k: 4, ...one })).hits)).toEqual(['delta:d1d1', 'charlie:c1c1', 'bravo:b2b2', 'alpha:a3a3']);
  });
  // (0.13.3) before, a protected passage the step kept was taken itself, which left a better passage of the same document out; a search without the option still protects the passage
  it('the table rule protects the DOCUMENT of the passage: also when the step keeps several of its passages, the best reranked one takes the place', async () => {
    marks = { a1a1: 0.01, a2a2: 0.9, a3a3: 0.8, b1b1: 0.3, b2b2: 0.7, c1c1: 0.6, d1d1: 0.5 };
    const r = await world(MANY).lib().searchAsync(Q, { k: 3, pool: 60, refine: refineBy('none', 20)! });
    expect(ids(r.hits)).toEqual(['alpha:a2a2', 'alpha:a3a3', 'bravo:b2b2']); expect(ids((await world(MANY).lib().searchAsync(Q, { k: 3 })).hits)).toContain('alpha:a1a1');
  });
});

describe('the answer and the programmatic API read the reduced reranked list', () => {
  it.each(['document', 'stem'] as const)('search() and answer() with dedupe %s: Y represents its document, the answer is made from it', async (dedupe) => {
    const w = world(SMALL); const api = createLibrarian({ config: loadConfig(w.env, w.home, null), env: w.env, cwd: w.home });
    const s = await api.search(Q, { dedupe }); expect(ids(s.hits)).toEqual(['alpha:yyyy', 'bravo:bbbb', 'charlie:cccc']); expect(s.rerank).toMatchObject({ state: 'ok', perDocumentAfter: true });
    const a = await api.answer(Q, { dedupe }); expect(ids(a.hits)).toEqual(ids(s.hits)); expect(a.rerank).toMatchObject({ perDocumentAfter: true });
    expect(a.sources.map((x) => x.start)).toEqual(a.hits.map((h) => h.start)); expect(a.answer.text).toContain('checked once a year'); expect(a.answer.text).not.toContain('pin gauge. xxxx');
  });
});

describe('every provider goes through the same step', () => {
  const expected = ['alpha:yyyy', 'bravo:bbbb', 'charlie:cccc'];
  it.each([['cohere-compatible', 'cohere'], ['tei', 'tei']] as const)('%s', async (provider, shape) => {
    server.shape = shape; const r = await world(SMALL, { provider }).lib().searchAsync(Q, { k: 6, ...one }); expect(ids(r.hits)).toEqual(expected); expect(r.rerank).toMatchObject({ state: 'ok', perDocumentAfter: true });
  });
  it('workers-ai', async () => {
    const s = http.createServer((req, res) => { const c: Buffer[] = []; req.on('data', (d: Buffer) => c.push(d)); req.on('end', () => { const body = JSON.parse(Buffer.concat(c).toString('utf8')) as { contexts: Array<{ text: string }> }; res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ result: { response: body.contexts.map((x, id) => ({ id, score: marks[markOf(x.text)] ?? 0.01 })) } })); }); });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    try {
      const r = await world(SMALL, { provider: 'workers-ai', baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}` }).lib().searchAsync(Q, { k: 6, ...one });
      expect(ids(r.hits)).toEqual(expected); expect(r.rerank).toMatchObject({ state: 'ok', perDocumentAfter: true });
    } finally { s.closeAllConnections?.(); await new Promise<void>((r) => s.close(() => r())); }
  });
  it('local (the built-in cross-encoder, on a stand-in runtime)', async () => {
    const names = Object.keys(MARKS); const modelDir = writeModelDir(path.join(scratch, 'model'), [...names, ...wordsOf(Q, ...Object.values(SMALL))]);   // the markers come first, so their token ids are 1000, 1001, ...
    const backend = fakeFactory({ score: (_q, p) => { const i = p.findIndex((t) => t >= 1000 && t < 1000 + names.length); return i < 0 ? -5 : MARKS[names[p[i]! - 1000]!]!; } });
    const w = world(SMALL, { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, modelDir, modelFile: 'model.onnx', threads: 1 });
    const r = await w.lib({ local: { backend, workerFile: null, cwd: scratch } }).searchAsync(Q, { k: 6, ...one });
    expect(ids(r.hits)).toEqual(expected); expect(r.rerank).toMatchObject({ state: 'ok', perDocumentAfter: true });
  });
});
