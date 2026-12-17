// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The neural leg of a search: a paraphrase only the vectors can find, the fallback chain (500, timeout, wrong dimension, model change, no vectors, stale), the engines, the kill switch, and the guard that the
// asynchronous path with an empty neural leg gives exactly the synchronous result. The embedding endpoint is a fake server on 127.0.0.1 with deterministic vectors.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { embedIndex, neuralHealth } from '../../src/neural.js';
import { searchAsync } from '../../src/retrieve.js';
import { FakeEmbeddingServer } from './fakeEmbeddingServer.js';
import { calls, FIRE, LEXICAL, makeFx, PARAPHRASE, w, type Fx, type Spec } from './fixture.js';

let scratch: string; const server = new FakeEmbeddingServer();
beforeAll(async () => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-neural-')); await server.start(); });
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { server.mode = 'ok'; server.dim = 512; server.resetCounters(); });

const build = async (fx: Fx): Promise<void> => { const r = await embedIndex(fx.corpus(), fx.cfg(), fx.store, fx.env, { sleep: async () => undefined }); expect(r.exitCode, r.lines.join('\n')).toBe(0); server.resetCounters(); };
const fx = (spec: Spec = {}): Fx => makeFx(scratch, server.baseUrl, spec);

describe('a paraphrase only the vectors can find', () => {
  it('is found by the neural leg and NOT by BM25 alone (nor by the synchronous Level 1 path)', async () => {
    const f = fx(); await build(f); const lib = f.lib();
    expect(lib.search(PARAPHRASE, { lexical: true })).toEqual([]);                    // words only: no shared content word
    expect(lib.search(PARAPHRASE)).toEqual([]);                                       // the synchronous path: no sgrep here, so words only
    const r = await lib.searchAsync(PARAPHRASE);
    expect(r.hits.length).toBeGreaterThan(0); expect(r.hits[0]).toMatchObject({ rel: 'fire.md', heading: 'Fire drill › Evacuation route' }); expect(r.hits[0]!.via).toEqual(['semantic']); expect(r.hits[0]!.cover).toBe(0);
    expect(r.note).toBeUndefined(); expect(neuralHealth()['handbook']).toMatchObject({ state: 'ok', hits: r.hits.length });
    expect(server.bodies.at(-1)!.input).toEqual([PARAPHRASE]);                         // the question went to the endpoint once, with no prefix
  });
  it('the paraphrase also reaches `ask` (the cited answer names the passage) and the plain lexical search still works', async () => {
    const f = fx(); await build(f); const lib = f.lib();
    const a = await lib.ask(PARAPHRASE); expect(a.hits[0]!.rel).toBe('fire.md'); expect(a.answer.sources[0]).toMatchObject({ rel: 'fire.md' }); expect(a.note).toBeUndefined();
    const l = await lib.searchAsync(LEXICAL); expect(l.hits[0]!.rel).toBe('fire.md'); expect(l.hits[0]!.via).toEqual(expect.arrayContaining(['bm25']));
  });
  it('a question that matches nothing surfaces nothing (the floor holds)', async () => {
    const f = fx(); await build(f); const r = await f.lib().searchAsync('recipe for sourdough bread with rye flour'); expect(r.hits).toEqual([]);
  });
  it('one question is embedded ONCE per search, however many libraries are read', async () => {
    const f = fx(); w(path.join(f.home, 'other', 'extra.md'), '# Extra\n\n## Section\nSome other document about the cafeteria opening hours and the menu of the week.\n');
    const raw = JSON.parse(fs.readFileSync(path.join(f.home, '.cortex/corpora.json'), 'utf8')) as { corpora: unknown[] }; raw.corpora.push({ id: 'extra', paths: [path.join(f.home, 'other')] }); w(path.join(f.home, '.cortex/corpora.json'), JSON.stringify(raw));
    const cfg = f.cfg(); expect(cfg.corpora.map((c) => c.id)).toEqual(['handbook', 'extra']); for (const c of cfg.corpora) await embedIndex(c, cfg, f.store, f.env, { sleep: async () => undefined }); server.resetCounters();
    const r = await f.lib().searchAsync(PARAPHRASE, { all: true }); expect(server.requests).toBe(1); expect(r.hits[0]!.rel).toBe('fire.md');
  });
});

