// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.14.1: a blank line ends the sure scope of a lead-in's list; a value that only stands in a label's reach is called listed; `redactText` gives a text the caller renders itself the same rules as a search result; the plural and
// list-like forms of "login" are a label. All values are invented and made at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redactText, type RedactionPolicyFile } from '../../src/index.js';
import { loadConfig } from '../../src/config.js';
import { safeToEmbed, type EmbeddingSettings } from '../../src/embed.js';
import { passageContexts } from '../../src/neural.js';
import { guarding, guardHit, maskPassage, noticeOf, passageContext, type Reader } from '../../src/redaction.js';
import { aboveOf, ABOVE } from '../../src/carry.js';
import { extractCorpus } from '../../src/extractPhase.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { chunkKeys, embedParts } from '../../src/vectors.js';
import { headingLabel, leadLabel } from '../../src/redact/index.js';
import type { Hit } from '../../src/retrieve.js';
import { docxFixture } from '../extract/helpers.js';
import crypto from 'node:crypto';
import { chunkText } from '../../src/chunk.js';
import { actionFor, defaultPolicy, resolvePoint } from '../../src/redact/index.js';
import { scan as releasedScan } from '../../src/redact/released-scan.js';
import { aboveOf as releasedAboveOf } from '../../src/releasedCarry.js';
import { document, maskedOf } from './unionDocs.js';

const join = (...p: string[]): string => p.join('');
const MAIL = join('jo.doe', '@', 'plant.example');
const PHONE = join('+1 555 ', '010 0199');
/** weak passwords (plain words among them) and strong ones */
const WEAK = [join('kettle', '7x'), join('marmal', 'ade'), join('Ab#', '12x'), join('8473', '6251'), join('harbo', 'ur')];
const STRONG = [join('Vq', 'x#', 'QW12', 'erty'), join('Zr', '9!mKp', '3wLs')];

let tmp: string; let n = 0; const before = { ...process.env };
beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-0141-'));
  // (`redactText` with no policy reads the policy the librarian reads: from a home of this test)
  process.env.HOME = tmp; process.env.CORTEX_HOME = tmp; delete process.env.NEXUS_REDACTION_POLICY;
});
afterAll(() => { for (const k of ['HOME', 'CORTEX_HOME', 'NEXUS_REDACTION_POLICY']) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } fs.rmSync(tmp, { recursive: true, force: true }); });

/** The stored passages of one document, and what each route's guard makes of them. */
async function routes(document: string | Uint8Array, name = 'a.md'): Promise<Record<'person' | 'agent' | 'key' | 'embed' | 'stored', string> & { chunks: number; notice: string }> {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(dir, name), document);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir], extensions: ['.md', '.txt', '.docx'] }] }));
  const env = { HOME: home, SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' };
  resetCaches();
  const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!; if (name.endsWith('.docx')) await extractCorpus(corpus, store);
  const { chunks } = buildIndex(corpus, store); const keys = chunkKeys(corpus, store, chunks); const g = guarding(env, home);
  const shown = (reader: Reader, with_ = guarding(env, home)): string => chunks.map((c, i) => { const above = aboveOf(chunks, c); const h: Hit = { n: i + 1, corpus: corpus.id, file: c.file, rel: name, heading: c.heading, start: c.start, end: c.end, text: c.text, score: 1, via: ['bm25'], cover: 1, ...(above !== undefined ? { [ABOVE]: above } : {}) }; return guardHit(h, with_, reader, corpus)!.text; }).join('\n');
  const contexts = passageContexts(corpus, store, chunks, keys); const s = { provider: 'openai-compatible', baseUrl: 'https://models.example/v1', documentPrefix: '', queryPrefix: '' } as unknown as EmbeddingSettings;
  const counted = guarding(env, home); const agent = shown({ point: 'agent' }, counted);
  return { chunks: chunks.length, person: shown({ point: 'terminal' }), agent, key: shown({ point: 'person', role: 'serve' }), notice: noticeOf(counted)?.sentence ?? '', embed: chunks.map((c, i) => safeToEmbed(s, { ...embedParts(c, ''), heading: '' }, g, contexts.get(keys[i]!)!, `e${i}`).text).join('\n'), stored: chunks.map((c) => c.text).join('\n') };
}

