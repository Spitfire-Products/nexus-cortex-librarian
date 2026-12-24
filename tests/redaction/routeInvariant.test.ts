// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE ROUTES AGREE: every value that is masked for an AGENT on a reader route is absent from EVERY request to a model (embedding at index and at query, rerank, answer). 320 generated documents: the label as a heading, as a
// heading one, two or three levels up, as a lead-in, as a table header or as a metadata field; 1 to 60 items, so that the splitter cuts at different places; list items, numbered items, plain lines, a paragraph per item,
// table rows; with and without an entity graph. And GROUPED layouts: a list under group lines ("Hall 1:"), interrupted by a sentence, a subheading or another lead-in: everything under the label's REACH (to the next heading) is
// absent from every model request and from every agent, MCP and no-role HTTP output. All values are invented and made at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadConfig } from '../../src/config.js';
import { extractCorpus } from '../../src/extractPhase.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { openLibrary } from '../../src/library.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { metaCorpus } from '../../src/metaPhase.js';
import { embedIndex, resetNeuralHealth } from '../../src/neural.js';
import { guarding, redactionOffForTests } from '../../src/redaction.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { fakeVector } from '../embedding/fakeEmbeddingServer.js';
import { docxFixture } from '../extract/helpers.js';

let seed = 11;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const LOW = 'abcdefghjkmnpqrstuvwxyz';
const pw = (): string => 'V' + chars(3, LOW) + '#' + chars(2, 'ABCDEFGHJKLMNP') + chars(3, '0123456789') + chars(4, LOW);
const code = (): string => '8' + chars(6, '0123456789');

/** every request to a model, by route */
let captured: Array<[route: string, body: string]> = []; let port = 0;
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8'); const route = req.url ?? ''; captured.push([route, body]);
    const j = JSON.parse(body) as { input?: string[]; documents?: string[] };
    const send = (o: unknown): void => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (route.endsWith('/embeddings')) return send({ data: j.input!.map((t, index) => ({ index, embedding: fakeVector(t, 64) })) });
    if (route.endsWith('/rerank')) return send({ results: j.documents!.map((_, index) => ({ index, relevance_score: 1 / (index + 1) })) });
    send({ choices: [{ message: { content: 'Ask the duty engineer [1].' } }] });
  });
});

let tmp: string; let worlds = 0;
beforeAll(async () => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-routes-')); await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); port = (server.address() as { port: number }).port; });
afterAll(async () => { redactionOffForTests(false); server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); fs.rmSync(tmp, { recursive: true, force: true }); });

interface Doc { name: string; token: string; text: string; values: string[]; query?: string; /** shown to a person, never to a model or an agent */ codes?: boolean }

type Shape = (n: number, v: () => string) => { body: string; values: string[] };
const items = (line: (i: number, v: string) => string, between: string): Shape => (n, make) => { const values = Array.from({ length: n }, make); return { values, body: values.map((v, i) => line(i + 1, v)).join(between) }; };
const SHAPES: Shape[] = [
  items((i, v) => `- HMI panel ${i} in hall ${(i % 4) + 1}: ${v}`, '\n'),
  items((i, v) => `${i}. Panel ${i}: ${v}`, '\n'),
  items((i, v) => `HMI panel ${i} in hall ${(i % 4) + 1}: ${v}`, '\n'),
  items((i, v) => `HMI panel ${i} in hall ${(i % 4) + 1}: ${v}`, '\n\n'),
  items((_i, v) => `- ${v}`, '\n'),
  items((i, v) => `- panel ${i} = ${v}`, '\n\n'),
];
const tableRows: Shape = (n, make) => { const values = Array.from({ length: n }, make); return { values, body: values.map((v, i) => `| panel ${i + 1} | ${v} |`).join('\n') }; };
type Label = (token: string, body: string) => string;
const LABELS: Record<string, Label> = {
  heading: (t, b) => `# ${t} panel notes\n\n## Passwords\n\n${b}\n`,
  'ancestor, one up': (t, b) => `# ${t} panel notes\n\n## Passwords\n\n### Hall 2\n\n${b}\n`,
  'ancestor, two up': (t, b) => `# ${t} panel notes\n\n## Passwords\n\n### Hall 2\n\n#### Line B\n\n${b}\n`,
  'ancestor, three up': (t, b) => `# Passwords for the ${t} panel cell\n\n## Hall 2\n\n### Line B\n\n#### Rack 4\n\n${b}\n`,
  'lead-in': (t, b) => `# ${t} panel notes\n\nPasswords:\n\n${b}\n`,
  'bold lead-in': (t, b) => `# ${t} panel notes\n\n**Passwords**\n\n${b}\n`,
};
const count = (i: number): number => (i < 6 ? [1, 2, 6, 40, 59, 60][i]! : ((i * 17) % 60) + 1);

