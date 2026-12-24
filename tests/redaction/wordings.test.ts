// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Four ways of writing a label: a heading that begins with the plural ("Passwords 2026") or names a list; a bold lead-in with no colon; a table under a label whose columns say nothing; a table or a comma block broken by
// blank lines. Through the real splitter, to a person, an agent and the embedder. All values are invented and made at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/config.js';
import { safeToEmbed, type EmbeddingSettings } from '../../src/embed.js';
import { passageContexts } from '../../src/neural.js';
import { guarding, guardHit, type Reader } from '../../src/redaction.js';
import { aboveOf, ABOVE } from '../../src/carry.js';
import { headingLabel, leadLabel } from '../../src/redact/index.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { chunkKeys, embedParts } from '../../src/vectors.js';
import type { Hit } from '../../src/retrieve.js';

let seed = 41;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const pw = (): string => 'V' + chars(3, 'abcdefghjkmnpq') + '#' + chars(2, 'ABCDEFGH') + chars(3, '0123456789') + chars(4, 'rstuvwyz');

let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-words-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Values left, per route, after the real splitter. */
function left(document: string, values: string[], file = 'a.md', labels?: unknown[]): { passages: number; left: Record<string, number>; text: string } {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(dir, file), document);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir] }] }));
  if (labels) fs.writeFileSync(path.join(home, '.cortex', 'redaction.policy.json'), JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, labels }));
  const env: NodeJS.ProcessEnv = { HOME: home }; resetCaches();
  const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!; const { chunks } = buildIndex(corpus, store); const keys = chunkKeys(corpus, store, chunks); const g = guarding(env, home);
  const out: Record<string, string> = {};
  const readers: Array<[string, Reader]> = [['person', { point: 'terminal' }], ['agent', { point: 'agent' }]];
  for (const [name, reader] of readers) out[name] = chunks.map((c) => { const above = aboveOf(chunks, c); const h: Hit = { n: 1, corpus: corpus.id, file: c.file, rel: file, heading: c.heading, start: c.start, end: c.end, text: c.text, score: 1, via: ['bm25'], cover: 1, ...(above !== undefined ? { [ABOVE]: above } : {}) }; return guardHit(h, g, reader, corpus)!.text; }).join('\n');
  const contexts = passageContexts(corpus, store, chunks, keys); const s = { provider: 'openai-compatible', baseUrl: 'https://models.example/v1', documentPrefix: '', queryPrefix: '' } as unknown as EmbeddingSettings;
  out['embed'] = chunks.map((c, i) => safeToEmbed(s, embedParts(c, ''), g, contexts.get(keys[i]!)!, `e${i}`).text).join('\n');
  return { passages: chunks.length, left: Object.fromEntries(Object.entries(out).map(([k, t]) => [k, values.filter((v) => t.includes(v)).length])), text: out['person']! };
}
const NONE = { person: 0, agent: 0, embed: 0 };
const values = (k: number): string[] => Array.from({ length: k }, pw);
const items = (v: string[]): string => v.map((x, i) => `- HMI panel ${i + 1}: ${x}`).join('\n');
const every = (lines: string[], k: number): string => Array.from({ length: Math.ceil(lines.length / k) }, (_x, i) => lines.slice(i * k, i * k + k).join('\n')).join('\n\n');

describe('D1: a heading that begins with the plural, or names a list', () => {
  it.each(['Passwords for the HMI panels', 'Passwords 2026', 'Credentials - plant network', 'API keys', 'Tokens (service accounts)', 'Password list', 'Password register', '3.2 Passwords of hall 2'])('%s labels its section', (h) => {
    const v = values(12); const r = left(`# Site\n\n## ${h}\n\n${items(v)}\n`, v);
    console.log(`[words] heading "${h}": left ${JSON.stringify(r.left)}`); expect(r.left).toEqual(NONE);
  });
  it.each(['Password policy', 'Password reset', 'Password rules', 'Password management', 'API key rotation procedure', 'Token ring', 'Secret Santa rota', 'Key account list', 'PIN layout of connector X4'])('%s labels nothing', (h) => {
    expect(headingLabel(h)).toBeUndefined();
    const r = left(`# Site\n\n## ${h}\n\n- Revision: RevC2\n- Panel: HMI-2\n- Policy: PR-SEC-004\n`, []); expect(r.text).toContain('RevC2'); expect(r.text).toContain('PR-SEC-004'); expect(r.text).not.toContain('[SECRET');
  });
});

describe('D1b: a heading that begins with the plural and is about the topic', () => {
  it.each(['Passwords policy', 'Credentials check', 'Secrets management', 'API keys policy', 'Tokens per minute'])('%s: shown to a person, kept from a model', (h) => {
    expect(headingLabel(h)).toBe('listed');
    const doc = `# Site\n\n## ${h}\n\n- Revision: RevC2\n- Panel: HMI-2\n- Policy: PR-SEC-004\n`;
    expect(left(doc, ['RevC2', 'HMI-2', 'PR-SEC-004']).left).toEqual({ person: 3, agent: 0, embed: 0 });
  });
});

