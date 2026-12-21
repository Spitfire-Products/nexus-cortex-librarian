// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Dark-identity capture for the entity-graph release: everything `tests/rerank/darkCaptureRerank.ts` captures (every CLI verb, the MCP tools and their catalogue, the library's own search / ask, the programmatic API, every HTTP
// route), for a library with NO `graph` block, plus what is only asked FOR the graph: the verbs `entity` and `related` (unknown commands without a block), the two tools `corpus_entity` / `corpus_related` (not in the catalogue,
// so a call is refused), the route `/v1/entity/<id>` (404 like any unknown route), and `status --json` for an install that has a `rerank` block (the sentence about the highest level must be unchanged there).
// `tests/golden/dark-identity-graph-0.9.0.json` was captured from the 0.9.0 sources (the last release before any graph code existed) by regenerate.mjs; graph.dark.test.ts runs this capture on the current sources and requires the identical text.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { captureAll } from '../rerank/darkCaptureRerank.js';
import type { Capture } from '../embedding/darkCapture.js';
import { makeWorld, Q } from '../api/world.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';

const w = (p: string, s: string): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const FIRE = '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park. See SOP-114 and ISO 9001:2015 for the rules.\n\n## Roll call\nThe floor warden counts everyone at the assembly point (WRC) and reports missing names to the incident controller.\n';

export async function captureAllGraph(pkg: string, scratch: string, version: string): Promise<Capture> {
  const real = fs.realpathSync(scratch); const out: Capture = { ...(await captureAll(pkg, scratch, version)) };
  const norm = (s: string): string => s.split(real).join('<TMP>').split(version).join('<VERSION>').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<ISO>').replace(/\s+\d+ ms\b/g, ' <N> ms').replace(/"(ms|took)":\s*\d+/g, '"$1": 0').replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<PORT>').replace(/"token":\s*"[^"]*"/g, '"token": "<TOKEN>"');
  // the CLI, with a library that holds identifiers and defined terms (what a graph would read) and, in a second home, a rerank block
  const cliFile = path.join(real, 'cli-graph.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  const mk = (name: string, extra: Record<string, unknown>): { home: string; env: NodeJS.ProcessEnv } => {
    const home = path.join(real, name); const docs = path.join(home, 'handbook'); w(path.join(docs, 'fire.md'), FIRE); w(path.join(docs, 'sop-114.md'), '# SOP-114 Lockout\n\nDocument No: SOP-114\n\n**Lockout Device**: a device that holds an energy isolating device in the safe position, see ASTM E8.\n');
    w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), ...extra, corpora: [{ id: 'handbook', title: 'Handbook', paths: [docs], semantic: false }] }));
    return { home, env: { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(real, 'no-such-sgrep') } as NodeJS.ProcessEnv };
  };
  const plain = mk('home-g', {}); const rr = mk('home-gr', { rerank: { provider: 'cohere-compatible', baseUrl: 'http://127.0.0.1:9', model: 'fake' } });
  const run = (name: string, h: { home: string; env: NodeJS.ProcessEnv }, args: string[]): void => { const r = spawnSync(process.execPath, [cliFile, ...args], { cwd: h.home, env: h.env, encoding: 'utf8', timeout: 30000 }); out[name] = norm(`exit ${r.status}\n--- stdout\n${r.stdout}\n--- stderr\n${r.stderr}`); };
  run('g: index', plain, ['index']); run('g: search --json', plain, ['search', 'evacuation route alarm', '--json']); run('g: ask --json', plain, ['ask', 'evacuation route alarm', '--json']); run('g: ask', plain, ['ask', 'where is the assembly point']);
  run('g: entity', plain, ['entity', 'lockout device']); run('g: related', plain, ['related', 'handbook:fire.md']); run('g: entity --json', plain, ['entity', 'x', '--json']);
  run('g: help', plain, ['--help']); run('g: status', plain, ['status']); run('g: status --json', plain, ['status', '--json']); run('g: doctor --json', plain, ['doctor', '--all', '--json']);
  run('g: status (rerank block)', rr, ['status']); run('g: status --json (rerank block)', rr, ['status', '--json']);
  // the MCP server: the two graph tools are not there, so a call is refused (the answer is the SDK's, byte for byte)
  const { createLibrarianMCP } = await import('../../src/mcp.js'); const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createLibrarianMCP(undefined, { env: { ...plain.env, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv, workerFile: null }); const client = new Client({ name: 't', version: '0' }); await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const call = async (name: string, args: Record<string, unknown>): Promise<string> => { try { const r = await client.callTool({ name, arguments: args }); return norm(JSON.stringify(r)); } catch (e) { return norm(`threw: ${(e as Error).message}`); } };
    out['g mcp: corpus_entity'] = await call('corpus_entity', { name: 'lockout device', cwd: plain.home }); out['g mcp: corpus_related'] = await call('corpus_related', { document: 'handbook:fire.md', cwd: plain.home });
    out['g mcp: corpus_search lexical'] = await call('corpus_search', { query: 'evacuation route alarm', lexical: true, cwd: plain.home }); out['g mcp: corpus_answer'] = await call('corpus_answer', { query: 'where is the assembly point', cwd: plain.home });
  } finally { await client.close(); await server.close(); }
  // HTTP: the entity route is an unknown route without a block
  const world = makeWorld({ docx: false });
  try {
    const keysFile = path.join(world.tmp, 'keys', 'librarian-keys.json'); const key = addKey(keysFile, { libraries: ['engineering', 'sales'] }).key;
    const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: world.env, config: world.cfg, keysFile, log: () => undefined }); const at = await srv.listen(); const base = `http://127.0.0.1:${at.port}`;
    try {
      const call = async (name: string, route: string, auth: boolean): Promise<void> => { const r = await fetch(base + route, { headers: auth ? { authorization: `Bearer ${key}` } : {} }); out[`g http: ${name}`] = norm(`status ${r.status}\n${await r.text()}`); };
      await call('entity', '/v1/entity/engineering:term:rollback', true); await call('entity no key', '/v1/entity/engineering:term:rollback', false); await call('entity bare', '/v1/entity/', true); await call('related', '/v1/related', true);
      const r = await fetch(base + '/v1/search', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: Q.eng, k: 3 }) }); out['g http: search'] = norm(`status ${r.status}\n${await r.text()}`);
    } finally { await srv.close(); }
  } finally { world.cleanup(); }
  return out;
}
