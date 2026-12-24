// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A LABEL HAS TWO SCOPES. SURE: the block it introduces (it ends at a heading, another lead-in line, a sentence or a change of shape): masked for every reader. REACH: on to the next heading: what has a secret's shape there is
// `secret.listed`: kept from models, agents and network callers, shown to a person. So 2,000 clean lines after the block are untouched for a person, and after a new heading for everyone. Through the real splitter; invented values.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/config.js';
import { openLibrary } from '../../src/library.js';
import { joinedInput, safeToEmbed, type EmbeddingSettings } from '../../src/embed.js';
import { passageContexts } from '../../src/neural.js';
import { guarding, guardHit, type Reader } from '../../src/redaction.js';
import { aboveOf, ABOVE } from '../../src/carry.js';
import { guard } from '../../src/redact/index.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { chunkKeys, embedParts } from '../../src/vectors.js';
import type { Hit } from '../../src/retrieve.js';

let seed = 23;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const digits = (n: number): string => chars(n, '0123456789');
const pw = (): string => 'V' + chars(3, 'abcdefghjkmnpq') + '#' + chars(2, 'ABCDEFGH') + digits(3) + chars(4, 'rstuvwyz');
const CLEAN = Array.from({ length: 2000 }, (_x, i) => [
  `Revision: Rev${'ABCD'[i % 4]}${(i % 8) + 1} row ${i}`.replace(/ row \d+$/, i % 2 ? '' : `-${i}`),
  `Checksum of the program file: ${chars(32, '0123456789abcdef')}`,
  `Panel: HMI-${i}`, `Changed: 2026-0${(i % 8) + 1}-1${i % 9}`, `Owner: J.Smith${i}`, `Part: ${digits(3)}-${digits(2)}-${digits(4)}`,
  `PN-${digits(5)}-${'ABC'[i % 3]}`, `Policy: PR-SEC-${digits(3)}`, `Torque the M${6 + (i % 7)} bolt to ${20 + (i % 90)} Nm in step ${i}.`, `Endpoint: /api/v${(i % 3) + 1}/item${i}`,
][i % 10]!);
const LIST = Array.from({ length: 8 }, pw).map((v, i) => `- HMI panel ${i + 1}: ${v}`);
const PLAIN = LIST.map((l) => l.slice(2));
const bullets = (l: string[]): string => l.map((x) => `- ${x}`).join('\n');
const ENDS: Array<[tag: string, doc: string, secrets: string[]]> = [
  ['a blank line, then loose lines', `# Sheet\n\nPasswords:\n\n${LIST.join('\n')}\n\n${CLEAN.join('\n\n')}\n`, LIST],
  ['a sentence, then bullets', `# Sheet\n\nPasswords:\n\n${LIST.join('\n')}\n\nThe parts below are stocked.\n\n${bullets(CLEAN)}\n`, LIST],
  ['a second lead-in', `# Sheet\n\nPasswords:\n\n${LIST.join('\n')}\n\nParts:\n\n${bullets(CLEAN)}\n`, LIST],
  ['a new heading', `# Sheet\n\nPasswords:\n\n${LIST.join('\n')}\n\n## Maintenance\n\n${CLEAN.join('\n\n')}\n`, LIST],
  ['heading "## Passwords", then "## Parts"', `# Sheet\n\n## Passwords\n\n${LIST.join('\n')}\n\n## Parts\n\n${CLEAN.join('\n')}\n`, LIST],
  ['heading "## Passwords", then the lead-in "Parts:"', `# Sheet\n\n## Passwords\n\n${LIST.join('\n')}\n\nParts:\n\n${bullets(CLEAN)}\n`, LIST],
  ['plain lines, then a second lead-in', `# Sheet\n\nPasswords:\n\n${PLAIN.join('\n')}\n\nParts:\n\n${CLEAN.join('\n')}\n`, PLAIN],
];
const DIRECT: Array<[tag: string, doc: string]> = [
  ['bullet list, clean bullets directly after it', `# Sheet\n\nPasswords:\n\n${LIST.join('\n')}\n${bullets(CLEAN)}\n`],
  ['plain lines, clean lines directly after them', `# Sheet\n\nPasswords:\n\n${PLAIN.join('\n')}\n${CLEAN.join('\n')}\n`],
  ['bullet list, clean bullets without one sentence among them', `# Sheet\n\nPasswords:\n\n${LIST.join('\n')}\n${bullets(CLEAN.filter((x) => !x.endsWith('.')))}\n`],
];

