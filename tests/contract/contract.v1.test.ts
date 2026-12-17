// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THIS FILE FREEZES CONTRACT v1 OF THE PROGRAMMATIC API (createLibrarian). The golden JSON in tests/contract/golden/v1/ holds every shape the contract names (list, search, search with page marks, search with dedupe, answer, open,
// refresh, doctor, doctor with an sgrep path, error), written from the API over a synthetic setup. Each shape is compared key by key: ADDING a key is allowed within v1 (the test ignores it); REMOVING a key, RENAMING it or giving
// it another type fails the test. A failure here is a breaking change: either undo it, or raise CONTRACT_VERSION and announce it in the README ("Programmatic API (contract v1)"). A change that only adds a key is recorded with
// `node tests/contract/regenerate.mjs` (read the diff of the golden files before committing it).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTRACT_VERSION, createLibrarian, LibrarianError, type LibrarianErrorCode } from '../../src/index.js';
import { Q, type World } from '../api/world.js';
import { captureContract, SHAPES, type ShapeName } from './capture.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'golden', 'v1');
const golden = (n: ShapeName): unknown => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'));

/** What is wrong with `actual` compared with `golden`: a key of the golden missing, or a value of another JSON type. Keys only in `actual` are fine. Arrays: not empty when the golden's is not, and the elements the golden has are compared one by one. */
export function shapeProblems(g: unknown, a: unknown, at = '$'): string[] {
  const kind = (x: unknown): string => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
  if (kind(g) !== kind(a)) return [`${at}: was ${kind(g)}, is ${kind(a)}`];
  if (Array.isArray(g)) { const b = a as unknown[]; const out: string[] = []; if (g.length && !b.length) return [`${at}: was a list with elements, is empty`]; for (let i = 0; i < Math.min(g.length, b.length); i++) out.push(...shapeProblems(g[i], b[i], `${at}[${i}]`)); return out; }
  if (g && typeof g === 'object') { const o = a as Record<string, unknown>; return Object.keys(g as object).flatMap((k) => (k in o ? shapeProblems((g as Record<string, unknown>)[k], o[k], `${at}.${k}`) : [`${at}.${k}: missing`])); }
  return [];
}

let live: Record<ShapeName, unknown>; let world: World;
beforeAll(async () => { const c = await captureContract(); live = c.shapes; world = c.world; }, 120000);
afterAll(() => world.cleanup());

