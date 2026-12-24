// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Under a password label everything after a name is masked, whatever it holds: a note, a mark or a second word after a weak password cannot keep it in the open. Words with an everyday meaning ("secrets", "tokens") are the
// label only as a heading of their own. A caller that names a reader gets masked passages from the synchronous search too. All values are invented and made at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/config.js';
import { safeToEmbed, type EmbeddingSettings } from '../../src/embed.js';
import { extractCorpus } from '../../src/extractPhase.js';
import { openLibrary } from '../../src/library.js';
import { passageContexts } from '../../src/neural.js';
import { guarding, guardHit, type Reader } from '../../src/redaction.js';
import { aboveOf, ABOVE } from '../../src/carry.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { chunkKeys, embedParts } from '../../src/vectors.js';
import type { Hit } from '../../src/retrieve.js';
import { docxFixture } from '../extract/helpers.js';

const join = (...p: string[]): string => p.join('');
/** three shapes of a weak password, and a strong one */
const WEAK = [join('siemens', '2024'), join('Ab#', '12x'), join('8473', '6251')];
const STRONG = join('Vq', 'x#', 'QW12', 'erty');
const NOTES = ['', ' (HMI 1)', ', HMI 1', ' - spare', ' # spare unit', ' until March', ', spare unit', '; rotate in May', ' spare', '.', ', spare unit.', '; rotate in May.'];
const FORMS: Array<(v: string) => string> = [
  (v) => `HMI: admin / ${v}`, (v) => `HMI: admin ${v}`, (v) => `HMI: operator ${v}`, (v) => `HMI: j.smith / ${v}`, (v) => `HMI: x_admin / ${v}`, (v) => `HMI: PLC_USER ${v}`, (v) => `HMI: (admin / ${v})`,
  (v) => `HMI: ${v} and root / ${STRONG}`, (v) => `HMI: Benutzer ${v}`, (v) => `HMI: admin operator ${v}`, (v) => `HMI: shift lead operator ${v}`, (v) => `HMI: user2 ${v}`, (v) => `HMI: the admin uses ${v}`,
  (v) => `HMI panel -> admin / ${v}`, (v) => `HMI = admin / ${v}`, (v) => `Boiler panel - admin ${v}`, (v) => `**HMI:** admin / ${v}`, (v) => `**HMI**: admin / ${v}`,
];

