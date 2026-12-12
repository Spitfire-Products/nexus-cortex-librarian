// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.1.1: scope must be VISIBLE. A folder added with `add` is searched only from inside it; every surface (add, ask, search, status, doctor, the MCP tools) now says so,
// names what was and was not searched, and the scope of an existing library can be changed without remove + add.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadConfig } from '../src/config.js';
import { doctorReport, formatDoctor } from '../src/doctor.js';
import { openLibrary, planSearch } from '../src/library.js';
import { createLibrarianMCP } from '../src/mcp.js';
import { addCorpus, formatSetupSummary, setCorpusScope, SetupError } from '../src/setup.js';
import { libraryStatus, formatStatus } from '../src/status.js';
import { resetCaches } from '../src/store.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let scratch: string; let cliFile: string; let home: string; let env: NodeJS.ProcessEnv; let elsewhere: string; let handbook: string; let notes: string;
const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const FIRE = '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.\n';
const LOTO = '# Lockout tagout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.\n';
const Q = 'where do employees gather when the alarm sounds';

beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-scope-')));
  cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
beforeEach(() => {
  resetCaches();
  home = fs.mkdtempSync(path.join(scratch, 'home-'));
  handbook = path.join(home, 'work', 'handbook'); notes = path.join(home, 'work', 'notes'); elsewhere = path.join(home, 'elsewhere');
  w(path.join(handbook, 'fire.md'), FIRE); w(path.join(handbook, 'loto.md'), LOTO); w(path.join(notes, 'todo.md'), '# Todo\n\nBuy coffee filters for the break room and order new safety glasses.\n'); fs.mkdirSync(elsewhere, { recursive: true }); w(path.join(home, '.cortex', 'corpora.json'), '{ "builtin": false }\n');
  env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
});
const add = (p: string, o: Record<string, unknown> = {}) => addCorpus({ path: p, env, builtinDir: null, cwd: home, ...o });
const run = (args: string[], cwd = elsewhere) => spawnSync(process.execPath, [cliFile, ...args], { cwd, env, encoding: 'utf8', timeout: 30000 });
const cfg = (cwd = elsewhere) => loadConfig(env, cwd, null);

describe('add: two plain lines on where the library is searched from and how to reach it from elsewhere', () => {
  it('default (local): searched only from inside the folder; names --everywhere, scope <id> --everywhere, --corpus and --all', async () => {
    const s = await add(handbook); const t = formatSetupSummary(s); const lines = t.split('\n'); const last2 = lines.slice(-2);
    expect(last2[0]).toMatch(/searched from: only from inside .*handbook/); expect(last2[1]).toMatch(/from elsewhere:/);
    for (const flag of ['--everywhere', 'scope handbook --everywhere', '--corpus handbook', '--all']) expect(last2[1]).toContain(flag);
    expect(s.everywhere).toBe(false);
  });
  it('dry run says the same in the conditional', async () => { const t = formatSetupSummary(await add(handbook, { dryRun: true })); expect(t).toMatch(/would be searched from: only from inside/); expect(t).toContain('--everywhere'); });
  it('everywhere: says every directory and how to limit it', async () => { const t = formatSetupSummary(await add(handbook, { everywhere: true })); const last2 = t.split('\n').slice(-2); expect(last2[0]).toMatch(/searched from: every directory/); expect(last2[1]).toContain('scope handbook --local'); });
  it('project registry: says it is read only when you work from that folder itself', async () => { const t = formatSetupSummary(await add(handbook, { scope: 'project' })); expect(t).toMatch(/\.cortex\/corpora\.json/); expect(t.split('\n').slice(-2)[0]).toMatch(/only when you work from .*handbook/); });
  it('the CLI: an empty (unsupported-only) folder exits 3 on a dry run and on a real add, and registers nothing', () => {
    const d = path.join(home, 'office'); w(path.join(d, 'a.docx'), 'x'); w(path.join(d, 'b.pdf'), 'x');
    const dry = run(['add', d, '--dry-run']); expect(dry.status).toBe(3); expect(dry.stdout).toMatch(/NOTHING TO INDEX/); expect(dry.stdout).toMatch(/1 \.docx, 1 \.pdf|1 \.pdf, 1 \.docx/);
    const real = run(['add', d]); expect(real.status).toBe(3); expect(real.stderr).toMatch(/no empty library was registered/); expect(JSON.parse(fs.readFileSync(path.join(home, '.cortex', 'corpora.json'), 'utf8')).corpora ?? []).toEqual([]);
  });
  it('the CLI add prints those lines too', async () => { const r = run(['add', handbook]); expect(r.status).toBe(0); expect(r.stdout.trim().split('\n').slice(-2)[0]).toMatch(/searched from: only from inside/); });
});

