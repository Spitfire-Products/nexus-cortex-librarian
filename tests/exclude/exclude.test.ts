// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.15.1 `exclude`: a call with it gives what the same call gives on a library without those files (words only, with a neural leg, with a reranker); the answer model is never sent their text. Fake servers on 127.0.0.1.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, type Librarian, type LibrarianSearchOptions, type SearchResult } from '../../src/api.js';
import { resetNeuralHealth } from '../../src/neural.js';
import { resetCaches } from '../../src/store.js';
import { FakeEmbeddingServer } from '../embedding/fakeEmbeddingServer.js';
import { FakeRerankServer } from '../rerank/fakeRerankServer.js';
import { ANNEX, makeWorld, Q, SHOP, type World } from './world.js';

const embed = new FakeEmbeddingServer(); const rerank = new FakeRerankServer(); const worlds: World[] = [];
const without = (files: Record<string, string>, names: string[]): Record<string, string> => Object.fromEntries(Object.entries(files).filter(([n]) => !names.includes(n)));
const EXCLUDE = { one: ['Manual.md'], two: ['shop:Manual.md', 'Extra.md'] };
const REDUCED = { one: { shop: without(SHOP, ['Manual.md']) }, two: { shop: without(SHOP, ['Manual.md']), annex: without(ANNEX, ['Extra.md']) } };
const FULL = { one: { shop: SHOP }, two: { shop: SHOP, annex: ANNEX } };
type Mode = 'lexical' | 'semantic' | 'rerank';
const settings = (mode: Mode): Record<string, unknown> => (mode === 'semantic' ? { embedding: { baseUrl: embed.baseUrl, model: 'fake-a', apiKeyEnv: 'FAKE_EMBED_KEY' } } : mode === 'rerank' ? { rerank: { provider: 'cohere-compatible', baseUrl: rerank.baseUrl, model: 'fake-rr', apiKeyEnv: 'RERANK_KEY' } } : {});
/** (a neural leg needs a library that does not say `semantic: false`) */
const world = (mode: Mode, libs: Record<string, Record<string, string>>, extra: Record<string, unknown> = {}): World => {
  const w = makeWorld(libs, { ...settings(mode), ...extra }); worlds.push(w); if (mode === 'semantic') w.cfg.corpora = w.cfg.corpora.map(({ semantic: _s, ...c }) => c); return w;
};
const open = async (mode: Mode, libs: Record<string, Record<string, string>>): Promise<Librarian> => {
  const w = world(mode, libs); const lib = createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp });
  if (mode === 'semantic') for (const id of Object.keys(libs)) { const e = await lib.embed(id); expect(e.state).toBe('embedded'); }
  return lib;
};
const rows = (r: { hits: SearchResult['hits'] }) => r.hits.map((h) => ({ n: h.n, corpus: h.corpus, rel: h.rel, start: h.start, score: h.score, via: h.via, alsoIn: h.alsoIn ?? [], rerankScore: h.rerankScore }));
const built = new Map<string, { full: Librarian; reduced: Librarian }>();
const pair = async (mode: Mode, n: 'one' | 'two') => { const k = `${mode} ${n}`; let p = built.get(k); if (!p) built.set(k, (p = { full: await open(mode, FULL[n]), reduced: await open(mode, REDUCED[n]) })); return p; };

beforeAll(async () => { await embed.start(); await rerank.start(); rerank.scores = (n) => Array.from({ length: n }, (_, i) => (i + 1) / (n + 1)); });
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => { await embed.stop(); await rerank.stop(); for (const w of worlds) w.cleanup(); resetCaches(); resetNeuralHealth(); });

const cases = (['lexical', 'semantic', 'rerank'] as const).flatMap((mode) => (['none', 'document', 'stem'] as const).flatMap((dedupe) => [1, 3].flatMap((perDocument) => (['one', 'two'] as const).map((n) => ({ mode, dedupe, perDocument, n })))));
describe('search with exclude is search on the library without those files', () => {
  it.each(cases)('$mode, dedupe $dedupe, perDocument $perDocument, $n library', async ({ mode, dedupe, perDocument, n }) => {
    const { full, reduced } = await pair(mode, n); const o: LibrarianSearchOptions = { k: 6, dedupe, perDocument, ...(mode === 'lexical' ? { lexical: true } : {}) };
    const got = await full.search(Q, { ...o, exclude: EXCLUDE[n] }); const want = await reduced.search(Q, o); const plain = await full.search(Q, o);
    expect(rows(got)).toEqual(rows(want)); expect(got.hits.length).toBeGreaterThan(0); expect(got.excludedUnknown).toBeUndefined(); expect(got.note).toEqual(want.note);
    const gone = (c: string, rel: string): boolean => (n === 'one' ? rel === 'Manual.md' : (c === 'shop' && rel === 'Manual.md') || rel === 'Extra.md');
    expect(got.hits.some((h) => gone(h.corpus, h.rel) || [...(h.alsoIn ?? []), ...(h.copies ?? [])].some((r) => gone(h.corpus, r)))).toBe(false);
    if (mode === 'semantic') expect(got.hits.some((h) => h.via.includes('semantic'))).toBe(true); if (mode === 'rerank') expect(got.rerank?.state).toBe('ok');
    expect(rows(got)).not.toEqual(rows(plain));   // (the case is not empty: without the list the result is another)
  });
});

