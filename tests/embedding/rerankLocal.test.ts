// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.0, the built-in reranker as one more session in the embedder's worker thread: it shares the worker and the queue (a rerank has question priority), a cold rerank waits a bounded time, a failure to load is
// remembered, a close releases the session (the 0.11.1 lessons: a worker is never stopped while a session is being created, a closed host is never handed out again).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { closeLocalEmbedders, COLD_QUERY_WAIT_MS, getLocalEmbedder, getLocalReranker, peekLocalReranker, releaseLocalEmbedders, type LocalOpts } from '../../src/embed/localEmbedder.js';
import { fakeFactory, wordsOf, writeModelDir } from './fakeLocal.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let workerFile: string; let backendModule: string; let n = 0;
const WORDS = wordsOf('how often is the pin gauge calibrated every twelve months fire drill route payroll overtime approval');
const Q = 'how often is the pin gauge calibrated'; const TEXTS = ['fire drill route', 'the pin gauge is calibrated every twelve months', 'payroll overtime approval'];
const model = (pair = true) => ({ modelDir: writeModelDir(path.join(scratch, `m${++n}`), WORDS, {}, 'model.onnx', undefined, pair), modelFile: 'model.onnx', threads: 1 });
const R = { maxTokens: 64, batch: 8, timeoutMs: 5000 };
const lines = (f: string): string[] => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const settled = <T>(p: Promise<T>): Promise<string> => p.then(() => 'resolved', (e: unknown) => (e as { kind?: string }).kind ?? String(e));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rloc-')); workerFile = path.join(scratch, 'embedWorker.mjs'); backendModule = path.join(scratch, 'fakeBackend.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  await esbuild.build({ entryPoints: [path.join(pkg, 'tests/embedding/fakeBackendModule.ts')], outfile: backendModule, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60000);
afterEach(async () => { await closeLocalEmbedders(); for (const k of ['FAKE_EMBED_BUSY_MS', 'FAKE_EMBED_LOAD_MS', 'FAKE_EMBED_CLOSE_LOG', 'FAKE_EMBED_THREAD_LOG']) delete process.env[k]; });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

describe('one worker thread, one queue, two models', () => {
  it('the reranker joins the worker of a running embedder: both sessions are made in the SAME thread, and a rerank scores in order', async () => {
    const log = path.join(scratch, `threads-${++n}.log`); process.env['FAKE_EMBED_THREAD_LOG'] = log; const o: LocalOpts = { workerFile, backendModule, cwd: scratch };
    const em = getLocalEmbedder(model(), o); await em.prepare({ timeoutMs: 10000 }); const rr = getLocalReranker(model(), o); expect(rr.host).toBe(em);
    const s = await rr.score(Q, TEXTS, R); expect(s).toHaveLength(3); expect(s[1]!).toBeGreaterThan(s[0]!); expect(s[1]!).toBeGreaterThan(s[2]!);
    const ids = lines(log); expect(ids).toHaveLength(2); expect(ids[0]).toBe(ids[1]); expect(Number(ids[0])).toBeGreaterThan(0); expect(em.state().thread).toBe('worker'); expect(rr.state()).toMatchObject({ loaded: true, thread: 'worker' }); expect(em.state().loaded).toBe(true);
    expect(rr.loadedInfo).toMatchObject({ runtime: 'fake-runtime@0.0.1', modelFile: 'model.onnx' }); expect(rr.loadedInfo!.modelSha256).not.toBe(em.loadedInfo!.modelSha256 + 'x');
  });
  it('with no embedder running the reranker makes a worker of its own; peekLocalReranker starts nothing', async () => {
    const o: LocalOpts = { workerFile, backendModule, cwd: scratch }; const t = model(); expect(peekLocalReranker(t, o)).toBeNull();
    const rr = getLocalReranker(t, o); expect(rr.state().loaded).toBe(false); await rr.prepare({ timeoutMs: 10000 }); expect(peekLocalReranker(t, o)!.state().loaded).toBe(true); expect(rr.state().thread).toBe('worker');
  });
  it('a rerank is a question: it goes ahead of the indexing batches that are queued, behind the one that is running', async () => {
    process.env['FAKE_EMBED_BUSY_MS'] = '200'; const o: LocalOpts = { workerFile, backendModule, cwd: scratch }; const t = model(); const em = getLocalEmbedder(t, o); const rr = getLocalReranker(model(), o); expect(rr.host).toBe(em);
    await em.prepare({ timeoutMs: 5000 }); await rr.prepare({ timeoutMs: 5000 }); const order: string[] = []; const P = { pooling: 'cls' as const, maxTokens: 64, batch: 8, timeoutMs: 20000 };
    const a = em.embed(['fire'], { priority: 'index', ...P }).then(() => order.push('index-1')); await sleep(50);   // running now (in the worker: its run blocks the worker's thread, not ours)
    const b = em.embed(['drill'], { priority: 'index', ...P }).then(() => order.push('index-2')); const c = em.embed(['route'], { priority: 'index', ...P }).then(() => order.push('index-3'));
    const d = rr.score(Q, TEXTS, R).then(() => order.push('rerank')); await Promise.all([a, b, c, d]); expect(order).toEqual(['index-1', 'rerank', 'index-2', 'index-3']);
  });
});

describe('a cold rerank, a failed load, a close', () => {
  it('a rerank that finds the model still loading waits at most its limit, says so, and the next one finds it ready', async () => {
    process.env['FAKE_EMBED_LOAD_MS'] = '900'; const rr = getLocalReranker(model(), { workerFile, backendModule, cwd: scratch });
    const first = await rr.score(Q, TEXTS, { ...R, timeoutMs: 300 }).then(() => null, (e: Error & { kind?: string }) => e); expect(first).toMatchObject({ kind: 'timeout' }); expect(first!.message).toMatch(/the reranking model is still loading .* it keeps loading and the next question will find it ready/);
    await sleep(1500); const again = await rr.score(Q, TEXTS, R); expect(again).toHaveLength(3); expect(COLD_QUERY_WAIT_MS).toBe(3000);
  });
  it('a missing weights file is reported with what to copy, remembered for a minute (the second call does not touch the worker), and `retry` forgets it', async () => {
    const t = model(); fs.rmSync(path.join(t.modelDir, 'model.onnx')); const rr = getLocalReranker(t, { backend: fakeFactory(), workerFile: null, cwd: scratch });
    const e1 = await rr.score(Q, TEXTS, R).then(() => null, (e: Error & { kind?: string; fix?: string }) => e); expect(e1).toMatchObject({ kind: 'model-file', fix: expect.stringContaining('copy model.onnx') });
    expect(rr.state().failure).toMatchObject({ kind: 'model-file' }); const e2 = await rr.score(Q, TEXTS, R).then(() => null, (e: Error & { kind?: string }) => e); expect(e2).toMatchObject({ kind: 'model-file' });
    fs.writeFileSync(path.join(t.modelDir, 'model.onnx'), 'weights'); await expect(rr.prepare({ retry: true, timeoutMs: 5000 })).resolves.toMatchObject({ modelFile: 'model.onnx' }); expect(rr.state().failure).toBeUndefined();
  });
  it('a tokenizer without a pair template is a failure with a fix, not a crash', async () => {
    const rr = getLocalReranker(model(false), { backend: fakeFactory(), workerFile: null, cwd: scratch }); expect(await settled(rr.score(Q, TEXTS, R))).toBe('tokenizer-unsupported');
  });
  it('closeLocalEmbedders releases the reranker session in its worker (asked to release before the thread stops), and the next call makes a NEW host', async () => {
    const log = path.join(scratch, `close-${++n}.log`); process.env['FAKE_EMBED_CLOSE_LOG'] = log; const o: LocalOpts = { workerFile, backendModule, cwd: scratch };
    const em = getLocalEmbedder(model(), o); const rr = getLocalReranker(model(), o); await em.prepare({ timeoutMs: 10000 }); await rr.score(Q, TEXTS, R);
    await closeLocalEmbedders(); expect(lines(log)).toEqual(['closed', 'closed']); expect(em.isClosed).toBe(true); expect(await settled(rr.score(Q, TEXTS, R))).toBe('stopped');
    const rr2 = getLocalReranker(model(), o); expect(rr2.host).not.toBe(em);
  });
  it('a reranker alone is released by close too (inline, through the stand-in factory), exactly once', async () => {
    const f = fakeFactory(); const rr = getLocalReranker(model(), { backend: f, workerFile: null, cwd: scratch }); await rr.score(Q, TEXTS, R); expect(f.made).toHaveLength(1);
    await Promise.all([rr.host.close(), rr.host.close()]); expect(f.made[0]!.closes).toBe(1);
  });
  it('an owner that lets go releases the reranker when no other owner uses the host', async () => {
    const f = fakeFactory(); const a = {}; const b = {}; const rr = getLocalReranker(model(), { backend: f, workerFile: null, cwd: scratch, owner: a }); await rr.score(Q, TEXTS, R);
    getLocalReranker(model(), { backend: f, workerFile: null, cwd: scratch, owner: b }); await releaseLocalEmbedders(a); expect(rr.host.isClosed).toBe(false); await releaseLocalEmbedders(b); expect(rr.host.isClosed).toBe(true); expect(f.made[0]!.closes).toBe(1);
  });
  it('a close while a session is being created waits for the creation (loadWaitMs) instead of stopping the thread inside it', async () => {
    process.env['FAKE_EMBED_LOAD_MS'] = '600'; const log = path.join(scratch, `late-${++n}.log`); process.env['FAKE_EMBED_CLOSE_LOG'] = log; const rr = getLocalReranker(model(), { workerFile, backendModule, cwd: scratch });
    const pending = rr.score(Q, TEXTS, { ...R, timeoutMs: 10000 }).then(() => 'scored', (e: { kind?: string }) => e.kind); await sleep(150); expect(rr.host.loading).toBe(true);
    const t0 = Date.now(); await closeLocalEmbedders({ loadWaitMs: 5000 }); expect(Date.now() - t0).toBeGreaterThanOrEqual(300); expect(lines(log)).toEqual(['closed']); expect(await pending).toBe('stopped');
  });
});
