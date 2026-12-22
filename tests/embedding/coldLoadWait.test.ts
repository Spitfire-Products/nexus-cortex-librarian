// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.1: a question that finds the built-in model not loaded yet. A long-lived host (library, server, MCP) keeps the short wait of 3 seconds and says that the next question will find the model ready. A process that
// asks once and ends (the command line) WAITS for the load, up to LIBRARIAN_LOAD_WAIT_SEC, and when that is not enough it answers from words and says so, promising nothing about a later question.
// The slow load is a fake one: a stand-in runtime that takes its time (in the calling thread), and, for the command line as a child process with its worker thread, a stub `onnxruntime-node` package.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { closeLocalEmbedders, coldWaitFromEnv, COLD_QUERY_WAIT_MS, DEFAULT_LOAD_TIMEOUT_MS, getLocalEmbedder, getLocalReranker } from '../../src/embed/localEmbedder.js';
import type { BackendFactory } from '../../src/embed/localBackend.js';
import { FakeBackend, wordsOf, writeModelDir, writeOrtStub } from './fakeLocal.js';
import { FIRE, LEXICAL, LOTO, makeFx, PARAPHRASE, PAYROLL, type Fx } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let bundle: string; let n = 0;
const WORDS = wordsOf(FIRE, LOTO, PAYROLL, PARAPHRASE, LEXICAL);
const model = (): { modelDir: string; modelFile: string; threads: number } => ({ modelDir: writeModelDir(path.join(scratch, `m${++n}`), WORDS), modelFile: 'model.onnx', threads: 1 });
const slow = (ms: number): BackendFactory => async () => { await new Promise((r) => setTimeout(r, ms)); return new FakeBackend(); };
const P = { priority: 'query' as const, pooling: 'cls' as const, maxTokens: 64, batch: 8 };
const R = { maxTokens: 64, batch: 8 };
const failure = <T>(p: Promise<T>): Promise<Error & { kind?: string }> => p.then(() => { throw new Error('it was answered'); }, (e: Error & { kind?: string }) => e);

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-cold-')); bundle = path.join(scratch, 'bundle'); fs.mkdirSync(bundle); fs.writeFileSync(path.join(bundle, 'package.json'), '{"type":"module"}');
  // the command line with its worker file next to it, as in dist/
  const banner = { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' };
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: path.join(bundle, 'cli.js'), bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner });
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: path.join(bundle, 'embedWorker.js'), bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60000);
afterEach(async () => { await closeLocalEmbedders(); });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

describe('the wait of a one-shot process', () => {
  it('is LIBRARIAN_LOAD_WAIT_SEC when that is a number above zero (an hour at most), else 60 seconds', () => {
    expect(coldWaitFromEnv({})).toBe(DEFAULT_LOAD_TIMEOUT_MS); expect(DEFAULT_LOAD_TIMEOUT_MS).toBe(60_000);
    expect(coldWaitFromEnv({ LIBRARIAN_LOAD_WAIT_SEC: '5' })).toBe(5000); expect(coldWaitFromEnv({ LIBRARIAN_LOAD_WAIT_SEC: '0.5' })).toBe(500); expect(coldWaitFromEnv({ LIBRARIAN_LOAD_WAIT_SEC: '999999' })).toBe(3_600_000);
    for (const bad of ['', '0', '-3', 'soon']) expect(coldWaitFromEnv({ LIBRARIAN_LOAD_WAIT_SEC: bad }), bad).toBe(DEFAULT_LOAD_TIMEOUT_MS);
  });
});

describe('a question that finds the embedding model cold', () => {
  it('a long-lived host keeps the short wait of 3 seconds, whatever the call allows, and says the next question will find it ready', async () => {
    const e = getLocalEmbedder(model(), { backend: slow(COLD_QUERY_WAIT_MS + 700), cwd: scratch }); const t0 = Date.now();
    const err = await failure(e.embed(['fire'], { ...P, timeoutMs: 8000 })); const ms = Date.now() - t0;
    expect(err.kind).toBe('timeout'); expect(err.message).toMatch(/the embedding model is still loading .*it keeps loading and the next question will find it ready$/); expect(ms).toBeGreaterThanOrEqual(COLD_QUERY_WAIT_MS - 100); expect(ms).toBeLessThan(COLD_QUERY_WAIT_MS + 600);
    await new Promise((r) => setTimeout(r, 1200)); expect(await e.embed(['fire'], { ...P, timeoutMs: 8000 })).toHaveLength(1);
  }, 20000);
  it('a one-shot process waits past those 3 seconds, and past the limit of the call, and gets its vector', async () => {
    const e = getLocalEmbedder(model(), { backend: slow(COLD_QUERY_WAIT_MS + 500), cwd: scratch }); const t0 = Date.now();
    expect(await e.embed(['fire'], { ...P, timeoutMs: 300, coldWaitMs: 20_000 })).toHaveLength(1); expect(Date.now() - t0).toBeGreaterThanOrEqual(COLD_QUERY_WAIT_MS);
  }, 20000);
  it('a one-shot process whose load takes longer than its limit is told so, with no word about a next question; the limit is counted from when the load began', async () => {
    const e = getLocalEmbedder(model(), { backend: slow(1500), cwd: scratch });
    const err = await failure(e.embed(['fire'], { ...P, timeoutMs: 300, coldWaitMs: 500 }));
    expect(err.kind).toBe('timeout'); expect(err.message).toMatch(/^the embedding model had not finished loading after 0\.\d s, the longest this run waits for it \(LIBRARIAN_LOAD_WAIT_SEC changes the limit\)$/); expect(err.message).not.toMatch(/next question/);
    // a second question of the same run (an eval) does not wait the whole limit again: what is left of it, never less than a question's own short wait
    const t0 = Date.now(); const again = await failure(e.embed(['fire'], { ...P, timeoutMs: 300, coldWaitMs: 500 })); expect(again.kind).toBe('timeout'); expect(Date.now() - t0).toBeLessThan(450);
  }, 20000);
  it('the reranker: the same two waits (its own time limit is short)', async () => {
    const host = model(); const host2 = model(); const Q = 'fire'; const T = ['fire drill', 'payroll'];
    const lib = getLocalReranker(host, { backend: slow(900), cwd: scratch }); const short = await failure(lib.score(Q, T, { ...R, timeoutMs: 300 })); expect(short.message).toMatch(/the reranking model is still loading .*next question will find it ready$/);
    await closeLocalEmbedders({ loadWaitMs: 5000 });
    const once = getLocalReranker(host2, { backend: slow(900), cwd: scratch }); expect(await once.score(Q, T, { ...R, timeoutMs: 300, coldWaitMs: 20_000 })).toHaveLength(2);
  }, 20000);
});

