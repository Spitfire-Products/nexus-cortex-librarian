// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Reranking through `Library.searchAsync` and `ask`, against a fake reranker on 127.0.0.1 (both vendor shapes and the `{ results: [{ index, score }] }` variant): the blend at 0, 0.5 and 1, the topN cut, the table rule,
// every kind of failure (the fused order stays, the reason is visible, the answer still comes), the timeout, the privacy refusal, the key, the kill switch, the synchronous path that stays exactly as it was.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openLibrary } from '../../src/library.js';
import { search } from '../../src/retrieve.js';
import { arrangeWindow, blendOrder } from '../../src/rerank.js';
import { FakeRerankServer, type RerankMode, type RerankShape } from './fakeRerankServer.js';
import { KEY, makeRx, Q, rels, type Rx, type Spec } from './fixture.js';

let scratch: string; const server = new FakeRerankServer();
beforeAll(async () => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rerank-')); await server.start(); });
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { server.mode = 'ok'; server.shape = 'cohere'; server.delayMs = 2000; server.reset(); server.scores = (n) => Array.from({ length: n }, (_, i) => (i + 1) / (n + 1)); });
afterEach(() => { server.reset(); });

const rx = (spec: Spec = {}): Rx => makeRx(scratch, server.baseUrl, spec);
/** the library of the same configuration WITHOUT the rerank block: what the search gave before there was a reranker */
const bare = (f: Rx) => { const { rerank: _r, ...rest } = f.cfg(); void _r; return openLibrary(rest, f.env); };
const fusedOf = async (f: Rx, k = 8): Promise<string[]> => rels((await bare(f).searchAsync(Q, { k })).hits);

