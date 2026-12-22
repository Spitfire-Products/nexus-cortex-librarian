// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.3: with a reranker and one result per document (`perDocument` / `dedupe`), part of the reranker's window holds the best passage of each of the first documents (`rerank.documentSlots`), the meaning-only
// candidates 0.13.1 would have sent keep their places, and a document the table rule protects shows its best passage after reranking. Invented notes, fake rerank and embedding servers on 127.0.0.1; every file is in
// a folder made with mkdtempSync under os.tmpdir().
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, type LibrarianConfig } from '../../src/config.js';
import { doctorReportAsync, formatDoctor } from '../../src/doctor.js';
import { embedIndex, resetNeuralHealth } from '../../src/neural.js';
import { openLibrary, type Library } from '../../src/library.js';
import { refineBy } from '../../src/perDocument.js';
import { formatRerank, rerankHits, rerankReport, resolveRerank } from '../../src/rerank.js';
import type { Hit } from '../../src/retrieve.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { resetCaches } from '../../src/store.js';
import { FakeEmbeddingServer } from '../embedding/fakeEmbeddingServer.js';
import { FakeRerankServer } from './fakeRerankServer.js';
import { KEY } from './fixture.js';

const Q = 'calibration interval for the pin gauge';
const section = (title: string, n: number, marker: string): string => `## ${title}\nThe calibration interval for the pin gauge. ${'Calibration interval pin gauge. '.repeat(n)}${marker}.\n\n`;
/** more documents than a small window, several with several passages */
const MANY: Record<string, string> = {
  'alpha.md': `# Alpha\n\n${section('A one', 12, 'a1a1')}${section('A two', 10, 'a2a2')}${section('A three', 8, 'a3a3')}`,
  'bravo.md': `# Bravo\n\n${section('B one', 6, 'b1b1')}${section('B two', 5, 'b2b2')}`,
  'charlie.md': `# Charlie\n\n${section('C one', 3, 'c1c1')}`,
  'delta.md': `# Delta\n\n${section('D one', 1, 'd1d1')}`,
};
const manual = (p: string): string => `# Manual ${p}\n\n${[12, 11, 10, 9, 8].map((n, i) => section(`${p} ${i}`, n, `${p}${p}0${i}`)).join('')}`;
/** three long manuals and one short sheet that stands behind all of their passages in the fused order */
const LONG: Record<string, string> = { 'one.md': manual('m'), 'two.md': manual('n'), 'three.md': manual('o'), 'sheet.md': '# Sheet\n\n## Note\nThe calibration interval of the pin gauge is written on the wall chart next to the door of the second store room, where everybody can read it without asking anybody. zzzz.\n' };

let scratch: string; const server = new FakeRerankServer(); const embedder = new FakeEmbeddingServer(); let marks: Record<string, number> = {};
const markOf = (text: string): string => /\b(\w{4})\.\s*$/.exec(text.trim())?.[1] ?? '';
beforeAll(async () => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-slots-')); await server.start(); await embedder.start(); });
afterAll(async () => { await server.stop(); await embedder.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { resetCaches(); resetNeuralHealth(); marks = {}; server.mode = 'ok'; server.shape = 'cohere'; server.reset(); server.scores = (_n, body) => (body['documents'] as string[]).map((d) => marks[markOf(d)] ?? 0.01); });

interface World { home: string; env: NodeJS.ProcessEnv; cfg(): LibrarianConfig; lib(): Library }
/** a library of `docs` with a cohere-compatible `rerank` block; `corpus` is laid over the library's entry, `top` over the whole file */
function world(docs: Record<string, string>, rerank: Record<string, unknown> | null = {}, corpus: Record<string, unknown> = {}, top: Record<string, unknown> = {}): World {
  const home = fs.mkdtempSync(path.join(scratch, 'home-')); const dir = path.join(home, 'handbook'); fs.mkdirSync(dir); fs.mkdirSync(path.join(home, '.cortex'));
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), text);
  const e = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep'), RERANK_KEY: KEY, FAKE_EMBED_KEY: KEY, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), ...(rerank === null ? {} : { rerank: { provider: 'cohere-compatible', baseUrl: server.baseUrl, model: 'fake-rr', apiKeyEnv: 'RERANK_KEY', blend: 1, keepFused: 0, ...rerank } }), corpora: [{ id: 'handbook', paths: [dir], semantic: false, everywhere: true, ...corpus }], ...top }));
  const cfg = () => loadConfig(e, home, null);
  return { home, env: e, cfg, lib: () => openLibrary(cfg(), e) };
}
const ids = (hits: readonly { rel: string; text: string }[]): string[] => hits.map((h) => `${h.rel.replace('.md', '')}:${markOf(h.text)}`);
const sent = (at = 0): string[] => (server.seen[at]!.body['documents'] as string[]).map(markOf);
const one = { pool: 30, refine: refineBy('document')! };

