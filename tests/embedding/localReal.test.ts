// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// OPT-IN: the REAL model through the REAL runtime, in the REAL worker thread. It runs only when two environment variables name folders on this machine (it is skipped otherwise, and a skip is not a pass):
//   LIBRARIAN_TEST_MODEL_DIR    a folder holding model_optimized.onnx (217,824,172 bytes, sha256 4e556722...) and tokenizer.json (sha256 d241a60d...) of bge-base-en-v1.5
//   LIBRARIAN_TEST_RUNTIME_DIR  a folder whose node_modules holds onnxruntime-node (installed with ONNXRUNTIME_NODE_INSTALL=skip)
// It must reproduce, byte for byte, the int8 rows an embedding service stored for 20 invented sentences (fixtures/service-rows-20.json), as questions and as passages; then it hands a stand-in service index of
// those passages over with `--verify-adopt` logic and finds a re-worded question. Timings and memory are printed. Nothing is downloaded and nothing leaves this machine.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { verifyAdopt } from '../../src/embed/adopt.js';
import { closeLocalEmbedders, getLocalEmbedder, type LocalOpts } from '../../src/embed/localEmbedder.js';
import { embedIndex } from '../../src/neural.js';
import { openLibrary } from '../../src/library.js';
import { buildIndex } from '../../src/store.js';
import { chunkKeys, embedInput, encodeRow, readVectors, VECTORS_META, writeVectors } from '../../src/vectors.js';
import { makeFx, PARAPHRASE } from './fixture.js';

const MODEL = process.env['LIBRARIAN_TEST_MODEL_DIR']; const RT = process.env['LIBRARIAN_TEST_RUNTIME_DIR']; const ON = !!MODEL && !!RT;
const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ref = JSON.parse(fs.readFileSync(path.join(pkg, 'tests/fixtures/service-rows-20.json'), 'utf8')) as { model: string; queryPrefix: string; weightsFile: { bytes: number; sha256: string }; tokenizerSha256: string; sentences: string[]; queryRowsHex: string[]; passageRowsHex: string[] };
const hex = (u: Uint8Array): string => Buffer.from(u).toString('hex');
const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;