const entries = (count: number, sep = ' / ', indent = '  '): string => ['alice', 'bob', 'carol', 'dan', 'erin'].slice(0, count).map((u, i) => `${indent}${u}${sep}${WEAK[i]}`).join('\n');
/** the line after the blank line: what it is, the line, and what a model gets of it */
const AFTER: Array<[string, string, string]> = [
  ['a contact line', `Contact: ${MAIL}, phone ${PHONE}`, 'Contact: [SECRET:listed]'],
  ['an owner', 'Owner: J. Smith', 'Owner: [SECRET:listed]'],
  ['a note', 'Note: change these in May', 'Note: [SECRET:listed]'],
];

describe('1. a blank line ends the sure scope of a lead-in’s list', () => {
  it.each(['a.md', 'a.txt'])('the file of the field report, two and five entries (%s)', async (name) => {
    for (const count of [2, 5]) {
      for (const [what, line, masked] of AFTER) {
        const r = await routes(`# Access notes\n\nPasswords:\n${entries(count)}\n\n${line}\n`, name);
        for (const route of ['person', 'agent', 'key', 'embed'] as const) expect(WEAK.filter((v) => r[route].includes(v)), `${count} ${what} ${route}: ${r[route]}`).toEqual([]);
        expect(r.person, what).toContain(line);
        for (const route of ['agent', 'key', 'embed'] as const) { expect(r[route], `${what} ${route}`).toContain(masked); expect(r[route]).not.toContain(MAIL); }
        expect(r.notice).toContain(`${count} passwords and 1 line listed under a passwords label`);
        expect(r.notice).not.toContain(`${count + 1} passwords`);
      }
    }
  });
  it('also when the entries are written "name: value", and when the values are plain words', async () => {
    for (const make of [entries(2, ': '), `  alice / ${WEAK[1]}\n  bob / ${WEAK[4]}`, `alice: ${WEAK[1]}\nbob: ${WEAK[4]}`]) {
      const r = await routes(`# Access notes\n\nPasswords:\n${make}\n\nOwner: J. Smith\n`);
      expect(r.person).toContain('Owner: J. Smith'); expect(r.agent).toContain('Owner: [SECRET:listed]');
      expect(WEAK.filter((v) => r.person.includes(v) || r.agent.includes(v))).toEqual([]);
    }
  });
  it('a HEADING label is not changed: its section stays the sure scope across blank lines', async () => {
    const r = await routes(`# Access notes\n\n## Passwords\n\n${entries(2)}\n\nOwner: J. Smith\n`);
    expect(r.person).toContain('Owner: [SECRET:password]');
  });
  it('a second password list after the blank line stays masked for everybody by its strong values', async () => {
    const r = await routes(`# Access notes\n\nPasswords:\n${entries(2)}\n\n  carol / ${STRONG[0]}\n  dan / ${STRONG[1]}\n`);
    for (const route of ['person', 'agent', 'key', 'embed'] as const) expect([...STRONG, WEAK[0]!].filter((v) => r[route].includes(v)), `${route}: ${r[route]}`).toEqual([]);
  });
  it('a list that ONE blank line splits stays masked: two entries of one value each, or a strong value anywhere in the paragraph', async () => {
    for (const second of [`carol: ${WEAK[1]}\ndan: ${WEAK[4]}`, `carol / ${WEAK[1]}\ndan / ${WEAK[4]}`, `HMI: admin / ${WEAK[1]}\nPLC: admin / ${WEAK[4]}`, `carol: ${WEAK[1]}\ndan: ${STRONG[1]}`]) {
      const r = await routes(`# Access notes\n\nPasswords:\n${entries(2)}\n\n${second}\n`);
      for (const route of ['person', 'agent', 'key', 'embed'] as const) expect([...WEAK, ...STRONG].filter((v) => r[route].includes(v)), `${second} ${route}: ${r[route]}`).toEqual([]);
    }
    // several ordinary lines are not a list; nor are two lines of nothing but addresses
    for (const after of ['Owner: J. Smith\nNote: change these in May', `Contact: ${MAIL}\nFax: ${join('+1555', '0100199')}`]) {
      const r = await routes(`# Access notes\n\nPasswords:\n${entries(2)}\n\n${after}\n`);
      expect(r.person).toContain(after);
    }
  });
  it('a list stays one list across blank lines, and so do entries that blank lines part from each other throughout', async () => {
    for (const body of [`- alice: ${WEAK[1]}\n\n- bob: ${WEAK[4]}`, `\nalice: ${WEAK[1]}\n\nbob: ${WEAK[4]}`]) {
      const r = await routes(`# Access notes\n\nPasswords:\n${body}\n`);
      for (const route of ['person', 'agent', 'embed'] as const) expect(WEAK.filter((v) => r[route].includes(v)), `${body} ${route}: ${r[route]}`).toEqual([]);
    }
  });
  it('the paragraphs of a Word file are entries, not the end of the list', async () => {
    const para = (t: string): string => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
    const r = await routes(docxFixture({ body: ['Sheet', 'Passwords:', `alice: ${WEAK[1]}`, `bob: ${WEAK[4]}`, `carol: ${WEAK[0]}`].map(para).join('') }), 'w.docx');
    for (const route of ['person', 'agent', 'embed'] as const) expect(WEAK.filter((v) => r[route].includes(v)), `${route}: ${r[route]}`).toEqual([]);
  });
  it('a passage cut at the blank line is judged as the whole file is', async () => {
    const list = Array.from({ length: 40 }, (_x, i) => `  station ${i} / ${join('pw', String(1000 + i), 'z')}`);
    for (const extra of [0, 7, 23]) {
      const r = await routes(`# Access notes\n\nPasswords:\n${list.slice(0, 40 - extra).join('\n')}\n\nOwner: J. Smith keeps the sheet for the north hall and the store\n`.replace('Owner', `Owner`));
      expect(r.person, String(extra)).toContain('Owner: J. Smith');
      expect(list.slice(0, 40 - extra).filter((l) => r.person.includes(l.trim().split(' / ')[1]!))).toEqual([]);
    }
    const long = `${'The press shop keeps its sheets in the office. '.repeat(30)}`.trim();
    const cut = await routes(`# Access notes\n\nPasswords:\n${list.slice(0, 30).join('\n')}\n\nOwner: ${long}\n`);
    expect(cut.chunks).toBeGreaterThan(1);
    expect(cut.person).toContain(`Owner: ${long}`);
    // entries that blank lines part throughout, cut into several passages
    const spaced = await routes(`# Access notes\n\nPasswords:\n\n${Array.from({ length: 90 }, (_x, i) => `user${i}: ${join('pw', String(2000 + i), 'z')}`).join('\n\n')}\n`);
    expect(spaced.chunks).toBeGreaterThan(1);
    expect(spaced.person).not.toMatch(/pw2\d{3}z/);
  });
});

