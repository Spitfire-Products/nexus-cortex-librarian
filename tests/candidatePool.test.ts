// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.1: the candidate pool as settings: `wordDepth` (how many passages the word leg proposes) and `fusedDepth` (how many of the fused order a library hands on), at the top level and per library, checked, shown by
// `doctor` and `status`. Without them nothing changes. A synthetic library in a temporary folder; a fake reranker on 127.0.0.1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, mergeConfigs, poolSettings, withPool, type CorpusConfig, type LibrarianConfig } from '../src/config.js';
import { doctorReport, formatDoctor } from '../src/doctor.js';
import { openLibrary } from '../src/library.js';
import { formatStatus, libraryStatus } from '../src/status.js';
import { resetCaches } from '../src/store.js';
import { FakeRerankServer } from './rerank/fakeRerankServer.js';

const Q = 'how is the torque wrench checked';
const rerank = new FakeRerankServer(); let tmp: string; let docs: string; let home: string; let env: NodeJS.ProcessEnv;

beforeAll(async () => {
  await rerank.start();
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pool-'))); docs = path.join(tmp, 'docs'); home = path.join(tmp, 'home');
  fs.mkdirSync(docs, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  for (let i = 1; i <= 40; i++) fs.writeFileSync(path.join(docs, `bench-${String(i).padStart(2, '0')}.md`), `# Bench ${i}\n\nThe torque wrench on bench ${i} is checked against the reference arm before the shift starts.\n`);
  env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep') } as NodeJS.ProcessEnv;
});
afterAll(async () => { await rerank.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { rerank.reset(); resetCaches(); });

const config = (top: Record<string, unknown> = {}, corpus: Record<string, unknown> = {}): LibrarianConfig => {
  fs.writeFileSync(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(tmp, 'store'), ...top, corpora: [{ id: 'bench', paths: [docs], semantic: false, ...corpus }] }));
  return loadConfig(env, home, null);
};
/** how many passages a search with room for 20 returns, on the synchronous and on the asynchronous path (they must agree) */
const found = async (cfg: LibrarianConfig, k = 20, e: NodeJS.ProcessEnv = env): Promise<number> => {
  const lib = openLibrary(cfg, e); const a = lib.search(Q, { k, cwd: home }).length; const b = (await lib.searchAsync(Q, { k, cwd: home })).hits.length; expect(b).toBe(a); return a;
};

describe('wordDepth: the word leg', () => {
  it('without the key: 12 passages, as before', async () => { expect(await found(config())).toBe(12); });
  it('at the top level, per library, and the library wins', async () => {
    expect(await found(config({ wordDepth: 30 }))).toBe(20);
    expect(await found(config({}, { wordDepth: 17 }))).toBe(17);
    expect(await found(config({ wordDepth: 30 }, { wordDepth: 4 }))).toBe(4);
  });
  it('LIBRARIAN_LEX_DEPTH still works and wins over both', async () => {
    expect(await found(config({ wordDepth: 30 }, { wordDepth: 17 }), 20, { ...env, LIBRARIAN_LEX_DEPTH: '3' })).toBe(3);
  });
  it('a value that cannot be used is ignored', async () => { for (const wordDepth of [0, 201, 2.5, '30']) expect(await found(config({ wordDepth })), String(wordDepth)).toBe(12); });
});

