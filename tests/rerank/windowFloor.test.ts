// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.4: the reranker's window of a one-result-per-document search. 0.13.3 counted the candidates UNDER the similarity floor as documents of their own, so with an `embedding` block and a reranker they could fill most of
// the window and the passage that answers the question was never scored. Now only the documents of the LISTED passages get a place, a candidate under the floor gets what the list leaves (and a small reserve when it
// leaves nothing), and a place is taken from the fused order only for a document that would have none. Invented text; a fake embedding and rerank server on 127.0.0.1; every file is in a folder made with mkdtempSync.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, type LibrarianConfig } from '../../src/config.js';
import { embedIndex, resetNeuralHealth } from '../../src/neural.js';
import { openLibrary } from '../../src/library.js';
import { poolFor, refineBy, type DedupeMode } from '../../src/perDocument.js';
import { rerankHits, resolveRerank } from '../../src/rerank.js';
import type { Hit } from '../../src/retrieve.js';
import { resetCaches } from '../../src/store.js';

/** what the search handed to the reranking step: the passages of the list (before the per-document step) and the candidates under the floor */
const handed = vi.hoisted(() => ({ list: [] as Hit[], extra: [] as Hit[] }));
vi.mock('../../src/rerank.js', async (original) => {
  const real = await original<typeof import('../../src/rerank.js')>();
  return { ...real, rerankHits: (...a: Parameters<typeof real.rerankHits>) => { handed.list = a[4].perDocument?.candidates ?? a[2]; handed.extra = a[4].extra ?? []; return real.rerankHits(...a); } };
});

// ---- a fake endpoint: embeddings are a hashed bag of words (two words are synonyms), a passage's rerank score is the two digits of a marker "zzNN" in it ----------------------------------------
const SYN: Record<string, string> = { peregrine: 'kestrel', cycling: 'rotation' };
function vec(text: string): number[] {
  const v = new Array<number>(64).fill(0);
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) { const h = crypto.createHash('sha1').update(SYN[w] ?? w).digest(); v[h.readUInt32BE(0) % 64]! += h[4]! & 1 ? 1 : -1; }
  v[0]! += 0.05; const m = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1; return v.map((x) => x / m);
}
const rrScore = (t: string): number => { const m = /zz(\d\d)/.exec(t); return m ? Number(m[1]) / 100 : 0.05; };
let sentDocs: string[][] = []; let server: http.Server; let base = ''; let scratch = '';
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-floor-'));
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { input?: string[]; documents?: string[] };
      const send = (o: unknown): void => { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o)); };
      if ((req.url ?? '').endsWith('/embeddings')) { send({ object: 'list', data: (body.input ?? []).map((t, index) => ({ object: 'embedding', index, embedding: vec(t) })) }); return; }
      sentDocs.push(body.documents!); send({ results: body.documents!.map((t, index) => ({ index, relevance_score: rrScore(t) })) });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
});
afterAll(async () => { server.closeAllConnections?.(); await new Promise<void>((r) => server.close(() => r())); fs.rmSync(scratch, { recursive: true, force: true }); });

