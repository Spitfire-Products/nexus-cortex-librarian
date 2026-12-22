// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.1: a question that finds the built-in model not loaded yet. A long-lived host (library, server, MCP) keeps the short wait of 3 seconds and says that the next question will find the model ready. A process that
// asks once and ends (the command line) WAITS for the load, up to LIBRARIAN_LOAD_WAIT_SEC, and when that is not enough it answers from words and says so, promising nothing about a later question.
// 0.12.2: the same rule for the load `doctor` and `index` make, for every question of a run when the limit is under 3 seconds, and `eval` says which cases ran without a leg.
// The slow load is a fake one: a stand-in runtime that takes its time (in the calling thread), and, for the command line as a child process with its worker thread, a stub `onnxruntime-node` package.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { closeLocalEmbedders, coldWaitFromEnv, COLD_QUERY_WAIT_MS, DEFAULT_LOAD_TIMEOUT_MS, getLocalEmbedder, getLocalReranker } from '../../src/embed/localEmbedder.js';
import type { BackendFactory } from '../../src/embed/localBackend.js';
import { FakeBackend, wordsOf, writeModelDir, writeOrtStub } from './fakeLocal.js';
import { FakeEmbeddingServer } from './fakeEmbeddingServer.js';
import { doctorExitCode, doctorReportAsync, formatDoctor } from '../../src/doctor.js';
import { embedIndex } from '../../src/neural.js';
import type { LibrarianConfig } from '../../src/config.js';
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
afterEach(async () => { vi.useRealTimers(); await closeLocalEmbedders(); });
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
    expect(err.kind).toBe('timeout'); expect(err.message).toMatch(/^the embedding model had not finished loading after 0\.\d s; 0\.5 s is the longest this run waits for it \(LIBRARIAN_LOAD_WAIT_SEC changes the limit\)$/); expect(err.message).not.toMatch(/next question/);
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
    expect(j.note).toMatch(/^Neural embeddings were not used for handbook: the embedding model had not finished loading after 1(\.\d)? s; 1 s is the longest this run waits for it \(LIBRARIAN_LOAD_WAIT_SEC changes the limit\); results use word matching only\.$/); expect(r.stdout).not.toMatch(/next question/);
    const t = await cli(f, ['ask', LEXICAL], env); expect(t.stdout).toMatch(/had not finished loading/); expect(t.stdout).not.toMatch(/next question/);
  }, 60000);
  it('when the load fails it answers from words and says what failed', async () => {
    const f = setup(); await cli(f, ['index', 'handbook']); const r = await cli(f, ['search', LEXICAL, '--json'], { STUB_LOAD_FAIL: '1' }); const j = JSON.parse(r.stdout) as Out;
    expect(j.hits[0]!.via).toEqual(['bm25']); expect(j.note).toMatch(/^Neural embeddings were not used for handbook: the built-in embedder could not run: .*the stub refused to load.*; results use word matching only\./); expect(r.stdout).not.toMatch(/next question/);
  }, 60000);
});

// ---- 0.12.2: the same limit for the loads of `doctor` and `index`, and for every question -----------------------------------------------------------------------------------------------------------

const ONE_SHOT = (kind: 'embedding' | 'reranking'): RegExp => new RegExp(`the ${kind} model had not finished loading after [\\d.]+ s; [\\d.]+ s is the longest this run waits for it \\(LIBRARIAN_LOAD_WAIT_SEC changes the limit\\)`);

describe('a limit under 3 seconds', () => {
  it('holds for every question of the run, not only the first (0.12.1 gave the later ones 3 seconds)', async () => {
    const e = getLocalEmbedder(model(), { backend: slow(4000), cwd: scratch });
    await failure(e.embed(['fire'], { ...P, timeoutMs: 8000, coldWaitMs: 500 }));
    const t0 = Date.now(); const again = await failure(e.embed(['fire'], { ...P, timeoutMs: 8000, coldWaitMs: 500 })); expect(Date.now() - t0).toBeLessThan(1200); expect(again.message).toMatch(ONE_SHOT('embedding'));
    // (0.12.4) the sentence names the LIMIT as well as the time the load has run by now, which is longer
    expect(again.message).toMatch(/ after (0\.[6-9]|1(\.\d)?) s; 0\.5 s is the longest this run waits for it /);
    await closeLocalEmbedders({ loadWaitMs: 5000 });
  }, 20000);
  it('prepare() and the first indexing batch of a one-shot process use it for the load; the batch then keeps its own limit', async () => {
    const e = getLocalEmbedder(model(), { backend: slow(1500), cwd: scratch });
    expect((await failure(e.prepare({ timeoutMs: 60_000, coldWaitMs: 400 }))).message).toMatch(ONE_SHOT('embedding'));
    expect((await failure(e.embed(['fire'], { ...P, priority: 'index', timeoutMs: 120_000, coldWaitMs: 400 }))).message).toMatch(ONE_SHOT('embedding'));
    const f = getLocalEmbedder(model(), { backend: slow(900), cwd: scratch });
    expect(await f.embed(['fire'], { ...P, priority: 'index', timeoutMs: 100, coldWaitMs: 20_000 })).toHaveLength(1);
  }, 20000);
  it('without coldWaitMs prepare() says what it said before', async () => {
    const e = getLocalEmbedder(model(), { backend: slow(900), cwd: scratch });
    expect((await failure(e.prepare({ timeoutMs: 300 }))).message).toMatch(/^the embedding model is still loading \(0\.3 s so far\); it keeps loading and the next question will find it ready$/);
    await closeLocalEmbedders({ loadWaitMs: 5000 });
  }, 20000);
});

