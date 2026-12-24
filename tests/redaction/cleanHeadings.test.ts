// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A HEADING OR A CITATION IS NOT "label: value". A library with NO secret and 30 headings that hold a secret head word in an innocent way: every text and JSON output of the command line, every MCP result and HTTP body is
// byte-identical to what the same code gives with the guard switched off. (A citation such as "Password policy:3-5" is composed by the librarian; it is not a line of a document.)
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
import { guarding, guardHit, redactionOffForTests, redactStrings, type Reader } from '../../src/redaction.js';
import { formatCite, openAt } from '../../src/cite.js';
import type { Hit } from '../../src/retrieve.js';
import { resetCaches } from '../../src/store.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HEADINGS = ['Password policy', 'Password list review', 'Password reset', 'Password management', 'Password rules', 'Password requirements', 'Password expiry', 'Token ring', 'Secret Santa rota', 'Key account list',
  'Credentials check', 'API key rotation procedure', 'PIN layout of connector X4', 'Password manager', 'Password complexity', 'Passwords policy', 'Secret ingredient sheet of the paint', 'Token bucket limits', 'Access code review', 'Door code procedure',
  'Passcode lock settings', 'Passphrase guidance', 'Secrets management', 'API keys policy', 'Credential handling', 'Tokens training', 'PIN code changes', 'Password reset flow', 'Admin password rules', 'Wi-Fi key handover'];
const body = (h: string, i: number): string => `# Guide ${i}\n\n## ${h}\n\nThe shift lead reads this section before the panel is used in hall ${i % 4}.\n\nOwner: the shift lead\nPlace: the north office\n`;
const QUERIES = ['password', 'token secret key', 'credentials pin access code'];

