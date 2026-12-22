// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Units of the built-in embedder: pooling, normalisation and the stored int8 rule on a FAKE runtime (the seam the real one uses), the settings of a `provider: "local"` block (defaults, every refusal sentence,
// the `sensitive` rule), and the vector file's identity (what a different embedder, weights file or tokenizer does to `vectorCompat`; `rewriteMeta` touches nothing but the meta file).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from '../../src/config.js';
import { resolveEmbedding, type EmbeddingSettings } from '../../src/embed.js';
import { embedWith } from '../../src/embed/localEngine.js';
import { LocalEmbedError } from '../../src/embed/localBackend.js';
import { WordPiece } from '../../src/embed/wordpiece.js';
import { l2normalize } from '../../src/embed/vecmath.js';
import { encodeRow, quantizeInt8, readVectors, rewriteMeta, vectorCompat, vectorReusable, writeVectors, type EmbedderIdentity } from '../../src/vectors.js';
import { FAKE_DIM, FakeBackend, tokenState, tokenizerJson, wordsOf } from './fakeLocal.js';

let scratch: string;
beforeAll(() => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-lunit-')); });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

const TEXTS = ['fire drill evacuation route', 'payroll overtime approval', 'lockout tagout before servicing the press and then verify zero energy with the meter', ''];
const tok = new WordPiece(tokenizerJson(wordsOf(...TEXTS)), { maxTokens: 64 });
const P = { pooling: 'cls' as const, maxTokens: 64, batch: 8 };
const unitLen = (v: Float32Array): number => Math.hypot(...v);
const states = (text: string): number[][] => tok.encode(text).map(tokenState);
const meanOf = (rows: number[][]): number[] => Array.from({ length: FAKE_DIM }, (_, d) => rows.reduce((s, r) => s + r[d]!, 0) / rows.length);

describe('pooling, normalisation and batching around a fake runtime', () => {
  it('cls pooling takes the first token and normalises it to length 1', async () => {
    const out = await embedWith(new FakeBackend(), tok, TEXTS, P);
    TEXTS.forEach((t, i) => { expect(out[i]).toHaveLength(FAKE_DIM); expect(unitLen(out[i]!)).toBeCloseTo(1, 5); const want = l2normalize(meanOf(states(t))); expect(Array.from(out[i]!)).toEqual(Array.from(want)); });
  });
  it('mean pooling averages the real tokens only (never the padding) and normalises', async () => {
    const out = await embedWith(new FakeBackend(), tok, TEXTS, { ...P, pooling: 'mean' });
    TEXTS.forEach((t, i) => { const rows = states(t); rows[0] = meanOf(states(t)); const want = l2normalize(meanOf(rows)); expect(unitLen(out[i]!)).toBeCloseTo(1, 5); for (let d = 0; d < FAKE_DIM; d++) expect(out[i]![d]).toBeCloseTo(want[d]!, 5); });
    expect(Array.from((await embedWith(new FakeBackend(), tok, [TEXTS[0]!], P))[0]!)).not.toEqual(Array.from(out[0]!));   // the two poolings differ
  });
  it('a text gets the same vector alone, in a batch with longer texts and in another order (padding changes nothing); results come back in the order asked', async () => {
    const alone = await Promise.all(TEXTS.map(async (t) => (await embedWith(new FakeBackend(), tok, [t], P))[0]!)); const together = await embedWith(new FakeBackend(), tok, TEXTS, P);
    const reversed = await embedWith(new FakeBackend(), tok, [...TEXTS].reverse(), P);
    TEXTS.forEach((_, i) => { expect(Array.from(together[i]!)).toEqual(Array.from(alone[i]!)); expect(Array.from(reversed[TEXTS.length - 1 - i]!)).toEqual(Array.from(alone[i]!)); });
  });
  it('batches of `batch` texts, shortest first, each padded only to its own longest text', async () => {
    const b = new FakeBackend(); const texts = ['aaa', 'aaa aaa aaa aaa aaa aaa', 'aaa aaa', 'aaa aaa aaa aaa', 'aaa aaa aaa']; const t2 = new WordPiece(tokenizerJson(['aaa']), { maxTokens: 64 });
    await embedWith(b, t2, texts, { ...P, batch: 2 }); expect(b.runs).toEqual([{ batch: 2, length: 4 }, { batch: 2, length: 6 }, { batch: 1, length: 8 }]);
  });
  it('the stored int8 row is the component times 127, rounded, clamped (the rule of the vector file)', async () => {
    const [v] = await embedWith(new FakeBackend(), tok, [TEXTS[0]!], P); const row = quantizeInt8(v!); const as = new Int8Array(row.buffer, row.byteOffset, row.length);
    expect(Array.from(as)).toEqual(Array.from(v!, (x) => Math.max(-127, Math.min(127, Math.round(x * 127))))); expect(Array.from(encodeRow(v!, 'int8'))).toEqual(Array.from(row)); expect(encodeRow(v!, 'float32')).toHaveLength(FAKE_DIM * 4);
  });
  it('a runtime that returns the wrong amount of numbers is a run error, not wrong vectors', async () => {
    const bad = { runtime: 'x@1', run: async () => ({ data: new Float32Array(3), dim: FAKE_DIM }), close: () => undefined };
    await expect(embedWith(bad, tok, TEXTS, P)).rejects.toThrow(LocalEmbedError);
  });
});

const cfgOf = (block: Record<string, unknown> | undefined, corpus: Partial<CorpusConfig> = {}, top: Record<string, unknown> = {}): { cfg: LibrarianConfig; c: CorpusConfig } => {
  const c: CorpusConfig = { id: 'lib', paths: ['/d'], ...corpus }; return { cfg: { corpora: [c], ...(block ? { embedding: block } : {}), ...top } as LibrarianConfig, c };
};
const LOCAL = { provider: 'local', model: 'bge-test', modelDir: '/srv/models/bge' };
const settingsOf = (block: Record<string, unknown>, corpus: Partial<CorpusConfig> = {}): EmbeddingSettings => { const { cfg, c } = cfgOf(block, corpus); const r = resolveEmbedding(cfg, c, {}); if (r.kind !== 'on') throw new Error(`not on: ${JSON.stringify(r)}`); return r.s; };
const bad = (block: Record<string, unknown>, corpus: Partial<CorpusConfig> = {}): string => { const { cfg, c } = cfgOf(block, corpus); const r = resolveEmbedding(cfg, c, {}); if (r.kind !== 'invalid') throw new Error(`expected invalid, got ${r.kind}`); return r.reason; };

describe('the settings of provider "local"', () => {
  it('a block needs only the provider, a model name and the model folder; everything else has the measured default', () => {
    const s = settingsOf(LOCAL);
    expect(s).toMatchObject({ provider: 'local', baseUrl: '', host: 'in-process', private: true, model: 'bge-test', batch: 8, quantize: 'int8', semanticMin: 0.3, queryTimeoutMs: 8000, indexTimeoutMs: 120000, queryPrefix: '', documentPrefix: '' });
    expect(s.local).toEqual({ modelDir: '/srv/models/bge', modelFile: 'model_optimized.onnx', threads: 2, maxTokens: 512, pooling: 'cls' });
  });
  it('every key is honoured, and the shared ones (prefixes, quantize, semanticMin, batch, timeoutMs) mean what they mean for an endpoint', () => {
    const s = settingsOf({ ...LOCAL, modelFile: 'model.onnx', runtimeDir: '/opt/rt', threads: 4, maxTokens: 256, pooling: 'mean', precision: 'fp16-optimised', batch: 16, timeoutMs: 5000, queryPrefix: 'q: ', documentPrefix: 'd: ', quantize: 'float32', semanticMin: 0.5 });
    expect(s.local).toEqual({ modelDir: '/srv/models/bge', modelFile: 'model.onnx', runtimeDir: '/opt/rt', threads: 4, maxTokens: 256, pooling: 'mean', precision: 'fp16-optimised' });
    expect(s).toMatchObject({ batch: 16, queryTimeoutMs: 5000, indexTimeoutMs: 5000, queryPrefix: 'q: ', documentPrefix: 'd: ', quantize: 'float32', semanticMin: 0.5 });
  });
  it('each mistake is one plain sentence', () => {
    expect(bad({ provider: 'local', model: 'm' })).toBe('modelDir is required for the local provider (the absolute folder that holds the model file and tokenizer.json)');
    expect(bad({ ...LOCAL, modelDir: 'models/bge' })).toBe('modelDir must be an absolute path');
    expect(bad({ ...LOCAL, runtimeDir: 'rt' })).toBe('runtimeDir must be an absolute path (a folder whose node_modules holds onnxruntime-node)');
    expect(bad({ ...LOCAL, modelFile: 'sub/model.onnx' })).toBe('modelFile must be a file name inside modelDir, without a folder');
    expect(bad({ ...LOCAL, modelFile: '' })).toBe('modelFile must be a file name inside modelDir, without a folder');
    expect(bad({ ...LOCAL, threads: 0 })).toBe('threads must be a whole number between 1 and 64'); expect(bad({ ...LOCAL, threads: 1.5 })).toBe('threads must be a whole number between 1 and 64');
    expect(bad({ ...LOCAL, maxTokens: 1024 })).toBe('maxTokens must be a whole number between 8 and 512'); expect(bad({ ...LOCAL, maxTokens: 2 })).toBe('maxTokens must be a whole number between 8 and 512');
    expect(bad({ ...LOCAL, pooling: 'max' })).toBe('pooling must be "cls" or "mean"'); expect(bad({ ...LOCAL, precision: 'x'.repeat(41) })).toBe('precision must be a label of at most 40 characters');
    expect(bad({ ...LOCAL, model: ' ' })).toBe('model is required'); expect(bad({ ...LOCAL, batch: 0 })).toBe('batch must be a whole number between 1 and 512'); expect(bad({ ...LOCAL, quantize: 'int4' })).toBe('quantize must be "int8" or "float32"');
    expect(bad({ provider: 'cohere', model: 'm' })).toBe('provider must be "openai-compatible", "gemini" or "local"');
  });
  it('a baseUrl and a key variable beside "local" are ignored; with no provider the block is an endpoint as before', () => {
    expect(settingsOf({ ...LOCAL, baseUrl: 'https://api.example.org/v1', apiKeyEnv: 'KEY_X' })).toMatchObject({ provider: 'local', host: 'in-process', baseUrl: '' });
    expect(settingsOf({ baseUrl: 'http://127.0.0.1:9/v1', model: 'm' })).toMatchObject({ provider: 'openai-compatible', host: '127.0.0.1:9', private: true });
    expect(bad({ model: 'm' })).toMatch(/^baseUrl is required/);
  });
  it('the library block is laid over the top-level one, and a library may switch to the built-in embedder alone', () => {
    const { cfg, c } = cfgOf({ baseUrl: 'http://127.0.0.1:9/v1', model: 'svc' }, { embedding: { ...LOCAL } as never }); const r = resolveEmbedding(cfg, c, {}); expect(r.kind === 'on' && r.s.provider).toBe('local'); expect(r.kind === 'on' && r.s.model).toBe('bge-test');
  });
  it('SENSITIVE: the built-in embedder is private by construction and is accepted; an endpoint outside private networks is still refused', () => {
    const ok = cfgOf(LOCAL, { sensitive: true }); const r = resolveEmbedding(ok.cfg, ok.c, {}); expect(r.kind).toBe('on'); expect(r.kind === 'on' && r.s.private).toBe(true);
    const off = cfgOf({ baseUrl: 'https://embeddings.example.org/v1', model: 'm' }, { sensitive: true }); const r2 = resolveEmbedding(off.cfg, off.c, {}); expect(r2).toMatchObject({ kind: 'invalid', refusal: true }); expect(r2.kind === 'invalid' && r2.reason).toMatch(/marked sensitive/);
    const lan = cfgOf({ baseUrl: 'http://10.0.0.5:8080/v1', model: 'm' }, { sensitive: true }); expect(resolveEmbedding(lan.cfg, lan.c, {}).kind).toBe('on');
  });
  it('the kill switch and the other switches still apply', () => {
    const { cfg, c } = cfgOf(LOCAL); expect(resolveEmbedding(cfg, c, { LIBRARIAN_EMBEDDING: 'off' })).toMatchObject({ kind: 'off', killed: true }); expect(resolveEmbedding(cfg, { ...c, embedding: false }, {}).kind).toBe('off'); expect(resolveEmbedding(cfg, { ...c, semantic: { engine: 'sgrep' } }, {}).kind).toBe('off');
  });
});

const ID: EmbedderIdentity = { runtime: 'onnxruntime-node@1.31.1', modelFile: 'model.onnx', modelSha256: 'a'.repeat(64), tokenizerSha256: 'b'.repeat(64), pooling: 'cls', maxTokens: 512, precision: 'fp16-optimised' };
const INFO = { model: 'bge-test', endpointHost: 'in-process', dim: 4, quantize: 'int8' as const, prefixes: { query: 'q: ', document: '' } };
const rows = [{ key: 'k1', raw: encodeRow(Float32Array.from([0.5, 0.5, 0.5, 0.5]), 'int8') }, { key: 'k2', raw: encodeRow(Float32Array.from([1, 0, 0, 0]), 'int8') }];
const write = (name: string, info: Parameters<typeof writeVectors>[3]) => { const dir = path.join(scratch, name); writeVectors(dir, 'lib', rows, info); const r = readVectors(dir, 'lib'); if (r.state !== 'ok') throw new Error('read'); return { dir, meta: r.set.meta }; };

describe('what the vector file records about the embedder', () => {
  it('writes the identity of the built-in embedder into the meta file, and nothing new for an endpoint', () => {
    const local = write('id-local', { ...INFO, embedder: ID }).meta; expect(local).toMatchObject({ provider: 'local', runtime: ID.runtime, modelFile: 'model.onnx', modelSha256: ID.modelSha256, tokenizerSha256: ID.tokenizerSha256, pooling: 'cls', maxTokens: 512, precision: 'fp16-optimised', endpointHost: 'in-process' });
    const svc = write('id-svc', { ...INFO, endpointHost: '127.0.0.1:9' }).meta; for (const k of ['provider', 'runtime', 'modelSha256', 'tokenizerSha256', 'pooling', 'maxTokens', 'precision', 'adoptedFrom']) expect(svc).not.toHaveProperty(k);
  });
  const S = (over: Partial<NonNullable<EmbeddingSettings['local']>> = {}, top: Partial<EmbeddingSettings> = {}): EmbeddingSettings => ({ ...settingsOf({ ...LOCAL, precision: 'fp16-optimised' }), model: 'bge-test', ...top, local: { ...settingsOf({ ...LOCAL, precision: 'fp16-optimised' }).local!, ...over } });
  const FOUND = { runtime: 'onnxruntime-node@1.31.1', modelSha256: ID.modelSha256, tokenizerSha256: ID.tokenizerSha256 };
  it('the same embedder is compatible, with and without the hashes found on this machine', () => {
    const { meta } = write('c-same', { ...INFO, embedder: ID }); expect(vectorCompat(meta, S())).toBeNull(); expect(vectorCompat(meta, S(), FOUND)).toBeNull(); expect(vectorReusable(meta, S(), FOUND)).toBe(true);
    expect(vectorCompat(meta, S(), { ...FOUND, runtime: 'onnxruntime-node@1.31.9' })).toBeNull();   // another version of the same runtime is not a reason to rebuild
  });
  it('another weights file, tokenizer, runtime, pooling, text length or precision label means "reindex", with the reason; never silently searched', () => {
    const { meta } = write('c-diff', { ...INFO, embedder: ID });
    expect(vectorCompat(meta, S(), { ...FOUND, modelSha256: 'c'.repeat(64) })).toBe('the model file changed (sha256 aaaaaaaaaaaa -> cccccccccccc)');
    expect(vectorCompat(meta, S(), { ...FOUND, tokenizerSha256: 'd'.repeat(64) })).toBe('the tokenizer file changed (sha256 bbbbbbbbbbbb -> dddddddddddd)');
    expect(vectorCompat(meta, S(), { ...FOUND, runtime: 'other-runtime@2.0.0' })).toBe('the runtime changed (onnxruntime-node -> other-runtime)');
    expect(vectorCompat(meta, S({ pooling: 'mean' }))).toBe('pooling changed (cls -> mean)'); expect(vectorCompat(meta, S({ maxTokens: 256 }))).toBe('the longest text changed (512 -> 256 tokens)'); expect(vectorCompat(meta, S({ precision: 'int8-dynamic' }))).toBe('the precision label changed (fp16-optimised -> int8-dynamic)');
    for (const f of [{ ...FOUND, modelSha256: 'c'.repeat(64) }]) expect(vectorReusable(meta, S(), f)).toBe(false);
    expect(vectorReusable(meta, S({ pooling: 'mean' }))).toBe(false);
  });
  it('the model name, dimension and document prefix are still checked first', () => {
    const { meta } = write('c-old', { ...INFO, embedder: ID }); expect(vectorCompat(meta, S({}, { model: 'other' }))).toBe('the model changed (bge-test -> other)'); expect(vectorCompat(meta, S({}, { documentPrefix: 'd: ' }))).toBe('the document prefix changed');
  });
  it('a legacy file (no provider) was made through an endpoint: it is not the built-in embedder\'s, and it is never reused by it', () => {
    const { meta } = write('c-legacy', { ...INFO, endpointHost: '127.0.0.1:9' });
    expect(vectorCompat(meta, S())).toBe('these vectors were built through an embedding service (127.0.0.1:9), not by the built-in embedder'); expect(vectorReusable(meta, S())).toBe(false);
    const asEndpoint: EmbeddingSettings = { ...S(), provider: 'openai-compatible', host: '127.0.0.1:9' }; expect(vectorCompat(meta, asEndpoint)).toBeNull();   // an endpoint reads it as before
  });
  it('vectors of the built-in embedder are not read when the settings name an endpoint again', () => {
    const { meta } = write('c-back', { ...INFO, embedder: ID }); const asEndpoint: EmbeddingSettings = { ...S(), provider: 'openai-compatible', host: '127.0.0.1:9' };
    expect(vectorCompat(meta, asEndpoint)).toBe('these vectors were built by the built-in embedder, and the settings now name an endpoint'); expect(vectorReusable(meta, asEndpoint)).toBe(false);
  });
});

describe('rewriteMeta (the only thing --verify-adopt writes)', () => {
  it('replaces vectors.meta.json and leaves vectors.bin byte for byte, with the same build id', () => {
    const { dir, meta } = write('rw', { ...INFO, endpointHost: '127.0.0.1:9' }); const bin = path.join(dir, 'lib', 'vectors.bin'); const before = fs.readFileSync(bin);
    const next = rewriteMeta(dir, 'lib', (m) => ({ ...m, provider: 'local', endpointHost: 'in-process', runtime: ID.runtime, modelSha256: ID.modelSha256 }))!;
    expect(next).toMatchObject({ provider: 'local', endpointHost: 'in-process', buildId: meta.buildId, count: 2 }); expect(Buffer.compare(fs.readFileSync(bin), before)).toBe(0);
    const again = readVectors(dir, 'lib'); expect(again.state).toBe('ok'); expect(again.state === 'ok' && again.set.meta.provider).toBe('local'); expect(again.state === 'ok' && Array.from(again.set.raw(0))).toEqual(Array.from(rows[0]!.raw));
  });
  it('refuses to change what the rows are, and reports "nothing to rewrite" for a missing or damaged pair', () => {
    const { dir } = write('rw2', INFO); expect(() => rewriteMeta(dir, 'lib', (m) => ({ ...m, dim: 8 }))).toThrow(/may not change the rows/); expect(() => rewriteMeta(dir, 'lib', (m) => ({ ...m, keys: ['x'] }))).toThrow(/may not change the rows/);
    expect(rewriteMeta(path.join(scratch, 'nowhere'), 'lib', (m) => m)).toBeNull();
  });
});
