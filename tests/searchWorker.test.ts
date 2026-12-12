// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The search worker thread: results identical to the inline path, caches invalidated by the configuration tools, timeout, fallback, restart.
// Under vitest the sources are TypeScript, so the client finds no dist/searchWorker.js next to itself and the MCP server would run inline; these tests bundle
// src/searchWorker.ts with esbuild into a scratch directory and hand that file to the client (option `workerFile`), which is what the built package resolves by itself.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarianMCP } from '../src/mcp.js';
import { defaultWorkerFile, WorkerClient, WorkerTimeoutError, WorkerUnavailableError, workerTimeoutMs } from '../src/workerClient.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let scratch: string; let workerFile: string;
const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const FIRE = '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.\n\n## Roll call\nThe floor warden counts everyone at the assembly point and reports to the safety officer.\n';
const LOTO = '# Lockout tagout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.\n';
const PAYROLL = '# Payroll\n\n## Overtime approval\nOvertime beyond ten hours a week needs the written approval of the department head before the payroll cut-off on Thursday.\n';

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-worker-'));
  workerFile = path.join(scratch, 'searchWorker.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/searchWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

let home: string; let docs: string; let env: NodeJS.ProcessEnv; const clients: WorkerClient[] = []; const closers: Array<() => Promise<void>> = [];
beforeEach(() => {
  home = fs.mkdtempSync(path.join(scratch, 'home-')); docs = path.join(home, 'handbook');
  w(path.join(docs, 'fire.md'), FIRE); w(path.join(docs, 'loto.md'), LOTO);
  // builtin:false: the worker bundle sits in a scratch directory (no package dir), the inline path in the checkout: keep the built-in docs out of the comparison
  w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), corpora: [{ id: 'handbook', paths: [docs], semantic: false }] }));
  env = { HOME: home, PATH: process.env.PATH ?? '' } as NodeJS.ProcessEnv;
});
afterEach(async () => { for (const c of clients.splice(0)) c.close(); for (const f of closers.splice(0)) await f(); });

const connect = async (opts: Parameters<typeof createLibrarianMCP>[1] = {}) => {
  const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(undefined, { env, ...opts }); const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]); closers.push(async () => { await client.close(); await server.close(); });
  return client;
};
const call = async (client: Client, name: string, args: Record<string, unknown>) => { const r = await client.callTool({ name, arguments: args }) as { content: Array<{ text: string }>; isError?: boolean }; return r.content[0]!.text; };
const worker = (file: string | null = workerFile) => { const c = new WorkerClient(file); clients.push(c); return c; };