describe('a reranked search', () => {
  it.each(['cohere', 'tei', 'results-score'] as RerankShape[])('shape %s: the fused top is reordered by the blend, the reranker score rides on each passage, the list says which order it is in', async (shape) => {
    server.shape = shape; const f = rx({ rerank: { provider: shape === 'tei' ? 'tei' : 'cohere-compatible', blend: 1 } }); const fused = await fusedOf(f);
    expect(fused).toHaveLength(8);
    const r = await f.lib().searchAsync(Q, { k: 6 });
    // the reranker likes the later passages best; blend 1 = its order; the table rule keeps the fused top 3 (note: three places) and the other three go to the best of the reranker, shown in the reranker's order
    expect(rels(r.hits)).toEqual([fused[7], fused[6], fused[5], fused[2], fused[1], fused[0]]);
    expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3, 4, 5, 6]); expect(r.hits.every((h) => typeof h.rerankScore === 'number')).toBe(true);
    expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 8 }); expect(r.note).toBeUndefined();
    expect(server.requests).toBe(1); const body = server.seen[0]!.body; expect(server.seen[0]!.url).toBe('/rerank'); expect(server.seen[0]!.method).toBe('POST');
    expect(body['query']).toBe(Q); expect((body[shape === 'tei' ? 'texts' : 'documents'] as string[])).toHaveLength(8);
    if (shape !== 'tei') { expect(body['model']).toBe('fake-rr'); expect(body['top_n']).toBe(8); } else expect(body['truncate']).toBe(true);
    expect(server.seen[0]!.auth).toBe(`Bearer ${KEY}`);
    // the documents went in FUSED order (so position i of the request = fused rank i)
    const sent = (body[shape === 'tei' ? 'texts' : 'documents'] as string[]); sent.forEach((t, i) => expect(t).toContain(`Marker${fused[i]!.replace(/\D/g, '')}.`));
  });
  it('blend 0 is the fused order exactly (the reranker is called, its scores are shown); blend 1 the reranker order; 0.5 is neither', async () => {
    const f0 = rx({ rerank: { blend: 0 } }); const fused = await fusedOf(f0, 6);
    const r0 = await f0.lib().searchAsync(Q, { k: 6 }); expect(rels(r0.hits)).toEqual(fused); expect(server.requests).toBe(1); expect(r0.hits.every((h) => h.rerankScore !== undefined)).toBe(true); expect(r0.rerank).toMatchObject({ state: 'ok', blend: 0 });
    server.scores = (n) => Array.from({ length: n }, (_, i) => [0.1, 0.9, 0.5, 0.2, 0.3, 0.4, 0.6, 0.05][i] ?? 0);
    const all = await fusedOf(f0, 8);
    const expected = (b: number, k: number): string[] => arrangeWindow(blendOrder([0.1, 0.9, 0.5, 0.2, 0.3, 0.4, 0.6, 0.05], b), 8, k).map((i) => all[i]!);
    const r1 = await rx({ rerank: { blend: 1 } }).lib().searchAsync(Q, { k: 3 }); expect(rels(r1.hits)).toEqual(expected(1, 3)); expect(rels(r1.hits)[0]).toBe(all[1]);
    const rh = await rx({ rerank: { blend: 0.5 } }).lib().searchAsync(Q, { k: 6 }); expect(rels(rh.hits)).toEqual(expected(0.5, 6)); expect(rels(rh.hits)).not.toEqual(all.slice(0, 6));
    expect(rh.hits.find((h) => h.rel === all[1])!.rerankScore).toBe(0.9);
  });
  it('only the top topN passages are sent and reranked; the rest keep their fused order after them', async () => {
    const f = rx({ rerank: { topN: 4, blend: 1 } }); const fused = await fusedOf(f);
    const r = await f.lib().searchAsync(Q, { k: 6 });
    expect((server.seen[0]!.body['documents'] as string[])).toHaveLength(4); expect(r.rerank).toMatchObject({ candidates: 4 });
    expect(rels(r.hits)).toEqual([fused[3], fused[2], fused[1], fused[0], fused[4], fused[5]]); expect(r.hits.map((h) => h.rerankScore !== undefined)).toEqual([true, true, true, true, false, false]);
  });
  it('maxChars cuts what is sent (the heading and the start of the passage)', async () => {
    const f = rx({ rerank: { maxChars: 150 } }); await f.lib().searchAsync(Q, { k: 6 });
    const docs = server.seen[0]!.body['documents'] as string[]; expect(docs.every((d) => d.length <= 150)).toBe(true); expect(docs[0]!.startsWith('Gauge note')).toBe(true);
  });
  it('the table rule: a table the reranker scores 0 is still in the answer window when it was high in the fused list', async () => {
    const f = rx({ rerank: { blend: 1 }, table: true }); const fused = rels((await bare(f).searchAsync(Q, { k: 9 })).hits); const at = fused.indexOf('table.md');
    server.scores = (n, body) => (body['documents'] as string[]).map((d, i) => (d.includes('| Gauge |') ? 0 : 0.5 + i / (n * 4)));
    const r = await f.lib().searchAsync(Q, { k: 6 });
    expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThan(3);                                    // (the fixture: the table is among the 3 best of the fused list)
    expect(rels(r.hits)).toContain('table.md'); expect(r.hits.find((h) => h.rel === 'table.md')!.rerankScore).toBe(0);
    // and a table that was LOW in the fused list does not get a place only because of the rule: it is judged by the reranker like any passage
    expect(rels(r.hits).slice(0, 3)).not.toContain('table.md');                                          // the reranker put it last of the window
  });
  it('a search with one passage, or a words-only search, makes no call', async () => {
    const f = rx({ rerank: {} }); await f.lib().searchAsync(Q, { k: 6, lexical: true }); expect(server.requests).toBe(0);
    const one = rx({ rerank: {} }); const solo = path.join(one.home, 'solo'); fs.mkdirSync(solo); fs.copyFileSync(path.join(one.docs, 'note1.md'), path.join(solo, 'note1.md')); const raw = JSON.parse(fs.readFileSync(path.join(one.home, '.cortex/corpora.json'), 'utf8')) as { corpora: Array<{ paths: string[] }> }; raw.corpora[0]!.paths = [solo]; fs.writeFileSync(path.join(one.home, '.cortex/corpora.json'), JSON.stringify(raw));
    const r = await one.lib().searchAsync(Q, { k: 6 }); expect(r.hits).toHaveLength(1); expect(server.requests).toBe(0); expect(r.rerank).toMatchObject({ state: 'skipped', order: 'fused' });
  });
});

describe('the synchronous path and a library with no block stay exactly as they were', () => {
  it('Library.search, retrieve.search and a words-only search make no call and carry no rerank field', async () => {
    const f = rx({ rerank: {} }); const lib = f.lib(); const base = bare(f);
    expect(lib.search(Q, { k: 6 })).toEqual(base.search(Q, { k: 6 })); expect(search(f.corpus(), Q, 6, f.store, f.env)).toEqual(base.search(Q, { k: 6 }));
    expect(JSON.stringify(lib.search(Q))).not.toContain('rerankScore'); expect(server.requests).toBe(0);
  });
  it('with no `rerank` block searchAsync returns exactly the synchronous result: no `rerank` key, no `note`, no extra field on a hit', async () => {
    const f = rx({ rerank: null }); const lib = f.lib(); const a = await lib.searchAsync(Q, { k: 6 });
    expect(a).toEqual({ hits: lib.search(Q, { k: 6 }) }); expect(Object.keys(a)).toEqual(['hits']); expect(JSON.stringify(a)).not.toMatch(/rerankScore|"rerank"|rerank:/);
    const ask = await lib.ask(Q); expect(Object.keys(ask).sort()).toEqual(['answer', 'better', 'hits', 'plan']); expect(server.requests).toBe(0);
  });
});

