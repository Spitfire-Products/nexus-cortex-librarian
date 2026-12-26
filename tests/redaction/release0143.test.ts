// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.14.3: a list under a bare password label or a lead-in, and a spreadsheet column under a password cell, are masked; a line that is only a label cannot be cleared; four more filler lines. ONLY MORE MASKING, BY ADDITION:
// the released copies are byte for byte the ones of 0.14.2. Every value here is invented.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { redactText } from '../../src/index.js';
import { OPENER_FORMS } from '../../src/redact/lists.js';
import { extractCorpus } from '../../src/extractPhase.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { embedIndex, resetNeuralHealth } from '../../src/neural.js';
import { redactionOffForTests } from '../../src/redaction.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { extractBytes } from '../../src/extract/browser.js';
import { fakeVector } from '../embedding/fakeEmbeddingServer.js';
import { xlsxFixture } from '../extract/helpers.js';

let tmp = ''; const env0 = { HOME: process.env['HOME'], CORTEX_HOME: process.env['CORTEX_HOME'], POLICY: process.env['NEXUS_REDACTION_POLICY'] };
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib0143-')); process.env['HOME'] = tmp; process.env['CORTEX_HOME'] = tmp; delete process.env['NEXUS_REDACTION_POLICY']; });
afterAll(() => { redactionOffForTests(false); for (const [k, v] of [['HOME', env0.HOME], ['CORTEX_HOME', env0.CORTEX_HOME], ['NEXUS_REDACTION_POLICY', env0.POLICY]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

let seed = 43;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const pw = (): string => ['Zq', chars(2, 'abcdefgh'), chars(2, '23456789'), '#', chars(3, 'KMNP')].join('');
const word = (): string => ['zqw', chars(5, 'abcdefgh')].join('');
const read = (text: string, point: 'agent' | 'terminal' = 'agent', cleared?: Array<{ opener: string; by: string }>) => redactText(text, { reader: { point }, ...(cleared ? { policy: { cleared } } : {}) });
const shown = (out: string, values: string[]): string[] => values.filter((v) => out.includes(v));

describe('the released copies are those of 0.14.2', () => {
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
  it.each([
    ['redact/released-rules.ts', 'cc07a33270b3bd9662a8f1b92d9ea61a875f03b05ed6d88396e791436d4f0fda'],
    ['redact/released-scan.ts', 'c54539c5f654323201ccc33d9687d4176ca861792dabc38a026212b80ba8ef8f'],
    ['redact/released-structure.ts', 'fedf46dfa68aa575720144810c01b71120ea9e441197bbf42951ec04a1ddb364'],
    ['releasedCarry.ts', 'cdc103143b4f3b929a1f1d0bcf8d752fcf69171bd030069fa8c018f751928c74'],
  ])('%s', (file, sha) => { expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(src, file))).digest('hex')).toBe(sha); });
});

const FORMS: Array<[string, (v: string, i: number) => string]> = [
  ['name: value', (v, i) => `HMI${i}: ${v}`], ['one token a line', (v) => v], ['user / value', (v) => `admin / ${v}`], ['bulleted', (v, i) => `- HMI panel ${i}: ${v}`], ['pipe rows with no header', (v, i) => `| HMI${i} | ${v} |`],
];
const LEADS = ['Passwords', 'Panel passwords', 'Logins and passwords', 'Panel passwords (hall 2)', 'HMI logins', 'Password list', 'Passwords 2026', 'The panel passwords are', 'Login data and passwords', 'The passwords are as follows', 'The panel passwords are listed below.', 'Here are the passwords'];

describe('a list under a bare label or a lead-in', () => {
  it.each(LEADS)('%s: every form, with a blank line under it or none, and as a Word file gives it', (lead) => {
    for (const [form, line] of FORMS) for (const gap of [[], [''], ['', '(1)']]) for (const between of ['\n', '\n\n']) {
      const values = [pw(), pw(), pw()];
      const text = ['Notes of the hall.', '', lead, ...gap, values.map(line).join(form === 'pipe rows with no header' ? '\n' : between), ''].join('\n');
      expect(shown(read(text).text, values), `${lead} | ${form} | ${JSON.stringify(gap)} ${between.length}`).toEqual([]);
    }
  });
  it('the name stays, the list ends at a structural end, and a person is not shown the values either', () => {
    const a = pw(); const b = pw(); const later = pw();
    const text = `Passwords\nHMI1: ${a}\nPLC: ${b}\n\nThe cabinet is opened with the grey key.\nHall 4: ${later}\n`;
    for (const point of ['agent', 'terminal'] as const) { const r = read(text, point); expect(shown(r.text, [a, b])).toEqual([]); expect(r.text).toContain('HMI1: [SECRET:password]'); expect(r.text).toContain('The cabinet is opened with the grey key.'); }
  });
  it('a group line between the entries does not end the list; a heading does', () => {
    const v = [pw(), pw(), pw()];
    expect(shown(read(`Passwords\nHMI1: ${v[0]}\nHMI2: ${v[1]}\nHall 2:\nHMI3: ${v[2]}\n`).text, v)).toEqual([]);
    const r = read(`Passwords\nHMI1: ${v[0]}\nHMI2: ${v[1]}\n\n## Stores\n\nShelf: B12\n`); expect(r.text).toContain('Shelf: B12');
  });
  it('the opener is reported: a label cannot be cleared; a sentence can, and the first entry stays', () => {
    const v = [pw(), pw(), pw()];
    const label = read(`Passwords\n${v.join('\n')}\n`); expect(label.redaction!.openers!.map((o) => [o.line, o.kind])).toEqual([[1, 'label']]);
    expect(shown(read(`Passwords\n${v.join('\n')}\n`, 'agent', label.redaction!.openers!.map((o) => ({ opener: o.id, by: 'Jo' }))).text, v)).toEqual([]);
    const logins = read(`HMI logins\n${v.join('\n')}\n`); expect(logins.redaction!.openers!.map((o) => o.kind)).toEqual(['label']);
    const text = `The panel passwords are\n${v.join('\n')}\n`; const s = read(text); expect(s.redaction!.openers!.map((o) => o.kind)).toEqual(['sentence']);
    const cleared = read(text, 'agent', s.redaction!.openers!.map((o) => ({ opener: o.id, by: 'Jo' })));
    expect(shown(cleared.text, v)).toEqual([v[1], v[2]]);
    for (const only of ['Login data and passwords', 'Passwords as follows']) expect(read(`${only}\n${v.join('\n')}\n`).redaction!.openers!.map((o) => o.kind)).toEqual(['label']);
  });
});

describe('the word where it is innocent: nothing is masked', () => {
  it.each([
    ['policy prose', 'Passwords\nA password must have at least 12 characters and one digit.\nIt expires after 90 days.\nThe last 5 passwords cannot be used again.\n'],
    ['a troubleshooting list', 'Passwords\nReset it at the panel.\nPress and hold the service button.\nCall the shift lead if nothing happens.\n'],
    ['problem, cause, remedy', 'Passwords\nProblem: the field stays empty.\nCause: the touch screen is not calibrated.\nRemedy: run the calibration from the menu.\n'],
    ['a contents page', '# Manual\n\nContents\nSafety 3\nPasswords\nUsers\nMaintenance\n'],
    ['a form field list', 'Passwords\nPassword\nConfirm password\nRemember me\n'],
    ['a UI walk-through', 'Passwords\n1. Tap the gear icon.\n2. Tap Users.\n3. Tap the name.\n'],
    ['menu words one a line', 'Passwords\nOverview\nUsers\nRoles\n'],
    ['a feature list: the word is one item among others', '- Passwords\n- Users\n- Roles\n- OAuth2\n'],
    ['document data', 'Passwords\nVersion: 2.1\nOwner: Quality\n'],
    ['one entry only', 'Passwords\nHMI: enabled\n\nThe next chapter is about the stores.\n'],
    ['a wrapped sentence', 'The passwords are\nstored as salted hashes in the database\nand are never shown in clear text.\n'],
    ['a sheet of field names', '| Field |\n| --- |\n| Username |\n| Password |\n| Confirm password |\n| Email |\n'],
  ])('%s', (_name, text) => {
    for (const point of ['agent', 'terminal'] as const) expect(read(text, point).text).toBe(text);
  });
});

const md = async (rows: Array<Array<string | null>>): Promise<string> => (await extractBytes({ name: 'a.xlsx', bytes: xlsxFixture([{ name: 'Sheet1', rows }]) })).markdown!;

describe('the words that open a list have one source: the table of lists.ts, which the README prints', () => {
  const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const tableOf = (file: string): { line: string[]; column: string[] } => {
    const rows = fs.readFileSync(file, 'utf8').split('<!-- opener-forms -->')[1]!.trim().split('\n').slice(2, 4).map((r) => [...r.split('|')[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!));
    return { line: rows[0]!, column: rows[1]! };
  };
  const inCode = { line: OPENER_FORMS.filter((f) => f.line).map((f) => f.form), column: OPENER_FORMS.filter((f) => !f.line).map((f) => f.form) };
  it.each(['README.md', '../redact/README.md'].filter((f) => fs.existsSync(path.join(pkg, f))))('%s prints exactly that table', (f) => { expect(tableOf(path.join(pkg, f))).toEqual(inCode); });
  const two = (): { values: string[]; lines: string } => { const values = [pw(), pw()]; return { values, lines: values.map((v, i) => `HMI${i}: ${v}`).join('\n') }; };
  it.each(inCode.line)('"%s" opens under a bare line, a bold line, a heading, and as a cell', (form) => {
    const word = form[0]!.toUpperCase() + form.slice(1);
    for (const lead of [word, `Panel ${form}`, `**${word}**`, `## ${word}`]) { const t = two(); expect(shown(read(`${lead}\n${t.lines}\n`).text, t.values), lead).toEqual([]); }
    const v = [pw(), pw()]; expect(shown(read(`| Doc |\n| --- |\n| ${word} |\n| ${v[0]} |\n| ${v[1]} |\n`).text, v)).toEqual([]);
  });
  it.each(inCode.column)('"%s" opens a column', (form) => { const v = [pw(), pw()]; expect(shown(read(`| Doc | |\n| --- | --- |\n| Name | ${form} |\n| HMI0 | ${v[0]} |\n| HMI1 | ${v[1]} |\n`).text, v)).toEqual([]); });
  it.each(['Credentials', 'Password', 'Passwords for the HMI panels', 'Passwörter', 'Keys', 'PINs', 'Tokens', 'Secrets'])('"%s" as a bare line adds nothing (no form of the table)', (lead) => {
    const text = `${lead}\nHMI0: kettle\nHMI1: valve\n`; expect(read(text).text).toBe(text);
  });
});

describe('an opened list ends only at a structural end, whatever an entry looks like', () => {
  const ODD = (): string[] => [`$${pw()}`, `/${pw()}`, `SUMMER_${2000 + rand(30)}`, `${1 + rand(9)}.${10 + rand(80)}.${1 + rand(9)}`, `<${pw()}>`];
  it.each(['Passwords', 'Panel passwords', 'The panel passwords are', 'The passwords are as follows'])('%s: an odd value on the second, third or last line hides nothing after it', (lead) => {
    for (const odd of ODD()) for (const at of [1, 2, 4]) for (const between of ['\n', '\n\n']) for (const form of [(v: string, i: number) => `HMI${i}: ${v}`, (v: string) => `admin / ${v}`, (v: string) => v]) {
      const v = [pw(), pw(), pw(), pw(), pw()]; v[at] = odd;
      const out = read(`${lead}\n${v.map(form).join(between)}\n`).text;
      expect(shown(out, v.filter((_, i) => i !== at)), `${odd} at ${at + 1}`).toEqual([]);
    }
  });
  it('a long name, a Status line, a sentence and a plain word stay inside; a heading, another label or a blank line with other text ends it', () => {
    const v = [pw(), pw(), pw()];
    const t = `Passwords\nHMI1: ${v[0]}\nHMI2: ${v[1]}\nThe panel in hall two near the big north door: ${v[2]}\nStatus: marmalade\nsunflower\n`;
    const r = read(t).text; expect(shown(r, [...v, 'marmalade', 'sunflower'])).toEqual([]);
    for (const end of ['## Stores\nShelf: B12', '**Stores and yard**\nShelf: B12', '\nThe stores are in the yard\nShelf: B12', 'Door codes:\n\nThe shelf is B12']) expect(read(`Passwords\nHMI1: ${v[0]}\nHMI2: ${v[1]}\n${end}\n`).text, end).toContain('B12');
  });
  it.each(['Name|Password|Notes', 'Name|IP address|Password', 'Panel|Password|Comment', 'Device|Type|Password', 'Name|User name|Password|Role'])('a header row further down the sheet (%s): the column is masked', async (head) => {
    const names = head.split('|'); const at = names.indexOf('Password'); const v = Array.from({ length: 8 }, pw);
    const text = await md([['Doc'], names, ...v.map((x, i) => names.map((_, k) => (k === at ? x : `hall ${i}`)))]);
    expect(shown(read(text).text, v)).toEqual([]);
  });
  it('a lead-in without a verb of the list is a label, behind an abbreviation too', () => {
    for (const line of ['Bldg. B passwords as follows', 'PLC no. 3 passwords as below', 'St. Mary plant logins listed below', 'Hall no. 2 passwords as follows', 'May 2026 passwords']) {
      const o = read(`${line}\n${pw()}\n${pw()}\n${pw()}\n`).redaction!.openers!; expect(o.map((x) => x.kind), line).toEqual(['label']);
    }
    expect(read(`The panel passwords are as follows\n${pw()}\n${pw()}\n`).redaction!.openers!.map((x) => x.kind)).toEqual(['sentence']);
  });
  it.each([['bracketed lead-ins', '(the panel passwords are)\n'], ['openers inside one comment', 'Panel passwords\n'], ['openers with blank lines', 'Passwords\n\n'], ['entries that end in the word', 'admin / passwords\n']])('%s: 8,000 of them cost what their length costs', (_n, line) => {
    const t0 = performance.now(); read(`<!--\n${line.repeat(8000)}-->\n`); read(line.repeat(8000)); expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('a column under a password cell', () => {
  it.each(['Passwords:', 'Password is', 'Passwords', 'Panel passwords', 'For all the panels on line two the password is'])('a one-column sheet under %s: every cell below, over every group of rows', async (lead) => {
    const v = Array.from({ length: 90 }, pw);
    const text = await md([['Doc'], [lead], ...v.map((x, i) => [`HMI${i}: ${x}`])]);
    expect(text.split('<!-- sheet:').length).toBeGreaterThan(2);
    const r = read(text); expect(shown(r.text, v)).toEqual([]);
    expect(r.redaction!.openers!.every((o) => o.kind === 'label')).toBe(true);
  });
  it('two columns: a header cell Password in a later row, and a column that stands alone; an empty cell ends it', async () => {
    const v = [pw(), word(), pw()]; const after = pw();
    const two = await md([['Doc'], ['Name', 'Password'], ...v.map((x, i) => [`HMI${i}`, x]), ['Note', null], ['Shelf', after]]);
    const r = read(two); expect(shown(r.text, v)).toEqual([]); expect(r.text).toContain('HMI0'); expect(r.text).toContain(after);
    const alone = await md([['Doc', null], [null, 'Passwords'], ...v.map((x, i) => [`HMI${i}`, x])]);
    expect(shown(read(alone).text, v)).toEqual([]);
  });
  it('a password cell opens its column whatever stands beside it', () => {
    const v = pw(); const text = `| Password | ${v} |\n| --- | --- |\n| Station | north2 |\n`;
    expect(read(text).text).toContain('north2'); expect(read(text).text).not.toContain('Station');
  });
});

describe('a line that is only a label is a label (no clearance), also with an abbreviation in it', () => {
  const sentenceKinds = (line: string): string[] => (read(`${line}\n${pw()}\nHMI: ${pw()}\nPLC: ${pw()}\n`).redaction?.openers ?? []).filter((o) => o.kind === 'sentence').map(() => line);
  it('300 label lines: none is a sentence', () => {
    const front = ['Panels of hall no. 2', 'All panels in bldg. 4', 'Panels, HMI, PLC etc.', 'Line 2 panels, rev. 4', 'HMI units approx. 4', 'All HMI units (incl. spares)', 'Anlagen in Halle Nr. 2', 'Service logins for unit no. 7', 'Hall 2 panels, see p. 4', 'Press line, hall 2. Admin', 'Section 4 of Annex B.', 'The panel and HMI service'];
    const end = ['passwords', 'password', 'Passwort', 'wifi key', 'door code']; const wrap = [(l: string) => `**${l}**`, (l: string) => l, (l: string) => `- **${l}**`, (l: string) => `> ${l}`, (l: string) => `__${l}__`];
    const bad: string[] = []; let n = 0;
    for (const f of front) for (const e of end) for (const w of wrap) { n++; bad.push(...sentenceKinds(w(`${f} ${e}`))); }
    expect(n).toBe(300); expect(bad).toEqual([]);
  });
  it('a sentence that goes on is still a sentence', () => {
    for (const line of ['WLAN security (based on IEEE 802.11i and Advanced Encryption Standard -AES). The password is', 'As agreed last week. The password is', 'Since the last audit the admin password was set to', 'For all the panels on line two the password is']) expect(sentenceKinds(line), line).toEqual([line]);
  });
});

describe('four more filler lines: a value written under one of them stays hidden under a clearance', () => {
  it.each(['(1)', '![photo](panel.png)', '(see the sticker)', 'here they are', 'these are'])('%s', (mid) => {
    const v = pw(); const text = `As agreed last week. The password is\n${mid}\n${v}\nHMI: ${pw()}\n`;
    const r = read(text); const cleared = read(text, 'agent', r.redaction!.openers!.map((o) => ({ opener: o.id, by: 'Jo' })));
    expect(cleared.text).not.toContain(v);
  });
});

describe('every route: a one-column sheet, to the embedding endpoint and to an agent', () => {
  let captured = '';
  const server = http.createServer((req, res) => { const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c)); req.on('end', () => { const body = Buffer.concat(chunks).toString('utf8'); captured += body; const j = JSON.parse(body) as { input: string[] }; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: j.input.map((t, index) => ({ index, embedding: fakeVector(t, 64) })) })); }); });
  beforeAll(async () => { await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); });

  it('90 values of 90 are absent; with redaction off they are there (the test can see them)', async () => {
    const values = Array.from({ length: 90 }, pw);
    const run = async (name: string): Promise<{ embed: string; search: string }> => {
      const world = path.join(tmp, name); const lib = path.join(world, 'lib'); const home = path.join(world, 'home'); fs.mkdirSync(lib, { recursive: true }); fs.mkdirSync(home);
      fs.writeFileSync(path.join(lib, 'a.xlsx'), xlsxFixture([{ name: 'Sheet1', rows: [['Zqsheet'], ['Passwords'], ...values.map((x, i) => [`HMI${i}: ${x}`])] }]));
      const file = path.join(world, 'cfg.json');
      fs.writeFileSync(file, JSON.stringify({ builtin: false, corpora: [{ id: 'm', paths: [lib], everywhere: true, extensions: ['.xlsx'] }], embedding: { provider: 'openai-compatible', baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, model: 'fake-embed', apiKeyEnv: 'FAKE_KEY' } }));
      const env = { HOME: home, CORTEX_HOME: home, LIBRARIAN_CONFIG: file, FAKE_KEY: 'fake' };
      resetCaches(); resetNeuralHealth(); captured = '';
      const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!; const store = path.join(home, '.cortex', 'librarian');
      await extractCorpus(corpus, store); buildIndex(corpus, store); await embedIndex(corpus, cfg, store, env);
      const embed = captured;
      const [a, b] = InMemoryTransport.createLinkedPair(); const mcp = createLibrarianMCP(undefined, { env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
      await Promise.all([mcp.connect(a), client.connect(b)]);
      const got = await client.callTool({ name: 'corpus_search', arguments: { query: 'HMI1 HMI2 Zqsheet', corpus: 'm', k: 20 } });
      await client.close(); await mcp.close();
      return { embed, search: JSON.stringify(got) };
    };
    const on = await run('on');
    expect(on.embed).toContain('Sheet1'); expect(on.embed.split('[SECRET:password]').length).toBeGreaterThan(90); expect(shown(on.embed, values)).toEqual([]); expect(on.search).toContain('[SECRET:password]'); expect(shown(on.search, values)).toEqual([]);
    redactionOffForTests(true);
    try { const off = await run('off'); expect(shown(off.embed, values)).toHaveLength(90); } finally { redactionOffForTests(false); }
  });
});
