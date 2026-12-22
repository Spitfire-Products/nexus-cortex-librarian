// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.11.1: a run with the built-in embedder ENDS. 0.11.0 printed its answer and then stayed alive (the worker thread was unreferenced and then referenced again by the 'message' listener added after it).
// Here: the embedder closes cleanly (the worker is asked to release the model, a closed embedder is never handed out again, queued work is rejected, a load that is running ends within the bound), a Librarian
// releases the embedder it used when the last one closes, and the command line, run as a child process with a WORKER THREAD and a stand-in runtime, leaves by itself after index, search, doctor and ask.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { createLibrarian } from '../../src/api.js';
import { CLOSE_WAIT_MS, closeLocalEmbedders, getLocalEmbedder, type LocalOpts } from '../../src/embed/localEmbedder.js';
import { resetNeuralHealth } from '../../src/neural.js';
import type { BackendFactory } from '../../src/embed/localBackend.js';
import { FakeBackend, fakeFactory, wordsOf, writeModelDir, writeOrtStub } from './fakeLocal.js';
import { VECTORS_META } from '../../src/vectors.js';
import { FIRE, LEXICAL, LOTO, makeFx, PARAPHRASE, PAYROLL, type Fx } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let workerFile: string; let backendModule: string; let bundle: string; let n = 0;
const WORDS = wordsOf(FIRE, LOTO, PAYROLL, PARAPHRASE, LEXICAL); const SYN = { staff: 'employee', employees: 'employee', muster: 'gather', siren: 'alarm' };
const P = { pooling: 'cls' as const, maxTokens: 64, batch: 8 };
const model = (): { modelDir: string; modelFile: string; threads: number } => ({ modelDir: writeModelDir(path.join(scratch, `m${++n}`), WORDS, SYN), modelFile: 'model.onnx', threads: 1 });
const em = (o: LocalOpts) => getLocalEmbedder(model(), { cwd: scratch, ...o });
const settled = <T>(p: Promise<T>): Promise<string> => p.then(() => 'resolved', (e: unknown) => (e as { kind?: string }).kind ?? String(e));

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-lclose-')); workerFile = path.join(scratch, 'embedWorker.mjs'); backendModule = path.join(scratch, 'fakeBackend.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  await esbuild.build({ entryPoints: [path.join(pkg, 'tests/embedding/fakeBackendModule.ts')], outfile: backendModule, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  // a copy of the command line with its worker file NEXT TO it, as in dist/: the child process uses a real worker thread (the 0.11.0 tests ran the command line inline, where the defect cannot show)
  bundle = path.join(scratch, 'bundle'); fs.mkdirSync(bundle); fs.writeFileSync(path.join(bundle, 'package.json'), '{"type":"module"}');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: path.join(bundle, 'cli.js'), bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  // a script of a host that uses the API and never calls close() (README: a script should, but one that forgets must still end)
  const script = path.join(scratch, 'host.ts'); fs.writeFileSync(script, `import { createLibrarian } from ${JSON.stringify(path.join(pkg, 'src/api.ts'))};
    const lib = createLibrarian({ configFile: process.argv[2]!, localEmbedder: { workerFile: process.argv[3]!, runtimeFrom: process.argv[4]! } });
    const r = await lib.search(process.argv[5]!); console.log('hits ' + r.hits.length + ' ' + (r.hits[0]?.rel ?? ''));
    if (process.argv[6] === 'close') await lib.close();`);
  await esbuild.build({ entryPoints: [script], outfile: path.join(bundle, 'host.js'), bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: path.join(bundle, 'embedWorker.js'), bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60000);
afterEach(async () => { await closeLocalEmbedders(); resetNeuralHealth(); for (const k of ['FAKE_EMBED_BUSY_MS', 'FAKE_EMBED_LOAD_MS', 'FAKE_EMBED_CLOSE_LOG']) delete process.env[k]; });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

describe('closing the embedder', () => {
  it('releases the backend exactly once, however often close is called, and the next call makes a NEW embedder', async () => {
    const f = fakeFactory(); const t = model(); const a = getLocalEmbedder(t, { backend: f, cwd: scratch }); await a.prepare({ timeoutMs: 5000 }); expect(f.made).toHaveLength(1);
    await Promise.all([a.close(), a.close()]); await a.close(); expect(f.made[0]!.closes).toBe(1); expect(a.isClosed).toBe(true);
    const b = getLocalEmbedder(t, { backend: f, cwd: scratch }); expect(b).not.toBe(a); await b.prepare({ timeoutMs: 5000 }); expect(f.made).toHaveLength(2); expect(b.isClosed).toBe(false);
  });
  it('a closed embedder answers every call with stopped', async () => {
    const a = em({ backend: fakeFactory(), workerFile: null }); await a.prepare({ timeoutMs: 5000 }); await a.close();
    expect(await settled(a.embed(['fire'], { priority: 'query', ...P, timeoutMs: 1000 }))).toBe('stopped'); expect(await settled(a.prepare({ timeoutMs: 1000 }))).toBe('stopped');
  });
  it('closeLocalEmbedders reaches the embedders made with a backend factory too, and empties the registry', async () => {
    const f = fakeFactory(); const t = model(); const viaFactory = getLocalEmbedder(t, { backend: f, cwd: scratch }); const plain = getLocalEmbedder(model(), { workerFile, backendModule, cwd: scratch });
    await viaFactory.prepare({ timeoutMs: 5000 }); await plain.prepare({ timeoutMs: 5000 }); await closeLocalEmbedders();
    expect(f.made[0]!.closes).toBe(1); expect(viaFactory.isClosed).toBe(true); expect(plain.isClosed).toBe(true); expect(getLocalEmbedder(t, { backend: f, cwd: scratch })).not.toBe(viaFactory);
  });
  it('the worker is asked to release the model before it is stopped (and a worker that never ran is closed without starting one)', async () => {
    const log = path.join(scratch, `close-${++n}.log`); process.env['FAKE_EMBED_CLOSE_LOG'] = log; const w = em({ workerFile, backendModule }); await w.prepare({ timeoutMs: 20000 });
    const t0 = Date.now(); await w.close(); expect(Date.now() - t0).toBeLessThan(CLOSE_WAIT_MS); expect(fs.readFileSync(log, 'utf8')).toBe('closed\n');
    const idle = em({ workerFile, backendModule }); await idle.close(); expect(idle.isClosed).toBe(true); expect(fs.readFileSync(log, 'utf8')).toBe('closed\n');
  });
  it('close during a load that is running ends within the bound and the question that waited for it is rejected', async () => {
    const slow: BackendFactory = async () => { await new Promise((r) => setTimeout(r, CLOSE_WAIT_MS * 3).unref()); return new FakeBackend(); };
    const a = em({ backend: slow, workerFile: null }); const asked = settled(a.prepare({ timeoutMs: 60000 })); await new Promise((r) => setTimeout(r, 100)); expect(a.loading).toBe(true);
    const t0 = Date.now(); await a.close(); const ms = Date.now() - t0; expect(ms).toBeGreaterThanOrEqual(CLOSE_WAIT_MS - 100); expect(ms).toBeLessThan(CLOSE_WAIT_MS + 1500); expect(await asked).toBe('stopped');
  });
  it('in a worker, close during a load waits for the load to finish (a load cannot be cut off safely) up to the bound it is given, then releases the model', async () => {
    const log = path.join(scratch, `close-${++n}.log`); process.env['FAKE_EMBED_CLOSE_LOG'] = log; process.env['FAKE_EMBED_LOAD_MS'] = '900'; const w = em({ workerFile, backendModule });
    const asked = settled(w.prepare({ timeoutMs: 20000 })); await new Promise((r) => setTimeout(r, 300)); expect(w.loading).toBe(true);
    const t0 = Date.now(); await w.close({ loadWaitMs: 20000 }); const ms = Date.now() - t0; expect(ms).toBeLessThan(CLOSE_WAIT_MS + 1500); expect(fs.readFileSync(log, 'utf8')).toBe('closed\n'); expect(await asked).toBe('stopped');
  });
  it('close with work queued rejects every job: the one under way and the ones waiting', async () => {
    process.env['FAKE_EMBED_BUSY_MS'] = '400'; const w = em({ workerFile, backendModule }); await w.prepare({ timeoutMs: 20000 });
    const jobs = [0, 1, 2].map((i) => settled(w.embed([`fire drill ${i}`], { priority: 'index', ...P, timeoutMs: 20000 }))); await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now(); await w.close(); expect(Date.now() - t0).toBeLessThan(CLOSE_WAIT_MS + 1500); expect(await Promise.all(jobs)).toEqual(['stopped', 'stopped', 'stopped']);
  });
});

describe('a Librarian releases the embedder it used', () => {
  function host(): { f: Fx; make: () => ReturnType<typeof createLibrarian>; backend: ReturnType<typeof fakeFactory> } {
    const modelDir = writeModelDir(path.join(scratch, `model-${++n}`), WORDS, SYN); const backend = fakeFactory();
    const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir, modelFile: 'model.onnx', threads: 1, batch: 3, maxTokens: 64, semanticMin: 0 } });
    return { f, backend, make: () => createLibrarian({ config: f.cfg(), env: f.env, cwd: f.home, localEmbedder: { backend, workerFile: null, cwd: f.home } }) };
  }
  it('close() of the LAST Librarian that uses the model file releases it; one of two does not', async () => {
    const h = host(); const a = h.make(); const b = h.make(); await a.embed('handbook'); await b.prepare('handbook'); expect(h.backend.made).toHaveLength(1);
    await a.close(); expect(h.backend.made[0]!.closes).toBe(0); expect((await b.search(PARAPHRASE)).hits[0]).toMatchObject({ rel: 'fire.md' }); await b.close(); expect(h.backend.made[0]!.closes).toBe(1); await b.close(); expect(h.backend.made[0]!.closes).toBe(1);
  });
  it('a Librarian still works after close() (the model is started again), and one without an embedder has nothing to release', async () => {
    const h = host(); const a = h.make(); await a.prepare('handbook'); await a.close(); await a.prepare('handbook'); expect(h.backend.made).toHaveLength(2); expect(h.backend.made[1]!.closes).toBe(0); await a.close(); expect(h.backend.made[1]!.closes).toBe(1);
    const g = host(); const plain = createLibrarian({ config: { ...g.f.cfg(), corpora: g.f.cfg().corpora.map((c) => ({ ...c })) }, env: g.f.env }); void g; await expect(plain.close()).resolves.toBeUndefined();
  });
});