describe('1b. what 0.14.0 masked for a model stays masked, as listed; a person reads it', () => {
  const plain = [join('marmal', 'ade'), join('harbo', 'ur')];
  const LINES: Array<[string, string]> = [
    ['the confirmed case', `  bob / ${plain[0]}`], ['a slash', `carol / ${plain[1]}`], ['a colon', `carol: ${plain[1]}`], ['an equals sign', `HMI 3 = ${plain[1]}`], ['a list item with a note', `- carol: ${plain[1]} (spare)`],
  ];
  it.each(LINES)('%s: a model sees no value, a person reads the line', async (_what, line) => {
    for (const head of [`Passwords:\n  alice / ${STRONG[0]}`, `Passwords:\nalice: ${WEAK[0]}\nbob: ${WEAK[2]}`]) {
      const r = await routes(`# Access notes\n\n${head}\n\n${line}\n`);
      for (const route of ['agent', 'key', 'embed'] as const) { expect(plain.filter((v) => r[route].includes(v)), `${route}: ${r[route]}`).toEqual([]); expect(r[route]).toContain('[SECRET:listed]'); }
      expect(r.person).toContain(line);
      const hosted = maskPassage(guarding(), { model: { url: 'https://api.example.com/v1' } }, { text: `${head}\n\n${line}\n` }, passageContext({ library: '', path: 'a.md' }), 's').text;
      const local = maskPassage(guarding(), { model: { inProcess: true } }, { text: `${head}\n\n${line}\n` }, passageContext({ library: '', path: 'a.md' }), 's').text;
      for (const t of [hosted, local]) expect(plain.filter((v) => t.includes(v)), t).toEqual([]);
    }
  });
  it('a contact line there: a person reads it, a model gets the personal kinds or the listed mask, never a password', () => {
    for (const line of [`Contact: ${MAIL}, phone ${PHONE}`, `Contact: ${MAIL}`]) {
      const text = `Passwords:\n  alice / ${WEAK[0]}\n\n${line}\n`;
      expect(redactText(text, { reader: { point: 'terminal' } }).text).toContain(line);
      for (const model of [{ url: 'https://api.example.com/v1' }, { inProcess: true }]) {
        const t = maskPassage(guarding(), { model }, { text }, passageContext({ library: '', path: 'a.md' }), 's').text;
        const last = t.split('\n').find((l) => l.startsWith('Contact:'))!;
        expect(last, t).toMatch(/^Contact: \[(SECRET:listed|PERSONAL:email)\]/); expect(last).not.toContain(MAIL); expect(last).not.toContain(PHONE); expect(last).not.toContain('[SECRET:password]');
      }
    }
  });
  const LATER: Array<[string, string, string]> = [
    ['a second paragraph, a plain word', `Owner: J. Smith\n\nbob: ${plain[0]}`, plain[0]!],
    ['a second paragraph, a weak value after a user name with a note', `Owner: J. Smith\n\nHMI: admin / ${WEAK[0]}, spare unit`, WEAK[0]!],
    ['no name and separator, under a name line', `bob: x y\nadmin operator ${WEAK[2]}`, WEAK[2]!],
  ];
  it.each(LATER)('%s: a model sees no value, a person reads the line', async (_what, after, value) => {
    const r = await routes(`# Access notes\n\nPasswords:\n  alice / ${STRONG[0]}\n\n${after}\n`);
    for (const route of ['agent', 'key', 'embed'] as const) { expect(r[route], `${route}: ${r[route]}`).not.toContain(value); expect(r[route]).toContain('[SECRET:listed]'); }
    expect(r.person).toContain(after); expect(r.person).not.toContain(STRONG[0]);
  });
  it('a strong value that 0.14.0 masked for a person too stays masked for everybody', async () => {
    const r = await routes(`# Access notes\n\nPasswords:\nalice: ${WEAK[0]}\n\nMaterial: round bar\n\nOwner: J. Smith\nHMI 3: ${STRONG[1]}\n`);
    for (const route of ['person', 'agent', 'key', 'embed'] as const) expect(r[route], `${route}: ${r[route]}`).not.toContain(STRONG[1]);
    expect(r.person).toContain('Owner: J. Smith'); expect(r.agent).not.toContain('J. Smith');
  });
  it('also where the splitter cuts the file between the list and those paragraphs', async () => {
    const list = Array.from({ length: 40 }, (_x, i) => `  station ${i} / ${join('pw', String(1000 + i), 'z')}`);
    const long = `${'The press shop keeps its sheets in the office. '.repeat(30)}`.trim();
    const r = await routes(`# Access notes\n\nPasswords:\n${list.join('\n')}\n\nOwner: ${long}\n\n${'x'.repeat(5)}: ${long}\n\nbob: ${plain[0]}\n`);
    expect(r.chunks).toBeGreaterThan(2);
    expect(r.person).toContain(`bob: ${plain[0]}`);
    for (const route of ['agent', 'key', 'embed'] as const) expect(r[route]).not.toContain(plain[0]);
  });
  it('beyond what 0.14.0 took as part of the list the reach is by shape', () => {
    const r = redactText(`Passwords:\nalice: ${WEAK[0]}\n\nStores and yard\n\nOwner: ${plain[0]}\n`, { reader: { point: 'agent' } });
    expect(r.text).toContain('Stores and yard'); expect(r.text).toContain(`Owner: ${plain[0]}`);
  });
});