describe.skipIf(!ON)('the real model, the real runtime, the real worker (opt-in)', () => {
  let scratch: string; let workerFile: string; let opts: LocalOpts; const target = () => ({ modelDir: MODEL!, modelFile: 'model_optimized.onnx', threads: 2, runtimeDir: RT! });
  beforeAll(async () => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-real-')); workerFile = path.join(scratch, 'embedWorker.mjs');
    await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' }); opts = { workerFile, cwd: scratch };
  }, 60000);
  afterAll(async () => { await closeLocalEmbedders(); fs.rmSync(scratch, { recursive: true, force: true }); });

  it('loads the weights the service loads, and reproduces its rows byte for byte (20 of 20 questions, 20 of 20 passages)', async () => {
    const t0 = Date.now(); const em = getLocalEmbedder(target(), opts); const info = await em.prepare({ timeoutMs: 120000 }); const loadWall = Date.now() - t0;
    expect(info.modelBytes).toBe(ref.weightsFile.bytes); expect(info.modelSha256).toBe(ref.weightsFile.sha256); expect(info.tokenizerSha256).toBe(ref.tokenizerSha256); expect(em.state().thread).toBe('worker');
    const P = { pooling: 'cls' as const, maxTokens: 512, batch: 8, timeoutMs: 120000 };
    const q = await em.embed(ref.sentences.map((s) => ref.queryPrefix + s), { priority: 'query', ...P }); const p = await em.embed(ref.sentences, { priority: 'index', ...P });
    const qSame = q.filter((v, i) => hex(encodeRow(v, 'int8')) === ref.queryRowsHex[i]).length; const pSame = p.filter((v, i) => hex(encodeRow(v, 'int8')) === ref.passageRowsHex[i]).length;
    console.info(`[real] runtime ${info.runtime}; weights ${info.modelBytes} bytes; session ${info.loadMs} ms, hashing ${info.hashMs} ms, first call wall ${loadWall} ms; questions identical ${qSame}/20, passages identical ${pSame}/20; rss ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
    expect(qSame).toBe(20); expect(pSame).toBe(20);
  }, 300000);

  it('answers a question in tens of milliseconds, and a timer on this thread keeps ticking while a batch of passages runs', async () => {
    const em = getLocalEmbedder(target(), opts); await em.prepare({ timeoutMs: 120000 }); const P = { pooling: 'cls' as const, maxTokens: 512, batch: 8, timeoutMs: 120000 };
    const times: number[] = []; for (let i = 0; i < 20; i++) { const t = Date.now(); await em.embed([ref.queryPrefix + ref.sentences[i % 20]!], { priority: 'query', ...P }); times.push(Date.now() - t); }
    let ticks = 0; const timer = setInterval(() => { ticks++; }, 10); const long = Array.from({ length: 16 }, (_, i) => `${ref.sentences[i % 20]!} `.repeat(30)); const t0 = Date.now(); await em.embed(long, { priority: 'index', ...P }); clearInterval(timer); const ms = Date.now() - t0;
    console.info(`[real] question median ${median(times)} ms (max ${Math.max(...times)}); a batch of 16 long passages ${ms} ms with ${ticks} timer ticks on the host thread (one per 10 ms would be ${Math.floor(ms / 10)}); rss ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
    expect(median(times)).toBeLessThan(500); expect(ticks).toBeGreaterThan(Math.floor(ms / 10) * 0.5);
  }, 300000);

  it('adopts an index made by the service for these 20 passages (all rows identical), then finds a re-worded question with no word in common', async () => {
    const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: ref.model, modelDir: MODEL!, runtimeDir: RT!, threads: 2, queryPrefix: ref.queryPrefix, semanticMin: 0.3 } });
    // one invented sentence per file: each is one passage, and its text is exactly the sentence the service embedded
    fs.rmSync(f.docs, { recursive: true, force: true }); fs.mkdirSync(f.docs); ref.sentences.forEach((s, i) => fs.writeFileSync(path.join(f.docs, `s${String(i).padStart(2, '0')}.txt`), s));
    const idx = buildIndex(f.corpus(), f.store); const keys = chunkKeys(f.corpus(), f.store, idx.chunks); expect(idx.chunks).toHaveLength(20);
    const byText = new Map(idx.chunks.map((c, i) => [embedInput(c, '').trim(), keys[i]!])); const rows = ref.sentences.map((s, i) => ({ key: byText.get(s)!, raw: Uint8Array.from(Buffer.from(ref.passageRowsHex[i]!, 'hex')) })); expect(rows.every((r) => r.key)).toBe(true);
    writeVectors(f.store, 'handbook', rows, { model: ref.model, endpointHost: 'embeddings.invalid:1', dim: 768, quantize: 'int8', prefixes: { query: ref.queryPrefix, document: '' } });
    const a = await verifyAdopt(f.corpus(), f.cfg(), f.store, f.env, { local: opts }); console.info(`[real] ${a.lines[0]}`); expect(a).toMatchObject({ state: 'adopted', checked: 20, identical: 20, minCosine: 1 });
    const meta = JSON.parse(fs.readFileSync(path.join(f.store, 'handbook', VECTORS_META), 'utf8')) as { modelSha256: string; provider: string }; expect(meta).toMatchObject({ provider: 'local', modelSha256: ref.weightsFile.sha256 });
    const lib = openLibrary(f.cfg(), f.env, { local: opts }); const found = await lib.searchAsync('How do I ask for days off from my job?', { k: 3 }); console.info(`[real] re-worded question -> ${found.hits.map((h) => h.rel).join(', ')}`);
    expect(found.hits.map((h) => h.rel)).toContain('s00.txt'); expect(found.note).toBeUndefined(); const again = await embedIndex(f.corpus(), f.cfg(), f.store, f.env, { local: opts }); expect(again).toMatchObject({ state: 'up-to-date', reused: 20 });
    const r = readVectors(f.store, 'handbook'); expect(r.state).toBe('ok');
  }, 300000);

  // 0.11.1: the 0.11.0 command line printed its answer and then did not exit (a worker thread kept the process open). The BUILT command line, as a child process, with the real model, real runtime and the real worker file beside it.
  const cliFile = path.join(pkg, 'dist', 'cli.js'); const haveDist = fs.existsSync(cliFile) && fs.existsSync(path.join(pkg, 'dist', 'embedWorker.js'));
  it.skipIf(!haveDist)('the built command line (index, doctor, search) exits by itself within 30 s each, with the right output', async () => {
    const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: ref.model, modelDir: MODEL!, modelFile: 'model_optimized.onnx', runtimeDir: RT!, threads: 2, queryPrefix: ref.queryPrefix, semanticMin: 0.3 } });
    const run = (args: string[]): Promise<{ status: number | null; signal: string | null; stdout: string; stderr: string; ms: number }> => new Promise((resolve) => {
      const t0 = Date.now(); const p = spawn(process.execPath, [cliFile, ...args], { cwd: f.home, env: f.env }); let stdout = ''; let stderr = ''; const guard = setTimeout(() => p.kill('SIGKILL'), 60000);
      p.stdout.on('data', (d: Buffer) => { stdout += d; }); p.stderr.on('data', (d: Buffer) => { stderr += d; }); p.on('close', (status, signal) => { clearTimeout(guard); resolve({ status, signal, stdout, stderr, ms: Date.now() - t0 }); });
    });
    const i = await run(['index', 'handbook']); const d = await run(['doctor']); const s = await run(['search', PARAPHRASE, '--json']);
    console.info(`[real] built CLI as child processes: index ${i.ms} ms (exit ${i.status}), doctor ${d.ms} ms (exit ${d.status}), search ${s.ms} ms (exit ${s.status})`);
    for (const r of [i, d, s]) { expect(r.signal, r.stderr).toBeNull(); expect(r.status, r.stderr).toBe(0); expect(r.ms).toBeLessThan(30000); }
    expect(i.stdout).toMatch(/handbook: embedded 4 passages/); expect(d.stdout).toMatch(/neural ok/); expect((JSON.parse(s.stdout) as { hits: Array<{ rel: string }> }).hits[0]).toMatchObject({ rel: 'fire.md' });
  }, 300000);
});

describe.skipIf(ON)('the real model (opt-in)', () => { it('is skipped: set LIBRARIAN_TEST_MODEL_DIR and LIBRARIAN_TEST_RUNTIME_DIR to run it', () => { expect(ON).toBe(false); }); });
