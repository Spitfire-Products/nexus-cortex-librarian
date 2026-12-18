// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `perDocument: n` of `search()` / `answer()` (0.6.1): up to n of the best passages of each DOCUMENT, with `dedupe` still folding twin copies (Manual.md / Manual.txt) into one document; n counts per original document; the default is 1 only when `dedupe` is set
// (today's behaviour) and absent otherwise (nothing changes); results stay in score order; every hit carries `docKey`. And the same step through the command line (`search --per-document n [--dedupe stem|document]`).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { createLibrarian, LibrarianError, type Librarian, type LibrarianHit } from '../../src/index.js';
import { poolFor, refineBy } from '../../src/perDocument.js';
import { resetCaches } from '../../src/store.js';
import { makePerDocWorld, PDQ, type PerDocWorld } from './perDocWorld.js';

let w: PerDocWorld; let l: Librarian;
beforeEach(async () => { resetCaches(); w = makePerDocWorld(); l = createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp }); });
afterEach(() => w.cleanup());
const count = (hits: readonly LibrarianHit[]): Record<string, number> => hits.reduce<Record<string, number>>((m, h) => ({ ...m, [h.rel]: (m[h.rel] ?? 0) + 1 }), {});
const scores = (hits: readonly LibrarianHit[]): number[] => hits.map((h) => h.score); const sorted = (a: number[]): boolean => a.every((x, i) => i === 0 || a[i - 1]! >= x);
const caught = async (p: Promise<unknown>): Promise<LibrarianError> => { try { await p; } catch (e) { if (e instanceof LibrarianError) return e; throw e; } throw new Error('did not throw'); };

describe('perDocument', () => {
  it('without dedupe and without perDocument nothing is limited (the result is what it was)', async () => {
    const all = (await l.search(PDQ, { k: 20 })).hits; expect(count(all)['Manual.md']).toBeGreaterThan(1); expect(await l.search(PDQ, { k: 20 })).toEqual(await l.search(PDQ, { k: 20, dedupe: 'none' }));
    expect(all.map((h) => h.docKey)).toEqual(all.map((h) => h.rel));
  });
  it('with dedupe and no perDocument the default is 1: the best passage of each document, as before', async () => {
    for (const mode of ['document', 'stem'] as const) { const r = (await l.search(PDQ, { k: 20, dedupe: mode })).hits; expect(Math.max(...Object.values(count(r)))).toBe(1); expect(await l.search(PDQ, { k: 20, dedupe: mode })).toEqual(await l.search(PDQ, { k: 20, dedupe: mode, perDocument: 1 })); }
  });
  it('dedupe document + perDocument 2: up to two passages of each original file, best first across documents, every hit with its docKey', async () => {
    const r = (await l.search(PDQ, { k: 20, dedupe: 'document', perDocument: 2 })).hits; const c = count(r);
    expect(c['Manual.md']).toBe(2); expect(c['Other.md']).toBe(2); expect(c['Manual.txt']).toBe(1); expect(c['Short.md']).toBe(1); expect(sorted(scores(r))).toBe(true); expect(r.map((h) => h.n)).toEqual(r.map((_, i) => i + 1));
    for (const h of r) expect(h.docKey).toBe(h.rel); const all = (await l.search(PDQ, { k: 20 })).hits.filter((h) => h.rel === 'Manual.md'); expect(r.filter((h) => h.rel === 'Manual.md').map((h) => h.start)).toEqual(all.slice(0, 2).map((h) => h.start));   // (the two BEST ones)
  });
  it('dedupe stem + perDocument 2: Manual.md and Manual.txt are ONE document: the copy of the best passage keeps up to two, the twin is folded and named in alsoIn', async () => {
    const r = (await l.search(PDQ, { k: 20, dedupe: 'stem', perDocument: 2 })).hits; const c = count(r); const twin = r.filter((h) => /^Manual\./.test(h.rel));
    expect(new Set(twin.map((h) => h.rel)).size).toBe(1); expect(twin.length).toBeLessThanOrEqual(2); expect(twin.length).toBeGreaterThanOrEqual(1);
    const kept = twin[0]!.rel; const other = kept === 'Manual.md' ? 'Manual.txt' : 'Manual.md'; for (const h of twin) expect(h.alsoIn).toEqual([other]);
    expect(c['Other.md']).toBe(2); expect(c['Short.md']).toBe(1); expect(r.filter((h) => !/^Manual\./.test(h.rel)).every((h) => h.alsoIn === undefined)).toBe(true); expect(sorted(scores(r))).toBe(true);
    if (kept === 'Manual.md') expect(twin.length).toBe(2);   // (a file with four matching sections gives its two best)
  });
  it('perDocument alone (no dedupe) is a per-file limit: twin copies stay separate documents', async () => {
    const r = (await l.search(PDQ, { k: 20, perDocument: 1 })).hits; const c = count(r); expect(Object.values(c).every((n) => n === 1)).toBe(true); expect(Object.keys(c).sort()).toEqual(['Manual.md', 'Manual.txt', 'Other.md', 'Short.md']); expect(r.every((h) => h.alsoIn === undefined)).toBe(true);
    expect(count((await l.search(PDQ, { k: 20, perDocument: 3 })).hits)).toMatchObject({ 'Manual.md': 3, 'Other.md': 3, 'Manual.txt': 1 });
  });
  it('k counts passages: the cut to k comes after the per-document step; a large perDocument cannot return more than exist', async () => {
    const r = (await l.search(PDQ, { k: 3, dedupe: 'document', perDocument: 2 })).hits; expect(r.length).toBe(3); expect(sorted(scores(r))).toBe(true);
    const big = (await l.search(PDQ, { k: 20, dedupe: 'document', perDocument: 20 })).hits; expect(count(big)['Manual.md']).toBe(4); expect(count(big)['Other.md']).toBe(3);
  });
  it('answer() takes the option too; every source of the answer is one of the hits', async () => {
    const a = await l.answer(PDQ, { k: 6, dedupe: 'document', perDocument: 2 }); expect(Math.max(...Object.values(count(a.hits)))).toBeLessThanOrEqual(2); expect(a.sources.length).toBe(a.hits.length);
  });
  it('bad values are refused: 0, a fraction, a text, a negative number', async () => {
    for (const v of [0, 1.5, '2', -1, null]) { const e = await caught(l.search(PDQ, { perDocument: v as never })); expect(e.code).toBe('invalid_argument'); expect(e.message).toBe('perDocument must be a whole number of at least 1.'); }
    expect((await l.search(PDQ, { perDocument: 500, dedupe: 'document' })).hits.length).toBeGreaterThan(0);   // (more than 20 is cut to 20, as k is)
  });
  it('the pure step: n per document in order, twins folded with stem, nothing without a mode; and how wide the candidate list is', () => {
    const hit = (rel: string, n: number) => ({ n, corpus: 'c', file: '/' + rel, rel, heading: '', start: n, end: n, text: 't', score: 10 - n, via: ['bm25'] as Array<'bm25'>, cover: 1 });
    const hits = [hit('A.docx', 1), hit('A.pdf', 2), hit('B.md', 3), hit('A.docx', 4), hit('A.pdf', 5), hit('A.docx', 6)];
    expect(refineBy('none')).toBeUndefined(); expect(refineBy('document', 2)!(hits).map((h) => `${h.rel}#${h.n}`)).toEqual(['A.docx#1', 'A.pdf#2', 'B.md#3', 'A.docx#4', 'A.pdf#5']);
    expect(refineBy('stem', 2)!(hits).map((h) => `${h.rel}#${h.n}`)).toEqual(['A.docx#1', 'B.md#3', 'A.docx#4']); expect(refineBy('stem', 2)!(hits)[0]!.alsoIn).toEqual(['A.pdf']); expect(refineBy('stem')!(hits).map((h) => h.n)).toEqual([1, 3]);
    expect(refineBy('none', 1)!(hits).map((h) => h.n)).toEqual([1, 2, 3]);
    expect(poolFor(6)).toBe(18); expect(poolFor(6, 1)).toBe(18); expect(poolFor(6, 2)).toBe(36); expect(poolFor(20, 5)).toBe(60); expect(poolFor(0)).toBe(3);
  });
});

