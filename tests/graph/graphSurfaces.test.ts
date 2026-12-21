// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The faces of the entity graph: the command line (`index`, `search`, `ask`, `entity`, `related`, `status`, `doctor`, `--help`), the MCP tools, the programmatic API and the HTTP server, over the invented manual set. The command
// line is run as a child process on a bundle of src/cli.ts; the server listens on 127.0.0.1, port 0, and is closed in the test that opened it. HOME and the store are folders made with mkdtempSync under os.tmpdir().
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarian } from '../../src/api.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { HOSTILE, makeGWorld, w as put, type GWorld } from './fixture.js';

const pkg = path.resolve(import.meta.dirname, '../..'); let wd: GWorld; let cli: string;
const reg = (graph: Record<string, unknown> | null, extra: Record<string, unknown> = {}): void => put(path.join(wd.home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: wd.store, ...(graph ? { graph } : {}), ...extra, corpora: [{ id: 'handbook', title: 'Handbook', paths: [wd.docs], semantic: false }, { id: 'vault', title: 'Vault', paths: [wd.docs2], semantic: false }] }));
const run = (args: string[], env: Record<string, string> = {}): { code: number | null; out: string; err: string } => { const r = spawnSync(process.execPath, [cli, ...args], { cwd: wd.home, env: { ...wd.env, ...env } as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 60000 }); return { code: r.status, out: r.stdout, err: r.stderr }; };
beforeAll(async () => {
  wd = makeGWorld(); put(path.join(wd.docs, 'notes/hostile.md'), HOSTILE); cli = path.join(wd.tmp, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  reg({}); expect(run(['index']).code).toBe(0);
}, 120000);
afterAll(() => wd.cleanup());
const Q = 'pin gauge lockout press';

describe('command line', () => {
  it('index prints the graph line (and "up to date" the second time); the files are there with mode 0600', () => {
    reg({}); const a = run(['index', 'handbook', '--force']); expect(a.out).toMatch(/handbook: entity graph made: \d+ entities, \d+ relations; 6 documents in the library; 1 other document number is cited but is not a file here \(rules v3; 6 read now, 0 unchanged\)/); const b = run(['index', 'handbook']); expect(b.out).toMatch(/handbook: entity graph up to date: .*0 read now, 6 unchanged/);
    expect(fs.statSync(path.join(wd.store, 'handbook', 'graph.json')).mode & 0o777).toBe(0o600);
  });
  it('search --json carries graph and related; the text carries two lines; the passages are those of a search without a block', () => {
    const j = JSON.parse(run(['search', Q, '--json', '--all']).out); expect(Object.keys(j)).toEqual(expect.arrayContaining(['hits', 'graph', 'related'])); expect(j.graph.nodes.length).toBeGreaterThan(0); expect(j.related.length).toBeGreaterThan(0);
    const t = run(['search', Q, '--all']).out; expect(t).toMatch(/Entities in these passages: .*term Pin Gauge/); expect(t).toMatch(/Related documents: /);
    reg(null); const plain = JSON.parse(run(['search', Q, '--json', '--all']).out); reg({}); expect(plain).not.toHaveProperty('graph'); expect(j.hits).toEqual(plain.hits);
  });
  it('ask --json carries graph and related, and the answer is the one without a block (the prompt is passages only)', () => {
    const a = JSON.parse(run(['ask', Q, '--json', '--all']).out); reg(null); const b = JSON.parse(run(['ask', Q, '--json', '--all']).out); reg({}); expect(a.graph.nodes.length).toBeGreaterThan(0); expect(a.related).toBeDefined(); expect(b).not.toHaveProperty('graph');
    expect(a.answer).toEqual(b.answer); expect(a.sources).toEqual(b.sources); expect(a.hits).toEqual(b.hits); expect(run(['ask', Q, '--all']).out).toMatch(/Entities in these passages:/);
  });
  it('entity: by name and by id, text and --json; related: a document and a passage', () => {
    const t = run(['entity', 'pin gauge', '--corpus', 'handbook']); expect(t.code).toBe(0); expect(t.out).toMatch(/^term {2}Pin Gauge {2}\(handbook:term:pin-gauge\)/); expect(t.out).toMatch(/named in 4 passages of \d+ documents/); expect(t.out).toMatch(/documents: .*SOP-201/);
    const j = JSON.parse(run(['entity', 'handbook:term:pin-gauge', '--json']).out); expect(j.entity.id).toBe('handbook:term:pin-gauge'); expect(JSON.parse(run(['entity', 'FAI', '--json']).out).entity.aliases).toEqual(['FAI']);
    expect(run(['entity', 'nothing like this']).out).toMatch(/^No entity "nothing like this"/);
    const r = run(['related', 'handbook:procedures/SOP-114-lockout-tagout.md:6-12']); expect(r.code).toBe(0); expect(r.out).toMatch(/^Related to handbook:procedures\/SOP-114-lockout-tagout.md, lines 6-12\n {2}Entities in these passages: .*ISO 45001:2018/);
    expect(JSON.parse(run(['related', 'manuals/press-manual.md', '--json', '--corpus', 'handbook']).out).found).toBe(true); expect(run(['entity']).code).toBe(2); expect(run(['related']).code).toBe(2);
  });
  it('--corpus keeps both verbs inside that library', () => {
    expect(run(['entity', 'quokka coupling', '--corpus', 'handbook']).out).toMatch(/^No entity/); expect(run(['entity', 'quokka coupling', '--corpus', 'vault']).out).toMatch(/^term {2}Quokka Coupling/);
    expect(run(['entity', 'vault:term:quokka-coupling', '--corpus', 'handbook']).out).toMatch(/^No entity/); expect(run(['related', 'sop-900-secret-process.md', '--corpus', 'handbook']).out).toMatch(/^No document/); expect(run(['entity', 'x', '--corpus', 'nope']).code).toBe(3);
  });
  it('a name with markup and control characters comes back as one line of plain text; the JSON stays valid', () => {
    const t = run(['entity', 'Bad Term', '--corpus', 'handbook']); expect(t.out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f\u2028\u202a-\u202e]/); expect(t.out).toMatch(/^term {2}Bad Term/);
    const j = run(['entity', 'img src=x onerror=alert(1)', '--json', '--corpus', 'handbook']); expect(() => JSON.parse(j.out)).not.toThrow(); expect(j.out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/);
    const s = run(['search', 'bidirectional mark escape sequence defined term', '--all']).out; const g = s.split('\n').filter((l) => /^(Entities in these passages|Related documents):/.test(l)); expect(g.length).toBeGreaterThan(0); for (const l of g) expect(l).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f\u2028\u202a-\u202e]/);   // (the passages themselves print as the package always printed them; the graph lines are plain text)
  });
  it('status and doctor say it; --help shows the verbs only with a block', () => {
    expect(run(['status']).out).toMatch(/entity graph \(rules\) built: \d+ entities, \d+ relations; \d+ documents in the library(?:; \d+ other document numbers? (?:is|are) cited but (?:is|are) not (?:a file|files) here)? \(rules v3, made \d{4}.*; not truncated\)/); expect(run(['doctor', '--all']).out).toMatch(/entity graph \(rules\) built/);
    expect(run(['--help']).out).toMatch(/Entity graph \(a "graph" block is configured/); reg(null); expect(run(['--help']).out).not.toMatch(/Entity graph/); expect(run(['entity', 'x']).err).toMatch(/unknown command "entity"/); reg({});
  });
  it('an invalid block: index says why (exit 3), entity says the graph is not available (exit 3), search carries no graph; the kill switch: the same, with its reason', () => {
    reg({ mode: 'model' }); const i = run(['index', 'handbook']); expect(i.out).toMatch(/handbook: entity graph not made: mode must be "rules"/); expect(i.code).toBe(3); const e = run(['entity', 'x']); expect(e.code).toBe(3); expect(e.err).toMatch(/not available: mode must be "rules"/); expect(JSON.parse(run(['search', Q, '--json']).out)).not.toHaveProperty('graph');
    reg({}); const k = run(['entity', 'x'], { LIBRARIAN_NO_GRAPH: '1' }); expect(k.code).toBe(3); expect(k.err).toMatch(/LIBRARIAN_NO_GRAPH=1/); expect(JSON.parse(run(['search', Q, '--json'], { LIBRARIAN_NO_GRAPH: '1' }).out)).not.toHaveProperty('graph'); expect(run(['index', 'handbook'], { LIBRARIAN_NO_GRAPH: '1' }).out).not.toMatch(/entity graph/);
  });
});

