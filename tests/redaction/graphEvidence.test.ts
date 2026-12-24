// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE GRAPH'S EXCERPTS are guarded as part of the passage they were cut from: an evidence line `| DOC-1001 | xyz |` means nothing on its own and everything under its table's header row. Seven columns, tables of 3, 10
// and 200 rows, a long row whose evidence is cut, and a list under a labelled lead-in, through every face. All values are invented and made at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { redactionOffForTests } from '../../src/redaction.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let seed = 11;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const LOW = 'abcdefghjkmnpqrstuvwxyz'; const DIG = '0123456789';
const COLUMNS: Array<{ head: string; tier: 'sure' | 'code' | 'personal'; make: () => string }> = [
  { head: 'Password', tier: 'sure', make: () => 'Vq7#' + chars(8, LOW) + 'Kx' },
  { head: 'Wi-Fi key', tier: 'sure', make: () => 'Wk8!' + chars(8, LOW) + 'Tz' },
  { head: 'API key', tier: 'sure', make: () => 'q7' + chars(26, LOW + DIG) },
  { head: 'Door code', tier: 'code', make: () => '8' + chars(5, DIG) },
  { head: 'Phone', tier: 'personal', make: () => `(${'7' + chars(2, DIG)}) ${chars(3, DIG)}-${chars(4, DIG)}` },
  { head: 'Home address', tier: 'personal', make: () => `31 ${'Q' + chars(8, LOW)} Close` },
  { head: 'Date of birth', tier: 'personal', make: () => `${10 + rand(18)}/1${rand(2)}/19${50 + rand(45)}` },
];
type Values = Record<string, string[]>;
function register(rows: number): { docs: Record<string, string>; values: Values } {
  const docs: Record<string, string> = {}; const values: Values = {};
  COLUMNS.forEach((c, k) => {
    const list = Array.from({ length: rows }, c.make); values[c.head] = list;
    docs[`t${k}.md`] = `# Register ${k}\n\n## Entries\n\n| Document | ${c.head} |\n|---|---|\n${list.map((v, i) => `| DOC-${(k + 1) * 1000 + i + 1} | ${v} |`).join('\n')}\n`;
  });
  return { docs, values };
}

