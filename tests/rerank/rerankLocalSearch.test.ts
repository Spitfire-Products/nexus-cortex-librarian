// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.0, `"rerank": { "provider": "local", ... }`: the settings and their mistakes, a search reranked by the cross-encoder that runs in this process (the order is the SAME blend of ranks the endpoint providers use),
// every way it can fail (the fused order stays, one line with a `fix:`), the reports of `status` and `doctor`, and the dark identity: with no `rerank` block a search is what it was.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { doctorReportAsync, formatDoctor } from '../../src/doctor.js';
import { closeLocalEmbedders, getLocalReranker, type LocalOpts } from '../../src/embed/localEmbedder.js';
import { openLibrary } from '../../src/library.js';
import { blendOrder, DEFAULT_LOCAL_RERANK_TIMEOUT_MS, DEFAULT_LOCAL_RERANK_TOP_N, formatRerank, rerankReport, resolveRerank } from '../../src/rerank.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { fakeFactory, wordsOf, writeModelDir } from '../embedding/fakeLocal.js';
import { makeRx, note, Q, rels, TABLE, type Rx, type Spec } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let workerFile: string; let backendModule: string; let n = 0;
const WORDS = wordsOf(Q, TABLE, ...Array.from({ length: 8 }, (_, i) => note(i + 1)));
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rlsearch-')); workerFile = path.join(scratch, 'embedWorker.mjs'); backendModule = path.join(scratch, 'fakeBackend.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  await esbuild.build({ entryPoints: [path.join(pkg, 'tests/embedding/fakeBackendModule.ts')], outfile: backendModule, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60000);
afterEach(async () => { await closeLocalEmbedders(); delete process.env['FAKE_EMBED_BUSY_MS']; });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

const modelDir = (): string => writeModelDir(path.join(scratch, `m${++n}`), WORDS, {}, 'model.onnx');
/** a library whose configuration names the built-in reranker; `block` is laid over the defaults of the test */
const rx = (block: Record<string, unknown> | null = {}, spec: Spec = {}): Rx => makeRx(scratch, 'http://127.0.0.1:1', { ...spec, rerank: block === null ? null : { provider: 'local', model: 'fake-ce', baseUrl: undefined, apiKeyEnv: undefined, modelDir: modelDir(), modelFile: 'model.onnx', threads: 1, topN: 8, blend: 1, ...block } });
const opts = (o: LocalOpts = {}): LocalOpts => ({ backend: fakeFactory({ score: (q, p) => (p.reduce((a, x) => a + x, 0) % 97) / 10 }), workerFile: null, cwd: scratch, ...o });
const bare = (f: Rx) => { const { rerank: _r, ...rest } = f.cfg(); void _r; return openLibrary(rest, f.env); };

describe('the settings', () => {
  const cfgOf = (b: Record<string, unknown>) => rx(b).cfg();
  it('defaults: the weights file model_int8.onnx, 2 threads, pairs of 256 tokens, the best 12 passages, blend 0.5, 2.5 s; nothing leaves the process, so a sensitive library may use it', () => {
    const f = rx({ modelFile: undefined, threads: undefined, topN: undefined, blend: undefined }, { corpus: { sensitive: true } }); const r = resolveRerank(f.cfg(), f.cfg().corpora, f.env);
    expect(r).toMatchObject({ kind: 'on', s: { provider: 'local', model: 'fake-ce', host: 'in-process', private: true, topN: 12, blend: 0.5, timeoutMs: 2500, local: { modelFile: 'model_int8.onnx', threads: 2, maxTokens: 256 } } });
    expect(DEFAULT_LOCAL_RERANK_TOP_N).toBe(12); expect(DEFAULT_LOCAL_RERANK_TIMEOUT_MS).toBe(2500);
  });
  it('a mistake is REPORTED with a sentence (as the other blocks do), never replaced by a default', () => {
    const bad = (b: Record<string, unknown>): string => { const r = resolveRerank(cfgOf(b), [], {}); return r.kind === 'invalid' ? r.reason : r.kind; };
    expect(bad({ model: undefined })).toMatch(/model is required for the "local" provider/); expect(bad({ modelDir: undefined })).toMatch(/modelDir is required for the "local" provider/); expect(bad({ modelDir: 'relative/dir' })).toBe('on');   // 0.12.1: taken from the folder of the configuration file (tests/embedding/modelDirPath.test.ts)
    expect(bad({ runtimeDir: 'rel' })).toMatch(/runtimeDir must be an absolute path/); expect(bad({ modelFile: 'sub/model.onnx' })).toMatch(/modelFile must be a file name inside modelDir/); expect(bad({ threads: 0 })).toBe('threads must be a whole number between 1 and 64');
    expect(bad({ maxTokens: 8 })).toBe('maxTokens must be a whole number between 16 and 512'); expect(bad({ maxTokens: 600 })).toMatch(/between 16 and 512/); expect(bad({ topN: 1 })).toBe('topN must be a whole number between 2 and 50'); expect(bad({ blend: 2 })).toMatch(/blend must be a number between 0/); expect(bad({ timeoutMs: 5 })).toBe('timeoutMs must be between 100 and 600000');
    expect(bad({ provider: 'nope' })).toBe('provider must be "cohere-compatible", "tei", "workers-ai" or "local"');
  });
  it('the package kill switch switches it off with a note, the settings of an endpoint are untouched by the new keys', () => {
    const f = rx(); expect(resolveRerank(f.cfg(), [], { LIBRARIAN_NO_RERANK: '1' })).toMatchObject({ kind: 'off', killed: true });
    const e = makeRx(scratch, 'http://127.0.0.1:9', { rerank: { provider: 'tei', model: undefined } }); expect(resolveRerank(e.cfg(), [], e.env)).toMatchObject({ kind: 'on', s: { provider: 'tei', topN: 24, timeoutMs: 6000 } });
  });
});

describe('a search reranked in process', () => {
  it('the fused top is put in the order of the SAME blend of ranks the endpoint providers use: blend 1 = the cross-encoder order, blend 0 = the fused order; the logit rides on each passage', async () => {
    const f = rx({ blend: 1 }); const o = opts(); const lib = f.lib({ local: o }); const fused = rels((await bare(f).searchAsync(Q, { k: 8 })).hits); expect(fused).toHaveLength(8);
    const r = await lib.searchAsync(Q, { k: 8 }); expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 8 }); expect(r.note).toBeUndefined();
    // the expected order, from the scores the stand-in gives the same texts directly (heading path, newline, passage: what is sent)
    const direct = await getLocalReranker({ modelDir: f.cfg().rerank!.modelDir!, modelFile: 'model.onnx', threads: 1 }, o).score(Q, (await bare(f).searchAsync(Q, { k: 8 })).hits.map((h) => `${h.heading}\n${h.text}`), { maxTokens: 256, batch: 8, timeoutMs: 5000 });
    const order = blendOrder(direct, 1); expect(rels(r.hits)).toEqual(order.map((i) => fused[i]!)); expect(r.hits.every((h) => typeof h.rerankScore === 'number')).toBe(true);
    const half = await rx({ blend: 0 }).lib({ local: opts() }).searchAsync(Q, { k: 8 }); expect(rels(half.hits)).toHaveLength(8);
    const zero = rx({ blend: 0 }); expect(rels((await zero.lib({ local: opts() }).searchAsync(Q, { k: 8 })).hits)).toEqual(rels((await bare(zero).searchAsync(Q, { k: 8 })).hits));
  });
  it('the number of passages scored is topN (the pool is filled to it), and the table rule keeps the fused top 3', async () => {
    const f = rx({ blend: 1, topN: 5 }); const o = opts(); const r = await f.lib({ local: o }).searchAsync(Q, { k: 6 }); expect(r.rerank).toMatchObject({ state: 'ok', candidates: 5 });
    const fused = rels((await bare(f).searchAsync(Q, { k: 8 })).hits); for (const x of fused.slice(0, 3)) expect(rels(r.hits)).toContain(x);
  });
  it('a missing weights file keeps the fused order and says so in one line with a fix', async () => {
    const f = rx(); fs.rmSync(path.join(f.cfg().rerank!.modelDir!, 'model.onnx')); const r = await f.lib({ local: opts() }).searchAsync(Q, { k: 6 }); const fused = rels((await bare(f).searchAsync(Q, { k: 6 })).hits);
    expect(rels(r.hits)).toEqual(fused); expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused', fix: expect.stringContaining('copy model.onnx') }); expect(r.note).toMatch(/^rerank: failed \(model\.onnx is missing from the model folder .*\); the fused order is kept\. fix: copy model\.onnx into /);
  });
  it('a missing runtime keeps the fused order, with the install line and the block to set', async () => {
    const f = rx(); const r = await f.lib({ local: { workerFile: null, cwd: scratch, runtimeFrom: path.join(scratch, 'nowhere', 'x.js') } }).searchAsync(Q, { k: 6 });
    expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused', fix: expect.stringContaining('ONNXRUNTIME_NODE_INSTALL=skip npm install') }); expect(r.rerank!.fix).toMatch(/or set rerank\.runtimeDir$/); expect(r.rerank!.fix).not.toMatch(/embedding\.runtimeDir/); expect(r.note).toMatch(/the ONNX runtime \(onnxruntime-node\) was not found.*fix: run ONNXRUNTIME_NODE_INSTALL/);
  });
  it('a model that gives the wrong number of logits keeps the fused order with a sentence', async () => {
    const f = rx(); const r = await f.lib({ local: opts({ backend: fakeFactory({ scoreWidth: 3 }) }) }).searchAsync(Q, { k: 6 }); expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused' }); expect(r.note).toMatch(/gives 3 numbers per pair/);
  });
  it('a rerank that does not finish in time keeps the fused order and says how long it waited (the worker is busy, our thread is not)', async () => {
    process.env['FAKE_EMBED_BUSY_MS'] = '700'; const f = rx({ timeoutMs: 250 }); const r = await f.lib({ local: { workerFile, backendModule, cwd: scratch } }).searchAsync(Q, { k: 6 });
    expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused' }); expect(r.note).toMatch(/^rerank: failed \((the reranking model is still loading|the local reranker did not answer within 0\.3 s)/);
  });
  it('the arithmetic is the endpoint providers\' arithmetic: with no neural leg, no embedding block, the same search is reranked words-only', async () => {
    const f = rx({ blend: 1 }); const r = await f.lib({ local: opts() }).searchAsync(Q, { k: 4 }); expect(r.hits).toHaveLength(4); expect(r.rerank?.state).toBe('ok');
  });
});