let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-scope-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** The document through the real splitter and store: per reader, and as embedded, how many clean lines are changed and how many of the list's values are left. */
function run(document: string, secrets: string[]): { lines: number; masked: Record<string, number>; left: Record<string, number> } {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(dir, 'a.md'), document);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir] }] }));
  fs.writeFileSync(path.join(home, '.cortex', 'redaction.policy.json'), JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, roles: { serve: ['secret.code', 'secret.listed'] } }));
  const env: NodeJS.ProcessEnv = { HOME: home }; resetCaches();
  const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!; const { chunks } = buildIndex(corpus, store); const keys = chunkKeys(corpus, store, chunks);
  const g = guarding(env, home); const raw = chunks.map((c) => c.text).join('\n'); const out: Record<string, string> = {};
  const readers: Array<[string, Reader]> = [['person', { point: 'terminal' }], ['agent', { point: 'agent' }], ['http', { point: 'person' }], ['granted', { point: 'person', role: 'serve' }]];
  for (const [name, reader] of readers) out[name] = chunks.map((c) => { const above = aboveOf(chunks, c); const h: Hit = { n: 1, corpus: corpus.id, file: c.file, rel: 'a.md', heading: c.heading, start: c.start, end: c.end, text: c.text, score: 1, via: ['bm25'], cover: 1, ...(above !== undefined ? { [ABOVE]: above } : {}) }; return guardHit(h, g, reader, corpus)!.text; }).join('\n');
  const contexts = passageContexts(corpus, store, chunks, keys); const s = { provider: 'openai-compatible', baseUrl: 'https://models.example/v1', documentPrefix: '', queryPrefix: '' } as unknown as EmbeddingSettings;
  out['embed'] = chunks.map((c, i) => safeToEmbed(s, embedParts(c, ''), g, contexts.get(keys[i]!)!, `e${i}`).text).join('\n');
  expect(joinedInput({ prefix: '', heading: 'A', text: 'b' })).toBe('A\nb');
  const present = CLEAN.filter((x) => raw.includes(x)); const values = secrets.map((l) => l.split(': ')[1]!);
  return { lines: present.length, masked: Object.fromEntries(Object.entries(out).map(([k, t]) => { const have = new Set(t.split('\n').map((l) => l.replace(/^- /, ''))); return [k, present.filter((x) => !have.has(x)).length]; })), left: Object.fromEntries(Object.entries(out).map(([k, t]) => [k, values.filter((v) => t.includes(v)).length])) };
}

describe('2,000 clean lines after the block', () => {
  it.each(ENDS)('after %s: a person reads them all; the list is masked', (tag, document, secrets) => {
    const r = run(document, secrets);
    console.log(`[scope] after ${tag}: ${r.lines} clean lines; masked ${JSON.stringify(r.masked)}; list values left ${JSON.stringify(r.left)}`);
    expect(r.lines).toBeGreaterThanOrEqual(1990);
    for (const route of ['person', 'agent', 'http', 'embed', 'granted']) expect(r.left[route], route).toBe(0);
    expect(r.masked['person']).toBe(0); expect(r.masked['granted']).toBe(0);
    // a new heading ends the reach too: nobody loses a line. Within the section, what has a secret's shape is kept from models and agents (the stated cost)
    for (const route of ['agent', 'http', 'embed']) { if (/new heading|then "## Parts"/.test(tag)) expect(r.masked[route], route).toBe(0); else expect(r.masked[route], route).toBeGreaterThan(0); }
  }, 120000);
  it('directly after the list with no separator they are part of the list by shape (a documented limit): the number', () => {
    for (const [tag, document] of DIRECT) { const r = run(document, []); console.log(`[scope] ${tag}: ${r.lines} clean lines, masked ${JSON.stringify(r.masked)}`); expect(r.masked['person']).toBeGreaterThan(0); expect(r.masked['person']).toBeLessThanOrEqual(r.lines); }
  }, 120000);
});

