// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// OPT-IN: the ranking measurement of 0.12.0 on the INVENTED shop library in tests/fixtures/ranking-eval (56 documents, 219 passages, 40 re-worded questions with the one passage a person wants first), with the REAL built-in
// embedder (and, when a third folder is named, the REAL built-in reranker). It runs only when the folders are named (skipped otherwise, and a skip is not a pass):
//   LIBRARIAN_TEST_MODEL_DIR    the embedder's folder (model_optimized.onnx + tokenizer.json of bge-base-en-v1.5), as for localReal.test.ts
//   LIBRARIAN_TEST_RUNTIME_DIR  a folder whose node_modules holds onnxruntime-node
//   LIBRARIAN_TEST_RERANK_DIR   (optional) the cross-encoder's folder (model_int8.onnx + tokenizer.json), as for rerankReal.test.ts
// The numbers are printed, and the floors asserted are the ones the README states for this library; a different model may do better or worse.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { loadConfig } from '../../src/config.js';
import { closeLocalEmbedders, type LocalOpts } from '../../src/embed/localEmbedder.js';
import { openLibrary } from '../../src/library.js';
import { embedIndex } from '../../src/neural.js';
import { searchAsync } from '../../src/retrieve.js';
import { resetCaches } from '../../src/store.js';

const MODEL = process.env['LIBRARIAN_TEST_MODEL_DIR']; const RT = process.env['LIBRARIAN_TEST_RUNTIME_DIR']; const RERANK = process.env['LIBRARIAN_TEST_RERANK_DIR']; const ON = !!MODEL && !!RT;
const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); const fx = path.join(pkg, 'tests/fixtures/ranking-eval');
const { questions } = JSON.parse(fs.readFileSync(path.join(fx, 'questions.json'), 'utf8')) as { questions: Array<{ tag: 'P' | 'D' | 'C'; q: string; gold: string }> };
const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
const stats = (ranks: number[]) => ({ h1: ranks.filter((r) => r === 1).length, h3: ranks.filter((r) => r >= 1 && r <= 3).length, mrr: Math.round(ranks.reduce((a, r) => a + (r ? 1 / r : 0), 0) / ranks.length * 1000) / 1000, inPool: ranks.filter((r) => r > 0).length });

