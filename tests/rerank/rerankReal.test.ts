// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// OPT-IN: a REAL cross-encoder through the REAL runtime, in the REAL worker thread, and through the BUILT command line as a child process (which must end by itself). It runs only when two environment variables name
// folders on this machine (it is skipped otherwise, and a skip is not a pass):
//   LIBRARIAN_TEST_RERANK_DIR   a folder holding a BERT-style cross-encoder exported to ONNX (model_int8.onnx) and its tokenizer.json (a WordPiece tokenizer with a pair template)
//   LIBRARIAN_TEST_RUNTIME_DIR  a folder whose node_modules holds onnxruntime-node (installed with ONNXRUNTIME_NODE_INSTALL=skip)
// The measurements in the README were made with ms-marco-MiniLM-L-12-v2 (model_int8.onnx, 33,940,752 bytes); this test checks behaviour that holds for any such model (order, speed, a thread that keeps running, a clean exit),
// not the exact logits. Nothing is downloaded and nothing leaves this machine.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { closeLocalEmbedders, getLocalReranker, type LocalOpts } from '../../src/embed/localEmbedder.js';

const MODEL = process.env['LIBRARIAN_TEST_RERANK_DIR']; const RT = process.env['LIBRARIAN_TEST_RUNTIME_DIR']; const ON = !!MODEL && !!RT;
const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
const PAIRS: Array<[string, string, boolean]> = [
  ['How many days off do I get each year?', 'Full-time staff are entitled to twenty-five days of paid annual leave in each leave year.', true],
  ['How many days off do I get each year?', 'The fire alarm is tested every Friday at nine in the morning; stay at your bench.', false],
  ['How many days off do I get each year?', 'Wear safety glasses at all times on the shop floor.', false],
  ['Who do I tell when I am too ill to come in?', 'Phone your supervisor before the start of your shift on the first day of sickness.', true],
  ['Who do I tell when I am too ill to come in?', 'Tighten the cover bolts to twenty-four newton metres in a spiral order.', false],
];

