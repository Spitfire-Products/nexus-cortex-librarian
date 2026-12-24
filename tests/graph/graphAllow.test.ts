// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE GRAPH AND THE ALLOW-LIST. Two libraries, each with a graph; a caller is allowed one of them. Words that exist only in the other library (an entity, a document number, a standards number, a heading, a file name) must appear
// in NOTHING that any face returns or throws to that caller: not in a search or an answer (graph nodes, edges, related documents), not in an entity or related lookup by id, by name or by path, not in a status or doctor report, and the
// errors are the ones for a library that was never registered. A positive control (a caller allowed both) shows that the words are there to be found. Faces: programmatic API, MCP, HTTP; and the command line, which has no allow-list but
// keeps every verb inside the library `--corpus` names.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarian, type Librarian } from '../../src/api.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { entityOf, graphForHits, relatedOf } from '../../src/graphQuery.js';
import { loadConfig } from '../../src/config.js';
import { libraryStatus } from '../../src/status.js';
import { makeGWorld, w as put, type GWorld } from './fixture.js';

const pkg = path.resolve(import.meta.dirname, '../..'); let wd: GWorld;
/** words that exist only in `vault` */ const CANARY = /quokka|sop-900|sop-901|d638|zebra|secret-process|companion|vault/i;
/** words that exist only in `handbook` */ const CANARY2 = /pin gauge|lockout|sop-114|sop-201|press|handbook|iso 9001/i;
const Q_VAULT = 'quokka coupling zebra glossary secret process'; const Q_BOTH = 'pin gauge lockout press quokka coupling';
beforeAll(async () => { wd = makeGWorld(); await wd.build({}); await wd.build({}, 'vault'); put(path.join(wd.home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: wd.store, graph: {}, corpora: [{ id: 'handbook', paths: [wd.docs], semantic: false }, { id: 'vault', paths: [wd.docs2], semantic: false }] })); }, 60000);
afterAll(() => wd.cleanup());

/** What a caller typed comes back as it was typed (the question, the name of a library it asked for): that is the caller's own text, not a leak. Removed before looking for the other library's words. */
const clean = (t: string): string => t.replace(/"query":"(?:[^"\\]|\\.)*"/g, '"query":""').replace(/"(?:library|corpus)":"(?:vault|zzz)"/g, '"library":""').replace(/No library \\?"(?:vault|zzz)\\?"/g, 'No library "x"');
const seen: string[] = []; const rec = <T,>(x: T): T => { seen.push(typeof x === 'string' ? x : JSON.stringify(x)); return x; };
const err = async (p: Promise<unknown>): Promise<string> => { try { await p; } catch (e) { return rec((e as Error).message); } throw new Error('expected an error'); };
const api = (allowed?: string[]): Librarian => createLibrarian({ config: wd.cfg({}), env: wd.env, cwd: wd.home, ...(allowed ? { allowedCorpora: allowed } : {}) });