describe('fusedDepth: what a library hands on', () => {
  it('cuts the candidates, never below the k asked for', async () => {
    const cfg = config({ wordDepth: 30, fusedDepth: 5 }); const lib = openLibrary(cfg, env);
    expect(lib.search(Q, { k: 3, cwd: home })).toHaveLength(3);
    expect(lib.search(Q, { k: 9, cwd: home })).toHaveLength(9);   // k is the caller's: a larger k gets k
  });
  it('is what the reranker is given, instead of its whole window', async () => {
    const block = { provider: 'cohere-compatible', baseUrl: rerank.baseUrl, model: 'fake-rr', topN: 24 };
    const without = await openLibrary(config({ rerank: block }), env).searchAsync(Q, { k: 3, cwd: home }); expect(without.rerank).toMatchObject({ state: 'ok', candidates: 12 });
    const wide = await openLibrary(config({ rerank: block, wordDepth: 30 }), env).searchAsync(Q, { k: 3, cwd: home }); expect(wide.rerank).toMatchObject({ candidates: 24 });
    rerank.reset(); const cut = await openLibrary(config({ rerank: block, wordDepth: 30, fusedDepth: 7 }), env).searchAsync(Q, { k: 3, cwd: home });
    expect(cut.rerank).toMatchObject({ candidates: 7 }); expect(rerank.seen[0]!.body['documents']).toHaveLength(7);
  });
  it('is the pool a per-document rule of a caller chooses from', async () => {
    const lib = openLibrary(config({ wordDepth: 30, fusedDepth: 8 }), env);
    expect((await lib.searchAsync(Q, { k: 2, pool: 30, cwd: home, refine: (h) => { expect(h).toHaveLength(8); return h; } })).hits).toHaveLength(2);
  });
});

describe('the settings', () => {
  it('poolSettings names what cannot be used', () => {
    expect(poolSettings({})).toEqual({ problems: [] });
    expect(poolSettings({ wordDepth: 30, fusedDepth: 24 })).toEqual({ wordDepth: 30, fusedDepth: 24, problems: [] });
    expect(poolSettings({ wordDepth: 0, fusedDepth: '24' } as unknown as CorpusConfig)).toEqual({ problems: ['"wordDepth" must be a whole number from 1 to 200', '"fusedDepth" must be a whole number from 1 to 200'] });
  });
  it('withPool leaves a library alone when the top level says nothing, and mergeConfigs keeps the keys', () => {
    const c: CorpusConfig = { id: 'x', paths: [] };
    expect(withPool({}, c)).toBe(c); expect(withPool({ wordDepth: 30 }, c)).toEqual({ ...c, wordDepth: 30 }); expect(c).not.toHaveProperty('wordDepth');
    expect(mergeConfigs({ corpora: [], wordDepth: 30, fusedDepth: 24 }, { corpora: [], wordDepth: 40 })).toMatchObject({ wordDepth: 40, fusedDepth: 24 });
    expect(config()).not.toHaveProperty('wordDepth'); expect(config({ wordDepth: 30, fusedDepth: 24 })).toMatchObject({ wordDepth: 30, fusedDepth: 24 });
  });
});

describe('doctor and status', () => {
  const view = (cfg: LibrarianConfig, e: NodeJS.ProcessEnv = env): { doctor: string; status: string; pool: unknown } => {
    openLibrary(cfg, e).search(Q, { cwd: home }); const s = libraryStatus(home, { env: e }, cfg);
    return { doctor: formatDoctor(doctorReport(cfg, { env: e, cwd: home, all: true })), status: formatStatus(s), pool: s.libraries[0]!.pool };
  };
  it('say nothing when no depth is configured', () => { const v = view(config()); expect(v.doctor).not.toContain('candidate pool'); expect(v.status).not.toContain('candidate pool'); expect(v.pool).toBeUndefined(); });
  it('print the values in effect', () => {
    const v = view(config({ fusedDepth: 24 }, { wordDepth: 30 }));
    const line = 'candidate pool: 30 by words, at most 24 of the fused order handed on (a larger k gets k)';
    expect(v.doctor).toContain(line); expect(v.status).toContain(line); expect(v.pool).toEqual({ wordDepth: 30, fusedDepth: 24 });
  });
  it('name a value that cannot be used and an environment variable that replaces one', () => {
    const v = view(config({ wordDepth: 500 }), { ...env, LIBRARIAN_LEX_DEPTH: '9' });
    expect(v.doctor).toContain('candidate pool: 9 by words, no cut of the fused order; set by LIBRARIAN_LEX_DEPTH; "wordDepth" must be a whole number from 1 to 200 (ignored)');
  });
});
