// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// DARK IDENTITY of reranking. With no `rerank` block every output of the package is byte-identical to 0.8.1, the last release before any rerank code: every CLI verb (text and --json), the MCP tools and their catalogue,
// the library's own search / searchAsync / ask, the programmatic API (list, search, answer, doctor) and every HTTP route. `tests/golden/dark-identity-rerank-0.8.1.json` was captured from the 0.8.1 sources by
// regenerate.mjs (64 outputs); this file runs the same capture on the current sources and requires the same text, with NO line stripped. The three MCP tool schemas are also pinned by hash: a host pins them, and a rerank
// needs no new parameter. A block that is switched off by LIBRARIAN_NO_RERANK, or absent, makes no network call (a fetch that fails the test if it is ever used is installed for the whole file).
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
import { type Capture } from '../embedding/darkCapture.js';
import { captureAll } from './darkCaptureRerank.js';
import { makeRx, Q } from './fixture.js';
import { withoutPolicy } from '../redaction/withoutPolicy.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// 2026-12-22: MCP SDK 1.32.x adds execution.taskSupport, $schema and additionalProperties:false to every tool; the hashes below include them.
// 0.15.1: corpus_search and corpus_answer gained one optional input, `exclude`; without that property the two schemas hash as before.
const PINNED: Record<string, string> = {
  corpus_list: '1126f7f2fee21fab9539ce70489ceba52130e7cfe84e7aa6f5ef2cf649c12fa8',
  corpus_search: '13ebf6b8014c81868f413b752bb894d5fb12edb976ad5660a560e3aeffba59ad',
  corpus_answer: '413269710c49010f08d50d677de829bb6a91650b6392b8d4745d9c340e387b1a',
};
const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon((x as Record<string, unknown>)[k])])) : x);
const hash = (x: unknown): string => crypto.createHash('sha256').update(JSON.stringify(canon(x))).digest('hex');

let scratch: string; let now: Capture; let golden: Capture; const realFetch = globalThis.fetch; let strayCalls: string[] = [];
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rr-dark-'));
  golden = (JSON.parse(fs.readFileSync(path.join(pkg, 'tests/golden/dark-identity-rerank-0.8.1.json'), 'utf8')) as { output: Capture }).output;
  // the capture's own HTTP server is on 127.0.0.1; any other destination would be a stray call
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => { const u = String(input instanceof Request ? input.url : input); if (!u.startsWith('http://127.0.0.1:')) strayCalls.push(u); return realFetch(input, init); }) as typeof fetch;
  now = withoutPolicy(await captureAll(pkg, scratch, VERSION));
}, 180000);
afterAll(() => { globalThis.fetch = realFetch; fs.rmSync(scratch, { recursive: true, force: true }); });

describe('no rerank block: byte-identical to 0.8.1', () => {
  it('covers every output the golden covers (64: CLI text and JSON, MCP, library, API, HTTP)', () => { expect(Object.keys(now)).toEqual(Object.keys(golden)); expect(Object.keys(golden)).toHaveLength(64); });
  it('every output equals the golden exactly, with nothing stripped', () => { for (const k of Object.keys(golden)) expect(now[k], k).toBe(golden[k]); });
  it('the groups are all there: CLI verbs, MCP, the library, the API and each HTTP route', () => {
    const keys = Object.keys(golden); for (const g of ['sgrep: search --json', 'nosgrep: ask', 'sgrep: status --json', 'sgrep: doctor --json', 'mcp: tools', 'mcp: corpus_search', 'lib: searchAsync', 'lib: ask', 'api: search', 'api: doctor', 'http: search', 'http: answer', 'http: status', 'http: search hosted']) expect(keys, g).toContain(g);
    expect(keys.filter((k) => k.startsWith('http: ')).length).toBeGreaterThanOrEqual(13);
  });
  it('no output mentions reranking in any way', () => { for (const [k, v] of Object.entries(now)) expect(v.replace(/rerank-?0\.8\.1|lib-rr-dark/g, ''), k).not.toMatch(/rerank/i); });
  it('the three MCP tool schemas (name, description, input schema) are unchanged: pinned by hash', async () => {
    const tools = (JSON.parse(now['mcp: tools']!) as { tools: Array<{ name: string }> }).tools;
    for (const [name, h] of Object.entries(PINNED)) expect(hash(tools.find((t) => t.name === name)), name).toBe(h);
    expect(now['mcp: tools']).toBe(golden['mcp: tools']);
    // and the live server, asked now, lists the same three (no `rerank` parameter, no new field)
    const [a, b] = InMemoryTransport.createLinkedPair(); const s = createLibrarianMCP(undefined, { env: { HOME: scratch, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv, workerFile: null }); const c = new Client({ name: 't', version: '0' }); await Promise.all([s.connect(a), c.connect(b)]);
    try { const live = (await c.listTools()).tools; for (const [name, h] of Object.entries(PINNED)) expect(hash(live.find((t) => t.name === name)), name).toBe(h); expect(JSON.stringify(live)).not.toMatch(/rerank/i); } finally { await c.close(); await s.close(); }
  });
  it('made no call to any host but the capture\'s own server on 127.0.0.1', () => { expect(strayCalls).toEqual([]); });
});

describe('a block that is not used makes no call', () => {
  it('LIBRARIAN_NO_RERANK=1 with a block: the search is the search without the block (its hits, byte for byte), and nothing is sent', async () => {
    const f = makeRx(scratch, 'http://127.0.0.1:9', { rerank: {}, env: { LIBRARIAN_NO_RERANK: '1' } }); const calls: string[] = []; const fetchFn = (async (u: string) => { calls.push(u); throw new Error('must not be called'); }) as unknown as typeof fetch;
    const off = await f.lib({ rerankFetch: fetchFn }).searchAsync(Q, { k: 6 }); const { rerank: _r, ...rest } = f.cfg(); void _r; const plain = await (await import('../../src/library.js')).openLibrary(rest, f.env).searchAsync(Q, { k: 6 });
    expect(calls).toEqual([]); expect(off.hits).toEqual(plain.hits); expect(Object.keys(off).sort()).toEqual(['hits', 'note', 'rerank']);
  });
  it('no block: the library never looks at a fetch, whatever is injected', async () => {
    const f = makeRx(scratch, 'http://127.0.0.1:9', { rerank: null }); const calls: string[] = []; const fetchFn = (async (u: string) => { calls.push(u); throw new Error('must not be called'); }) as unknown as typeof fetch;
    const r = await f.lib({ rerankFetch: fetchFn }).searchAsync(Q, { k: 6 }); expect(calls).toEqual([]); expect(Object.keys(r)).toEqual(['hits']);
  });
});