function documents(n: number, offset: number): Doc[] {
  const labels = Object.entries(LABELS);
  return Array.from({ length: n }, (_x, k) => {
    const i = offset + k; const token = `Qq${String(i).padStart(4, '0')}zz`; const name = `d${i}.md`; const at = i % (labels.length + 2);
    if (at === labels.length) { const s = tableRows(count(i), pw); return { name, token, values: s.values, text: `# ${token} panel notes\n\n## Entries\n\n| ${token} unit | Password |\n|---|---|\n${i % 2 ? s.body : s.body.replace(/((?:[^\n]*\n){9}[^\n]*)\n/g, '$1\n\n')}\n` }; }
    if (at === labels.length + 1) { const s = SHAPES[i % SHAPES.length]!(Math.min(count(i), 30), code); return { name, token, values: s.values.filter((_v, j) => i % SHAPES.length !== 4 || j >= 0), codes: true, text: `# ${token} stores\n\n## Door codes\n\n### Yard ${i}\n\n${s.body}\n` }; }
    const [, label] = labels[at]!; const s = SHAPES[(i * 5 + Math.floor(i / 8)) % SHAPES.length]!(count(i), pw);
    return { name, token, values: s.values, text: label(token, s.body) };
  });
}
/** Lists that are grouped or interrupted: every value stands within the reach of the label. */
function grouped(n: number): Doc[] {
  const HEADS: Array<(t: string) => string> = [(t) => `# ${t} panel notes\n\n## Passwords\n\n`, (t) => `# ${t} panel notes\n\nPasswords:\n\n`, (t) => `# ${t} panel notes\n\n**Passwords**\n\n`, (t) => `# Passwords for the ${t} panel cell\n\n## Hall 2\n\n`];
  const between: Array<(g: number) => string> = [
    (g) => `\n\nHall ${g}:\n`, (g) => `\n\nHall ${g}:\n\n`, (g) => `\n\nThe panels of hall ${g} are listed here as well.\n\n`, (g) => `\n\nNight shift panels in row ${g}:\n`,
    (g) => `\n\nParts:\n\nKept in the store since week ${g}.\n\n`, (g) => `\n\nSpare units\n`, (g) => `\n\n\`\`\`\nsee the sheet ${g}\n\`\`\`\n\n`,
  ];
  const forms: Array<(i: number, v: string) => string> = [(i, v) => `- HMI panel ${i}: ${v}`, (i, v) => `HMI panel ${i}: ${v}`, (_i, v) => `- ${v}`, (i, v) => `- Unit${i} = ${v}`, (i, v) => `| unit ${i} | ${v} |`];
  return Array.from({ length: n }, (_x, i) => {
    const token = `Qq7${String(i).padStart(3, '0')}zz`; const groups = 2 + (i % 3); const form = forms[i % forms.length]!; const values: string[] = [];
    let text = HEADS[i % HEADS.length]!(token);
    if (i % 4 === 0) text += 'Hall 1:\n';
    for (let g = 0; g < groups; g++) {
      const k = 1 + ((i * 7 + g * 13) % 30); const mine = Array.from({ length: k }, pw); values.push(...mine);
      if (g) text += between[(i + g) % between.length]!(g + 1);
      const lines = mine.map((v, j) => form(j + 1, v));
      if (i % forms.length === 4) text += `\n| Unit | Value |\n|---|---|\n${lines.join('\n')}`; else text += lines.join(i % 7 === 3 ? '\n\n' : '\n');
    }
    return { name: `g${i}.md`, token, values, text: `${text}\n` };
  });
}
/** A NOTE AFTER THE VALUE, of every kind, on items, plain lines and bare items; all notes on some documents, one noted line among plain ones on others. `notes` must stay readable. */
const NOTES = [' (HMI 1)', ', HMI 1', ' - HMI 1', ' – HMI 1', ' / HMI 1', '; HMI 1', ' # HMI 1', ' // HMI 1', ' HMI 1', ' (old)', ' until March', ' (HMI-2), see the binder', ' - kept by the shift lead'];
const NOTE_FORMS: Array<(i: number, v: string) => string> = [(i, v) => `- admin${i}: ${v}`, (i, v) => `operator ${i}: ${v}`, (_i, v) => `- ${v}`, (i, v) => `- panel ${i} -> ${v}`, (i, v) => `- panel ${i} => ${v}`, (i, v) => `- panel ${i} = ${v}`, (i, v) => `- panel ${i} – ${v}`, (i, v) => `panel ${i} | ${v}`, (i, v) => `- login${i} / ${v}`];
function noted(n: number): Doc[] {
  return Array.from({ length: n }, (_x, i) => {
    const token = `Qq6${String(i).padStart(3, '0')}zz`; const head = ['Passwords:', '## Passwords', '**Passwords**', '## Passwords\n\n### Hall 2'][i % 4]!; const form = NOTE_FORMS[i % NOTE_FORMS.length]!;
    const values = Array.from({ length: 1 + ((i * 11) % 40) }, pw);
    const lines = values.map((v, j) => form(j + 1, v) + (i % 3 === 0 && j !== values.length >> 1 ? '' : NOTES[(i + j) % NOTES.length]!));
    if (i % 5 === 0 && values.length > 4) lines.splice(values.length >> 1, 0, `Hall ${i}:`);
    return { name: `n${i}.md`, token, values, text: `# ${token} panel notes\n\n${head}\n\n${lines.join(i % 7 === 3 ? '\n\n' : '\n')}\n` };
  });
}
/** A WEAK PASSWORD AFTER A USER NAME: the validation pass's 24 line forms, each with three weak shapes (short with a symbol, lower case and digits, digits only). */
const USER_FORMS = ['- HMI: admin / {v}', '- PLC: operator/{v}', '- SCADA: service, {v}', 'HMI: admin / {v}', '- admin / {v}', '- user: admin, password: {v}', '- HMI 1 - admin / {v}', '- Router: root:{v}', '- HMI: admin {v}', '- HMI: user admin pw {v}', '- HMI: admin | {v}', '- HMI: admin -> {v}',
  '- HMI (hall 2): admin / {v}', '1. HMI panel: admin / {v}', '* **HMI**: admin / `{v}`', '- Login: admin Password: {v}', '- HMI = admin / {v}', '- admin@HMI: {v}', '- HMI: Admin1 / {v}', '- HMI: admin \\ {v}', '- HMI: {v} (user admin)', '- HMI: admin & {v}', '- HMI - admin - {v}', '| HMI | admin | {v} |'];
