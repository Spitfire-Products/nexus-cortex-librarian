// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The allow-list on the MCP server: `createLibrarianMCP(lib, { allowedCorpora })`. The three read tools keep their pinned schemas; the write tools that create or reach a library outside the list are not offered.
// Inline, in the search worker thread (the list travels with every request; two servers with different lists share one worker) and with an explicit Library instance.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { openLibrary } from '../../src/library.js';
import { createLibrarianMCP, type LibrarianMcpOptions } from '../../src/mcp.js';
import { resetCaches } from '../../src/store.js';
import { acquireWorkerClient } from '../../src/workerClient.js';
import { makeWorld, Q, type World } from '../api/world.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CANARY = 'ZQCANARY7731'; const DENIED = `engineering-${CANARY.toLowerCase()}`;
let scratch: string; let workerFile: string; let wd: World;
const closers: Array<() => Promise<void>> = []; const releases: Array<() => void> = [];
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-allow-mcp-')); workerFile = path.join(scratch, 'searchWorker.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/searchWorker.ts')], outfile: workerFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
beforeEach(() => { resetCaches(); wd = makeWorld({ canary: CANARY }); wd.writeRegistry(); });
afterEach(async () => { for (const f of closers.splice(0)) await f(); for (const r of releases.splice(0)) r(); wd.cleanup(); });

const inline = (): NodeJS.ProcessEnv => wd.env;   // LIBRARIAN_NO_WORKER=1 is in the world's env
const viaWorker = (): NodeJS.ProcessEnv => { const { LIBRARIAN_NO_WORKER: _n, ...rest } = wd.env; void _n; return rest as NodeJS.ProcessEnv; };
const connect = async (lib: Parameters<typeof createLibrarianMCP>[0], opts: LibrarianMcpOptions) => {
  const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(lib, opts); const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]); closers.push(async () => { await client.close(); await server.close(); }); return client;
};
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => { const r = await client.callTool({ name, arguments: args }) as { content: Array<{ text: string }>; isError?: boolean }; return { text: r.content[0]!.text, isError: r.isError === true }; };
const tools = async (client: Client) => (await client.listTools()).tools;

describe('the tool list', () => {
  it('without a list it is exactly what it was; the three read tools are byte-identical with one', async () => {
    const plain = await tools(await connect(undefined, { env: inline(), workerFile: null }));
    const undef = await tools(await connect(undefined, { env: inline(), workerFile: null, allowedCorpora: undefined }));
    expect(JSON.stringify(undef)).toBe(JSON.stringify(plain)); expect(plain.map((t) => t.name)).toEqual(['corpus_list', 'corpus_search', 'corpus_answer', 'corpus_add', 'corpus_remove', 'corpus_refresh', 'corpus_scope']);
    const limited = await tools(await connect(undefined, { env: inline(), workerFile: null, allowedCorpora: ['sales'] }));
    expect(limited.map((t) => t.name)).toEqual(['corpus_list', 'corpus_search', 'corpus_answer', 'corpus_refresh']);   // add, remove and scope create or change registry entries: not offered
    for (const n of ['corpus_list', 'corpus_search', 'corpus_answer', 'corpus_refresh']) expect(JSON.stringify(limited.find((t) => t.name === n)), n).toBe(JSON.stringify(plain.find((t) => t.name === n)));
  });
  it('an empty list offers the same four tools and finds nothing; a list that is not an array of strings is refused when the server is made', async () => {
    const c = await connect(undefined, { env: inline(), workerFile: null, allowedCorpora: [] });
    expect(JSON.parse((await call(c, 'corpus_list')).text)).toEqual([]);
    const s = JSON.parse((await call(c, 'corpus_search', { query: Q.sales, all: true })).text); expect(s).toMatchObject({ searched: [], notSearched: [], hits: [] });
    for (const bad of ['sales', null, [1], {}]) expect(() => createLibrarianMCP(undefined, { env: inline(), allowedCorpora: bad as never })).toThrow(/allowedCorpora/);
  });
});