let tmp: string; let cli: string; let n = 0;
interface World { home: string; env: NodeJS.ProcessEnv }
function world(docs: Record<string, string>): World {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), text);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), graph: {}, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir], semantic: false }] }));
  return { home, env: { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } };
}
const run = (w: World, args: string[], env: Record<string, string> = {}): Promise<{ status: number | null; out: string; err: string }> => new Promise((resolve) => {
  const p = spawn(process.execPath, [cli, ...args], { cwd: w.home, env: { ...w.env, ...env } });
  let out = ''; let err = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err += c; }); p.on('close', (status) => resolve({ status, out, err }));
});
async function mcp(w: World, calls: Array<[string, Record<string, unknown>]>): Promise<Record<string, string>> {
  const [a, b] = InMemoryTransport.createLinkedPair(); const m = createLibrarianMCP(undefined, { env: w.env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
  const cwd = process.cwd(); process.chdir(w.home);
  try {
    await Promise.all([m.connect(a), client.connect(b)]);
    const out: Record<string, string> = {};
    for (const [name, args] of calls) out[name] = (out[name] ?? '') + ((await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text;
    await client.close(); await m.close(); return out;
  } finally { process.chdir(cwd); }
}
async function served(w: World, q: string[], documents: string[]): Promise<string> {
  const keys = path.join(w.home, `keys${++n}.json`); const key = addKey(keys, { libraries: ['handbook'] }).key;
  const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: w.env, cwd: w.home, keysFile: keys, log: () => undefined });
  const at = await srv.listen(); const get = async (g: string): Promise<string> => (await fetch(`http://127.0.0.1:${at.port}${g}`, { headers: { authorization: `Bearer ${key}` } })).text();
  let out = ''; const ids = new Set<string>();
  for (const x of q) { const r = await get(`/v1/search?q=${encodeURIComponent(x)}&k=10`); out += r; for (const node of (JSON.parse(r) as { graph?: { nodes: Array<{ id: string }> } }).graph?.nodes ?? []) ids.add(node.id); }
  for (const id of [...ids].slice(0, 12)) out += await get(`/v1/entity/${encodeURIComponent(id)}`);
  void documents; await srv.close(); return out;
}

/** Every face's text for one library: the MCP tools, the agent's command line, HTTP with no role and with the role the policy grants, and a person's command line. */
async function faces(w: World, names: string[], queries: string[], documents: string[]): Promise<Record<string, string>> {
  const m = await mcp(w, [...queries.map((q) => ['corpus_search', { query: q, k: 10 }] as [string, Record<string, unknown>]), ...names.map((name) => ['corpus_entity', { name }] as [string, Record<string, unknown>]), ...documents.map((d) => ['corpus_related', { document: d }] as [string, Record<string, unknown>])]);
  const commands = [...queries.map((q) => ['search', q, '--json', '-k', '10']), ...queries.slice(0, 2).map((q) => ['search', q, '-k', '10']), ...names.slice(0, 4).flatMap((x) => [['entity', x, '--json'], ['entity', x]]), ...documents.slice(0, 7).map((d) => ['related', d, '--json'])];
  let agent = ''; let person = '';
  for (const c of commands) { const a = await run(w, c, { CORTEX_TOOL_PARENT_DEPTH: '1' }); const p = await run(w, c); expect(a.status, a.err).toBe(0); expect(p.status, p.err).toBe(0); agent += a.out + a.err; person += p.out + p.err; }
  const policy = path.join(w.home, '.cortex', 'redaction.policy.json');
  const noRole = await served(w, queries, documents);
  fs.writeFileSync(policy, JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, roles: { serve: ['secret.code'] } }));
  const withRole = await served(w, queries, documents); fs.rmSync(policy);
  return { 'MCP corpus_search': m['corpus_search']!, 'MCP corpus_entity': m['corpus_entity']!, 'MCP corpus_related': m['corpus_related']!, 'agent command line': agent, 'HTTP no role': noRole, 'HTTP role serve': withRole, person };
}
const seen = (text: string, values: string[]): number => values.filter((v) => text.includes(v)).length;
const mayBeSeen = (face: string, tier: 'sure' | 'code' | 'personal'): boolean => (face === 'person' ? tier !== 'sure' : face === 'HTTP role serve' && tier === 'code');

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-graphev-'));
  cli = path.join(tmp, 'cli.mjs');
  await esbuild.build({ bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', absWorkingDir: pkg, banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' }, entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli });
}, 120000);
afterAll(() => { redactionOffForTests(false); fs.rmSync(tmp, { recursive: true, force: true }); });

describe.each([3, 10, 200])('a register of %i rows per column', (rows) => {
  it('no face shows what its reader may not see; a person sees codes and personal details and no password or key', async () => {
    const { docs, values } = register(rows); const w = world(docs); const index = await run(w, ['index']); expect(index.status, index.err).toBe(0); expect(index.out).toMatch(/entity graph/);
    const names = COLUMNS.flatMap((_c, k) => [`DOC-${(k + 1) * 1000 + 1}`]).concat(COLUMNS.map((_c, k) => `DOC-${(k + 1) * 1000 + rows}`));
    const queries = COLUMNS.map((_c, k) => `DOC-${(k + 1) * 1000 + 1}`); const documents = COLUMNS.map((_c, k) => `t${k}.md`);
    const out = await faces(w, names, queries, documents);
    for (const [face, text] of Object.entries(out)) expect(text, face).toContain('"evidence"');
    const table: string[] = [];
    for (const c of COLUMNS) {
      const counts = Object.entries(out).map(([face, text]) => { const k = seen(text, values[c.head]!); if (!mayBeSeen(face, c.tier)) expect(k, `${c.head} over ${face}`).toBe(0); else expect(k, `${c.head} over ${face}`).toBeGreaterThan(0); return `${face} ${k}`; });
      table.push(`${c.head}: ${counts.join(' | ')}`);
    }
    console.log(`[graph] ${rows} rows, values seen per column and face:\n[graph]   ${table.join('\n[graph]   ')}`);
  }, 240000);
});

