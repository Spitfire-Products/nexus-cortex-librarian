// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The PDF-copy shapes of the programmatic API, and the new rule that EVERY hit has a `cite`, as plain JSON with the temporary directory replaced by <TMP> and time stamps by <ISO>: refresh() with its pdfCopy summary, a search hit whose page comes from the PDF copy,
// one that runs across a page break, an answer, open() of such a hit, documents() with the copy of each Word file, doctor() with the pdf-copy counts and the converter, and the `cite` of text passages. The golden files in golden/v1-pdfcopy/ were written from this
// (with the fake soffice of tests/pdfcopy/fakeSoffice.ts); tests/contract/contract.pdfcopy.test.ts compares the live output to them, key by key.
// ADDITIVE to contract v1: the ten files of golden/v1/ and the eight of golden/v1-meta/ are untouched.
import { createLibrarian } from '../../src/index.js';
import { resetCaches } from '../../src/store.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { makeWorld } from '../api/world.js';
import { makePdfWorld, marked, type PdfWorld } from '../pdfcopy/world.js';
import fs from 'node:fs';
import path from 'node:path';

export const PDF_SHAPES = ['pdfRefresh', 'pdfSearch', 'pdfSearchSpan', 'pdfAnswer', 'pdfOpen', 'pdfDocuments', 'pdfDoctor', 'textCite'] as const;
export type PdfShapeName = (typeof PDF_SHAPES)[number];

export async function capturePdfCopyContract(): Promise<{ shapes: Record<PdfShapeName, unknown>; worlds: Array<{ cleanup(): void }> }> {
  resetCaches(); resetSofficeVersions();
  const w: PdfWorld = makePdfWorld({ docs: { 'Control of Documents.docx': { paras: Array.from({ length: 12 }, (_, i) => marked('a', i)), headings: [0, 3, 6, 9] }, 'Span.docx': { paras: Array.from({ length: 8 }, (_, i) => marked('s', i)) } }, fake: { perPage: 3 } });
  const t = makeWorld({ docx: true }); fs.writeFileSync(path.join(t.dirs['engineering']!, 'flat.md'), 'The kiln temperature log is signed by the shift lead every morning before the first firing starts.\nA second line about the kiln.\n');
  const norm = (x: unknown): unknown => JSON.parse(JSON.stringify(x).split(w.tmp).join('<TMP>').split(t.tmp).join('<TMP>').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, '<ISO>'));
  const lib = createLibrarian({ env: w.env, cwd: w.tmp, config: w.cfg });
  const pdfRefresh = await lib.refresh('policies');
  const pdfSearch = await lib.search('zqa6x'); if (pdfSearch.hits[0]?.loc?.pageSource !== 'pdf-copy') throw new Error('the fixture must put a hit whose page comes from the copy first');
  const pdfSearchSpan = await lib.search('zqs3x'); if (pdfSearchSpan.hits[0]?.loc?.pageEnd === undefined) throw new Error('the fixture must span two pages');
  const pdfAnswer = await lib.answer('zqa6x'); const pdfOpen = { pdfCopy: lib.open(pdfSearch.hits[0]!), span: lib.open(pdfSearchSpan.hits[0]!) };
  const pdfDocuments = await lib.documents('policies', { sort: 'rel' }); const pdfDoctor = await lib.doctor('policies');
  const tl = createLibrarian({ env: t.env, cwd: t.tmp, config: t.cfg }); await tl.refresh('policies');
  const textCite = { engineering: await tl.search('rollback procedure restores previous container image', { corpus: 'engineering' }), flat: await tl.search('kiln temperature log signed shift lead', { corpus: 'engineering' }), answer: await tl.answer('rollback procedure restores previous container image', { corpus: 'engineering' }) };
  const shapes = { pdfRefresh, pdfSearch, pdfSearchSpan, pdfAnswer, pdfOpen, pdfDocuments, pdfDoctor, textCite } as Record<PdfShapeName, unknown>;
  return { shapes: Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k, norm(v)])) as Record<PdfShapeName, unknown>, worlds: [w, t] };
}
