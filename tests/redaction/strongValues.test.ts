// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Under a password label a STRONG value is masked wherever it stands on the line ("name: user / password"), for every reader; what is not strong stays readable. And "Access" is not a label: in a file with no secret a person reads
// every byte, also under "Credentials" (certificates). Through the real splitter. All values are invented and made at run time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/config.js';
import { safeToEmbed, type EmbeddingSettings } from '../../src/embed.js';
import { passageContexts } from '../../src/neural.js';
import { guarding, guardHit, type Reader } from '../../src/redaction.js';
import { aboveOf, ABOVE } from '../../src/carry.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { chunkKeys, embedParts } from '../../src/vectors.js';
import type { Hit } from '../../src/retrieve.js';

let seed = 71;
const rand = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
const pw = (): string => 'V' + chars(3, 'abcdefghjkmnpq') + '#' + chars(2, 'ABCDEFGH') + chars(3, '0123456789') + chars(4, 'rstuvwyz');

let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-strong-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** The stored passages of one document, and what each route makes of them. */
function routes(document: string): { stored: string; person: string; agent: string; embed: string } {
  const home = path.join(tmp, `w${++n}`); const dir = path.join(home, 'docs'); const store = path.join(home, 'store');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(dir, 'a.md'), document);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, corpora: [{ id: 'handbook', title: 'Handbook', paths: [dir] }] }));
  const env: NodeJS.ProcessEnv = { HOME: home }; resetCaches();
  const cfg = loadConfig(env, home, null); const corpus = cfg.corpora[0]!; const { chunks } = buildIndex(corpus, store); const keys = chunkKeys(corpus, store, chunks); const g = guarding(env, home);
  const shown = (reader: Reader): string => chunks.map((c) => { const above = aboveOf(chunks, c); const h: Hit = { n: 1, corpus: corpus.id, file: c.file, rel: 'a.md', heading: c.heading, start: c.start, end: c.end, text: c.text, score: 1, via: ['bm25'], cover: 1, ...(above !== undefined ? { [ABOVE]: above } : {}) }; return guardHit(h, g, reader, corpus)!.text; }).join('\n');
  const contexts = passageContexts(corpus, store, chunks, keys); const s = { provider: 'openai-compatible', baseUrl: 'https://models.example/v1', documentPrefix: '', queryPrefix: '' } as unknown as EmbeddingSettings;
  return { stored: chunks.map((c) => c.text).join('\n'), person: shown({ point: 'terminal' }), agent: shown({ point: 'agent' }), embed: chunks.map((c, i) => safeToEmbed(s, { ...embedParts(c, ''), heading: '' }, g, contexts.get(keys[i]!)!, `e${i}`).text).join('\n') };
}
const gone = (lines: string[], values: string[], head = 'Passwords:'): void => {
  const r = routes(`# Sheet\n\n${head}\n\n${lines.join('\n')}\n`);
  for (const route of ['person', 'agent', 'embed'] as const) expect(values.filter((v) => r[route].includes(v)).length, `${route}: ${r[route]}`).toBe(0);
};

describe('a strong value under a password label, wherever it stands', () => {
  it.each(['Passwords:', '## Passwords'])('name: user / password, under %s', (head) => {
    for (const join of [' / ', ' ']) {
      const v = [pw(), pw(), pw()];
      gone([`- HMI: admin${join}${v[0]}`, `- PLC: operator${join}${v[1]}`, `- SCADA: service${join}${v[2]}`], v, head);
    }
  });
  it('the listed lines of the validation pass', () => {
    const [a, b, c, d, e, f, g, h, i] = Array.from({ length: 9 }, pw) as [string, string, string, string, string, string, string, string, string];
    gone([`- HMI left / ${a}`, `- Boiler panel / ${b}`, `- Packing line / ${c}`], [a, b, c]);
    gone([`- operator: old ${a} ${b}`], [a, b]);
    gone([`- admin: ${c} now ${d}`], [c, d]);
    gone([`- admin: ${e} (old ${f})`], [e, f]);
    gone([`password: ${g} (new: ${h})`], [g, h]);
    gone([`| Unit | Value |\n|---|---|\n| HMI 1 | admin / ${i} |`], [i]);
  });
  it('under a password label the name stays and everything after it is masked; a section of its own stays readable', () => {
    const v = pw();
    const r = routes(`# Sheet\n\n## Passwords\n\n- HMI: admin / ${v} (HMI 1)\n- PLC: see EN-9606-1, ISO-9001:2015 and the binder\n\n## Versions\n\n- VPN: client GlobalProtect-6.2 v1.2.3 on PLC-LINE4\n`);
    for (const route of ['person', 'agent', 'embed'] as const) {
      for (const k of [v, 'admin', '(HMI 1)', 'EN-9606-1', 'ISO-9001:2015']) expect(r[route], `${route} ${k}`).not.toContain(k);
      for (const k of ['- HMI: [SECRET:password]', '- PLC: [SECRET:password]', '- VPN: client GlobalProtect-6.2 v1.2.3 on PLC-LINE4']) expect(r[route], `${route} ${k}`).toContain(k);
    }
  });
  it('a short password directly after the name stays masked', () => {
    gone(['- admin: pump7!'], ['pump7!']);
  });
});