describe('the fallback chain: each fallback is recorded and reported as a note', () => {
  it('the endpoint answers 500: words answer, the note says so (no sgrep installed)', async () => {
    const f = fx(); await build(f); server.mode = 'status500';
    const r = await f.lib().searchAsync(LEXICAL, { k: 3 }); expect(r.hits[0]!.rel).toBe('fire.md'); expect(r.hits[0]!.via).toEqual(['bm25']);
    expect(r.note).toMatch(/Neural embeddings were not used for handbook: the endpoint failed: HTTP 500/); expect(r.note).toMatch(/results use word matching only\.$/);
    expect(neuralHealth()['handbook']).toMatchObject({ state: 'error' }); expect((await f.lib().searchAsync(PARAPHRASE)).hits).toEqual([]);
  });
  it('the endpoint answers 500 and sgrep is installed: sgrep takes over (engine auto) and the note says so', async () => {
    const f = fx({ sgrep: true }); await build(f); server.mode = 'status500';
    const r = await f.lib().searchAsync(PARAPHRASE); expect(r.hits[0]).toMatchObject({ rel: 'fire.md', via: ['semantic'] }); expect(r.note).toMatch(/semantic matching used sgrep\.$/); expect(calls(f)).toBe(1);
  });
  it('the endpoint is too slow (timeoutMs 300): a timeout is recorded, the search returns in time', async () => {
    const f = fx({ embedding: { timeoutMs: 300 } }); await build(f); server.mode = 'slow'; server.delayMs = 3000;
    const t0 = Date.now(); const r = await f.lib().searchAsync(LEXICAL); const took = Date.now() - t0;
    expect(took).toBeLessThan(2500); expect(r.hits[0]!.rel).toBe('fire.md'); expect(neuralHealth()['handbook']!.state).toBe('timeout'); expect(r.note).toMatch(/did not answer within 0\.3 s/);
  });
  it('the endpoint answers with vectors of another length: the stored ones are unusable, say so, fall back, and never mix', async () => {
    const f = fx(); await build(f); server.dim = 128;
    const r = await f.lib().searchAsync(LEXICAL); expect(r.hits[0]!.rel).toBe('fire.md'); expect(r.hits[0]!.via).toEqual(['bm25']);
    expect(neuralHealth()['handbook']).toMatchObject({ state: 'reindex' }); expect(r.note).toMatch(/wrong dimension: the endpoint returned 128 numbers and the stored vectors have 512/); expect(r.note).toMatch(/run nexus-librarian index handbook/);
  });
  it('a model change makes the stored vectors unusable: no network call at all, the note says re-index', async () => {
    const f = fx(); await build(f); f.spec.embedding = { model: 'fake-b' }; f.write(); const before = server.requests;
    const r = await f.lib().searchAsync(LEXICAL); expect(server.requests).toBe(before); expect(r.hits[0]!.rel).toBe('fire.md');
    expect(neuralHealth()['handbook']).toMatchObject({ state: 'reindex', message: 'the model changed (fake-a -> fake-b)' }); expect(r.note).toMatch(/the stored vectors cannot be used \(the model changed \(fake-a -> fake-b\)\); run nexus-librarian index handbook/);
  });
  it('a configured dimension that differs from the stored one, a new document prefix and a new endpoint host are re-index reasons too (a configuration file cannot redirect questions silently)', async () => {
    const f = fx(); await build(f); const before = server.requests;
    for (const [change, text] of [[{ dimensions: 256 }, /the dimension changed \(512 -> 256\)/], [{ documentPrefix: 'passage: ' }, /the document prefix changed/], [{ baseUrl: server.baseUrl.replace('127.0.0.1', 'localhost') }, /the endpoint changed \(127\.0\.0\.1:\d+ -> localhost:\d+\)/]] as Array<[Record<string, unknown>, RegExp]>) {
      f.spec.embedding = change; f.write(); const r = await f.lib().searchAsync(LEXICAL); expect(r.note, JSON.stringify(change)).toMatch(text);
    }
    expect(server.requests).toBe(before);
  });
  it('no vectors built yet: absent, no network call, the note names the command', async () => {
    const f = fx(); const r = await f.lib().searchAsync(LEXICAL); expect(server.requests).toBe(0); expect(r.hits[0]!.rel).toBe('fire.md');
    expect(neuralHealth()['handbook']!.state).toBe('absent'); expect(r.note).toMatch(/no vectors are built for this library yet \(run nexus-librarian index handbook\)/);
  });
  it('stale: a passage added after the index has no vector yet; the neural leg still answers and BM25 still finds the new passage', async () => {
    const f = fx(); await build(f); w(path.join(f.docs, 'new.md'), '# Cafeteria\n\n## Opening hours\nThe cafeteria opens at seven and closes at three in the afternoon on weekdays.\n');
    const r = await f.lib().searchAsync(PARAPHRASE); expect(r.hits[0]!.rel).toBe('fire.md'); expect(r.note).toMatch(/^1 of 5 passages of handbook have no embedding yet and are found by words only \(run nexus-librarian index handbook\)\.$/);
    const c = await f.lib().searchAsync('cafeteria opening hours'); expect(c.hits[0]!.rel).toBe('new.md');
  });
  it('a damaged vector file (cut off) is unusable, never wrong results', async () => {
    const f = fx(); await build(f); const bin = path.join(f.store, 'handbook', 'vectors.bin'); fs.writeFileSync(bin, fs.readFileSync(bin).subarray(0, 100));
    const r = await f.lib().searchAsync(LEXICAL); expect(neuralHealth()['handbook']!.state).toBe('reindex'); expect(r.hits[0]!.rel).toBe('fire.md'); expect(r.note).toMatch(/vectors\.bin does not have the size/);
  });
  it('a 429 is retried and the search still gets its vector', async () => {
    const f = fx(); await build(f); server.mode = 'status429once'; const r = await f.lib().searchAsync(PARAPHRASE); expect(r.hits[0]!.rel).toBe('fire.md'); expect(server.requests).toBe(2);
  });
  it('a bad key (401) is an error that says so and never repeats the key', async () => {
    const f = fx(); await build(f); server.mode = 'status401'; const r = await f.lib().searchAsync(LEXICAL);
    expect(neuralHealth()['handbook']!.state).toBe('error'); expect(r.note).toMatch(/HTTP 401: the endpoint refused the credentials/); expect(JSON.stringify([r, neuralHealth()])).not.toContain('sekret');
  });
});

