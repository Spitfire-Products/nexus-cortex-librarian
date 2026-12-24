// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** 0.12.4: the ONNX runtime's own usage telemetry is off for the process before the runtime can load (it reads ORT_DISABLE_TELEMETRY from the environment of the PROCESS when its native library loads), and where that
 *  cannot be done (a worker thread of a host) the runtime is not loaded. The runner runs each test file in a forked process, on its main thread, so everything that needs a particular thread runs as a child process: a bundle of the command line and of a
 *  small harness, with a stub `onnxruntime-node` that writes down, at the moment it is loaded, what the environment of the process holds. Nothing native is loaded and nothing uses the network. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { closeLocalEmbedders, disableRuntimeTelemetry, getLocalEmbedder, RUNTIME_TELEMETRY_ENV } from '../../src/embed/localEmbedder.js';
import { processEnvironmentValue, runtimeTelemetryRefusal } from '../../src/embed/runtimeTelemetry.js';
import { VECTORS_META } from '../../src/vectors.js';
import { FakeBackend, wordsOf, writeModelDir, writeOrtStub } from './fakeLocal.js';
import { FIRE, LEXICAL, LOTO, makeFx, PARAPHRASE, PAYROLL, type Fx } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OFF = 'runtime telemetry: off (ORT_DISABLE_TELEMETRY=1 set by the librarian)';
const FIX = 'start the process with ORT_DISABLE_TELEMETRY=1, or create the librarian from the main thread';
const was = process.env[RUNTIME_TELEMETRY_ENV];
afterEach(async () => { await closeLocalEmbedders(); if (was === undefined) delete process.env[RUNTIME_TELEMETRY_ENV]; else process.env[RUNTIME_TELEMETRY_ENV] = was; });