let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-part-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function library(name: string, content: string | Uint8Array): { home: string; env: NodeJS.ProcessEnv; store: string } {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(dir, name), content);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir], extensions: ['.md', '.docx'] }] }));
  return { home, env: { HOME: home, SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' }, store };
}
/** The stored passages of one document, and what each route's guard makes of them. */
async function routes(document: string | Uint8Array, name = 'a.md'): Promise<{ person: string; agent: string; embed: string; stored: string }> {
  const w = library(name, document); resetCaches();
  const cfg = loadConfig(w.env, w.home, null); const corpus = cfg.corpora[0]!; if (name.endsWith('.docx')) await extractCorpus(corpus, w.store);
  const { chunks } = buildIndex(corpus, w.store); const keys = chunkKeys(corpus, w.store, chunks); const g = guarding(w.env, w.home);
  const shown = (reader: Reader): string => chunks.map((c) => { const above = aboveOf(chunks, c); const h: Hit = { n: 1, corpus: corpus.id, file: c.file, rel: name, heading: c.heading, start: c.start, end: c.end, text: c.text, score: 1, via: ['bm25'], cover: 1, ...(above !== undefined ? { [ABOVE]: above } : {}) }; return guardHit(h, g, reader, corpus)!.text; }).join('\n');
  const contexts = passageContexts(corpus, w.store, chunks, keys); const s = { provider: 'openai-compatible', baseUrl: 'https://models.example/v1', documentPrefix: '', queryPrefix: '' } as unknown as EmbeddingSettings;
  return { person: shown({ point: 'terminal' }), agent: shown({ point: 'agent' }), embed: chunks.map((c, i) => safeToEmbed(s, { ...embedParts(c, ''), heading: '' }, g, contexts.get(keys[i]!)!, `e${i}`).text).join('\n'), stored: chunks.map((c) => c.text).join('\n') };
}
const HEADS = ['Passwords:', '## Passwords'];
const SHAPES: Array<[string, (lines: string[]) => string]> = [
  ['list items', (l) => l.map((x) => `- ${x}`).join('\n')], ['numbered items', (l) => l.map((x, i) => `${i + 1}. ${x}`).join('\n')], ['plain lines', (l) => l.join('\n')], ['grouped items', (l) => `Hall 2:\n${l.map((x) => `- ${x}`).join('\n')}`],
  ['table rows', (l) => `| Panel | Login |\n|---|---|\n${l.map((x) => `| HMI | ${x.replace(/\|/g, '/')} |`).join('\n')}`],
];

describe('under a password label everything after a name is masked', () => {
  it.each(HEADS)('a weak password after a user name, with every note, under %s', async (head) => {
    for (const [shape, make] of SHAPES) {
      for (const note of NOTES) {
        const r = await routes(`# Sheet\n\n${head}\n\n${make(WEAK.map((v) => `HMI: admin / ${v}${note}`))}\n`);
        for (const route of ['person', 'agent', 'embed'] as const) expect(WEAK.filter((v) => r[route].includes(v)), `${shape} ${JSON.stringify(note)} ${route}: ${r[route]}`).toEqual([]);
        for (const v of WEAK) expect(r.stored).toContain(v);
      }
    }
  }, 200000);
  it.each(HEADS)('every form of the line, under %s', async (head) => {
    for (const form of FORMS) {
      for (const v of WEAK) {
        const r = await routes(`# Sheet\n\n${head}\n\n- ${form(v)}, spare unit\n`);
        for (const route of ['person', 'agent', 'embed'] as const) expect([v, STRONG].filter((x) => r[route].includes(x)), `${form(v)} ${route}: ${r[route]}`).toEqual([]);
      }
    }
  }, 200000);
  it('a Word list', async () => {
    const para = (t: string): string => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
    for (const head of HEADS) {
      for (const note of NOTES) {
        const r = await routes(docxFixture({ body: ['Sheet', 'Passwords:', ...WEAK.map((v) => `- HMI: admin / ${v}${note}`)].map(para).join('') }), 'w.docx');
        for (const route of ['person', 'agent', 'embed'] as const) expect(WEAK.filter((v) => r[route].includes(v)), `${head} ${JSON.stringify(note)} ${route}: ${r[route]}`).toEqual([]);
        expect(r.stored).toContain(WEAK[0]);
      }
    }
  }, 200000);
  it('one placeholder, the name stays; a part that is empty or only marks is left; a masked placeholder in the line is left and what follows it is masked', async () => {
    const r = await routes(`# Sheet\n\n## Passwords\n\n- HMI: admin / ${WEAK[0]}, spare unit\n- **PLC:** service ${WEAK[1]}\n- Drive: ---\n- Panel 3:\n- Old: [SECRET:password] new ${WEAK[2]}\n`);
    expect(r.person).toContain('- HMI: [SECRET:password]\n');
    expect(r.person).toContain('- **PLC:** [SECRET:password]');
    expect(r.person).toContain('- Drive: ---');
    expect(r.person).toContain('- Panel 3:');
    expect(r.person).toContain('- Old: [SECRET:password] [SECRET:password]');
  });
  it('outside the sure scope nothing changes: a user list under its own heading is readable', async () => {
    const file = `# Sheet\n\n## Passwords\n\n- HMI: ${WEAK[0]}\n\n## Users\n\n- HMI: admin, spare unit\n- PLC: operator of hall two\n`;
    const r = await routes(file);
    for (const line of ['- HMI: admin, spare unit', '- PLC: operator of hall two']) expect(r.person).toContain(line);
  });
});

const ABOUT = ['Secrets of good welding', 'Secrets of the trade', 'Max tokens', 'Special tokens', 'Trade secrets', 'Tokens - model comparison', 'Secrets: lessons from the floor', 'Tokens for the model', 'Secrets for new welders', 'Context window and tokens'];
const figures = ['- Limit: 90000', '- Current: 180A', '- Model A: 128k', '- Root gap: 2.5mm', '- Admin: Jo 4471'];
describe('words with an everyday meaning', () => {
  it.each(ABOUT)('## %s in a file with no secret: a person reads every line', async (head) => {
    const r = await routes(`# Notes\n\n## ${head}\n\n${figures.join('\n')}\n`);
    expect(r.person).toBe(r.stored);
    expect(r.agent).toContain('[SECRET:listed]');
    expect(r.embed).toContain('[SECRET:listed]');
  });
  it.each(['Secrets', 'Tokens', 'Token', 'Tokens 2026', 'Token list', 'Secrets table', 'Tokens (service accounts)', 'Access tokens', 'API tokens', 'Passwords and tokens', 'Tokens and passwords', 'Passwords for the HMI panels'])('## %s is the label', async (head) => {
    const r = await routes(`# Notes\n\n## ${head}\n\n- HMI: ${WEAK[0]}\n`);
    for (const route of ['person', 'agent', 'embed'] as const) expect(r[route]).not.toContain(WEAK[0]);
  });
});

describe('which labels mask a named line whole', () => {
  const line = `- HMI: admin / ${WEAK[0]}, spare unit`;
  it.each(['## Passwords', '## Secrets', '## Logins and passwords', '## Wi-Fi keys', '## API keys and passwords', '## Passwords\n\n### API keys', 'Secrets:', 'Login:\n\n**Passwords**'])('%j does', async (head) => {
    const r = await routes(`# Sheet\n\n${head}\n\n${line}\n`);
    for (const route of ['person', 'agent', 'embed'] as const) expect(r[route]).not.toContain(WEAK[0]);
  });
  it.each(['## API keys', 'API keys:', '## Access tokens', '## ANTHROPIC_API_KEY'])('%j is read by shape: its documentation stays readable, a shaped value is masked', async (head) => {
    const r = await routes(`# Sheet\n\n${head}\n\nProvider — see the console\n\n**Default:** empty (unset)\n\n- prod: ${STRONG}\n`);
    for (const k of ['Provider — see the console', '**Default:** empty (unset)']) for (const route of ['person', 'agent', 'embed'] as const) expect(r[route], `${route} ${k}`).toContain(k);
    for (const route of ['person', 'agent', 'embed'] as const) expect(r[route]).not.toContain(STRONG);
  });
});

describe('the synchronous search with a reader', () => {
  it('masks as searchAsync does, and gives the passages as they are without one', async () => {
    const v = [...WEAK, STRONG];
    const w = library('a.md', `# Cabinet\n\n## Passwords\n\n${v.map((x, i) => `- cabinet ${i}: admin / ${x}, spare`).join('\n')}\n`); resetCaches();
    const lib = openLibrary(loadConfig(w.env, w.home, null), w.env); buildIndex(lib.cfg.corpora[0]!, w.store);
    expect(v.filter((x) => JSON.stringify(lib.search('cabinet', { cwd: w.home })).includes(x))).toHaveLength(4);
    for (const point of ['agent', 'terminal', 'person'] as const) {
      const sync = lib.search('cabinet', { cwd: w.home, reader: { point } });
      expect(sync.length, point).toBeGreaterThan(0);
      expect(v.filter((x) => JSON.stringify(sync).includes(x)), point).toEqual([]);
      expect(sync.map((h) => h.text)).toEqual((await lib.searchAsync('cabinet', { cwd: w.home, reader: { point } })).hits.map((h) => h.text));
    }
  });
});
