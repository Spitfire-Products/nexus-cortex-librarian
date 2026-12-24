// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// What the pre-publish validation found, through the real faces: a private key cut across passages, metadata values, entity ids made from headings, a value on the line after its label, the two tiers per reader with the
// answer mapped back, `--reader=agent`, hostile text, and the policy line of status / doctor. The command line is a build of src/cli.ts; the models are a capture server on 127.0.0.1. All values are invented and every
// key-shaped string and mail address is put together at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { fakeVector } from '../embedding/fakeEmbeddingServer.js';
import { docxFixture } from '../extract/helpers.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/';
let seed = 7;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string = ALPHABET): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const code = (): string => String(100000 + rand(899999));
const keyLine = (): string => chars(61) + 'aB7';
const BEGIN = ['-----BEGIN RSA', ' PRIVATE KEY-----'].join(''); const END = ['-----END RSA', ' PRIVATE KEY-----'].join('');

const DOCX_KEY = Array.from({ length: 49 }, keyLine); const MD_KEY = Array.from({ length: 60 }, keyLine);
const META = { wifi: 'Wm4#' + chars(8, 'abcdef') + 'Tz', entry: code(), addr: `27 ${chars(8, 'ghjkmnpq')} Crescent`, born: '14/11/1968' };
const HEAD = { gate: code(), password: 'Vq7#' + chars(8, 'rstuvwxy') + '1Z', mail: [chars(7, 'bcdfg'), 'example.test'].join('@') };
const NEXT = { door: code(), password: 'Zt5!' + chars(8, 'hjklmnp') + '2Q' };
const ALARM = code();

const CARD = `# Staff card\n\nDocument No: SC-100\nWifi password: ${META.wifi}\nDoor code: ${META.entry}\nHome address: ${META.addr}\nDate of birth: ${META.born}\n\n## Station metaword\n\nmetaword handover notes only.\n`;
const SHIFT = `# Shift\n\n## Station headword\n\n### Gate code ${HEAD.gate}\n\nUse the north gate headword.\n\n### Password: ${HEAD.password}\n\nFor the kiosk headword.\n\n### Contact ${HEAD.mail}\n\nNight shift headword.\n`;
const WRAP = `# Store\n\n## Station nextword\n\nnextword notes. The door code for the north store is\n${NEXT.door}.\n\nThe nextword kiosk.\n\nPassword:\n\n${NEXT.password}\n`;
const ALARMS = `# Alarms\n\n## Station alarmword\n\nalarmword panel: the alarm code is ${ALARM}.\n`;
const MD = `# Exported\n\n## Station keyword\n\nkeyword exported deploy key.\n\n${BEGIN}\n${Array.from({ length: 6 }, (_, i) => MD_KEY.slice(i * 10, i * 10 + 10).join('\n')).join('\n\n')}\n${END}\n`;

interface Captured { route: string; body: string }
let captured: Captured[] = []; let port = 0;
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8'); const route = req.url ?? ''; captured.push({ route, body });
    const j = JSON.parse(body) as { input?: string[]; documents?: string[] };
    const send = (o: unknown): void => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (route.endsWith('/embeddings')) return send({ data: j.input!.map((t, index) => ({ index, embedding: fakeVector(t, 256) })) });
    if (route.endsWith('/rerank')) return send({ results: j.documents!.map((_, index) => ({ index, relevance_score: 1 / (index + 1) })) });
    // the answer model repeats every placeholder with a letter it was given
    send({ choices: [{ message: { content: `ECHO ${[...new Set(body.match(/\[(?:SECRET|PERSONAL):[a-z-]+:[A-Z]+\]/g) ?? [])].join(' ')} [1].` } }] });
  });
});