describe.each([['inline', () => inline(), null as string | null], ['in the worker thread', () => viaWorker(), 'worker' as string | null]])('the read tools, %s', (_name, envOf, w) => {
  const make = async (allowed?: string[]) => connect(undefined, { env: envOf(), workerFile: w ? workerFile : null, ...(allowed ? { allowedCorpora: allowed } : {}) });
  it('corpus_list shows only the allowed libraries', async () => {
    const all = JSON.parse((await call(await make(), 'corpus_list', { cwd: wd.tmp })).text) as Array<{ id: string }>; expect(all.map((x) => x.id).sort()).toEqual([DENIED, 'sales', 'support'].sort());
    const one = (await call(await make(['sales']), 'corpus_list', { cwd: wd.tmp })).text; expect(JSON.parse(one).map((x: { id: string }) => x.id)).toEqual(['sales']); expect(one).not.toMatch(/engineering|support/i);
  });
  it('corpus_search / corpus_answer: the denied library is the one that was never registered; all, cwd and the library name change nothing', async () => {
    const control = JSON.parse((await call(await make(), 'corpus_search', { query: Q.eng, all: true })).text); expect(control.hits[0].corpus).toBe(DENIED);   // without a list it IS found
    const c = await make(['sales']);
    for (const extra of [{}, { all: true }, { cwd: wd.dirs['engineering'] }, { all: true, cwd: wd.tmp, lexical: true }]) {
      const r = JSON.parse((await call(c, 'corpus_search', { query: Q.eng, ...extra })).text); expect(r.searched, JSON.stringify(extra)).toEqual(['sales']); expect(r.hits.every((h: { corpus: string }) => h.corpus === 'sales')).toBe(true); expect(JSON.stringify(r)).not.toMatch(/engineering/i);
      const a = (await call(c, 'corpus_answer', { query: Q.eng, ...extra })).text; expect(a).not.toMatch(/engineering|zqcanary/i); expect(a).toContain('Searched: sales.');
    }
    expect((await call(c, 'corpus_search', { query: Q.sales })).text).toContain('"corpus": "sales"');
    // naming it: byte-identical to a made-up id
    for (const tool of ['corpus_search', 'corpus_answer']) {
      const a = await call(c, tool, { query: Q.eng, corpus: DENIED }); const b = await call(c, tool, { query: Q.eng, corpus: 'no-such-library' }); expect(a).toEqual(b); expect(a.text).not.toMatch(/engineering|zqcanary/i);
    }
  });
  it('corpus_refresh refreshes the allowed libraries only, and names nothing else', async () => {
    const c = await make(['sales']); const r = await call(c, 'corpus_refresh'); expect(r.isError).toBe(false);
    const j = JSON.parse(r.text) as { refreshed: Array<{ id: string }> }; expect(j.refreshed.map((x) => x.id)).toEqual(['sales']); expect(r.text).not.toMatch(/engineering|support|zqcanary/i);
    expect(fs.existsSync(path.join(wd.store, DENIED))).toBe(false); expect(fs.existsSync(path.join(wd.store, 'sales', 'index.json'))).toBe(true);
    const denied = await call(c, 'corpus_refresh', { id: DENIED }); const made = await call(c, 'corpus_refresh', { id: 'no-such-library' });
    expect(denied.isError).toBe(true); expect(denied.text.split(DENIED).join('<ID>')).toBe(made.text.split('no-such-library').join('<ID>')); expect(denied.text.split(DENIED).join('<ID>')).toBe('No corpus "<ID>" is registered. Known: sales.');
  });
});

describe('workers and instances', () => {
  it('the allow-list really travels to the worker thread, and two servers with different lists share one worker without leaking', async () => {
    const a = await connect(undefined, { env: viaWorker(), workerFile, allowedCorpora: [DENIED] }); const b = await connect(undefined, { env: viaWorker(), workerFile, allowedCorpora: ['sales'] }); const plain = await connect(undefined, { env: viaWorker(), workerFile });
    const jobs: Array<Promise<{ who: string; text: string }>> = [];
    for (let i = 0; i < 3; i++) for (const [who, c, q] of [['a', a, Q.eng], ['b', b, Q.sales], ['b', b, Q.eng], ['plain', plain, Q.support]] as const) jobs.push(call(c, 'corpus_search', { query: q, all: true }).then((r) => ({ who, text: r.text })));
    for (const r of await Promise.all(jobs)) {
      if (r.who === 'a') { expect(r.text).toContain(DENIED); expect(r.text).not.toMatch(/"corpus": "(sales|support)"/); }
      if (r.who === 'b') { expect(r.text).not.toMatch(/engineering|support|zqcanary/i); }
      if (r.who === 'plain') expect(r.text).toContain('"corpus": "support"');
    }
    const shared = acquireWorkerClient(workerFile); releases.push(shared.release); expect(shared.client.current).not.toBeNull();   // the worker thread did the work
  });
  it('an explicit Library instance is narrowed to the list', async () => {
    const lib = openLibrary({ ...wd.cfg }, wd.env);
    const c = await connect(lib, { env: wd.env, allowedCorpora: ['support'] });
    expect(JSON.parse((await call(c, 'corpus_list')).text).map((x: { id: string }) => x.id)).toEqual(['support']);
    const r = JSON.parse((await call(c, 'corpus_search', { query: Q.sales, all: true })).text); expect(r.searched).toEqual(['support']); expect(r.hits.every((h: { corpus: string }) => h.corpus === 'support')).toBe(true);
    const full = await connect(lib, { env: wd.env }); expect(JSON.parse((await call(full, 'corpus_list')).text)).toHaveLength(3);   // the instance itself was not changed
  });
});
