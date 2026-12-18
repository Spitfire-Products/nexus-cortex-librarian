// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The 0.6.4 header shapes of a field run on 37 quality Word files (structure only, every word and id invented), built as real header parts of a docx and read through the same code `index` uses:
//   B (35 of 37): an empty paragraph and a table: [ID | TITLE], [Issued by: x | Effective Date: d | Rev. C | Pg. 1 of 1], [Approved: d - name]; a continuation header of one row [ID | TITLE | Rev. C | Pg. n of n].
//   A: a table with a logo cell: [ | TITLE], [ | Issued by: x | Date: d | Revision: C | Pg. 1 of 1 | ID]; a second table [Refs | Requirements | ...]; a continuation [TITLE | <word> <ID> | Revision: C | Pg. n of n].
//   C: no table: one paragraph of runs, the id `QM` in two one-letter runs, the title run and the next label run with no space between them.
// And the implicit revision: `Rev. C` with no colon, only in a header block and only when no `Revision:` label exists.
import { describe, expect, it } from 'vitest';
import { defaultMetadata, interpretSources, readHeaderBlock, resolveBlocks, type MetadataConfig } from '../../src/index.js';
import { readDocxBlocks } from '../../src/metaSource.js';
import { docxFixture, hdrPart, hdrTable } from '../extract/helpers.js';

const ID = '([A-Z]{2,5}-\\d{2,6}(?:-\\d+)*(?:-[A-Z]\\d+)?|QM)';
const CFG: MetadataConfig = { fields: { doc_id: { pattern: ID, unlabelled: 'first-cell' }, title: { unlabelled: 'first-cell' } } };
const rm = resolveBlocks(CFG, undefined);
const run = (t: string): string => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const header = (...parts: string[]) => readDocxBlocks(docxFixture({ body: '<w:p/>', headerParts: parts }), { header: true, page1: false }).header!;
const fieldsOf = (...parts: string[]) => readHeaderBlock(header(...parts), rm).fields;

describe('shape B: the id alone in cell 1 of row 1, the title in cell 2', () => {
  const part1 = hdrPart('<w:p/>' + hdrTable([['QPP-075-1', 'Control of Documents'], ['Issued by: Example Co Quality', 'Effective Date: 9/1/2026', 'Rev. C', 'Pg. 1 of 1'], ['Approved: 9/1/2026 - A. Jones']]));
  const part2 = hdrPart(hdrTable([['QPP-075-1', 'Control of Documents', 'Rev. C', 'Pg. 2 of 3']]));
  it('id, title, issued by, effective date, revision (Rev. C, no colon) and approved are all read, from the first header part and from both parts together', () => {
    const want = { doc_id: 'QPP-075-1', title: 'Control of Documents', issued_by: 'Example Co Quality', effective_date: '2026-09-01', revision: 'C', approved: '9/1/2026 - A. Jones' };
    expect(fieldsOf(part1)).toEqual(want); expect(fieldsOf(part1, part2)).toEqual(want);
  });
  it('the continuation header alone gives id, title and revision', () => { expect(fieldsOf(part2)).toEqual({ doc_id: 'QPP-075-1', title: 'Control of Documents', revision: 'C' }); });
  it('through the whole reader (`interpretSources`, source header): the values carry the provenance header', () => {
    const m = interpretSources(rm, { header: header(part1, part2) }).meta; expect(m).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents', revision: 'C', provenance: { doc_id: 'header', title: 'header', revision: 'header' } });
  });
});