describe('document slots: the first part of the window is one passage per document', () => {
  it('a short sheet behind the long manuals is scored and can be first (0.13.2 never sent it and it was not in the three results)', async () => {
    marks = { zzzz: 0.99 }; for (const p of ['mm', 'nn', 'oo']) for (let i = 0; i < 5; i++) marks[`${p}0${i}`] = 0.1 + i / 100;
    const w = world(LONG, { topN: 8 }, {}, { wordDepth: 30 });   // (the word leg proposes 12 passages of a library by default)
    expect((await openLibrary({ ...w.cfg(), rerank: undefined }, w.env).searchAsync(Q, { k: 20 })).hits.map((h) => h.rel).indexOf('sheet.md')).toBeGreaterThan(8);   // (the premise: the sheet is past the window in the fused order)
    const r = await w.lib().searchAsync(Q, { k: 3, ...one });
    expect(server.requests).toBe(1); expect(sent()).toHaveLength(8); expect(sent()).toContain('zzzz');
    expect(r.hits[0]).toMatchObject({ rel: 'sheet.md', rerankScore: 0.99 }); expect(new Set(r.hits.map((h) => h.rel)).size).toBe(3);
    expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 8, perDocumentAfter: true, documentSlots: 4 });
  });
  it('the window: best passage of the first S documents, then the next passages in fused order, sent in fused order, none twice', async () => {
    const cases: Array<[number | 'half' | undefined, string[], number | undefined]> = [
      [0, ['a1a1', 'a2a2', 'a3a3', 'b1b1'], undefined],   // 0 = the window of 0.13.2
      [undefined, ['a1a1', 'a2a2', 'a3a3', 'b1b1'], 2], ['half', ['a1a1', 'a2a2', 'a3a3', 'b1b1'], 2],
      [3, ['a1a1', 'a2a2', 'b1b1', 'c1c1'], 3], [4, ['a1a1', 'b1b1', 'c1c1', 'd1d1'], 4],
    ];
    for (const [documentSlots, want, n] of cases) {
      server.reset(); const r = await world(MANY, { topN: 4, ...(documentSlots === undefined ? {} : { documentSlots }) }).lib().searchAsync(Q, { k: 10, ...one });
      expect(sent(), `slots ${documentSlots}`).toEqual(want); expect(r.rerank!.documentSlots, `slots ${documentSlots}`).toBe(n); expect('documentSlots' in r.rerank!).toBe(n !== undefined);
      expect(r.hits.map((h) => h.rel)).toEqual(['alpha.md', 'bravo.md', 'charlie.md', 'delta.md']);   // nothing is dropped: the unscored documents follow in fused order
    }
  });
  it('perDocument 2: a slot is still one passage (the best) of a document', async () => {
    const r = await world(MANY, { topN: 4, documentSlots: 4 }).lib().searchAsync(Q, { k: 20, pool: 60, refine: refineBy('none', 2)! });
    expect(sent()).toEqual(['a1a1', 'b1b1', 'c1c1', 'd1d1']); expect(ids(r.hits)).toEqual(['alpha:a1a1', 'bravo:b1b1', 'charlie:c1c1', 'delta:d1d1', 'alpha:a2a2', 'bravo:b2b2']);
  });
  it('with dedupe by stem, twin copies are one document and take one slot', async () => {
    const docs = { ...MANY, 'alpha.txt': `The calibration interval for the pin gauge. ${'Calibration interval pin gauge. '.repeat(9)}tttt.\n` };
    await world(docs, { topN: 3, documentSlots: 3 }).lib().searchAsync(Q, { k: 10, pool: 30, refine: refineBy('stem')! });
    expect(sent()).toEqual(['tttt', 'b1b1', 'c1c1']);   // (the text copy holds the best passage of `alpha`: no second place for `alpha.md`)
  });
  it('without one result per document, or without a reranker that answers, nothing changes', async () => {
    const w = world(MANY, { topN: 4, documentSlots: 4 }); const plain = await w.lib().searchAsync(Q, { k: 10 });
    expect(sent()).toEqual(['a1a1', 'a2a2', 'a3a3', 'b1b1']); expect(plain.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 4 });
    server.mode = 'status500'; const f = await w.lib().searchAsync(Q, { k: 10, ...one }); expect(f.rerank).toMatchObject({ state: 'failed', order: 'fused' }); expect(f.rerank).not.toHaveProperty('documentSlots');
    expect(f.hits).toEqual((await openLibrary({ ...w.cfg(), rerank: undefined }, w.env).searchAsync(Q, { k: 10, ...one })).hits);
  });
});