describe('contract v1: every golden shape is still there', () => {
  it('the version is 1 and every shape has a golden file', () => { expect(CONTRACT_VERSION).toBe(1); for (const n of SHAPES) expect(fs.existsSync(path.join(dir, `${n}.json`)), n).toBe(true); expect(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()).toEqual(SHAPES.map((n) => `${n}.json`).sort()); });
  for (const name of SHAPES) it(`${name}: no key removed, renamed or retyped`, () => { expect(shapeProblems(golden(name), live[name], name)).toEqual([]); });
  it('the golden files hold no machine path and no private name', () => {
    for (const n of SHAPES) { const t = fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'); expect(t, n).not.toMatch(/\/home\/|\/Users\/|\/root\/|C:\\\\|@[a-z0-9-]+\.[a-z]{2,}/i); }
  });
});

describe('the checker itself (a golden that cannot fail guards nothing)', () => {
  const g = { a: 1, hits: [{ n: 1, via: ['bm25'], loc: { src: 'x' } }], note: null };
  it('lets a key be ADDED, at any depth', () => { expect(shapeProblems(g, { a: 2, extra: true, hits: [{ n: 9, via: ['semantic', 'bm25'], loc: { src: 'y', page: 3 }, docKey: 'k' }, { n: 2 }], note: null })).toEqual([]); });
  it('fails on a removed key, a renamed key, a retyped value, a list that became empty, and null that became a value', () => {
    expect(shapeProblems(g, { hits: [{ n: 1, via: ['bm25'], loc: { src: 'x' } }], note: null })).toEqual(['$.a: missing']);
    expect(shapeProblems(g, { a: 1, hits: [{ rank: 1, via: ['bm25'], loc: { src: 'x' } }], note: null })).toEqual(['$.hits[0].n: missing']);
    expect(shapeProblems(g, { a: '1', hits: [{ n: 1, via: ['bm25'], loc: { src: 'x' } }], note: null })).toEqual(['$.a: was number, is string']);
    expect(shapeProblems(g, { a: 1, hits: [], note: null })).toEqual(['$.hits: was a list with elements, is empty']);
    expect(shapeProblems(g, { a: 1, hits: [{ n: 1, via: ['bm25'], loc: { src: 'x' } }], note: 'x' })).toEqual(['$.note: was null, is string']);
    expect(shapeProblems(g, { a: 1, hits: [{ n: 1, via: 'bm25', loc: { src: 'x' } }], note: null })).toEqual(['$.hits[0].via: was array, is string']);
    expect(shapeProblems(g, { a: 1, hits: [{ n: 1, via: ['bm25'], loc: null }], note: null })).toEqual(['$.hits[0].loc: was object, is null']);
  });
  it('catches the damage on the real goldens: drop docKey from every live hit, retype loc.page', () => {
    const s = JSON.parse(JSON.stringify(live['search'])) as { hits: Array<Record<string, unknown>> }; for (const h of s.hits) delete h['docKey'];
    expect(shapeProblems(golden('search'), s, 'search')).toContain('search.hits[0].docKey: missing');
    const p = JSON.parse(JSON.stringify(live['searchPaged'])) as { hits: Array<{ loc: { page: unknown } }> }; p.hits[0]!.loc.page = '1'; expect(shapeProblems(golden('searchPaged'), p, 'searchPaged')).toEqual(['searchPaged.hits[0].loc.page: was number, is string']);
  });
});

describe('contract v1: the names a caller depends on', () => {
  it('the Librarian has list, search, answer, open, refresh and doctor', () => { const l = createLibrarian({ config: { corpora: [] } }); for (const m of ['list', 'search', 'answer', 'open', 'refresh', 'doctor']) expect(typeof (l as unknown as Record<string, unknown>)[m], m).toBe('function'); });
  it('a hit has these keys (and loc / cite / open / alsoIn when they apply)', () => {
    const hit = (live['search'] as { hits: Array<Record<string, unknown>> }).hits[0]!; for (const k of ['n', 'corpus', 'file', 'rel', 'heading', 'start', 'end', 'text', 'score', 'docKey', 'via', 'cover', 'loc', 'cite', 'open']) expect(hit, k).toHaveProperty(k);
    expect(Object.keys(hit)).toEqual(expect.arrayContaining(['n', 'corpus', 'file', 'rel', 'heading', 'start', 'end', 'text', 'score', 'docKey', 'via', 'cover']));
    const paged = (live['searchPaged'] as { hits: Array<{ loc: Record<string, unknown> }> }).hits[0]!; expect(paged.loc).toMatchObject({ page: 1, pageEnd: 2 });
    expect((live['searchStem'] as { hits: Array<{ alsoIn?: string[] }> }).hits[0]!.alsoIn).toEqual(['Quality Policy.md']);
  });
  it('the result keys: search { query, hits, searched, notSearched }, answer { query, answer, sources, hits, searched, notSearched }, refresh { id, files, extracted, unchanged, chunks, unreadable }', () => {
    expect(Object.keys(live['search'] as object)).toEqual(expect.arrayContaining(['query', 'hits', 'searched', 'notSearched'])); expect(Object.keys(live['answer'] as object)).toEqual(expect.arrayContaining(['query', 'answer', 'sources', 'hits', 'searched', 'notSearched']));
    expect(Object.keys(live['refresh'] as object)).toEqual(expect.arrayContaining(['id', 'files', 'extracted', 'unchanged', 'chunks', 'unreadable'])); expect(Object.keys((live['open'] as Record<string, object>)['word']!)).toEqual(expect.arrayContaining(['path', 'hint']));
    expect(Object.keys((live['doctor'] as { sgrep: object }).sgrep)).toEqual(['binary', 'timeoutMs']); expect(Object.keys((live['doctorSgrep'] as { sgrep: object }).sgrep)).toEqual(expect.arrayContaining(['binary', 'timeoutMs', 'source', 'configured']));
  });
  it('the four error codes are what they were, and an error serialises to { code, message }', async () => {
    const codes: LibrarianErrorCode[] = []; const l = createLibrarian({ config: world.cfg, env: world.env, cwd: world.tmp });
    const grab = async (f: () => Promise<unknown>): Promise<void> => { try { await f(); } catch (e) { codes.push((e as LibrarianError).code); expect(Object.keys(JSON.parse(JSON.stringify(e)))).toEqual(['code', 'message']); } };
    await grab(() => l.search(Q.sales, { corpus: 'nope' })); await grab(() => l.search(Q.sales, { k: 0 })); await grab(() => createLibrarian({ env: { ...world.env, LIBRARIAN_READONLY: '1' } as NodeJS.ProcessEnv, config: world.cfg }).refresh('sales')); await grab(() => createLibrarian({ configFile: path.join(world.tmp, 'missing.json'), env: world.env }).list());
    expect(codes).toEqual(['unknown_corpus', 'invalid_argument', 'read_only', 'failed']);
  });
});