describe.skipIf(!ON)('the real cross-encoder, the real runtime, the real worker (opt-in)', () => {
  let scratch: string; let opts: LocalOpts; const target = () => ({ modelDir: MODEL!, modelFile: 'model_int8.onnx', threads: 2, runtimeDir: RT! });
  beforeAll(async () => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rreal-')); const workerFile = path.join(scratch, 'embedWorker.mjs');
    await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' }); opts = { workerFile, cwd: scratch };
  }, 60000);
  afterAll(async () => { await closeLocalEmbedders(); fs.rmSync(scratch, { recursive: true, force: true }); });

  it('loads in a worker thread and puts the passage that answers the question above the ones that do not', async () => {
    const rr = getLocalReranker(target(), opts); const t0 = Date.now(); const info = await rr.prepare({ timeoutMs: 120000 }); const loadWall = Date.now() - t0; expect(rr.state()).toMatchObject({ loaded: true, thread: 'worker' });
    const R = { maxTokens: 256, batch: 8, timeoutMs: 120000 }; const byQuestion = new Map<string, Array<{ s: number; yes: boolean }>>();
    const scores = await Promise.all(PAIRS.map(([q, p]) => rr.score(q, [p], R).then((x) => x[0]!))); PAIRS.forEach(([q, , yes], i) => { const l = byQuestion.get(q) ?? []; l.push({ s: scores[i]!, yes }); byQuestion.set(q, l); });
    console.info(`[real-rerank] runtime ${info.runtime}; weights ${info.modelBytes} bytes sha ${info.modelSha256.slice(0, 12)}, tokenizer sha ${info.tokenizerSha256.slice(0, 12)}; session ${info.loadMs} ms, hashing ${info.hashMs} ms, first call wall ${loadWall} ms; logits ${scores.map((x) => x.toFixed(2)).join(', ')}`);
    for (const rows of byQuestion.values()) { const best = Math.max(...rows.filter((r) => r.yes).map((r) => r.s)); for (const r of rows.filter((x) => !x.yes)) expect(best).toBeGreaterThan(r.s + 1); }
  }, 300000);

  it('scores 12 and 24 passages in a fraction of a second to a few seconds, in the order given, while a timer on this thread keeps ticking', async () => {
    const rr = getLocalReranker(target(), opts); await rr.prepare({ timeoutMs: 120000 }); const R = { maxTokens: 256, batch: 8, timeoutMs: 120000 };
    const passages = (n: number): string[] => Array.from({ length: n }, (_, i) => `${PAIRS[i % PAIRS.length]![1]} Note ${i}. `.repeat(8)); const q = PAIRS[0]![0];
    const t12: number[] = []; const t24: number[] = []; await rr.score(q, passages(12), R);   // (the first run pays for the memory arena)
    for (let i = 0; i < 5; i++) { let t = Date.now(); const s = await rr.score(q, passages(12), R); t12.push(Date.now() - t); expect(s).toHaveLength(12); t = Date.now(); await rr.score(q, passages(24), R); t24.push(Date.now() - t); }
    let ticks = 0; const timer = setInterval(() => { ticks++; }, 10); const t0 = Date.now(); await rr.score(q, passages(24), R); clearInterval(timer); const ms = Date.now() - t0;
    console.info(`[real-rerank] 12 passages median ${median(t12)} ms (max ${Math.max(...t12)}), 24 passages median ${median(t24)} ms (max ${Math.max(...t24)}); ${ticks} timer ticks on the host thread during a ${ms} ms run (one per 10 ms would be ${Math.floor(ms / 10)}); rss ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
    expect(median(t12)).toBeLessThan(5000); expect(ticks).toBeGreaterThan(Math.floor(ms / 10) * 0.5);
  }, 300000);

  const cliFile = path.join(pkg, 'dist', 'cli.js'); const haveDist = fs.existsSync(cliFile) && fs.existsSync(path.join(pkg, 'dist', 'embedWorker.js'));
  it.skipIf(!haveDist)('the built command line (search, doctor, status) reranks on a tiny library and EXITS BY ITSELF within 30 s each', async () => {
    const home = fs.mkdtempSync(path.join(scratch, 'home-')); const docs = path.join(home, 'docs'); fs.mkdirSync(docs, { recursive: true });
    const src = path.join(pkg, 'tests/fixtures/ranking-eval/corpus'); for (const f of ['leave-annual.md', 'leave-sick.md', 'fire-drill.md', 'customer-returns.md']) fs.copyFileSync(path.join(src, f), path.join(docs, f));
    fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
    fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), corpora: [{ id: 'docs', paths: [docs], semantic: false }], rerank: { provider: 'local', model: 'cross-encoder under test', modelDir: MODEL, modelFile: 'model_int8.onnx', runtimeDir: RT, topN: 4, blend: 1 } }));
    const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep') };
    const run = (args: string[]): Promise<{ status: number | null; signal: string | null; stdout: string; stderr: string; ms: number }> => new Promise((resolve) => {
      const t0 = Date.now(); const p = spawn(process.execPath, [cliFile, ...args], { cwd: home, env }); let stdout = ''; let stderr = ''; const guard = setTimeout(() => p.kill('SIGKILL'), 60000);
      p.stdout.on('data', (d: Buffer) => { stdout += d; }); p.stderr.on('data', (d: Buffer) => { stderr += d; }); p.on('close', (status, signal) => { clearTimeout(guard); resolve({ status, signal, stdout, stderr, ms: Date.now() - t0 }); });
    });
    const s = await run(['search', 'leave days', '--json']); const d = await run(['doctor']); const st = await run(['status']);
    console.info(`[real-rerank] built CLI as child processes: search ${s.ms} ms (exit ${s.status}), doctor ${d.ms} ms (exit ${d.status}), status ${st.ms} ms (exit ${st.status})`);
    for (const r of [s, d, st]) { expect(r.signal, r.stderr).toBeNull(); expect(r.status, r.stderr).toBe(0); expect(r.ms).toBeLessThan(30000); }
    const j = JSON.parse(s.stdout) as { hits: Array<{ rerankScore?: number }>; rerank: { state: string; order: string } }; expect(j.rerank).toMatchObject({ state: 'ok', order: 'blend' }); expect(j.hits.slice(0, 4).every((h) => typeof h.rerankScore === 'number')).toBe(true);
    expect(d.stdout).toMatch(/rerank ok +\d+ ms +built-in cross-encoder cross-encoder under test/); expect(d.stdout).toMatch(/loaded in \d+ ms .*running in a worker thread/); expect(st.stdout).toMatch(/rerank configured .*the model was not loaded/);
  }, 300000);
});

describe.skipIf(ON)('the real cross-encoder (opt-in)', () => { it('is skipped: set LIBRARIAN_TEST_RERANK_DIR and LIBRARIAN_TEST_RUNTIME_DIR to run it', () => { expect(ON).toBe(false); }); });