// ---- the libraries --------------------------------------------------------------------------------------------------------------------------------------------------------------------------
type Lib = Record<string, string>;
const times = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const two = (i: number): string => String(i).padStart(2, '0');
const sec = (name: string, n: number, mark: string): string => `## Section ${name}\n\n${'kestrel rotation. '.repeat(n)}Marker ${mark}. ${times(12).map((i) => `note${name}${i} detail about the yard`).join(' ')}.\n\n`;
const noise = (n: number): Lib => Object.fromEntries(times(n).map((i) => [`noise${two(i)}.md`, `# Noise ${i}\n\nUnrelated text number ${i} about lunch menus and parking.\n`]));
const doc = (title: string, ...sections: string[]): string => `# ${title}\n\n${sections.join('')}`;
/** a manual of 10 sections that match the words; the answer (m08) has the fewest of them and the reranker's highest score */
const ANSWERING: Lib = { 'manual.md': doc('Manual', ...times(10).map((i) => sec(`m${two(i)}`, i === 8 ? 2 : 10 - i, i === 8 ? 'zz99' : 'zz10'))), ...noise(30) };
const sheet = (name: string, mark: string): Lib => ({ [`${name}.md`]: `# ${name}\n\n## Section ${name}\n\n${'kestrel rotation. '.repeat(12)}Marker ${mark}.\n`, ...noise(30) });
/** three libraries with a long manual each; the third also has a short sheet the reranker rates highest */
const threeLong = (): Record<string, Lib> => Object.fromEntries(['m1', 'm2', 'm3'].map((id) => [id, { [`${id}-manual.md`]: doc(`Manual ${id}`, ...times(10).map((i) => sec(`${id}s${two(i)}`, 6, `zz${10 + i}`))), ...noise(14), ...(id === 'm3' ? { 'target.md': doc('Target sheet', sec('target', 1, 'zz99')) } : {}) }]));
/** a passage found by meaning only, a long manual, two short notes and one with the words many times (topN 8) */
const ADMIT: Lib = {
  'longmanual.md': doc('Long manual', ...times(10).map((i) => sec(`e${two(i)}`, 6, `zz${10 + i}`))), 'meaningonly.md': '# Sheet\n\n## Section sheet\n\nThe peregrine cycling schedule for the yard. Marker zz99.\n',
  'bravo.md': doc('bravo', sec('bravo', 5, 'zz30')), 'charlie.md': doc('charlie', sec('charlie', 4, 'zz20')), 'exact.md': `# Exact\n\n## Section exact\n\n${'kestrel rotation '.repeat(60)}\nMarker zz05.\n`, ...noise(14),
};
/** a question none of whose words stands in any file: only meaning finds anything */
const BY_MEANING: Lib = { 'one.md': doc('One', ...times(20).map((i) => sec(`o${two(i)}`, 6, `zz${10 + i}`))), ...Object.fromEntries(times(5).map((i) => [`side${i}.md`, doc(`Side ${i}`, sec(`side${i}`, 3, 'zz70'))])), ...noise(40) };
/** a long manual whose answering passage stands late in the fused order, and short documents behind it */
const deep = (shorts: number): Lib => ({ 'manual.md': doc('Manual', ...times(17).map((i) => sec(`m${two(i)}`, 9, 'zz10')), sec('answer', 5, 'zz99'), sec('tail', 5, 'zz11')), ...Object.fromEntries(times(shorts).map((i) => [`short${two(i)}.md`, doc(`Short ${i}`, sec(`s${two(i)}`, 2, 'zz40'))])), ...noise(60) });

interface World { cfg: LibrarianConfig; env: NodeJS.ProcessEnv }
/** the libraries `libs` with a reranker (blend 1), with the neural leg unless `embedding` is false; the passages are embedded before it is returned */
async function world(libs: Record<string, Lib>, o: { rerank?: Record<string, unknown>; embedding?: Record<string, unknown> | false; top?: Record<string, unknown> } = {}): Promise<World> {
  const home = fs.mkdtempSync(path.join(scratch, 'home-')); fs.mkdirSync(path.join(home, '.cortex'));
  const corpora = Object.entries(libs).map(([id, files]) => { const dir = path.join(home, id); fs.mkdirSync(dir); for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text); return { id, paths: [dir], everywhere: true }; });
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep'), K: 'k'.repeat(16), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  const embedding = o.embedding === false ? {} : { embedding: { provider: 'openai-compatible', baseUrl: base, model: 'fake-embed', apiKeyEnv: 'K', batch: 16, ...(o.embedding ?? {}) } };
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), corpora, ...embedding, rerank: { provider: 'cohere-compatible', baseUrl: base, model: 'fake-rr', apiKeyEnv: 'K', topN: 24, blend: 1, timeoutMs: 20000, ...(o.rerank ?? {}) }, ...(o.top ?? {}) }));
  const cfg = loadConfig(env, home, null); if (!o.rerank || !('documentSlots' in o.rerank)) expect(cfg.rerank).not.toHaveProperty('documentSlots');
  if (o.embedding !== false) for (const c of cfg.corpora) { const built = await embedIndex(c, cfg, path.join(home, 'store'), env, { sleep: async () => undefined }); expect(built.exitCode, built.lines.join('\n')).toBe(0); }
  return { cfg, env };
}
const nameOf = (text: string): string => /Section (\S+)/.exec(text)?.[1] ?? 'noise';
const passageOf = (h: Hit): string => nameOf(`${h.heading}\n${h.text}`);
/** one search, as `search -k 3 --per-document 1` of the command line makes it, and what went to the reranker: the passages of the LIST that took their place by the fused order (the first ones of the list), those that
 *  took one for their document (further down the list than the fused order alone would have sent), and the candidates under the floor */
