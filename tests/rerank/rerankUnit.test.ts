// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The reranking pieces on their own, with an injected `fetch` (no network at all): the settings and the privacy rule, the two request shapes and the three reply shapes, every kind of failure, the blend by rank, the
// window rule for tables, and the guarantee that the key never reaches an error, a note or a result.
import { describe, expect, it } from 'vitest';
import type { LibrarianConfig, RerankConfig } from '../../src/config.js';
import type { Hit } from '../../src/retrieve.js';
import { arrangeWindow, blendOrder, parseScores, rerankHits, rerankKilled, rerankScores, resolveRerank, RERANK_FUSED_KEEP, RerankError, type RerankSettings } from '../../src/rerank.js';
import { KEY } from './fixture.js';

const cfgOf = (rerank?: RerankConfig): LibrarianConfig => ({ corpora: [], ...(rerank ? { rerank } : {}) });
const GOOD: RerankConfig = { provider: 'cohere-compatible', baseUrl: 'http://127.0.0.1:8080', model: 'm', apiKeyEnv: 'RERANK_KEY' };
const settings = (o: Partial<RerankSettings> = {}): RerankSettings => ({ provider: 'cohere-compatible', baseUrl: 'http://127.0.0.1:8080', host: '127.0.0.1:8080', private: true, model: 'm', apiKeyEnv: 'RERANK_KEY', topN: 24, blend: 0.5, maxChars: 2000, timeoutMs: 6000, ...o });
const on = (r: ReturnType<typeof resolveRerank>): RerankSettings => { if (r.kind !== 'on') throw new Error(`not on: ${JSON.stringify(r)}`); return r.s; };
const hit = (i: number, o: Partial<Hit> = {}): Hit => ({ n: i + 1, corpus: 'c', file: `/x/f${i}.md`, rel: `f${i}.md`, heading: `H${i}`, start: 1, end: 3, text: `text ${i}`, score: 0.05 - i * 0.001, via: ['bm25'], cover: 1, ...o });
const reply = (body: unknown, status = 200): typeof fetch => (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch;

describe('settings and the privacy rule', () => {
  it('no block: none, whatever the libraries are', () => { expect(resolveRerank(cfgOf(), [{ sensitive: true }], {})).toEqual({ kind: 'none' }); });
  it('a good block resolves with the documented defaults', () => {
    const s = on(resolveRerank(cfgOf(GOOD), [], {}));
    expect(s).toMatchObject({ provider: 'cohere-compatible', baseUrl: 'http://127.0.0.1:8080', host: '127.0.0.1:8080', private: true, model: 'm', apiKeyEnv: 'RERANK_KEY', topN: 24, blend: 0.5, maxChars: 2000, timeoutMs: 6000 });
  });
  it('the provider defaults to cohere-compatible; tei needs no model; cohere-compatible does', () => {
    expect(on(resolveRerank(cfgOf({ baseUrl: 'http://localhost:8080', model: 'm' }), [], {})).provider).toBe('cohere-compatible');
    expect(on(resolveRerank(cfgOf({ provider: 'tei', baseUrl: 'http://localhost:8080' }), [], {})).provider).toBe('tei');
    expect(resolveRerank(cfgOf({ provider: 'cohere-compatible', baseUrl: 'http://localhost:8080' }), [], {})).toMatchObject({ kind: 'invalid', reason: expect.stringMatching(/model is required/) });
  });
  it.each([
    [{ ...GOOD, provider: 'openai' as never }, /provider must be/], [{ ...GOOD, baseUrl: undefined }, /baseUrl is required/], [{ ...GOOD, baseUrl: 'not a url' }, /not a valid URL/], [{ ...GOOD, baseUrl: 'ftp://127.0.0.1/' }, /http:\/\/ or https:\/\//],
    [{ ...GOOD, baseUrl: 'http://user:pw@127.0.0.1:8080' }, /user name or password/], [{ ...GOOD, apiKeyEnv: 'sk-live-' + 'abc def' }, /NAME of an environment variable/], [{ ...GOOD, topN: 1 }, /topN must be/], [{ ...GOOD, topN: 51 }, /topN must be/],
    [{ ...GOOD, blend: 1.5 }, /blend must be/], [{ ...GOOD, blend: -0.1 }, /blend must be/], [{ ...GOOD, maxChars: 10 }, /maxChars must be/], [{ ...GOOD, timeoutMs: 5 }, /timeoutMs must be/], [{ ...GOOD, private: 'no' as never }, /private must be/],
  ] as Array<[RerankConfig, RegExp]>)('an unusable block is invalid, with a sentence that names no key and no host: %#', (block, re) => {
    const r = resolveRerank(cfgOf(block), [], {}); expect(r.kind).toBe('invalid'); expect((r as { reason: string }).reason).toMatch(re); expect((r as { reason: string }).reason).not.toContain('pw@');
  });
  it('a public host is REFUSED without the opt-out ("private": false), and the sentence names no host', () => {
    const r = resolveRerank(cfgOf({ ...GOOD, baseUrl: 'https://rerank.example.com/v2' }), [], {});
    expect(r).toMatchObject({ kind: 'invalid', refusal: true, reason: expect.stringMatching(/not on this machine or a private network/) }); expect((r as { reason: string }).reason).not.toContain('example.com');
  });
  it('with the opt-out a public https host works; a public http host is still refused; a sensitive library refuses it whatever the setting says', () => {
    const pub: RerankConfig = { ...GOOD, baseUrl: 'https://rerank.example.com/v2', private: false };
    const s = on(resolveRerank(cfgOf(pub), [{ sensitive: false }], {})); expect(s.private).toBe(false); expect(s.host).toBe('rerank.example.com'); expect(s.baseUrl).toBe('https://rerank.example.com/v2');
    expect(resolveRerank(cfgOf({ ...pub, baseUrl: 'http://rerank.example.com' }), [], {})).toMatchObject({ kind: 'invalid', refusal: true, reason: expect.stringMatching(/needs https/) });
    expect(resolveRerank(cfgOf(pub), [{}, { sensitive: true }], {})).toMatchObject({ kind: 'invalid', refusal: true, reason: expect.stringMatching(/marked sensitive.*no setting lifts this/) });
  });
  it('a sensitive library may use a private-network endpoint', () => {
    for (const u of ['http://127.0.0.1:1', 'http://localhost:1', 'http://10.1.2.3:1', 'http://192.168.0.5', 'http://172.16.0.1', 'http://[::1]:9', 'http://box.local']) expect(resolveRerank(cfgOf({ ...GOOD, baseUrl: u }), [{ sensitive: true }], {}).kind, u).toBe('on');
  });
  it('the kill switch (1, true, yes, on) switches it off, with a reason; other values do not', () => {
    for (const v of ['1', 'true', 'YES', ' on ']) { expect(rerankKilled({ LIBRARIAN_NO_RERANK: v })).toBe(true); expect(resolveRerank(cfgOf(GOOD), [], { LIBRARIAN_NO_RERANK: v })).toMatchObject({ kind: 'off', killed: true, reason: expect.stringContaining('LIBRARIAN_NO_RERANK=1') }); }
    for (const v of ['', '0', 'false', 'no', 'off']) expect(rerankKilled({ LIBRARIAN_NO_RERANK: v })).toBe(false);
    expect(resolveRerank(cfgOf(), [], { LIBRARIAN_NO_RERANK: '1' })).toEqual({ kind: 'none' });   // no block: nothing to switch off, nothing to say
  });
});

describe('the request, and the three reply shapes', () => {
  it('cohere-compatible: POST {baseUrl}/rerank with { model, query, documents, top_n }, the key as a bearer token, no redirects', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const f = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ results: [{ index: 1, relevance_score: 0.9 }, { index: 0, relevance_score: 0.1 }] })); }) as unknown as typeof fetch;
    const scores = await rerankScores(settings(), 'q?', ['a', 'b'], { env: { RERANK_KEY: KEY }, fetchFn: f });
    expect(scores).toEqual([0.1, 0.9]);                                              // mapped back by index, not by the order of the reply
    expect(seen!.url).toBe('http://127.0.0.1:8080/rerank'); expect(seen!.init.method).toBe('POST'); expect(seen!.init.redirect).toBe('error');
    expect(JSON.parse(String(seen!.init.body))).toEqual({ model: 'm', query: 'q?', documents: ['a', 'b'], top_n: 2 });
    expect((seen!.init.headers as Record<string, string>)['authorization']).toBe(`Bearer ${KEY}`);
  });
  it('tei: { query, texts } (and truncate), a bare list of { index, score }; no key variable = no Authorization header', async () => {
    let body: Record<string, unknown> = {}; let headers: Record<string, string> = {};
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); headers = init.headers as Record<string, string>; return new Response(JSON.stringify([{ index: 0, score: 3.2 }, { index: 1, score: -4 }])); }) as unknown as typeof fetch;
    const scores = await rerankScores(settings({ provider: 'tei', model: undefined, apiKeyEnv: undefined }), 'q', ['a', 'b'], { env: { RERANK_KEY: KEY }, fetchFn: f });
    expect(scores).toEqual([3.2, -4]); expect(body).toEqual({ query: 'q', texts: ['a', 'b'], truncate: true }); expect(Object.keys(headers)).toEqual(['content-type']);
  });
  it('accepts { results: [{ index, score }] } too, and prefers relevance_score when both are present', () => {
    expect(parseScores({ results: [{ index: 1, score: 0.2 }, { index: 0, score: 0.7 }] }, 2)).toEqual([0.7, 0.2]);
    expect(parseScores([{ index: 0, relevance_score: 0.4, score: 9 }], 1)).toEqual([0.4]);
    expect(parseScores({ results: [{ index: 0, relevance_score: -2.5 }, { index: 1, relevance_score: 11 }], meta: {} }, 2)).toEqual([-2.5, 11]);   // logits are fine
  });
  it.each([
    ['no list', { message: 'hi' }, /no list of scores/], ['null', null, /no list of scores/], ['too few', { results: [{ index: 0, score: 1 }] }, /1 scores for 2 passages/], ['too many', [{ index: 0, score: 1 }, { index: 1, score: 1 }, { index: 0, score: 1 }], /3 scores for 2/],
    ['an index out of range', [{ index: 0, score: 1 }, { index: 2, score: 1 }], /passage that was not sent/], ['a negative index', [{ index: -1, score: 1 }, { index: 1, score: 1 }], /passage that was not sent/], ['a fractional index', [{ index: 0.5, score: 1 }, { index: 1, score: 1 }], /passage that was not sent/],
    ['a repeated index', [{ index: 1, score: 1 }, { index: 1, score: 2 }], /scored twice/], ['a null score', [{ index: 0, score: null }, { index: 1, score: 1 }], /not a number/], ['a string score', [{ index: 0, score: '0.5' }, { index: 1, score: 1 }], /not a number/],
    ['NaN', [{ index: 0, score: Number.NaN }, { index: 1, score: 1 }], /not a number/], ['Infinity', [{ index: 0, relevance_score: Number.POSITIVE_INFINITY }, { index: 1, score: 1 }], /not a number/], ['a missing score', [{ index: 0 }, { index: 1, score: 1 }], /not a number/],
  ])('a malformed reply is refused: %s', (_n, json, re) => { expect(() => parseScores(json, 2)).toThrow(re); });
});