describe('search and ask say which libraries were searched and which were not', () => {
  beforeEach(async () => { await add(handbook); await add(notes, { everywhere: true }); });
  it('planSearch: from elsewhere the handbook is not searched; --all / --corpus / inside reach it', () => {
    const c = cfg();
    const p = planSearch(c, { cwd: elsewhere }); expect(p.searched.map((x) => x.id)).toEqual(['notes']); expect(p.notSearched.map((x) => x.id)).toEqual(['handbook']);
    expect(planSearch(c, { cwd: elsewhere, all: true })).toMatchObject({ notSearched: [] }); expect(planSearch(c, { cwd: handbook }).notSearched).toEqual([]);
    expect(planSearch(c, { cwd: elsewhere, corpus: 'handbook' })).toMatchObject({ searched: [{ id: 'handbook' }], notSearched: [] });
  });
  it('CLI ask / search from elsewhere: a Searched line and a Not searched line naming the flag that includes it', () => {
    const a = run(['ask', Q]); expect(a.stdout).toMatch(/Searched: notes\./); expect(a.stdout).toMatch(/Not searched from here \(out of scope\): handbook\..*--all/s); expect(a.stdout).toMatch(/No passage in notes/);
    const s = run(['search', Q]); expect(s.stdout).toMatch(/Searched: notes\./); expect(s.stdout).toMatch(/Not searched from here \(out of scope\): handbook/);
    const hit = run(['ask', '--all', Q]); expect(hit.stdout).toMatch(/assembly point B/); expect(hit.stdout).toMatch(/Searched: handbook, notes\./); expect(hit.stdout).not.toMatch(/Not searched/);
    expect(run(['ask', '--corpus', 'handbook', Q]).stdout).toMatch(/Searched: handbook\./);
  });
  it('CLI ask --json carries searched / notSearched', () => { const j = JSON.parse(run(['ask', '--json', Q]).stdout); expect(j.searched).toEqual(['notes']); expect(j.notSearched.map((x: { id: string }) => x.id)).toEqual(['handbook']); });
  it('a no-match answer names the libraries and does not read like the library is empty', () => { const t = run(['ask', 'what is the quarterly dividend policy of the company']).stdout; expect(t).toMatch(/No passage in notes/); expect(t).toMatch(/try other words/i); });
});

