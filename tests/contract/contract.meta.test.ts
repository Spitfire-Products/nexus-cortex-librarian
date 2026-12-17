// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE DOCUMENT-METADATA SHAPES OF CONTRACT v1. ADDITIVE: the ten golden files of golden/v1/ and tests/contract/contract.v1.test.ts are unchanged and still pass; this file freezes what the metadata feature ADDED (optional keys on list / refresh / search hits /
// doctor, the `documents()` rows, the `filter.meta` option and its error) in golden/v1-meta/. Each shape is compared key by key: ADDING a key is allowed; REMOVING one, RENAMING it or giving it another type fails. Re-record an additive change with
// `node tests/contract/regenerateMeta.mjs` (read the diff first).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTRACT_VERSION, createLibrarian } from '../../src/index.js';
import type { MetaWorld } from '../meta/metaWorld.js';
import { captureMetaContract, META_SHAPES, type MetaShapeName } from './captureMeta.js';
import { shapeProblems } from './shapes.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'golden', 'v1-meta');
const golden = (n: MetaShapeName): unknown => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'));
let live: Record<MetaShapeName, unknown>; let world: MetaWorld;
beforeAll(async () => { const c = await captureMetaContract(); live = c.shapes; world = c.world; }, 120000);
afterAll(() => world.cleanup());

describe('contract v1, document metadata: every golden shape is still there', () => {
  it('the contract is still version 1 (the metadata shapes only ADD optional fields) and every shape has a golden file; the ten earlier golden files are the ones they were', () => {
    expect(CONTRACT_VERSION).toBe(1); expect(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()).toEqual(META_SHAPES.map((n) => `${n}.json`).sort());
    expect(fs.readdirSync(path.join(dir, '..', 'v1')).filter((f) => f.endsWith('.json')).sort()).toEqual(['answer', 'doctor', 'doctorSgrep', 'error', 'list', 'open', 'refresh', 'search', 'searchPaged', 'searchStem'].map((n) => `${n}.json`));
  });
  for (const name of META_SHAPES) it(`${name}: no key removed, renamed or retyped`, () => { expect(shapeProblems(golden(name), live[name], name)).toEqual([]); });
  it('the golden files hold no machine path and no private name', () => { for (const n of META_SHAPES) { const t = fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'); expect(t, n).not.toMatch(/\/home\/|\/Users\/|\/root\/|C:\\\\|@[a-z0-9-]+\.[a-z]{2,}/i); } });
  it('the checker catches the damage on the real goldens: drop meta.provenance from a hit, retype a document size, empty the documents list', () => {
    const s = JSON.parse(JSON.stringify(live['metaSearch'])) as { hits: Array<{ meta: Record<string, unknown> }> }; delete s.hits[0]!.meta['provenance']; expect(shapeProblems(golden('metaSearch'), s, 'metaSearch')).toEqual(['metaSearch.hits[0].meta.provenance: missing']);
    const d = JSON.parse(JSON.stringify(live['metaDocuments'])) as Array<{ size: unknown }>; d[0]!.size = '1'; expect(shapeProblems(golden('metaDocuments'), d, 'metaDocuments')).toEqual(['metaDocuments[0].size: was number, is string']); expect(shapeProblems(golden('metaDocuments'), [], 'metaDocuments')).toEqual(['metaDocuments: was a list with elements, is empty']);
  });
});

describe('contract v1, document metadata: the names a caller depends on', () => {
  it('the Librarian has documents() next to the six methods it had', () => { const l = createLibrarian({ config: { corpora: [] } }); for (const m of ['list', 'search', 'answer', 'open', 'refresh', 'doctor', 'documents']) expect(typeof (l as unknown as Record<string, unknown>)[m], m).toBe('function'); });
  it('a hit with a block has meta { provenance, placeholders, raw? } and the fields; a document row has corpus, file, rel, docKey, size, mtime, extraction?, meta?', () => {
    const hit = (live['metaSearch'] as { hits: Array<{ meta: Record<string, unknown> }> }).hits[0]!; expect(Object.keys(hit.meta)).toEqual(expect.arrayContaining(['doc_id', 'revision', 'status', 'provenance', 'placeholders'])); expect(Array.isArray(hit.meta['placeholders'])).toBe(true); expect(typeof hit.meta['provenance']).toBe('object');
    const row = (live['metaDocuments'] as Array<Record<string, unknown>>)[0]!; expect(Object.keys(row)).toEqual(expect.arrayContaining(['corpus', 'file', 'rel', 'docKey', 'size', 'mtime', 'meta']));
  });
  it('refresh has metadata { documents, read, withPlaceholders, withoutBlock, unchanged, opened }; list has metadata { sources, fields }; doctor has metadata { documents, read, withPlaceholders, withoutBlock }; the error is invalid_argument', () => {
    expect(Object.keys((live['metaRefresh'] as { metadata: object }).metadata).sort()).toEqual(['documents', 'opened', 'read', 'unchanged', 'withPlaceholders', 'withoutBlock']);
    expect(Object.keys((live['metaList'] as Array<{ metadata: object }>)[0]!.metadata).sort()).toEqual(['fields', 'sources']); expect(Object.keys((live['metaDoctor'] as { corpora: Array<{ metadata: object }> }).corpora[0]!.metadata).sort()).toEqual(['documents', 'read', 'withPlaceholders', 'withoutBlock']);
    expect((live['metaError'] as { code: string }).code).toBe('invalid_argument');
  });
});
