// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The embedder around the runtime: one engine per model file, the queue (a question goes ahead of indexing batches), the worker thread (a run that blocks its thread does not block ours), a cold start that does
// not hold a search, a remembered load failure, the files and the runtime that can be missing (the outcome names them, with the fix), and the real onnxruntime adapter against a stub package.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { LocalEmbedError } from '../../src/embed/localBackend.js';
import { closeLocalEmbedders, COLD_QUERY_WAIT_MS, getLocalEmbedder, type LocalOpts } from '../../src/embed/localEmbedder.js';
import { locateRuntime, runtimeInstallLine } from '../../src/embed/localFiles.js';
import { FakeBackend, fakeFactory, wordsOf, writeModelDir, writeOrtStub as stub } from './fakeLocal.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let workerFile: string; let backendModule: string; let n = 0;
const WORDS = wordsOf('fire drill evacuation route payroll overtime approval lockout tagout');
const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const P = { pooling: 'cls' as const, maxTokens: 64, batch: 8 };
/** a fresh model folder (so no test shares an embedder with another) */
const model = (): { modelDir: string; modelFile: string; threads: number } => { const modelDir = writeModelDir(path.join(scratch, `m${++n}`), WORDS); return { modelDir, modelFile: 'model.onnx', threads: 1 }; };
const em = (o: LocalOpts = {}) => { const t = model(); return { t, e: getLocalEmbedder(t, { cwd: scratch, ...o }) }; };

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-lemb-')); workerFile = path.join(scratch, 'embedWorker.mjs'); backendModule = path.join(scratch, 'fakeBackend.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  await esbuild.build({ entryPoints: [path.join(pkg, 'tests/embedding/fakeBackendModule.ts')], outfile: backendModule, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60000);
afterEach(async () => { await closeLocalEmbedders(); delete process.env['FAKE_EMBED_BUSY_MS']; });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

describe('one embedder per model file', () => {
  it('the same model file gives the same embedder, whatever asks; another folder gives another one', () => {
    const f = fakeFactory(); const t = model(); const a = getLocalEmbedder(t, { backend: f, cwd: scratch }); expect(getLocalEmbedder({ ...t }, { backend: f, cwd: scratch })).toBe(a); expect(getLocalEmbedder(model(), { backend: f, cwd: scratch })).not.toBe(a);
  });
  it('the model loads once; the engine knows the hashes of the two files; texts come back normalised in order', async () => {
    const f = fakeFactory(); const { t, e } = em({ backend: f, workerFile: null });
    const a = await e.embed(['fire drill', 'payroll overtime'], { priority: 'index', ...P, timeoutMs: 5000 }); const b = await e.embed(['lockout'], { priority: 'query', ...P, timeoutMs: 5000 });
    expect(a).toHaveLength(2); expect(b).toHaveLength(1); expect(f.made).toHaveLength(1); expect(Math.hypot(...a[0]!)).toBeCloseTo(1, 5);
    const info = e.loadedInfo!; expect(info).toMatchObject({ runtime: 'fake-runtime@0.0.1', modelFile: 'model.onnx', modelSha256: sha(path.join(t.modelDir, 'model.onnx')), tokenizerSha256: sha(path.join(t.modelDir, 'tokenizer.json')) });
    expect(e.state()).toMatchObject({ loaded: true, thread: 'inline' });
  });
});

describe('the worker thread', () => {
  it('gives the very vectors the inline path gives', async () => {
    const t = model(); const texts = ['fire drill evacuation', 'overtime', ''];
    const inline = await getLocalEmbedder(t, { backend: fakeFactory(), cwd: scratch }).embed(texts, { priority: 'index', ...P, timeoutMs: 5000 });
    const w = getLocalEmbedder(t, { workerFile, backendModule, cwd: scratch }); expect(w.state().thread).toBe('worker'); const viaWorker = await w.embed(texts, { priority: 'index', ...P, timeoutMs: 20000 });
    viaWorker.forEach((v, i) => expect(Array.from(v)).toEqual(Array.from(inline[i]!))); expect(w.state()).toMatchObject({ loaded: true, thread: 'worker' }); expect(w.loadedInfo!.modelSha256).toBe(sha(path.join(t.modelDir, 'model.onnx')));
  });
  it('a run that blocks its thread does not stop a timer on ours (the same fake run inline does)', async () => {
    process.env['FAKE_EMBED_BUSY_MS'] = '150'; const w = getLocalEmbedder(model(), { workerFile, backendModule, cwd: scratch }); await w.prepare({ timeoutMs: 20000 });
    let ticks = 0; const timer = setInterval(() => { ticks++; }, 10); const t0 = Date.now();
    for (let i = 0; i < 3; i++) await w.embed(['fire drill'], { priority: 'index', ...P, timeoutMs: 20000 });
    clearInterval(timer); const ms = Date.now() - t0; expect(ms).toBeGreaterThanOrEqual(430); expect(ticks).toBeGreaterThan(Math.floor(ms / 10) * 0.3);   // about one tick per 10 ms all along (a loaded machine gets fewer, never none)
    const inline = getLocalEmbedder(model(), { backend: fakeFactory({ busyMs: 150 }), cwd: scratch }); await inline.prepare(); let ticks2 = 0; const timer2 = setInterval(() => { ticks2++; }, 10);
    for (let i = 0; i < 3; i++) await inline.embed(['fire drill'], { priority: 'index', ...P, timeoutMs: 20000 }); clearInterval(timer2); expect(ticks2).toBeLessThanOrEqual(6);   // blocked: (almost) no tick for 450 ms
  });
  it('a question waits for at most the batch that is running: it goes ahead of the queued indexing batches', async () => {
    process.env['FAKE_EMBED_BUSY_MS'] = '120'; const w = getLocalEmbedder(model(), { workerFile, backendModule, cwd: scratch }); await w.prepare({ timeoutMs: 20000 });
    const order: string[] = []; const job = (label: string, priority: 'query' | 'index') => w.embed([label], { priority, ...P, timeoutMs: 20000 }).then(() => { order.push(label); });
    const all = [job('batch1', 'index'), job('batch2', 'index'), job('batch3', 'index'), job('batch4', 'index')]; await sleep(30); all.push(job('question1', 'query'), job('question2', 'query')); await Promise.all(all);
    expect(order).toEqual(['batch1', 'question1', 'question2', 'batch2', 'batch3', 'batch4']);
  });
  it('close() stops the worker and the next call starts a new one that loads the model again', async () => {
    const w = getLocalEmbedder(model(), { workerFile, backendModule, cwd: scratch }); await w.embed(['fire'], { priority: 'query', ...P, timeoutMs: 20000 }); expect(w.state().loaded).toBe(true);
    await closeLocalEmbedders(); expect(w.state().loaded).toBe(false); await expect(w.embed(['fire'], { priority: 'query', ...P, timeoutMs: 1000 })).rejects.toThrow(/closed/);
  });
});

describe('a cold start does not hold a search', () => {
  const slowLoad = (ms: number) => { const made: FakeBackend[] = []; const f = Object.assign(async () => { await sleep(ms); const b = new FakeBackend(); made.push(b); return b; }, { made }); return f; };
  it('a question that finds the model still loading gives up at its limit, says the model is loading, and the load goes on; the next question is served', async () => {
    const f = slowLoad(700); const { e } = em({ backend: f, workerFile: null }); const t0 = Date.now();
    const err = await e.embed(['fire'], { priority: 'query', ...P, timeoutMs: 150 }).catch((x: unknown) => x) as LocalEmbedError; expect(err).toBeInstanceOf(LocalEmbedError); expect(err.kind).toBe('timeout'); expect(err.message).toMatch(/the embedding model is still loading/); expect(Date.now() - t0).toBeLessThan(500);
    expect(e.state()).toMatchObject({ loaded: false, loading: true }); await e.prepare({ timeoutMs: 5000 }); expect(e.state().loaded).toBe(true);
    const t1 = Date.now(); const v = await e.embed(['fire'], { priority: 'query', ...P, timeoutMs: 150 }); expect(v).toHaveLength(1); expect(Date.now() - t1).toBeLessThan(150); expect(f.made).toHaveLength(1);
  });
  it('the longest a question waits for a cold model is 3 seconds, whatever its own limit', () => { expect(COLD_QUERY_WAIT_MS).toBe(3000); });
});

describe('what can be missing, and what is said', () => {
  it('a failed load is remembered for a minute: the next question fails at once without trying again; prepare({ retry }) tries again', async () => {
    let calls = 0; const f = (async () => { calls++; throw new LocalEmbedError('runtime', 'the ONNX runtime was not found', 'run the install line'); }) as never; const { e } = em({ backend: f, workerFile: null });
    await expect(e.embed(['x'], { priority: 'query', ...P, timeoutMs: 1000 })).rejects.toMatchObject({ kind: 'runtime', fix: 'run the install line' }); expect(calls).toBe(1);
    await expect(e.embed(['x'], { priority: 'query', ...P, timeoutMs: 1000 })).rejects.toMatchObject({ kind: 'runtime' }); expect(calls).toBe(1); expect(e.state().failure).toMatchObject({ kind: 'runtime', fix: 'run the install line' });
    await expect(e.prepare({ retry: true })).rejects.toBeInstanceOf(LocalEmbedError); expect(calls).toBe(2);
  });
  it('a run that fails once is not remembered (only a problem of the machine is)', async () => {
    const f = fakeFactory({ failOnRun: 1 }); const { e } = em({ backend: f, workerFile: null });
    await expect(e.embed(['fire'], { priority: 'query', ...P, timeoutMs: 1000 })).rejects.toThrow(/fake runtime failed on purpose/); await expect(e.embed(['fire'], { priority: 'query', ...P, timeoutMs: 1000 })).resolves.toHaveLength(1);
  });
  it('a missing runtime is named with every place that was looked at and the exact install line', async () => {
    const rt = path.join(scratch, 'empty-runtime'); fs.mkdirSync(rt); const t = model(); const e = getLocalEmbedder({ ...t, runtimeDir: rt }, { cwd: scratch, runtimeFrom: path.join(scratch, 'nowhere', 'x.js'), workerFile: null });
    const err = await e.embed(['x'], { priority: 'query', ...P, timeoutMs: 2000 }).catch((x: unknown) => x) as LocalEmbedError;
    expect(err.kind).toBe('runtime'); expect(err.message).toContain('the ONNX runtime (onnxruntime-node) was not found'); expect(err.message).toContain(`runtimeDir ${rt}`); expect(err.message).toContain("the librarian's own install"); expect(err.message).toContain('the current project');
    expect(err.fix).toBe(`run ONNXRUNTIME_NODE_INSTALL=skip npm install --prefix ${rt} onnxruntime-node@~1.31.0`);
  });
  it('without a runtimeDir the fix says where to run the install line, or to set runtimeDir', async () => {
    const t = model(); const e = getLocalEmbedder(t, { cwd: scratch, runtimeFrom: path.join(scratch, 'nowhere', 'x.js'), workerFile: null }); const err = await e.embed(['x'], { priority: 'query', ...P, timeoutMs: 2000 }).catch((x: unknown) => x) as LocalEmbedError;
    expect(err.fix).toBe('run ONNXRUNTIME_NODE_INSTALL=skip npm install onnxruntime-node@~1.31.0 in the folder of your application, or set embedding.runtimeDir');
  });
  it('a missing weights file, a missing tokenizer and a missing folder each say which file and which folder', async () => {
    const t = model(); fs.unlinkSync(path.join(t.modelDir, 'model.onnx')); const a = await getLocalEmbedder(t, { backend: fakeFactory(), cwd: scratch, workerFile: null }).prepare().catch((x: unknown) => x) as LocalEmbedError;
    expect(a).toMatchObject({ kind: 'model-file', message: `model.onnx is missing from the model folder ${t.modelDir}`, fix: `copy model.onnx into ${t.modelDir}` });
    const t2 = model(); fs.unlinkSync(path.join(t2.modelDir, 'tokenizer.json')); const b = await getLocalEmbedder(t2, { backend: fakeFactory(), cwd: scratch, workerFile: null }).prepare().catch((x: unknown) => x) as LocalEmbedError; expect(b).toMatchObject({ kind: 'tokenizer', fix: `copy tokenizer.json into ${t2.modelDir}` });
    const gone = path.join(scratch, 'no-such-folder'); const c = await getLocalEmbedder({ modelDir: gone, modelFile: 'model.onnx', threads: 1 }, { backend: fakeFactory(), cwd: scratch, workerFile: null }).prepare().catch((x: unknown) => x) as LocalEmbedError;
    expect(c).toMatchObject({ kind: 'model-dir', message: `the model folder ${gone} does not exist` }); expect(c.fix).toBe(`create ${gone} and copy model.onnx and tokenizer.json into it`);
  });
  it('a tokenizer.json that is not a BERT WordPiece tokenizer is refused with a sentence', async () => {
    const t = model(); fs.writeFileSync(path.join(t.modelDir, 'tokenizer.json'), JSON.stringify({ model: { type: 'BPE' } }));
    const err = await getLocalEmbedder(t, { backend: fakeFactory(), cwd: scratch, workerFile: null }).prepare().catch((x: unknown) => x) as LocalEmbedError; expect(err).toMatchObject({ kind: 'tokenizer-unsupported' }); expect(err.message).toMatch(/only WordPiece/);
  });
});

describe('the runtime lookup and the real adapter (against a stub package)', () => {
  it('locateRuntime prefers runtimeDir, then the librarian\'s install, then the current project, and lists what it examined', () => {
    const a = path.join(scratch, 'loc-a'); const b = path.join(scratch, 'loc-b'); const c = path.join(scratch, 'loc-c'); stub(a, '1.31.1'); stub(b, '1.31.2'); stub(c, '1.31.3');
    expect(locateRuntime({ runtimeDir: a, cwd: c, runtimeFrom: path.join(b, 'x.js') })).toMatchObject({ found: true, version: '1.31.1', via: 'runtimeDir' });
    expect(locateRuntime({ cwd: c, runtimeFrom: path.join(b, 'sub', 'x.js') })).toMatchObject({ found: true, version: '1.31.2', via: 'install' });
    expect(locateRuntime({ cwd: path.join(c, 'deep', 'er'), runtimeFrom: path.join(scratch, 'none', 'x.js') })).toMatchObject({ found: true, version: '1.31.3', via: 'cwd' });
    const no = locateRuntime({ runtimeDir: path.join(scratch, 'void'), cwd: path.join(scratch, 'void'), runtimeFrom: path.join(scratch, 'void', 'x.js') }); expect(no.found).toBe(false); expect(no.looked).toHaveLength(3);
    expect(runtimeInstallLine()).toBe('ONNXRUNTIME_NODE_INSTALL=skip npm install onnxruntime-node@~1.31.0'); expect(runtimeInstallLine('/a b/rt')).toBe('ONNXRUNTIME_NODE_INSTALL=skip npm install --prefix "/a b/rt" onnxruntime-node@~1.31.0');
  });
  it('the adapter creates one CPU session with the configured threads, feeds the inputs the model has, and reads last_hidden_state', async () => {
    const root = path.join(scratch, 'adapter'); stub(root); const t = { ...model(), threads: 3, runtimeDir: root }; const e = getLocalEmbedder(t, { cwd: scratch, workerFile: null });
    const v = await e.embed(['fire drill', 'payroll'], { priority: 'query', ...P, timeoutMs: 5000 }); expect(v).toHaveLength(2); expect(v[0]).toHaveLength(4); expect(Math.hypot(...v[0]!)).toBeCloseTo(1, 5);
    const seen = (globalThis as unknown as { __ortStub: { created: Array<{ file: string; opts: Record<string, unknown> }>; runs: string[][] } }).__ortStub;
    expect(seen.created).toHaveLength(1); expect(seen.created[0]!.file).toBe(path.join(t.modelDir, 'model.onnx')); expect(seen.created[0]!.opts).toMatchObject({ executionProviders: ['cpu'], intraOpNumThreads: 3, interOpNumThreads: 1, executionMode: 'sequential' });
    expect(seen.runs[0]).toEqual(['input_ids', 'attention_mask', 'token_type_ids']); expect(e.loadedInfo!.runtime).toBe('onnxruntime-node@1.31.1');
    await e.embed(['lockout'], { priority: 'query', ...P, timeoutMs: 5000 }); expect(seen.created).toHaveLength(1);   // one session
  });
  it('a model without token_type_ids is fed without it', async () => {
    const root = path.join(scratch, 'adapter2'); stub(root, '1.31.1', ['input_ids', 'attention_mask']); const e = getLocalEmbedder({ ...model(), runtimeDir: root }, { cwd: scratch, workerFile: null });
    await e.embed(['fire'], { priority: 'query', ...P, timeoutMs: 5000 }); const seen = (globalThis as unknown as { __ortStub: { runs: string[][] } }).__ortStub; expect(seen.runs.at(-1)).toEqual(['input_ids', 'attention_mask']);
  });
});