describe('every failure is an error with a short reason that never holds the key', () => {
  const run = (f: typeof fetch, o: Partial<RerankSettings> = {}) => rerankScores(settings({ timeoutMs: 200, ...o }), 'q', ['a', 'b'], { env: { RERANK_KEY: KEY }, fetchFn: f }).then(() => null, (e: unknown) => e as RerankError);
  it('network error (the code of the cause is named, the message of the cause is not)', async () => {
    const e = await run((async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED', message: `connect refused for Bearer ${KEY}` } }); }) as unknown as typeof fetch);
    expect(e).toBeInstanceOf(RerankError); expect(e!.state).toBe('error'); expect(e!.message).toBe('cannot reach the endpoint (ECONNREFUSED)'); expect(e!.message).not.toContain(KEY);
  });
  it('HTTP 500, 429 and 401/403 (the body of the error is never read into the message)', async () => {
    expect((await run(reply({ error: `bad key ${KEY}` }, 500)))!.message).toBe('HTTP 500 from the endpoint');
    expect((await run(reply({}, 429)))!.message).toBe('HTTP 429 from the endpoint');
    const e = await run(reply({ message: `Bearer ${KEY} is wrong` }, 401)); expect(e!.message).toMatch(/^HTTP 401: the endpoint refused the credentials/); expect(e!.message).not.toContain(KEY);
    expect((await run(reply({}, 403)))!.message).toMatch(/^HTTP 403: the endpoint refused/);
  });
  it('a reply that is not JSON, wrong in length, out of range, or not a number', async () => {
    expect((await run((async () => new Response('<html>nope</html>')) as typeof fetch))!.message).toMatch(/not JSON/);
    expect((await run(reply([{ index: 0, score: 1 }])))!.message).toMatch(/1 scores for 2 passages/);
    expect((await run(reply([{ index: 0, score: 1 }, { index: 7, score: 1 }])))!.message).toMatch(/not sent/);
    expect((await run(reply([{ index: 0, score: null }, { index: 1, score: 1 }])))!.message).toMatch(/not a number/);
  });
  it('a reply over 1 MB is refused', async () => { expect((await run((async () => new Response('[' + ' '.repeat(1_100_000) + ']')) as typeof fetch))!.message).toBe('the reply is too large'); });
  it('a timeout: a fetch that never answers (and ignores its signal) is cut at timeoutMs and reported as a timeout', async () => {
    const t0 = Date.now(); const e = await run((() => new Promise<Response>(() => undefined)) as typeof fetch, { timeoutMs: 150 });
    expect(e!.state).toBe('timeout'); expect(e!.message).toMatch(/did not answer within 0\.2 s|did not answer within 0\.1 s/); expect(Date.now() - t0).toBeLessThan(1500);
  });
  it('an abort raised by the signal is a timeout as well', async () => { const e = await run((async () => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); }) as unknown as typeof fetch); expect(e!.state).toBe('timeout'); });
});