describe('shape A: a logo cell, the id alone in the LAST cell of row 2', () => {
  const part1 = hdrPart(hdrTable([['', 'Procedure for the Control of Records Examples'], ['', 'Issued by: Example Co Quality', 'Date: 9/1/2026', 'Revision: C', 'Pg. 1 of 1', 'QPP-083-1']]) + hdrTable([['Refs', 'Requirements', 'one', 'two', 'three']]));
  const part2 = hdrPart(hdrTable([['Procedure for the Control of Records Examples', '@@', 'Revision: C', 'Pg. 2 of 3']]).replace('<w:t xml:space="preserve">@@</w:t>', '<w:t xml:space="preserve">Form </w:t></w:r><w:r><w:t>QPP-083-1</w:t>'));
  it('the id is the pattern\'s first match in the cells of the first table in reading order; the title is the first text cell of row 1 (the logo cell is empty); the other labels are read as before', () => {
    expect(fieldsOf(part1)).toEqual({ doc_id: 'QPP-083-1', title: 'Procedure for the Control of Records Examples', issued_by: 'Example Co Quality', effective_date: '2026-09-01', revision: 'C' });
  });
  it('the continuation header: the id is the second run of a cell (`Form` + the id)', () => {
    expect(header(part2)[0]![0]![1]).toBe('Form QPP-083-1'); expect(fieldsOf(part2)).toEqual({ doc_id: 'QPP-083-1', title: 'Procedure for the Control of Records Examples', revision: 'C' }); expect(fieldsOf(part1, part2)).toMatchObject({ doc_id: 'QPP-083-1' });
  });
  it('only the FIRST table is scanned: an id that sits only in the second table is not taken; a first cell that is a company name is not a title when no id exists', () => {
    const second = hdrPart(hdrTable([['', 'Some Title Here'], ['', 'Revision: C']]) + hdrTable([['Refs', 'QPP-999-1']]));
    expect(fieldsOf(second)).toEqual({ revision: 'C' });
    expect(fieldsOf(hdrPart(hdrTable([['Example Co Quality System'], ['Revision', 'B']])))).toEqual({ revision: 'B' });
  });
  it('the order of attempts: the start of the first cell first, then the middle of the first cell, then the other cells; a labelled id beats all; no title from a cell that holds labels', () => {
    expect(fieldsOf(hdrPart(hdrTable([['QPP-010-1 Start Wins', 'QPP-020-2']])))).toMatchObject({ doc_id: 'QPP-010-1', title: 'Start Wins' });
    expect(fieldsOf(hdrPart(hdrTable([['Issued by: QA QPP-030-3 Revision: A', 'QPP-040-4']])))).toEqual({ doc_id: 'QPP-030-3', revision: 'A', issued_by: 'QA QPP-030-3' });
    expect(fieldsOf(hdrPart(hdrTable([['Issued by: QA', 'Revision: A'], ['Process No', 'QPP-050-5'], ['', 'QPP-060-6']])))).toMatchObject({ doc_id: 'QPP-050-5' });
  });
});

describe('shape C: no table, one paragraph of runs', () => {
  const para = (...runs: string[]): string => hdrPart(`<w:p>${runs.map(run).join('')}</w:p>`);
  it('the id `QM` in two one-letter runs joins to QM; the title run and the label run with no space between them are separated; the values are read', () => {
    const p = para('Q', 'M', ' Quality Manual', 'Effective Date: 9/1/2026'); expect(header(p)).toEqual(['QM Quality ManualEffective Date: 9/1/2026']);
    expect(fieldsOf(p)).toEqual({ doc_id: 'QM', title: 'Quality Manual', effective_date: '2026-09-01' });
  });
  it('runs of one paragraph are joined as they are (a word split over runs stays one word), also with a bookmark or a spelling mark between them; only a known label after a lower-case letter gets a space', () => {
    expect(header(para('Q', 'M'))).toEqual(['QM']); expect(header(hdrPart(`<w:p>${run('Q')}<w:proofErr w:type="spellStart"/>${run('M')}<w:bookmarkStart w:id="1" w:name="a"/>${run(' Quality Man')}${run('ual')}</w:p>`))).toEqual(['QM Quality Manual']);
    expect(fieldsOf(para('Q', 'M', ' Quality Man', 'ual', 'Revision: B'))).toEqual({ doc_id: 'QM', title: 'Quality Manual', revision: 'B' });
    expect(fieldsOf(para('Q', 'M', ' Quality Manual ', 'Effective Date: 9/1/2026'))).toMatchObject({ doc_id: 'QM', title: 'Quality Manual' });   // a space already there stays one space
    expect(readHeaderBlock('QM Quality Manual Statusquo review', rm).fields).toEqual({ doc_id: 'QM', title: 'Quality Manual Statusquo review' });   // not a label before a colon, a number or a letter: left alone
  });
});