describe.skipIf(!ON)('the ranking measurement on the invented shop library (opt-in)', () => {
  let scratch: string; let home: string; let opts: LocalOpts; let cfgFile: string;
  beforeAll(async () => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rank-')); home = path.join(scratch, 'home'); const docs = path.join(scratch, 'shop'); fs.cpSync(path.join(fx, 'corpus'), docs, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
    const workerFile = path.join(scratch, 'embedWorker.mjs'); await esbuild.build({ entryPoints: [path.join(pkg, 'src/embed/embedWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' }); opts = { workerFile, cwd: scratch };
    cfgFile = path.join(home, '.cortex', 'corpora.json');
    const emb = { provider: 'local', model: 'BAAI/bge-base-en-v1.5', modelDir: MODEL, modelFile: 'model_optimized.onnx', runtimeDir: RT, threads: 2, maxTokens: 512, pooling: 'cls', queryPrefix: 'Represent this sentence for searching relevant passages: ', semanticMin: 0.5 };
    fs.writeFileSync(cfgFile, JSON.stringify({ builtin: false, storeDir: path.join(scratch, 'store'), corpora: [{ id: 'shop', paths: [docs] }], embedding: emb, semantic: { engine: 'embedding' } }));
    const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep') }; const cfg = loadConfig(env, scratch, null); const r = await embedIndex(cfg.corpora[0]!, cfg, path.join(scratch, 'store'), env, { local: opts }); expect(r.exitCode, r.lines.join('\n')).toBe(0);
  }, 300000);
  afterAll(async () => { await closeLocalEmbedders(); fs.rmSync(scratch, { recursive: true, force: true }); });
  const env = (): NodeJS.ProcessEnv => ({ HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep') });

  it('the pool for a reranker is filled to 24 for every question and holds the wanted passage for all 40; the list holds it for 39, and the fused order is no worse than before (28 of 40 at rank 1)', async () => {
    resetCaches(); const cfg = loadConfig(env(), scratch, null); const corpus = cfg.corpora[0]!; const store = path.join(scratch, 'store'); const ctx = { queries: new Map(), local: opts }; await searchAsync(corpus, cfg, 'warm up', 5, store, env(), ctx);
    const ranks: number[] = []; const listRanks: number[] = []; const pools: number[] = []; const lists: number[] = []; const ms: number[] = [];
    for (const { q, gold } of questions) { const t0 = Date.now(); const r = await searchAsync(corpus, cfg, q, 24, store, env(), { queries: new Map(), local: opts }); ms.push(Date.now() - t0); const all = [...r.hits, ...(r.extra ?? [])]; pools.push(all.length); lists.push(r.hits.length); ranks.push(all.findIndex((h) => `${path.basename(h.file, '.md')}#${h.heading.split(' › ').pop()}` === gold) + 1); listRanks.push(r.hits.findIndex((h) => `${path.basename(h.file, '.md')}#${h.heading.split(' › ').pop()}` === gold) + 1); }
    const s = stats(listRanks); const p = stats(ranks); console.info(`[ranking] fused, depth 24: list median ${median(lists)} min ${Math.min(...lists)}, pool for a reranker (list + candidates) median ${median(pools)} min ${Math.min(...pools)}; list hit@1 ${s.h1}/40, hit@3 ${s.h3}/40, MRR ${s.mrr}, wanted passage in the list ${s.inPool}/40, in the pool ${p.inPool}/40; ${median(ms)} ms median per question`);
    expect(median(pools)).toBeGreaterThanOrEqual(24); expect(Math.min(...pools)).toBeGreaterThanOrEqual(24); expect(p.inPool).toBe(40); expect(s.inPool).toBeGreaterThanOrEqual(39); expect(s.h1).toBeGreaterThanOrEqual(28);
  }, 300000);

  it.skipIf(!RERANK)('with the built-in reranker on top (topN 24, blend 0.5): at least 31 of 40 at rank 1', async () => {
    resetCaches(); const cfg = { ...loadConfig(env(), scratch, null), rerank: { provider: 'local' as const, model: 'cross-encoder under test', modelDir: RERANK!, modelFile: 'model_int8.onnx', runtimeDir: RT!, topN: 24, blend: 0.5, timeoutMs: 30000 } }; const lib = openLibrary(cfg, env(), { local: opts });
    for (let i = 0; i < 6; i++) { const w = await lib.searchAsync('warm up question', { k: 5, corpus: 'shop' }); if (w.rerank?.state === 'ok' && !w.note) break; await new Promise((r) => setTimeout(r, 1000)); }
    const ranks: number[] = []; const ms: number[] = [];
    for (const { q, gold } of questions) { const t0 = Date.now(); const r = await lib.searchAsync(q, { k: 20, corpus: 'shop' }); ms.push(Date.now() - t0); expect(r.rerank?.state).toBe('ok'); ranks.push(r.hits.findIndex((h) => `${path.basename(h.file, '.md')}#${h.heading.split(' › ').pop()}` === gold) + 1); }
    const s = stats(ranks); console.info(`[ranking] reranked, topN 24: hit@1 ${s.h1}/40, hit@3 ${s.h3}/40, MRR ${s.mrr}; ${median(ms)} ms median, ${Math.max(...ms)} ms worst per question`); expect(s.h1).toBeGreaterThanOrEqual(31);
  }, 300000);
});

describe.skipIf(ON)('the ranking measurement (opt-in)', () => { it('is skipped: set LIBRARIAN_TEST_MODEL_DIR and LIBRARIAN_TEST_RUNTIME_DIR (and LIBRARIAN_TEST_RERANK_DIR) to run it', () => { expect(ON).toBe(false); }); });