describe('the runtime telemetry switch', () => {
  it('the variable is the one the runtime reads', () => { expect(RUNTIME_TELEMETRY_ENV).toBe('ORT_DISABLE_TELEMETRY'); });
  it('the main thread sets 1 when it is absent, empty, 0 or anything else, and leaves 1; a worker thread writes nothing', () => {
    for (const v of [undefined, '', '0', 'false', 'yes', '1']) {
      const env: NodeJS.ProcessEnv = v === undefined ? {} : { [RUNTIME_TELEMETRY_ENV]: v };
      disableRuntimeTelemetry(env, false); expect(env[RUNTIME_TELEMETRY_ENV], String(v)).toBe(v);
      disableRuntimeTelemetry(env, true); expect(env[RUNTIME_TELEMETRY_ENV], String(v)).toBe('1');
    }
  });
  it('the runtime may load only when this thread holds 1 AND the process does (where Node can say)', () => {
    const ask = (env: NodeJS.ProcessEnv, mainThread: boolean, real: string | undefined | null) => runtimeTelemetryRefusal({ env, mainThread, processValue: () => real });
    expect(ask({}, true, '1')).toBeNull(); expect(ask({ ORT_DISABLE_TELEMETRY: '0' }, true, '1')).toBeNull(); expect(ask({}, true, null)).toBeNull();
    expect(ask({}, true, undefined)).not.toBeNull();   // (a `process.env` that is not the environment of the process)
    const env: NodeJS.ProcessEnv = {}; const no = ask(env, false, undefined); expect(env).toEqual({});
    expect(no).toMatchObject({ kind: 'runtime', fix: FIX }); expect(no!.message).toBe('the ONNX runtime is not loaded: its usage telemetry cannot be switched off from this thread (ORT_DISABLE_TELEMETRY=1 is not in the environment of the process)');
    expect(ask({}, false, '1')).not.toBeNull();   // (the thread does not hold it)
    expect(ask({ ORT_DISABLE_TELEMETRY: '1' }, false, '1')).toBeNull(); expect(ask({ ORT_DISABLE_TELEMETRY: '1' }, false, null)).toBeNull();
    expect(ask({ ORT_DISABLE_TELEMETRY: '1' }, false, undefined)).not.toBeNull();   // (written into the thread's own copy)
    expect(ask({ ORT_DISABLE_TELEMETRY: '1' }, false, '0')).not.toBeNull();
  });
  it('the value of the process is read from any thread, not the copy of the thread (run in a worker thread of a child process whose environment has it set)', async () => {
    const out = await harness(world(), 'processValue', { hostWorker: true }, { [RUNTIME_TELEMETRY_ENV]: '1' });
    expect(out).toMatchObject({ mainThread: false, copy: '0' });   // (a worker thread, whose own copy says otherwise)
    if (out['seen'] !== null) expect(out['seen']).toBe('1');   // (null: a Node too old to say)
  }, 60000);
  it('a runtime given by the host is not refused, whatever the environment holds', async () => {
    delete process.env[RUNTIME_TELEMETRY_ENV];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-telemetry-')); writeModelDir(dir, ['bolt', 'torque']);
    try { await expect(getLocalEmbedder({ modelDir: dir, modelFile: 'model.onnx', threads: 1 }, { backend: async () => new FakeBackend() }).prepare()).resolves.toMatchObject({ runtime: 'fake-runtime@0.0.1' }); }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// ---- as child processes: a main thread, the package's own worker threads, and a host's worker thread --------------------------------------------------------------------------------------------------

/** The harness: `node harness.js <scenario> <json>` prints one JSON line. `host-worker` runs the rest of the scenario in a worker thread of its own, as a host would. */
const HARNESS = `
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { closeLocalEmbedders, getLocalEmbedder, getLocalReranker } from './src/embed/localEmbedder.ts';
import { processEnvironmentValue } from './src/embed/runtimeTelemetry.ts';
import { createLibrarianMCP } from './src/mcp.ts';
import { openLibrary } from './src/library.ts';
import { loadConfig } from './src/config.ts';
import { doctorReportAsync, formatDoctor } from './src/doctor.ts';
import { formatStatus, libraryStatus } from './src/status.ts';

async function act(name, o) {
  const target = { modelDir: o.modelDir, modelFile: 'model.onnx', threads: 1, runtimeDir: o.runtimeDir };
  const failure = (e) => ({ kind: e.kind, message: e.message, fix: e.fix });
  if (name === 'prepare') {
    const how = o.inline ? { workerFile: null } : {}; const em = getLocalEmbedder(target, how);
    if (o.unsetBeforeStart) delete process.env.ORT_DISABLE_TELEMETRY;
    try { await em.prepare({ timeoutMs: 30000 }); } catch (e) { return { embedder: failure(e) }; }
    try { await getLocalReranker({ ...target, threads: 2 }, how).prepare({ timeoutMs: 30000 }); } catch (e) { return { embedder: 'loaded', reranker: failure(e) }; }
    return { embedder: 'loaded', reranker: 'loaded', thread: em.state().thread };
  }
  if (name === 'search') {
    const cfg = loadConfig(process.env, process.cwd(), null); const found = await openLibrary(cfg, process.env).searchAsync(o.query, { k: 3 });
    const report = formatDoctor(await doctorReportAsync(cfg, { cwd: process.cwd() })); const status = formatStatus(libraryStatus(process.cwd(), { builtinDir: null }));
    return { note: found.note ?? null, via: found.hits[0]?.via ?? [], report, status };
  }
  if (name === 'mcp') {
    const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(); const client = new Client({ name: 't', version: '0' }); await Promise.all([server.connect(a), client.connect(b)]);
    const raw = (await client.callTool({ name: 'corpus_search', arguments: { query: o.query } })).content[0].text; const r = JSON.parse(raw); await client.close(); await server.close();
    return { note: r.note ?? null, file: r.hits[0]?.file ?? null };
  }
  if (name === 'processValue') { process.env.ORT_DISABLE_TELEMETRY = '0'; return { mainThread: isMainThread, copy: process.env.ORT_DISABLE_TELEMETRY, seen: processEnvironmentValue() }; }
  throw new Error('unknown scenario ' + name);
}

if (!isMainThread && workerData?.harness) {
  if (workerData.o.writeOwnCopy) process.env.ORT_DISABLE_TELEMETRY = '1';
  act(workerData.name, workerData.o).then(async (r) => { await closeLocalEmbedders({ loadWaitMs: 10000 }); parentPort.postMessage(r); }, (e) => parentPort.postMessage({ crashed: String(e && e.stack || e) }));
} else if (isMainThread) {
  const [name, json] = process.argv.slice(2); const o = JSON.parse(json);
  if (o.mainAsksFirst) getLocalEmbedder({ modelDir: o.modelDir, modelFile: 'model.onnx', threads: 1, runtimeDir: o.runtimeDir });
  const out = o.hostWorker ? await new Promise((resolve, reject) => { const w = new Worker(new URL(import.meta.url), { workerData: { harness: true, name, o } }); w.on('message', resolve); w.on('error', reject); }) : await act(name, o);
  await closeLocalEmbedders({ loadWaitMs: 10000 });
  process.stdout.write(JSON.stringify(out) + '\\n', () => process.exit(0));
}
`;

let scratch: string; let bundle: string; let n = 0;
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-telemetry-run-'))); bundle = path.join(scratch, 'bundle'); fs.mkdirSync(bundle); fs.writeFileSync(path.join(bundle, 'package.json'), '{"type":"module"}');
  // the command line and the harness with the two worker files next to them, as in dist/
  const opts = { bundle: true, platform: 'node' as const, format: 'esm' as const, target: 'node20', logLevel: 'silent' as const, banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } };
  await esbuild.build({ ...opts, entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: path.join(bundle, 'cli.js') });
  await esbuild.build({ ...opts, entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: path.join(bundle, 'embedWorker.js') });
  await esbuild.build({ ...opts, entryPoints: [path.join(pkg, 'src/searchWorker.ts')], outfile: path.join(bundle, 'searchWorker.js') });
  await esbuild.build({ ...opts, stdin: { contents: HARNESS, resolveDir: pkg, loader: 'js' }, outfile: path.join(bundle, 'harness.js') });
}, 90000);
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

const WORDS = wordsOf(FIRE, LOTO, PAYROLL, PARAPHRASE, LEXICAL);
interface World { f: Fx; runtimeDir: string; modelDir: string; /** what the process held each time the stub runtime was loaded */ loads(): string[] }
function world(): World {
  const id = ++n; const modelDir = writeModelDir(path.join(scratch, `model-${id}`), WORDS, { staff: 'employee', muster: 'gather', siren: 'alarm' }); const runtimeDir = path.join(scratch, `rt-${id}`); fs.mkdirSync(runtimeDir);
  const log = path.join(runtimeDir, 'loads.log'); const entry = path.join(writeOrtStub(runtimeDir), 'dist', 'index.js');
  fs.writeFileSync(entry, `if (process.report && 'excludeNetwork' in process.report) process.report.excludeNetwork = true;\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, String(process.report.getReport().environmentVariables.ORT_DISABLE_TELEMETRY) + '\\n');\n${fs.readFileSync(entry, 'utf8')}`);
  const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir, modelFile: 'model.onnx', runtimeDir, threads: 1, batch: 3, maxTokens: 64, semanticMin: 0 } });
  return { f, runtimeDir, modelDir, loads: () => { try { return fs.readFileSync(log, 'utf8').split('\n').filter(Boolean); } catch { return []; } } };
}
interface Ran { status: number | null; stdout: string; stderr: string }
/** A child process whose environment does not hold the variable (unless `env` puts it there). */
const run = (w: World, file: 'cli.js' | 'harness.js', args: string[], env: Record<string, string> = {}): Promise<Ran> => new Promise((resolve) => {
  const clean: NodeJS.ProcessEnv = { ...w.f.env, ...env }; if (!(RUNTIME_TELEMETRY_ENV in env)) delete clean[RUNTIME_TELEMETRY_ENV];
  const p = spawn(process.execPath, [path.join(bundle, file), ...args], { cwd: w.f.home, env: clean }); let stdout = ''; let stderr = '';
  p.stdout.on('data', (d: Buffer) => { stdout += d; }); p.stderr.on('data', (d: Buffer) => { stderr += d; }); p.on('close', (status) => resolve({ status, stdout, stderr }));
});
type Out = Record<string, unknown> & { note?: string | null; via?: string[]; report?: string; status?: string };
const harness = async (w: World, scenario: string, o: Record<string, unknown>, env: Record<string, string> = {}): Promise<Out> => {
  const r = await run(w, 'harness.js', [scenario, JSON.stringify({ modelDir: w.modelDir, runtimeDir: w.runtimeDir, query: PARAPHRASE, ...o })], env);
  expect(r.status, r.stdout + r.stderr).toBe(0); const out = JSON.parse(r.stdout.trim().split('\n').pop()!) as Out; expect(out['crashed']).toBeUndefined(); return out;
};