describe('engines and switches', () => {
  it('auto: while the neural leg answers it REPLACES sgrep (sgrep is not even started)', async () => {
    const f = fx({ sgrep: true }); await build(f); const r = await f.lib().searchAsync(PARAPHRASE); expect(r.hits[0]!.rel).toBe('fire.md'); expect(calls(f)).toBe(0);
  });
  it('engine "sgrep": the embedding block is ignored (no request, the synchronous result)', async () => {
    const f = fx({ sgrep: true, semantic: { engine: 'sgrep' } }); await build(f); const lib = f.lib(); const r = await lib.searchAsync(PARAPHRASE); expect(server.requests).toBe(0); expect(r.hits).toEqual(lib.search(PARAPHRASE)); expect(calls(f)).toBeGreaterThan(0); expect(r.note).toBeUndefined();
  });
  it('engine "embedding": neural only; when it fails sgrep is NOT used (words answer) and the note says so', async () => {
    const f = fx({ sgrep: true, semantic: { engine: 'embedding' } }); await build(f); server.mode = 'status500'; const r = await f.lib().searchAsync(PARAPHRASE);
    expect(calls(f)).toBe(0); expect(r.hits).toEqual([]); expect(r.note).toMatch(/results use word matching only\.$/);
  });
  it('engine "both": the two semantic legs are fused (a passage both find ranks first, via semantic once)', async () => {
    const f = fx({ sgrep: true, semantic: { engine: 'both' } }); await build(f); const r = await f.lib().searchAsync(PARAPHRASE); expect(calls(f)).toBe(1); expect(r.hits[0]).toMatchObject({ rel: 'fire.md', via: ['semantic'] });
  });
  it('a per-library engine overrides the top-level one, and "embedding": false switches the leg off for one library', async () => {
    const f = fx({ sgrep: true, corpus: { semantic: { engine: 'sgrep' } } }); await build(f); await f.lib().searchAsync(PARAPHRASE); expect(server.requests).toBe(0);
    const g = fx({ corpus: { embedding: false } }); await f.lib().searchAsync(LEXICAL); const r = await g.lib().searchAsync(PARAPHRASE); expect(server.requests).toBe(0); expect(r.hits).toEqual([]); expect(r.note).toBeUndefined();
  });
  it('a per-library embedding block overrides fields of the top-level one (here: a floor so high that nothing passes)', async () => {
    const f = fx({ corpus: { embedding: { semanticMin: 0.99 } } }); await build(f); const r = await f.lib().searchAsync(PARAPHRASE); expect(r.hits).toEqual([]); expect(neuralHealth()['handbook']).toMatchObject({ state: 'ok', hits: 0 });
  });
  it('"semantic": false on a library: no request, no neural leg', async () => {
    const f = fx({ corpus: { semantic: false } }); const r = await f.lib().searchAsync(PARAPHRASE); expect(server.requests).toBe(0); expect(r.hits).toEqual([]); expect(r.note).toBeUndefined();
  });
  it('lexical: true skips the neural leg too (no request)', async () => {
    const f = fx(); await build(f); const r = await f.lib().searchAsync(PARAPHRASE, { lexical: true }); expect(server.requests).toBe(0); expect(r.hits).toEqual([]);
  });
  it('LIBRARIAN_EMBEDDING=off: no request, no stored vector read, the synchronous Level 1 result, and a note that the block is switched off', async () => {
    const f = fx({ sgrep: true, env: { LIBRARIAN_EMBEDDING: 'off' } }); await build(f); const lib = f.lib(); const r = await lib.searchAsync(LEXICAL);
    expect(server.requests).toBe(0); expect(r.hits).toEqual(lib.search(LEXICAL)); expect(r.note).toMatch(/Neural embeddings are switched off \(LIBRARIAN_EMBEDDING=off\) for handbook; semantic matching used sgrep\.$/);
  });
  it('an incomplete block (no model) is reported, not silently ignored: the note says what is missing and Level 1 answers', async () => {
    const f = fx({ embedding: { model: '' } }); const lib = f.lib(); const r = await lib.searchAsync(LEXICAL); expect(r.hits[0]!.rel).toBe('fire.md'); expect(r.note).toMatch(/model is required/); expect(server.requests).toBe(0);
  });
});