describe('the blend is by RANK, never by raw score', () => {
  // candidates in fused order A B C D E; the reranker likes them in the order D B E A C
  const scores = [0.2, 0.8, 0.1, 0.95, 0.5];
  it('blend 0 is the fused order exactly; blend 1 is the reranker order exactly', () => {
    expect(blendOrder(scores, 0)).toEqual([0, 1, 2, 3, 4]); expect(blendOrder(scores, 1)).toEqual([3, 1, 4, 0, 2]);
  });
  it('blend 0.5 mixes the two lists', () => {
    // fused rank value 1, .75, .5, .25, 0 ; reranker D B E A C -> A .25 B .75 C 0 D 1 E .5 ; total A .625 B .75 C .25 D .625 E .25 ... computed by the formula in the doc comment
    const o = blendOrder(scores, 0.5); expect(o[0]).toBe(1); expect(new Set(o).size).toBe(5); expect(o).not.toEqual([0, 1, 2, 3, 4]); expect(o).not.toEqual([3, 1, 4, 0, 2]);
    expect(blendOrder(scores, 0.5)).toEqual(blendOrder(scores, 0.5));
  });
  it('a RAW blend would give another order: fused scores near 0.04 are drowned by reranker scores in 0..1 (so a raw 50/50 equals the reranker order)', () => {
    const fused = [0.0492, 0.0471, 0.0455, 0.0438, 0.0421]; const raw = (b: number) => fused.map((f, i) => ({ i, t: (1 - b) * f + b * scores[i]! })).sort((x, y) => y.t - x.t).map((x) => x.i);
    expect(raw(0.5)).toEqual([3, 1, 4, 0, 2]);            // the reranker decides alone
    expect(blendOrder(scores, 0.5)).not.toEqual(raw(0.5));
    expect(blendOrder([0.1, 0.9, 0.5], 0.5)).toEqual([1, 0, 2]);   // the worked example of the README: B A C, a raw blend gives B C A
    const raw3 = [0.0500, 0.0300, 0.0200].map((f, i) => ({ i, t: 0.5 * f + 0.5 * [0.1, 0.9, 0.5][i]! })).sort((x, y) => y.t - x.t).map((x) => x.i); expect(raw3).toEqual([1, 2, 0]);
  });
  it('only the order of the reranker scores matters: logits, a shift and a scale of 1000 give the same order', () => {
    const logits = [-3.1, 4.2, -9.9, 11.5, 0.3]; for (const b of [0, 0.25, 0.5, 0.75, 1]) { const base = blendOrder(logits, b); expect(blendOrder(logits.map((x) => x * 1000 + 7), b)).toEqual(base); expect(blendOrder(logits.map((x) => 1 / (1 + Math.exp(-x))), b)).toEqual(base); }
  });
  it('equal reranker scores keep the fused order; one candidate is its own order', () => { expect(blendOrder([0.5, 0.5, 0.5], 1)).toEqual([0, 1, 2]); expect(blendOrder([0.5, 0.5, 0.5], 0.5)).toEqual([0, 1, 2]); expect(blendOrder([3], 0.5)).toEqual([0]); });
});