describe('the setting `rerank.documentSlots`', () => {
  const resolved = (rerank: Record<string, unknown>, corpora: Array<Record<string, unknown>> = []) => resolveRerank({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9', ...rerank } }, corpora as never, {});
  const slots = (r: ReturnType<typeof resolved>): number | undefined => (r.kind === 'on' ? r.s.documentSlots : undefined);
  it('the default is 4, never more than half of topN; "half" is half of topN; a number is from 0 to topN; anything else is reported and nothing is sent', () => {
    expect(slots(resolved({}))).toBe(4); expect(slots(resolved({ topN: 9 }))).toBe(4); expect(slots(resolved({ topN: 7 }))).toBe(3); expect(slots(resolved({ topN: 2 }))).toBe(1);
    expect(slots(resolved({ documentSlots: 'half' }))).toBe(12); expect(slots(resolved({ topN: 9, documentSlots: 'half' }))).toBe(4);
    expect(slots(resolved({ documentSlots: 0 }))).toBe(0); expect(slots(resolved({ documentSlots: 24 }))).toBe(24);
    expect(slots(resolveRerank({ corpora: [], rerank: { provider: 'local', model: 'm', modelDir: path.join(scratch, 'm') } }, [], {}))).toBe(4);
    for (const documentSlots of [-1, 1.5, 25, 'quarter', true]) expect(resolved({ documentSlots }), String(documentSlots)).toEqual({ kind: 'invalid', reason: 'documentSlots must be "half" or a whole number from 0 to topN (24 here)' });
  });
  it('a library may set its own; of the libraries a search reads the largest counts; a bad value names the library', () => {
    expect(slots(resolved({ documentSlots: 2 }, [{ id: 'a', rerank: { documentSlots: 7 } }]))).toBe(7);
    expect(slots(resolved({ documentSlots: 2 }, [{ id: 'a', rerank: { documentSlots: 0 } }]))).toBe(0);
    expect(slots(resolved({ documentSlots: 2 }, [{ id: 'a', rerank: { documentSlots: 0 } }, { id: 'b' }]))).toBe(2);
    expect(slots(resolved({}, [{ id: 'a', rerank: { documentSlots: 'half' } }, { id: 'b', rerank: { documentSlots: 20 } }]))).toBe(20);
    expect(resolved({}, [{ id: 'a', rerank: { documentSlots: 99 } }])).toEqual({ kind: 'invalid', reason: 'library "a": documentSlots must be "half" or a whole number from 0 to topN (24 here)' });
  });
  it('null, an object or a list in the top-level block of a configuration file is refused as on a library, with the same sentence (0.13.3 read it as unset)', async () => {
    for (const documentSlots of [null, {}, [], [3], { n: 3 }]) {
      const block = await world(MANY, { topN: 4, documentSlots }).lib().searchAsync(Q, { k: 10, ...one });
      const library = await world(MANY, { topN: 4 }, { rerank: { documentSlots } }).lib().searchAsync(Q, { k: 10, ...one });
      const say = 'documentSlots must be "half" or a whole number from 0 to topN (4 here)';
      expect(block.rerank, JSON.stringify(documentSlots)).toEqual({ state: 'failed', order: 'fused', reason: say });
      expect(library.rerank, JSON.stringify(documentSlots)).toEqual({ state: 'failed', order: 'fused', reason: `library "handbook": ${say}` });
    }
    expect(server.requests).toBe(0);
  });
  it('status names the value in force and where it comes from when a library sets a smaller one', () => {
    const line = (rerank: Record<string, unknown>, corpora: Array<Record<string, unknown>>): string => {
      const env = {} as NodeJS.ProcessEnv;
      return formatRerank(rerankReport({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9', ...rerank } }, corpora as never, env)).join('\n');
    };
    const lib = (id: string, documentSlots?: number) => ({ id, ...(documentSlots === undefined ? {} : { rerank: { documentSlots } }) });
    expect(line({}, [lib('m1'), lib('m3', 0)])).toContain('document slots 4 (the default; library m3: 0, and the largest counts)');
    expect(line({ documentSlots: 7 }, [lib('m1'), lib('m3', 0)])).toContain('document slots 7 (set by the rerank block; library m3: 0, and the largest counts)');
    expect(line({}, [lib('m1', 20), lib('m3', 0)])).toContain('document slots 20 (set by library m1: 20; library m3: 0, and the largest counts)');
    expect(line({ documentSlots: 12 }, [lib('m1', 1), lib('m3', 3)])).toContain('document slots 3 (set by library m3: 3; library m1: 1, and the largest counts)');   // (every library has its own: the block counts for none)
    expect(line({}, [lib('m1', 4), lib('m3', 4)])).toContain('document slots 4 (set by library m1: 4, library m3: 4)');
  });
  it('from the configuration file, per library, through a search', async () => {
    const w = world(MANY, { topN: 4, documentSlots: 0 }, { rerank: { documentSlots: 3 } }); const r = await w.lib().searchAsync(Q, { k: 10, ...one });
    expect(sent()).toEqual(['a1a1', 'a2a2', 'b1b1', 'c1c1']); expect(r.rerank!.documentSlots).toBe(3);
  });
  it('status and doctor show it when it is set, in the block or by a library; unset, their output is what it was', async () => {
    const w = world(MANY); const s = libraryStatus(w.home, { env: w.env, builtinDir: null }, w.cfg()); expect(s.rerank).not.toHaveProperty('documentSlots'); expect(formatStatus(s)).not.toContain('document slots');
    const set = world(MANY, { documentSlots: 'half' }); const t = libraryStatus(set.home, { env: set.env, builtinDir: null }, set.cfg()); expect(t.rerank).toMatchObject({ documentSlots: 12 }); expect(t.rerank).not.toHaveProperty('libraryDocumentSlots');
    expect(formatStatus(t)).toContain('(top 24 passages of at most 2000 characters, blend 1, first 0 of the fused order always kept, document slots 12)');
    const own = world(MANY, {}, { rerank: { documentSlots: 20 } }); const d = await doctorReportAsync(own.cfg(), { env: own.env, cwd: own.home }); expect(d.rerank).toMatchObject({ state: 'ok', documentSlots: 20, libraryDocumentSlots: { handbook: 20 } });
    expect(formatDoctor(d)).toContain('document slots 20 (set by library handbook: 20)');
  });
});

describe('meaning-only candidates keep the places 0.13.1 gave them', () => {
  const hit = (rel: string, line: number, score: number): Hit => ({ n: 0, corpus: 'c', file: `/l/${rel}`, rel, heading: '', start: line, end: line, text: `${rel.slice(0, 1)}${String(line).padStart(3, '0')}.`, score, via: ['semantic'], cover: 0 });
  /** ten passages of a long manual, then two other documents: what the search admitted, best first */
  const LIST = [...Array.from({ length: 10 }, (_, i) => hit('long.md', i, 0.05 - i / 1000)), hit('exact.md', 0, 0.02), hit('bravo.md', 0, 0.01)];
  const EXTRA = [hit('meaning.md', 0, 0.009), hit('charlie.md', 0, 0.008)];
  const SCORES: Record<string, number> = { e000: 0.05, b000: 0.3, m000: 0.99, c000: 0.2 }; for (let i = 0; i < 10; i++) SCORES[`l00${i}`] = 0.1 + i / 100;
  const refine = refineBy('document')!;
  const run = async (documentSlots: number | undefined, list = LIST, extra = EXTRA, topN = 8) => {
    let docs: string[] = [];
    const fetchFn = (async (_u: unknown, init: { body: string }) => { docs = (JSON.parse(init.body) as { texts: string[] }).texts.map((t) => t.replace('.', '')); return new Response(JSON.stringify(docs.map((d, index) => ({ index, score: SCORES[d] ?? 0.01 }))), { status: 200 }); }) as unknown as typeof fetch;
    const r = await rerankHits(resolveRerank({ corpora: [], rerank: { provider: 'tei', baseUrl: 'http://127.0.0.1:9', blend: 1, topN, ...(documentSlots === undefined ? {} : { documentSlots }) } }, [], {}), 'q', refine(list), 10, { env: {}, fetchFn, extra, perDocument: { candidates: list, reduce: refine } });
    return { r, docs };
  };
  it('a full window no longer leaves them out: the five documents of 0.13.1 are back (0.13.2 gave three)', async () => {
    const { r, docs } = await run(undefined);
    expect(docs).toEqual(['l000', 'l001', 'l002', 'l003', 'e000', 'b000', 'm000', 'c000']);
    expect(r.hits.map((h) => h.rel)).toEqual(['meaning.md', 'bravo.md', 'charlie.md', 'long.md', 'exact.md']); expect(r.hits.filter((h) => h.admittedBy === 'rerank').map((h) => h.rel)).toEqual(['meaning.md', 'charlie.md']);
  });
  it('documentSlots 0 is the window of 0.13.2: they are not sent, and an unsent one is not shown', async () => {
    const { r, docs } = await run(0); expect(docs).toEqual(['l000', 'l001', 'l002', 'l003', 'l004', 'l005', 'l006', 'l007']); expect(r.hits.map((h) => h.rel)).toEqual(['long.md', 'exact.md', 'bravo.md']);
  });
  it('their places are at most as many as the document slots; the rest of the window stays with the fused order', async () => {
    const more = Array.from({ length: 5 }, (_, i) => hit(`x${i}.md`, 0, 0.009 - i / 10000));
    const { docs } = await run(2, LIST, more); expect(docs).toEqual(['l000', 'l001', 'l002', 'l003', 'l004', 'e000', 'x000', 'x000']);
  });
  it('a candidate 0.13.1 would not have sent either (the per-document list alone fills the window) is not sent and not shown', async () => {
    const list = Array.from({ length: 8 }, (_, i) => hit(`${'abcdefgh'[i]}.md`, i, 0.05 - i / 1000));
    const { r, docs } = await run(8, list); expect(docs).toHaveLength(8); expect(docs).not.toContain('m000'); expect(r.hits.map((h) => h.rel)).not.toContain('meaning.md'); expect(r.hits).toHaveLength(8);
  });
  it('through a library with a neural leg: a note found by meaning only is scored and let in', async () => {
    const docs = { 'long.md': `# Long\n\n${[12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n, i) => section(`L ${i}`, n, `l00${i}`)).join('')}`, 'bravo.md': MANY['bravo.md']!, 'charlie.md': MANY['charlie.md']!, 'rota.md': '# Rota\n\n## Cover\nPeregrine cycling schedule yard. mmmm.\n' };
    marks = { mmmm: 0.99, b1b1: 0.5, b2b2: 0.4, c1c1: 0.3 }; for (let i = 0; i < 10; i++) marks[`l00${i}`] = 0.1 + i / 100;
    const w = world(docs, { topN: 8 }, { semantic: true }, { embedding: { baseUrl: embedder.baseUrl, model: 'fake-a', apiKeyEnv: 'FAKE_EMBED_KEY', semanticMin: 0.99 } });
    const built = await embedIndex(w.cfg().corpora[0]!, w.cfg(), path.join(w.home, 'store'), w.env, { sleep: async () => undefined }); expect(built.exitCode, built.lines.join('\n')).toBe(0);
    const r = await w.lib().searchAsync(Q, { k: 10, ...one });
    expect(sent()).toContain('mmmm'); expect(r.hits[0]).toMatchObject({ rel: 'rota.md', admittedBy: 'rerank' });
  });
});

describe('keepFused with more than one passage of a document', () => {
  const KF: Record<string, string> = {
    'alpha.md': `# Alpha\n\n${section('xray', 10, 'xxxx')}${section('yankee', 1, 'yyyy')}`,
    'bravo.md': `# Bravo\n\n${section('B', 6, 'bbbb')}`, 'charlie.md': `# Charlie\n\n${section('C', 5, 'cccc')}`, 'echo.md': `# Echo\n\n${section('E', 4, 'eeee')}`, 'delta.md': `# Delta\n\n${section('D', 3, 'dddd')}`,
  };
  const two = { pool: 40, refine: refineBy('none', 2)! };
  it('the protected document shows its best passage after reranking, not the passage that was first in the fused order', async () => {
    marks = { xxxx: 0.01, yyyy: 0.1, bbbb: 0.5, cccc: 0.4, eeee: 0.6, dddd: 0.3 };
    expect(ids((await world(KF, { keepFused: 1 }).lib().searchAsync(Q, { k: 2, ...two })).hits)).toEqual(['echo:eeee', 'alpha:yyyy']);
    expect(ids((await world(KF, { keepFused: 3 }).lib().searchAsync(Q, { k: 4, ...two })).hits)).toEqual(['echo:eeee', 'bravo:bbbb', 'charlie:cccc', 'alpha:yyyy']);
    // room for both: both are there, in the reranked order
    expect(ids((await world(KF, { keepFused: 3 }).lib().searchAsync(Q, { k: 6, ...two })).hits)).toEqual(['echo:eeee', 'bravo:bbbb', 'charlie:cccc', 'delta:dddd', 'alpha:yyyy', 'alpha:xxxx']);
  });
});