describe('programmatic API', () => {
  it('positive control: a caller allowed both libraries finds the other library through the graph', async () => {
    const a = api(); const s = await a.search(Q_VAULT, { all: true }); expect(JSON.stringify(s.graph)).toMatch(/quokka/i); expect((await a.entity('quokka coupling')).entity?.library).toBe('vault'); expect((await a.entity('vault:term:quokka-coupling')).documents.length).toBeGreaterThan(0);
    expect((await a.related('vault:sop-900-secret-process.md')).found).toBe(true);
  });
  it('a caller allowed `handbook`: nothing of `vault` in any result or error, and its errors are those of a library that was never registered', async () => {
    seen.length = 0; const a = api(['handbook']);
    for (const q of [Q_VAULT, Q_BOTH, 'sop-900', 'astm d638', 'companion']) { rec(await a.search(q, { all: true })); rec(await a.search(q, { all: true, lexical: true })); rec(await a.answer(q, { all: true })); rec(await a.search(q)); }
    for (const ref of ['vault:term:quokka-coupling', 'vault:standard:astm-d638', 'vault:document:sop-900', 'quokka coupling', 'Quokka', 'QC', 'SOP-900', 'astm d638', 'zebra glossary', 'SOP-900 Secret Process']) { const r = rec(await a.entity(ref)); expect(r.entity, ref).toBeUndefined(); expect(r.matches, ref).toBeUndefined(); expect(r.nodes).toEqual([]); expect(r.documents).toEqual([]); expect(r).not.toHaveProperty('passages'); }
    for (const t of ['vault:sop-900-secret-process.md', 'sop-900-secret-process.md', 'sop-901-companion.md:1-3', 'vault:sop-901-companion.md']) { const r = rec(await a.related(t)); expect(r.found, t).toBe(false); expect(r.graph).toEqual({ nodes: [], edges: [] }); expect(r.related).toEqual([]); }
    rec(await a.list()); rec(await a.doctor()); rec(await a.doctor('handbook')); rec(await a.documents());
    const hidden = [await err(a.entity('x', { corpus: 'vault' })), await err(a.related('x.md', { corpus: 'vault' })), await err(a.search('x y', { corpus: 'vault' })), await err(a.doctor('vault')), await err(a.refresh('vault'))];
    const never = [await err(a.entity('x', { corpus: 'zzz' })), await err(a.related('x.md', { corpus: 'zzz' })), await err(a.search('x y', { corpus: 'zzz' })), await err(a.doctor('zzz')), await err(a.refresh('zzz'))];
    hidden.forEach((h, i) => expect(h.replace('vault', 'zzz'), String(i)).toBe(never[i]));
    for (const t of seen) expect(clean(t)).not.toMatch(CANARY); expect(seen.filter((t) => CANARY2.test(t)).length).toBeGreaterThan(5);   // (the other library's words are there: the test sees what it should)
  });
  it('the other way round: a caller allowed `vault` sees nothing of `handbook`', async () => {
    seen.length = 0; const a = api(['vault']); rec(await a.search(Q_BOTH, { all: true })); rec(await a.answer(Q_BOTH, { all: true }));
    for (const ref of ['handbook:term:pin-gauge', 'pin gauge', 'SOP-114', 'iso 9001:2015', 'FAI']) expect((await a.entity(ref)).entity, ref).toBeUndefined(); expect((await a.related('handbook:procedures/SOP-114-lockout-tagout.md')).found).toBe(false);
    rec(await a.doctor()); rec(await a.list()); for (const t of seen) expect(clean(t)).not.toMatch(/pin gauge|lockout|sop-114|sop-201|handbook|iso 9001/i);
  });
  it('the graph step of one library never reads the other: no entity, mention, edge or document of `vault` is in the graph of `handbook`', () => {
    const g = JSON.stringify(JSON.parse(require('node:fs').readFileSync(path.join(wd.store, 'handbook', 'graph.json'), 'utf8'))); expect(g).not.toMatch(CANARY); const v = require('node:fs').readFileSync(path.join(wd.store, 'vault', 'graph.json'), 'utf8'); expect(v).not.toMatch(CANARY2);
  });
  it('the functions under the faces, given a configuration that holds one library, reach nothing else', () => {
    const cfg = { ...wd.cfg({}), corpora: wd.cfg({}).corpora.filter((c) => c.id === 'handbook') }; expect(entityOf(cfg, wd.store, wd.env, 'vault:term:quokka-coupling').entity).toBeUndefined(); expect(entityOf(cfg, wd.store, wd.env, 'quokka coupling').entity).toBeUndefined();
    expect(relatedOf(cfg, wd.store, wd.env, 'vault:sop-900-secret-process.md').found).toBe(false); expect(graphForHits(cfg, wd.store, wd.env, [], ['vault'])).toBeNull(); expect(loadConfig(wd.env, wd.home, null, ['handbook']).corpora.map((c) => c.id)).toEqual(['handbook']);
    expect(libraryStatus(wd.home, { env: wd.env, light: true, allowedCorpora: ['handbook'] }, wd.cfg({})).libraries.map((l) => l.id)).toEqual(['handbook']);
  });
});

describe('MCP', () => {
  const open = async (allowed?: string[]): Promise<{ call: (n: string, a: Record<string, unknown>) => Promise<string>; names: string[]; close: () => Promise<void> }> => {
    const [x, y] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(undefined, { env: { ...wd.env } as NodeJS.ProcessEnv, workerFile: null, ...(allowed ? { allowedCorpora: allowed } : {}) }); const client = new Client({ name: 't', version: '0' }); await Promise.all([server.connect(x), client.connect(y)]);
    return { names: (await client.listTools()).tools.map((t) => t.name), call: async (n, a) => { const r = await client.callTool({ name: n, arguments: { cwd: wd.home, ...a } }) as { content: Array<{ text: string }> }; return rec(r.content[0]!.text); }, close: async () => { await client.close(); await server.close(); } };
  };
  it('a server limited to `handbook`: every tool, every argument, nothing of `vault`; the tools exist and answer as for an empty graph', async () => {
    seen.length = 0; const m = await open(['handbook']); try {
      expect(m.names).toEqual(expect.arrayContaining(['corpus_entity', 'corpus_related'])); await m.call('corpus_list', {});
      for (const q of [Q_VAULT, Q_BOTH, 'sop-900']) { await m.call('corpus_search', { query: q, all: true }); await m.call('corpus_search', { query: q, corpus: 'vault' }); await m.call('corpus_answer', { query: q, all: true }); await m.call('corpus_answer', { query: q, corpus: 'vault' }); }
      for (const a of [{ id: 'vault:term:quokka-coupling' }, { name: 'quokka coupling' }, { name: 'SOP-900', all: true }, { name: 'quokka coupling', corpus: 'vault' }, { id: 'vault:term:quokka-coupling', corpus: 'vault' }]) { const t = await m.call('corpus_entity', a); expect(JSON.parse(t).entity, JSON.stringify(a)).toBeUndefined(); }
      for (const d of ['vault:sop-900-secret-process.md', 'sop-900-secret-process.md', 'sop-900-secret-process.md:1-4']) { const r = JSON.parse(await m.call('corpus_related', { document: d, all: true })); expect(r.found, d).toBe(false); expect(r.graph.nodes).toEqual([]); }
      const hid = await m.call('corpus_entity', { name: 'quokka coupling', corpus: 'vault' }); const nev = await m.call('corpus_entity', { name: 'quokka coupling', corpus: 'zzz' }); expect(hid).toBe(nev);
    } finally { await m.close(); }
    for (const t of seen) expect(clean(t)).not.toMatch(CANARY);
  });
  it('positive control: an unrestricted server finds it', async () => { const m = await open(); try { expect(JSON.parse(await m.call('corpus_entity', { name: 'quokka coupling', all: true })).entity.library).toBe('vault'); expect(JSON.parse(await m.call('corpus_search', { query: Q_VAULT, all: true })).graph.nodes.length).toBeGreaterThan(0); } finally { await m.close(); } });
});