async function search(wd: World, q: string, k = 3, mode: DedupeMode = 'none', perDocument: number | undefined = 1) {
  resetCaches(); resetNeuralHealth(); sentDocs = [];
  const refine = refineBy(mode, perDocument);
  const r = await openLibrary(wd.cfg, wd.env).searchAsync(q, { k, ...(refine ? { pool: poolFor(k, perDocument), refine } : {}) });
  expect(sentDocs).toHaveLength(1); const sent = sentDocs[0]!.map(nameOf);
  const textsOf = (hits: Hit[]): string[] => hits.map((h) => (h.heading ? `${h.heading}\n${h.text}` : h.text));
  const list = textsOf(handed.list); const fromList = sentDocs[0]!.filter((t) => list.includes(t)); const inOrder = new Set(list.slice(0, fromList.length));
  const places = { window: sent.length, byFusedOrder: fromList.filter((t) => inOrder.has(t)).length, byCoverage: fromList.filter((t) => !inOrder.has(t)).length, underFloor: sent.length - fromList.length };
  return { sent, places, listed: handed.list.map(passageOf), hits: r.hits, rels: r.hits.map((h) => h.rel), rerank: r.rerank! };
}

// (no test below sets `documentSlots` unless it says so: they run at the default, 4)
describe('candidates under the similarity floor do not count as documents', () => {
  const variants: Array<[number, DedupeMode, number | undefined]> = [[3, 'none', 1], [6, 'none', 1], [6, 'none', 2], [6, 'stem', undefined]];
  it('"kestrel rotation", two libraries: the answering passage is scored and first (0.13.3 sent 1 passage of the manual and 22 other candidates)', async () => {
    const w = await world({ a: ANSWERING, b: sheet('bsheet', 'zz30') });
    for (const [k, mode, n] of variants) {
      const r = await search(w, 'kestrel rotation', k, mode, n);
      expect(r.places, `-k ${k} ${mode} ${n}`).toEqual({ window: 24, byFusedOrder: 11, byCoverage: 0, underFloor: 13 });
      expect(r.sent).toContain('m08'); expect(r.hits[0]).toMatchObject({ rel: 'manual.md', rerankScore: 0.99 }); expect(r.rels).toContain('bsheet.md');
    }
  }, 60_000);
  it('the same with three libraries: the answering passage first, both sheets among the three', async () => {
    const w = await world({ a: ANSWERING, b: sheet('bsheet', 'zz30'), c: sheet('csheet', 'zz20') });
    for (const [k, mode, n] of variants) {
      const r = await search(w, 'kestrel rotation', k, mode, n);
      expect(r.places, `-k ${k} ${mode} ${n}`).toEqual({ window: 24, byFusedOrder: 12, byCoverage: 0, underFloor: 12 });
      expect(r.hits[0]).toMatchObject({ rel: 'manual.md', rerankScore: 0.99 }); expect(r.rels.slice(0, 3)).toEqual(expect.arrayContaining(['bsheet.md', 'csheet.md']));
    }
  }, 60_000);
  it('a question found by meaning only: two admitted passages are on top again (0.13.3 sent 1 listed passage, so none could be admitted)', async () => {
    const w = await world({ nw: BY_MEANING }, { embedding: { depth: 100 }, top: { wordDepth: 40, fusedDepth: 60 } });
    const r = await search(w, 'peregrine cycling');
    expect(r.places).toEqual({ window: 24, byFusedOrder: 20, byCoverage: 0, underFloor: 4 });
    expect(r.rels).toEqual(['side0.md', 'side1.md', 'one.md']); expect(r.hits.filter((h) => h.admittedBy === 'rerank').map((h) => h.rel)).toEqual(['side0.md', 'side1.md']);
  }, 60_000);
});