const sentence = (text: string, point: Reader['point']): { text: string; sentence: string; listed: number } => {
  const r = redactText(text, { reader: { point } });
  return { text: r.text, sentence: r.redaction?.sentence ?? '', listed: r.redaction?.masked.secret?.['listed'] ?? 0 };
};
describe('2. what only stands in a label’s reach is called listed', () => {
  const doc = `Passwords:\n- alice: ${WEAK[0]}\n- bob: ${WEAK[2]}\n\nThe parts below are stocked.\n\nRevision: RevC2\n`;
  it('its own placeholder and its own count', () => {
    const r = sentence(doc, 'agent');
    expect(r.text).toContain('Revision: [SECRET:listed]');
    expect(r.sentence).toBe('2 passwords and 1 line listed under a passwords label were masked (built-in policy).');
    expect(r.listed).toBe(1);
    const person = sentence(doc, 'terminal');
    expect(person.text).toContain('Revision: RevC2');
    expect(person.sentence).toBe('2 passwords were masked (built-in policy).');
  });
  it('lines are counted, not the values on them', () => {
    const r = sentence(`Passwords:\n- alice: ${WEAK[0]}\n\nThe parts below are stocked.\n\nRevision: RevC2 / RevD3\nSupply: 24VDC\n`, 'agent');
    expect(r.sentence).toBe('1 password and 2 lines listed under a passwords label were masked (built-in policy).');
  });
  it('a value that is only personal details keeps its own kind', () => {
    for (const line of [`Contact: ${MAIL}`, `Contact: ${MAIL}, phone ${PHONE}`, `- Mail: ${MAIL}`, `Phone: ${PHONE}`]) {
      const r = sentence(`Passwords:\n- alice: ${WEAK[0]}\n\nThe parts below are stocked.\n\n${line}\n`, 'agent');
      expect(r.text, line).not.toContain(MAIL); expect(r.text).not.toContain(PHONE);
      expect(r.text, line).not.toContain('[SECRET:listed]');
      expect(r.text).toMatch(/\[PERSONAL:(email|phone)/);
      expect(r.sentence).toContain('personal detail'); expect(r.sentence).not.toContain('listed');
    }
    // a value that holds more than the personal detail is still listed
    const more = sentence(`Passwords:\n- alice: ${WEAK[0]}\n\nThe parts below are stocked.\n\nSpare: ${join('k9#', MAIL)}\n`, 'agent');
    expect(more.text).not.toContain('plant.example');
  });
});

const ROUTES: Array<{ point: Reader['point']; role?: string }> = [{ point: 'agent' }, { point: 'terminal' }, { point: 'person' }, { point: 'person', role: 'serve' }];
/** the line forms of the ninth 0.14.0 pass */
const FORMS: Array<(v: string) => string> = [
  (v) => `HMI: admin / ${v}`, (v) => `HMI: admin ${v}`, (v) => `HMI: j.smith / ${v}`, (v) => `HMI: (admin / ${v})`, (v) => `HMI: ${v} and root / ${STRONG[0]}`, (v) => `HMI: the admin uses ${v}`,
  (v) => `HMI panel -> admin / ${v}`, (v) => `HMI = admin / ${v}`, (v) => `Boiler panel - admin ${v}`, (v) => `**HMI:** admin / ${v}`, (v) => `HMI: admin / ${v}, spare unit`, (v) => `HMI: admin / ${v}; rotate in May.`,
];
describe('3. redactText: a text the caller renders itself', () => {
  it('gives what maskPassage gives, with the same notice, for every form, heading and reader', () => {
    const texts: Array<{ text: string; heading?: string }> = [];
    for (const form of FORMS) for (const v of [WEAK[0]!, WEAK[2]!, WEAK[3]!]) {
      texts.push({ text: `# Sheet\n\nPasswords:\n\n- ${form(v)}\n` }, { text: `- ${form(v)}`, heading: 'Sheet › Passwords' }, { text: `| Panel | Login |\n|---|---|\n| HMI | ${form(v)} |\n`, heading: 'Passwords' });
    }
    texts.push({ text: `Contact: ${MAIL}, phone ${PHONE}` }, { text: 'Isolate the press before servicing. Torque 165 Nm.' });
    for (const reader of ROUTES) for (const t of texts) {
      const g = guarding(); const m = maskPassage(g, reader, { text: t.text }, passageContext({ library: '', path: 'sheet.md', ...(t.heading ? { heading: t.heading } : {}) }), 'redactText');
      const r = redactText(t.text, { reader, context: { fileName: 'sheet.md', ...(t.heading ? { heading: t.heading } : {}) } });
      expect(r.text, t.text).toBe(m.text);
      // (0.14.2: `redactText` also reports the lead-ins that opened a list; everything else is the route's notice)
      const { openers: _openers, ...said } = r.redaction ?? {};
      expect(r.redaction && said, t.text).toEqual(noticeOf(g));
      if (t.heading) expect(r.text).not.toContain(WEAK[0]);
    }
  });
  it('a clean text is returned as it is, with no notice', () => {
    for (const reader of ROUTES) expect(redactText('Isolate the press before servicing.', { reader })).toEqual({ text: 'Isolate the press before servicing.' });
  });
  it('takes a policy in place of the files; an unusable one gives an agent nothing', () => {
    const policy: RedactionPolicyFile = { schema: 'nexus.redaction-policy/1', revision: 4, labels: [{ name: 'entry', class: 'secret', match: { heading: ['Key box'] } }] };
    const r = redactText('Behind the blue door.', { reader: { point: 'terminal' }, context: { heading: 'Key box' }, policy });
    expect(r.text).toBe('[SECRET:entry]'); expect(r.redaction?.policyRevision).toBe(4);
    const bad = redactText('Behind the blue door.', { reader: { point: 'agent' }, policy: { schema: 'something else', revision: 1 } });
    expect(bad.text).toBe(''); expect(bad.redaction?.blocked).toBe(1);
  });
});

const FORMS_ON = ['Logins', 'HMI logins', 'Panel logins', 'Admin logins', 'User logins', 'Accounts and logins', 'Log-ins', 'Logins 2026', 'Logins for the HMI panels', 'Logins - plant network', 'Login details', 'Login data', 'Login list', 'Login table', 'Login sheet', 'SCADA login details'];
const FORMS_OFF = ['Login', 'HMI login', 'Panel login', 'Login procedure', 'Logging in to the HMI', 'Login screen', 'After login', 'Login troubleshooting', 'Failed logins', 'Remote logins', 'Automatic logins', 'Disabling guest logins', 'Logins per shift', 'Logins overview', 'Login data retention', 'Login list export', 'How to manage logins'];
describe('4. the plural and list-like forms of "login" are a label', () => {
  it.each(FORMS_ON)('%s: heading, lead-in and bold title mask a list on every route', (form) => {
    for (const text of [`## ${form}\n\nalice: ${WEAK[1]}\nbob / ${WEAK[0]}\n`, `${form}:\n- alice: ${WEAK[1]}\n- bob / ${WEAK[0]}\n`, `**${form}**\n\n- alice: ${WEAK[1]}\n- bob / ${WEAK[0]}\n`]) {
      for (const reader of ROUTES) expect(WEAK.filter((v) => redactText(text, { reader }).text.includes(v)), `${text} ${reader.point}`).toEqual([]);
    }
  });
  it.each(FORMS_OFF)('%s is no label: a procedure section is read as written', (form) => {
    expect(headingLabel(form)).toBeUndefined(); expect(leadLabel(`${form}:`)).toBeUndefined();
    const text = `## ${form}\n\nTimeout: 30 s\nScreen: 3\nLanguage: German\nPanel: HMI-2\n`;
    expect(redactText(text, { reader: { point: 'terminal' } })).toEqual({ text });
  });
});

type Who = Reader | { model: { url?: string; inProcess?: boolean } };
const NOT_PERSONS: Array<[string, Who]> = [['agent', { point: 'agent' }], ['HTTP', { point: 'person' }], ['HTTP serve', { point: 'person', role: 'serve' }], ['hosted model', { model: { url: 'https://api.example.com/v1' } }], ['local model', { model: { inProcess: true } }]];
/** the characters of `a` that are not in `b`, as text; empty = none */
const lost = (source: string, was: Uint8Array, now: Uint8Array): string => Array.from(was, (m, i) => (m && !now[i] ? source[i]! : '')).join('');
const fixture = JSON.parse(fs.readFileSync(new URL('./released0140.fixture.json', import.meta.url), 'utf8')) as { docs: Array<{ sha: string; whole: Array<[number, number]>; passages: Array<Array<[number, number]>> }> };

describe('5. nothing 0.14.0 masked is shown to a reader who is not a person (600 generated documents, whole and cut)', () => {
  it('the union holds the released reading’s spans, and a sample holds what the published 0.14.0 masked', () => {
    const policy = defaultPolicy(); let spans = 0; let published = 0; let cut = 0; const clear: string[] = []; const clearPublished: string[] = [];
    for (let seed = 1; seed <= 600; seed++) {
      const text = document(seed); const chunks = chunkText(path.join(tmp, 'a.md'), text, '.md', 1200); if (chunks.length > 1) cut++;
      const sample = seed <= fixture.docs.length ? fixture.docs[seed - 1]! : undefined;
      if (sample) expect(crypto.createHash('sha256').update(text).digest('hex').slice(0, 16), 'the generator changed: make the fixture again with the published 0.14.0').toBe(sample.sha);
      const parts = [{ text, heading: '', now: undefined as string | undefined, was: undefined as string | undefined, expected: sample?.whole },
        ...chunks.map((c, i) => ({ text: c.text, heading: c.heading, now: aboveOf(chunks, c), was: releasedAboveOf(chunks, c), expected: sample?.passages[i] }))];
      for (const p of parts) {
        const context = (above: string | undefined) => passageContext({ library: 'c', path: 'a.md', heading: p.heading, ...(above !== undefined ? { above } : {}) });
        const released = releasedScan(p.text, context(p.was), { policy });
        for (const [route, who] of NOT_PERSONS) {
          // (two routes per document after the sample, by turns: all five read the same union)
          if (!sample && route !== 'agent' && route !== NOT_PERSONS[1 + (seed % 4)]![0]) continue;
          const shown = maskPassage(guarding(), who, { text: p.text }, context(p.now), 's').text; const now = maskedOf(p.text, shown);
          expect(now, `${seed} ${route}: ${shown}`).toBeDefined();
          const at = 'model' in who ? resolvePoint(policy, 'model', who.model) : who.point; const role = 'model' in who ? undefined : who.role;
          const was = new Uint8Array(p.text.length);
          for (const f of released) if (actionFor(policy, at, f, context(p.was), role) !== 'allow') { was.fill(1, f.start, f.end); spans++; }
          if (lost(p.text, was, now!)) clear.push(`${seed} ${route}: ${JSON.stringify(lost(p.text, was, now!))}`);
          if (p.expected && route === 'agent') {
            const out = new Uint8Array(p.text.length); for (const [a, b] of p.expected) { out.fill(1, a, b); published++; }
            if (lost(p.text, out, now!)) clearPublished.push(`${seed}: ${JSON.stringify(lost(p.text, out, now!))}`);
          }
        }
      }
    }
    console.log(`[union] released spans checked ${spans}, in clear ${clear.length}; published 0.14.0 spans checked ${published}, in clear ${clearPublished.length}; documents cut into passages ${cut}`);
    expect(clear.slice(0, 5)).toEqual([]); expect(clearPublished.slice(0, 5)).toEqual([]);
    expect(spans).toBeGreaterThan(5000); expect(published).toBeGreaterThan(500); expect(cut).toBeGreaterThan(50);
  }, 280000);
  it('the three classes of the pre-publish pass', () => {
    const agent = (t: string): string => redactText(t, { reader: { point: 'agent' } }).text;
    for (const blank of ['\u00a0', '\u3000', '\f', '\ufeff']) {
      const v = [join('zqq', 'xx95'), join('zqz', 'jdc'), join('zqh', 'pfq')];
      const t = agent(`Use these passwords:\nhmi2: ${v[0]}\n${blank}\n* spare: ${v[1]}\n${blank}\nWi-Fi: ${v[2]}.\n`);
      expect(v.filter((x) => t.includes(x)), JSON.stringify(blank) + t).toEqual([]);
    }
    const value = join('zqr', 'av57');
    const t = agent(`Passwords:\nhmi2: ${value}\n\nMail: ${MAIL} !!##\n`);
    expect(t).not.toContain('!!##'); expect(t).not.toContain(MAIL);
    const four = [join('zqb', 'gj24'), join('zqj', 'ra23'), join('Zqev', '~MP896hs'), join('Zqjy', '*GF379pj')];
    const list = ['Passwords:', '', ...Array.from({ length: 50 }, (_x, i) => `- unit${i}: ${join('Zqab', '#CD', String(100 + i), 'ef')}`), '', '---', `Zone: ${four[0]}`, `- user: ${four[1]}`, `- ${four[2]}`, `SCADA: ${four[3]}`].join('\n') + '\n';
    const chunks = chunkText(path.join(tmp, 'a.md'), list, '.md', 1200); const last = chunks[chunks.length - 1]!;
    expect(chunks.length).toBeGreaterThan(1); expect(last.text.startsWith('---')).toBe(true);
    const above = aboveOf(chunks, last);
    const shown = maskPassage(guarding(), { point: 'agent' }, { text: last.text }, passageContext({ library: 'c', path: 'a.md', heading: last.heading, ...(above !== undefined ? { above } : {}) }), 's').text;
    expect(four.filter((x) => shown.includes(x)), shown).toEqual([]);
  });
});