describe('MCP', () => {
  let client: Client; let server: ReturnType<typeof createLibrarianMCP>;
  const open = async (env: Record<string, string> = {}, opts: Record<string, unknown> = {}): Promise<void> => { const [a, b] = InMemoryTransport.createLinkedPair(); server = createLibrarianMCP(undefined, { env: { ...wd.env, ...env } as NodeJS.ProcessEnv, workerFile: null, ...opts }); client = new Client({ name: 't', version: '0' }); await Promise.all([server.connect(a), client.connect(b)]); };
  const close = async (): Promise<void> => { await client.close(); await server.close(); };
  const call = async (name: string, args: Record<string, unknown>): Promise<{ text: string; isError?: boolean }> => { const r = await client.callTool({ name, arguments: { cwd: wd.home, ...args } }) as { content: Array<{ text: string }>; isError?: boolean }; return { text: r.content[0]!.text, ...(r.isError ? { isError: true } : {}) }; };
  it('corpus_search carries graph and related; corpus_answer ends with the entity lines; the tool list has the two tools, with the input names the descriptions give', async () => {
    reg({}); await open(); try {
      const names = (await client.listTools()).tools; expect(names.map((t) => t.name)).toEqual(expect.arrayContaining(['corpus_entity', 'corpus_related'])); expect(Object.keys((names.find((t) => t.name === 'corpus_entity')!.inputSchema as { properties: object }).properties).sort()).toEqual(['all', 'corpus', 'cwd', 'id', 'name']);
      const s = JSON.parse((await call('corpus_search', { query: Q, all: true })).text); expect(s.graph.nodes.length).toBeGreaterThan(0); expect(Array.isArray(s.related)).toBe(true); expect(s.hits.length).toBeGreaterThan(0);
      expect((await call('corpus_answer', { query: Q, all: true })).text).toMatch(/\nEntities in these passages: .*Pin Gauge/);
    } finally { await close(); }
  });
  it('corpus_entity by id and by name, corpus_related for a document and a passage; no id and no name is an error; they are refused without a block', async () => {
    reg({}); await open(); try {
      const byId = JSON.parse((await call('corpus_entity', { id: 'handbook:term:pin-gauge' })).text); expect(byId.entity.name).toBe('Pin Gauge'); const byName = JSON.parse((await call('corpus_entity', { name: 'fai', all: true })).text); expect(byName.entity.id).toBe('handbook:term:first-article-inspection');
      expect(JSON.parse((await call('corpus_entity', { name: 'quokka coupling', corpus: 'handbook' })).text).entity).toBeUndefined(); const miss = await call('corpus_entity', {}); expect(miss.isError).toBe(true);
      const r = JSON.parse((await call('corpus_related', { document: 'handbook:procedures/SOP-114-lockout-tagout.md:6-12' })).text); expect(r.found).toBe(true); expect(r.graph.nodes.some((n: { hit?: boolean }) => n.hit)).toBe(true);
    } finally { await close(); }
    reg(null); await open(); try { await expect(client.callTool({ name: 'corpus_entity', arguments: { name: 'x' } })).resolves.toMatchObject({ isError: true }); } finally { await close(); }
  });
  it('in a read-only server both tools work and read only; with a kill switch they are gone', async () => {
    reg({}); await open({ LIBRARIAN_READONLY: '1' }); try { expect((await client.listTools()).tools.map((t) => t.name)).toEqual(expect.arrayContaining(['corpus_entity', 'corpus_related'])); expect(JSON.parse((await call('corpus_entity', { name: 'pin gauge', all: true })).text).entity.id).toBe('handbook:term:pin-gauge'); } finally { await close(); }
    await open({ LIBRARIAN_NO_GRAPH: '1' }); try { const n = (await client.listTools()).tools.map((t) => t.name); expect(n).not.toContain('corpus_entity'); expect(JSON.parse((await call('corpus_search', { query: Q, all: true })).text)).not.toHaveProperty('graph'); } finally { await close(); }
  });
  it('hostile names in a result are text in valid JSON', async () => {
    reg({}); await open(); try { const t = (await call('corpus_entity', { name: 'Bad Term', all: true })).text; expect(() => JSON.parse(t)).not.toThrow(); expect(t).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f\u202e]/); } finally { await close(); }
  });
});