describe('any failure keeps the fused order, says so, and the answer still comes', () => {
  const modes: Array<[RerankMode, RegExp]> = [
    ['status500', /HTTP 500/], ['status429', /HTTP 429/], ['status401', /HTTP 401: the endpoint refused the credentials/], ['notjson', /not JSON/], ['short', /scores for 8 passages/], ['long', /scores for 8 passages/], ['badindex', /not sent/], ['dupindex', /scored twice/],
    ['nullscore', /not a number/], ['empty', /0 scores for 8 passages/], ['noList', /no list of scores/], ['huge', /too large/],
  ];
  it.each(modes)('%s', async (mode, re) => {
    const f = rx({ rerank: { blend: 1 } }); const fused = await fusedOf(f, 6); server.mode = mode;
    const r = await f.lib().searchAsync(Q, { k: 6 });
    expect(rels(r.hits)).toEqual(fused); expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3, 4, 5, 6]); expect(r.hits.some((h) => h.rerankScore !== undefined)).toBe(false);
    expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused' }); expect(r.note).toMatch(/^rerank: failed \(/); expect(r.note).toMatch(re); expect(r.note).toMatch(/the fused order is kept\.$/);
    expect(JSON.stringify(r)).not.toContain(KEY);
    const a = await f.lib().ask(Q); expect(a.answer.text.length).toBeGreaterThan(0); expect(a.note).toMatch(/^rerank: failed/); expect(a.rerank).toMatchObject({ state: 'failed' }); expect(a.hits.map((h) => h.rel)).toEqual(rels((await bare(f).ask(Q)).hits));
  });
  it('a timeout: the call is cut at timeoutMs, the search returns in time with the fused order', async () => {
    const f = rx({ rerank: { timeoutMs: 300 } }); const fused = await fusedOf(f, 6); server.mode = 'slow'; server.delayMs = 4000;
    const t0 = Date.now(); const r = await f.lib().searchAsync(Q, { k: 6 }); expect(Date.now() - t0).toBeLessThan(2500);
    expect(rels(r.hits)).toEqual(fused); expect(r.note).toMatch(/^rerank: failed \(the endpoint did not answer within 0\.3 s\)/); expect(r.rerank).toMatchObject({ state: 'failed' });
  });
  it('an endpoint that refuses the connection', async () => {
    const dead = await new FakeRerankServer().start(); const url = dead.baseUrl; await dead.stop();
    const f = makeRx(scratch, url, { rerank: {} }); const r = await f.lib().searchAsync(Q, { k: 6 });
    expect(r.note).toMatch(/^rerank: failed \(cannot reach the endpoint( \(ECONNREFUSED\))?\)/); expect(rels(r.hits)).toEqual(await fusedOf(f, 6));
  });
  it('a wrong block is a failure that says what is wrong (nothing is sent); the search still answers', async () => {
    const f = rx({ rerank: { blend: 7 } }); const r = await f.lib().searchAsync(Q, { k: 6 });
    expect(r.note).toMatch(/^rerank: failed \(settings: blend must be/); expect(server.requests).toBe(0); expect(rels(r.hits)).toEqual(await fusedOf(f, 6));
  });
});