/** A library of the built-in embedder with its vectors built (by a fast stand-in), for `doctor` in this process. */
async function indexed(): Promise<Fx> {
  const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir: model().modelDir, modelFile: 'model.onnx', threads: 1, batch: 3, maxTokens: 64, semanticMin: 0 } });
  const r = await embedIndex(f.corpus(), f.cfg(), f.store, f.env, { local: { backend: slow(0), cwd: scratch } }); expect(r.state, r.lines.join()).toBe('embedded');
  await closeLocalEmbedders(); return f;
}
const withRerank = (cfg: LibrarianConfig): LibrarianConfig => ({ ...cfg, rerank: { provider: 'local', model: 'fake-ce', modelDir: model().modelDir, modelFile: 'model.onnx', threads: 1 } });
const doctor = (f: Fx, cfg: LibrarianConfig, local: Record<string, unknown>) => doctorReportAsync(cfg, { env: f.env, cwd: f.home, local: { cwd: scratch, ...local } });

describe('doctor and a model that loads slowly', () => {
  it('a one-shot process waits past the 3 seconds of a question and reports the neural leg ok', async () => {
    const f = await indexed(); const r = await doctor(f, f.cfg(), { backend: slow(COLD_QUERY_WAIT_MS + 500), coldWaitMs: 20_000 });
    expect(r.corpora[0]!.neural).toMatchObject({ state: 'ok', probe: { state: 'ok' } }); expect(doctorExitCode(r)).toBe(0);
  }, 30000);
  it('when the limit is under the load time it says so, with no word about a next question, for the embedder and the reranker', async () => {
    const f = await indexed(); const r = await doctor(f, withRerank(f.cfg()), { backend: slow(1500), coldWaitMs: 400 });
    expect(r.rerank).toMatchObject({ state: 'timeout' }); expect(r.rerank!.probe!.message).toMatch(ONE_SHOT('reranking'));
    // the embedder's load is queued behind the reranker's: it is a load that did not finish all the same
    expect(r.corpora[0]!.neural).toMatchObject({ state: 'timeout' }); expect(r.corpora[0]!.neural!.probe!.message).toMatch(ONE_SHOT('embedding')); expect(doctorExitCode(r)).toBe(1);
    expect(formatDoctor(r)).not.toMatch(/next question/);
    // (0.12.4) no advice about an endpoint: the built-in embedder has none
    expect(formatDoctor(r)).not.toMatch(/baseUrl|apiKeyEnv/); expect(r.corpora[0]!.nextLevel).toBe('for level 2 the built-in model must load and answer in time: run nexus-librarian doctor again (LIBRARIAN_LOAD_WAIT_SEC sets how long a command waits for the load).');
    await closeLocalEmbedders({ loadWaitMs: 8000 });
  }, 30000);
  it('after a failed run of the built-in embedder the next step does not name an endpoint either', async () => {
    const f = await indexed(); const r = await doctor(f, f.cfg(), { backend: async () => new FakeBackend({ failOnRun: 1 }) });
    expect(r.corpora[0]!.neural).toMatchObject({ state: 'error' }); expect(r.corpora[0]!.nextLevel).toBe('for level 2 the built-in embedder must work: see the neural line, then run nexus-librarian doctor.'); expect(formatDoctor(r)).not.toMatch(/baseUrl|apiKeyEnv/);
  }, 30000);
  it('a long-lived host keeps its 60 seconds and its sentence, for the embedder and the reranker', async () => {
    for (const kind of ['embedding', 'reranking'] as const) {
      const f = await indexed(); const cfg = kind === 'embedding' ? f.cfg() : withRerank({ ...f.cfg(), embedding: undefined });
      vi.useFakeTimers(); const p = doctor(f, cfg, { backend: slow(600_000) }); await vi.advanceTimersByTimeAsync(60_100); const r = await p; vi.useRealTimers();
      const message = kind === 'embedding' ? r.corpora[0]!.neural!.probe!.message : r.rerank!.probe!.message;
      expect(message).toMatch(new RegExp(`^the ${kind} model is still loading \\((59\\.9|60|60\\.1) s so far\\); it keeps loading and the next question will find it ready$`));
      await closeLocalEmbedders();
    }
  }, 30000);
});