describe('where the sure scope ends and where it does not', () => {
  const v = pw(); const w = pw();
  const masked = (text: string, value: string, point: 'agent' | 'terminal'): boolean => !guard(text, point, undefined, undefined, {}).text.includes(value);
  it.each([
    ['another lead-in, whatever its words', `Passwords:\n\n- a panel: ${v}\n\nStock on the shelf:\n\n- bin: ${w}\n`],
    ['a sentence', `Passwords:\n\nPanel a: ${v}\n\nThe rest of this page is about the stores and the yard.\n\nBin: ${w}\n`],
    ['a list, then a line that is no list item', `Passwords:\n\n- a panel: ${v}\nBin: ${w}\n`],
    ['plain lines, a blank line, a line of another form', `Passwords:\n\nPanel a: ${v}\n\nStores and yard\nBin: ${w}\n`],
    ['under a password heading, a lead-in of its own', `## Passwords\n\n- a panel: ${v}\n\nParts:\n\n- bin: ${w}\n`],
  ])('ends at %s: after it the value is kept from a model and shown to a person', (_tag, text) => {
    expect(masked(text, v, 'terminal')).toBe(true); expect(masked(text, v, 'agent')).toBe(true); expect(masked(text, w, 'agent')).toBe(true); expect(masked(text, w, 'terminal')).toBe(false);
  });
  it.each([
    ['a sentence that introduces the list', `Passwords:\n\nThese are changed by the shift lead every quarter.\n\n- a panel: ${v}\n- b panel: ${w}\n`],
    ['an entry left blank', `Passwords:\n\nHMI panel 1: ${v}\nHMI panel spare:\n\nHMI panel 2: ${w}\n`],
    ['a blank line between items', `Passwords:\n\n- a panel: ${v}\n\n- b panel: ${w}\n`],
    ['an item that ends with a full stop', `Passwords:\n\n- a panel: ${v}.\n- b panel: ${w}.\n`],
    ['an item of the list that is a sentence', `Passwords:\n\n- a panel: ${v}\n- c panel: ask the duty engineer.\n- b panel: ${w}\n`],
    ['a lower heading under a password heading', `## Passwords\n\n- a panel: ${v}\n\n### Hall 2\n\n- b panel: ${w}\n`],
    ['group lines under a password heading', `## Passwords\n\nHall 1:\n- panel 1: ${v}\n\nHall 2:\n- panel 2: ${w}\n`],
    ['group lines under a lead-in', `Passwords:\n\nHall 1:\n- panel 1: ${v}\nHall 2:\n\n- panel 2: ${w}\n`],
    ['a group line inside a list', `Passwords:\n\n- panel 1: ${v}\n\nHall 2:\n\n- panel 2: ${w}\n`],
    ['plain groups', `Passwords:\n\nPanel 1: ${v}\nSouth hall:\nPanel 2: ${w}\n`],
  ])('goes on over %s', (_tag, text) => { for (const point of ['agent', 'terminal'] as const) { expect(masked(text, v, point)).toBe(true); expect(masked(text, w, point)).toBe(true); } });
});

describe('a listed value on the way to an answer model and back', () => {
  it('the model gets a placeholder; a person and a granted HTTP role read the value in its answer; secret.code alone does not show it', async () => {
    const list = pw(); const after = pw(); const sent: string[] = [];
    // a model that quotes the line it was given
    const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { sent.push(b); const line = /Cabinet: [^\\\n"]+/.exec(b)?.[0] ?? 'nothing'; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: `${line} [1].` } }] })); }); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); const port = (server.address() as { port: number }).port;
    try {
      const home = path.join(tmp, 'mapback'); const dir = path.join(home, 'docs'); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'a.md'), `# Sheet\n\nPasswords:\n\n- HMI panel 1: ${list}\n\nThe cabinet of the north hall is listed below.\n\nCabinet: ${after}\n`);
      fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), answer: { provider: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'fake-chat' }, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir], semantic: false }] }));
      const env: NodeJS.ProcessEnv = { HOME: home, SGREP: path.join(home, 'no-such-sgrep') }; const file = path.join(home, '.cortex', 'redaction.policy.json');
      const ask = async (reader: Reader): Promise<string> => { resetCaches(); const r = await openLibrary(loadConfig(env, home, null), env).ask('cabinet north hall', { cwd: home, reader }); return r.answer.text; };
      expect(await ask({ point: 'terminal' })).toContain(`Cabinet: ${after}`);
      expect(await ask({ point: 'agent' })).not.toContain(after);
      expect(await ask({ point: 'person', role: 'serve' })).not.toContain(after);
      fs.writeFileSync(file, JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, roles: { serve: ['secret.code'] } }));
      expect(await ask({ point: 'person', role: 'serve' })).not.toContain(after);
      fs.writeFileSync(file, JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 2, roles: { serve: ['secret.code', 'secret.listed'] } }));
      expect(await ask({ point: 'person', role: 'serve' })).toContain(`Cabinet: ${after}`);
      expect(sent.length).toBe(5); for (const body of sent) { expect(body).not.toContain(after); expect(body).not.toContain(list); }
      expect(sent[0]).toContain('[SECRET:listed:A]');
    } finally { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); }
  }, 60000);
});