describe('dark identity: nothing changes without the block', () => {
  it('with no `rerank` block a search gives exactly what it gave, with no `rerank` info, and a block of an endpoint is not touched by the built-in reranker', async () => {
    const f = rx(null); const a = await f.lib({ local: opts() }).searchAsync(Q, { k: 6 }); expect(a).not.toHaveProperty('rerank'); expect(a.hits.every((h) => !('rerankScore' in h))).toBe(true);
    const g = rx(null); const b = openLibrary(g.cfg(), g.env).search(Q, { k: 6 }); expect(rels(a.hits)).toEqual(rels(b)); expect(JSON.stringify(a.hits.map((h) => ({ ...h, corpus: 0, file: 0 })))).toBe(JSON.stringify(b.map((h) => ({ ...h, corpus: 0, file: 0 }))));
  });
});

describe('what status and doctor say', () => {
  it('status reads two files and one folder and loads nothing: the model, the runtime, the settings; a missing file or runtime is an `error` with its fix', () => {
    const f = rx(); const s = libraryStatus(f.home, { env: f.env, builtinDir: null }, f.cfg()); const r = rerankReport(f.cfg(), f.cfg().corpora, f.env, opts());
    expect(r).toMatchObject({ state: 'configured', provider: 'local', host: 'in-process', private: true, model: 'fake-ce', topN: 8, blend: 1, local: { modelFile: 'model.onnx', modelFileFound: true, tokenizerFound: true, threads: 1, maxTokens: 256, runtime: { found: true } } }); expect(r!.local!.loaded).toBeUndefined();
    const text = formatRerank(r).join('\n'); expect(text).toMatch(/^rerank configured  built-in cross-encoder fake-ce \(in this process: passages stay inside it\): model\.onnx \d/); expect(text).toContain('not loaded in this process'); expect(s.rerank?.provider).toBe('local');
    const bad = rx(); fs.rmSync(path.join(bad.cfg().rerank!.modelDir!, 'model.onnx')); const br = rerankReport(bad.cfg(), bad.cfg().corpora, bad.env, opts())!;
    expect(br).toMatchObject({ state: 'error', reason: expect.stringContaining('model.onnx is missing'), fix: expect.stringContaining('copy model.onnx into') }); const bt = formatRerank(br); expect(bt[0]).toMatch(/^rerank error/); expect(bt.some((l) => /^ {2}fix: copy model\.onnx/.test(l))).toBe(true); expect(bt.join('\n')).toContain('NOT FOUND');
    const nort = rerankReport(f.cfg(), f.cfg().corpora, f.env, { workerFile: null, cwd: scratch, runtimeFrom: path.join(scratch, 'nowhere', 'x.js') })!; expect(nort).toMatchObject({ state: 'error', fix: expect.stringMatching(/ONNXRUNTIME_NODE_INSTALL=skip npm install.*rerank\.runtimeDir$/) }); expect(formatRerank(nort).join('\n')).toContain('runtime NOT FOUND');
  });
  it('status of a block that is invalid says why', () => {
    const f = rx({ topN: 99 }); const s = libraryStatus(f.home, { env: f.env, builtinDir: null }, f.cfg()); expect(s.rerank).toMatchObject({ state: 'invalid', provider: 'local', reason: expect.stringContaining('topN must be') }); expect(formatStatus(s)).toContain('rerank invalid');
  });
  it('doctor LOADS the model and scores the probe: ok with the load time, the thread, the weights and tokenizer hashes', async () => {
    const f = rx(); const o = opts(); const d = await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home, local: o }); const r = d.rerank!;
    expect(r).toMatchObject({ state: 'ok', provider: 'local', probe: { state: 'ok' }, local: { loaded: { thread: 'inline' }, found: { runtime: 'fake-runtime@0.0.1' } } }); expect(r.local!.found!.modelSha256).toMatch(/^[0-9a-f]{64}$/); expect(r.local!.found!.tokenizerSha256).toMatch(/^[0-9a-f]{64}$/);
    const text = formatDoctor(d); expect(text).toMatch(/rerank ok +\d+ ms +built-in cross-encoder fake-ce/); expect(text).toMatch(/loaded in \d+ ms \(hashing \d+ ms\), running in the calling thread; weights [0-9a-f]{12}, tokenizer [0-9a-f]{12}/); expect(d.corpora[0]!.level).toBe(1);
  });
  it('doctor on a missing weights file: error with the fix, no crash', async () => {
    const f = rx(); fs.rmSync(path.join(f.cfg().rerank!.modelDir!, 'model.onnx')); const d = await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home, local: opts() }); const text = formatDoctor(d);
    expect(d.rerank).toMatchObject({ state: 'error', fix: expect.stringContaining('copy model.onnx') }); expect(text).toContain('fix: copy model.onnx'); expect(d.ok).toBe(true);
  });
});
