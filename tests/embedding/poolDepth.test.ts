// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.0, the candidate pool of a search with a neural leg: (a) the neural leg takes `depth` candidates (default 24); the list a search returns is admitted EXACTLY as in 0.11.1 (a word match, or the neural score at
// `semanticMin` or above), a candidate under the floor is only offered to a reranker (`extra`); (b) when the word leg finds nothing and the neural leg answered, the words are searched ONCE more with the lower floor
// `wordsFloor` (and only then), and a passage only that pass found is a candidate for a reranker, never a hit. The embedding endpoint is the fake server with deterministic vectors; no model.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bm25 } from '../../src/bm25.js';
import { DEFAULT_NEURAL_DEPTH, DEFAULT_WORDS_FLOOR } from '../../src/embed.js';
import { embedIndex, resetNeuralHealth } from '../../src/neural.js';
import { searchAsync, type Hit } from '../../src/retrieve.js';
import { rerankHits, RERANK_MAX_ADMITTED, RERANK_MIN_LISTED_TO_ADMIT, resolveRerank } from '../../src/rerank.js';
import { openLibrary } from '../../src/library.js';
import { closeLocalEmbedders } from '../../src/embed/localEmbedder.js';
import { fakeFactory, wordsOf, writeModelDir } from './fakeLocal.js';
import { FakeEmbeddingServer } from './fakeEmbeddingServer.js';
import { makeFx, w, type Fx, type Spec } from './fixture.js';

let scratch: string; const server = new FakeEmbeddingServer();
beforeAll(async () => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pool-')); await server.start(); });
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { server.mode = 'ok'; server.dim = 512; server.resetCounters(); resetNeuralHealth(); });
afterEach(async () => { vi.restoreAllMocks(); await closeLocalEmbedders(); });

// 30 invented documents, each about two words of its own (letters only: the fake server reads words of letters)
const OWN = ['zorbak', 'plinth', 'quillon', 'tarsal', 'vexil', 'morrow', 'brisket', 'cobalt', 'dunmore', 'espial', 'fallow', 'gambrel', 'hobnail', 'ingot', 'jostle', 'kestrel', 'lintel', 'mizzen', 'nacelle', 'orrery', 'pinion', 'quoin', 'rowel', 'sprocket', 'trestle', 'umbral', 'vellum', 'whorl', 'xenial', 'yarrow', 'zephyr', 'argent', 'bobbin', 'chamfer'];
const doc = (i: number): string => `# Note ${OWN[i]}\n\n## Part ${OWN[i + 1]}\nThe ${OWN[i]} and the ${OWN[i + 1]} are checked by the duty officer before each shift. Record the result on the sheet.\n`;
function library(spec: Spec = {}): Fx {
  const f = makeFx(scratch, server.baseUrl, { embedding: { semanticMin: 0.05, ...(spec.embedding ?? {}) }, ...(spec.corpus ? { corpus: spec.corpus } : {}) });
  fs.rmSync(path.join(f.docs, 'payroll.md')); fs.rmSync(path.join(f.docs, 'loto.md')); fs.rmSync(path.join(f.docs, 'fire.md'));
  for (let i = 0; i < 30; i++) w(path.join(f.docs, `n${String(i).padStart(2, '0')}.md`), doc(i));
  return f;
}
const build = async (f: Fx): Promise<void> => { const r = await embedIndex(f.corpus(), f.cfg(), f.store, f.env, { sleep: async () => undefined }); expect(r.exitCode, r.lines.join('\n')).toBe(0); };
const ask = (f: Fx, q: string, k = 50) => searchAsync(f.corpus(), f.cfg(), q, k, f.store, f.env);
// the library's own wording: first pass finds it. A re-wording: two words of document 7 and four words no document has, so the two shared words carry under half of the question's rarity mass and the library's floor (0.5) leaves the word leg empty
const NEAR = `${OWN[7]} ${OWN[8]}`; const REWORDED = `${OWN[7]} ${OWN[8]} giraffe walrus pelican heron`;
// a re-wording whose meaning (not its words) is in `near.md`: staff = employee, supervisor = head, fortnight = week, evacuate = leave in the fake server's vocabulary; its two own words are in document 7 only
const SYN_Q = `${OWN[7]} ${OWN[8]} staff supervisor fortnight evacuate`; const NEAR_DOC = '# Rota\n\n## Cover\nEmployee head week leave.\n';