describe('the command line: search --per-document n [--dedupe stem|document]', () => {
  let cli: string; let home: string;
  beforeEach(async () => {
    cli = path.join(w.tmp, 'cli.mjs'); home = path.join(w.tmp, 'home'); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: w.store, corpora: w.cfg.corpora }));
    await esbuild.build({ entryPoints: [path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  });
  const run = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: w.dir, env: { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(w.tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' }, encoding: 'utf8', timeout: 30000 });
  it('--per-document 2 --dedupe stem --json: up to two passages of each document, the twin folded, every hit with docKey; without the flags the JSON has no docKey (unchanged)', () => {
    const r = run(['search', PDQ, '-k', '20', '--per-document', '2', '--dedupe', 'stem', '--json']); expect(r.status, r.stderr).toBe(0); const j = JSON.parse(r.stdout) as { hits: Array<{ rel: string; docKey: string; alsoIn?: string[] }> };
    const c = j.hits.reduce<Record<string, number>>((m, h) => ({ ...m, [h.rel]: (m[h.rel] ?? 0) + 1 }), {}); expect(Object.values(c).every((n) => n <= 2)).toBe(true); expect(new Set(j.hits.filter((h) => /^Manual\./.test(h.rel)).map((h) => h.rel)).size).toBe(1); expect(j.hits.every((h) => h.docKey === h.rel)).toBe(true); expect(j.hits.some((h) => h.alsoIn?.length)).toBe(true);
    const plain = JSON.parse(run(['search', PDQ, '-k', '20', '--json']).stdout) as { hits: Array<Record<string, unknown>> }; expect(plain.hits.every((h) => !('docKey' in h))).toBe(true);
  });
  it('--per-document alone limits each file; a bad number or mode is usage (exit 2)', () => {
    const r = JSON.parse(run(['search', PDQ, '-k', '20', '--per-document', '1', '--json']).stdout) as { hits: Array<{ rel: string }> }; expect(new Set(r.hits.map((h) => h.rel)).size).toBe(r.hits.length);
    for (const a of [['--per-document', '0'], ['--per-document', 'x'], ['--per-document', '1.5'], ['--dedupe', 'folder']]) { const x = run(['search', PDQ, ...a]); expect(x.status, a.join(' ')).toBe(2); expect(x.stderr).toMatch(/--per-document needs a whole number of at least 1, and --dedupe is none, document or stem/); }
  });
  it('the help names the flags', () => { const h = run(['--help']).stdout; expect(h).toContain('--per-document <n> [--dedupe stem|document]'); });
});
