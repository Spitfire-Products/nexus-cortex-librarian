// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.8.1: a library of ONE or TWO passages answers a question whose content words are (mostly) in the passage. At retrieval level 1 the coverage floor weighs each word by its rarity in the library; with one passage every word it holds weighed 0.29 and every word it lacks 1.39, so a passage holding 3 of the 4 words of a question fell under the floor and the search returned `hits: []` (the same passage among 6 documents was returned).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bm25, tokenize } from '../src/bm25.js';
import type { Chunk } from '../src/chunk.js';
import { openLibrary } from '../src/library.js';
import { serve, type Served } from './http/fixture.js';

const mk = (id: string, text: string, heading = 'Notes'): Chunk => ({ id, file: id, heading, start: 1, end: 1, text });
const OTHERS = ['Visitors park in the south lot and sign in at reception.', 'The kitchen is cleaned each evening by the night staff.', 'Every laptop must be encrypted and locked when unattended.', 'Annual leave requests go to the line manager two weeks ahead.', 'Fire extinguishers are inspected yearly by the facilities team.'];
const Q = 'where do employees gather when the alarm sounds';   // content words: employees, gather, alarm, sounds
const ALL = 'Employees gather at the assembly point in the north car park when the alarm sounds.';
const THREE_OF_FOUR = 'Staff gather at the assembly point in the north car park when the alarm sounds.';

describe('Bm25 over a library of one or two passages', () => {
  it('a passage with all the words of the question is returned at any size', () => {
    for (const n of [1, 2, 3, 6]) { const r = new Bm25([mk('t', ALL), ...OTHERS.slice(0, n - 1).map((o, i) => mk('o' + i, o))], 1.2, 0.75, 0.5).search(Q); expect(r.map((x) => x.chunk.id), `N=${n}`).toEqual(['t']); expect(r[0]!.cover).toBe(1); }
  });
  it('a passage with 3 of the 4 words is returned at any size, with the same coverage as in a library of three (0.8.0 returned nothing for one passage)', () => {
    const cover: number[] = [];
    for (const n of [1, 2, 3, 6]) { const r = new Bm25([mk('t', THREE_OF_FOUR), ...OTHERS.slice(0, n - 1).map((o, i) => mk('o' + i, o))], 1.2, 0.75, 0.5).search(Q); expect(r.map((x) => x.chunk.id), `N=${n}`).toEqual(['t']); cover.push(r[0]!.cover); }
    expect(cover.slice(0, 3)).toEqual([0.586, 0.586, 0.586]);
  });
  it('a passage with too few of the words is still not returned (the floor is unchanged)', () => {
    for (const n of [1, 2, 3]) expect(new Bm25([mk('t', 'The alarm panel is in the lobby.'), ...OTHERS.slice(0, n - 1).map((o, i) => mk('o' + i, o))], 1.2, 0.75, 0.5).search(Q), `N=${n}`).toEqual([]);
    expect(new Bm25([mk('t', 'The alarm panel is in the lobby.')], 1.2, 0.75, 0.5).search('alarm')).toHaveLength(1);   // one word asked, one word found
  });
  it('scores and coverage of libraries of 3 passages or more are exactly what the BM25 formula gave (nothing pinned moved)', () => {
    const chunks = [mk('a', ALL), mk('b', OTHERS[0]!), mk('c', OTHERS[1]!), mk('d', 'The alarm test runs on Mondays and employees may gather early.'), mk('e', OTHERS[2]!), mk('f', OTHERS[3]!)];
    const N = chunks.length; const df = new Map<string, number>(); const tf = chunks.map((c) => { const m = new Map<string, number>(); for (const w of tokenize(c.heading + ' ' + c.heading + ' ' + c.text)) m.set(w, (m.get(w) ?? 0) + 1); for (const w of m.keys()) df.set(w, (df.get(w) ?? 0) + 1); return m; });
    const len = tf.map((m) => [...m.values()].reduce((a, b) => a + b, 0)); const avg = len.reduce((a, b) => a + b, 0) / N;
    const idf = (w: string): number => Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
    const terms = ['employees', 'gather', 'alarm', 'sounds'];
    const expected = chunks.map((c, i) => { let s = 0; let hit = 0; for (const t of terms) { const f = tf[i]!.get(t); if (!f) continue; hit += idf(t); s += idf(t) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * len[i]! / avg)); } return { id: c.id, s, cover: Math.round((hit / terms.reduce((a, t) => a + idf(t), 0)) * 1000) / 1000 }; }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    const got = new Bm25(chunks, 1.2, 0.75, 0.35).search(Q);
    expect(got.map((g) => g.chunk.id)).toEqual(expected.map((e) => e.id));
    got.forEach((g, i) => { expect(g.score).toBeCloseTo(expected[i]!.s, 9); expect(g.cover).toBe(expected[i]!.cover); });
  });
});

describe('a library of one document, through the library API and over HTTP', () => {
  let docs: string; let s: Served; let key: string;
  beforeAll(async () => {
    docs = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-solo-')));
    fs.writeFileSync(path.join(docs, 'evacuation.md'), `# Evacuation\n\n${THREE_OF_FOUR}\n`);
    s = await serve({ config: (c) => ({ ...c, corpora: [{ id: 'solo', title: 'Solo', paths: [docs], root: docs, extensions: ['.md'], semantic: false }] }) });
    key = s.key(['solo']);
  });
  afterAll(async () => { await s.stop(); if (docs.startsWith(fs.realpathSync(os.tmpdir()) + path.sep)) fs.rmSync(docs, { recursive: true, force: true }); });

  it('library.search returns the one passage (the command line is this call)', () => {
    const lib = openLibrary(s.world.cfg.corpora.length ? { ...s.world.cfg, corpora: [{ id: 'solo', title: 'Solo', paths: [docs], root: docs, extensions: ['.md'], semantic: false }] } : s.world.cfg, s.world.env);
    const hits = lib.search(Q, { corpus: 'solo' }); expect(hits.map((h) => h.rel)).toEqual(['evacuation.md']);
  });
  it('POST /v1/search returns the one passage', async () => {
    const r = await s.call('POST', '/v1/search', { key, body: { query: Q } });
    expect(r.status).toBe(200); expect(r.json.hits.map((h: { rel: string }) => h.rel)).toEqual(['evacuation.md']);
  });
});