const key = (hs: Hit[]): string[] => hs.map((h) => `${h.rel}:${h.start}:${h.score}:${h.via.join('+')}`);

describe('the list a search returns is admitted as in 0.11.1; a deeper pool is for a reranker', () => {
  it('the default depth is 24: the list is what clears the floor and what the words found, and the pool for a reranker (list + extra) holds 24', async () => {
    expect(DEFAULT_NEURAL_DEPTH).toBe(24); const f = library(); await build(f); expect(f.chunks()).toBe(30);
    const r = await ask(f, NEAR); expect(r.hits[0]).toMatchObject({ rel: 'n07.md' }); expect(r.note).toBeUndefined();    // only the passages that share a word with the question clear 0.05
    expect(r.hits.length + (r.extra?.length ?? 0)).toBe(24); expect(new Set([...r.hits, ...(r.extra ?? [])].map((h) => `${h.rel}:${h.start}`)).size).toBe(24);
    expect(r.extra!.every((h) => h.via.join() === 'semantic')).toBe(true);
  });
  it('depth 8 and depth 24 give the SAME list at the same k when 8 or fewer passages clear the floor, and the same order of the ones that do', async () => {
    const a = library({ embedding: { depth: 8 } }); await build(a); const b = library({ embedding: { depth: 24 } }); await build(b); const c = library({ embedding: { depth: 200 } }); await build(c);
    for (const q of [NEAR, REWORDED, SYN_Q, `${OWN[3]} ${OWN[4]}`]) for (const k of [3, 6, 50]) {
      const ra = await ask(a, q, k); const rb = await ask(b, q, k); const rc = await ask(c, q, k); expect(key(rb.hits), `${q} k=${k}`).toEqual(key(ra.hits)); expect(key(rc.hits)).toEqual(key(ra.hits));
    }
  });
  it('with the floor at 0.5 only the passages that clear it are returned, whatever the depth; the others are offered to a reranker as `extra`, best first, and none of them is also a hit', async () => {
    const f = library({ embedding: { semanticMin: 0.5 } }); await build(f); const r = await ask(f, NEAR);
    expect(r.hits.length).toBeGreaterThan(0); expect(r.hits.every((h) => ['n06.md', 'n07.md', 'n08.md'].includes(h.rel))).toBe(true); expect(r.hits.length + r.extra!.length).toBe(24);
    const hitIds = new Set(r.hits.map((h) => `${h.rel}:${h.start}`)); expect(r.extra!.some((h) => hitIds.has(`${h.rel}:${h.start}`))).toBe(false);
    const shallow = library({ embedding: { semanticMin: 0.5, depth: 1 } }); await build(shallow); const s = await ask(shallow, NEAR); expect(s.extra).toBeUndefined(); expect(key(s.hits)).toEqual(key(r.hits));
  });
  it('a question the library has nothing on gets no passage and no candidate (the floor still says "no match")', async () => {
    const f = library({ embedding: { semanticMin: 0.5 } }); await build(f); const r = await ask(f, 'recipe for sourdough bread with rye flour'); expect(r.hits).toEqual([]); expect(r.extra).toBeUndefined();
  });
  it('a depth that is not a whole number from 1 to 200, or a floor outside 0 to 1, is REPORTED and the search falls back to words', async () => {
    for (const bad of [{ depth: 0 }, { depth: 3.5 }, { depth: 201 }, { wordsFloor: 1.5 }, { wordsFloor: -0.1 }]) {
      const f = library({ embedding: bad }); const r = await ask(f, NEAR, 6); const key2 = Object.keys(bad)[0]!;
      expect(r.note, key2).toMatch(new RegExp(`Neural embeddings were not used for handbook: ${key2} must be`)); expect(r.hits[0]!.via).toEqual(['bm25']);
    }
  });
});