describe('D2: a bold line alone is a lead-in', () => {
  it('**Passwords** labels the list under it, also when the splitter cuts it', () => {
    for (const k of [6, 40, 200]) { const v = values(k); const r = left(`# Site\n\n**Passwords**\n\n${items(v)}\n`, v); console.log(`[words] bold lead-in, ${k} items, ${r.passages} passages: left ${JSON.stringify(r.left)}`); expect(r.left).toEqual(NONE); }
  });
  it('another bold line ends it; a bold value is a value; "**Password policy**" labels nothing', () => {
    const v = values(3); const r = left(`# Site\n\n**Passwords**\n\n${items(v)}\n\n**Parts**\n\n- Revision: RevC2\n`, v); expect(r.left).toEqual(NONE); expect(r.text).toContain('RevC2');
    const w = values(2); expect(left(`# Site\n\n**Passwords**\n\n**${w[0]}**\n\n**${w[1]}**\n`, w).left).toEqual(NONE);
    expect(leadLabel('**Password policy**')).toBeUndefined();
  });
});

describe('D3: a table under a label, with columns that say nothing', () => {
  const rows = (v: string[]): string[] => v.map((x, i) => `| panel ${i + 1} | ${x} |`);
  it.each([['## Passwords\n\n', 12], ['## Passwords\n\n### Hall 2\n\n', 12], ['Passwords:\n\n', 12], ['**Passwords**\n\n', 12], ['## Passwords\n\n', 200], ['Passwords:\n\n', 200]])('under %j, %i rows', (head, k) => {
    const v = values(k as number); const r = left(`# Site\n\n${head}| Panel | Value |\n|---|---|\n${rows(v).join('\n')}\n`, v);
    console.log(`[words] table under ${JSON.stringify(head)}, ${k} rows, ${r.passages} passages: left ${JSON.stringify(r.left)}`); expect(r.left).toEqual(NONE); expect(r.text).toContain('panel 3');
  });
  it('a plain word or a date in a cell is masked too; a table with its own Password column is read by that column', () => {
    const a = left('# Site\n\n## Passwords\n\n| Panel | Value | Since |\n|---|---|---|\n| hall2 | vault | 2026-01-15 |\n', []); expect(a.text).toContain('| hall2 | [SECRET:password] | [SECRET:password] |');
    const v = values(3); const b = left(`# Site\n\n## Passwords\n\n| User | Password | Hall |\n|---|---|---|\n${v.map((x, i) => `| user${i} | ${x} | hall${i} |`).join('\n')}\n`, v); expect(b.left).toEqual(NONE); expect(b.text).toContain('hall2');
  });
});

describe('D4: a table or a comma block broken by blank lines keeps its header', () => {
  it('a pipe table with a blank line every 10 rows, 200 rows', () => {
    const v = values(200); const r = left(`# Export\n\n| User | Password | Hall |\n|---|---|---|\n${every(v.map((x, i) => `| user${i} | ${x} | hall${i % 4} |`), 10)}\n`, v);
    console.log(`[words] pipe table, blank every 10 rows, ${r.passages} passages: left ${JSON.stringify(r.left)}`); expect(r.left).toEqual(NONE); expect(r.passages).toBeGreaterThan(1);
  });
  it.each([[',', 'a.md'], ['\t', 'a.txt'], [';', 'a.md']])('a block separated by %j with a blank line every 20 rows, 200 rows', (sep, file) => {
    const v = values(200); const r = left(`# Export\n\nuser${sep}password${sep}hall\n${every(v.map((x, i) => `user${i}${sep}${x}${sep}hall${i % 4}`), 20)}\n`, v, file);
    console.log(`[words] ${JSON.stringify(sep)} block, blank every 20 rows, ${r.passages} passages: left ${JSON.stringify(r.left)}`); expect(r.left).toEqual(NONE); expect(r.passages).toBeGreaterThan(1);
  });
  it('a second table with a header of its own, and prose with commas after a block, are read as what they are', () => {
    const v = values(3); const r = left(`# Export\n\n| User | Password |\n|---|---|\n${v.map((x, i) => `| user${i} | ${x} |`).join('\n')}\n\n| Part | Bin |\n|---|---|\n| AB-4471 | R2-C7 |\n\nuser,password\nuser9,${v[0]}\n\nAfter 2 shifts, check the log.\n\nPart,Bin\nAB-4472,R2-C8\n`, v);
    expect(r.left).toEqual(NONE); for (const x of ['AB-4471', 'R2-C7', 'check the log', 'AB-4472', 'R2-C8']) expect(r.text).toContain(x);
  });
});

describe('what the README says to do for a heading or a column the rules do not know', () => {
  it('a heading label and a column label of the policy cover them; without them nothing is found', () => {
    const v = values(4); const doc = `# Site\n\n## Panel access\n\n${items(v)}\n`;
    expect(left(doc, v).left).toEqual({ person: 4, agent: 4, embed: 4 });
    expect(left(doc, v, 'a.md', [{ name: 'entry', class: 'secret', match: { heading: ['Panel access'] } }]).left).toEqual(NONE);
    const table = `# Site\n\n| Unit | Key box |\n|---|---|\n${v.map((x, i) => `| ${i} | ${x} |`).join('\n')}\n`;
    expect(left(table, v, 'a.md', [{ name: 'entry', class: 'secret', match: { column: ['Key box'] } }]).left).toEqual(NONE);
  });
});
