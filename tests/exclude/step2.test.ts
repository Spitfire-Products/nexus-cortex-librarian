// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.15.1 `exclude`, three points: a name of which the reader is shown no passage answers byte for byte as a name of no file (facade, command line, MCP, HTTP); the semantic and rerank legs fill their pool from what
// remains after many passages are left out; `--exclude-from` trims lines and skips empty and '#' lines. Invented documents, temporary folders, fake servers on 127.0.0.1 and a fake sgrep script.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarian, type Librarian, type SearchResult } from '../../src/api.js';
import { addKey } from '../../src/http/keys.js';
import { createHttpServer, type LibrarianHttpServer } from '../../src/http/server.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { resetNeuralHealth } from '../../src/neural.js';
import { resetCaches } from '../../src/store.js';
import { FakeEmbeddingServer } from '../embedding/fakeEmbeddingServer.js';
import { FakeRerankServer } from '../rerank/fakeRerankServer.js';
import { makeWorld, Q, SHOP, type World } from './world.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const embed = new FakeEmbeddingServer(); const rerank = new FakeRerankServer(); const worlds: World[] = [];
let h: World; let cli: string; let srv: LibrarianHttpServer; let base: string; let key: string; let mcp: Client; const closers: Array<() => Promise<void>> = [];

/** a valid one-page PDF with no text layer (what a scan looks like) */
const scanPdf = (): string => {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] >>']; let out = '%PDF-1.4\n'; const at: number[] = [];
  objects.forEach((b, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; }); const xref = out.length;
  return out + 'xref\n0 4\n0000000000 65535 f \n' + at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
};
/** six kinds of thing an agent is shown nothing of: [what, the hidden name, a name of no file] */
const HIDDEN: Array<[string, string, string]> = [
  ['a scanned PDF', 'hidden/scan.pdf', 'hidden/zzzz.pdf'],
  ['a Word file that cannot be read', 'shop:hidden/broken.docx', 'shop:hidden/zzzzzz.docx'],
  ['an empty file', 'hidden/empty.md', 'hidden/zzzzz.md'],
  ['a file with front matter only', 'hidden/front.md', 'hidden/zzzzz.md'],
  ['a file not read yet', 'hidden/later.csv', 'hidden/zzzzz.csv'],
  ['a hidden file with passages, and a file of a sensitive library', 'vault:Vault.md|hidden/Plan.md', 'vault:Nothi.md|hidden/Zzzz.md'],
];

beforeAll(async () => {
  await embed.start(); await rerank.start();
  h = makeWorld({ shop: { ...SHOP, 'hidden/Plan.md': '# Plan\n\nThe torque wrench calibration interval of the zqpd routine, the hidden sheet (MARKSECRET).\n', 'hidden/empty.md': '', 'hidden/front.md': '---\ntitle: torque wrench\n---\n', 'hidden/scan.pdf': scanPdf(), 'hidden/broken.docx': 'not a zip' }, vault: { 'Vault.md': '# Vault\n\nThe torque wrench calibration interval of the zqpd routine, kept in the vault (MARKVAULT).\n' } });
  h.cfg.corpora = h.cfg.corpora.map((c) => ({ ...c, extensions: ['.md', '.txt', '.pdf', '.docx', '.csv'], ...(c.id === 'vault' ? { sensitive: true } : {}) })); h.write();
  fs.writeFileSync(path.join(h.home, '.cortex', 'redaction.policy.json'), JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, labels: [{ name: 'hidden-folder', class: 'sensitive', match: { folder: 'hidden' }, action: 'block' }] }));
  const lib = createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp }); await lib.refresh('shop');
  fs.writeFileSync(path.join(h.dirs.shop!, 'hidden', 'later.csv'), 'part,note\ngauge,torque wrench calibration interval zqpd MARKLATER\n');
  cli = path.join(h.tmp, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); const s = createLibrarianMCP(undefined, { env: h.env, workerFile: null }); mcp = new Client({ name: 't', version: '0' });
  await Promise.all([s.connect(a), mcp.connect(b)]); closers.push(async () => { await mcp.close(); await s.close(); });
  const keys = path.join(h.tmp, 'keys.json'); srv = createHttpServer({ host: '127.0.0.1', port: 0, env: h.env, cwd: h.tmp, config: h.cfg, keysFile: keys, log: () => undefined });
  base = `http://127.0.0.1:${(await srv.listen()).port}`; key = addKey(keys, { libraries: ['shop'] }).key;   // (this key does not read `vault`)
}, 120_000);
afterAll(async () => { for (const c of closers) await c(); await srv.close(); await embed.stop(); await rerank.stop(); for (const w of worlds) w.cleanup(); h.cleanup(); resetCaches(); resetNeuralHealth(); });