describe('the second word pass', () => {
  /** the calls of the word search with their floor: undefined = the library's own floor (the first pass) */
  const floors = (spy: { mock: { calls: unknown[][] } }): Array<number | undefined> => spy.mock.calls.map((c) => c[3] as number | undefined);
  const withNear = (spec: Spec = {}): Fx => { const f = library(spec); w(path.join(f.docs, 'near.md'), NEAR_DOC); return f; };
  it('runs once, with `wordsFloor`, when the first pass found nothing and the neural leg answered; a passage ONLY it found is a candidate (`extra`, via bm25), never a hit', async () => {
    expect(DEFAULT_WORDS_FLOOR).toBe(0.2); const f = withNear({ embedding: { semanticMin: 0.5, depth: 1 } }); await build(f); const spy = vi.spyOn(Bm25.prototype, 'search');
    const r = await ask(f, SYN_Q); expect(floors(spy)).toEqual([undefined, DEFAULT_WORDS_FLOOR]);
    expect(r.hits.map((h) => h.rel)).toEqual(['near.md']); expect(r.hits[0]!.via).toEqual(['semantic']);
    const only = r.extra!.find((h) => h.rel === 'n07.md')!; expect(only.via).toEqual(['bm25']); expect(only.cover).toBeGreaterThan(0); expect(only.cover).toBeLessThan(0.5); expect(r.hits.some((h) => h.rel === 'n07.md')).toBe(false);
  });
  it('a passage the second pass finds that the list already holds changes nothing about it (via, score, order are those of the search without the pass)', async () => {
    const on = library(); await build(on); const off = library({ embedding: { wordsFloor: 1 } }); await build(off);
    const a = await ask(on, REWORDED); const b = await ask(off, REWORDED); expect(key(a.hits)).toEqual(key(b.hits)); expect(a.hits[0]).toMatchObject({ rel: 'n07.md', via: ['semantic'] });
  });
  it('uses the floor of the setting', async () => {
    const f = library({ embedding: { wordsFloor: 0.3 } }); await build(f); const spy = vi.spyOn(Bm25.prototype, 'search'); await ask(f, REWORDED); expect(floors(spy)).toEqual([undefined, 0.3]);
  });
  it('does NOT run when the first pass found something', async () => {
    const f = library(); await build(f); const spy = vi.spyOn(Bm25.prototype, 'search'); const r = await ask(f, NEAR); expect(floors(spy)).toEqual([undefined]); expect(r.hits[0]!.via).toEqual(expect.arrayContaining(['bm25']));
  });
  it('does NOT run when the neural leg did not answer (an endpoint that fails), and the result is the words-only result as before', async () => {
    const f = library(); await build(f); server.mode = 'status500'; const spy = vi.spyOn(Bm25.prototype, 'search');
    const r = await searchAsync(f.corpus(), f.cfg(), REWORDED, 6, f.store, { ...f.env }, { queries: new Map(), sleep: async () => undefined }); expect(floors(spy)).toEqual([undefined]); expect(r.hits).toEqual([]); expect(r.extra).toBeUndefined(); expect(r.note).toMatch(/Neural embeddings were not used/);
  });
  it('does NOT run when the neural leg answered with nothing (a question the library has nothing on)', async () => {
    const f = library({ embedding: { semanticMin: 0.9 } }); await build(f); const spy = vi.spyOn(Bm25.prototype, 'search'); const r = await ask(f, REWORDED); expect(r.hits).toEqual([]); expect(r.extra).toBeUndefined(); expect(floors(spy)).toEqual([undefined]);
  });
  it('does NOT run with no embedding block (nothing changes): the synchronous search and the asynchronous one agree and use the library floor only', async () => {
    const f = makeFx(scratch, server.baseUrl, { embedding: null }); const spy = vi.spyOn(Bm25.prototype, 'search');
    const a = f.lib().search('where do employees gather when the alarm sounds'); const b = await f.lib().searchAsync('where do employees gather when the alarm sounds'); expect(b.hits).toEqual(a); expect(floors(spy).every((x) => x === undefined)).toBe(true);
    const c = await f.lib().searchAsync('evacuation gather giraffe walrus pelican heron'); expect(c.hits).toEqual([]); expect(floors(spy).every((x) => x === undefined)).toBe(true);
  });
});

