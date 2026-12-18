// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE SHAPES THE 0.6.1 ROUND ADDED TO CONTRACT v1 (`perDocument`, the metadata flags `blank_template` / `revisionIsDefault` / `patternMiss`, the grouped font report, the error of a library that is being indexed). ADDITIVE: the golden files of golden/v1/, v1-meta/ and v1-pdfcopy/
// and their tests are unchanged and still pass; this file freezes what the round added in golden/v1-field/. Each shape is compared key by key: ADDING a key is allowed; REMOVING one, RENAMING it or giving it another type fails. Re-record an additive change with
// `node tests/contract/regenerateField.mjs` (read the diff first).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTRACT_VERSION } from '../../src/index.js';
import { captureFieldContract, FIELD_SHAPES, type FieldShapeName } from './captureField.js';
import { shapeProblems } from './shapes.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'golden', 'v1-field');
const golden = (n: FieldShapeName): unknown => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'));
let live: Record<FieldShapeName, unknown>; let worlds: Array<{ cleanup(): void }>;
beforeAll(async () => { const c = await captureFieldContract(); live = c.shapes; worlds = c.worlds; }, 120000);
afterAll(() => { for (const w of worlds ?? []) w.cleanup(); });

describe('contract v1, the 0.6.1 shapes: every golden shape is still there', () => {
  it('the contract is still version 1, every shape has a golden file, and the earlier golden files are the ones they were', () => {
    expect(CONTRACT_VERSION).toBe(1); expect(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()).toEqual(FIELD_SHAPES.map((n) => `${n}.json`).sort());
    expect(fs.readdirSync(path.join(dir, '..', 'v1')).filter((f) => f.endsWith('.json'))).toHaveLength(10); expect(fs.readdirSync(path.join(dir, '..', 'v1-meta')).filter((f) => f.endsWith('.json'))).toHaveLength(8); expect(fs.readdirSync(path.join(dir, '..', 'v1-pdfcopy')).filter((f) => f.endsWith('.json'))).toHaveLength(8);
  });
  for (const name of FIELD_SHAPES) it(`${name}: no key removed, renamed or retyped`, () => { expect(shapeProblems(golden(name), live[name], name)).toEqual([]); });
  it('the golden files hold no machine path and no private name', () => { for (const n of FIELD_SHAPES) { const t = fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'); expect(t, n).not.toMatch(/\/home\/|\/Users\/|\/root\/|C:\\\\|@[a-z0-9-]+\.[a-z]{2,}/i); } });
  it('the checker catches the damage on the real goldens: drop docKey from a hit, retype blank_template, drop the noFreeEquivalent group', () => {
    const s = JSON.parse(JSON.stringify(live['fieldSearchPerDocument'])) as { hits: Array<Record<string, unknown>> }; delete s.hits[0]!['docKey']; expect(shapeProblems(golden('fieldSearchPerDocument'), s, 's')).toEqual(['s.hits[0].docKey: missing']);
    const d = JSON.parse(JSON.stringify(live['fieldDocumentsBlank'])) as Array<{ meta: Record<string, unknown> }>; d[0]!.meta['blank_template'] = 'yes'; expect(shapeProblems(golden('fieldDocumentsBlank'), d, 'd')).toEqual(['d[0].meta.blank_template: was boolean, is string']);
    const f = JSON.parse(JSON.stringify(live['fieldFonts'])) as { refresh: { fonts: Record<string, unknown> } }; delete f.refresh.fonts['noFreeEquivalent']; expect(shapeProblems(golden('fieldFonts'), f, 'f')).toEqual(['f.refresh.fonts.noFreeEquivalent: missing']);
  });
});

describe('contract v1, the 0.6.1 shapes: the names a caller depends on', () => {
  it('a hit of a perDocument search has docKey; hits of one document share it; a folded twin is in alsoIn', () => {
    const hits = (live['fieldSearchPerDocument'] as { hits: Array<{ docKey: string; alsoIn?: string[] }> }).hits; expect(hits.every((h) => typeof h.docKey === 'string')).toBe(true); expect(new Set(hits.map((h) => h.docKey)).size).toBeLessThan(hits.length); expect(hits.some((h) => Array.isArray(h.alsoIn))).toBe(true);
  });
  it('a blank template row: meta.blank_template is true; a default revision, a pattern miss and an unlabelled id are in the rows', () => {
    const rows = live['fieldDocuments'] as Array<{ rel: string; meta?: Record<string, unknown> }>; const by = (r: string) => rows.find((x) => x.rel === r)!.meta!;
    expect(by('Procedure Template.docx')['blank_template']).toBe(true); expect(by('Blank Form.docx')).toMatchObject({ blank_template: true, revisionIsDefault: true }); expect(by('Odd Id.docx')).toMatchObject({ doc_id: '12', patternMiss: ['doc_id'] });
    expect(by('Layout.docx')).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents', effective_date: '2025-03-04', provenance: { doc_id: 'header', title: 'header' } }); expect(by('Gauge Calibration.docx')).not.toHaveProperty('blank_template');
    expect((live['fieldDocumentsBlank'] as Array<{ rel: string }>).map((r) => r.rel)).toEqual(['Blank Form.docx', 'Procedure Template.docx']);
  });
  it('the font report: unresolved is all of them; installable (with equivalent), noFreeEquivalent and notKnown split it', () => {
    const f = (live['fieldFonts'] as { refresh: { fonts: { unresolved: Array<{ name: string }>; installable: Array<{ name: string; equivalent: string }>; noFreeEquivalent: Array<{ name: string }>; notKnown: Array<{ name: string }> } } }).refresh.fonts;
    expect(f.installable.map((x) => `${x.name}>${x.equivalent}`)).toEqual(['Arial Narrow>Liberation Sans Narrow', 'Calibri Light>Carlito']); expect(f.noFreeEquivalent.map((x) => x.name)).toEqual(['Tahoma']); expect(f.notKnown.map((x) => x.name)).toEqual(['Aptos']); expect(f.unresolved.length).toBe(4);
  });
  it('a library that another process is indexing: a `failed` error whose message says which process and since when', () => {
    const e = live['fieldLockError'] as { code: string; message: string }; expect(e.code).toBe('failed'); expect(e.message).toMatch(/^library "policies" is being indexed by pid <PID> \(started <ISO>\)/);
  });
});