describe('a main thread: the variable is in the environment of the process at every load', () => {
  it('index, search, doctor and index --verify-adopt of the command line; doctor and status print the line', async () => {
    const w = world(); const i = await run(w, 'cli.js', ['index', 'handbook']); expect(i.status, i.stdout + i.stderr).toBe(0); expect(w.loads()).toEqual(['1']);
    const s = await run(w, 'cli.js', ['search', PARAPHRASE, '--json'], { [RUNTIME_TELEMETRY_ENV]: '0' }); expect((JSON.parse(s.stdout) as Out).note).toBeUndefined(); expect(w.loads()).toEqual(['1', '1']);
    const d = await run(w, 'cli.js', ['doctor']); expect(d.status, d.stdout).toBe(0); expect(d.stdout).toContain(`    ${OFF}\n`); expect(w.loads()).toEqual(['1', '1', '1']);
    const st = await run(w, 'cli.js', ['status']); expect(st.stdout).toContain(`      ${OFF}\n`); expect(w.loads()).toHaveLength(3);   // (status loads nothing)
    const meta = path.join(w.f.store, 'handbook', VECTORS_META); const m = JSON.parse(fs.readFileSync(meta, 'utf8')) as Record<string, unknown>; for (const k of ['provider', 'runtime', 'modelFile', 'modelSha256', 'tokenizerSha256', 'pooling', 'maxTokens', 'precision']) delete m[k]; m['endpointHost'] = '127.0.0.1:9'; fs.writeFileSync(meta, JSON.stringify(m));
    const v = await run(w, 'cli.js', ['index', 'handbook', '--verify-adopt']); expect(v.status, v.stdout + v.stderr).toBe(0); expect(w.loads()).toEqual(['1', '1', '1', '1']);
  }, 90000);
  it('a built-in reranker has the line too, in doctor and in status', async () => {
    const w = world(); const file = path.join(w.f.home, '.cortex', 'corpora.json'); const j = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    delete j['embedding']; j['rerank'] = { provider: 'local', model: 'fake-ce', modelDir: w.modelDir, modelFile: 'model.onnx', runtimeDir: w.runtimeDir, threads: 1 }; fs.writeFileSync(file, JSON.stringify(j));
    const st = await run(w, 'cli.js', ['status']); expect(st.stdout).toContain(`    ${OFF}\n`); expect(w.loads()).toEqual([]);
    const d = await run(w, 'cli.js', ['doctor']); expect(d.stdout).toContain(`    ${OFF}\n`); expect(w.loads()).toEqual(['1']);
  }, 60000);
  it("the package's own embedding worker is started with it, also when it was removed between asking for the embedder and the first load; it does not refuse itself", async () => {
    const w = world(); const out = await harness(w, 'prepare', { unsetBeforeStart: true });
    expect(out).toMatchObject({ embedder: 'loaded', thread: 'worker' }); expect(out['reranker']).toBe('loaded'); expect(w.loads()).toEqual(['1']);   // (one worker: the stub is loaded once)
  }, 60000);
  it("the MCP server: its search runs in the package's search worker, which is started with it", async () => {
    const w = world(); expect((await run(w, 'cli.js', ['index', 'handbook'])).status).toBe(0);
    const out = await harness(w, 'mcp', {}); expect(out).toMatchObject({ note: null, file: 'fire.md' }); expect(w.loads()).toEqual(['1', '1']);   // (the paraphrase shares no word with the passage: only the neural leg finds it)
  }, 60000);
});

