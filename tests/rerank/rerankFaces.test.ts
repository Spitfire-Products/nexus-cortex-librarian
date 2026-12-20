// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The faces of reranking: the MCP tools (inline and through the search worker thread), the programmatic API, the HTTP server and the command line. Each shows the order, the reranker score per passage, and a failure as
// `rerank: failed (...)`, and a face that needs no new parameter has none (the three tool schemas are pinned in rerank.dark.test.ts). The reranker is a fake on 127.0.0.1; every server is closed by this file.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarian } from '../../src/api.js';
import { createHttpServer, type LibrarianHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { runConfigured } from '../../src/ops.js';
import { WorkerClient } from '../../src/workerClient.js';
import { FakeRerankServer } from './fakeRerankServer.js';
import { KEY, makeRx, Q, type Rx, type Spec } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let workerFile: string; let cliFile: string; const server = new FakeRerankServer(); const closers: Array<() => Promise<void>> = []; const clients: WorkerClient[] = [];
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rerank-faces-')); await server.start(); workerFile = path.join(scratch, 'searchWorker.mjs'); cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/searchWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
}, 60000);
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { server.mode = 'ok'; server.shape = 'cohere'; server.reset(); server.scores = (n) => Array.from({ length: n }, (_, i) => (i + 1) / (n + 1)); });
afterEach(async () => { for (const c of clients.splice(0)) c.close(); for (const x of closers.splice(0)) await x(); });
const rx = (spec: Spec = {}): Rx => makeRx(scratch, server.baseUrl, { ...spec, env: { LIBRARIAN_NO_WORKER: '1', ...(spec.env ?? {}) } });
const bare = (f: Rx) => { const { rerank: _r, ...rest } = f.cfg(); void _r; return rest; };

const connect = async (f: Rx, workerFileArg: string | null) => {
  const [a, b] = InMemoryTransport.createLinkedPair(); const s = createLibrarianMCP(undefined, { env: workerFileArg ? { ...f.env, LIBRARIAN_NO_WORKER: '' } as NodeJS.ProcessEnv : f.env, workerFile: workerFileArg }); const c = new Client({ name: 't', version: '0' });
  await Promise.all([s.connect(a), c.connect(b)]); closers.push(async () => { await c.close(); await s.close(); }); return c;
};
const text = async (c: Client, name: string, args: Record<string, unknown>) => ((await c.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text;

describe('the MCP tools', () => {
  it('corpus_search: the hits are in blend order with a rerankScore each, and `rerank` says so; no new parameter is needed', async () => {
    const f = rx({ rerank: { blend: 1 } }); const c = await connect(f, null);
    const base = JSON.parse(await text(await connect({ ...f, env: f.env } as Rx, null), 'corpus_search', { query: Q, cwd: f.home, lexical: true, k: 6 })) as { hits: Array<{ file: string }> };
    server.reset();
    const r = JSON.parse(await text(c, 'corpus_search', { query: Q, cwd: f.home, k: 6 })) as { rerank: unknown; hits: Array<{ file: string; n: number; score: number; rerankScore: number }>; note?: string };
    expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 8 }); expect(r.hits.every((h) => typeof h.rerankScore === 'number')).toBe(true); expect(r.hits.map((h) => h.n)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.hits.map((h) => h.file)).not.toEqual(base.hits.map((h) => h.file)); expect(server.requests).toBe(1); expect(r.note).toBeUndefined();
    const lexical = JSON.parse(await text(c, 'corpus_search', { query: Q, cwd: f.home, k: 6, lexical: true })) as { rerank?: { state: string }; hits: Array<{ rerankScore?: number }> }; expect(lexical.rerank).toMatchObject({ state: 'skipped' }); expect(lexical.hits.some((h) => h.rerankScore !== undefined)).toBe(false); expect(server.requests).toBe(1);
  });
  it('corpus_search with a failing reranker: the fused order, and the note says `rerank: failed (...)`', async () => {
    const f = rx({ rerank: {} }); const c = await connect(f, null); server.mode = 'status500';
    const r = JSON.parse(await text(c, 'corpus_search', { query: Q, cwd: f.home, k: 6 })) as { rerank: { state: string }; note: string; hits: Array<{ rerankScore?: number }> };
    expect(r.rerank.state).toBe('failed'); expect(r.note).toContain('rerank: failed (HTTP 500 from the endpoint); the fused order is kept.'); expect(r.hits.some((h) => h.rerankScore !== undefined)).toBe(false); expect(JSON.stringify(r)).not.toContain(KEY);
  });
  it('corpus_answer: the answer is cited from the reranked passages; a failure ends the text with the note and the answer still comes', async () => {
    const f = rx({ rerank: { blend: 1 } }); const c = await connect(f, null);
    const ok = await text(c, 'corpus_answer', { query: Q, cwd: f.home, k: 6 }); expect(ok).toContain('[1]'); expect(ok).not.toContain('rerank: failed'); expect(server.requests).toBe(1);
    server.mode = 'notjson'; const bad = await text(c, 'corpus_answer', { query: Q, cwd: f.home, k: 6 }); expect(bad).toContain('[1]'); expect(bad).toContain('rerank: failed (the endpoint answered with something that is not JSON); the fused order is kept.');
  });
  it('through the worker thread the result is the one the inline path gives (the call is made from the worker, the key travels in the request environment)', async () => {
    const f = rx({ rerank: { blend: 1 } }); const w = new WorkerClient(workerFile); clients.push(w);
    const viaWorker = await w.call('search', { query: Q, k: 6 }, { env: f.env, cwd: f.home }); const inline = await runConfigured('search', { query: Q, k: 6 }, f.env, f.home);
    expect(viaWorker).toEqual(inline); expect(w.current).not.toBeNull(); expect(server.requests).toBe(2); expect(server.seen.every((s) => s.auth === `Bearer ${KEY}`)).toBe(true); expect(JSON.stringify(viaWorker)).not.toContain(KEY);
    expect((viaWorker as { rerank: { state: string } }).rerank.state).toBe('ok');
  });
});