describe('programmatic API', () => {
  const api = (graph: Record<string, unknown> | null = {}, opts: Record<string, unknown> = {}) => createLibrarian({ config: wd.cfg(graph), env: wd.env, cwd: wd.home, ...opts });
  it('search and answer carry graph and related (and a note when a library has no graph yet); the contract keys are still there', async () => {
    const a = api(); const s = await a.search(Q, { all: true }); expect(s.graph!.nodes.length).toBeGreaterThan(0); expect(s.related!.length).toBeGreaterThan(0); expect(s.hits[0]).toHaveProperty('docKey'); expect(s).not.toHaveProperty('graphNote');
    const r = await a.answer(Q, { all: true }); expect(r.graph!.nodes.length).toBeGreaterThan(0); expect(r.answer.text.length).toBeGreaterThan(5);
    const none = await api(null).search(Q, { all: true }); expect(none).not.toHaveProperty('graph'); expect(none).not.toHaveProperty('related'); expect((await api(null).answer(Q, { all: true }))).not.toHaveProperty('graph');
    const fresh = makeGWorld(); try { const f = await createLibrarian({ config: fresh.cfg({}), env: fresh.env, cwd: fresh.home }).search(Q, { all: true }); expect(f.graph).toEqual({ nodes: [], edges: [] }); expect(f.graphNote).toMatch(/has no entity graph yet/); } finally { fresh.cleanup(); }
  });
  it('entity and related: by id, name, document, passage; an unknown library is unknown_corpus; without a block the empty result with a note', async () => {
    const a = api(); expect((await a.entity('handbook:term:pin-gauge')).entity!.mentions).toBe(4); expect((await a.entity('first article inspection', { corpus: 'handbook' })).entity!.aliases).toEqual(['FAI']);
    expect((await a.related('manuals/press-manual.md', { corpus: 'handbook' })).found).toBe(true); expect((await a.related('handbook:manuals/press-manual.md:1-3')).target!.passage).toBe('1-3');
    await expect(a.entity('x', { corpus: 'nope' })).rejects.toMatchObject({ code: 'unknown_corpus' }); await expect(a.entity('')).rejects.toMatchObject({ code: 'invalid_argument' }); await expect(a.related(5 as unknown as string)).rejects.toMatchObject({ code: 'invalid_argument' });
    const off = api(null); expect((await off.entity('pin gauge')).note).toMatch(/No entity graph is configured/); expect((await off.related('x.md')).found).toBe(false);
  });
  it('refresh makes the graph and reports it; doctor and list carry it', async () => {
    const fresh = makeGWorld(); try { const a = createLibrarian({ config: fresh.cfg({}), env: fresh.env, cwd: fresh.home }); const r = await a.refresh('handbook'); expect(r.graph).toMatchObject({ state: 'built', documents: 5, truncated: false, reextracted: 5 }); expect((await a.refresh('handbook')).graph).toMatchObject({ state: 'unchanged' });
      expect((await a.doctor('handbook')).corpora[0]!.graph).toMatchObject({ state: 'built' }); expect((await a.list())[0]!.nextLevel).toBeDefined(); expect(await createLibrarian({ config: fresh.cfg(null), env: fresh.env, cwd: fresh.home }).refresh('vault').then((x) => x)).not.toHaveProperty('graph'); } finally { fresh.cleanup(); }
  });
});