describe('the window rule: the table rule', () => {
  it('the best of the FUSED order are always in the window, wherever the reranker puts them (union of the top by blend and the top by fused rank)', () => {
    // 10 candidates; blend order puts fused 0, 1 and 2 (a table, say) last
    const order = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
    expect(RERANK_FUSED_KEEP).toBe(3);
    // k = 6: 3 places are kept for the top of the fused order (0, 1, 2); the other 3 go to the best of the blend order (9, 8, 7); the window is shown in blend order
    expect(arrangeWindow(order, 10, 6)).toEqual([9, 8, 7, 2, 1, 0]);
    // k = 4: floor(4/2) = 2 places for the fused order (0, 1) and 2 for the blend order (9, 8)
    expect(arrangeWindow(order, 10, 4)).toEqual([9, 8, 1, 0]);
    // k = 2: 1 place for the fused top; k = 1: none (a window of one is the best of the blend)
    expect(arrangeWindow(order, 10, 2)).toEqual([9, 0]); expect(arrangeWindow(order, 10, 1)).toEqual([9]);
  });
  it('when the two tops overlap the window is simply filled from the blend order (a union, not two copies)', () => {
    expect(arrangeWindow([0, 1, 2, 3, 4, 5], 6, 4)).toEqual([0, 1, 2, 3]); expect(arrangeWindow([1, 0, 3, 2, 4, 5], 6, 4)).toEqual([1, 0, 3, 2]);
    expect(arrangeWindow([4, 0, 1, 2, 3], 5, 5)).toEqual([4, 0, 1, 2, 3]);   // k as large as the list: everything, in blend order
  });
  it('the passages beyond the reranked head keep their fused order after the reranked ones', () => {
    // 4 reranked (blend order 3 2 1 0), 3 more passages beyond topN; k = 7 returns all, k = 5 keeps the fused top 2 (0 1) + the first 3 of the full list
    expect(arrangeWindow([3, 2, 1, 0], 7, 7)).toEqual([3, 2, 1, 0, 4, 5, 6]);
    expect(arrangeWindow([3, 2, 1, 0], 7, 5)).toEqual([3, 2, 1, 0, 4]);
  });
  it('through rerankHits: a table that the reranker scores 0 stays in the result', async () => {
    const pool = Array.from({ length: 8 }, (_, i) => hit(i)); pool[1] = hit(1, { text: '| a | b |\n|---|---|\n| 1 | 2 |', heading: 'Table' });
    const f = reply({ results: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ index: i, relevance_score: i === 1 ? 0 : 0.5 + i / 100 })) });
    const r = await rerankHits(resolveRerank(cfgOf({ ...GOOD, blend: 1 }), [], {}), 'q', pool, 6, { env: {}, fetchFn: f });
    expect(r.info).toMatchObject({ state: 'ok', order: 'blend', blend: 1, candidates: 8 }); expect(r.hits.map((h) => h.rel)).toContain('f1.md'); expect(r.hits).toHaveLength(6);
    expect(r.hits.map((h) => h.rel)).toEqual(['f7.md', 'f6.md', 'f5.md', 'f2.md', 'f0.md', 'f1.md']);   // 0, 1, 2 are the fused top 3 (the table, f1, is the reranker's last); 7, 6, 5 the best of the reranker
    expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('rerankHits never throws and keeps the fused order when anything is wrong', () => {
  const pool = Array.from({ length: 7 }, (_, i) => hit(i)); const fused = pool.slice(0, 5).map((h) => h.rel);
  const run = (f: typeof fetch, cfg: RerankConfig = GOOD, env: NodeJS.ProcessEnv = {}) => rerankHits(resolveRerank(cfgOf(cfg), [], env), 'q', pool, 5, { env, fetchFn: f });
  it.each([
    ['a network error', (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch, /cannot reach the endpoint/], ['HTTP 500', reply({}, 500), /HTTP 500/], ['not JSON', (async () => new Response('x')) as typeof fetch, /not JSON/],
    ['a wrong length', reply([{ index: 0, score: 1 }]), /1 scores for 7 passages/], ['an index out of range', reply(Array.from({ length: 7 }, (_, i) => ({ index: i === 3 ? 99 : i, score: 1 }))), /not sent/],
    ['a NaN score', reply(Array.from({ length: 7 }, (_, i) => ({ index: i, score: i === 2 ? null : 1 }))), /not a number/],
  ])('%s: the fused order, a visible reason, a note', async (_n, f, re) => {
    const r = await run(f); expect(r.hits.map((h) => h.rel)).toEqual(fused); expect(r.hits.every((h) => h.rerankScore === undefined)).toBe(true);
    expect(r.info).toMatchObject({ state: 'failed', order: 'fused' }); expect(r.info.reason).toMatch(re); expect(r.note).toBe(`rerank: failed (${r.info.reason}); the fused order is kept.`); expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3, 4, 5]);
  });
  it('a timeout is reported as one', async () => { const r = await rerankHits(resolveRerank(cfgOf({ ...GOOD, timeoutMs: 100 }), [], {}), 'q', pool, 5, { env: {}, fetchFn: (() => new Promise<Response>(() => undefined)) as typeof fetch }); expect(r.hits.map((h) => h.rel)).toEqual(fused); expect(r.note).toMatch(/^rerank: failed \(the endpoint did not answer within 0\.1 s\)/); });
  it('invalid settings and a privacy refusal are failures too (the fetch is never called); the kill switch says off', async () => {
    let called = 0; const f = (async () => { called++; return new Response('[]'); }) as typeof fetch;
    const bad = await run(f, { ...GOOD, topN: 0 }); expect(bad.info).toMatchObject({ state: 'failed', order: 'fused' }); expect(bad.note).toMatch(/^rerank: failed \(settings: topN must be/);
    const pub = await run(f, { ...GOOD, baseUrl: 'https://rerank.example.com' }); expect(pub.note).toMatch(/^rerank: failed \(refused: the endpoint is not on this machine or a private network/); expect(pub.hits.map((h) => h.rel)).toEqual(fused);
    const off = await run(f, GOOD, { LIBRARIAN_NO_RERANK: '1' }); expect(off.info).toMatchObject({ state: 'off', order: 'fused' }); expect(off.note).toBe('rerank: off (switched off with LIBRARIAN_NO_RERANK=1); the fused order is kept.');
    expect(called).toBe(0);
  });
  it('a words-only search and a single passage are skipped without a call', async () => {
    let called = 0; const f = (async () => { called++; return new Response('[]'); }) as typeof fetch;
    const r = await rerankHits(resolveRerank(cfgOf(GOOD), [], {}), 'q', pool, 5, { env: {}, fetchFn: f, lexical: true }); expect(r.info).toMatchObject({ state: 'skipped', order: 'fused' }); expect(r.note).toBeUndefined();
    const one = await rerankHits(resolveRerank(cfgOf(GOOD), [], {}), 'q', [hit(0)], 5, { env: {}, fetchFn: f }); expect(one.info.state).toBe('skipped'); expect(one.hits).toHaveLength(1); expect(called).toBe(0);
  });
  it('what is sent: the heading and the text, each cut to maxChars; only the top topN passages; scores land on those passages only', async () => {
    const big = Array.from({ length: 6 }, (_, i) => hit(i, { text: 'x'.repeat(500) })); let sent: string[] = [];
    const f = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)).documents; return new Response(JSON.stringify({ results: sent.map((_d, index) => ({ index, relevance_score: 1 - index / 10 })) })); }) as unknown as typeof fetch;
    const r = await rerankHits(resolveRerank(cfgOf({ ...GOOD, topN: 4, maxChars: 120, blend: 1 }), [], {}), 'q', big, 6, { env: {}, fetchFn: f });
    expect(sent).toHaveLength(4); expect(sent.every((s) => s.length === 120)).toBe(true); expect(sent[0]!.startsWith('H0\nxxx')).toBe(true);
    expect(r.hits.map((h) => h.rerankScore !== undefined)).toEqual([true, true, true, true, false, false]); expect(r.hits.map((h) => h.rel)).toEqual(['f0.md', 'f1.md', 'f2.md', 'f3.md', 'f4.md', 'f5.md']);
    expect(r.hits[0]!.rerankScore).toBe(1); expect(r.hits[0]!.score).toBe(big[0]!.score);   // `score` stays the fused score
  });
  it('the key is in no note, no reason and no result, whatever fails', async () => {
    const cases = [reply({ message: `Bearer ${KEY}` }, 401), (async () => { throw Object.assign(new Error(`Bearer ${KEY}`), { cause: { code: 'ECONNRESET', message: KEY } }); }) as unknown as typeof fetch, (async () => new Response(`${KEY} not json`)) as typeof fetch];
    for (const f of cases) { const r = await run(f, GOOD, { RERANK_KEY: KEY }); expect(JSON.stringify(r)).not.toContain(KEY); }
  });
});