describe('the programmatic API', () => {
  it('search and answer carry `rerank` and `rerankScore` only when a block is configured', async () => {
    const f = rx({ rerank: { blend: 1 } }); const lib = createLibrarian({ config: f.cfg(), env: f.env, cwd: f.home });
    const r = await lib.search(Q, { k: 6 }); expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 8 }); expect(r.hits.every((h) => typeof h.rerankScore === 'number')).toBe(true); expect(r.note).toBeUndefined();
    const a = await lib.answer(Q, { k: 6 }); expect(a.rerank?.state).toBe('ok'); expect(a.hits.map((h) => h.n)).toEqual([1, 2, 3, 4, 5, 6]);
    const plain = createLibrarian({ config: bare(f), env: f.env, cwd: f.home }); const p = await plain.search(Q, { k: 6 });
    expect(Object.keys(p).sort()).toEqual(['hits', 'notSearched', 'query', 'searched']); expect(p.hits.some((h) => 'rerankScore' in h)).toBe(false);
    expect(server.requests).toBe(2);
  });
  it('a failure is `rerank.state: "failed"` with the reason, and `note`', async () => {
    const f = rx({ rerank: {} }); server.mode = 'badindex'; const r = await createLibrarian({ config: f.cfg(), env: f.env, cwd: f.home }).search(Q, { k: 6 });
    expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused', reason: expect.stringContaining('not sent') }); expect(r.note).toMatch(/^rerank: failed/);
  });
});