describe('the asynchronous path mirrors the synchronous one', () => {
  it('with an empty neural leg (nothing passes the floor) the hits are exactly those of the synchronous search', async () => {
    const f = fx({ embedding: { semanticMin: 1 } }); await build(f); const lib = f.lib();
    for (const q of [LEXICAL, 'isolate the electrical supply before servicing the press', 'overtime approval department head', 'zzzz qqqq nothing like this']) {
      expect((await lib.searchAsync(q, { k: 4 })).hits, q).toEqual(lib.search(q, { k: 4 }));
      expect((await lib.searchAsync(q, { k: 4, perFile: 1 })).hits, q).toEqual(lib.search(q, { k: 4, perFile: 1 }));
    }
  });
  it('searchAsync at the corpus level is the synchronous search when no block applies, with the same result objects', async () => {
    const f = fx({ embedding: null }); const lib = f.lib(); const a = await searchAsync(f.corpus(), f.cfg(), LEXICAL, 4, f.store, f.env); expect(a).toEqual({ hits: lib.search(LEXICAL, { k: 4 }) });
  });
  it('float32 storage gives the same top passage as int8, and its file is four times larger', async () => {
    const i8 = fx(); await build(i8); const f32 = fx({ embedding: { quantize: 'float32' } }); await build(f32);
    const size = (x: Fx) => fs.statSync(path.join(x.store, 'handbook', 'vectors.bin')).size - 16; expect(size(f32)).toBe(size(i8) * 4);
    for (const q of [PARAPHRASE, LEXICAL]) expect((await f32.lib().searchAsync(q)).hits.map((h) => h.rel)).toEqual((await i8.lib().searchAsync(q)).hits.map((h) => h.rel));
  });
  it('the passage text sent to the endpoint carries the document prefix and the heading trail (and the question the query prefix)', async () => {
    const f = fx({ embedding: { documentPrefix: 'passage: ', queryPrefix: 'query: ' } }); await embedIndex(f.corpus(), f.cfg(), f.store, f.env); const first = server.bodies[0]!.input![0]!;
    expect(first.startsWith('passage: ')).toBe(true); expect(server.bodies.flatMap((b) => b.input!).some((t) => t.includes('Fire drill › Evacuation route\n'))).toBe(true);
    await f.lib().searchAsync(PARAPHRASE); expect(server.bodies.at(-1)!.input).toEqual(['query: ' + PARAPHRASE]); void FIRE;
  });
});