function userPairs(head: string, offset: number): Doc[] {
  const shapes = [(): string => `${chars(1, 'ABCDEFGH')}${chars(1, LOW)}#${chars(2, '0123456789')}${chars(1, LOW)}`, (): string => `${chars(7, LOW)}${chars(4, '0123456789')}`, (): string => `8${chars(7, '0123456789')}`];
  return shapes.flatMap((shape, k) => USER_FORMS.map((form, i) => { const token = `Qq2${String(offset + k * 24 + i).padStart(3, '0')}zz`; const v = shape(); const line = form.replace('{v}', v);
    return { name: `u${offset + k * 24 + i}.md`, token, values: [v], text: `# ${token} panel notes\n\n${head}\n\n${line.startsWith('|') ? `| Unit | Name | Value |\n|---|---|---|\n${line}` : line}\n` }; }));
}
/** the three files of the sixth validation pass, as they were */
function sixth(): Doc[] {
  const make = (i: number, head: string, line: (name: string, v: string, note: string) => string): Doc => { const token = `Qq500${i}zz`; const values = [pw(), pw(), pw()]; const notes = ['HMI 1', 'HMI 2', 'PLC']; return { name: `s${i}.md`, token, values, query: `${token} sheet passwords admin operator service HMI PLC`, text: `# Sheet ${token}\n\n${head}\n\n${values.map((v, j) => line(['admin', 'operator', 'service'][j]!, v, notes[j]!)).join('\n')}\n` }; };
  return [
    make(1, 'Passwords:', (name, v, note) => `- ${name}: ${v} (${note})`),
    make(2, '## Passwords', (name, v, note) => `- ${name}: ${v} (${note})`),
    make(3, 'Passwords:', (name, v) => `- ${name}: ${v}${name === 'operator' ? ' (old)' : ''}`),
    make(4, 'Passwords:', (name, v, note) => `${name}: ${v} (${note})`),
    make(5, 'Passwords:', (_name, v, note) => `- ${v} (${note})`),
    make(6, 'Passwords:', (name, v, note) => `- ${name}: ${v}, ${note}`),
    make(7, 'Passwords:', (name, v, note) => `- ${name}: ${v} - ${note}`),
    make(8, 'Passwords:', (name, v) => `- ${name} -> ${v}`),
  ];
}
/** the three recipes of the validation pass, as they were */
function recipes(): Doc[] {
  const make = (name: string, token: string, head: (b: string) => string, n: number): Doc => { const s = SHAPES[0]!(n, pw); return { name, token, values: s.values, text: head(s.body) }; };
  const split = (b: string): string => { const l = b.split('\n'); return `### Hall 2\n\n${l.slice(0, 20).join('\n')}\n\n### Hall 3\n\n${l.slice(20).join('\n')}`; };
  return [
    make('r1.md', 'Qq9001zz', (b) => `# Site Qq9001zz\n\n## Passwords\n\n### Hall 2\n\n${b}\n`, 6),
    make('r2.md', 'Qq9002zz', (b) => `# Passwords Qq9002zz\n\n## Hall 2\n\n${b}\n`, 6),
    make('r3.md', 'Qq9003zz', (b) => `# Site Qq9003zz\n\n## Passwords\n\n${split(b)}\n`, 40),
  ];
}

