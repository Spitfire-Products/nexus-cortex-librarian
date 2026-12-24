// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE CAPTURE TEST of the redaction hard line. One fake server on 127.0.0.1 records every request body the librarian sends to an embedding endpoint, a reranker and an answer model. The address is loopback and is NOT listed
// in localModels, so it counts as hosted. No planted value may be in any body, in any MCP or HTTP result (the command line: cliReader.test.ts). THE DARK CONTROL runs the same flow with the guard off (a
// seam only a test can reach) and finds the values, which proves the test can see them. A library with nothing to find gives byte-identical requests and results with and without the guard. All values are invented.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadConfig } from '../../src/config.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { openLibrary } from '../../src/library.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { embedIndex, resetNeuralHealth } from '../../src/neural.js';
import { redactionOffForTests } from '../../src/redaction.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { fakeVector } from '../embedding/fakeEmbeddingServer.js';

// ---- the planted values (key shapes are put together at run time) --------------------------------------------------------------------------------------------------------------------------
const KEY = ['s', 'k-'].join('') + '7Qv' + 'mZr4Tn8Lp2Ws6Yd1Hf5Jk9Bc3Xg';
const SECRETS = { paragraph: 'Vq7-harbor-lamp', column: 'walnutGate88', code: '48213', question: 'Zt5-otter-blue', key: KEY };
const PERSONAL = { phone: '020 7946 0583', mail: ['jo.invented', 'example.test'].join('@') /* joined at run time: no address shape in the source */, born: '14/03/1984', column: '27 Invented Orchard Lane' };
const WORD = 'Zebrowski Invented Holdings';
const ALL = [...Object.values(SECRETS), ...Object.values(PERSONAL)];

const ACCESS = `# Control room access

## Getting in
The press shop control room is locked outside the shift. Password: ${SECRETS.paragraph}
The door code is ${SECRETS.code}. For the control room call the duty engineer, Tel: ${PERSONAL.phone}, or write to ${PERSONAL.mail}.

## Station logins
| Station | Password | Home address |
|---|---|---|
| Control room press | ${SECRETS.column} | ${PERSONAL.column} |

## Service
The vendor service key for the control room panel is ${SECRETS.key} and the engineer's record says Date of birth: ${PERSONAL.born}.
`;
const CUSTOMER = `# Deliveries

## Control room spares
Spare panels for the press shop control room go to ${WORD} on Friday.
`;
const CLEAN = `# Lockout

## Isolating energy
Before servicing the press, isolate the electrical supply, apply your personal lock and verify zero energy with the test meter. Torque 165 Nm, part 104-22-3310, PIN 104.

## Restart
Remove your lock, close the guard and restart the press from the control room panel.
`;
const QUESTION = `how do I get into the press shop control room, password: ${SECRETS.question}`;
const CLEAN_QUESTION = 'how do I isolate the press before servicing';

// ---- the capture server ----------------------------------------------------------------------------------------------------------------------------------------------------------------------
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
    send({ choices: [{ message: { content: 'Ask the duty engineer [1].' } }] });
  });
});
const base = (): string => `http://127.0.0.1:${port}`;

// ---- the worlds --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
let tmp: string; let n = 0;
interface World { home: string; store: string; env: NodeJS.ProcessEnv }
function world(docs: Record<string, string>, o: { corpus?: Record<string, unknown>; policy?: unknown } = {}): World {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), text);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({
    builtin: false, storeDir: store, embedding: { baseUrl: `${base()}/v1`, model: 'fake-embed' }, rerank: { baseUrl: base(), model: 'fake-rerank' },
    answer: { provider: 'openai-compatible', baseUrl: `${base()}/v1`, model: 'fake-chat' }, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir], ...(o.corpus ?? {}) }],
  }));
  if (o.policy !== undefined) fs.writeFileSync(path.join(home, '.cortex', 'redaction.policy.json'), typeof o.policy === 'string' ? o.policy : JSON.stringify(o.policy));
  return { home, store, env: { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } };
}

