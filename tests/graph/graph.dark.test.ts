// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// DARK IDENTITY of the entity graph. With no `graph` block every output of the package is byte-identical to 0.9.0, the last release before any graph code: every CLI verb (text and --json), the MCP tools and their catalogue, the
// library's own search / searchAsync / ask, the programmatic API and every HTTP route, and also what only the graph asks for: the verbs `entity` / `related`, the tools `corpus_entity` / `corpus_related` and the route `/v1/entity/<id>`
// (unknown, as before), and the sentence about the highest level for an install with a `rerank` block. `tests/golden/dark-identity-graph-0.9.0.json` was captured from the 0.9.0 sources by regenerate.mjs (86 outputs); this file runs the
// same capture on the current sources and requires the same text, with NOTHING stripped. The three MCP tool schemas are pinned by hash in BOTH states (with and without a block): a host pins them, and the graph needs no new parameter.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { VERSION } from '../../src/version.js';
import type { Capture } from '../embedding/darkCapture.js';
import { captureAllGraph } from './darkCaptureGraph.js';
import { makeGWorld, type GWorld } from './fixture.js';
import { withoutPolicy } from '../redaction/withoutPolicy.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// 2026-12-22: MCP SDK 1.32.x adds execution.taskSupport, $schema and additionalProperties:false to every tool; the hashes below include them.
export // 0.15.1: corpus_search and corpus_answer gained one optional input, `exclude`; without that property the two schemas hash as before.
const PINNED: Record<string, string> = {
  corpus_list: '1126f7f2fee21fab9539ce70489ceba52130e7cfe84e7aa6f5ef2cf649c12fa8',
  corpus_search: '13ebf6b8014c81868f413b752bb894d5fb12edb976ad5660a560e3aeffba59ad',
  corpus_answer: '413269710c49010f08d50d677de829bb6a91650b6392b8d4745d9c340e387b1a',
};
const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon((x as Record<string, unknown>)[k])])) : x);
const hash = (x: unknown): string => crypto.createHash('sha256').update(JSON.stringify(canon(x))).digest('hex');

let scratch: string; let now: Capture; let golden: Capture; const realFetch = globalThis.fetch; const strayCalls: string[] = [];
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-gr-dark-'));
  golden = (JSON.parse(fs.readFileSync(path.join(pkg, 'tests/golden/dark-identity-graph-0.9.0.json'), 'utf8')) as { output: Capture }).output;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => { const u = String(input instanceof Request ? input.url : input); if (!u.startsWith('http://127.0.0.1:')) strayCalls.push(u); return realFetch(input, init); }) as typeof fetch;
  now = withoutPolicy(await captureAllGraph(pkg, scratch, VERSION));
}, 240000);
afterAll(() => { globalThis.fetch = realFetch; fs.rmSync(scratch, { recursive: true, force: true }); });

describe('no graph block: byte-identical to 0.9.0', () => {
  it('covers every output the golden covers (86: CLI text and JSON, MCP, library, API, HTTP, and what only the graph asks for)', () => { expect(Object.keys(now)).toEqual(Object.keys(golden)); expect(Object.keys(golden)).toHaveLength(86); });
  it('every output equals the golden exactly, with nothing stripped', () => { for (const k of Object.keys(golden)) expect(now[k], k).toBe(golden[k]); });
  it('the groups are all there', () => {
    const keys = Object.keys(golden); for (const g of ['sgrep: search --json', 'nosgrep: ask', 'sgrep: status --json', 'sgrep: doctor --json', 'mcp: tools', 'lib: searchAsync', 'lib: ask', 'api: search', 'api: doctor', 'http: search', 'http: status', 'g: entity', 'g: related', 'g mcp: corpus_entity', 'g mcp: corpus_related', 'g http: entity', 'g: status (rerank block)', 'g: status --json (rerank block)']) expect(keys, g).toContain(g);
  });
  it('the verbs, tools and route of the graph are unknown, exactly as before', () => {
    expect(now['g: entity']).toContain('unknown command "entity"'); expect(now['g: related']).toContain('unknown command "related"');
    expect(now['g mcp: corpus_entity']).toContain('Tool corpus_entity not found'); expect(now['g http: entity']).toContain('"No such route."'); expect(now['g http: related']).toContain('"No such route."');
  });
  it('no new field appears anywhere: no `graph` / `related` / `graphNote` key in any JSON output, no graph tool or file name', () => {
    for (const [k, v] of Object.entries(now)) { expect(v, k).not.toMatch(/"(?:graph|related|graphNote)"\s*:/); if (!k.startsWith('g mcp: corpus_') && !k.startsWith('g: entity') && !k.startsWith('g: related') && !k.startsWith('g http:')) expect(v.replace(/lib-gr-dark|lib-graph/g, ''), k).not.toMatch(/corpus_entity|corpus_related|graph\.json|LIBRARIAN_NO_GRAPH|entity graph \(rules\)/); }
  });
  it('status and doctor for an install with and without a rerank block carry no line about a graph', () => {
    for (const k of ['g: status', 'g: status --json', 'g: doctor --json', 'g: status (rerank block)', 'g: status --json (rerank block)']) expect(now[k], k).not.toMatch(/entity graph \(rules\)|"graph"/);
  });
  it('made no call to any host but the capture\'s own servers on 127.0.0.1', () => { expect(strayCalls).toEqual([]); });
});