describe('HTTP', () => {
  it('a key for `handbook`: search, answer, the entity route, libraries and status: nothing of `vault`; a hidden entity is 404 with the body of one that never existed', async () => {
    seen.length = 0; const keysFile = path.join(wd.tmp, 'keys', 'allow.json'); const k1 = addKey(keysFile, { libraries: ['handbook'] }).key; const kAll = addKey(keysFile, { libraries: ['handbook', 'vault'] }).key;
    const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: wd.env, config: wd.cfg({}), keysFile, log: () => undefined }); const at = await srv.listen();
    try {
      const call = async (route: string, key: string, body?: unknown): Promise<{ status: number; text: string }> => { const r = await fetch(`http://127.0.0.1:${at.port}${route}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); const text = await r.text(); rec(text); return { status: r.status, text }; };
      for (const q of [Q_VAULT, Q_BOTH, 'sop-900']) { await call('/v1/search', k1, { query: q }); await call('/v1/search', k1, { query: q, library: 'vault' }); await call('/v1/answer', k1, { query: q }); await call(`/v1/search?q=${encodeURIComponent(q)}&shape=hosted`, k1); }
      await call('/v1/libraries', k1); await call('/v1/status', k1);
      const hidden = await call('/v1/entity/' + encodeURIComponent('vault:term:quokka-coupling'), k1); const never = await call('/v1/entity/' + encodeURIComponent('zzz:term:quokka-coupling'), k1); const gone = await call('/v1/entity/' + encodeURIComponent('handbook:term:quokka-coupling'), k1);
      expect(hidden.status).toBe(404); expect(hidden.text).toBe(never.text); expect(gone.text).toBe(never.text); for (const n of ['quokka coupling', 'sop-900', 'vault:document:sop-900']) expect((await call('/v1/entity/' + encodeURIComponent(n), k1)).status, n).toBe(404);
      for (const t of seen) expect(clean(t)).not.toMatch(CANARY);
      const ctl = await call('/v1/entity/' + encodeURIComponent('vault:term:quokka-coupling'), kAll); expect(ctl.status).toBe(200); expect(ctl.text).toMatch(/Quokka Coupling/); expect((await call('/v1/entity/' + encodeURIComponent('handbook:term:pin-gauge'), k1)).status).toBe(200);
    } finally { await srv.close(); }
  });
});

describe('command line', () => {
  // about ten command-line starts in one test: 3 s on a quiet machine, over the default 5 s on a loaded one (the release script runs the whole suite). The
  // limit is 20 s so that load cannot fail a release; what a command costs is measured by the validation loop's speed battery, not here.
  it('--corpus keeps entity, related, search and ask inside that library; the other library is not named', { timeout: 20_000 }, async () => {
    const cli = path.join(wd.tmp, 'cli-allow.mjs'); await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
    const run = (args: string[]): string => { const r = spawnSync(process.execPath, [cli, ...args], { cwd: wd.home, env: wd.env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 60000 }); return r.stdout + r.stderr; };
    const outs = [run(['entity', 'quokka coupling', '--corpus', 'handbook']), run(['entity', 'vault:term:quokka-coupling', '--corpus', 'handbook']), run(['entity', 'SOP-900', '--corpus', 'handbook', '--json']), run(['related', 'sop-900-secret-process.md', '--corpus', 'handbook']), run(['related', 'vault:sop-900-secret-process.md', '--corpus', 'handbook', '--json']),
      run(['search', Q_VAULT, '--corpus', 'handbook', '--json']), run(['ask', Q_VAULT, '--corpus', 'handbook', '--json']), run(['search', Q_VAULT, '--corpus', 'handbook'])];
    for (const o of outs.slice(0, 5)) expect(o).not.toMatch(/quokka coupling \(|"library": "vault"|d638/i); for (const o of outs) expect(o.replace(/Q?uokka coupling zebra glossary secret process|vault:term:quokka-coupling|vault:sop-900-secret-process\.md|quokka coupling|SOP-900|sop-900-secret-process\.md/gi, '')).not.toMatch(/zebra glossary|d638|companion|sop-901/i);
    expect(run(['entity', 'quokka coupling', '--corpus', 'vault'])).toMatch(/^term {2}Quokka Coupling/);
  });
});
