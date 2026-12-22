// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.3: `ask --per-document n` / `ask --dedupe mode` are honoured by the search that feeds the answer, as on `search` (before, `ask` accepted and ignored them). The same small invented library as the perDocument tests.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { addKey } from '../../src/http/keys.js';
import { createHttpServer } from '../../src/http/server.js';
import { makePerDocWorld, PDQ, type PerDocWorld } from './perDocWorld.js';

type Out = { hits: Array<{ rel: string; docKey?: string; alsoIn?: string[]; start: number }>; sources: Array<{ rel: string; start: number }> };
let w: PerDocWorld; let cli: string; let home: string;
const config = (extra: Record<string, unknown> = {}): void => fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: w.store, corpora: w.cfg.corpora, ...extra }));
beforeAll(async () => {
  w = makePerDocWorld(); cli = path.join(w.tmp, 'cli.mjs'); home = path.join(w.tmp, 'home'); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); config();
  await esbuild.build({ entryPoints: [path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
}, 60_000);
afterAll(() => w.cleanup());
const run = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: w.dir, env: { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(w.tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' }, encoding: 'utf8', timeout: 30000 });
const json = (args: string[]): Out => { const r = run(args); expect(r.status, r.stderr).toBe(0); return JSON.parse(r.stdout) as Out; };
const rels = (o: Out): string[] => o.hits.map((h) => h.rel);

describe('the command line: ask takes --per-document and --dedupe', () => {
  it('--per-document 1: the passages and sources of the answer are one per document, the same as search gives', () => {
    const a = json(['ask', PDQ, '-k', '6', '--per-document', '1', '--json']); const s = json(['search', PDQ, '-k', '6', '--per-document', '1', '--json']);
    expect(new Set(rels(a)).size).toBe(a.hits.length); expect(a.hits.map((h) => `${h.rel}:${h.start}`)).toEqual(s.hits.map((h) => `${h.rel}:${h.start}`));
    expect(a.hits.every((h) => h.docKey === h.rel)).toBe(true); expect(a.sources.map((x) => `${x.rel}:${x.start}`)).toEqual(a.hits.map((h) => `${h.rel}:${h.start}`));
  }, 60_000);
  it('--dedupe stem folds the twin copy; --per-document 2 keeps two', () => {
    const a = json(['ask', PDQ, '-k', '20', '--dedupe', 'stem', '--per-document', '2', '--json']);
    expect(new Set(rels(a).filter((r) => /^Manual\./.test(r))).size).toBe(1); expect(a.hits.some((h) => h.alsoIn?.length)).toBe(true);
    expect(Math.max(...Object.values(rels(a).reduce<Record<string, number>>((m, r) => ({ ...m, [r]: (m[r] ?? 0) + 1 }), {})))).toBe(2);
    const t = run(['ask', PDQ, '--dedupe', 'document']); expect(t.status, t.stderr).toBe(0); expect((t.stdout.match(/^\[\d+\] Manual\.md/gm) ?? []).length).toBe(1);
  }, 60_000);
  it('without -k the configured number of answer passages is used, and the list is still one per document', () => {
    config({ answer: { passages: 3 } });
    try { const a = json(['ask', PDQ, '--per-document', '1', '--json']); expect(a.hits).toHaveLength(3); expect(new Set(rels(a)).size).toBe(3); }
    finally { config(); }
  }, 60_000);
  it('without the flags nothing changes; a bad value is usage', () => {
    const a = json(['ask', PDQ, '-k', '6', '--json']); expect(a.hits.every((h) => !('docKey' in h))).toBe(true); expect(new Set(rels(a)).size).toBeLessThan(a.hits.length);
    expect(run(['ask', PDQ, '--per-document', '0']).status).toBe(2);
  }, 60_000);
});

describe('the HTTP answer route takes the same options (it did before 0.13.3 too)', () => {
  it('POST /v1/search with answer and perDocument 1: one passage per document, and the sources are those passages', async () => {
    const keysFile = path.join(w.tmp, 'keys', 'keys.json'); const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: { ...w.env, HOME: home }, config: w.cfg, keysFile, log: () => undefined });
    const at = await srv.listen();
    try {
      const key = addKey(keysFile, { libraries: ['shop'] }).key;
      const ask = async (extra: Record<string, unknown>): Promise<{ hits: Array<{ rel: string }>; answer: { sources: Array<{ rel: string }> } }> => { const r = await fetch(`http://127.0.0.1:${at.port}/v1/search`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: PDQ, answer: true, k: 6, ...extra }) }); expect(r.status).toBe(200); return await r.json() as never; };
      const one = await ask({ perDocument: 1 }); expect(new Set(one.hits.map((h) => h.rel)).size).toBe(one.hits.length); expect(one.answer.sources.map((s) => s.rel)).toEqual(one.hits.map((h) => h.rel));
      const plain = await ask({}); expect(new Set(plain.hits.map((h) => h.rel)).size).toBeLessThan(plain.hits.length);
    } finally { await srv.close(); }
  }, 60_000);
});