// ---- the command line, as a child process --------------------------------------------------------------------------------------------------------------------------------------------------------

/** A stub `onnxruntime-node` whose session takes STUB_LOAD_MS to be created, or fails when STUB_LOAD_FAIL is set. */
function slowRuntime(dir: string): void {
  writeOrtStub(dir); const f = path.join(dir, 'node_modules', 'onnxruntime-node', 'dist', 'index.js'); const s = fs.readFileSync(f, 'utf8'); const at = 'create: async (file, opts) => {';
  expect(s).toContain(at); fs.writeFileSync(f, s.replace(at, `${at} await new Promise((r) => setTimeout(r, Number(process.env.STUB_LOAD_MS || 0))); if (process.env.STUB_LOAD_FAIL) throw new Error('the stub refused to load');`));
}
function setup(): Fx {
  const id = ++n; const modelDir = writeModelDir(path.join(scratch, `cm${id}`), WORDS, { staff: 'employee', muster: 'gather', siren: 'alarm' }); const rt = path.join(scratch, `rt${id}`); fs.mkdirSync(rt); slowRuntime(rt);
  return makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir, modelFile: 'model.onnx', runtimeDir: rt, threads: 1, batch: 3, maxTokens: 64, semanticMin: 0 } });
}
const cli = (f: Fx, args: string[], env: Record<string, string> = {}): Promise<{ status: number | null; stdout: string; stderr: string }> => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(bundle, 'cli.js'), ...args], { cwd: f.home, env: { ...f.env, ...env } }); let stdout = ''; let stderr = '';
  p.stdout.on('data', (d: Buffer) => { stdout += d; }); p.stderr.on('data', (d: Buffer) => { stderr += d; }); p.on('close', (status) => resolve({ status, stdout, stderr }));
});
type Out = { hits: Array<{ rel: string; via: string[] }>; note?: string };

describe('the command line with a model that loads slowly', () => {
  it('search and ask WAIT for the load (longer than the 3 seconds of a long-lived host) and use the neural leg', async () => {
    const f = setup(); expect((await cli(f, ['index', 'handbook'])).status).toBe(0); const env = { STUB_LOAD_MS: String(COLD_QUERY_WAIT_MS + 800) };
    const s = await cli(f, ['search', PARAPHRASE, '--json'], env); expect(s.status, s.stderr).toBe(0); const j = JSON.parse(s.stdout) as Out; expect(j.note).toBeUndefined(); expect(j.hits[0]!.via).toContain('semantic');
    const a = await cli(f, ['ask', PARAPHRASE, '--json'], env); expect(a.status, a.stderr).toBe(0); const k = JSON.parse(a.stdout) as Out; expect(k.note).toBeUndefined(); expect(k.hits[0]!.via).toContain('semantic');
  }, 60000);
  it('when the load takes longer than LIBRARIAN_LOAD_WAIT_SEC it answers from words and says why, with no promise about a next question', async () => {
    const f = setup(); await cli(f, ['index', 'handbook']); const env = { STUB_LOAD_MS: '4000', LIBRARIAN_LOAD_WAIT_SEC: '1' };
    const r = await cli(f, ['search', LEXICAL, '--json'], env); expect(r.status, r.stderr).toBe(0); const j = JSON.parse(r.stdout) as Out; expect(j.hits[0]).toMatchObject({ rel: 'fire.md', via: ['bm25'] });
    expect(j.note).toMatch(/^Neural embeddings were not used for handbook: the embedding model had not finished loading after 1(\.\d)? s, the longest this run waits for it \(LIBRARIAN_LOAD_WAIT_SEC changes the limit\); results use word matching only\.$/); expect(r.stdout).not.toMatch(/next question/);
    const t = await cli(f, ['ask', LEXICAL], env); expect(t.stdout).toMatch(/had not finished loading/); expect(t.stdout).not.toMatch(/next question/);
  }, 60000);
  it('when the load fails it answers from words and says what failed', async () => {
    const f = setup(); await cli(f, ['index', 'handbook']); const r = await cli(f, ['search', LEXICAL, '--json'], { STUB_LOAD_FAIL: '1' }); const j = JSON.parse(r.stdout) as Out;
    expect(j.hits[0]!.via).toEqual(['bm25']); expect(j.note).toMatch(/^Neural embeddings were not used for handbook: the built-in embedder could not run: .*the stub refused to load.*; results use word matching only\./); expect(r.stdout).not.toMatch(/next question/);
  }, 60000);
});