describe('the HTTP server', () => {
  const start = async (f: Rx): Promise<{ srv: LibrarianHttpServer; call: (route: string, body: unknown) => Promise<{ status: number; text: string; json: any }> }> => {
    const keysFile = path.join(f.home, 'keys', 'librarian-keys.json'); const key = addKey(keysFile, { libraries: ['handbook'] }).key; const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: f.env, config: f.cfg(), keysFile, log: () => undefined });
    const at = await srv.listen(); closers.push(() => srv.close());
    return { srv, call: async (route, body) => { const r = await fetch(`http://127.0.0.1:${at.port}${route}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); const t = await r.text(); let json: any = null; try { json = JSON.parse(t); } catch { /* not JSON */ } return { status: r.status, text: t, json }; } };
  };
  it('/v1/search and /v1/answer: hits with rerankScore, the `rerank` object, and in the hosted shape `rerank` per result; a failure is a note', async () => {
    const f = rx({ rerank: { blend: 1 } }); const h = await start(f);
    const r = await h.call('/v1/search', { query: Q, k: 6, shape: 'hosted' }); expect(r.status).toBe(200);
    expect(r.json.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 8 }); expect(r.json.hits.every((x: { rerankScore?: number }) => typeof x.rerankScore === 'number')).toBe(true); expect(r.json.results.map((x: { rerank: number }) => x.rerank)).toEqual(r.json.hits.map((x: { rerankScore: number }) => x.rerankScore));
    expect(r.text).not.toContain(KEY); expect(r.text).not.toContain('127.0.0.1:' + server.port); expect(r.text).not.toContain('fake-rr');          // no endpoint, no model name in a result
    const a = await h.call('/v1/answer', { query: Q, k: 6 }); expect(a.status).toBe(200); expect(a.json.rerank.state).toBe('ok'); expect(a.json.answer.text).toContain('[1]');
    server.mode = 'status500'; const bad = await h.call('/v1/search', { query: Q, k: 6 }); expect(bad.json.rerank).toMatchObject({ state: 'failed', order: 'fused' }); expect(bad.json.note).toMatch(/^rerank: failed \(HTTP 500/);
  });
  it('with no block the response has no rerank field at all', async () => {
    const f = rx({ rerank: null }); const h = await start(f); const r = await h.call('/v1/search', { query: Q, k: 6, shape: 'hosted' }); expect(r.status).toBe(200);
    expect(r.text).not.toMatch(/rerank/); expect(server.requests).toBe(0);
  });
});

describe('the command line', () => {
  const run = (f: Rx, args: string[]): Promise<{ code: number | null; out: string; err: string }> => new Promise((resolve) => {
    const p = spawn(process.execPath, [cliFile, ...args], { cwd: f.home, env: f.env }); let out = ''; let err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => resolve({ code, out, err }));
  });
  it('search --json carries `rerank` and rerankScore; the text form shows the score and says which order; ask --json carries `rerank`', async () => {
    const f = rx({ rerank: { blend: 1 } });
    const j = JSON.parse((await run(f, ['search', Q, '--json', '-k', '6'])).out) as { rerank: { state: string }; hits: Array<{ rerankScore: number }> }; expect(j.rerank.state).toBe('ok'); expect(j.hits.every((h) => typeof h.rerankScore === 'number')).toBe(true);
    const t = await run(f, ['search', Q, '-k', '6']); expect(t.out).toMatch(/, rerank 0\.\d+\)/); expect(t.out).toContain('Ordered by the reranker blended with the fused order (blend 1; the first 8 passages were reranked).');
    const a = JSON.parse((await run(f, ['ask', Q, '--json'])).out) as { rerank: { state: string } }; expect(a.rerank.state).toBe('ok');
    server.mode = 'status500'; const bad = await run(f, ['search', Q]); expect(bad.code).toBe(0); expect(bad.out).toContain('rerank: failed (HTTP 500 from the endpoint); the fused order is kept.'); expect(bad.out + bad.err).not.toContain(KEY);
  });
  it('LIBRARIAN_NO_RERANK=1 on the command line: no request, and the text says it is off', async () => {
    const f = rx({ rerank: {}, env: { LIBRARIAN_NO_RERANK: '1' } }); server.reset(); const t = await run(f, ['search', Q]); expect(server.requests).toBe(0); expect(t.out).toContain('rerank: off (switched off with LIBRARIAN_NO_RERANK=1)');
  });
});