describe('what 0.13.3 was made for stays', () => {
  it('three libraries of long manuals and a short sheet: the sheet is in the top 3 (without and with the neural leg)', async () => {
    for (const embedding of [false, {}] as const) {
      const r = await search(await world(threeLong(), { embedding }), 'kestrel rotation');
      expect(r.places, JSON.stringify(embedding)).toEqual({ window: 24, byFusedOrder: 23, byCoverage: 1, underFloor: 0 }); expect(r.hits[0]).toMatchObject({ rel: 'target.md', rerankScore: 0.99 });
    }
  }, 60_000);
  it('the admit case (topN 8, floor 0.97): five documents, the meaning-only sheet first, though the list alone fills the window', async () => {
    const w = await world({ ex2: ADMIT }, { rerank: { topN: 8 }, embedding: { semanticMin: 0.97 } });
    const r = await search(w, 'kestrel rotation', 6);
    expect(r.listed.length).toBeGreaterThan(8); expect(r.places).toEqual({ window: 8, byFusedOrder: 3, byCoverage: 1, underFloor: 4 });
    expect([...r.rels].sort()).toEqual(['bravo.md', 'charlie.md', 'exact.md', 'longmanual.md', 'meaningonly.md']); expect(r.hits[0]).toMatchObject({ rel: 'meaningonly.md', admittedBy: 'rerank' });
  }, 60_000);
});

describe('the price of coverage: an answering passage late in the fused order', () => {
  const deepWorld = (shorts: number, rerank: Record<string, unknown> = {}) => world({ deep: deep(shorts) }, { embedding: false, rerank, top: { wordDepth: 80, fusedDepth: 80 } });
  it('20 short documents at the default: every document that would get a place already has one, the answer is scored and first', async () => {
    const r = await search(await deepWorld(20), 'kestrel rotation');
    expect(r.places).toEqual({ window: 24, byFusedOrder: 24, byCoverage: 0, underFloor: 0 }); expect(r.sent).toContain('answer'); expect(r.hits[0]).toMatchObject({ rel: 'manual.md', rerankScore: 0.99 });
  }, 60_000);
  it('the same with documentSlots "half" (the default of 0.13.3): six places go to documents that had none, and the answer\'s is one of those given up', async () => {
    const r = await search(await deepWorld(20, { documentSlots: 'half' }), 'kestrel rotation');
    expect(r.places).toEqual({ window: 24, byFusedOrder: 18, byCoverage: 6, underFloor: 0 }); expect(r.listed.indexOf('answer')).toBe(17); expect(r.sent).not.toContain('answer'); expect(r.sent).not.toContain('tail');
  }, 60_000);
});