// ---- the command line as a child process, with a real worker thread ----------------------------------------------------------------------------------------------------------------------------------

function setup(): { f: Fx; rt: string } {
  const id = ++n; const modelDir = writeModelDir(path.join(scratch, `cmodel-${id}`), WORDS, SYN); const rt = path.join(scratch, `rt-${id}`); fs.mkdirSync(rt, { recursive: true }); writeOrtStub(rt);
  const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir, modelFile: 'model.onnx', runtimeDir: rt, threads: 1, batch: 3, maxTokens: 64, semanticMin: 0 } });
  return { f, rt };
}
/** The stub runtime takes this many ms to create its session (a model that is slow to load, on a cold disk). */
function slowStub(rt: string): void { const file = path.join(rt, 'node_modules', 'onnxruntime-node', 'dist', 'index.js'); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('create: async (file, opts) => {', 'create: async (file, opts) => { await new Promise((r) => setTimeout(r, Number(process.env.STUB_CREATE_DELAY_MS || 0)));')); }
const run = (cliFile: string, f: Fx, args: string[], env: NodeJS.ProcessEnv = {}): Promise<{ status: number | null; signal: string | null; stdout: string; stderr: string; ms: number }> => new Promise((resolve) => {
  const t0 = Date.now(); const p = spawn(process.execPath, [cliFile, ...args], { cwd: f.home, env: { ...f.env, ...env } }); let stdout = ''; let stderr = '';
  const guard = setTimeout(() => { p.kill('SIGKILL'); }, 20000); p.stdout.on('data', (d: Buffer) => { stdout += d; }); p.stderr.on('data', (d: Buffer) => { stderr += d; });
  p.on('close', (status, signal) => { clearTimeout(guard); resolve({ status, signal, stdout, stderr, ms: Date.now() - t0 }); });
});