describe('the implicit revision: Rev. C with no colon', () => {
  const read = (t: string | Parameters<typeof readHeaderBlock>[0]) => readHeaderBlock(t, defaultMetadata()).fields;
  it('read in a cell of its own, in the middle of a line, with or without the period, a letter or a number', () => {
    expect(read([[['Rev. C']]]).revision).toBe('C'); expect(read([[['Issued by: Example Co Rev. C Pg. 1 of 1']]]).revision).toBeUndefined();   // (a line with a Label: is the value of that label) expect(read('Controlled copy Rev 2.1 Pg. 1 of 3').revision).toBe('2.1'); expect(read([[['Quality Manual', 'REV. b']]]).revision).toBe('B');
  });
  it('not read when a `Revision:` label exists (its value wins, even a placeholder), when what follows is a word, or in the page-1 source', () => {
    expect(read([[['Revision: B', 'Rev. C']]]).revision).toBe('B'); expect(read([[['Revision: TBD', 'Copy Rev. C']]]).revision).toBeUndefined(); expect(read('Supersedes: QMS-100 Rev A').revision).toBeUndefined();   // (a placeholder is the answer of the label)
    expect(read([[['Rev. Draft', 'Review of Rev Process']]]).revision).toBeUndefined(); expect(read('Previous Rev. Cs and Rev.C').revision).toBeUndefined();
    const m = (s: 'header' | 'page1'): unknown => interpretSources(resolveBlocks({}, undefined), { [s]: [[['Controlled copy Rev. C Pg. 1 of 1']]] } as never).meta;
    expect(m('header')).toMatchObject({ revision: 'C', provenance: { revision: 'header' } }); expect(m('page1')).not.toHaveProperty('revision');
  });
});

describe('0.6.5 A: the "anywhere" search is for header cells only, and a number-looking match must be standalone', () => {
  const BROAD: MetadataConfig = { fields: { doc_id: { pattern: '([0-9]{1,4})', unlabelled: 'first-cell' }, title: { unlabelled: 'first-cell' } } };
  const brm = resolveBlocks(BROAD, undefined);
  const ids = (blocks: Parameters<typeof readHeaderBlock>[0]): string | undefined => readHeaderBlock(blocks, brm).fields.doc_id;
  it('a title line with digits joined to other characters gives no id: 1:1, 2.3, A1, 3/4, 10x20', () => {
    for (const t of ['Plotter 1:1 scale drawings', 'Section 2.3 of the manual', 'Sheet A1 layout', 'Ratio 3/4 for the plotter', 'Frame 10x20 mm', 'Scale 1:1']) expect(ids([[['', t]]]), t).toBeUndefined();
  });
  it('the whole cell, or a whole standalone token, is taken: an id alone in the last cell, `Doc 0831 Rev B`', () => {
    expect(ids([[['', 'Plotter 1:1 scale drawings'], ['Issued by: X', 'Date: 9/1/2026', '0831']]])).toBe('0831'); expect(ids([[['Plotter 1:1', 'Doc 0831 Rev B']]])).toBe('0831'); expect(ids([[['Plotter 1:1 and 4721 more']]])).toBe('4721');
  });
  it('only a header source looks anywhere: a body / PDF first page (source page1) never does, a number at the very start still reads as before', () => {
    const text: Parameters<typeof readHeaderBlock>[0] = [[['Quality Manual', 'Doc 0831 Rev B']]];
    expect(interpretSources(brm, { header: text }).meta).toMatchObject({ doc_id: '0831' }); expect(interpretSources(brm, { page1: text }).meta).not.toHaveProperty('doc_id');
    expect(interpretSources(brm, { page1: [[['Issued by: QA 0831 Revision: A']]] }).meta).not.toHaveProperty('doc_id'); expect(interpretSources(brm, { header: [[['Issued by: QA 0831 Revision: A']]] }).meta).toMatchObject({ doc_id: '0831' });
    expect(interpretSources(brm, { page1: ['0831 Quality Manual'] }).meta).toMatchObject({ doc_id: '0831', title: 'Quality Manual' });
  });
});
