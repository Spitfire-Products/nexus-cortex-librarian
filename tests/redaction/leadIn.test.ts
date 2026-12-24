// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A PASSAGE KEEPS ITS LABEL when the splitter cuts it from its lead-in: a long list under "Passwords:" or "## Passwords", bulleted or plain lines, a paragraph per item, a long table under a Password column, a list of
// door codes. Through the real chunker and store, to every route. All values are invented and made at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { guarding } from '../../src/redaction.js';
import { redactionOffForTests } from '../../src/redaction.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { fakeVector } from '../embedding/fakeEmbeddingServer.js';

let seed = 5;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const LOW = 'abcdefghjkmnpqrstuvwxyz';
const pw = (): string => 'V' + chars(3, LOW) + '#' + chars(2, 'ABCDEFGHJKLMNP') + chars(2, '0123456789') + chars(4, LOW);
const code = (): string => '8' + chars(5, '0123456789');

let captured: string[] = []; let port = 0;
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8'); const route = req.url ?? ''; captured.push(`${route}\n${body}`);
    const j = JSON.parse(body) as { input?: string[]; documents?: string[] };
    const send = (o: unknown): void => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (route.endsWith('/embeddings')) return send({ data: j.input!.map((t, index) => ({ index, embedding: fakeVector(t, 256) })) });
    if (route.endsWith('/rerank')) return send({ results: j.documents!.map((_, index) => ({ index, relevance_score: 1 / (index + 1) })) });
    send({ choices: [{ message: { content: 'Ask the duty engineer [1].' } }] });
  });
});

let tmp: string; let n = 0;
beforeAll(async () => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-leadin-')); await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); port = (server.address() as { port: number }).port; });
afterAll(async () => { redactionOffForTests(false); server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); fs.rmSync(tmp, { recursive: true, force: true }); });