describe('the three MCP tool schemas: pinned by hash in both states', () => {
  const list = async (env: NodeJS.ProcessEnv): Promise<Array<{ name: string }>> => {
    const [a, b] = InMemoryTransport.createLinkedPair(); const s = createLibrarianMCP(undefined, { env: { ...env, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv, workerFile: null }); const c = new Client({ name: 't', version: '0' }); await Promise.all([s.connect(a), c.connect(b)]);
    try { return (await c.listTools()).tools; } finally { await c.close(); await s.close(); }
  };
  let wd: GWorld; beforeAll(() => { wd = makeGWorld({ second: false }); }); afterAll(() => wd.cleanup());
  const regOf = (graph: Record<string, unknown> | null, extra: Record<string, string> = {}): NodeJS.ProcessEnv => {
    fs.mkdirSync(path.join(wd.home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(wd.home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: wd.store, ...(graph ? { graph } : {}), corpora: [{ id: 'handbook', paths: [wd.docs], semantic: false }] }));
    return { ...wd.env, ...extra };
  };
  it('without a block: the catalogue is the golden one (3 read tools + the 4 configuration tools), the schemas hash as pinned', async () => {
    const tools = await list(regOf(null)); expect(tools.map((t) => t.name)).not.toContain('corpus_entity'); expect(tools.map((t) => t.name)).not.toContain('corpus_related');
    expect(tools.map((t) => t.name)).toEqual((JSON.parse(golden['mcp: tools']!) as { tools: Array<{ name: string }> }).tools.map((t) => t.name));
    for (const [name, h] of Object.entries(PINNED)) expect(hash(tools.find((t) => t.name === name)), name).toBe(h);
  });
  it('with a block: two read tools more, and the three pinned schemas hash EXACTLY the same', async () => {
    const tools = await list(regOf({})); const names = tools.map((t) => t.name); expect(names).toContain('corpus_entity'); expect(names).toContain('corpus_related');
    for (const [name, h] of Object.entries(PINNED)) expect(hash(tools.find((t) => t.name === name)), name).toBe(h);
    expect(JSON.stringify(tools.filter((t) => t.name in PINNED))).not.toMatch(/graph|entity/i);
  });
  it('with a block and LIBRARIAN_NO_GRAPH=1: the catalogue is the one without a block', async () => {
    const a = (await list(regOf({}, { LIBRARIAN_NO_GRAPH: '1' }))).map((t) => t.name); const b = (await list(regOf(null))).map((t) => t.name); expect(a).toEqual(b);
  });
  it('in a read-only server the two graph tools stay (they only read)', async () => {
    const names = (await list(regOf({}, { LIBRARIAN_READONLY: '1' }))).map((t) => t.name); expect(names).toContain('corpus_entity'); expect(names).toContain('corpus_related'); expect(names).not.toContain('corpus_add');
  });
});
