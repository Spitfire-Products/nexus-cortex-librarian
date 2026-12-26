// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.14.2: a proven table of contents is no password list for a person; a bare token after its word; redactText says why a policy cannot be used, and takes the lines above a cut passage. Every value here is invented.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { redactText, type RedactionPolicyFile } from '../../src/index.js';
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { chunkText } from '../../src/chunk.js';
import { loadConfig } from '../../src/config.js';
import { addKey } from '../../src/http/keys.js';
import { createHttpServer } from '../../src/http/server.js';
import { openLibrary } from '../../src/library.js';
import { createLibrarianMCP } from '../../src/mcp.js';
import { embedIndex, resetNeuralHealth } from '../../src/neural.js';
import { forReader, guarding, redactionOffForTests } from '../../src/redaction.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { withinOf } from '../../src/wholeDocument.js';
import { fakeVector } from '../embedding/fakeEmbeddingServer.js';
import { contentsPages } from '../../src/redact/contents.js';
import type { Reader } from '../../src/redaction.js';

let tmp = ''; const before = { HOME: process.env['HOME'], CORTEX_HOME: process.env['CORTEX_HOME'], POLICY: process.env['NEXUS_REDACTION_POLICY'] };
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib0142-')); process.env['HOME'] = tmp; process.env['CORTEX_HOME'] = tmp; delete process.env['NEXUS_REDACTION_POLICY']; });
afterAll(() => { for (const [k, v] of [['HOME', before.HOME], ['CORTEX_HOME', before.CORTEX_HOME], ['NEXUS_REDACTION_POLICY', before.POLICY]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

const join = (...p: string[]): string => p.join('');
const PERSON: Reader = { point: 'terminal' };
const OTHERS: Reader[] = [{ point: 'agent' }, { point: 'person' }, { point: 'person', role: 'serve' }];
const read = (text: string, reader: Reader, context?: { heading?: string; before?: string }) => redactText(text, { reader, ...(context ? { context } : {}) });

const DOTS = ' . . . . . . . . . . ';
const manual = (heading: string, lines: string[], tail = ''): string => `${heading ? `${heading}\n\n` : ''}${lines.join('\n')}\n${tail}`;
const PAGE_LINE = ` 7.1.1    Setting/Changing password${DOTS}106`;

describe('1. a table of contents proven by structure', () => {
  const sequence = [` 7.1    Security${DOTS}104`, PAGE_LINE, ` 7.1.2    Removing the password${DOTS}108`, ` 7.2    Network${DOTS}110`];
  const recurring = manual('', [`Setting a password${DOTS}106`, `Removing a password${DOTS}108`, `Network settings${DOTS}110`], '\nSetting a password\nOpen the menu.\n\n## Network settings\nText.\n');
  const headed = manual('Table of Contents', [`Introduction${DOTS}3`, `Setting a password${DOTS}96`, `Removing a password${DOTS}108`]);
  const headed2 = manual('## Contents', [`Introduction\t3`, `Setting a password\t96`, `Removing a password..........108`]);

  it.each([['section numbers in sequence', manual('', sequence)], ['titles that stand again', recurring], ['a Contents heading', headed], ['a Markdown Contents heading', headed2]])('%s: a person reads the pages; everyone else is told what was masked', (_name, text) => {
    const person = read(text, PERSON);
    expect(person.text).toBe(text); expect(person.redaction).toBeUndefined();
    for (const reader of OTHERS) {
      const r = read(text, reader);
      expect(r.text).not.toMatch(/\b(106|108)$/m);
      expect(r.text).toContain('[SECRET:password]');   // (the placeholder is as before)
      const kinds = r.redaction!.masked.secret!; expect(Object.keys(kinds)).toEqual(['contents_page']);
      expect(r.redaction!.sentence).toMatch(/page numbers? of a table of contents (was|were) masked/);
    }
  });
  it('the sentence counts them apart from passwords', () => {
    const r = read(`${manual('', sequence)}\n## Network\n\nPassword: ${join('Zq7', '#pl', '29x')}\n`, { point: 'agent' });
    expect(r.redaction!.sentence).toBe('1 password and 2 page numbers of a table of contents were masked (built-in policy).');
  });
  it('the context heading stands for the heading above the run', () => {
    const lines = [`Introduction${DOTS}3`, `Setting a password${DOTS}96`, `Removing a password${DOTS}108`].join('\n');
    expect(read(lines, PERSON, { heading: 'Manual › Contents' }).text).toBe(lines);
    expect(read(lines, PERSON, { heading: 'Manual' }).text).not.toContain('108');
  });

  const code = (i: number): string => String(4821 + i * 1111);
  const SHEETS: Array<[string, string]> = [
    ['flat numbers and dot leaders', `1. Front door password ..... ${code(0)}\n2. Back door password ..... ${code(1)}\n3. Panel password ..... ${code(2)}\n`],
    ['a Codes heading', `Codes\n\nFront door password ..... ${code(0)}\nBack door password ..... ${code(1)}\nPanel password ..... ${code(2)}\n`],
    ['an Index heading, increasing codes', `Index\n\n1. Front door password ..... 1001\n2. Back door password ..... 1002\n3. Panel password ..... 1003\n`],
    ['a Contents heading, small gaps, codes from 100 up', `Contents\n\nFront door password ..... 120\nBack door password ..... 122\nPanel password ..... 125\n`],
    ['dotted numbers, codes far apart', `1.1 Front door password ..... ${code(0)}\n1.2 Back door password ..... ${code(1)}\n1.3 Panel password ..... ${code(2)}\n`],
    ['dotted numbers out of sequence', `1.1 Front door password ..... 4821\n3.4 Back door password ..... 4830\n2.2 Panel password ..... 4900\n`],
    ['numbers that go down', `Contents\n\nAlarm password ..... 12\nBack door password ..... 9\nPanel password ..... 140\n`],
    ['two lines only', `Contents\n\nFront door password ..... 12\nPanel password ..... 114\n`],
    ['leading zeros', `1.1 Front door password ..... 0042\n1.2 Back door password ..... 0043\n1.3 Panel password ..... 0044\n`],
    ['under a passwords heading', `## Passwords\n\n1.1 Front door password ..... 4821\n1.2 Back door password ..... 4830\n1.3 Panel password ..... 4900\n`],
    ['under a passwords lead-in', `Passwords:\n\n1.1 Front door password ..... 4821\n1.2 Back door password ..... 4830\n1.3 Panel password ..... 4900\n`],
    ['one title standing again', `Front door password ..... 4821\nBack door password ..... 4830\nPanel password ..... 4900\n\nPanel password\n`],
  ];
  it.each(SHEETS)('a sheet of codes is not a table of contents: %s', (_name, text) => {
    expect(contentsPages(text)).toEqual([]);
    for (const reader of [PERSON, ...OTHERS]) { const r = read(text, reader); expect(r.text, r.text).not.toMatch(/\.\.\.\.\. \d{3,4}$/m); expect(r.redaction!.masked.secret!['contents_page']).toBeUndefined(); }
  });
  it('a policy’s own words stay masked in a table of contents', () => {
    const policy: RedactionPolicyFile = { schema: 'nexus.redaction-policy/1', revision: 1, labels: [{ name: 'page', class: 'secret', match: { words: '106' } }] };
    expect(redactText(manual('', sequence), { reader: PERSON, policy }).text).not.toContain('106');
  });
  it('a long line of dots costs what its length costs', () => {
    const t0 = performance.now(); contentsPages(`Contents\n\n${`a ${'. '.repeat(100_000)}x\n`.repeat(3)}${'1.1 password ..... 106\n'.repeat(20000)}`);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('2. a bare token of 32 or more letters and digits directly after its word', () => {
  const T = join('aB3dE5gH7jK9mN1', 'pQ3sT5vW7yZ9bD1fH3'); const HEX = join('3f2a9c1e7b', '4d8a0f6e5c', '2b1a9d8e7f', '6a5b4c3d2e'); const ID = join('550e8400-e29b-41d4', '-a716-446655440000');
  const WORDS = ['token', 'Token', 'bearer', 'secret', 'apikey', 'api key', 'API-Key', 'access key', 'api_key', 'secret key', 'private key', 'license key'];
  it.each(WORDS)('%s <token> is masked for every reader, a person too', (word) => {
    const text = `Send the ${word} ${T} with each call.`;
    for (const reader of [PERSON, ...OTHERS]) { const r = read(text, reader); expect(r.text, r.text).not.toContain(T); expect(r.text).toContain('with each call.'); }
  });
  it('hex and UUID: masked after a credential word; the bare word key opens nothing', () => {
    for (const word of ['token', 'secret', 'api key', 'secret key']) for (const v of [HEX, ID]) expect(read(`${word} ${v}`, PERSON).text, `${word} ${v}`).not.toContain(v);
    for (const v of [HEX, ID]) for (const reader of [PERSON, ...OTHERS]) expect(read(`cache key ${v}`, reader).text).toBe(`cache key ${v}`);
  });
  it.each([
    'sort key customerOrderDeliveryScheduleIdentifier2', 'The primary key InternationalOrganizationForStandardization9001 is unique.', 'foreign key customerOrderDeliveryScheduleIdentifier2 refers to the order table.', `key ${join('aB3dE5gH7jK9mN1', 'pQ3sT5vW7yZ9bD1fH3')}`,
  ])('the bare word key: %s', (text) => { for (const reader of [PERSON, ...OTHERS]) expect(read(text, reader).text).toBe(text); });
  it.each([
    ['31 characters', `token ${T.slice(0, 31)}`], ['letters only', `token ${'abcdefgh'.repeat(5)}`], ['digits only', `token ${'12345678'.repeat(5)}`],
    ['a name of joined words', 'key maximum-retry-count-for-the-2nd-upload-queue'], ['a setting name', 'key MAX_RETRY_COUNT_FOR_THE_2ND_UPLOAD_QUEUE'], ['a file', `secret ${T}.pdf`],
    ['a word before the token', `token value ${T}`], ['another word', `monkey ${T}`], ['the next line', `token\n${T}`],
  ])('not taken: %s', (_name, text) => { expect(read(text, PERSON).text).toBe(text); });
});

describe('3. a policy that cannot be used says why', () => {
  const bad = (policy: unknown, reader: Reader) => redactText('Isolate the press.', { reader, policy: policy as RedactionPolicyFile });
  it('an agent gets nothing, and the sentence names the field and what is allowed', () => {
    const r = bad({ schema: 'something else', revision: 1 }, { point: 'agent' });
    expect(r.text).toBe(''); expect(r.redaction!.blocked).toBe(1);
    expect(r.redaction!.sentence).toBe('The text is withheld: the redaction policy cannot be used (policy.schema must be "nexus.redaction-policy/1").');
    expect(r.redaction!.problem).toContain('policy.schema');
  });
  it('names an unknown field, a wrong class and a policy that is no object; never a value or the text', () => {
    expect(bad({ schema: 'nexus.redaction-policy/1', revision: 1, reader: 'robot' }, { point: 'agent' }).redaction!.sentence).toContain('policy.reader is not part of the schema (allowed: ');
    const r = bad({ schema: 'nexus.redaction-policy/1', revision: 1, labels: [{ name: 'x', class: 'robot', match: { words: 'press' } }] }, { point: 'agent' });
    expect(r.redaction!.sentence).toContain('policy.labels[0].class must be one of secret, personal, sensitive'); expect(r.redaction!.sentence).not.toMatch(/robot|press/i);
    expect(bad('nonsense', { point: 'agent' }).redaction!.sentence).toContain('policy is not an object');
  });
  it('a person keeps the text under the built-in rules, and is told', () => {
    const r = bad({ schema: 'x', revision: 1 }, PERSON);
    expect(r.text).toBe('Isolate the press.'); expect(r.redaction!.sentence).toContain('the built-in rules were applied');
  });
  it('a reader that is none of the three is refused by name', () => {
    expect(() => redactText('x', { reader: { point: 'robot' } as unknown as Reader })).toThrow('reader.point: "robot" is not one of agent, terminal, person');
  });
});

/** A generator with a seed of documents that have labels, lead-ins, lists, tables, key blocks, odd blank lines and contents lines. All values invented. */
function document(seed: number): string {
  let s = seed * 2654435761 % 2147483647; const r = (n: number): number => (s = (s * 48271) % 2147483647) % n;
  const pick = <T>(a: readonly T[]): T => a[r(a.length)]!;
  const value = (): string => pick([join('Zq', String(10 + r(89)), '#mv', String(r(9))), join('hx', 'qpl', String(10 + r(89))), String(1000 + r(8999)), join('aB3dE5gH7jK9mN1', 'pQ3sT5vW7yZ9bD1fH', String(r(9))), join('winter', 'gate')]);
  const out: string[] = [];
  const blocks = 3 + r(5);
  for (let b = 0; b < blocks; b++) {
    const kind = r(12);
    if (kind === 0) out.push(pick(['Passwords:', '**Passwords**', '## Passwords', 'Door codes:', 'API keys:', 'Credentials:', 'Wi-Fi keys for the hall:']));
    else if (kind === 1) for (let i = 0, n = 1 + r(4); i < n; i++) out.push(pick([`- hmi${i}: ${value()}`, `user${i}: ${value()}`, `${value()}`, `PLC ${i} - ${value()}`]));
    else if (kind === 2) out.push('', pick(['', '\u00a0', '\u3000', '\f', '\ufeff', '   ']));
    else if (kind === 3) out.push(pick(['---', '====', '***']));
    else if (kind === 4) out.push('| Panel | Password |', '|---|---|', `| HMI | ${value()} |`, `| PLC | ${value()} |`);
    else if (kind === 5) out.push(pick(['## Maintenance', '# Shop', '### Hall 2', 'Hall 3:', 'Notes']));
    else if (kind === 6) out.push(pick(['Isolate the press before servicing.', `Contact: ${join('ops', '@', 'example.test')}, phone +44 1632 960123`, 'Torque 165 Nm.', `the gate code is ${value()}`, 'Password', 'Timeout: 30 s']));
    else if (kind === 7) out.push(pick(['Contents', '## Contents', 'Index']), `7.1 Security ..... 4`, `7.1.1 Setting a password ..... 106`, `7.1.2 Token ..... 107`);
    else if (kind === 8) out.push(join('-----BEGIN ', 'PRIV', 'ATE KEY-----'), join('MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj', 'AgEAAoIBAQ'), join('q7ZxN0a2bKd9PpLm4sTfVw8yGh1jCeRuXo3iBn5tQz', 'aM6dWk'), join('-----END ', 'PRIV', 'ATE KEY-----'));
    else if (kind === 9) out.push(`password ${value()}`, `secret token ${value()}`);
    else if (kind === 10) out.push(`Gate PIN: ${1000 + r(8999)}`, `Spare code: ${value()}`);
    else out.push(`Logins for the HMI panels:`, '', `alice / ${value()}`, '', `bob / ${value()}`);
  }
  return out.join('\n');
}
/** The places of `source` that do not stand in what was shown (each placeholder stands for a run of the source). */
function maskedOf(source: string, shown: string): Uint8Array {
  const parts = shown.split(/\[(?:SECRET|PERSONAL|SENSITIVE):[^\]\n]*\]/g); const out = new Uint8Array(source.length);
  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!; const found = i === 0 ? 0 : i === parts.length - 1 ? source.length - p.length : source.indexOf(p, at + 1);
    expect(found, `${JSON.stringify(shown)} of ${JSON.stringify(source)}`).toBeGreaterThanOrEqual(at);
    out.fill(1, at, found); at = found + p.length;
  }
  return out;
}

describe('4. redactText with the lines above a cut passage', () => {
  it('300 documents cut at every line: nothing of the in-place reading is lost; a person reads it as in place', () => {
    let cuts = 0; let masked = 0; const clear: string[] = []; const differs: string[] = [];
    for (let seed = 1; seed <= 300; seed++) {
      const doc = document(seed); const lines = doc.split('\n');
      for (const reader of [PERSON, OTHERS[seed % 3]!]) {
        const whole = maskedOf(doc, read(doc, reader).text);
        for (let k = 1; k < lines.length; k++) {
          const upper = lines.slice(0, k).join('\n'); const lower = lines.slice(k).join('\n'); const from = upper.length + 1;
          // (both ways a caller may hand the lines over: without and with the line break that ends the last)
          for (const above of upper.endsWith('\n') ? [`${upper}\n`] : [upper, `${upper}\n`]) {
            const now = maskedOf(lower, read(lower, reader, { before: above }).text); cuts++;
            for (let i = 0; i < lower.length; i++) {
              if (whole[from + i] && !/\s/.test(lower[i]!)) { masked++; if (!now[i]) clear.push(`${seed} ${reader.point} line ${k}: ${JSON.stringify(lower.slice(i, i + 20))}`); }
              else if (reader.point === 'terminal' && now[i] && !whole[from + i] && !/\s/.test(lower[i]!)) differs.push(`${seed} line ${k}: ${JSON.stringify(lower.slice(i, i + 20))}`);
            }
          }
        }
      }
    }
    console.log(`[before] cut readings ${cuts}, masked characters checked ${masked}, in clear ${clear.length}, a person's extra ${differs.length}`);
    expect(clear.slice(0, 5)).toEqual([]); expect(differs.slice(0, 5)).toEqual([]);
    expect(masked).toBeGreaterThan(10000);
  }, 280000);
  it('a password label above reaches into the passage; nothing of it is returned or counted', () => {
    const above = `Passwords:\n- admin: ${join('Zq', '77#kd', 'x1')}\n`; const lower = '- operator: wintergate';
    for (const reader of [PERSON, ...OTHERS]) {
      const r = read(lower, reader, { before: above });
      expect(r.text).toBe('- operator: [SECRET:password]'); expect(r.redaction!.masked.secret).toEqual({ password: 1 });
    }
    expect(read(lower, PERSON).text).toBe(lower);
  });
  it('without it, and with an empty one, nothing changes', () => {
    for (let seed = 1; seed <= 60; seed++) for (const reader of [PERSON, ...OTHERS]) { const doc = document(seed); expect(read(doc, reader, { before: '' })).toEqual(read(doc, reader)); }
  });
});

describe('5. a sentence that ends in "the password is" is read as 0.14.1 read it', () => {
  const H = 'For all the panels on line two the password is\n'; const v = (n: number): string => join('Zq', String(n), '#aa', 'Ka');
  it.each([
    ['a table row without outer pipes', `HMI1 | ${v(11)} | hall one\n`, 11], ['a value with a note', `${v(12)} (spare, for the night shift only)\n`, 12], ['a long entry name', `HMI2: ${v(13)}\nNight shift supervisor HMI panel: ${v(14)}\n`, 14],
    ['a bullet', `• Admin account on the HMI: ${v(15)}\n• Service account: ${v(16)}\n`, 16], ['a line that ends in "to"', `HMI2: ${v(17)}\nspare key: ask who it was given to\nPLC: ${v(18)}\n`, 18],
    ['a group line', `HMI2: ${v(19)}\nHall 3 and the outside yard:\nPLC: ${v(20)}\n`, 20], ['prose between', `${v(21)}\nPlease tell nobody outside the team about this.\nPLC: ${v(22)}\n`, 22],
  ])('%s', (_name, body, n) => { for (const reader of OTHERS) expect(read(H + body, reader).text).not.toContain(v(n)); });
  it('the field example is masked, and no kind of its own counts it', () => {
    const r = read('Radio link. The password is\nwhat keeps the network closed!\n\nNOTE: Guest Access (Hall 2).\n', { point: 'agent' });
    expect(r.text).toContain('NOTE: [SECRET:password]'); expect(r.redaction!.masked.secret).toEqual({ password: 1 });
  });
  it.each(['a. password is**\n', 'x: 1. password is **\n', 'a. Kennwort is\n'])('many such lines cost what their length costs: %j', (line) => {
    const t0 = performance.now(); read(line.repeat(2000), { point: 'agent' }); expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('6. the lead-ins that opened a list are reported, and a named person may clear a sentence', () => {
  const agent: Reader = { point: 'agent' }; const value = join('Zq7', '#kd', '9x'); const other = join('Wm4', '#pl', '2c');
  const clear = (text: string, opener: string, by = 'A. Person') => redactText(text, { reader: agent, policy: { cleared: [{ opener, by }] } });
  const manual = 'WLAN security. The password is\nthe real key to security!\n\nSetting up the link\nYou need three stations, set up in the order\nthat is given here.\n\n 1. Set up an Access Point\n\nNOTE: Guest Access (Hall 2).\nMode: PowerOn then press F5\n';
  it('one sentence opener: named in the report and the notice; cleared, the sentence goes on as ordinary text, everything below is readable and the record says by whom', () => {
    const r = read(manual, agent); const [o] = r.redaction!.openers!;
    expect(r.redaction!.openers).toEqual([{ id: o!.id, line: 1, kind: 'sentence', masks: 1 }]); expect(o!.id).toMatch(/^op-[0-9a-f]{24}$/);
    expect(r.text).toContain('Mode: [SECRET:'); const c = clear(manual, o!.id); expect(c.text).toBe(manual); expect(c.redaction!.cleared).toEqual([{ opener: o!.id, by: 'A. Person', lifted: 1, applied: true }]); expect(c.redaction!.sentence).toContain('1 line is shown because A. Person cleared a lead-in.');
    const listed = read('We agreed. The password is\nthe real key to security!\n\nEstablishing a connection\nYou need to configure three stations, but the order\nis free:\n\n 1. Set up an Access Point\n\nNOTE: Guest Access (Hall 2).\n', agent);
    expect(listed.redaction!.sentence).toContain('1 line was masked because line 1 reads like the start of a password list.');
  });
  it.each([[0], [1], [2]])('the first line after the opener is never lifted (%i blank lines, a fence)', (gap) => {
    const text = ['We moved the panel last week. The password is', ...Array(gap).fill('\u00a0'), '```', value, `HMI: ${other}`, ''].join('\n');
    const r = read(text, agent); const c = clear(text, r.redaction!.openers![0]!.id);
    expect(c.text).not.toContain(value); expect(c.text).toContain(other);
  });
  it('what another rule gives stays: a real label, a key by its shape, a code, personal details', () => {
    const key = join('gh', 'p_', 'aB3dE5gH7j'.repeat(4).slice(0, 36)); const mail = join('ops', '@', 'example.test');
    const text = `We agreed on it. The password is\n${value}\nAdmin password: ${other}\nToken ${key}\nGate code: 5531\nContact: ${mail}\n\nPasswords:\nPLC: ${join('Hx9', '!mm', 'T1')}\n`;
    const r = read(text, agent); const c = clear(text, r.redaction!.openers!.find((o) => o.kind === 'sentence')!.id);
    for (const hidden of [value, other, key, '5531', mail, join('Hx9', '!mm', 'T1')]) expect(c.text, hidden).not.toContain(hidden);
  });
  it.each([['a colon', 'We agreed. The passwords are:'], ['a label line', 'Passwords:'], ['only the label', 'The admin password is'], ['a heading', '## Passwords']])('%s cannot be cleared', (_name, lead) => {
    const text = `${lead}\n${value}\nHMI: ${other}\n`; const r = read(text, agent);
    expect(r.redaction!.openers!.map((o) => o.kind)).toEqual([lead.startsWith('##') ? 'heading' : 'label']);
    const c = clear(text, r.redaction!.openers![0]!.id); expect(c.text).toBe(r.text); expect(c.redaction!.cleared![0]).toMatchObject({ lifted: 0, applied: false, reason: 'not_a_sentence' });
  });
  it('no name, or no list: the policy cannot be used; an agent gets nothing and nothing of the text is quoted', () => {
    for (const cleared of [[{ opener: 'op-00000000' }], [{ opener: 'op-00000000', by: '  ' }], 'all']) {
      const r = redactText(manual, { reader: agent, policy: { cleared } as unknown as RedactionPolicyFile });
      expect(r.text).toBe(''); expect(r.redaction!.problem).toContain('policy.cleared'); expect(r.redaction!.problem).not.toContain('WLAN');
    }
  });
  it('an unknown id changes nothing', () => { expect(clear(manual, 'op-00000000').text).toBe(read(manual, agent).text); });
});

describe('6b. a clearance belongs to one text, never lifts the line directly after the sentence, and names its person', () => {
  const agent: Reader = { point: 'agent' }; const a = join('Zq11', '#aa', 'KM'); const b = join('Zq12', '#bb', 'KM');
  const T = `As agreed last week. The password is\n${a}\nHMI2: ${b}\n`; const idOf = (text: string, before?: string): string => redactText(text, { reader: agent, ...(before ? { context: { before } } : {}) }).redaction!.openers![0]!.id;
  const clear = (text: string, opener: string, more: { by?: string; before?: string; policy?: Record<string, unknown> } = {}) => redactText(text, { reader: agent, policy: { ...(more.policy ?? {}), cleared: [{ opener, by: more.by ?? 'Jo' }] } as unknown as RedactionPolicyFile, ...(more.before ? { context: { before: more.before } } : {}) });
  it('the same text again: applied', () => { const r = clear(T, idOf(T)); expect(r.text).toContain(`HMI2: ${b}`); expect(r.redaction!.cleared![0]).toMatchObject({ applied: true, lifted: 1 }); expect(idOf(T)).toBe(idOf(T)); });
  it.each([
    ['another text with the same lead-in on the same line', `As agreed last week. The password is\nfirst\nRoot: ${b}\n`],
    ['a line added below', `${T}Admin: ${join('Zq77', '#cc', 'KM')}\n`], ['one character changed below', T.replace('KM\nHMI2', 'KN\nHMI2')], ['a line added far below', `${T}\n${'Prose here.\n'.repeat(50)}x\n`], ['CR LF line ends', T.replace(/\n/g, '\r\n')],
  ])('not applied, nothing lifted, and said so: %s', (_name, text) => {
    const r = clear(text, idOf(T));
    expect(r.text).toBe(redactText(text, { reader: agent }).text); expect(r.redaction!.cleared).toEqual([{ opener: idOf(T), by: 'Jo', lifted: 0, applied: false, reason: 'not_reported' }]);
    expect(r.redaction!.sentence).toContain('A clearance was not applied because the text changed or is another text.');
  });
  it('a character changed far above, and other lines above the part', () => {
    const top = `# Manual\n\nRev A of the sheet.\n\n${'Prose here.\n'.repeat(40)}\n`;
    const far = top + T; expect(clear(far.replace('Rev A', 'Rev B'), idOf(far)).redaction!.cleared![0]!.reason).toBe('not_reported'); expect(clear(far, idOf(far)).redaction!.cleared![0]!.applied).toBe(true);
    expect(clear(T, idOf(T, 'Rev A.\n'), { before: 'Rev B.\n' }).redaction!.cleared![0]!.reason).toBe('not_reported');
    expect(clear(T, idOf(T, 'Rev A.\n'), { before: 'Rev A.\n' }).redaction!.cleared![0]!.applied).toBe(true); expect(idOf(T, 'Rev A.\n')).not.toBe(idOf(T));
  });
  it.each([
    '&nbsp;', '<br>', '<!-- c -->', '```text', '```', '**', 'as follows', 'Hall 1:', '\u00a0', '\u2028', '- ', '1.', '<!--\nreviewed\n-->', '&nbsp;\n<br>\n\nas follows:',
  ])('a blank or filler line is passed over, the line after it is held: %j', (filler) => {
    const text = `As agreed last week. The password is\n${filler}\n${a}\n${b}\n`; const r = clear(text, idOf(text));
    expect(r.text).not.toContain(a); expect(r.text).toContain(b);
  });
  it('the shortest field form: a sentence that goes on, then a note', () => {
    const text = 'WLAN security. The password is\nthe real key to security!\n\nNOTE: Guest Access (Hall 2).\n'; expect(redactText(text, { reader: agent }).text).toContain('NOTE: [SECRET:'); expect(clear(text, idOf(text)).text).toBe(text);
  });
  it('a note that is no filler is the protected line, so the value after it is shown to whom a person cleared it for (stated in the README)', () => {
    const text = `As agreed last week. The password is\nask Sam for the sheet\n${a}\n`; expect(redactText(text, { reader: agent }).text).not.toContain(a); expect(clear(text, idOf(text)).text).toBe(text);
    // (0.14.3: a note in brackets with no digit and no symbol is a filler too, so the value after it stays hidden)
    const bracketed = `As agreed last week. The password is\n(see the sticker)\n${a}\n`; expect(clear(bracketed, idOf(bracketed)).text).not.toContain(a);
  });
  const LABELS = ['Passwords for all', 'Admin passwords', 'Admin and service passwords', 'Admin and service account passwords', 'All the HMI panel account passwords', 'Panel and HMI service passwords (hall 2)', 'Login data for the plant passwords', 'Unit No. 4 passwords', 'Ver. 2 passwords', 'Contact Bob. Passwords', 'Passwords for all the panels', 'Note: the admin and service passwords', 'Zugangsdaten und alle Passwort', 'Night shift panel login and password', 'Door codes for the outside yard', 'Wi-Fi and guest network password', 'Service technician access codes', 'Backup admin account password', 'The panel passwords', 'Press line two HMI passwords'];
  it('a line that is only the label is no sentence, bold or not', () => {
    for (const l of LABELS) for (const lead of [l, `**${l}**`]) for (const o of redactText(`${lead}\n${a}\nHMI: ${b}\n`, { reader: agent }).redaction?.openers ?? []) expect(o.kind, lead).not.toBe('sentence');
  });
  it.each([
    'WLAN security (based on IEEE 802.11i and Advanced Encryption Standard -AES). The password is', 'As agreed last week. The password is', 'We changed it on Monday. The password is', 'For all the panels on line two the password is', 'The service contractor confirmed that the password is',
    'See the note from the night shift (hall 2). The password is', 'WLAN security (IEEE and AES). The password is', 'Since the last audit the admin password was set to', 'After the retrofit of the press the login password is now', 'Keep it in mind that the secret is',
    'On the day of the audit the password was set to', 'Radio link. The password is', 'We moved the panel last week. The password is', 'For the upload job on the old server the API token is', 'We wrote it down and the Wi-Fi key is',
    '- On the night shift the panel password is', '**For the HMI the password is**', 'When you get to the back entrance the door code is', 'Ask the shift lead because the alarm code is', 'Once the shift is over the admin password for the panel is',
  ])('a sentence that goes on is a sentence: %s', (lead) => {
    const text = lead.includes('code') ? `${lead}\n4821\nHMI: 9917\n` : `${lead}\n${a}\nHMI: ${b}\n`;
    expect(redactText(text, { reader: agent }).redaction!.openers!.map((o) => o.kind)).toEqual(['sentence']);
  });
  it.each(['\u200b', '\u00a0', '...', '-', '\u3164', '\u2060 \ufeff'])('by must hold a letter or a digit that is seen: %j', (by) => {
    const r = clear(T, idOf(T), { by }); expect(r.text).toBe(''); expect(r.redaction!.problem).toContain('policy.cleared[0].by');
  });
  it('a result that is withheld records the clearance as not applied', () => {
    const r = clear(T, idOf(T), { policy: { schema: 'nexus.redaction-policy/1', revision: 1, actions: { agent: { secret: 'block' } } } });
    expect(r.text).toBe(''); expect(r.redaction!.cleared).toEqual([{ opener: idOf(T), by: 'Jo', lifted: 0, applied: false, reason: 'withheld' }]); expect(r.redaction!.sentence).toContain('A clearance was not applied.');
  });
});

describe('7. a passage never masks less than its whole file, on every route', () => {
  const values = Array.from({ length: 90 }, (_, i) => join('Zq', 'ab', String(10 + i), '#', 'KMN'));
  const sheet = (lead: string): string => `# Cut sheet\n\n${lead}\n\n${values.map((v, i) => `HMI${i}: ${v}`).join('\n')}\n`;
  let bodies: string[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8'); bodies.push(body); const j = JSON.parse(body) as { input?: string[]; documents?: string[] };
      const send = (o: unknown): void => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url!.endsWith('/embeddings')) return send({ data: j.input!.map((t, index) => ({ index, embedding: fakeVector(t, 64) })) });
      if (req.url!.endsWith('/rerank')) return send({ results: j.documents!.map((_, index) => ({ index, relevance_score: 1 / (index + 1) })) });
      send({ choices: [{ message: { content: 'Ask the shift lead [1].' } }] });
    });
  });
  let base = '';
  beforeAll(async () => { await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); base = `http://127.0.0.1:${(server.address() as { port: number }).port}`; });
  afterAll(async () => { redactionOffForTests(false); server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); });
  let n = 0;
  async function routes(text: string): Promise<Record<string, string>> {
    const home = path.join(tmp, `whole${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store'); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.md'), text);
    fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, graph: {}, embedding: { baseUrl: `${base}/v1`, model: 'fake-embed' }, rerank: { baseUrl: base, model: 'fake-rerank' }, answer: { provider: 'openai-compatible', baseUrl: `${base}/v1`, model: 'fake-chat' }, corpora: [{ id: 'sheets', title: 'Sheets', paths: [dir] }] }));
    const env = { HOME: home, CORTEX_HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' };
    bodies = []; resetCaches(); resetNeuralHealth();
    const cfg = loadConfig(env, home, null); buildIndex(cfg.corpora[0]!, store); await embedIndex(cfg.corpora[0]!, cfg, store, env);
    const embedded = bodies.join('\n'); bodies = [];
    const query = 'HMI3 HMI47 cut sheet password';
    const answer = await openLibrary(cfg, env).ask(query, { cwd: home });
    const [a, b] = InMemoryTransport.createLinkedPair(); const mcp = createLibrarianMCP(undefined, { env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
    await Promise.all([mcp.connect(a), client.connect(b)]);
    const found = JSON.stringify(await client.callTool({ name: 'corpus_search', arguments: { query, k: 8, cwd: home } })); await client.close(); await mcp.close();
    const keys = path.join(home, 'keys.json'); const key = addKey(keys, { libraries: ['sheets'] }).key;
    const srv = createHttpServer({ host: '127.0.0.1', port: 0, env, cwd: home, keysFile: keys, log: () => undefined }); const at = await srv.listen();
    const web = await (await fetch(`http://127.0.0.1:${at.port}/v1/search`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query, k: 8 }) })).text();
    await srv.close();
    return { embedded, requests: bodies.join('\n'), answer: JSON.stringify(answer.answer), mcp: found, http: web };
  }
  it.each(['Password is', 'The admin password is', 'For all the panels on line two the password is', 'The panel passwords are:'])('%s, a blank line, a list cut into a second passage', async (lead) => {
    const text = sheet(lead); const got = await routes(text);
    for (const [route, out] of Object.entries(got)) { expect(out.length, route).toBeGreaterThan(50); expect(values.filter((v) => out.includes(v)), route).toEqual([]); }
    expect(got['mcp']).toContain('[SECRET:password]');
    redactionOffForTests(true); const dark = await routes(text); redactionOffForTests(false);
    for (const route of ['embedded', 'requests', 'mcp', 'http']) expect(values.filter((v) => dark[route]!.includes(v)).length, route).toBeGreaterThan(0);
  });
  it('the routes never carry a clearance: a policy file that holds one cannot be used', async () => {
    const home = path.join(tmp, 'cleared-file'); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
    fs.writeFileSync(path.join(home, '.cortex', 'redaction.policy.json'), JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, cleared: [{ opener: 'op-00000000', by: 'x' }] }));
    const g = guarding({ HOME: home, CORTEX_HOME: home }, home); expect(g.policy.invalid).toBeDefined(); expect(g.openers).toBeUndefined();
  });
  it('a stored passage alone, its file gone, is still read with the passages before it', () => {
    const text = sheet('Password is'); const file = path.join(tmp, 'gone.md'); const chunks = chunkText(file, text, '.md');
    expect(chunks.length).toBeGreaterThan(1);
    const last = chunks[chunks.length - 1]!; const within = withinOf(chunks, last)!;
    const out = forReader(guarding(), { point: 'agent' }, last.text, { library: 'x', path: 'gone.md', within })!;
    expect(values.filter((v) => out.includes(v))).toEqual([]);
  });
});