/** a stub answer model: every request body is kept; no model is called */
const stubModel = (): string[] => {
  const sent: string[] = []; const real = globalThis.fetch;
  vi.stubGlobal('fetch', (url: unknown, init?: { body?: unknown }) => (String(url).endsWith('/chat/completions') ? (sent.push(String(init?.body)), Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: 'It is written in the log [1].' } }] }), { status: 200 }))) : real(url as string, init as RequestInit)));
  return sent;
};
const answering = { answer: { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1', model: 'stub-model' } };
describe('the answer: sources, passages and the text the model is sent', () => {
  it.each((['lexical', 'semantic', 'rerank', 'extractive'] as const).flatMap((mode) => (['one', 'two'] as const).map((n) => ({ mode, n }))))('$mode, $n library', async ({ mode, n }) => {
    const m: Mode = mode === 'extractive' ? 'lexical' : mode; const w = world(m, FULL[n], mode === 'extractive' ? {} : answering);
    const lib = createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp }); if (m === 'semantic') for (const id of Object.keys(FULL[n])) expect((await lib.embed(id)).state).toBe('embedded');
    const sent = stubModel(); const r = await lib.answer(Q, { k: 20, exclude: EXCLUDE[n], ...(m === 'lexical' ? { lexical: true } : {}) });
    const marks = n === 'one' ? ['MARKMANUAL'] : ['MARKMANUAL', 'MARKEXTRA']; const text = JSON.stringify(r) + sent.join('');
    for (const mark of marks) expect(text).not.toContain(mark); expect(text).toContain('MARKOTHER');
    expect(r.sources.length).toBeGreaterThan(0); expect(r.sources.every((s) => !(n === 'one' && s.rel === 'Manual.md') && s.rel !== (n === 'two' ? 'Extra.md' : ''))).toBe(true);
    expect(sent.length).toBe(mode === 'extractive' ? 0 : 1); if (sent.length) expect(sent[0]).not.toMatch(n === 'one' ? /\] Manual\.md/ : /\] Extra\.md/);
    if (n === 'two') expect(text).toContain('MARKANNEX');   // (the other library's Manual.md was named with no id: it stays)
  });
});