let tmp: string; let cli: string; let n = 0;
interface World { home: string; env: NodeJS.ProcessEnv }
function world(docs: Record<string, string | Uint8Array>, corpus: Record<string, unknown> = {}, top: Record<string, unknown> = {}): World {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), text);
  const base = `http://127.0.0.1:${port}`;
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({
    builtin: false, storeDir: path.join(home, 'store'), embedding: { baseUrl: `${base}/v1`, model: 'fake-embed' }, rerank: { baseUrl: base, model: 'fake-rerank' },
    answer: { provider: 'openai-compatible', baseUrl: `${base}/v1`, model: 'fake-chat' }, ...top, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir], extensions: ['.md', '.docx', '.txt'], extract: ['.docx'], ...corpus }],
  }));
  return { home, env: { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } };
}
const run = (w: World, args: string[], env: Record<string, string> = {}): Promise<{ status: number | null; out: string; err: string; ms: number }> => new Promise((resolve) => {
  const t0 = Date.now(); const p = spawn(process.execPath, [cli, ...args], { cwd: w.home, env: { ...w.env, ...env } });
  let out = ''; let err = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err += c; }); p.on('close', (status) => resolve({ status, out, err, ms: Date.now() - t0 }));
});
async function mcp(w: World, calls: Array<[string, Record<string, unknown>]>): Promise<string[]> {
  const [a, b] = InMemoryTransport.createLinkedPair(); const m = createLibrarianMCP(undefined, { env: w.env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
  const cwd = process.cwd(); process.chdir(w.home);
  try {
    await Promise.all([m.connect(a), client.connect(b)]);
    const out: string[] = [];
    for (const [name, args] of calls) out.push(((await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text);
    await client.close(); await m.close(); return out;
  } finally { process.chdir(cwd); }
}
async function served(w: World, gets: string[]): Promise<string[]> {
  const keys = path.join(w.home, 'keys.json'); const key = addKey(keys, { libraries: ['handbook'] }).key;
  const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: w.env, cwd: w.home, keysFile: keys, log: () => undefined });
  const at = await srv.listen(); const out: string[] = [];
  for (const g of gets) out.push(await (await fetch(`http://127.0.0.1:${at.port}${g}`, { headers: { authorization: `Bearer ${key}` } })).text());
  await srv.close(); return out;
}
/** Is a value, or any 8 characters of a long one, in one of the texts? */
const seen = (texts: string[], v: string): boolean => texts.some((t) => { if (v.length < 20) return t.includes(v); for (let i = 0; i + 8 <= v.length; i += 4) if (t.includes(v.slice(i, i + 8))) return true; return false; });
const count = (texts: string[], values: string[]): number => values.filter((v) => seen(texts, v)).length;
const AGENT = { CORTEX_TOOL_PARENT_DEPTH: '1' };

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-slice1a-'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); port = (server.address() as { port: number }).port;
  cli = path.join(tmp, 'cli.mjs');
  await esbuild.build({ bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', absWorkingDir: pkg, banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' }, entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli });
}, 120000);
afterAll(async () => { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('a private key cut across passages', () => {
  it('no line of it reaches the embedder, the reranker, the answer model, MCP or an agent: a Word file and a Markdown file', async () => {
    const paras = ['Deploy key, pasted from the server.', BEGIN, ...DOCX_KEY, END].map((t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`).join('');
    const w = world({ 'key.docx': docxFixture({ body: paras }), 'exported.md': MD });
    captured = []; const index = await run(w, ['index']); expect(index.status, index.err).toBe(0);
    const questions = ['deploy key pasted from the server', 'keyword exported deploy key'];
    const out: string[] = [];
    for (const q of questions) { out.push((await run(w, ['search', q, '--json', '-k', '20'], AGENT)).out, (await run(w, ['ask', q, '--json', '-k', '20'], AGENT)).out, (await run(w, ['ask', q, '-k', '20'])).out); }
    out.push(...await mcp(w, questions.flatMap((q) => [['corpus_search', { query: q, k: 20 }], ['corpus_answer', { query: q, k: 20 }]] as Array<[string, Record<string, unknown>]>)));
    out.push(...await served(w, questions.map((q) => `/v1/search?q=${encodeURIComponent(q)}&k=20`)));
    const bodies = captured.map((c) => c.body);
    expect(captured.some((c) => c.route.endsWith('/rerank'))).toBe(true); expect(captured.some((c) => c.route.endsWith('/chat/completions'))).toBe(true);
    console.log(`[slice1a] split key: ${bodies.length} request bodies, ${out.length} results; lines seen: docx ${count([...bodies, ...out], DOCX_KEY)} of 49, markdown ${count([...bodies, ...out], MD_KEY)} of 60`);
    expect(count([...bodies, ...out], DOCX_KEY)).toBe(0); expect(count([...bodies, ...out], MD_KEY)).toBe(0);
    expect(bodies.join('')).toContain('[SECRET:key-material]');
  }, 120000);
});

describe('metadata values are declared columns: the field name or its label is the header', () => {
  const FIELDS = { metadata: { sources: ['header', 'page1'], fields: { wifi: { labels: ['Wifi password'] }, entry: { labels: ['Door code'] }, addr: { labels: ['Home address'] }, born: { labels: ['Date of birth'] } } } };
  it('MCP, the agent command line and HTTP hold none of the four; a person at the command line sees all but the password', async () => {
    const w = world({ 'card.md': CARD }, FIELDS); captured = []; expect((await run(w, ['index'])).status).toBe(0);
    const q = 'metaword handover';
    const out: string[] = [...await mcp(w, [['corpus_search', { query: q }], ['corpus_answer', { query: q }]])];
    for (const a of [['documents', 'handbook', '--json'], ['documents', 'handbook', '--csv'], ['documents', 'handbook'], ['search', q, '--json'], ['ask', q, '--json']]) { const r = await run(w, a, AGENT); expect(r.status, r.err).toBe(0); out.push(r.out, r.err); }
    out.push(...await served(w, ['/v1/search?q=metaword%20handover', '/v1/answer?q=metaword%20handover']));
    const all = Object.values(META);
    expect(count([...out, ...captured.map((c) => c.body)], all)).toBe(0);
    const json = await run(w, ['documents', 'handbook', '--json'], AGENT);
    expect((JSON.parse(json.out) as Array<{ meta: Record<string, string> }>)[0]!.meta).toMatchObject({ wifi: '[SECRET:wifi-key]', entry: '[SECRET:access-code]', addr: '[PERSONAL:home-address]', born: '[PERSONAL:date-of-birth]' });
    const person = (await run(w, ['documents', 'handbook', '--json'])).out;
    expect(person).not.toContain(META.wifi); expect(person).toContain(META.entry); expect(person).toContain(META.addr); expect(person).toContain(META.born);
  }, 120000);
});

describe('entity ids are made from headings', () => {
  it('over MCP, HTTP and the agent command line no id or name holds the value, and the opaque id answers only that it is withheld', async () => {
    const w = world({ 'shift.md': SHIFT }, {}, { graph: {} }); captured = []; const index = await run(w, ['index']); expect(index.status, index.err).toBe(0); expect(index.out).toMatch(/entity graph/);
    const q = 'headword north gate kiosk night shift';
    const names = [`Gate code ${HEAD.gate}`, `Password: ${HEAD.password}`, `Contact ${HEAD.mail}`];
    const results = await mcp(w, [['corpus_search', { query: q, k: 20 }], ['corpus_related', { document: 'shift.md' }], ['corpus_entity', { name: 'Station headword' }], ...names.map((name) => ['corpus_entity', { name }] as [string, Record<string, unknown>])]);
    const opaque = [...new Set(results.join('\n').match(/handbook:entity-[0-9a-f]{12}/g) ?? [])];
    expect(opaque.length).toBeGreaterThanOrEqual(3);
    const answers = await mcp(w, [['corpus_entity', { id: opaque[0]! }]]);
    expect(answers[0]).toMatch(/withheld from this reader/); expect(JSON.parse(answers[0]!)).not.toHaveProperty('entity');
    const out = [...results, ...answers];
    for (const a of [['search', q, '--json', '-k', '20'], ['related', 'shift.md', '--json'], ['related', 'shift.md'], ['entity', 'Station headword', '--json'], ['entity', 'Station headword'], ['entity', opaque[0]!], ['search', q, '-k', '20']]) { const r = await run(w, a, AGENT); out.push(r.out, r.err); }
    const http1 = await served(w, [`/v1/search?q=${encodeURIComponent(q)}&k=20`, `/v1/entity/${encodeURIComponent(opaque[0]!)}`, '/v1/entity/handbook%3Atopic%3Ashift-station-headword']);
    expect(http1[1]).toMatch(/withheld from this reader/);
    // the question and a person's name lookup are the caller's own words: the ids and names that come back are what is checked
    expect(count(out, [HEAD.password, HEAD.mail, HEAD.gate])).toBe(0);
    expect(count(http1, [HEAD.password, HEAD.mail, HEAD.gate])).toBe(0);   // (a key holder with no role)
    const person = (await run(w, ['search', q, '--json', '-k', '20'])).out;
    expect(person).not.toContain(HEAD.password); expect(person).toContain(HEAD.gate);
    console.log(`[slice1a] graph: ${opaque.length} opaque ids over MCP; heading values seen over MCP and the agent command line: ${count(out, [HEAD.password, HEAD.mail, HEAD.gate])}`);
  }, 120000);
});

describe('the value on the next line, the two tiers per reader, and the answer mapped back', () => {
  it('a next-line value is masked everywhere', async () => {
    const w = world({ 'store.md': WRAP }); captured = []; expect((await run(w, ['index'])).status).toBe(0);
    const q = 'nextword door code north store kiosk';
    const out = [...await mcp(w, [['corpus_search', { query: q }], ['corpus_answer', { query: q }]]), (await run(w, ['search', q, '--json'], AGENT)).out, (await run(w, ['ask', q], AGENT)).out];
    const bodies = captured.map((c) => c.body);
    expect(count([...out, ...bodies], [NEXT.door, NEXT.password])).toBe(0);
    const person = (await run(w, ['search', q, '--json'])).out; expect(person).not.toContain(NEXT.password); expect(person).toContain(NEXT.door);
  }, 120000);
  it('a short code: not to a model, an agent or a key holder with no role; to a person at the command line as written; to a key holder whose role the policy grants', async () => {
    const w = world({ 'alarms.md': ALARMS }); captured = []; expect((await run(w, ['index'])).status).toBe(0);
    const q = 'alarmword panel alarm';
    const agent = [(await run(w, ['search', q, '--json'], AGENT)).out, (await run(w, ['ask', q, '--json'], AGENT)).out, ...await mcp(w, [['corpus_search', { query: q }], ['corpus_answer', { query: q }]])];
    expect(count(agent, [ALARM])).toBe(0); expect(agent.join()).toContain('[SECRET:access-code');
    const search = await run(w, ['search', q]); const ask = await run(w, ['ask', q, '--json']); const answer = JSON.parse(ask.out) as { answer: { mode: string; text: string }; redaction: { sentence: string } };
    expect(search.out).toContain(`the alarm code is ${ALARM}`);
    expect(answer.answer.mode).toBe('model'); expect(answer.answer.text).toBe(`ECHO ${ALARM} [1].`);
    expect(answer.redaction.sentence).toMatch(/1 access code was masked for models \(built-in policy\)\./);
    const key = await served(w, [`/v1/search?q=${encodeURIComponent(q)}`, `/v1/answer?q=${encodeURIComponent(q)}`]);
    expect(count(key, [ALARM])).toBe(0); expect(key[0]).toContain('[SECRET:access-code]');
    fs.writeFileSync(path.join(w.home, '.cortex', 'redaction.policy.json'), JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, roles: { serve: ['secret.code'] } }));
    const granted = await served(w, [`/v1/search?q=${encodeURIComponent(q)}`, `/v1/answer?q=${encodeURIComponent(q)}`]);
    expect(granted[0]).toContain(ALARM); expect((JSON.parse(granted[1]!) as { answer: { text: string } }).answer.text).toBe(`ECHO ${ALARM} [1].`);
    expect(count(captured.map((c) => c.body), [ALARM])).toBe(0);
    console.log(`[slice1a] tiers: code in ${captured.length} request bodies ${count(captured.map((c) => c.body), [ALARM])}; agent results ${count(agent, [ALARM])}; person search and mapped-back answer show it`);
  }, 120000);
});

describe('--reader=agent, the policy line, the list of a sensitive library', () => {
  it('both spellings are the agent view; any other spelling or value is refused', async () => {
    const w = world({ 'alarms.md': ALARMS });
    for (const a of [['--reader', 'agent'], ['--reader=agent'], ['--reader=Agent'], ['--reader=person', '--reader=agent']]) { const r = await run(w, ['search', 'alarmword panel', ...a]); expect(r.status, r.err).toBe(0); expect(r.out).not.toContain(ALARM); }
    expect((await run(w, ['search', 'alarmword panel', '--reader=person'])).out).toContain(ALARM);
    for (const a of [['--reader=robot'], ['--reader='], ['--reader'], ['-reader=agent'], ['--readers', 'agent'], ['--Reader=agent'], ['--reader-agent']]) {
      const r = await run(w, ['search', 'alarmword panel', ...a]); expect(r.status, a.join(' ')).toBe(2); expect(r.err).toMatch(/--reader must be agent or person/); expect(r.out).not.toContain(ALARM);
    }
  }, 120000);
  it('status and doctor name the policy in force, in text and in --json', async () => {
    const w = world({ 'alarms.md': ALARMS });
    for (const cmd of ['status', 'doctor']) {
      expect((await run(w, [cmd])).out).toMatch(/^redaction policy: built in; rule set nexus\.redact\.rules\/1$/m);
      expect((JSON.parse((await run(w, [cmd, '--json'])).out) as { redaction: unknown }).redaction).toEqual({ policy: 'built in', revision: null, rules: 'nexus.redact.rules/1' });
    }
    const file = path.join(w.home, '.cortex', 'redaction.policy.json'); fs.writeFileSync(file, JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 7 }));
    for (const cmd of ['status', 'doctor']) {
      expect((await run(w, [cmd])).out).toContain(`redaction policy: ${file}, revision 7; rule set nexus.redact.rules/1`);
      expect((JSON.parse((await run(w, [cmd, '--json'])).out) as { redaction: unknown }).redaction).toEqual({ policy: file, revision: 7, rules: 'nexus.redact.rules/1' });
    }
    fs.writeFileSync(file, '{');
    expect((await run(w, ['status'])).out).toMatch(/redaction policy: NOT USABLE \(/);
  }, 120000);
  it('corpus_list over MCP names a sensitive library and not where it lies', async () => {
    const w = world({ 'alarms.md': ALARMS }, { sensitive: true });
    const [list] = await mcp(w, [['corpus_list', {}]]);
    expect(JSON.parse(list!)).toMatchObject([{ id: 'handbook', sensitive: true }]); expect(list).not.toContain(path.join(w.home, 'docs'));
  }, 60000);
});

describe('hostile text', () => {
  const luhn = (): string => { const body = '4' + chars(14, '0123456789'); let sum = 0; for (let i = 0; i < body.length; i++) { let d = Number(body[body.length - 1 - i]); if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } sum += d; } return body + String((10 - (sum % 10)) % 10); };
  it.each([
    ['END markers x 20,000', () => ['-----END', ' PRIVATE KEY-----'].join('').repeat(20000)],
    ['card rows x 20,000', () => Array.from({ length: 20000 }, () => `| card | ${luhn()}`).join('\n')],
    ['card numbers x 40,000 on one line', () => `| card | ${Array.from({ length: 40000 }, luhn).join(' ')}`],
  ] as Array<[string, () => string]>)('%s: index and ask stay quick', async (name, make) => {
    const w = world({ 'hostile.md': `# Hostile\n\n${make()}\n` });
    const index = await run(w, ['index']); const ask = await run(w, ['ask', 'hostile card key']);
    expect(index.status, index.err).toBe(0); expect(ask.status, ask.err).toBe(0);
    console.log(`[slice1a] hostile ${name}: index ${index.ms} ms, ask ${ask.ms} ms`);
    expect(index.ms).toBeLessThan(3000); expect(ask.ms).toBeLessThan(3000);
  }, 60000);
});