describe('the command line: doctor, index and eval with a model that loads slowly', () => {
  const SHORT = { STUB_LOAD_MS: '4000', LIBRARIAN_LOAD_WAIT_SEC: '1' };
  const cases = (f: Fx): string => { const file = path.join(f.home, 'cases.tsv'); fs.writeFileSync(file, `${PARAPHRASE}\tfire.md\n${LEXICAL}\tfire.md\n`); return file; };
  it('doctor waits past 3 seconds and reports ok; under a shorter LIBRARIAN_LOAD_WAIT_SEC it names the variable and promises nothing', async () => {
    const f = setup(); expect((await cli(f, ['index', 'handbook'])).status).toBe(0);
    const ok = await cli(f, ['doctor'], { STUB_LOAD_MS: String(COLD_QUERY_WAIT_MS + 500) }); expect(ok.stdout).toMatch(/neural ok /);
    const no = await cli(f, ['doctor'], SHORT); expect(no.status, no.stdout).toBe(1); expect(no.stdout).toMatch(/neural timeout /); expect(no.stdout).toMatch(ONE_SHOT('embedding')); expect(no.stdout + no.stderr).not.toMatch(/next question/);
  }, 60000);
  it('index says the same when the load runs out, and nothing about a next question', async () => {
    const f = setup(); const r = await cli(f, ['index', 'handbook'], SHORT);
    expect(r.status, r.stdout + r.stderr).toBe(1); expect(r.stdout).toMatch(/handbook: neural embeddings not built: the embedding model had not finished loading after 1(\.\d)? s; 1 s is the longest this run waits for it \(LIBRARIAN_LOAD_WAIT_SEC changes the limit\)\./); expect(r.stdout + r.stderr).not.toMatch(/next question/);
  }, 60000);
  it('index --verify-adopt keeps to the variable too', async () => {
    const server = await new FakeEmbeddingServer().start();
    try {
      const f = setup(); const local = f.spec.embedding!;
      f.spec.embedding = { model: 'fake-local' }; const s = makeFx(scratch, server.baseUrl, f.spec); expect((await cli(s, ['index', 'handbook'])).status).toBe(0);
      s.spec.embedding = local; s.write();
      const r = await cli(s, ['index', 'handbook', '--verify-adopt'], SHORT); expect(r.status, r.stdout + r.stderr).toBe(1); expect(r.stdout).toMatch(/the built-in embedder could not load: the embedding model had not finished loading after/); expect(r.stdout + r.stderr).not.toMatch(/next question/);
    } finally { await server.stop(); }
  }, 60000);
  it('eval says how many cases ran without the neural leg and why, once; nothing when the model was used', async () => {
    const f = setup(); await cli(f, ['index', 'handbook']);
    const ok = await cli(f, ['eval', cases(f)]); expect(ok.status, ok.stderr).toBe(0); expect(ok.stdout).toMatch(/^cases=2 /); expect(ok.stdout).not.toMatch(/NOTE/);
    const r = await cli(f, ['eval', cases(f)], SHORT); expect(r.status, r.stderr).toBe(0); expect(r.stdout.split('\n')[1]).toMatch(/^NOTE: 2 of 2 cases ran without the neural leg, so the scores above are not those of the configured search\. Neural embeddings were not used for handbook: the embedding model had not finished loading after .*; results use word matching only\.$/);
    expect(r.stdout.match(/had not finished loading/g)).toHaveLength(1); expect(r.stdout).not.toMatch(/next question/);
    const off = await cli(f, ['eval', cases(f)], { LIBRARIAN_EMBEDDING: 'off' }); expect(off.stdout).toMatch(/NOTE: 2 of 2 cases ran without the neural leg.*switched off with LIBRARIAN_EMBEDDING=off/);
  }, 90000);
  it('eval says the same about a reranker that did not run', async () => {
    const f = setup(); await cli(f, ['index', 'handbook']); const file = path.join(f.home, '.cortex', 'corpora.json'); const j = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    j['rerank'] = { provider: 'local', model: 'fake-ce', modelDir: path.join(f.home, 'no-such-model'), threads: 1 }; fs.writeFileSync(file, JSON.stringify(j));
    const r = await cli(f, ['eval', cases(f)]); expect(r.status, r.stderr).toBe(0); expect(r.stdout.split('\n')[1]).toMatch(/^NOTE: 2 of 2 cases ran without the reranker, so the scores above are not those of the configured search\. Reranker not used: the model folder .*no-such-model does not exist\.$/);
  }, 60000);
});