describe('HTTP', () => {
  async function withServer(graph: Record<string, unknown> | null, libraries: string[], fn: (call: (route: string, o?: { key?: string; body?: unknown }) => Promise<{ status: number; json: any; text: string }>, key: string) => Promise<void>): Promise<void> {
    const keysFile = path.join(wd.tmp, 'keys', 'k.json'); const key = addKey(keysFile, { libraries }).key; const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: wd.env, config: wd.cfg(graph), keysFile, log: () => undefined }); const at = await srv.listen();
    try {
      const call = async (route: string, o: { key?: string; body?: unknown } = {}) => { const k = 'key' in o ? o.key : key; const r = await fetch(`http://127.0.0.1:${at.port}${route}`, { method: o.body ? 'POST' : 'GET', headers: { ...(k ? { authorization: `Bearer ${k}` } : {}), ...(o.body ? { 'content-type': 'application/json' } : {}) }, ...(o.body ? { body: JSON.stringify(o.body) } : {}) }); const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ } return { status: r.status, json, text }; };
      await fn(call, key);
    } finally { await srv.close(); }
  }
  it('search and answer carry graph and related; GET /v1/entity/<id> returns the entity; 404 for one that is not there; 401 without a key; the route is unknown without a block', async () => {
    await withServer({}, ['handbook', 'vault'], async (call) => {
      const s = await call('/v1/search', { body: { query: Q, k: 4 } }); expect(s.status).toBe(200); expect(s.json.graph.nodes.length).toBeGreaterThan(0); expect(s.json.related.length).toBeGreaterThan(0); expect(s.json.hits[0].cite).toBeDefined(); expect((await call('/v1/answer', { body: { query: Q } })).json.graph).toBeDefined();
      const h = await call('/v1/search', { body: { query: Q, shape: 'hosted' } }); expect(h.json.results.length).toBeGreaterThan(0); expect(h.json.graph.nodes).toBeDefined();
      const e = await call('/v1/entity/' + encodeURIComponent('handbook:term:pin-gauge')); expect(e.status).toBe(200); expect(e.json.entity.id).toBe('handbook:term:pin-gauge'); expect(e.json.documents.length).toBeGreaterThan(0); expect(e.text).not.toContain(wd.tmp);
      expect((await call('/v1/entity/handbook:term:pin-gauge')).status).toBe(200); expect((await call('/v1/entity/handbook:term:nope')).status).toBe(404); expect((await call('/v1/entity/', {})).status).toBe(404); expect((await call('/v1/entity/%00', {})).status).toBe(404);
      expect((await call('/v1/entity/handbook:term:pin-gauge', { key: '' })).status).toBe(401); expect((await call('/v1/entity/handbook:term:pin-gauge', { key: 'wrong' })).status).toBe(401);
    });
    await withServer(null, ['handbook'], async (call) => { const e = await call('/v1/entity/handbook:term:pin-gauge'); expect(e.status).toBe(404); expect(e.json).toEqual({ error: 'not_found', message: 'No such route.' }); expect((await call('/v1/search', { body: { query: Q } })).json).not.toHaveProperty('graph'); });
  });
});