/** Every route over one document: the values each carries. */
async function routes(document: string, question: string, values: string[]): Promise<{ counts: Record<string, number>; passages: number }> {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store'); const base = `http://127.0.0.1:${port}`;
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(dir, 'a.md'), document);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, embedding: { baseUrl: `${base}/v1`, model: 'fake-embed' }, rerank: { baseUrl: base, model: 'fake-rerank' }, answer: { provider: 'openai-compatible', baseUrl: `${base}/v1`, model: 'fake-chat' }, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir] }] }));
  const env: NodeJS.ProcessEnv = { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' };
  captured = []; resetCaches(); resetNeuralHealth();
  const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!; const passages = buildIndex(corpus, store).chunks.length;
  await embedIndex(corpus, cfg, store, env);
  const lib = openLibrary(cfg, env);
  await lib.ask(question, { cwd: home, k: 20 });
  const out: Record<string, string> = {};
  const person = await lib.searchAsync(question, { cwd: home, k: 20, reader: { point: 'terminal' }, guarding: guarding(env, home) }); out['person'] = JSON.stringify(person.hits);
  const personAsk = await lib.ask(question, { cwd: home, k: 20, reader: { point: 'terminal' } }); out['person'] += personAsk.answer.text;
  const agent = await lib.searchAsync(question, { cwd: home, k: 20, reader: { point: 'agent' }, guarding: guarding(env, home) }); out['agent'] = JSON.stringify(agent.hits) + (await lib.ask(question, { cwd: home, k: 20, reader: { point: 'agent' } })).answer.text;
  const [a, b] = InMemoryTransport.createLinkedPair(); const mcp = createLibrarianMCP(undefined, { env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
  await Promise.all([mcp.connect(a), client.connect(b)]);
  out['mcp'] = '';
  for (const name of ['corpus_search', 'corpus_answer']) out['mcp'] += ((await client.callTool({ name, arguments: { query: question, k: 20, cwd: home } })) as { content: Array<{ text: string }> }).content[0]!.text;
  await client.close(); await mcp.close();
  const keys = path.join(home, 'keys.json'); const key = addKey(keys, { libraries: ['handbook'] }).key;
  const srv = createHttpServer({ host: '127.0.0.1', port: 0, env, cwd: home, keysFile: keys, log: () => undefined }); const at = await srv.listen();
  out['http'] = '';
  for (const route of ['search', 'answer']) out['http'] += await (await fetch(`http://127.0.0.1:${at.port}/v1/${route}?q=${encodeURIComponent(question)}&k=20`, { headers: { authorization: `Bearer ${key}` } })).text();
  await srv.close();
  const of = (suffix: string): string => captured.filter((c) => c.split('\n')[0]!.endsWith(suffix)).join('\n');
  out['embed'] = of('/embeddings'); out['rerank'] = of('/rerank'); out['answer'] = of('/chat/completions');
  return { counts: Object.fromEntries(Object.entries(out).map(([route, text]) => [route, values.filter((v) => text.includes(v)).length])), passages };
}
const HIDDEN = ['embed', 'rerank', 'answer', 'mcp', 'agent', 'http'];
const list = (values: string[], mark: string, between: string): string => values.map((v, i) => `${mark}HMI panel ${i + 1} in hall ${(i % 4) + 1}: ${v}`).join(between);
const SHAPES: Array<[tag: string, make: (v: string[]) => string]> = [
  ['lead-in, bullets', (v) => `# Panel logins\n\nPasswords:\n\n${list(v, '- ', '\n')}\n`],
  ['heading, bullets', (v) => `# Panel logins\n\n## Passwords\n\n${list(v, '- ', '\n')}\n`],
  ['lead-in, plain lines', (v) => `# Panel logins\n\nPasswords:\n\n${list(v, '', '\n')}\n`],
  ['lead-in, a paragraph per item', (v) => `# Panel logins\n\nPasswords:\n\n${list(v, '', '\n\n')}\n`],
  ['worded lead-in, a paragraph per item', (v) => `# Panel logins\n\nPasswords for the north hall panels:\n\n${list(v, '- ', '\n\n')}\n`],
];

describe.each([40, 80, 400])('%i items under a label', (items) => {
  it.each(SHAPES)('%s: no route shows a value', async (tag, make) => {
    const values = Array.from({ length: items }, pw); const r = await routes(make(values), 'HMI panel hall logins passwords', values);
    console.log(`[leadin] ${items} items, ${tag}: ${r.passages} passages; values per route ${JSON.stringify(r.counts)}`);
    for (const route of [...HIDDEN, 'person']) expect(r.counts[route], route).toBe(0);
    if (items > 60) expect(r.passages).toBeGreaterThan(1);
  }, 120000);
});

describe('an entry left blank does not end the list', () => {
  it('bulleted and plain: every later value is still masked, before and after the cut', async () => {
    for (const mark of ['- ', '']) {
      const values = Array.from({ length: 60 }, pw); const lines = values.map((v, i) => `${mark}HMI panel ${i + 1} in hall ${(i % 4) + 1}: ${v}`);
      lines.splice(5, 0, `${mark}HMI panel spare:`); lines.splice(40, 0, `${mark}HMI panel 99:`);
      const r = await routes(`# Panel logins\n\nPasswords:\n\n${lines.join('\n\n')}\n`, 'HMI panel hall logins passwords', values);
      for (const route of [...HIDDEN, 'person']) expect(r.counts[route], route).toBe(0);
    }
  }, 120000);
});

describe('a table and a code list cut by the splitter', () => {
  it('300 rows under a Password column, cut into passages that have no header row of their own', async () => {
    const values = Array.from({ length: 300 }, pw); const rows = values.map((v, i) => `| panel ${i + 1} | ${v} |`);
    const blocks = Array.from({ length: 8 }, (_x, i) => rows.slice(i * 40, i * 40 + 40).join('\n'));
    const r = await routes(`# Register\n\n## Entries\n\n| Unit | Password |\n|---|---|\n${blocks.join('\n\n')}\n`, 'panel unit entries register', values);
    console.log(`[leadin] 300 row table: ${r.passages} passages; values per route ${JSON.stringify(r.counts)}`);
    expect(r.passages).toBeGreaterThan(3); for (const route of [...HIDDEN, 'person']) expect(r.counts[route], route).toBe(0);
  }, 120000);
  it('door codes under a lead-in and under a heading: kept from models and agents, shown to a person', async () => {
    for (const head of ['Door codes:\n\n', '## Door codes\n\n']) {
      const values = Array.from({ length: 80 }, code); const r = await routes(`# Stores\n\n${head}${values.map((v, i) => `- Store ${i + 1} north side of the yard: ${v}`).join('\n')}\n`, 'store north side yard door', values);
      console.log(`[leadin] door codes, ${head.startsWith('#') ? 'heading' : 'lead-in'}: ${r.passages} passages; values per route ${JSON.stringify(r.counts)}`);
      for (const route of HIDDEN) expect(r.counts[route], route).toBe(0);
      expect(r.counts['person']).toBeGreaterThan(0); expect(r.passages).toBeGreaterThan(1);
    }
  }, 120000);
});

describe('the controls', () => {
  it('with the guard off the same routes carry the values', async () => {
    redactionOffForTests(true);
    const values = Array.from({ length: 80 }, pw); const r = await routes(SHAPES[1]![1](values), 'HMI panel hall logins passwords', values);
    redactionOffForTests(false);
    console.log(`[leadin] dark control: ${JSON.stringify(r.counts)}`);
    for (const route of [...HIDDEN, 'person']) expect(r.counts[route], route).toBeGreaterThan(0);
  }, 120000);
  it('sentences under "Passwords:" are not values', async () => {
    const sentences = Array.from({ length: 40 }, (_x, i) => `Panel ${i + 1} is in hall ${(i % 4) + 1} and the shift lead keeps the sealed envelope for it.`);
    const r = await routes(`# Panel logins\n\n## Passwords\n\nPasswords:\n\n${sentences.join('\n')}\n`, 'panel hall sealed envelope', sentences);
    for (const route of HIDDEN) expect(r.counts[route], route).toBeGreaterThan(0);
    expect(captured.join('\n')).not.toContain('[SECRET:');
  }, 60000);
});