describe('which places are given up', () => {
  const hit = (rel: string, line: number, score: number, name = `${rel.slice(0, -3)}${line}`): Hit => ({ n: 0, corpus: 'c', file: `/l/${rel}`, rel, heading: '', start: line, end: line, text: name, score, via: ['semantic'], cover: 0 });
  /** the passages `names` of each document, listed in this order */
  const listOf = (...docs: Array<[string, number]>): Hit[] => docs.flatMap(([name, n]) => times(n).map((i) => hit(`${name}.md`, i, 0))).map((h, i) => ({ ...h, score: 0.5 - i / 1000 }));
  const under = (n: number): Hit[] => times(n).map((i) => hit(`u${i}.md`, 0, 0.001 - i / 100000));
  const run = async (list: Hit[], extra: Hit[], o: { topN: number; documentSlots?: number; perDocument?: number }) => {
    let docs: string[] = [];
    const fetchFn = (async (_u: unknown, init: { body: string }) => { docs = (JSON.parse(init.body) as { texts: string[] }).texts; return new Response(JSON.stringify(docs.map((_d, index) => ({ index, score: 0.1 }))), { status: 200 }); }) as unknown as typeof fetch;
    const reduce = refineBy('document', o.perDocument)!;
    const r = await rerankHits(resolveRerank({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9', blend: 1, topN: o.topN, ...(o.documentSlots === undefined ? {} : { documentSlots: o.documentSlots }) } }, [], {}), 'q', reduce(list), 10, { env: {}, fetchFn, extra, perDocument: { candidates: list, reduce } });
    return { r, docs };
  };
  it('the lowest passage of the document with the most passages in the window, not simply the lowest passage', async () => {
    const list = listOf(['a', 6], ['b', 2], ['c', 1]);
    expect((await run(list, [], { topN: 8, documentSlots: 3 })).docs).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'b0', 'b1', 'c0']);
  });
  it('of two documents with the most passages, the one whose passage ranks lowest in the fused order gives way', async () => {
    expect((await run(listOf(['a', 3], ['b', 3], ['c', 1]), [], { topN: 6, documentSlots: 3 })).docs).toEqual(['a0', 'a1', 'a2', 'b0', 'b1', 'c0']);
    expect((await run(listOf(['a', 3], ['b', 3], ['c', 1], ['d', 1]), [], { topN: 6, documentSlots: 4 })).docs).toEqual(['a0', 'a1', 'b0', 'b1', 'c0', 'd0']);
  });
  it('a candidate under the floor is never a document for a place: with the list filling the window it gets the reserve, at most 4 and at most documentSlots', async () => {
    const list = listOf(['a', 30]);
    for (const [documentSlots, reserved] of [[undefined, 4], [24, 4], [3, 3], [1, 1], [0, 0]] as const) {
      const { docs, r } = await run(list, under(30), { topN: 24, ...(documentSlots === undefined ? {} : { documentSlots }) });
      expect(docs, String(documentSlots)).toEqual([...times(24 - reserved).map((i) => `a${i}`), ...times(reserved).map((i) => `u${i}0`)]);
      expect(r.info.documentSlots).toBe(documentSlots === 0 ? undefined : 1);
    }
  });
  it('the candidates get what the list leaves, and never fewer than min(documentSlots, 4): no step between a list that fills the window and one that almost does', async () => {
    const counts = async (documentSlots: number | undefined): Promise<number[]> => Promise.all([30, 24, 23, 22, 21, 20, 19, 12].map(async (n) => (await run(listOf(['a', n]), under(30), { topN: 24, ...(documentSlots === undefined ? {} : { documentSlots }) })).docs.filter((d) => d.startsWith('u')).length));
    expect(await counts(undefined)).toEqual([4, 4, 4, 4, 4, 4, 5, 12]); expect(await counts(2)).toEqual([2, 2, 2, 2, 3, 4, 5, 12]); expect(await counts(0)).toEqual([0, 0, 1, 2, 3, 4, 5, 12]);
  });
  it('a list shorter than the window leaves the candidates what it leaves, however many that is', async () => {
    expect((await run(listOf(['a', 10], ['b', 2]), under(30), { topN: 24 })).docs.filter((d) => d.startsWith('u'))).toHaveLength(12);
    expect((await run(listOf(['a', 2]), under(30), { topN: 24, documentSlots: 2 })).docs).toHaveLength(24);
  });
  it('no reserve that could not admit anything: at least 3 places of the window stay with the list', async () => {
    expect((await run(listOf(['a', 9]), under(9), { topN: 5, documentSlots: 5 })).docs).toEqual(['a0', 'a1', 'a2', 'u00', 'u10']);
    expect((await run(listOf(['a', 9]), under(9), { topN: 3, documentSlots: 3 })).docs).toEqual(['a0', 'a1', 'a2']);
  });
});