describe('the option itself', () => {
  it('an empty list and no list give byte-identical results', async () => {
    const { full } = await pair('lexical', 'two'); expect(JSON.stringify(await full.search(Q, { lexical: true, exclude: [] }))).toBe(JSON.stringify(await full.search(Q, { lexical: true })));
    expect(JSON.stringify(await full.answer(Q, { lexical: true, exclude: [] }))).toBe(JSON.stringify(await full.answer(Q, { lexical: true })));
  });
  it('a bare path names it in every library; an id names it in one; unknown names are listed once', async () => {
    const { full } = await pair('lexical', 'two');
    const all = await full.search(Q, { lexical: true, k: 20, exclude: ['Manual.md', 'nope.md', 'nope.md', 'annex:Short.md'] });
    expect(all.hits.some((h) => h.rel === 'Manual.md')).toBe(false); expect(all.excludedUnknown).toEqual(['nope.md', 'annex:Short.md']); expect(all.hits.some((h) => h.rel === 'Short.md')).toBe(true);
    const one = await full.search(Q, { lexical: true, k: 20, exclude: ['annex:Manual.md'] }); expect(one.hits.filter((h) => h.rel === 'Manual.md').every((h) => h.corpus === 'shop')).toBe(true); expect(one.hits.some((h) => h.rel === 'Manual.md')).toBe(true);
  });
  it('everything excluded: no passages, no sources, no error', async () => {
    const { full } = await pair('lexical', 'one'); const r = await full.answer(Q, { lexical: true, exclude: Object.keys(SHOP) }); expect(r.hits).toEqual([]); expect(r.sources).toEqual([]); expect(r.excludedUnknown).toBeUndefined();
  });
  it('refuses a value that is not a list of names, and more than 500', async () => {
    const { full } = await pair('lexical', 'one');
    for (const bad of ['Manual.md', [1], [''], Array.from({ length: 501 }, (_, i) => `f${i}.md`)]) await expect(full.search(Q, { exclude: bad as string[] })).rejects.toMatchObject({ code: 'invalid_argument' });
    expect((await full.search(Q, { lexical: true, exclude: Array.from({ length: 500 }, (_, i) => `f${i}.md`) })).excludedUnknown).toHaveLength(500);
  });
  it('the semantic engine sgrep takes no place for a file left out', async () => {
    const w = makeWorld({ shop: SHOP }); worlds.push(w); const sgrep = path.join(w.tmp, 'sgrep'); const hit = (f: string, s: number) => ({ path: f, start: 1, end: 9, scores: { semantic: s } });
    fs.writeFileSync(sgrep, `#!/bin/sh\necho '${JSON.stringify([hit('Manual.md', 0.99), hit('Short.md', 0.9)])}'\n`); fs.chmodSync(sgrep, 0o755);
    const cfg = { ...w.cfg, corpora: w.cfg.corpora.map(({ semantic: _s, ...c }) => c) }; const lib = createLibrarian({ config: cfg, env: { ...w.env, SGREP: sgrep, LIBRARIAN_SEM_DEPTH: '1' }, cwd: w.tmp });
    const r = await lib.search(Q, { k: 20, exclude: ['Manual.md'] }); expect(r.hits.find((h) => h.rel === 'Short.md')?.via).toContain('semantic'); expect(r.hits.some((h) => h.rel === 'Manual.md')).toBe(false);
  });
  it('a file read through its extracted text (CSV) is left out too; one with no passage yet is a name that matches nothing, a file left out is not in the count of document files', async () => {
    const row = (m: string) => `part,note\ngauge,torque wrench calibration interval zqpd ${m}\n`;
    const w = makeWorld({ shop: { 'new.csv': row('MARKNEW'), 'old.csv': row('MARKOLD') } }); worlds.push(w); w.cfg.corpora = w.cfg.corpora.map((c) => ({ ...c, extensions: ['.csv'] }));
    const lib = createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp }); await lib.refresh('shop');
    const r = await lib.search(Q, { lexical: true, exclude: ['old.csv'] }); expect(r.hits.map((h) => h.rel)).toEqual(['new.csv']); expect(r.excludedUnknown).toBeUndefined();
    fs.writeFileSync(path.join(w.dirs.shop!, 'later.csv'), row('MARKLATER'));
    expect((await lib.search(Q, { lexical: true })).notExtracted).toEqual([{ corpus: 'shop', pending: 1, total: 3 }]);
    const x = await lib.search(Q, { lexical: true, exclude: ['later.csv'] }); expect(x.notExtracted).toEqual([{ corpus: 'shop', pending: 1, total: 3 }]); expect(x.excludedUnknown).toEqual(['later.csv']);
    fs.writeFileSync(path.join(w.dirs.shop!, 'old.csv'), row('MARKOLD changed since it was read'));
    const y = await lib.search(Q, { lexical: true, exclude: ['old.csv'] }); expect(y.excludedUnknown).toEqual(['old.csv']); expect(y.notExtracted).toEqual([{ corpus: 'shop', pending: 2, total: 3 }]); expect(JSON.stringify(y.hits)).not.toContain('MARKOLD');   // (changed: no passage until it is read again)
    const z = await lib.search(Q, { lexical: true, exclude: ['new.csv'] }); expect(z.excludedUnknown).toBeUndefined(); expect(z.notExtracted).toEqual([{ corpus: 'shop', pending: 2, total: 2 }]);
  });
  it('the entity graph does not list, or draw from, a file left out', async () => {
    const doc = (n: string, mark: string) => `# ${n}\n\n## Scope\nThe gauge is checked to ISO 9001 and SOP-114 by the ${mark} crew, torque wrench calibration interval zqpd.\n`;
    const w = makeWorld({ shop: { 'keep.md': doc('Keep', 'day'), 'old.md': doc('Superseded', 'night') + '\n## Retired part\nThe torque wrench calibration interval zqpd used ISO 14001 (MARKOLD).\n', 'more.md': doc('More', 'late') } }, { graph: {} }); worlds.push(w);
    const lib = createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp }); await lib.refresh('shop');
    const before = await lib.search(Q, { lexical: true, k: 20 }); const after = await lib.search(Q, { lexical: true, k: 20, exclude: ['old.md'] });
    expect(JSON.stringify(before.graph)).toContain('14001'); expect(after.graph!.nodes.length).toBeGreaterThan(0); expect(JSON.stringify([after.graph, after.related])).not.toMatch(/old\.md|14001|Retired|Superseded/);
    // and its nodes, edges (with their weights) and related documents are those of the library without the file
    const r = makeWorld({ shop: { 'keep.md': doc('Keep', 'day'), 'more.md': doc('More', 'late') } }, { graph: {} }); worlds.push(r); const small = createLibrarian({ config: r.cfg, env: r.env, cwd: r.tmp }); await small.refresh('shop'); const want = await small.search(Q, { lexical: true, k: 20 });
    const lines = (x: SearchResult) => [x.graph!.nodes.map((n) => `${n.id} ${n.mentions}`).sort(), x.graph!.edges.map((e) => `${e.src} ${e.kind} ${e.dst} ${e.weight}`).sort(), x.related!.map((d) => `${d.id} ${d.shared}`).sort()];
    expect(lines(after)).toEqual(lines(want));
  });
});
