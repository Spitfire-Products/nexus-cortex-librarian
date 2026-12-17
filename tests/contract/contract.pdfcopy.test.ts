// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE PDF-COPY SHAPES OF CONTRACT v1, and the rule that every hit has a `cite`. ADDITIVE: the ten golden files of golden/v1/ and tests/contract/contract.v1.test.ts (and the metadata goldens) are unchanged and still pass; this file freezes what the PDF copies ADDED
// (optional `loc.pageSource` / `loc.pageApprox`, `open.kind` / `open.original`, `pdfCopy` on refresh / documents rows / doctor, and the always-present `cite` of the facade) in golden/v1-pdfcopy/. Each shape is compared key by key: ADDING a key is allowed;
// REMOVING one, RENAMING it or giving it another type fails. Re-record an additive change with `node tests/contract/regeneratePdfCopy.mjs` (read the diff first).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTRACT_VERSION } from '../../src/index.js';
import { capturePdfCopyContract, PDF_SHAPES, type PdfShapeName } from './capturePdfCopy.js';
import { shapeProblems } from './shapes.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'golden', 'v1-pdfcopy');
const golden = (n: PdfShapeName): unknown => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'));
let live: Record<PdfShapeName, unknown>; let worlds: Array<{ cleanup(): void }>;
beforeAll(async () => { const c = await capturePdfCopyContract(); live = c.shapes; worlds = c.worlds; }, 120000);
afterAll(() => { for (const w of worlds) w.cleanup(); });

describe('contract v1, PDF copies: every golden shape is still there', () => {
  it('the contract is still version 1 and every shape has a golden file; the earlier golden files are the ones they were', () => {
    expect(CONTRACT_VERSION).toBe(1); expect(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()).toEqual(PDF_SHAPES.map((n) => `${n}.json`).sort());
    expect(fs.readdirSync(path.join(dir, '..', 'v1')).filter((f) => f.endsWith('.json')).sort()).toEqual(['answer', 'doctor', 'doctorSgrep', 'error', 'list', 'open', 'refresh', 'search', 'searchPaged', 'searchStem'].map((n) => `${n}.json`));
    expect(fs.readdirSync(path.join(dir, '..', 'v1-meta')).filter((f) => f.endsWith('.json'))).toHaveLength(8);
  });
  for (const name of PDF_SHAPES) it(`${name}: no key removed, renamed or retyped`, () => { expect(shapeProblems(golden(name), live[name], name)).toEqual([]); });
  it('the golden files hold no machine path and no private name', () => { for (const n of PDF_SHAPES) { const t = fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'); expect(t, n).not.toMatch(/\/home\/|\/Users\/|\/root\/|C:\\\\|@[a-z0-9-]+\.[a-z]{2,}/i); } });
  it('the checker catches the damage on the real goldens: drop open.original, retype loc.pageSource, drop the cite of a text passage', () => {
    const o = JSON.parse(JSON.stringify(live['pdfSearch'])) as { hits: Array<{ open: Record<string, unknown>; loc: Record<string, unknown> }> }; delete o.hits[0]!.open['original']; expect(shapeProblems(golden('pdfSearch'), o, 'pdfSearch')).toEqual(['pdfSearch.hits[0].open.original: missing']);
    o.hits[0]!.loc['pageSource'] = 3; expect(shapeProblems(golden('pdfSearch'), o, 'pdfSearch')).toContain('pdfSearch.hits[0].loc.pageSource: was string, is number');
    const t = JSON.parse(JSON.stringify(live['textCite'])) as { flat: { hits: Array<Record<string, unknown>> } }; delete t.flat.hits[0]!['cite']; expect(shapeProblems(golden('textCite'), t, 'textCite')).toEqual(['textCite.flat.hits[0].cite: missing']);
  });
});

describe('contract v1, PDF copies: the names a caller depends on', () => {
  it('a hit whose page comes from the copy: loc { page, pageSource: "pdf-copy", src }, cite `<file>, p.N (PDF copy)`, open { path, page, kind: "pdf-copy", hint, original }; docKey is the Word file', () => {
    const h = (live['pdfSearch'] as { hits: Array<Record<string, any>> }).hits[0]!;
    expect(h.loc).toMatchObject({ pageSource: 'pdf-copy' }); expect(typeof h.loc.page).toBe('number'); expect(h.cite).toBe(`Control of Documents.docx, p.${h.loc.page} (PDF copy)`); expect(Object.keys(h.open).sort()).toEqual(['hint', 'kind', 'original', 'page', 'path']); expect(h.open.kind).toBe('pdf-copy'); expect(h.docKey).toBe('Control of Documents.docx'); expect(h.open.original).toBe('<TMP>/docs/policies/Control of Documents.docx');
    const span = (live['pdfSearchSpan'] as { hits: Array<Record<string, any>> }).hits[0]!; expect(span.cite).toBe(`Span.docx, p.${span.loc.page}-${span.loc.pageEnd} (PDF copy)`);
  });
  it('refresh has pdfCopy { words, rendered, converted, unchanged, failed, absent, pending, mapped, passages, approx, converter }; a document row has pdfCopy { status, path, pages }; doctor has pdfCopy { converter, words, rendered, failed, gaveUp, unreadable, absent, pending, pages }', () => {
    expect(Object.keys((live['pdfRefresh'] as { pdfCopy: object }).pdfCopy).sort()).toEqual(['absent', 'approx', 'batches', 'converted', 'converter', 'failed', 'gaveUp', 'mapped', 'passages', 'pending', 'rendered', 'unchanged', 'words']);
    expect(Object.keys((live['pdfDocuments'] as Array<{ pdfCopy: object }>)[0]!.pdfCopy).sort()).toEqual(['pages', 'path', 'status']);
    expect(Object.keys((live['pdfDoctor'] as { corpora: Array<{ pdfCopy: object }> }).corpora[0]!.pdfCopy).sort()).toEqual(['absent', 'converter', 'failed', 'gaveUp', 'pages', 'pending', 'rendered', 'unreadable', 'words']);
  });
  it('every hit and every answer source of the facade has a non-empty cite, text passages included', () => {
    const t = live['textCite'] as { engineering: { hits: Array<{ cite: string }> }; flat: { hits: Array<{ cite: string; heading: string; start: number; end: number; rel: string }> }; answer: { sources: Array<{ cite: string }>; hits: Array<{ cite: string }> } };
    for (const h of [...t.engineering.hits, ...t.flat.hits, ...t.answer.hits]) expect(h.cite.length).toBeGreaterThan(0); for (const s of t.answer.sources) expect(s.cite.length).toBeGreaterThan(0);
    expect(t.engineering.hits[0]!.cite).toBe('deploy.md › Deployment runbook › Rollback'); const f = t.flat.hits[0]!; expect(f.cite).toBe(`flat.md, lines ${f.start}-${f.end}`);
  });
});