let tmp: string; let home: string; let cli: string; let unguarded: string;
const run = (file: string, args: string[], env: Record<string, string> = {}): Promise<{ status: number | null; out: string; err: string }> => new Promise((resolve) => {
  const p = spawn(process.execPath, [file, ...args], { cwd: home, env: { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1', ...env } });
  let out = ''; let err = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err += c; }); p.on('close', (status) => resolve({ status, out, err }));
});
const banner = { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' };
const common = { bundle: true, platform: 'node' as const, format: 'esm' as const, target: 'node20', logLevel: 'silent' as const, absWorkingDir: pkg, banner };

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-headings-')); home = path.join(tmp, 'home'); const docs = path.join(home, 'docs');
  fs.mkdirSync(docs, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  HEADINGS.forEach((h, i) => fs.writeFileSync(path.join(docs, `h${i}.md`), body(h, i)));
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), graph: {}, corpora: [{ id: 'handbook', title: 'Handbook', paths: [docs], semantic: false }] }));
  cli = path.join(tmp, 'cli.mjs'); unguarded = path.join(tmp, 'unguarded.mjs');
  await esbuild.build({ ...common, entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli });
  const off = path.join(tmp, 'off.mjs'); fs.writeFileSync(off, `import { redactionOffForTests } from ${JSON.stringify(path.join(pkg, 'src/redaction.ts'))};\nredactionOffForTests(true);\n`);
  const entry = path.join(tmp, 'entry.mjs'); fs.writeFileSync(entry, `import ${JSON.stringify(off)};\nimport ${JSON.stringify(path.join(pkg, 'src/cli.ts'))};\n`);
  await esbuild.build({ ...common, entryPoints: [entry], outfile: unguarded, nodePaths: [path.join(pkg, '../../node_modules')] });
  expect((await run(cli, ['index'])).status).toBe(0);
}, 120000);
afterAll(() => { redactionOffForTests(false); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('30 innocent headings, no secret anywhere', () => {
  it('the command line: text and JSON, for a person and for an agent', async () => {
    const commands: string[][] = [];
    for (const q of QUERIES) for (const verb of ['search', 'ask']) commands.push([verb, q, '-k', '30'], [verb, q, '-k', '30', '--json']);
    commands.push(['documents', 'handbook'], ['documents', 'handbook', '--json'], ['entity', 'Password policy'], ['entity', 'Password policy', '--json'], ['related', 'h0.md'], ['related', 'h3.md', '--json'], ['related', 'h1.md:3']);
    let bytes = 0;
    for (const args of commands) for (const env of [{}, { NEXUS_LIBRARIAN_READER: 'agent' }]) {
      const [a, b] = await Promise.all([run(cli, args, env), run(unguarded, args, env)]);
      expect(a.out, args.join(' ')).toBe(b.out); expect(a.err, args.join(' ')).toBe(b.err); expect(a.status).toBe(b.status); bytes += a.out.length;
      expect(a.out).not.toContain('[SECRET'); expect(a.out).not.toContain('[PERSONAL');
    }
    console.log(`[headings] command line: ${commands.length * 2} runs, ${bytes} bytes, all identical`);
    const seen = (await run(cli, ['search', QUERIES[0]!, '-k', '30'])).out; expect(seen).toMatch(/Password policy:\d+-\d+/); expect(seen).toMatch(/Password management:\d+-\d+/);
  }, 240000);
  it('MCP results and HTTP bodies', async () => {
    const env: NodeJS.ProcessEnv = { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' };
    const keys = path.join(tmp, 'keys.json'); const key = addKey(keys, { libraries: ['handbook'] }).key;
    const all = async (off: boolean): Promise<string[]> => {
      redactionOffForTests(off); resetCaches(); const out: string[] = [];
      const [a, b] = InMemoryTransport.createLinkedPair(); const mcp = createLibrarianMCP(undefined, { env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
      await Promise.all([mcp.connect(a), client.connect(b)]);
      const call = async (name: string, args: Record<string, unknown>): Promise<void> => { out.push(((await client.callTool({ name, arguments: { cwd: home, ...args } })) as { content: Array<{ text: string }> }).content[0]!.text); };
      for (const q of QUERIES) { await call('corpus_search', { query: q, k: 20 }); await call('corpus_answer', { query: q, k: 20 }); }
      const tools = (await client.listTools()).tools.map((t) => t.name);
      if (tools.includes('corpus_entity')) await call('corpus_entity', { name: 'Password policy' });
      if (tools.includes('corpus_related')) await call('corpus_related', { document: 'h1.md' });
      await client.close(); await mcp.close();
      const srv = createHttpServer({ host: '127.0.0.1', port: 0, env, cwd: home, keysFile: keys, log: () => undefined }); const at = await srv.listen();
      for (const q of QUERIES) for (const route of ['search', 'answer']) out.push((await (await fetch(`http://127.0.0.1:${at.port}/v1/${route}?q=${encodeURIComponent(q)}&k=20`, { headers: { authorization: `Bearer ${key}` } })).text()).replace(/"(?:requestId|ms|tookMs|took)":[^,}]+|ot_[A-Za-z0-9_-]+/g, ''));
      await srv.close(); redactionOffForTests(false); return out;
    };
    const on = await all(false); const off = await all(true);
    expect(on.length).toBe(off.length); for (let i = 0; i < on.length; i++) expect(on[i]).toBe(off[i]);
    expect(on.join('\n')).toContain('Password policy'); expect(on.join('\n')).not.toContain('[SECRET');
    console.log(`[headings] MCP and HTTP: ${on.length} results, ${on.join('').length} bytes, all identical`);
  }, 120000);
});

describe('the citation of an extracted document is composed, not read as "label: value"', () => {
  it('a sheet or a section named "Password list": cite, hint and every later walk over the result leave it as it is', () => {
    const locs = [{ src: '/d/Stock.xlsx', sheet: 'Password list', range: 'A12:F18' }, { src: '/d/Guide.docx', headingPath: ['Guide', 'Password management'], page: 3 }];
    for (const loc of locs) for (const point of ['terminal', 'agent', 'person'] as const) {
      const reader: Reader = { point }; const g = guarding({ HOME: tmp }, tmp); const rel = path.basename(loc.src);
      const h: Hit = { n: 1, corpus: 'handbook', file: loc.src, rel, heading: 'Guide', start: 1, end: 2, text: 'The shift lead keeps the stock list.', score: 1, via: ['bm25'], cover: 1, loc, cite: formatCite(rel, loc), open: openAt(loc) };
      const shown = guardHit(h, g, reader)!; expect(shown.cite).toBe(h.cite); expect(shown.open).toEqual(h.open);
      expect(redactStrings({ cite: shown.cite, open: openAt(shown.loc!) }, guarding({ HOME: tmp }, tmp), reader)).toEqual({ cite: h.cite, open: h.open });
    }
  });
});