describe('MCP tool results: searched / notSearched, reach hints, corpus_scope', () => {
  const connect = async (opts?: Parameters<typeof createLibrarianMCP>[1]) => { const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(undefined, { env, workerFile: null, ...opts }); const client = new Client({ name: 't', version: '0' }); await Promise.all([server.connect(a), client.connect(b)]); return { client, server, close: async () => { await client.close(); await server.close(); } }; };
  const call = async (client: Client, name: string, args: Record<string, unknown>) => { const r = await client.callTool({ name, arguments: args }) as { content: Array<{ text: string }>; isError?: boolean }; return { ...r, text: r.content[0]!.text }; };
  beforeEach(async () => { await add(handbook); });
  it('corpus_search returns { searched, notSearched, note, hits }; the note names the way in', async () => {
    const m = await connect(); const r = JSON.parse((await call(m.client, 'corpus_search', { query: Q, cwd: elsewhere })).text);
    expect(r.searched).toEqual([]); expect(r.notSearched[0]).toMatchObject({ id: 'handbook' }); expect(r.note).toMatch(/all: true/); expect(r.note).toMatch(/corpus: "handbook"/); expect(r.hits).toEqual([]);
    const all = JSON.parse((await call(m.client, 'corpus_search', { query: Q, cwd: elsewhere, all: true })).text); expect(all.searched).toEqual(['handbook']); expect(all.notSearched).toEqual([]); expect(all.hits[0]).toMatchObject({ corpus: 'handbook', file: 'fire.md' });
    await m.close();
  });
  it('corpus_answer ends with the Searched / Not searched lines in tool wording', async () => {
    const m = await connect(); const t = (await call(m.client, 'corpus_answer', { query: Q, cwd: elsewhere })).text; expect(t).toMatch(/Not searched from here \(out of scope\): handbook/); expect(t).toMatch(/all: true/); await m.close();
  });
  it('corpus_list carries everywhere and a reach hint on libraries that are out of scope here', async () => {
    const m = await connect(); const l = JSON.parse((await call(m.client, 'corpus_list', { cwd: elsewhere })).text); const h = l.find((x: { id: string }) => x.id === 'handbook');
    expect(h).toMatchObject({ inScope: false, everywhere: false }); expect(h.reach).toMatch(/corpus: "handbook"/); const inside = JSON.parse((await call(m.client, 'corpus_list', { cwd: handbook })).text).find((x: { id: string }) => x.id === 'handbook'); expect(inside.reach).toBeUndefined(); await m.close();
  });
  it('corpus_scope toggles an existing library; read-only servers do not have it; descriptions say WHEN to use each tool', async () => {
    const m = await connect(); const tools = (await m.client.listTools()).tools; const d = (n: string) => tools.find((t) => t.name === n)!.description!;
    expect(tools.map((t) => t.name).sort()).toEqual(['corpus_add', 'corpus_answer', 'corpus_list', 'corpus_refresh', 'corpus_remove', 'corpus_scope', 'corpus_search']);
    expect(d('corpus_answer')).toMatch(/FIRST/); expect(d('corpus_search')).toMatch(/passages/); expect(d('corpus_list')).toMatch(/out of scope|inScope/); expect(d('corpus_add')).toMatch(/scopeNote/); expect(d('corpus_add')).toMatch(/Add a document library: set up a library on a folder/); expect(d('corpus_scope')).toMatch(/Change where an EXISTING library is searched from \(its scope\)/);   // plain words a SearchTools query uses ("add a library", "change where a library is searched")
    const r = JSON.parse((await call(m.client, 'corpus_scope', { id: 'handbook', everywhere: true })).text); expect(r).toMatchObject({ id: 'handbook', everywhere: true, changed: true });
    expect(JSON.parse((await call(m.client, 'corpus_search', { query: Q, cwd: elsewhere })).text).hits[0]).toMatchObject({ corpus: 'handbook' });
    await m.close();
    const ro = await connect({ readOnly: true }); expect((await ro.client.listTools()).tools.map((t) => t.name)).not.toContain('corpus_scope'); await ro.close();
  });
  it('corpus_add result carries scopeNote', async () => { const m = await connect(); const r = JSON.parse((await call(m.client, 'corpus_add', { path: notes })).text); expect(r.scopeNote).toHaveLength(2); expect(r.scopeNote[0]).toMatch(/only from inside/); await m.close(); });
});

describe('scope <id> --everywhere | --local (change an existing library without remove + add)', () => {
  it('setCorpusScope round-trips and keeps the rest of the entry; unknown, built-in and rootless are explained', async () => {
    await add(handbook); const file = path.join(home, '.cortex', 'corpora.json'); const before = JSON.parse(fs.readFileSync(file, 'utf8')).corpora[0];
    const on = await setCorpusScope('handbook', true, { env, builtinDir: null, cwd: home }); expect(on).toMatchObject({ changed: true, everywhere: true }); expect(JSON.parse(fs.readFileSync(file, 'utf8')).corpora[0]).toMatchObject({ ...before, everywhere: true });
    expect((await setCorpusScope('handbook', true, { env, builtinDir: null, cwd: home })).changed).toBe(false);
    const off = await setCorpusScope('handbook', false, { env, builtinDir: null, cwd: home }); expect(off.everywhere).toBe(false); expect('everywhere' in JSON.parse(fs.readFileSync(file, 'utf8')).corpora[0]).toBe(false);
    await expect(setCorpusScope('nope', true, { env, builtinDir: null, cwd: home })).rejects.toMatchObject({ code: 'not-found' });
    w(path.join(home, 'legacy.json'), JSON.stringify({ corpora: [{ id: 'old', paths: [notes] }] })); const legacyEnv = { ...env, LIBRARIAN_CONFIG: path.join(home, 'legacy.json') } as NodeJS.ProcessEnv;
    expect((await setCorpusScope('old', true, { env: legacyEnv, builtinDir: null, cwd: home })).message).toMatch(/already searched from every directory/);
    await expect(setCorpusScope('old', false, { env: legacyEnv, builtinDir: null, cwd: home })).rejects.toBeInstanceOf(SetupError);
  });
  it('the CLI: scope <id> --everywhere then scope shows it; scope <id> alone is a usage error; --local undoes it', async () => {
    await add(handbook);
    expect(run(['scope', 'handbook']).status).toBe(2);
    const r = run(['scope', 'handbook', '--everywhere']); expect(r.status).toBe(0); expect(r.stdout).toMatch(/searched from every directory/i);
    expect(run(['scope']).stdout).toMatch(/From .*elsewhere, a question searches: handbook\./);
    expect(run(['scope', 'handbook', '--local']).stdout).toMatch(/only from inside/); expect(run(['scope']).stdout).toMatch(/Not searched from here: handbook/);
  });
});