const run = (args: string[]): string => { const r = spawnSync(process.execPath, [cli, ...args], { cwd: h.tmp, env: { HOME: h.home, PATH: process.env.PATH ?? '', SGREP: path.join(h.tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' }, encoding: 'utf8', timeout: 30000 }); return `exit ${r.status}\n${r.stdout}\n${r.stderr}`; };
const tool = async (name: string, exclude: string[]): Promise<string> => ((await mcp.callTool({ name, arguments: { query: Q, k: 20, cwd: h.tmp, exclude } })) as { content: Array<{ text: string }> }).content[0]!.text;
const post = async (route: string, exclude: string[]): Promise<string> => {
  const r = await fetch(base + route, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: Q, k: 20, exclude }) });
  return `${r.status} ${(await r.text()).replace(/"(took|open|token)":("[^"]*"|\{[^{}]*\}|[\d.]+)/g, '"$1":0')}`;   // (the time taken and the one-use tokens differ between any two requests)
};
const agent = () => createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp, reader: { point: 'agent' } });
const FACES: Record<string, (exclude: string[]) => Promise<string[]>> = {
  facade: async (x) => [JSON.stringify(await agent().search(Q, { k: 20, exclude: x })), JSON.stringify(await agent().answer(Q, { k: 20, exclude: x }))],
  'command line': async (x) => { const flags = x.flatMap((n) => ['--exclude', n]); return [run(['search', Q, '-k', '20', '--reader', 'agent', '--json', ...flags]), run(['search', Q, '--reader', 'agent', ...flags]), run(['ask', Q, '--reader', 'agent', ...flags])]; },
  MCP: async (x) => [await tool('corpus_search', x), await tool('corpus_answer', x)],
  HTTP: async (x) => [await post('/v1/search', x), await post('/v1/answer', x)],
};

describe('a name of which the reader is shown no passage answers as a name of no file', () => {
  it('the files are what the cases say: listed, without passages, one not read yet', async () => {
    const lib = createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp }); const rows = await lib.documents('shop'); const of = (rel: string) => rows.find((r) => r.rel === rel);
    for (const rel of ['hidden/scan.pdf', 'hidden/broken.docx', 'hidden/empty.md', 'hidden/front.md', 'hidden/later.csv']) expect(of(rel), rel).toBeDefined();
    expect(of('hidden/later.csv')!.extraction).toBe('pending'); expect(of('hidden/broken.docx')!.extraction).not.toBe('ok');
    const all = await lib.search(Q, { k: 20 }); expect(JSON.stringify(all)).toMatch(/MARKSECRET/); expect(all.hits.some((x) => /scan|broken|empty|front|later/.test(x.rel))).toBe(false);
  });
  const cases = HIDDEN.flatMap(([what, hidden, none]) => Object.keys(FACES).map((face) => ({ what, face, hidden, none })));
  it.each(cases)('$what, $face', async ({ face, hidden, none }) => {
    const names = hidden.split('|'); const others = none.split('|'); const same = (s: string, list: string[]): string => list.reduce((t, n, i) => t.split(n).join(`NAME${i}`), s);
    const a = await FACES[face]!(names); const b = await FACES[face]!(others);
    expect(a.map((s) => same(s, names))).toEqual(b.map((s) => same(s, others)));
    for (const s of a) { for (const n of names) expect(s).toContain(n); expect(s).not.toMatch(/MARKSECRET|MARKVAULT|MARKLATER/); }   // (each name is said to match nothing)
  }, 60_000);
  it('the calling program is told the same of a file that has no passage, and nothing of one that has', async () => {
    const lib = createLibrarian({ config: h.cfg, env: h.env, cwd: h.tmp }); const names = ['hidden/scan.pdf', 'Short.md', 'hidden/empty.md', 'hidden/Plan.md', 'gone.md'];
    expect((await lib.search(Q, { k: 20, exclude: names })).excludedUnknown).toEqual(['hidden/scan.pdf', 'hidden/empty.md', 'gone.md']);
  });
});