describe('"Access" is not a label word', () => {
  const body = '- VPN client: GlobalProtect-6.2\n- Server: PLC-LINE4\n- Panel: HMI-2\n- Gateway name: Cell9Router\n';
  it.each(['## Remote access', '## Access', 'Access:', '## Access rights', '## Access levels', '## Remote access\n\nRemote access:'])('under %s every reader gets the file byte for byte', (head) => {
    const r = routes(`# Site\n\n${head}\n\n${body}`);
    expect(r.person).toBe(r.stored); expect(r.agent).toBe(r.stored); expect(r.embed).toBe(r.stored);
  });
  it.each(['## Credentials', '## Certificates', '## Qualifications', 'Credentials:'])('under %s a person reads every value', (head) => {
    const r = routes(`# Site\n\n${head}\n\n- Welding: ISO-9001:2015\n- Process: EN-9606-1\n- Forklift card: Lf7#card-2031x\n- Certificate: IEC-62443\n`);
    expect(r.person).toBe(r.stored);
    expect(r.agent).toContain('Forklift card:'); expect(r.agent).not.toContain('Lf7#card-2031x');
  });
});

describe('a heading that is the label, and a heading that is about the topic', () => {
  const sure = ['Passwords', 'Passwords 2026', 'Password list', 'API keys', 'Passwords for the HMI panels', 'Credentials - plant network', 'Tokens (service accounts)', 'Passcodes: hall 2', 'Secrets', 'API keys for the line server', 'Token list', 'Passphrases 2025', 'Passwords list'];
  const about = ['Tokens of the gateway', 'Trade secrets', 'Max tokens', 'Tokens per minute', 'Secrets of a good weld', 'API keys overview', 'Passwords and how to choose them', 'Tokens usage this month', 'API keys rotation', 'Passwords policy', 'Secrets management history', 'Tokens quota by plan', 'Passwords: why they expire', 'API keys - limits', 'Secrets and tips', 'Passwords reset guide'];
  const lines = ['- Model: GPT-4o', '- Limit: 90000', '- Current: 180A', '- Wire: SG2-1.0mm', '- Request form: IT-207', '- Server: PLC-LINE4', '- VPN client: GlobalProtect-6.2'];
  const shaped = ['GPT-4o', '90000', '180A', 'SG2-1.0mm', 'IT-207', 'PLC-LINE4', 'GlobalProtect-6.2'];
  it.each(sure)('## %s: its section is masked for every reader', (head) => {
    const r = routes(`# Site\n\n## ${head}\n\n${lines.join('\n')}\n`);
    for (const route of ['person', 'agent', 'embed'] as const) expect(shaped.filter((v) => r[route].includes(v)), `${route}: ${r[route]}`).toEqual([]);
  });
  it.each(about)('## %s: a person reads it byte for byte, a model gets no shaped value', (head) => {
    const r = routes(`# Site\n\n## ${head}\n\n${lines.join('\n')}\n`);
    expect(r.person).toBe(r.stored);
    for (const route of ['agent', 'embed'] as const) expect(shaped.filter((v) => r[route].includes(v)), `${route}: ${r[route]}`).toEqual([]);
  });
  it('under a heading that is the label, a subheading about the topic changes nothing', () => {
    const v = pw(); const r = routes(`# Site\n\n## Passwords\n\n### Tokens per minute\n\n- admin: ${v}\n`);
    for (const route of ['person', 'agent', 'embed'] as const) expect(r[route]).not.toContain(v);
  });
});