describe("a host's own worker thread", () => {
  it('without the variable the built-in runtime is refused there (own worker and inline): it is never loaded, the fix is named, and nothing else fails', async () => {
    for (const inline of [false, true]) {
      const w = world(); const out = await harness(w, 'prepare', { hostWorker: true, inline });
      expect(out['embedder']).toMatchObject({ kind: 'runtime', fix: FIX }); expect((out['embedder'] as { message: string }).message).toMatch(/^the ONNX runtime is not loaded: its usage telemetry cannot be switched off/); expect(w.loads()).toEqual([]);
    }
  }, 60000);
  it('the search goes on with words and says why; doctor and status show the line', async () => {
    const w = world(); expect((await run(w, 'cli.js', ['index', 'handbook'])).status).toBe(0);
    const out = await harness(w, 'search', { hostWorker: true, query: LEXICAL });
    expect(out.via).toEqual(['bm25']); expect(out.note).toMatch(/the built-in embedder could not run: the ONNX runtime is not loaded: .*; results use word matching only\. Fix: start the process with ORT_DISABLE_TELEMETRY=1, or create the librarian from the main thread\./);
    for (const text of [out.report!, out.status!]) { expect(text).toContain(`runtime telemetry: cannot be switched off from this thread, so the runtime is not loaded (fix: ${FIX})`); expect(text).not.toContain(OFF); }
    expect(out.report).toContain(`  fix: ${FIX}`); expect(out.report).not.toMatch(/baseUrl|apiKeyEnv/); expect(w.loads()).toEqual(['1']);   // (the one load of `index`, in a main thread)
  }, 60000);
  it('writing the variable inside the thread does not count: that copy is not the environment of the process', async () => {
    if (!('excludeNetwork' in process.report)) return;   // (a Node too old to show the environment of the process to a thread)
    const w = world(); const out = await harness(w, 'prepare', { hostWorker: true, writeOwnCopy: true });
    expect(out['embedder']).toMatchObject({ kind: 'runtime', fix: FIX }); expect(w.loads()).toEqual([]);
  }, 60000);
  it('the MCP server inside such a thread answers from words and says why', async () => {
    const w = world(); expect((await run(w, 'cli.js', ['index', 'handbook'])).status).toBe(0);
    const out = await harness(w, 'mcp', { hostWorker: true, query: LEXICAL }); expect(out['file']).toBe('fire.md'); expect(out.note).toMatch(/the ONNX runtime is not loaded: /); expect(w.loads()).toEqual(['1']);
  }, 60000);
  it('it loads when the process was started with the variable, or the main thread asked for the librarian before the thread was started', async () => {
    const a = world(); expect(await harness(a, 'prepare', { hostWorker: true }, { [RUNTIME_TELEMETRY_ENV]: '1' })).toMatchObject({ embedder: 'loaded', reranker: 'loaded' }); expect(a.loads()).toEqual(['1']);
    const b = world(); expect(await harness(b, 'prepare', { hostWorker: true, mainAsksFirst: true })).toMatchObject({ embedder: 'loaded', reranker: 'loaded' }); expect(b.loads()).toEqual(['1']);
  }, 60000);
});
