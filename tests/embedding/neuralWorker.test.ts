// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The neural leg inside the search worker thread (the path the MCP server uses when it is embedded in a host process): the question is embedded FROM the worker (fetch in a worker thread, the key travels in the
// environment of the request), the result is identical to the inline path, a fallback reaches the caller as a `note`, and the MCP tool results carry it.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { embedIndex } from '../../src/neural.js';
import { runConfigured } from '../../src/ops.js';
import { WorkerClient } from '../../src/workerClient.js';
import { FakeEmbeddingServer } from './fakeEmbeddingServer.js';
import { KEY, LEXICAL, makeFx, PARAPHRASE, type Fx } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let workerFile: string; const server = new FakeEmbeddingServer(); let f: Fx; const clients: WorkerClient[] = []; const closers: Array<() => Promise<void>> = [];
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-nworker-')); await server.start(); workerFile = path.join(scratch, 'searchWorker.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/searchWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60000);
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(async () => { server.mode = 'ok'; server.dim = 512; f = makeFx(scratch, server.baseUrl); await embedIndex(f.corpus(), f.cfg(), f.store, f.env); server.resetCounters(); });
afterEach(async () => { for (const c of clients.splice(0)) c.close(); for (const x of closers.splice(0)) await x(); });
const worker = () => { const c = new WorkerClient(workerFile); clients.push(c); return c; };
const connect = async () => { const [a, b] = InMemoryTransport.createLinkedPair(); const s = createLibrarianMCP(undefined, { env: f.env, workerFile }); const c = new Client({ name: 't', version: '0' }); await Promise.all([s.connect(a), c.connect(b)]); closers.push(async () => { await c.close(); await s.close(); }); return c; };
const text = async (c: Client, name: string, args: Record<string, unknown>) => ((await c.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text;

describe('the worker thread', () => {
  it('embeds the question from the worker, finds the paraphrase, and returns exactly what the inline path returns', async () => {
    const c = worker(); const viaWorker = await c.call('search', { query: PARAPHRASE }, { env: f.env, cwd: f.home }); expect(c.current).not.toBeNull();
    const inline = await runConfigured('search', { query: PARAPHRASE }, f.env, f.home); expect(viaWorker).toEqual(inline);
    const hits = (viaWorker as { hits: Array<{ file: string; heading: string }> }).hits; expect(hits[0]).toMatchObject({ file: 'fire.md', heading: 'Fire drill › Evacuation route' }); expect(viaWorker).not.toHaveProperty('note');
    expect(server.requests).toBe(2);                                                   // once from the worker thread, once inline
    expect(server.auths.every((a) => a === `Bearer ${KEY}`)).toBe(true);               // the key reached the worker through the request environment, and only as a header
    expect(JSON.stringify(viaWorker)).not.toContain(KEY);
  });
  it('the answer operation runs the neural leg in the worker too, and a fallback comes back as a note line', async () => {
    const c = worker(); const ok = String(await c.call('answer', { query: PARAPHRASE }, { env: f.env, cwd: f.home })); expect(ok).toMatch(/assembly point B/); expect(ok).not.toMatch(/Neural embeddings/);
    server.mode = 'status500'; const down = String(await c.call('answer', { query: LEXICAL }, { env: f.env, cwd: f.home })); expect(down).toMatch(/assembly point B/); expect(down).toMatch(/\nNeural embeddings were not used for handbook: the endpoint failed: HTTP 500 from the endpoint; results use word matching only\.$/);
    expect(down).toBe(String(await runConfigured('answer', { query: LEXICAL }, f.env, f.home)));
  });
  it('the MCP tools: same schemas, the paraphrase through corpus_search / corpus_answer, `note` only on a fallback, lexical skips the endpoint', async () => {
    const mcp = await connect(); const tools = (await mcp.listTools()).tools.map((t) => t.name); expect(tools).toEqual(expect.arrayContaining(['corpus_list', 'corpus_search', 'corpus_answer']));
    const search = JSON.parse(await text(mcp, 'corpus_search', { query: PARAPHRASE })) as { hits: Array<{ file: string }>; note?: string }; expect(search.hits[0]!.file).toBe('fire.md'); expect(search).not.toHaveProperty('note');
    expect(await text(mcp, 'corpus_answer', { query: PARAPHRASE })).toMatch(/assembly point B/);
    const before = server.requests; expect(JSON.parse(await text(mcp, 'corpus_search', { query: PARAPHRASE, lexical: true })).hits).toEqual([]); expect(server.requests).toBe(before);
    server.mode = 'status500'; const bad = JSON.parse(await text(mcp, 'corpus_search', { query: LEXICAL })) as { hits: Array<{ file: string }>; note?: string }; expect(bad.hits[0]!.file).toBe('fire.md'); expect(bad.note).toMatch(/Neural embeddings were not used for handbook: the endpoint failed: HTTP 500/);
  });
  it('the kill switch reaches the worker through the request environment', async () => {
    const c = worker(); const r = await c.call('search', { query: PARAPHRASE }, { env: { ...f.env, LIBRARIAN_EMBEDDING: 'off' } as NodeJS.ProcessEnv, cwd: f.home }) as { hits: unknown[]; note?: string };
    expect(server.requests).toBe(0); expect(r.hits).toEqual([]); expect(r.note).toMatch(/switched off \(LIBRARIAN_EMBEDDING=off\)/);
  });
});