const distCli = path.join(pkg, 'dist', 'cli.js');
const targets: Array<[string, () => string]> = [['a bundle with its worker file beside it', () => path.join(bundle, 'cli.js')], ...(fs.existsSync(distCli) && fs.existsSync(path.join(pkg, 'dist', 'embedWorker.js')) ? [['the built dist/cli.js', () => distCli] as [string, () => string]] : [])];
describe.each(targets)('the command line leaves by itself with the built-in embedder: %s', (_name, cliOf) => {
  it('index, search, ask and doctor each print their answer and exit within 10 s, with exit code 0', async () => {
    const { f } = setup(); const cli = cliOf();
    const i = await run(cli, f, ['index', 'handbook']); expect(i.signal, i.stderr).toBeNull(); expect(i.status).toBe(0); expect(i.stdout).toMatch(/handbook: embedded 4 passages/); expect(i.ms).toBeLessThan(10000);
    const s = await run(cli, f, ['search', PARAPHRASE, '--json']); expect(s.signal, s.stderr).toBeNull(); expect(s.status).toBe(0); expect((JSON.parse(s.stdout) as { hits: Array<{ rel: string; via: string[] }> }).hits[0]).toMatchObject({ rel: 'fire.md', via: ['semantic'] }); expect(s.ms).toBeLessThan(10000);
    const a = await run(cli, f, ['ask', PARAPHRASE]); expect(a.signal, a.stderr).toBeNull(); expect(a.status).toBe(0); expect(a.stdout).toMatch(/assembly point B/); expect(a.ms).toBeLessThan(10000);
    const d = await run(cli, f, ['doctor']); expect(d.signal, d.stderr).toBeNull(); expect(d.status).toBe(0); expect(d.stdout).toMatch(/neural ok/); expect(d.ms).toBeLessThan(10000);
  }, 90000);
  it('index --verify-adopt (the embedder re-embeds a sample) also ends by itself, exit code 0', async () => {
    const { f } = setup(); const cli = cliOf(); expect((await run(cli, f, ['index', 'handbook'])).status).toBe(0);
    const meta = path.join(f.store, 'handbook', VECTORS_META); const m = JSON.parse(fs.readFileSync(meta, 'utf8')) as Record<string, unknown>; for (const k of ['provider', 'runtime', 'modelFile', 'modelSha256', 'tokenizerSha256', 'pooling', 'maxTokens', 'precision']) delete m[k]; m['endpointHost'] = '127.0.0.1:9'; fs.writeFileSync(meta, JSON.stringify(m));
    const r = await run(cli, f, ['index', 'handbook', '--verify-adopt']); expect(r.signal, r.stderr).toBeNull(); expect(r.status).toBe(0); expect(r.stdout).toMatch(/^handbook: adopted 4 stored rows/); expect(r.ms).toBeLessThan(10000);
  }, 90000);
  it('a question that gives up waiting for a model that is still loading answers with words, and the run still ends (when the load has finished) with exit code 0', async () => {
    const { f, rt } = setup(); const cli = cliOf(); expect((await run(cli, f, ['index', 'handbook'])).status).toBe(0); slowStub(rt);
    // 0.12.1: a command waits up to LIBRARIAN_LOAD_WAIT_SEC (default 60) for the load, so giving up needs a limit shorter than the load
    const s = await run(cli, f, ['search', PARAPHRASE, '--json'], { STUB_CREATE_DELAY_MS: '4500', LIBRARIAN_LOAD_WAIT_SEC: '1' }); expect(s.signal, s.stderr).toBeNull(); expect(s.status).toBe(0);
    const j = JSON.parse(s.stdout) as { note?: string }; expect(j.note).toMatch(/had not finished loading/); expect(s.ms).toBeGreaterThanOrEqual(4500); expect(s.ms).toBeLessThan(15000);
  }, 90000);
  it('a library without the built-in embedder is unchanged: it ends at once', async () => {
    const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: null }); const r = await run(cliOf(), f, ['search', LEXICAL, '--json']); expect(r.status).toBe(0); expect(r.signal).toBeNull(); expect(r.ms).toBeLessThan(5000); expect(JSON.parse(r.stdout)).toHaveProperty('hits');
  }, 60000);
});

describe('a script that uses the API ends by itself', () => {
  const host = async (close: boolean): Promise<{ status: number | null; stdout: string; ms: number }> => {
    const { f } = setup(); const cfgFile = path.join(scratch, `cfg-${++n}.json`); fs.writeFileSync(cfgFile, JSON.stringify(f.cfg())); await run(path.join(bundle, 'cli.js'), f, ['index', 'handbook']);
    return run(path.join(bundle, 'host.js'), f, [cfgFile, path.join(bundle, 'embedWorker.js'), path.join(bundle, 'x.js'), PARAPHRASE, ...(close ? ['close'] : [])]);
  };
  it('without close(): the worker thread does not hold the process open (the 0.11.0 defect: it was referenced again by its own message listener)', async () => {
    const r = await host(false); expect(r.status).toBe(0); expect(r.stdout).toBe('hits 4 fire.md\n'); expect(r.ms).toBeLessThan(10000);
  }, 60000);
  it('with close(): the same, after the model was released', async () => {
    const r = await host(true); expect(r.status).toBe(0); expect(r.stdout).toBe('hits 4 fire.md\n'); expect(r.ms).toBeLessThan(10000);
  }, 60000);
});