async function mcpCall(w: World, calls: Array<[string, Record<string, unknown>]>): Promise<string[]> {
  const [a, b] = InMemoryTransport.createLinkedPair(); const mcp = createLibrarianMCP(undefined, { env: w.env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
  await Promise.all([mcp.connect(a), client.connect(b)]);
  const out: string[] = [];
  for (const [name, args] of calls) out.push(((await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text);
  await client.close(); await mcp.close(); return out;
}

/** The whole flow: index (embeddings), a library answer (query embedding, rerank, chat), the two MCP read tools. */
async function flow(w: World, question: string): Promise<{ index: string[]; ask: string; mcp: string[]; bodies: Captured[] }> {
  captured = []; resetCaches(); resetNeuralHealth();
  fs.rmSync(w.store, { recursive: true, force: true });   // (a temp folder of this test)
  const cfg = loadConfig(w.env, w.home, null); const corpus = cfg.corpora[0]!;
  buildIndex(corpus, w.store);
  const e = await embedIndex(corpus, cfg, w.store, w.env);
  const r = await openLibrary(cfg, w.env).ask(question, { cwd: w.home });
  const mcp = await mcpCall(w, [['corpus_search', { query: question, cwd: w.home }], ['corpus_answer', { query: question, cwd: w.home }], ['corpus_list', { cwd: w.home }]]);
  return { index: e.lines.map((l) => l.replace(/\d+ ms/, 'N ms')), ask: JSON.stringify({ text: r.answer.text, mode: r.answer.mode, note: r.answer.note, redaction: r.redaction }), mcp, bodies: [...captured] };
}
const found = (texts: string[], values: string[] = ALL): string[] => values.filter((v) => texts.some((t) => t.includes(v)));
const of = (bodies: Captured[], route: string): string[] => bodies.filter((b) => b.route.endsWith(route)).map((b) => b.body);

beforeAll(async () => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-redact-')); await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); port = (server.address() as { port: number }).port; });
afterAll(async () => { redactionOffForTests(false); server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); fs.rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => redactionOffForTests(false));

describe('a destination that is not listed as local: no planted value leaves', () => {
  it('embeddings, rerank and the answer request hold none; nor do the MCP results; the result says what was masked', async () => {
    const w = world({ 'access.md': ACCESS });
    const r = await flow(w, QUESTION);
    // every leg really sent something
    expect(of(r.bodies, '/embeddings').length).toBeGreaterThanOrEqual(2); expect(of(r.bodies, '/rerank').length).toBeGreaterThanOrEqual(1); expect(of(r.bodies, '/chat/completions').length).toBeGreaterThanOrEqual(1);
    expect(of(r.bodies, '/embeddings').join()).toContain('[SECRET:'); expect(of(r.bodies, '/chat/completions').join()).toContain('[SECRET:password]');
    expect(found(r.bodies.map((b) => b.body))).toEqual([]);
    expect(found(r.mcp)).toEqual([]);
    expect(r.mcp[0]).toContain('[SECRET:password]'); expect(JSON.parse(r.mcp[0]!).redaction.sentence).toMatch(/masked \(built-in policy\)\.$/);
    expect(r.mcp[1]).toMatch(/masked \(built-in policy\)\./);
    expect(r.index.join('\n')).toMatch(/masked \(built-in policy\)/);
    console.log(`[capture] guard on: ${r.bodies.length} request bodies (${of(r.bodies, '/embeddings').length} embeddings, ${of(r.bodies, '/rerank').length} rerank, ${of(r.bodies, '/chat/completions').length} chat), planted values in them: ${found(r.bodies.map((b) => b.body)).length} of ${ALL.length}; in 3 MCP results: ${found(r.mcp).length}`);
  });
  it('DARK CONTROL: with the guard off the same values are there', async () => {
    const w = world({ 'access.md': ACCESS });
    redactionOffForTests(true);
    const r = await flow(w, QUESTION);
    expect(found(of(r.bodies, '/embeddings'))).toEqual(ALL);
    expect(found(of(r.bodies, '/chat/completions'))).toEqual(ALL);
    expect(found(of(r.bodies, '/rerank')).length).toBeGreaterThanOrEqual(ALL.length - 2);
    expect(found(r.mcp).length).toBeGreaterThanOrEqual(ALL.length - 2);
    console.log(`[capture] dark control: ${r.bodies.length} request bodies, planted values seen: embeddings ${found(of(r.bodies, '/embeddings')).length}, rerank ${found(of(r.bodies, '/rerank')).length}, chat ${found(of(r.bodies, '/chat/completions')).length}, MCP results ${found(r.mcp).length} (of ${ALL.length})`);
  });
  it('listed in localModels: secrets are still masked, personal details go', async () => {
    const w = world({ 'access.md': ACCESS }, { policy: { schema: 'nexus.redaction-policy/1', revision: 2, localModels: [`127.0.0.1:${port}`] } });
    const r = await flow(w, QUESTION);
    const bodies = r.bodies.map((b) => b.body);
    expect(found(bodies, Object.values(SECRETS))).toEqual([]);
    expect(found(of(r.bodies, '/chat/completions'), Object.values(PERSONAL))).toEqual(Object.values(PERSONAL));
    expect(found(r.mcp)).toEqual([]);   // the reader of an MCP result is a hosted model whatever the answer model is
  });
  it('a label of the policy withholds its passage from every hosted request and from MCP', async () => {
    const w = world({ 'access.md': ACCESS, 'customer.md': CUSTOMER }, { policy: { schema: 'nexus.redaction-policy/1', revision: 5, labels: [{ name: 'customers', class: 'sensitive', match: { words: [WORD] } }] } });
    const q = 'where do spare panels for the control room go';
    const r = await flow(w, q);
    expect(found(r.bodies.map((b) => b.body), [WORD, 'Spare panels for the press'])).toEqual([]);
    expect(found(r.mcp, [WORD, 'Spare panels for the press'])).toEqual([]);
    expect(r.mcp[0]).toMatch(/withheld \(policy revision 5\)/);
    expect(r.index.join('\n')).toMatch(/1 passages are not sent to this embedder/);
    redactionOffForTests(true);
    const dark = await flow(w, q);
    expect(found(dark.bodies.map((b) => b.body), [WORD])).toEqual([WORD]); expect(found(dark.mcp, [WORD])).toEqual([WORD]);
  });
});

describe('a library marked sensitive', () => {
  const words = ['press shop control room is locked', 'Station logins', ...ALL.filter((v) => v !== SECRETS.question)];
  // (a PUBLIC endpoint stays refused as before: tests/http/answer.test.ts "with an endpoint that is not private", tests/rerank/rerankSearch.test.ts "never sends to a public endpoint", tests/embedding/neuralIndex.test.ts "refuses an endpoint off this machine")
  it('an UNLISTED loopback endpoint is still asked (as before the upgrade, with no policy file): secrets and personal details are masked and counted', async () => {
    const w = world({ 'access.md': ACCESS }, { corpus: { sensitive: true } });
    const r = await flow(w, QUESTION);
    const ask = JSON.parse(r.ask) as { mode: string; redaction: { sentence: string; masked: { secret: Record<string, number>; personal: Record<string, number> } } };
    expect(ask.mode).toBe('model');
    expect(of(r.bodies, '/embeddings').length).toBeGreaterThanOrEqual(2); expect(of(r.bodies, '/rerank').length).toBeGreaterThanOrEqual(1);
    expect(of(r.bodies, '/chat/completions').join()).toContain('locked outside the shift');
    expect(found(r.bodies.map((b) => b.body))).toEqual([]);   // every planted secret and personal detail, the phone number among them
    expect(ask.redaction.masked.personal).toEqual({ phone: 1, email: 1, 'date-of-birth': 1, 'home-address': 1 });
    expect(ask.redaction.masked.secret['access-code']).toBe(1); expect(ask.redaction.masked.secret['api-key']).toBe(1); expect(ask.redaction.masked.secret['password']).toBeGreaterThanOrEqual(2);
    expect(ask.redaction.sentence).toMatch(/personal details were masked \(built-in policy\)\./);
    // MCP: the reader is a hosted model, so nothing of the library is returned
    expect(found(r.mcp, words)).toEqual([]);
    expect(JSON.parse(r.mcp[0]!).hits).toEqual([]); expect(r.mcp[0]).toMatch(/withheld from this reader/); expect(r.mcp[1]).toMatch(/withheld from this reader/);
    redactionOffForTests(true);
    const dark = await flow(w, QUESTION);
    expect(found(dark.mcp, words).length).toBeGreaterThan(3); expect(found(of(dark.bodies, '/chat/completions'))).toEqual(ALL);
    console.log(`[capture] sensitive library, unlisted loopback: ${r.bodies.length} requests made, planted values in them: ${found(r.bodies.map((b) => b.body)).length} of ${ALL.length}`);
  });
  it('the same endpoint listed in localModels: the secrets are still masked, the phone number is sent; MCP still returns nothing of the library', async () => {
    const w = world({ 'access.md': ACCESS }, { corpus: { sensitive: true }, policy: { schema: 'nexus.redaction-policy/1', revision: 1, localModels: [`127.0.0.1:${port}`] } });
    const r = await flow(w, QUESTION);
    expect(JSON.parse(r.ask).mode).toBe('model');
    expect(of(r.bodies, '/chat/completions').join()).toContain(PERSONAL.phone);
    expect(found(of(r.bodies, '/chat/completions'), Object.values(PERSONAL))).toEqual(Object.values(PERSONAL));
    expect(found(r.bodies.map((b) => b.body), Object.values(SECRETS))).toEqual([]);
    expect(found(r.mcp, words)).toEqual([]);
  });
});

describe('a policy that cannot be used', () => {
  it('nothing is sent to any endpoint and MCP returns one sentence', async () => {
    const w = world({ 'access.md': ACCESS }, { policy: '{ "schema": ' });
    const r = await flow(w, QUESTION);
    expect(r.bodies).toEqual([]);
    expect(r.mcp[0]).toMatch(/Nothing is returned: the redaction policy cannot be used/); expect(r.mcp[1]).toMatch(/Nothing is returned/); expect(found(r.mcp)).toEqual([]);
    expect(r.index.join()).toMatch(/not embedded: the redaction policy cannot be used/);
    expect(JSON.parse(r.ask).mode).toBe('extractive');   // (the program that called the library gets its own passages; only requests and agent output are held)
  });
});

describe('over HTTP', () => {
  it('a key holder gets secrets and personal details masked, and the model behind the server gets none', async () => {
    const w = world({ 'access.md': ACCESS }); captured = []; resetCaches(); resetNeuralHealth();
    const cfg = loadConfig(w.env, w.home, null); await embedIndex(cfg.corpora[0]!, cfg, w.store, w.env);
    const keys = path.join(w.home, 'keys.json'); const key = addKey(keys, { libraries: ['handbook'] }).key;
    const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: w.env, cwd: w.home, keysFile: keys, log: () => undefined });
    const at = await srv.listen();
    const call = async (route: string, body: unknown): Promise<string> => (await fetch(`http://127.0.0.1:${at.port}${route}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })).text();
    const search = await call('/v1/search', { query: QUESTION }); const answer = await call('/v1/answer', { query: QUESTION });
    const token = (JSON.parse(search) as { hits: Array<{ open: { token: string } }> }).hits[0]!.open.token;
    const open = await (await fetch(`http://127.0.0.1:${at.port}/v1/open?hit=${token}`, { headers: { authorization: `Bearer ${key}` } })).text();
    await srv.close();
    const results = [search, answer, open].map((t) => t.replace(QUESTION, ''));
    // the door code is masked for a key holder with no role, as every other planted value is
    expect(found(results, ALL.filter((v) => v !== SECRETS.question))).toEqual([]);
    expect(JSON.parse(search).redaction.sentence).toMatch(/masked/); expect(JSON.parse(answer).answer.mode).toBe('model'); expect(open).toContain('text');
    expect(captured.length).toBeGreaterThan(0); expect(found(captured.map((c) => c.body))).toEqual([]);
  });
});

describe('over HTTP, with a role that the policy grants', () => {
  it('shown with a role that the policy grants: the short door code, and nothing else', async () => {
    const w = world({ 'access.md': ACCESS }, { policy: { schema: 'nexus.redaction-policy/1', revision: 4, roles: { serve: ['secret.code'] } } }); captured = []; resetCaches(); resetNeuralHealth();
    const cfg = loadConfig(w.env, w.home, null); await embedIndex(cfg.corpora[0]!, cfg, w.store, w.env);
    const keys = path.join(w.home, 'keys.json'); const key = addKey(keys, { libraries: ['handbook'] }).key;
    const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: w.env, cwd: w.home, keysFile: keys, log: () => undefined });
    const at = await srv.listen();
    const call = async (route: string): Promise<string> => (await fetch(`http://127.0.0.1:${at.port}${route}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: QUESTION }) })).text();
    const search = await call('/v1/search'); const answer = await call('/v1/answer');
    await srv.close();
    const results = [search, answer].map((t) => t.replace(QUESTION, ''));
    expect(found(results, [SECRETS.code])).toEqual([SECRETS.code]);
    expect(found(results, ALL.filter((v) => v !== SECRETS.question && v !== SECRETS.code))).toEqual([]);
    expect(found(captured.map((c) => c.body))).toEqual([]);   // a role says what a reader sees, never what a model is sent
  });
});

describe('the tests and the real home', () => {
  it('a test process has an empty temporary home (tests/globalSetup.ts): the user\'s real policy file is never read', () => {
    expect(os.homedir()).toContain('lib-home-'); expect(process.env['HOME']).toBe(os.homedir());
    expect(process.env['CORTEX_HOME']).toBeUndefined(); expect(process.env['NEXUS_REDACTION_POLICY']).toBeUndefined();
    expect(fs.existsSync(path.join(os.homedir(), '.cortex', 'redaction.policy.json'))).toBe(false);
  });
});

describe('nothing to find: nothing changes', () => {
  it('requests and results are byte-identical with and without the guard, and carry no redaction field', async () => {
    const w = world({ 'lockout.md': CLEAN });
    const on = await flow(w, CLEAN_QUESTION);
    redactionOffForTests(true);
    const offRun = await flow(w, CLEAN_QUESTION);
    expect(on.bodies.length).toBeGreaterThanOrEqual(4);
    expect(on.bodies).toEqual(offRun.bodies);
    expect(on.mcp).toEqual(offRun.mcp); expect(on.ask).toBe(offRun.ask); expect(on.index).toEqual(offRun.index);
    expect([...on.mcp, on.ask].join()).not.toContain('redaction');
    console.log(`[capture] no finding: ${on.bodies.length} request bodies, 3 MCP results, the answer and the index lines identical with the guard on and off`);
  });
});