describe('worker == inline', () => {
  it('corpus_search and corpus_answer return byte-identical text from the worker and inline (LIBRARIAN_NO_WORKER=1)', async () => {
    const viaWorker = await connect({ workerFile });
    const inline = await connect({ env: { ...env, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv, workerFile });
    for (const q of ['where do employees gather when the alarm sounds', 'isolate the electrical supply before servicing the press', 'nothing like this zzzz qqqq']) {
      for (const extra of [{}, { k: 2 }, { lexical: true }, { all: true }, { corpus: 'handbook' }, { cwd: docs }]) {
        expect(await call(viaWorker, 'corpus_search', { query: q, ...extra })).toBe(await call(inline, 'corpus_search', { query: q, ...extra }));
        expect(await call(viaWorker, 'corpus_answer', { query: q, ...extra })).toBe(await call(inline, 'corpus_answer', { query: q, ...extra }));
      }
    }
    expect(JSON.parse(await call(viaWorker, 'corpus_search', { query: 'where do employees gather when the alarm sounds' })).hits[0]).toMatchObject({ file: 'fire.md', corpus: 'handbook' });
    expect(await call(viaWorker, 'corpus_answer', { query: 'where do employees gather when the alarm sounds' })).toMatch(/assembly point B/);
  });
  it('really ran in a worker thread (the client reports a live worker), and the second call reuses it', async () => {
    const c = worker(); const args = { query: 'alarm sounds assembly point' };
    const a = await c.call('search', args, { env, cwd: home }); expect(c.current).not.toBeNull(); const id = c.current!.threadId;
    const b = await c.call('search', args, { env, cwd: home }); expect(c.current!.threadId).toBe(id); expect(b).toEqual(a); expect(c.restarts).toBe(0);
  });
  it('the answer leg runs in the worker too: an unreachable answer model falls back to the extracted passages with its note', async () => {
    const c = worker();
    // answer with an unreachable model: the package falls back to the extracted passages with a note, identically on both paths
    w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), answer: { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:9', model: 'x' }, corpora: [{ id: 'handbook', paths: [docs], semantic: false }] }));
    const a = String(await c.call('answer', { query: 'alarm sounds assembly point' }, { env, cwd: home }));
    expect(a).toMatch(/assembly point/); expect(a).toMatch(/answer model unreachable/);
  });
});

describe('invalidation after the configuration tools', () => {
  it('add a folder, then a search finds it (the worker has already served searches before the add)', async () => {
    const client = await connect({ workerFile });
    const before = JSON.parse(await call(client, 'corpus_search', { query: 'overtime approval department head', all: true })).hits; expect(before.every((h: { corpus: string }) => h.corpus !== 'payroll')).toBe(true);
    const sop = path.join(home, 'sops'); w(path.join(sop, 'payroll.md'), PAYROLL);
    expect(JSON.parse(await call(client, 'corpus_add', { path: sop, id: 'payroll' }))).toMatchObject({ dryRun: false, files: 1 });
    const hits = JSON.parse(await call(client, 'corpus_search', { query: 'overtime approval department head', cwd: sop })).hits; expect(hits[0]).toMatchObject({ corpus: 'payroll', file: 'payroll.md' });
    // an edit followed by corpus_refresh is seen too, and removal takes the corpus out of the results
    fs.appendFileSync(path.join(sop, 'payroll.md'), '\n## Bonus\nThe annual bonus is paid with the March salary after the audit is signed off by finance.\n');
    await call(client, 'corpus_refresh', { id: 'payroll' });
    expect(JSON.parse(await call(client, 'corpus_search', { query: 'annual bonus March salary audit', cwd: sop })).hits[0]).toMatchObject({ corpus: 'payroll', heading: expect.stringContaining('Bonus') });
    await call(client, 'corpus_remove', { id: 'payroll', delete_index: true });
    expect(JSON.parse(await call(client, 'corpus_search', { query: 'annual bonus March salary audit', all: true })).hits.every((h: { corpus: string }) => h.corpus !== 'payroll')).toBe(true);
  });
  it('invalidate() is harmless on a live worker and starts nothing on an idle client', async () => {
    const c = worker(); await c.call('search', { query: 'alarm sounds assembly point' }, { env, cwd: home }); expect(() => c.invalidate()).not.toThrow();
    const idle = worker(); expect(() => idle.invalidate()).not.toThrow(); expect(idle.current).toBeNull();   // nothing started by an invalidate
  });
});

describe('timeout', () => {
  it('a worker that never answers: the call rejects after LIBRARIAN_WORKER_TIMEOUT_MS, the worker is stopped, and the next call is served by a fresh one', async () => {
    const hang = path.join(scratch, 'hang.mjs');
    w(hang, "import { parentPort } from 'node:worker_threads'; parentPort.postMessage({ type: 'ready' }); parentPort.on('message', () => { /* never replies */ });");
    const c = worker(hang); const t0 = Date.now();
    await expect(c.call('search', { query: 'x y' }, { env: { ...env, LIBRARIAN_WORKER_TIMEOUT_MS: '300' } as NodeJS.ProcessEnv, cwd: home })).rejects.toBeInstanceOf(WorkerTimeoutError);
    expect(Date.now() - t0).toBeLessThan(2500); expect(c.current).toBeNull();
    await expect(c.call('search', { query: 'x y' }, { env, cwd: home, timeoutMs: 200 })).rejects.toBeInstanceOf(WorkerTimeoutError);   // a fresh worker was started and hung again
  });
  it('through the MCP tool the timeout comes back as an error result, not a hang', async () => {
    const hang = path.join(scratch, 'hang2.mjs');
    w(hang, "import { parentPort } from 'node:worker_threads'; parentPort.postMessage({ type: 'ready' }); parentPort.on('message', () => {});");
    const client = await connect({ workerFile: hang, env: { ...env, LIBRARIAN_WORKER_TIMEOUT_MS: '250' } as NodeJS.ProcessEnv });
    const r = await client.callTool({ name: 'corpus_search', arguments: { query: 'alarm sounds' } }).catch((e) => ({ isError: true, content: [{ text: String(e) }] })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(r.isError).toBe(true); expect(r.content[0]!.text).toMatch(/did not finish within/);
  });
  it('the timeout default is 30 s and the env override is honoured', () => {
    expect(workerTimeoutMs({})).toBe(30_000); expect(workerTimeoutMs({ LIBRARIAN_WORKER_TIMEOUT_MS: '1500' } as NodeJS.ProcessEnv)).toBe(1500); expect(workerTimeoutMs({ LIBRARIAN_WORKER_TIMEOUT_MS: 'abc' } as NodeJS.ProcessEnv)).toBe(30_000);
  });
});

describe('fallback to inline', () => {
  it('LIBRARIAN_NO_WORKER=1 never starts a worker (even with a worker file)', async () => {
    const client = await connect({ workerFile, env: { ...env, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv });
    expect(JSON.parse(await call(client, 'corpus_search', { query: 'alarm sounds assembly point' })).hits[0].file).toBe('fire.md');
  });
  it('no worker file (a TypeScript checkout), a missing file and a worker that cannot start all fall back to inline with the same result', async () => {
    expect(defaultWorkerFile()).toBeNull();   // vitest runs src/*.ts: no searchWorker.js beside the client
    const want = await call(await connect({ env: { ...env, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv }), 'corpus_search', { query: 'alarm sounds assembly point' });
    expect(await call(await connect(), 'corpus_search', { query: 'alarm sounds assembly point' })).toBe(want);
    expect(await call(await connect({ workerFile: path.join(scratch, 'missing.mjs') }), 'corpus_search', { query: 'alarm sounds assembly point' })).toBe(want);
    const dies = path.join(scratch, 'dies.mjs'); w(dies, 'process.exit(3);');
    const c = worker(dies); await expect(c.call('search', { query: 'x y' }, { env, cwd: home })).rejects.toBeInstanceOf(WorkerUnavailableError); expect(c.disabled).toBe(true);
    expect(await call(await connect({ workerFile: dies }), 'corpus_search', { query: 'alarm sounds assembly point' })).toBe(want);
  });
  it('an explicit Library instance is used inline (an instance cannot cross threads)', async () => {
    const { openLibrary } = await import('../src/library.js'); const { loadConfig } = await import('../src/config.js');
    const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(openLibrary(loadConfig(env, home, null), env), { env, workerFile }); const client = new Client({ name: 't', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]); closers.push(async () => { await client.close(); await server.close(); });
    expect(JSON.parse(await call(client, 'corpus_search', { query: 'alarm sounds assembly point' })).hits[0].file).toBe('fire.md');
  });
});

describe('worker exit', () => {
  it('a worker that dies with a request in flight is replaced once and the request is served (restarts === 1)', async () => {
    const c = worker(); await c.call('search', { query: 'alarm sounds assembly point' }, { env, cwd: home }); const first = c.current!;
    const p = c.call('search', { query: 'isolate the electrical supply' }, { env, cwd: home });
    await first.terminate();   // killed with the request pending (terminate resolves after the exit event)
    const r = (await p as { hits: Array<{ file: string }> }).hits; expect(r[0]!.file).toBe('loto.md'); expect(c.restarts).toBe(1); expect(c.current).not.toBe(first); expect(c.disabled).toBe(false);
  });
  it('a worker that died while idle is simply started again on the next call (no retry needed)', async () => {
    const c = worker(); await c.call('search', { query: 'alarm sounds assembly point' }, { env, cwd: home }); await c.current!.terminate(); await new Promise((r) => setTimeout(r, 20));
    const r = await c.call('search', { query: 'alarm sounds assembly point' }, { env, cwd: home }).then((x) => (x as { hits: Array<{ file: string }> }).hits); expect(r[0]!.file).toBe('fire.md'); expect(c.disabled).toBe(false);
  });
  it('a worker that keeps dying is given up after one restart: WorkerUnavailableError, so the caller runs inline', async () => {
    const readyThenDie = path.join(scratch, 'die-after-ready.mjs');
    w(readyThenDie, "import { parentPort } from 'node:worker_threads'; parentPort.postMessage({ type: 'ready' }); parentPort.on('message', () => process.exit(7));");
    const c = worker(readyThenDie);
    await expect(c.call('search', { query: 'x y' }, { env, cwd: home })).rejects.toBeInstanceOf(WorkerUnavailableError); expect(c.restarts).toBe(1);
    const client = await connect({ workerFile: readyThenDie }); expect(JSON.parse(await call(client, 'corpus_search', { query: 'alarm sounds assembly point' })).hits[0].file).toBe('fire.md');
  });
  it('close() stops the worker and later calls are unavailable; the worker never keeps a process alive (unref)', async () => {
    const c = worker(); await c.call('search', { query: 'alarm sounds assembly point' }, { env, cwd: home }); const wk = c.current!; const gone = new Promise((r) => wk.once('exit', r)); c.close(); expect(c.current).toBeNull(); await gone;
    await expect(c.call('search', { query: 'x y' }, { env, cwd: home })).rejects.toBeInstanceOf(WorkerUnavailableError); expect(wk.threadId).toBe(-1);
  });
});