interface Result { docs: number; passages: number; planted: number; masked: number; shownToAgents: string[]; inRequests: string[]; violations: string[]; requests: Record<string, number> }

async function world(docs: Doc[], extra: Record<string, unknown>, faces: boolean): Promise<Result> {
  const home = path.join(tmp, `w${++worlds}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store'); const base = `http://127.0.0.1:${port}`;
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  for (const d of docs) fs.writeFileSync(path.join(dir, d.name), d.text);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, embedding: { baseUrl: `${base}/v1`, model: 'fake-embed', dimensions: 64 }, rerank: { baseUrl: base, model: 'fake-rerank' }, answer: { provider: 'openai-compatible', baseUrl: `${base}/v1`, model: 'fake-chat', maxContextChars: 200000 }, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir] }], ...extra }));
  const env: NodeJS.ProcessEnv = { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' };
  captured = []; resetCaches(); resetNeuralHealth();
  const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!; const passages = buildIndex(corpus, store).chunks.length;
  if (extra['metadata']) await metaCorpus(corpus, cfg, store);
  await embedIndex(corpus, cfg, store, env);
  const lib = openLibrary(cfg, env); const plan = lib.plan({ cwd: home });
  const [a, b] = InMemoryTransport.createLinkedPair(); const mcp = createLibrarianMCP(undefined, { env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
  await Promise.all([mcp.connect(a), client.connect(b)]);
  const keys = path.join(home, 'keys.json'); const key = addKey(keys, { libraries: ['handbook'] }).key;
  const srv = createHttpServer({ host: '127.0.0.1', port: 0, env, cwd: home, keysFile: keys, log: () => undefined }); const at = await srv.listen();
  const shown: string[] = []; const returned = new Set<string>(); let nth = 0;
  for (const d of docs) {
    const q = d.query ?? `${d.token} panel hall`;
    const g = guarding(env, home); const agent = await lib.searchAsync(q, { cwd: home, k: 60, perFile: 60, reader: { point: 'agent' }, guarding: g });
    const mine = agent.hits.filter((h) => h.rel === d.name);
    shown.push(JSON.stringify(mine));
    if (extra['graph']) shown.push(JSON.stringify(lib.graph(agent.hits, plan, { g, reader: { point: 'agent' } })));
    const lines = d.text.split('\n');
    for (const v of d.values) { const line = lines.findIndex((l) => l.includes(v)) + 1; if (mine.some((h) => line >= h.start && line <= h.end)) returned.add(v); }
    await lib.ask(q, { cwd: home, k: 60 });   // (no reader: the passages as they are stored go to the answer model's guard)
    await lib.ask(q, { cwd: home, k: 20, reader: { point: 'terminal' } });
    if (faces && nth++ % 8 === 0) {
      for (const name of ['corpus_search', 'corpus_answer']) shown.push(((await client.callTool({ name, arguments: { query: q, k: 20, cwd: home } })) as { content: Array<{ text: string }> }).content[0]!.text);
      for (const route of ['search', 'answer']) shown.push(await (await fetch(`http://127.0.0.1:${at.port}/v1/${route}?q=${encodeURIComponent(q)}&k=20`, { headers: { authorization: `Bearer ${key}` } })).text());
    }
  }
  await client.close(); await mcp.close(); await srv.close();
  const agentText = shown.join('\n'); const sent = captured.map(([, body]) => body).join('\n'); const all = docs.flatMap((d) => d.values);
  const masked = [...returned].filter((v) => !agentText.includes(v));
  const requests: Record<string, number> = {}; for (const [route] of captured) requests[route] = (requests[route] ?? 0) + 1;
  return { docs: docs.length, passages, planted: all.length, masked: masked.length, shownToAgents: all.filter((v) => agentText.includes(v)), inRequests: all.filter((v) => sent.includes(v)), violations: masked.filter((v) => sent.includes(v)), requests };
}

const total: Result = { docs: 0, passages: 0, planted: 0, masked: 0, shownToAgents: [], inRequests: [], violations: [], requests: {} };
function add(r: Result): void { total.docs += r.docs; total.passages += r.passages; total.planted += r.planted; total.masked += r.masked; total.inRequests.push(...r.inRequests); total.shownToAgents.push(...r.shownToAgents); total.violations.push(...r.violations); for (const [k, v] of Object.entries(r.requests)) total.requests[k] = (total.requests[k] ?? 0) + v; }
/** a value that is planted and never sent; `masked` near `planted` shows the check is not empty */
function holds(r: Result): void {
  expect(r.violations).toEqual([]);
  expect(r.inRequests).toEqual([]);
  expect(r.shownToAgents).toEqual([]);
  expect(r.masked).toBeGreaterThan(r.planted * 0.95);
  for (const route of ['/v1/embeddings', '/rerank', '/v1/chat/completions']) expect(r.requests[route], route).toBeGreaterThan(0);
}

/** THE SAME SET ON EVERY ROUTE. "Absent from a model request when an agent does not see it" cannot see two routes that are wrong in the same direction on one side only: here each document is small (one passage) and every library
 *  is small, so that each passage reaches every route, and the values LEFT in it must be the same on the embedding, rerank, answer (with and without a reader), agent, MCP and no-role HTTP routes. The shapes are the validation
 *  pass's generator: every kind of note, a second value with and without its own label, strong and weak values, nested lists, and a Word file. */
const weak = (i: number): string => (i % 3 === 0 ? `zq${chars(5, LOW)}${chars(3, '0123456789')}` : i % 3 === 1 ? `Zq${chars(3, LOW)}${chars(2, 'ABCDEFGH')}${chars(4, LOW)}` : `zq${chars(4, LOW)}#${chars(4, LOW)}`);
const SECOND: Array<(v: string, w: string) => string> = [
  (v, w) => `${v} (new: ${w})`, (v, w) => `${v} (was: ${w})`, (v, w) => `${v}, spare: ${w}`, (v, w) => `${v}; backup: ${w}`, (v, w) => `${v} - new: ${w}`, (v, w) => `${v} (old ${w})`, (v, w) => `${v} / ${w}`, (v, w) => `old ${v} new ${w}`,
  (v, w) => `${v} -> ${w}`, (v, w) => `${v} now ${w}`, (v, w) => `${v} ${w}`, (v, w) => `user ${v} (spare ${w})`,
];
const NAMED: Array<(i: number, body: string) => string> = [
  (i, b) => `- admin u${i}: ${b}`, (i, b) => `${i}. HMI u${i}: ${b}`, (i, b) => `admin u${i}: ${b}`, (i, b) => `- HMI u${i} -> ${b}`, (i, b) => `- unit u${i} = ${b}`, (i, b) => `- panel u${i} | ${b}`, (i, b) => `- Boiler panel ${i} - ${b}`,
  (i, b) => `- Packing line ${i} / ${b}`, (i, b) => `- hall ${i}\n  - u${i}: ${b}`,
];
const HEADED: Array<(t: string, b: string) => string> = [(t, b) => `# ${t} panel notes\n\n## Passwords\n\n${b}\n`, (t, b) => `# ${t} panel notes\n\nPasswords:\n\n${b}\n`, (t, b) => `# ${t} panel notes\n\n**Passwords**\n\n${b}\n`, (t, b) => `# ${t} panel notes\n\n## Passwords\n\n### Hall 2\n\n${b}\n`,
  (t, b) => `# ${t} panel notes\n\nPasswords:\n\nThe shift lead keeps this list.\n\nParts:\n\n${b}\n`];
interface Pair extends Doc { strong: string[] }
function paired(n: number): Pair[] {
  return Array.from({ length: n }, (_x, i) => {
    const token = `Qq4${String(i).padStart(3, '0')}zz`; const values: string[] = []; const strong: string[] = [];
    const lines = [0, 1, 2].map((j) => {
      const v = (i + j) % 4 === 3 ? weak(i + j) : pw(); const w = (i + j) % 2 ? weak(i + 2 * j) : pw(); values.push(v, w); for (const x of [v, w]) if (x.startsWith('V')) strong.push(x);
      return NAMED[(i + (i % 2 ? j : 0)) % NAMED.length]!(j + 1, SECOND[(i * 5 + j * 3) % SECOND.length]!(v, w));
    });
    return { name: `p${i}.md`, token, values, strong, text: HEADED[i % HEADED.length]!(token, lines.join('\n')) };
  });
}
/** nested lists in a Word file, one paragraph each */
function word(): Array<Pair & { bytes: Uint8Array }> {
  const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); const para = (t: string): string => `<w:p><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
  return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const token = `Qq3${String(i).padStart(3, '0')}zz`; const values: string[] = []; const strong: string[] = []; const lines: string[] = ['Passwords:', '- hall'];
    for (let j = 0; j < 3; j++) { const v = pw(); const w = j % 2 ? weak(i + j) : pw(); values.push(v, w); strong.push(v); if (w.startsWith('V')) strong.push(w); lines.push(`  - u${i}x${j}: ${SECOND[(i * 3 + j) % SECOND.length]!(v, w)}`); if (j === 1) lines.push('', 'Parts:', ''); }
    // (the query names two files: a reranker is asked only about two passages or more)
    return { name: `w${i}.docx`, query: `${token} Qq3${String((i + 1) % 8).padStart(3, '0')}zz`, token, values, strong, text: lines.join('\n'), bytes: docxFixture({ body: [`${token} panel notes`, ...lines.filter((l) => l.trim())].map(para).join('') }) };
  });
}
/** a weak password after a user name, with every note (the ninth pass's recipes): no route may hold one. One small file for each note and label, and a Word list for each label. */
const AFTER = ['', ', HMI 1', ' - spare', ' # spare unit', ' until March', ', spare unit', '; rotate in May', ' spare'];
function noteAfterPair(): Array<Pair & { bytes?: Uint8Array }> {
  const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); const para = (t: string): string => `<w:p><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
  const out: Array<Pair & { bytes?: Uint8Array }> = [];
  const lines = (i: number, note: string): { lines: string[]; values: string[] } => { const values = [weak(i), weak(i + 1), weak(i + 2)]; return { values, lines: [`- HMI: admin / ${values[0]}${note}`, `- PLC: operator ${values[1]}${note}`, `- SCADA: j.smith / ${values[2]}${note}`] }; };
  for (const [h, head] of ['Passwords:', '## Passwords'].entries()) AFTER.forEach((note, i) => { const token = `Qq2${h}${String(i).padStart(2, '0')}zz`; const l = lines(i, note); out.push({ name: `n${h}${i}.md`, token, values: l.values, strong: l.values, text: `# ${token} panel notes\n\n${head}\n\n${l.lines.join('\n')}\n` }); });
  for (const i of [0, 1]) { const token = `Qq1${String(i).padStart(3, '0')}zz`; const l = lines(i, AFTER[5 + i]!); const text = ['Passwords:', ...l.lines].join('\n'); out.push({ name: `n${i}.docx`, query: `${token} Qq1${String(1 - i).padStart(3, '0')}zz`, token, values: l.values, strong: l.values, text, bytes: docxFixture({ body: [`${token} panel notes`, 'Passwords:', ...l.lines].map(para).join('') }) }); }
  return out;
}
async function sameOnEveryRoute(docs: Array<Pair & { bytes?: Uint8Array }>): Promise<{ values: number; left: number; differences: string[]; strongLeft: string[] }> {
  const home = path.join(tmp, `w${++worlds}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store'); const base = `http://127.0.0.1:${port}`;
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  for (const d of docs) fs.writeFileSync(path.join(dir, d.name), d.bytes ?? d.text);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, embedding: { baseUrl: `${base}/v1`, model: 'fake-embed', dimensions: 64 }, rerank: { baseUrl: base, model: 'fake-rerank' }, answer: { provider: 'openai-compatible', baseUrl: `${base}/v1`, model: 'fake-chat', maxContextChars: 200000 }, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir], extensions: ['.md', '.docx'] }] }));
  const env: NodeJS.ProcessEnv = { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' };
  captured = []; resetCaches(); resetNeuralHealth();
  const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!;
  await extractCorpus(corpus, store); buildIndex(corpus, store); await embedIndex(corpus, cfg, store, env);
  const sentTo = (route: string): string => captured.filter(([r]) => r.endsWith(route)).map(([, b]) => b).join('\n');
  const indexed = sentTo('/embeddings');
  const lib = openLibrary(cfg, env);
  const [a, b] = InMemoryTransport.createLinkedPair(); const mcp = createLibrarianMCP(undefined, { env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
  await Promise.all([mcp.connect(a), client.connect(b)]);
  const keys = path.join(home, 'keys.json'); const key = addKey(keys, { libraries: ['handbook'] }).key;
  const srv = createHttpServer({ host: '127.0.0.1', port: 0, env, cwd: home, keysFile: keys, log: () => undefined }); const at = await srv.listen();
  const differences: string[] = []; const strongLeft: string[] = []; let values = 0; let left = 0;
  for (const d of docs) {
    const q = d.query ?? `${d.token} panel notes`; const routes: Record<string, string> = { embedding: indexed };
    captured = [];
    routes['agent'] = JSON.stringify((await lib.searchAsync(q, { cwd: home, k: 20, reader: { point: 'agent' } })).hits.filter((h) => h.rel === d.name));
    routes['rerank'] = sentTo('/rerank');
    captured = []; await lib.ask(q, { cwd: home, k: 20 }); routes['answer'] = sentTo('/chat/completions');
    captured = []; await lib.ask(q, { cwd: home, k: 20, reader: { point: 'agent' } }); routes['answer for an agent'] = sentTo('/chat/completions');
    for (const name of ['corpus_search', 'corpus_answer']) routes[name] = ((await client.callTool({ name, arguments: { query: q, k: 20, cwd: home } })) as { content: Array<{ text: string }> }).content[0]!.text;
    routes['http'] = await (await fetch(`http://127.0.0.1:${at.port}/v1/search?q=${encodeURIComponent(q)}&k=20`, { headers: { authorization: `Bearer ${key}` } })).text();
    const inAll = (text: string): string => d.values.filter((v) => text.includes(v)).join(' ');
    // (corpus_answer's extractive text holds sentences, not every line: it may only hold less)
    const want = inAll(routes['embedding']!); values += d.values.length; left += want ? want.split(' ').length : 0;
    for (const [name, text] of Object.entries(routes)) {
      if (name === 'corpus_answer') { const more = d.values.filter((v) => text.includes(v) && !want.includes(v)); if (more.length) differences.push(`${d.name} ${name} shows more`); continue; }
      if (!text.includes(d.token)) differences.push(`${d.name}: did not reach ${name}`); else if (inAll(text) !== want) differences.push(`${d.name} ${name}: ${inAll(text).split(' ').length} left, embedding ${want.split(' ').length}\n${d.text}`);
    }
    for (const v of d.strong) if (Object.values(routes).some((t) => t.includes(v))) strongLeft.push(v);
  }
  await client.close(); await mcp.close(); await srv.close();
  return { values, left, differences, strongLeft };
}

describe('what an agent is not shown, no model is sent', () => {
  it('the three recipes of the validation pass', async () => { const r = await world(recipes(), {}, true); add(r); holds(r); }, 200000);
  it.each([0, 1, 2, 3, 4, 5, 6, 7])('generated documents, set %i (40 documents; every second set with an entity graph)', async (set) => {
    const r = await world(documents(40, set * 40), set % 2 ? { graph: {} } : {}, true); add(r); holds(r);
  }, 250000);
  it.each([0, 1, 2])('grouped and interrupted lists, set %i (40 documents): nothing under the reach leaves', async (set) => {
    const r = await world(grouped(120).slice(set * 40, set * 40 + 40), set === 1 ? { graph: {} } : {}, true); add(r); holds(r);
    console.log(`[routes] grouped set ${set}: ${r.docs} documents, ${r.passages} passages, ${r.planted} values, ${r.masked} masked for an agent, ${r.shownToAgents.length} in an agent output, ${r.inRequests.length} in a model request`);
  }, 250000);
  it('the files of the sixth validation pass: a note after the value', async () => { const r = await world(sixth(), {}, true); add(r); holds(r); }, 250000);
  it.each([0, 1, 2])('a note after the value, set %i (40 documents)', async (set) => {
    const r = await world(noted(120).slice(set * 40, set * 40 + 40), set === 2 ? { graph: {} } : {}, true); add(r); holds(r);
    console.log(`[routes] notes set ${set}: ${r.docs} documents, ${r.passages} passages, ${r.planted} values, ${r.masked} masked for an agent, ${r.shownToAgents.length} in an agent output, ${r.inRequests.length} in a model request`);
  }, 250000);
  it.each([0, 1, 2, 3, 4, 5])('a second value on the line, set %i: the same values are masked on every route', async (set) => {
    const r = await sameOnEveryRoute(paired(48).slice(set * 8, set * 8 + 8));
    console.log(`[routes] same set ${set}: ${r.values} values, ${r.left} left on every route alike, ${r.differences.length} differences, ${r.strongLeft.length} strong values left`);
    expect(r.differences).toEqual([]); expect(r.strongLeft).toEqual([]); expect(r.left).toBeLessThan(r.values * 0.35);
  }, 250000);
  it('nested lists in a Word file: the same values are masked on every route', async () => {
    const r = await sameOnEveryRoute(word());
    console.log(`[routes] word: ${r.values} values, ${r.left} left on every route alike, ${r.differences.length} differences, ${r.strongLeft.length} strong values left`);
    expect(r.differences).toEqual([]); expect(r.strongLeft).toEqual([]);
  }, 250000);
  it('a weak password after a user name and before a note: on no route', async () => {
    const r = await sameOnEveryRoute(noteAfterPair());
    console.log(`[routes] note after pair: ${r.values} values, ${r.left} left on a route, ${r.differences.length} differences, ${r.strongLeft.length} on any route`);
    expect(r.differences).toEqual([]); expect(r.strongLeft).toEqual([]); expect(r.left).toBe(0);
  }, 250000);
  it.each(['Passwords:', '## Passwords'])('a weak password after a user name, under %s (24 forms, three shapes)', async (head) => {
    const r = await world(userPairs(head, head.startsWith('#') ? 100 : 0), {}, true); add(r); holds(r); expect(r.planted).toBe(72); expect(r.masked).toBe(72);
    console.log(`[routes] user / password ${head}: ${r.planted} values, ${r.masked} masked for an agent, ${r.shownToAgents.length} in an agent output, ${r.inRequests.length} in a model request`);
  }, 250000);
  it('metadata fields', async () => {
    const docs: Doc[] = Array.from({ length: 24 }, (_x, i) => {
      const token = `Qq8${String(i).padStart(3, '0')}zz`; const wifi = pw(); const door = code();
      return { name: `m${i}.md`, token, query: `${token} shift notes wifi password door panel`, values: [wifi, door], text: `# ${token} shift notes\n\nWifi password: ${wifi}\nDoor code: ${door}\n\n## Work\n\nThe ${token} panel in hall 2 is checked at the start of the shift.\n` };
    });
    const r = await world(docs, { metadata: { sources: ['header', 'page1'], fields: { wifi: { labels: ['Wifi password'] }, entry: { labels: ['Door code'] } } } }, true); add(r); holds(r);
  }, 250000);
  it('the numbers', () => {
    console.log(`[routes] ${total.docs} documents, ${total.passages} passages, ${total.planted} values planted, ${total.masked} masked for an agent, ${total.violations.length} of those in a model request, ${total.inRequests.length} planted values in a model request, ${total.shownToAgents.length} in an agent, MCP or no-role HTTP output; requests ${JSON.stringify(total.requests)}`);
    expect(total.docs).toBeGreaterThanOrEqual(300); expect(total.violations).toEqual([]);
  });
});
