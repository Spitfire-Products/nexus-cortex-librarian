// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.6.6: page 1 of a PDF finds a STRUCTURED id anywhere in its first 8 lines again (0.6.4 did; 0.6.5 restricted the search to Word header cells and lost the id of three quality PDFs).
// Synthetic PDFs: a title line, `Issued by:` / `Date:` / `Revision:` / `Pg. 1 of 1` lines and the id alone on its own line (shape A flattened) or as the last token of a line (`Form QPP-083-1`). Every name and id is invented.
// Without `page1Pdf` the reader is the 0.6.5 one (the baseline: nothing is found on page 1).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { interpretSources, resolveBlocks, type MetadataConfig } from '../../src/index.js';
import { isStructuredId } from '../../src/metaRead.js';
import { readPdfPage1, readSource } from '../../src/metaSource.js';
import { pdfFixture } from '../extract/helpers.js';

const ID = '([A-Z]{2,5}-\\d{2,6}(?:-\\d+)*(?:-[A-Z]\\d+)?|QM)';
const mk = (pattern: string): ReturnType<typeof resolveBlocks> => resolveBlocks({ fields: { doc_id: { pattern, unlabelled: 'first-cell' }, title: { unlabelled: 'first-cell' } } } as MetadataConfig, undefined);
const rm = mk(ID);
const page = (lines: string[]): Uint8Array => pdfFixture([{ lines: lines.map((text, i) => ({ text, y: 760 - i * 24 })) }]);
const read = async (lines: string[], r = rm, pdf = true): Promise<Record<string, unknown>> => { const b = (await readPdfPage1(page(lines)))!; return interpretSources(r, { page1: b, ...(pdf ? { page1Pdf: true } : {}) }).meta; };
const TITLE = 'Procedure for the Control of Records Examples';
const HEAD = ['Issued by: Example Co Quality', 'Date: 9/1/2026', 'Revision: C', 'Pg. 1 of 1'];

describe('page 1 of a PDF: a structured id anywhere in the first 8 lines', () => {
  it('shape A flattened: the id alone on its own line after the labels; the title is the nearest plain line before it', async () => {
    const lines = [TITLE, ...HEAD, 'QPP-083-1-F1', 'Body text of the procedure follows here.'];
    expect(await read(lines, rm, false)).not.toHaveProperty('doc_id');   // 0.6.5: nothing
    expect(await read(lines)).toMatchObject({ doc_id: 'QPP-083-1-F1', title: TITLE, issued_by: 'Example Co Quality', revision: 'C', provenance: { doc_id: 'page1', title: 'page1' } });
  });
  it('the id as the last token of a line (`Form QPP-083-1`)', async () => {
    const lines = [TITLE, ...HEAD, 'Form QPP-083-1', 'Body text of the procedure follows here.'];
    expect(await read(lines, rm, false)).not.toHaveProperty('doc_id');
    expect(await read(lines)).toMatchObject({ doc_id: 'QPP-083-1', title: TITLE, revision: 'C' });
  });
  it('the title is the nearest plain line AFTER the id when none stands before it', async () => {
    expect(await read(['Form QPP-083-1', 'Pg. 1 of 1', 'Quality Records Retention Rules', 'Issued by: Example Co Quality'])).toMatchObject({ doc_id: 'QPP-083-1', title: 'Quality Records Retention Rules' });
  });
  it('only the first 8 non-empty lines are searched', async () => {
    const filler = Array.from({ length: 8 }, (_, i) => `Filler line number ${i} of the page`);
    expect(await read([...filler, 'Form QPP-083-1'])).not.toHaveProperty('doc_id');
    expect(await read([...filler.slice(0, 7), 'Form QPP-083-1'])).toMatchObject({ doc_id: 'QPP-083-1' });
  });
  it('an id with a label wins over a structured id elsewhere on the page, and the title is not taken from the nearest line then', async () => {
    const m = await read([TITLE, 'Doc ID: SPEC-77', 'See also Form QPP-083-1', 'Revision: B']);
    expect(m).toMatchObject({ doc_id: 'SPEC-77', revision: 'B' });
  });
  it('a document with no structured id is left as before (no id, no title from the first line)', async () => {
    expect(await read([TITLE, ...HEAD, 'Body text of the procedure follows here.'])).not.toHaveProperty('doc_id');
  });
});

describe('page 1 of a PDF: what is not an id stays rejected (broad patterns)', () => {
  const broad = ['([0-9]{1,4})', '([A-Za-z]*[0-9][A-Za-z0-9-]{0,13})', '([A-Z]{1,5}-?[0-9]{1,6})'].map(mk);
  it('1:1, 2.3, 3/4, 10x20, A1, a number inside a longer title line (`Plotter 1:1`, `Laser 1`) never give an id', async () => {
    for (const t of ['Plotter 1:1', 'Laser 1', 'Scale 1:1', 'Section 2.3', 'Ratio 3/4', 'Frame 10x20', 'Sheet A1', 'Item 0831']) {
      for (const r of broad) { const m = await read(['Quality Manual of the Plant', t, ...HEAD], r); expect(m, `${t} / ${r.byName.get('doc_id')!.patternSource}`).not.toHaveProperty('doc_id'); }
    }
  });
  it('isStructuredId: a letter, a digit and a hyphen, or 5 characters with letters and digits; not digits only, short tokens or sizes', () => {
    for (const id of ['QPP-083-1-F1', 'QPP-083', 'SOP0831', 'A-12', 'QM1234']) expect(isStructuredId(id), id).toBe(true);
    for (const id of ['1', '0831', '2.3', '1:1', 'A1', 'AB12', '10x20', '10X20', 'Plotter', 'QPP-', '5-5']) expect(isStructuredId(id), id).toBe(false);
  });
  it('digits only stay limited to Word header cells: a PDF page 1 never takes `0831`, a Word header does', async () => {
    const r = mk('([0-9]{1,4})'); expect(await read(['Quality Manual', 'Doc 0831 Rev B'], r)).not.toHaveProperty('doc_id');
    expect(interpretSources(r, { header: [[['Quality Manual', 'Doc 0831 Rev B']]] }).meta).toMatchObject({ doc_id: '0831' });
  });
});

describe('end to end: the library index reads a PDF and passes page1Pdf', () => {
  it('readSource + metaPhase: a .pdf file in a library gets the id; the same text in a .md file does not (page 1 of a text file is not a PDF)', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-r066-'))); try {
      const f = path.join(dir, 'form.pdf'); fs.writeFileSync(f, page([TITLE, ...HEAD, 'QPP-083-1-F1']));
      const src = await readSource(f, rm, 1e9); expect(src.page1).toBeTruthy();
      expect(interpretSources(rm, { page1: src.page1!, page1Pdf: true }).meta).toMatchObject({ doc_id: 'QPP-083-1-F1' });
      expect(interpretSources(rm, { page1: [[[TITLE], ...HEAD.map((h) => [h]), ['QPP-083-1-F1']]] }).meta).not.toHaveProperty('doc_id');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