describe('status lists every library; doctor lists every library and words the summary exactly', () => {
  beforeEach(async () => { await add(handbook); await add(notes, { everywhere: true }); });
  it('libraryStatus: id, root, in scope here, everywhere, files, last indexed', () => {
    const s = libraryStatus(elsewhere, { env, builtinDir: null }); expect(s.registered).toBe(2); expect(s.searchedHere).toBe(1);
    expect(s.libraries.find((l) => l.id === 'handbook')).toMatchObject({ root: handbook, inScope: false, everywhere: false, files: 2 }); expect(s.libraries.find((l) => l.id === 'notes')).toMatchObject({ inScope: true, everywhere: true, files: 1 });
    expect(s.libraries[0]!.lastIndexed).toMatch(/^\d{4}-\d\d-\d\dT/);
    const t = formatStatus(s); expect(t).toMatch(/2 libraries registered; a question from .*elsewhere searches 1/); expect(t).toMatch(/handbook[^\n]*in scope here: no[^\n]*everywhere: no[^\n]*2 files[^\n]*indexed 2/); expect(t).toMatch(/--all/);
  });
  it('CLI status and status --json', () => { expect(run(['status']).stdout).toMatch(/notes[^\n]*in scope here: yes/); expect(JSON.parse(run(['status', '--json']).stdout).libraries).toHaveLength(2); });
  it('doctor from elsewhere: checks notes, lists handbook as "not checked here (out of scope; use --all)", and the sentence says N of M', () => {
    const r = doctorReport(cfg(), { env, cwd: elsewhere }); expect(r.libraries.map((l) => [l.id, l.state])).toEqual([['handbook', 'not-checked'], ['notes', 'absent']]);
    const t = formatDoctor(r); expect(t).toMatch(/handbook\s+not checked here \(out of scope; use --all\)/); expect(t).toMatch(/notes\s+absent/); expect(t).not.toMatch(/for every library checked/);
    expect(t).toMatch(/word matching only/);
  });
  it('doctor: all registered checked and working says "all N registered libraries"; some unchecked says "N of M ... Not checked:"', () => {
    const fake = path.join(home, 'sgrep'); fs.writeFileSync(fake, '#!/bin/sh\necho "[]"\n'); fs.chmodSync(fake, 0o755);
    const e2 = { ...env, SGREP: fake } as NodeJS.ProcessEnv;
    const part = formatDoctor(doctorReport(cfg(), { env: e2, cwd: elsewhere })); expect(part).toMatch(/Semantic search is working \(or off by choice\) for 1 of 2 registered libraries \(notes\)\. Not checked: handbook \(out of scope here; run with --all to check them\)\./);
    const full = formatDoctor(doctorReport(cfg(), { env: e2, cwd: elsewhere, all: true })); expect(full).toMatch(/for all 2 registered libraries \(handbook, notes\)\./); expect(full).not.toMatch(/Not checked/);
  });
  it('doctor --json carries libraries[]', () => { const j = JSON.parse(run(['doctor', '--json']).stdout); expect(j.libraries).toHaveLength(2); expect(j.libraries[0]).toHaveProperty('state'); });
  it('openLibrary.list exposes everywhere', () => { expect(openLibrary(cfg(), env).list({ cwd: elsewhere }).find((c) => c.id === 'notes')).toMatchObject({ everywhere: true, inScope: true }); });
});
