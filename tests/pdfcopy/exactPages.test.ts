// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.6.2: header / footer notes are page 1 of the copy (`loc.kind: 'header'`, exact), and a passage with a table is aligned cell by cell, through the whole pipeline with the fake soffice: the page of every passage is compared with the layout the fake prints
// (paragraph or table row per unit), and the share of approximate passages on eight synthetic documents is held under 2 %.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createLibrarian } from '../../src/index.js';
import { readIndexFile, indexPath, resetCaches } from '../../src/store.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { resetFontCache } from '../../src/pdfCopyFonts.js';
import { approxFixtures, unitSpan } from './approxFixtures.js';
import { makePdfWorld, type PdfWorld } from './world.js';

const worlds: PdfWorld[] = [];
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); resetCaches(); resetSofficeVersions(); resetFontCache(); });

async function run(perPage: number, fake: Record<string, unknown> = {}): Promise<{ w: PdfWorld; docs: ReturnType<typeof approxFixtures> }> {
  const w = makePdfWorld({ fake: { perPage, header: 'ACME Controlled Copy', footer: true, ...fake } }); worlds.push(w); const docs = approxFixtures();
  for (const d of docs) fs.writeFileSync(w.file(d.name), d.bytes);
  await createLibrarian({ env: w.env, cwd: w.tmp, config: w.cfg }).refresh('policies'); return { w, docs };
}
const chunksOf = (w: PdfWorld, name: string) => readIndexFile(indexPath(w.store, 'policies'))!.files[w.file(name)]!.chunks;
const onlyNotes = (t: string): boolean => t.split('\n').filter((l) => l.trim()).every((l) => /^>\s*(Header|Footer):/i.test(l));

describe('exact pages for header notes and tables (fake soffice)', () => {
  for (const [label, fake] of [['cells in order', {}], ['cells of every row printed in the other order', { reverseRows: true }]] as const) {
    it(`every passage is on the page the layout puts it, header notes are page 1 (kind header), tables are exact: ${label}`, async () => {
      const perPage = 6; const { w, docs } = await run(perPage, fake); let total = 0, approx = 0, headers = 0, tables = 0, wrong: string[] = [];
      for (const d of docs) { let from = 0; for (const c of chunksOf(w, d.name)) {
        total++; const loc = c.loc!; if (loc.pageApprox) approx++;
        if (onlyNotes(c.text)) { headers++; expect(loc, d.name).toMatchObject({ page: 1, kind: 'header', pageSource: 'pdf-copy' }); expect(loc.pageApprox).toBeUndefined(); expect(loc.pageEnd).toBeUndefined(); continue; }
        if (/^\|/m.test(c.text)) tables++;
        const span = unitSpan(c.text, d.units, from)!; from = span.last + 1; const want = [Math.floor(span.first / perPage) + 1, Math.floor(span.last / perPage) + 1];
        if (loc.page !== want[0] || (loc.pageEnd ?? loc.page) !== want[1]) wrong.push(`${d.name}: got ${loc.page}-${loc.pageEnd ?? loc.page}, want ${want[0]}-${want[1]}`);
      } }
      expect(wrong).toEqual([]); expect(tables).toBeGreaterThanOrEqual(10); expect(headers).toBeGreaterThan(0);
      console.log(`[pdfcopy exact pages, ${label}] ${total} passages, ${approx} approximate (${Math.round((1000 * approx) / total) / 10} %), ${tables} with a table, ${headers} header / footer only`);
      expect(approx / total).toBeLessThanOrEqual(0.02);
    });
  }
  it('a header note packed into a body passage does not make it approximate, and the cite says page 1 for a header-only passage', async () => {
    const { w } = await run(5); const L = createLibrarian({ env: w.env, cwd: w.tmp, config: w.cfg });
    const hit = (await L.search('Short header Short footer')).hits.find((h) => h.rel === 'Plain-3.docx')!; expect(hit.loc).toMatchObject({ pageSource: 'pdf-copy' }); expect(hit.loc!.pageApprox).toBeUndefined(); expect(hit.cite).toBe(`Plain-3.docx, p.${hit.loc!.page} (PDF copy)`);
  });
  it('through the programmatic API: a header-only passage has loc.kind "header", page 1, no pageApprox; cite and open say page 1 of the copy', async () => {
    const { w } = await run(5); const L = createLibrarian({ env: w.env, cwd: w.tmp, config: w.cfg });
    const hit = (await L.search('Controlled copy Quality Manual rev B QM-001 Printed copies are not controlled', { k: 20 })).hits.find((h) => h.rel === 'Plain-4.docx' && h.loc?.kind === 'header')!;
    expect(hit.loc).toMatchObject({ page: 1, kind: 'header', pageSource: 'pdf-copy' }); expect(hit.loc!.pageApprox).toBeUndefined(); expect(hit.cite).toBe('Plain-4.docx, p.1 (PDF copy)'); expect(hit.open).toMatchObject({ page: 1, kind: 'pdf-copy' }); expect(L.open(hit)).toMatchObject({ page: 1, kind: 'pdf-copy' });
  });
  it('the kind is taken away again when the block is removed (the passages are what they were before)', async () => {
    const { w } = await run(5); expect(chunksOf(w, 'Plain-4.docx').some((c) => c.loc!.kind === 'header')).toBe(true);
    await createLibrarian({ env: w.env, cwd: w.tmp, config: { ...w.cfg, pdfCopy: undefined as never } }).refresh('policies');
    for (const c of chunksOf(w, 'Plain-4.docx')) { expect(c.loc!.kind).toBeUndefined(); expect(c.loc!.pageSource).toBeUndefined(); }
  });
});