describe('the dark control', () => {
  it('with the guard off the evidence lines carry the values', async () => {
    const { docs, values } = register(3); const w = world(docs); expect((await run(w, ['index'])).status).toBe(0);
    redactionOffForTests(true);
    const m = await mcp(w, COLUMNS.map((_c, k) => ['corpus_entity', { name: `DOC-${(k + 1) * 1000 + 1}` }] as [string, Record<string, unknown>]));
    redactionOffForTests(false);
    for (const c of COLUMNS) expect((m['corpus_entity']!.match(/"evidence": "[^"]*"/g) ?? []).some((e) => values[c.head]!.some((v) => e.includes(v))), c.head).toBe(true);
  }, 60000);
});

describe('a graph older than its documents', () => {
  it('an evidence line that no stored passage holds any more is withheld, from a person too', async () => {
    const { docs, values } = register(3); const w = world(docs); expect((await run(w, ['index'])).status).toBe(0);
    const config = path.join(w.home, '.cortex', 'corpora.json'); const withGraph = fs.readFileSync(config, 'utf8');
    for (const name of Object.keys(docs)) fs.writeFileSync(path.join(w.home, 'docs', name), '# Register\n\n## Entries\n\nDOC-1001 and DOC-1002 were moved to the vault. DOC-2001 follows DOC-4001.\n');
    fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(withGraph), graph: undefined })); expect((await run(w, ['index'])).status).toBe(0); fs.writeFileSync(config, withGraph);
    let out = '';
    for (const c of [['related', 't0.md', '--json'], ['entity', 'DOC-1001', '--json'], ['related', 't0.md'], ['search', 'DOC-1001', '--json']]) { const r = await run(w, c); expect(r.status, r.err).toBe(0); out += r.out; }
    expect(out).toContain('[WITHHELD]');
    for (const c of COLUMNS.filter((x) => x.tier !== 'personal')) expect(seen(out, values[c.head]!), c.head).toBe(0);
    for (const c of COLUMNS) expect(seen(out, values[c.head]!), c.head).toBe(0);
  }, 90000);
});

describe('a long row and a list under a labelled lead-in', () => {
  it('evidence cut at 140 characters, and list items under "Passwords:" and "Door codes:"', async () => {
    const pw = [COLUMNS[0]!.make(), COLUMNS[0]!.make(), COLUMNS[0]!.make(), COLUMNS[0]!.make()]; const code = [COLUMNS[3]!.make(), COLUMNS[3]!.make()];
    const note = 'the panel of the press line that stands behind the second guard rail near the loading door of the north hall ';
    const docs = {
      'long.md': `# Long rows\n\n## Entries\n\n| Document | Password | Note |\n|---|---|---|\n| DOC-7001 | ${pw[0]} | see DOC-7002, ${note.repeat(2)} |\n| DOC-7003 ${note} and DOC-7004 | ${pw[1]} | x |\n`,
      'list.md': `# Lists\n\n## Kiosks\n\nPasswords:\n- DOC-9001 and DOC-9002: ${pw[2]}\n- DOC-9003: ${pw[3]}\n\n## Stores\n\nDoor codes:\n- DOC-9101 and DOC-9102: ${code[0]}\n- DOC-9103: ${code[1]}\n`,
    };
    const w = world(docs); expect((await run(w, ['index'])).status).toBe(0);
    const names = ['DOC-7001', 'DOC-7002', 'DOC-7004', 'DOC-9001', 'DOC-9002', 'DOC-9101', 'DOC-9103']; const queries = ['DOC-7001', 'DOC-9001', 'DOC-9101'];
    const out = await faces(w, names, queries, ['long.md', 'list.md']);
    for (const [face, text] of Object.entries(out)) { expect(seen(text, pw), face).toBe(0); if (!mayBeSeen(face, 'code')) expect(seen(text, code), face).toBe(0); }
    expect(seen(out['person']!, code)).toBe(2);
  }, 120000);
});