describe('privacy: passages leave the machine only to a private endpoint, or to a public https one the user chose', () => {
  const spy = () => { const calls: string[] = []; const fetchFn = (async (u: string) => { calls.push(String(u)); return new Response(JSON.stringify({ results: Array.from({ length: 8 }, (_, i) => ({ index: i, relevance_score: i / 10 })) })); }) as unknown as typeof fetch; return { calls, fetchFn }; };
  it('a public host without the opt-out is refused: no request, the fused order, a note that names no host', async () => {
    const f = rx({ rerank: { baseUrl: 'https://rerank.example.com/v2' } }); const s = spy(); const r = await f.lib({ rerankFetch: s.fetchFn }).searchAsync(Q, { k: 6 });
    expect(s.calls).toEqual([]); expect(r.note).toMatch(/^rerank: failed \(refused: the endpoint is not on this machine or a private network/); expect(r.note).not.toContain('example.com'); expect(JSON.stringify(r)).not.toContain('example.com');
    expect(rels(r.hits)).toEqual(await fusedOf(f, 6));
  });
  it('with "private": false and https it is used, at the URL that was configured', async () => {
    const f = rx({ rerank: { baseUrl: 'https://rerank.example.com/v2', private: false } }); const s = spy(); const r = await f.lib({ rerankFetch: s.fetchFn }).searchAsync(Q, { k: 6 });
    expect(s.calls).toEqual(['https://rerank.example.com/v2/rerank']); expect(r.rerank).toMatchObject({ state: 'ok' });
  });
  it('a sensitive library never sends to a public endpoint, whatever the setting says', async () => {
    const f = rx({ rerank: { baseUrl: 'https://rerank.example.com/v2', private: false }, corpus: { sensitive: true } }); const s = spy(); const r = await f.lib({ rerankFetch: s.fetchFn }).searchAsync(Q, { k: 6 });
    expect(s.calls).toEqual([]); expect(r.note).toMatch(/refused: a library read by this search is marked sensitive/);
    const ok = rx({ corpus: { sensitive: true }, rerank: {} }); await ok.lib().searchAsync(Q, { k: 6 }); expect(server.requests).toBe(1);   // a private endpoint is fine
  });
  it('http to a private-network host is used as it is, with no opt-out', async () => {
    const f = rx({ rerank: { baseUrl: 'http://10.1.2.3:8080' } }); const s = spy(); const r = await f.lib({ rerankFetch: s.fetchFn }).searchAsync(Q, { k: 6 });
    expect(s.calls).toEqual(['http://10.1.2.3:8080/rerank']); expect(r.rerank).toMatchObject({ state: 'ok' });
  });
});

describe('the key', () => {
  it('is read from the variable the block names, sent as a bearer token and nowhere else', async () => {
    const f = rx({ rerank: {} }); const r = await f.lib().searchAsync(Q, { k: 6 }); expect(server.seen[0]!.auth).toBe(`Bearer ${KEY}`); expect(JSON.stringify(r)).not.toContain(KEY); expect(JSON.stringify(server.seen[0]!.body)).not.toContain(KEY);
    expect(fs.readFileSync(path.join(f.home, '.cortex/corpora.json'), 'utf8')).not.toContain(KEY);   // the configuration holds the NAME of the variable
  });
  it('no variable named, or the variable not set: no Authorization header (and no error text about it unless the endpoint refuses)', async () => {
    const a = rx({ rerank: { apiKeyEnv: undefined } }); await a.lib().searchAsync(Q, { k: 6 }); expect(server.seen[0]!.auth).toBeUndefined();
    server.reset(); const b = rx({ rerank: {}, env: { RERANK_KEY: '' } }); await b.lib().searchAsync(Q, { k: 6 }); expect(server.seen[0]!.auth).toBeUndefined();
  });
  it('a refusal that echoes the key back never reaches the result, the note or the answer', async () => {
    server.mode = 'status401'; const f = rx({ rerank: {} }); const r = await f.lib().searchAsync(Q, { k: 6 }); const a = await f.lib().ask(Q);
    for (const x of [r, a]) expect(JSON.stringify(x)).not.toContain(KEY);
  });
});

describe('the kill switch and ask', () => {
  it('LIBRARIAN_NO_RERANK=1: no call, the fused order, and the result says it is off', async () => {
    const f = rx({ rerank: {}, env: { LIBRARIAN_NO_RERANK: '1' } }); const r = await f.lib().searchAsync(Q, { k: 6 });
    expect(server.requests).toBe(0); expect(rels(r.hits)).toEqual(await fusedOf(f, 6)); expect(r.rerank).toMatchObject({ state: 'off', order: 'fused' }); expect(r.note).toBe('rerank: off (switched off with LIBRARIAN_NO_RERANK=1); the fused order is kept.');
  });
  it('ask answers from the reranked passages: the [n] sources follow the blend order', async () => {
    const f = rx({ rerank: { blend: 1 } }); const fused = await fusedOf(f); const a = await f.lib().ask(Q, { k: 6 });
    expect(a.rerank).toMatchObject({ state: 'ok', order: 'blend' }); expect(a.hits.map((h) => h.rel)).toEqual([fused[7], fused[6], fused[5], fused[2], fused[1], fused[0]]);
    expect(a.answer.sources.map((s) => s.rel)).toEqual(a.hits.map((h) => h.rel)); expect(a.answer.sources.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6]); expect(a.answer.text).toContain('[1]'); expect(a.note).toBeUndefined();
  });
  it('a cross-library search reranks the merged list once', async () => {
    const f = rx({ rerank: {} }); const other = path.join(f.home, 'other'); fs.mkdirSync(other); fs.writeFileSync(path.join(other, 'x.md'), '# Other\n\n## Calibration interval\nThe calibration interval for the pin gauge in the other shop is yearly.\n');
    const raw = JSON.parse(fs.readFileSync(path.join(f.home, '.cortex/corpora.json'), 'utf8')) as { corpora: unknown[] }; raw.corpora.push({ id: 'other', paths: [other], semantic: false }); fs.writeFileSync(path.join(f.home, '.cortex/corpora.json'), JSON.stringify(raw));
    const r = await f.lib().searchAsync(Q, { k: 6, all: true }); expect(server.requests).toBe(1); expect((server.seen[0]!.body['documents'] as string[]).length).toBeGreaterThan(8); expect(new Set(r.hits.map((h) => h.corpus)).size).toBeGreaterThan(0);
  });
});
