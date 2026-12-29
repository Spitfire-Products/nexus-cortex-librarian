// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.15.1 `exclude` on the command line and the MCP tools (inline and in the search worker), and: naming a file this reader is shown nothing of answers exactly as naming a file that does not exist.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarian } from '../../src/api.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { ANNEX, makeWorld, Q, SHOP, type World } from './world.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SECRET = 'hidden/Plan.md'; const NOTHING = 'hidden/Nothing.md';
let w: World; let h: World; let cli: string; let workerFile: string; const closers: Array<() => Promise<void>> = [];
beforeAll(async () => {
  w = makeWorld({ shop: SHOP, annex: ANNEX });
  // `shop` with one file the policy blocks, and `vault`, a library marked sensitive: an agent is shown nothing of either
  h = makeWorld({ shop: { ...SHOP, [SECRET]: '# Plan\n\nThe torque wrench calibration interval of the zqpd routine, the hidden sheet (MARKSECRET).\n' }, vault: { 'Vault.md': '# Vault\n\nThe torque wrench calibration interval of the zqpd routine, kept in the vault (MARKVAULT).\n' } });
  h.cfg.corpora = h.cfg.corpora.map((c) => (c.id === 'vault' ? { ...c, sensitive: true } : c)); h.write();
  fs.writeFileSync(path.join(h.home, '.cortex', 'redaction.policy.json'), JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, labels: [{ name: 'hidden-folder', class: 'sensitive', match: { folder: 'hidden' }, action: 'block' }] }));
  cli = path.join(w.tmp, 'cli.mjs'); workerFile = path.join(w.tmp, 'searchWorker.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/searchWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60_000);
afterEach(async () => { for (const c of closers.splice(0)) await c(); });
afterAll(() => { w.cleanup(); h.cleanup(); });
const run = (x: World, args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: x.tmp, env: { HOME: x.home, PATH: process.env.PATH ?? '', SGREP: path.join(x.tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' }, encoding: 'utf8', timeout: 30000 });
type Out = { hits: Array<{ rel: string; corpus: string }>; sources?: Array<{ rel: string }>; excludedUnknown?: string[] };
const json = (x: World, args: string[]): Out => { const r = run(x, args); expect(r.status, r.stderr).toBe(0); return JSON.parse(r.stdout) as Out; };
const connect = async (x: World, worker: string | null = null) => {
  const [a, b] = InMemoryTransport.createLinkedPair(); const s = createLibrarianMCP(undefined, { env: worker ? { ...x.env, LIBRARIAN_NO_WORKER: '' } as NodeJS.ProcessEnv : x.env, workerFile: worker }); const c = new Client({ name: 't', version: '0' });
  await Promise.all([s.connect(a), c.connect(b)]); closers.push(async () => { await c.close(); await s.close(); }); return c;
};
const call = async (c: Client, name: string, args: Record<string, unknown>): Promise<string> => ((await c.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text;

describe('the command line', () => {
  it('search: --exclude repeats, an id names one library, and the output lists no file left out', () => {
    const o = json(w, ['search', Q, '-k', '20', '--exclude', 'shop:Manual.md', '--exclude', 'Extra.md', '--json']);
    expect(o.hits.some((x) => (x.corpus === 'shop' && x.rel === 'Manual.md') || x.rel === 'Extra.md')).toBe(false); expect(o.hits.some((x) => x.corpus === 'annex' && x.rel === 'Manual.md')).toBe(true); expect(o.excludedUnknown).toBeUndefined();
  });
  it('search text: names that match nothing are said in one line', () => {
    const r = run(w, ['search', Q, '--exclude', 'gone.md', '--exclude', 'gone.md', '--exclude', 'Short.md']); expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.match(/Excluded names that match no file: gone\.md\./g)).toHaveLength(1); expect(r.stdout).not.toContain('Short.md');
  });
  it('ask: --exclude-from reads one path per line', () => {
    const f = path.join(w.tmp, 'superseded.txt'); fs.writeFileSync(f, '\uFEFFManual.md\r\n\r\nOther.md\nnone.md\n');
    const o = json(w, ['ask', Q, '-k', '20', '--exclude-from', f, '--json']); expect(o.sources!.length).toBeGreaterThan(0);
    expect([...o.sources!, ...o.hits].some((x) => x.rel === 'Manual.md' || x.rel === 'Other.md')).toBe(false); expect(o.excludedUnknown).toEqual(['none.md']);
    const t = run(w, ['ask', Q, '--exclude-from', f]); expect(t.status, t.stderr).toBe(0); expect(t.stdout).not.toMatch(/MARKMANUAL|MARKOTHER/);
  });
  it('a value that cannot be read ends the command; it is never ignored', () => {
    expect(run(w, ['search', Q, '--exclude']).status).toBe(2); expect(run(w, ['search', Q, '--exclude=Manual.md']).status).toBe(2); expect(run(w, ['ask', Q, '--exclude-from', path.join(w.tmp, 'no-such-file')]).status).toBe(3);
    const many = path.join(w.tmp, 'many.txt'); fs.writeFileSync(many, Array.from({ length: 501 }, (_, i) => `f${i}.md`).join('\n')); expect(run(w, ['search', Q, '--exclude-from', many]).status).toBe(2);
  });
});

describe('the MCP tools', () => {
  it('corpus_search takes an exclude array', async () => {
    const c = await connect(w); const o = JSON.parse(await call(c, 'corpus_search', { query: Q, k: 20, cwd: w.tmp, exclude: ['Manual.md', 'gone.md'] })) as { hits: Array<{ file: string }>; excludedUnknown: string[] };
    expect(o.hits.length).toBeGreaterThan(0); expect(o.hits.some((x) => x.file === 'Manual.md')).toBe(false); expect(o.excludedUnknown).toEqual(['gone.md']);
  });
  it('corpus_answer takes it too', async () => {
    const c = await connect(w); const t = await call(c, 'corpus_answer', { query: Q, k: 20, cwd: w.tmp, exclude: ['Manual.md', 'gone.md'] });
    expect(t).not.toMatch(/MARKMANUAL|MARKANNEX|Manual\.md/); expect(t).toContain('[1]'); expect(t.match(/Excluded names that match no file: gone\.md\./g)).toHaveLength(1);
  });
  it('the search worker gets the list', async () => {
    const c = await connect(w, workerFile); const o = JSON.parse(await call(c, 'corpus_search', { query: Q, k: 20, cwd: w.tmp, exclude: ['Manual.md'] })) as { hits: Array<{ file: string }> };
    expect(o.hits.length).toBeGreaterThan(0); expect(o.hits.some((x) => x.file === 'Manual.md')).toBe(false);
  });
  it('the two tools refuse more than 500 names', async () => {
    const c = await connect(w); const exclude = Array.from({ length: 501 }, (_, i) => `f${i}.md`);
    for (const name of ['corpus_search', 'corpus_answer']) { const r = await c.callTool({ name, arguments: { query: Q, cwd: w.tmp, exclude } }).then((x) => x as { isError?: boolean }, () => ({ isError: true })); expect(r.isError).toBe(true); }
  });
});

describe('a file the reader is shown nothing of answers as a file that is not there', () => {
  it('the two files are in the index, and only an agent is shown nothing of them', async () => {
    const own = JSON.stringify(await createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp }).search(Q, { k: 20 })); expect(own).toContain('MARKSECRET'); expect(own).toContain('MARKVAULT');
    const told = JSON.stringify(await createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp, reader: { point: 'agent' } }).search(Q, { k: 20 })); expect(told).not.toMatch(/MARKSECRET|MARKVAULT|Plan\.md|Vault\.md/);
  });
  /** the two results, with the name itself (the only thing the caller typed) made the same */
  const same = (a: unknown, b: unknown, hidden: string, unknown: string): void => { const s = (v: unknown, n: string): string => JSON.stringify(v).split(n).join('NAME'); expect(s(a, hidden)).toEqual(s(b, unknown)); expect(JSON.stringify(a)).toContain(hidden); expect(JSON.stringify(a)).not.toMatch(/MARKSECRET|MARKVAULT/); };
  const agent = () => createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp, reader: { point: 'agent' } });
  const pairs: Array<[string, string, string]> = [['a blocked file', SECRET, NOTHING], ['a file of a sensitive library', 'vault:Vault.md', 'vault:Nothing.md']];
  it.each(pairs)('search: %s', async (_t, hidden, unknown) => {
    const lib = agent(); const plain = await lib.search(Q, { k: 20 }); expect(plain.redaction?.blocked).toBeGreaterThan(0);
    same(await lib.search(Q, { k: 20, exclude: [hidden] }), await lib.search(Q, { k: 20, exclude: [unknown] }), hidden, unknown);
  });
  it.each(pairs)('answer: %s', async (_t, hidden, unknown) => { const lib = agent(); same(await lib.answer(Q, { k: 20, exclude: [hidden] }), await lib.answer(Q, { k: 20, exclude: [unknown] }), hidden, unknown); });
  it.each(pairs)('MCP and command line: %s', async (_t, hidden, unknown) => {
    const c = await connect(h);
    for (const name of ['corpus_search', 'corpus_answer']) same(await call(c, name, { query: Q, k: 20, cwd: h.tmp, exclude: [hidden] }), await call(c, name, { query: Q, k: 20, cwd: h.tmp, exclude: [unknown] }), hidden, unknown);
    same(json(h, ['search', Q, '-k', '20', '--reader', 'agent', '--exclude', hidden, '--json']), json(h, ['search', Q, '-k', '20', '--reader', 'agent', '--exclude', unknown, '--json']), hidden, unknown);
  });
  it('a reader who IS shown the file can leave it out, and it is not reported', async () => {
    const lib = createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp }); const r = await lib.search(Q, { k: 20, exclude: [SECRET, 'vault:Vault.md'] });
    expect(r.excludedUnknown).toBeUndefined(); expect(JSON.stringify(r)).not.toMatch(/MARKSECRET|MARKVAULT/);
  });
});