// ---- many passages left out ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
const QUERY = 'staff muster siren';
const OLD = (n: number): string => '# Old\n\n' + Array.from({ length: n }, (_, i) => `## S${i}\nstaff muster siren step ${i}.\n\n`).join('');
const KEPT = { 'Meaning.md': '# Assembly\n\nEmployees gather when alarms sound.\n', 'Other.md': '# Other\n\nThe muster siren is tested by staff on Monday.\n' };
/** A fake sgrep that honors `-n`: one ranked list (every passage of Old.md first, `per` rows each, then Meaning.md, then Other.md), cut to the files that are in the folder. Each `-n` is written to a log. */
const fakeSgrep = (w: World, n: number, per: number): { bin: string; log: string } => {
  const bin = path.join(w.tmp, 'sgrep'); const log = path.join(w.tmp, 'sgrep.log'); const data = path.join(w.tmp, 'rows.json');
  const row = (p: string, start: number, end: number, semantic: number) => ({ path: p, start, end, scores: { semantic } });
  fs.writeFileSync(data, JSON.stringify([...Array.from({ length: n * per }, (_, i) => { const s = Math.floor(i / per); return row('Old.md', 3 + 3 * s + (i % per === 2 ? 1 : 0), 3 + 3 * s + (i % per ? 1 : 0), 0.99 - i * 1e-5); }), row('Meaning.md', 1, 3, 0.8), row('Other.md', 1, 3, 0.7)]));
  fs.writeFileSync(bin, `#!${process.execPath}\nconst fs = require('fs'), path = require('path'); const a = process.argv.slice(2); const k = Number(a[a.indexOf('-n') + 1]); const root = a[a.length - 1];\nfs.appendFileSync(${JSON.stringify(log)}, k + '\\n');\nprocess.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(${JSON.stringify(data)}, 'utf8')).filter((r) => fs.existsSync(path.join(root, r.path))).slice(0, k)));\n`);
  fs.chmodSync(bin, 0o755); return { bin, log };
};
type Mode = 'lexical' | 'embedder' | 'rerank' | 'sgrep' | 'sgrep and embedder';
const settings = (mode: Mode): Record<string, unknown> => ({
  ...(mode === 'embedder' || mode === 'sgrep and embedder' ? { embedding: { baseUrl: embed.baseUrl, model: 'fake-a', apiKeyEnv: 'FAKE_EMBED_KEY' } } : {}),
  ...(mode === 'sgrep and embedder' ? { semantic: { engine: 'both' } } : {}),
  ...(mode === 'rerank' ? { rerank: { provider: 'cohere-compatible', baseUrl: rerank.baseUrl, model: 'fake-rr', apiKeyEnv: 'RERANK_KEY' } } : {}),
});
const open = async (mode: Mode, files: Record<string, string>, n: number, per: number): Promise<{ lib: Librarian; log: string; chunks: number }> => {
  const w = makeWorld({ shop: files }, settings(mode)); worlds.push(w); if (mode !== 'lexical') w.cfg.corpora = w.cfg.corpora.map(({ semantic: _s, ...c }) => c);
  const { bin, log } = fakeSgrep(w, n, per); const withSgrep = mode === 'sgrep' || mode === 'rerank' || mode === 'sgrep and embedder';
  const lib = createLibrarian({ config: w.cfg, env: { ...w.env, ...(withSgrep ? { SGREP: bin } : {}) }, cwd: w.tmp }); const { chunks } = await lib.refresh('shop');
  if (mode === 'embedder' || mode === 'sgrep and embedder') expect((await lib.embed('shop')).state).toBe('embedded');
  return { lib, log, chunks };
};
const rows = (r: SearchResult) => r.hits.map((x) => ({ rel: x.rel, start: x.start, score: x.score, via: x.via, rerankScore: x.rerankScore }));
const asked = (log: string): number[] => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(Number) : []);

describe('the pool is filled from what remains', () => {
  const cases = [100, 400, 700].flatMap((n) => (['lexical', 'embedder', 'rerank', 'sgrep', 'sgrep and embedder'] as const).map((mode) => ({ n, mode, per: 1 }))).concat([{ n: 700, mode: 'sgrep', per: 3 }]);
  it.each(cases)('$n passages left out, $mode leg, $per row(s) a passage', async ({ n, mode, per }) => {
    const full = await open(mode, { ...KEPT, 'Old.md': OLD(n) }, n, per); const never = await open(mode, KEPT, n, per); expect(full.chunks - never.chunks).toBe(n);
    const o = { k: 6, ...(mode === 'lexical' ? { lexical: true } : {}) };
    const got = await full.lib.search(QUERY, { ...o, exclude: ['Old.md'] }); const runs = asked(full.log); const want = await never.lib.search(QUERY, o);
    expect(rows(got)).toEqual(rows(want)); expect(got.note).toEqual(want.note); expect(got.hits.map((x) => x.rel)).toContain('Other.md');
    if (mode !== 'lexical') expect(got.hits.find((x) => x.rel === 'Meaning.md')?.via).toContain('semantic');
    if (mode === 'rerank') expect(got.rerank?.state).toBe('ok');
    expect(runs.length).toBeLessThanOrEqual(5); if (mode === 'sgrep' || mode === 'rerank') expect(runs.length).toBeGreaterThan(0);
  }, 120_000);
  it('without exclude sgrep is asked once, for what it was asked for before', async () => {
    const full = await open('sgrep', { ...KEPT, 'Old.md': OLD(100) }, 100, 1); await full.lib.search(QUERY, { k: 6 }); expect(asked(full.log)).toEqual([40]);
  });
});

describe('--exclude-from', () => {
  it('trims each line and skips empty lines and lines starting with #', () => {
    const f = path.join(h.tmp, 'list.txt'); fs.writeFileSync(f, '\uFEFF# superseded\r\n  Manual.md  \r\n\n   \n\t# Short.md\n\tOther.md\t\nnone.md \n#Short.md\n');
    const out = run(['search', Q, '-k', '20', '--exclude-from', f, '--json']); const o = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)) as { hits: Array<{ rel: string }>; excludedUnknown: string[] };
    expect(o.excludedUnknown).toEqual(['none.md']); expect(o.hits.some((x) => x.rel === 'Manual.md' || x.rel === 'Other.md')).toBe(false); expect(o.hits.some((x) => x.rel === 'Short.md')).toBe(true);
  });
});