describe('a reranker lets a candidate under the floor in only above the median of the list, at most twice', () => {
  const hit = (n: number, rel: string, score: number): Hit => ({ n, corpus: 'c', file: `/l/${rel}`, rel, heading: rel, start: 1, end: 3, text: `passage ${rel}`, score, via: ['semantic'], cover: 0 });
  const POOL = [hit(1, 'a.md', 0.03), hit(2, 'b.md', 0.029), hit(3, 'c.md', 0.028)]; const EXTRA = [hit(4, 'x.md', 0.01), hit(5, 'y.md', 0.009)]; const EXTRA3 = [...EXTRA, hit(6, 'z.md', 0.008)];
  const rr = (): ReturnType<typeof resolveRerank> => resolveRerank({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9', blend: 1, topN: 10 } }, [], {});
  const fetchWith = (scores: number[], calls: { n: number } = { n: 0 }): typeof fetch => (async () => { calls.n++; return new Response(JSON.stringify(scores.map((score, index) => ({ index, score }))), { status: 200, headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch;
  const run = (scores: number[], pool = POOL, extra = EXTRA, k = 10) => rerankHits(rr(), 'q', pool, k, { env: {}, fetchFn: fetchWith(scores), extra });
  it('a candidate whose score is above the MEDIAN of the list passages in the window is shown, marked `admittedBy: rerank`; one at or under it is dropped', async () => {
    const r = await run([0.9, 0.5, 0.2, 0.7, 0.1]);   // the median of 0.9, 0.5, 0.2 is 0.5: x (0.7) is above it, y (0.1) is not
    expect(r.hits.map((h) => h.rel)).toEqual(['a.md', 'x.md', 'b.md', 'c.md']); expect(r.hits.find((h) => h.rel === 'x.md')).toMatchObject({ admittedBy: 'rerank', rerankScore: 0.7 }); expect(r.hits.filter((h) => h.admittedBy).length).toBe(1); expect(r.info).toMatchObject({ state: 'ok', candidates: 5 });
    expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3, 4]);
    const level = await run([0.9, 0.5, 0.2, 0.5, 0.1]); expect(level.hits.some((h) => h.admittedBy)).toBe(false);   // equal to the median is not above it
  });
  it('a candidate that beats the weakest list passage but not the median (the old rule let it in) is dropped; the result is the pool in the order of the same blend without it', async () => {
    const r = await run([0.9, 0.5, 0.2, 0.3, 0.1]); const base = await rerankHits(rr(), 'q', POOL, 10, { env: {}, fetchFn: fetchWith([0.9, 0.5, 0.2]) }); expect(r.hits.map((h) => h.rel)).toEqual(base.hits.map((h) => h.rel)); expect(r.hits.some((h) => h.admittedBy)).toBe(false);
  });
  it('with fewer than RERANK_MIN_LISTED_TO_ADMIT (3) list passages in the window NO candidate is let in, however high the reranker scores it', async () => {
    expect(RERANK_MIN_LISTED_TO_ADMIT).toBe(3);
    const none = await run([0.99, 0.98], []); expect(none.hits).toEqual([]);
    for (const listed of [1, 2]) {
      const pool = POOL.slice(0, listed); const scores = [...pool.map(() => -9.7), -9.2, 8]; const r = await run(scores, pool);
      expect(r.hits.map((h) => h.rel), `${listed} listed`).toEqual(pool.map((h) => h.rel)); expect(r.hits.some((h) => h.admittedBy)).toBe(false); expect(r.info).toMatchObject({ state: 'ok', candidates: listed + 2 });
    }
    const three = await run([0.9, 0.5, 0.2, 0.95, 0.1]); expect(three.hits.filter((h) => h.admittedBy).map((h) => h.rel)).toEqual(['x.md']);
  });
  it('it is the listed passages IN the window that are counted: three listed but a window of two admits nothing', async () => {
    const two = resolveRerank({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9', blend: 1, topN: 2 } }, [], {}); const r = await rerankHits(two, 'q', POOL, 10, { env: {}, fetchFn: fetchWith([0.9, 0.5]), extra: EXTRA }); expect(r.hits.map((h) => h.rel)).toEqual(['a.md', 'b.md', 'c.md']); expect(r.hits.some((h) => h.admittedBy)).toBe(false);
  });
  it('at most RERANK_MAX_ADMITTED (2) candidates come in: the two the reranker scores highest', async () => {
    expect(RERANK_MAX_ADMITTED).toBe(2); const r = await rerankHits(rr(), 'q', POOL, 10, { env: {}, fetchFn: fetchWith([0.3, 0.2, 0.1, 0.8, 0.9, 0.7]), extra: EXTRA3 });
    expect(r.hits.filter((h) => h.admittedBy).map((h) => h.rel).sort()).toEqual(['x.md', 'y.md']); expect(r.hits.map((h) => h.rel)).not.toContain('z.md'); expect(r.hits).toHaveLength(5);
  });
  it('both candidates are shown when both are above the median; one the reranker puts first is shown first', async () => {
    const r = await run([0.2, 0.1, 0.05, 0.99, 0.5]); expect(r.hits.map((h) => h.rel)).toEqual(['x.md', 'y.md', 'a.md', 'b.md', 'c.md']); expect(r.hits.filter((h) => h.admittedBy).map((h) => h.rel)).toEqual(['x.md', 'y.md']);
  });
  it('a reranker that fails (HTTP 500) or is switched off returns the pool alone, as the search admitted it', async () => {
    const bad = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch; const r = await rerankHits(rr(), 'q', POOL, 10, { env: {}, fetchFn: bad, extra: EXTRA }); expect(r.hits.map((h) => h.rel)).toEqual(['a.md', 'b.md', 'c.md']); expect(r.info.state).toBe('failed');
    const off = await rerankHits(resolveRerank({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9' } }, [], { LIBRARIAN_NO_RERANK: '1' }), 'q', POOL, 10, { env: {}, extra: EXTRA }); expect(off.hits.map((h) => h.rel)).toEqual(['a.md', 'b.md', 'c.md']);
    const lex = await rerankHits(rr(), 'q', POOL, 10, { env: {}, lexical: true, extra: EXTRA }); expect(lex.hits.map((h) => h.rel)).toEqual(['a.md', 'b.md', 'c.md']);
  });
  it('with nothing admitted the reranker is not run and no candidate comes in on its own', async () => {
    const calls = { n: 0 }; const r = await rerankHits(rr(), 'q', [], 10, { env: {}, fetchFn: fetchWith([1, 2], calls), extra: EXTRA }); expect(r.hits).toEqual([]); expect(calls.n).toBe(0);
  });
  it('the window is topN: the pool first, candidates only in the places left', async () => {
    const small = resolveRerank({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9', blend: 1, topN: 4 } }, [], {}); const r = await rerankHits(small, 'q', POOL, 10, { env: {}, fetchFn: fetchWith([0.9, 0.5, 0.2, 0.7]), extra: EXTRA }); expect(r.info).toMatchObject({ candidates: 4 }); expect(r.hits.map((h) => h.rel)).toEqual(['a.md', 'x.md', 'b.md', 'c.md']);
  });
  it('through the library: a passage found only by the second word pass, with a neural score under the floor, comes in only when the reranker scores it above the median of the three passages the search returned', async () => {
    const WORDS = wordsOf(...OWN, 'rota cover employee head week leave the and are checked by duty officer before each shift record result on sheet note part giraffe walrus pelican heron staff supervisor fortnight evacuate');
    const mk = async (direction: 1 | -1) => {
      const f = library({ embedding: { semanticMin: 0.5, depth: 3 } }); for (const name of ['near.md', 'near2.md', 'near3.md']) w(path.join(f.docs, name), NEAR_DOC); await build(f);
      const modelDir = writeModelDir(path.join(scratch, `rm-${Math.random().toString(36).slice(2)}`), WORDS, {}, 'model.onnx');
      const cfg = { ...f.cfg(), rerank: { provider: 'local' as const, model: 'stand-in', modelDir, modelFile: 'model.onnx', threads: 1, topN: 12, blend: 1 } };
      return openLibrary(cfg, f.env, { local: { backend: fakeFactory({ score: (_q, p) => direction * p.length }), workerFile: null, cwd: scratch } });
    };
    const up = await (await mk(1)).searchAsync(SYN_Q, { k: 6 }); const down = await (await mk(-1)).searchAsync(SYN_Q, { k: 6 });
    expect(up.rerank?.state).toBe('ok'); expect(up.hits.map((h) => h.rel)).toContain('n07.md'); expect(up.hits.find((h) => h.rel === 'n07.md')).toMatchObject({ via: ['bm25'], admittedBy: 'rerank' }); expect(up.hits.find((h) => h.rel === 'near.md')!.admittedBy).toBeUndefined();
    expect(down.hits.map((h) => h.rel).sort()).toEqual(['near.md', 'near2.md', 'near3.md']); expect(down.hits.some((h) => h.admittedBy)).toBe(false);
  });
});
