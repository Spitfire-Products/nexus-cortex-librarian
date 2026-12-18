// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The 0.6.3 items from a field run on quality documents (structure only; every name, id and number is invented):
//   a. the id in the MIDDLE of the first cell (`Issued by: QA QPP-083-1-F1 Revision: A`): the field's own pattern is looked for anywhere in the cell when the start-anchored match fails,
//   b. the title when the id is alone in its cell or its tab stop (`QPP-075-1` | `Control of Documents` | `Issued by: ...`),
//   c. text glued with no separator (`Quality ManualEffective 9/1/2026`: two runs, two content controls),
//   d. the font hint when the metric-compatible face is already installed (see tests/pdfcopy/fontAlias.test.ts).
import { describe, expect, it } from 'vitest';
import { defaultMetadata, readHeaderBlock, resolveBlocks, type MetaBlock, type MetadataConfig } from '../../src/index.js';
import { unglue } from '../../src/metaRead.js';
import { readDocxBlocks } from '../../src/metaSource.js';
import { docxFixture, hdrPart } from '../extract/helpers.js';

const ID = '([A-Z]{2,5}-\\d{2,6}(?:-\\d+)*(?:-[A-Z]\\d+)?)';
const UNL: MetadataConfig = { fields: { doc_id: { pattern: ID, unlabelled: 'first-cell' }, title: { unlabelled: 'first-cell' } } };
const settings = (b: MetadataConfig) => resolveBlocks(b, undefined);
const read = (input: string | readonly MetaBlock[], b?: MetadataConfig) => readHeaderBlock(input, b ? settings(b) : defaultMetadata());
const row = (...cells: string[]): MetaBlock[] => [[cells]];
const TAIL = 'Issued by: Example Co Effective Date: 9/1/2026 Rev. C Pg. 1 of 1 Approved: A. Jones';

describe('a. the id in the middle of the first cell', () => {
  it('found with the field\'s own pattern (group 1) when the start-anchored match fails; the labels around it are read as before; no title is taken from such a cell', () => {
    const r = read(row('Issued by: QA QPP-083-1-F1 Revision: A', 'Effective Date: 9/1/2026'), UNL);
    expect(r.fields).toMatchObject({ doc_id: 'QPP-083-1-F1', revision: 'A', effective_date: '2026-09-01' }); expect(r.fields).not.toHaveProperty('title');
    expect(read(row('Controlled copy of document QPP-100-2 Revision: B'), UNL).fields).toMatchObject({ doc_id: 'QPP-100-2', revision: 'B' });
    expect(read(['Quality department form QPP-083-1-F1', 'Revision: A'], UNL).fields).toMatchObject({ doc_id: 'QPP-083-1-F1', revision: 'A' });   // a text line too
  });
  it('the start of the cell still wins and still gives the title; a word edge is needed on both sides; a labelled id beats it; without the option nothing is read', () => {
    expect(read(row('QPP-075-1 Control of Documents Issued by: A. Jones'), UNL).fields).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents' });
    expect(read(row('see aQPP-075-1 and QPP-075-1X here'), UNL).fields).toEqual({});   // glued to a letter on one side or the other: not an id
    expect(read([[['Issued by: QA QPP-083-1-F1', 'Process No', 'QPP-999']]], UNL).fields.doc_id).toBe('QPP-999');
    expect(read(row('Issued by: QA QPP-083-1-F1 Revision: A')).fields).not.toHaveProperty('doc_id');
    expect(read(row('Issued by: QA QPP-083-1-F1'), { fields: { doc_id: { pattern: ID } } }).fields).not.toHaveProperty('doc_id');   // doc_id with a pattern but no `unlabelled`: as before
  });
  it('the id is also found when the cell has several lines', () => { expect(read(row('Quality form\nFor QPP-083-1-F1 only\nRevision: A'), UNL).fields).toMatchObject({ doc_id: 'QPP-083-1-F1', revision: 'A' }); });
});

describe('b. the title when the id is alone in its cell', () => {
  it('id | title | labels in three cells (or three tab stops of a line): the title is the next text cell, up to the first label', () => {
    expect(read(row('QPP-075-1', 'Control of Documents', TAIL), UNL).fields).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents', effective_date: '2026-09-01', issued_by: 'Example Co', approved: 'A. Jones' });
    expect(read(row('QPP-075-1', '', 'Control of Documents Revision B'), UNL).fields).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents' });   // an empty cell between them
    expect(read(row('QPP-075-1', 'Control of Documents Issued by: A. Jones'), UNL).fields.title).toBe('Control of Documents');
  });
  it('the other shapes of the same header still give the title: id and title in one cell, id and title on two lines, then the labels in the next cell or row', () => {
    for (const b of [row('QPP-075-1 Control of Documents', TAIL), row('QPP-075-1 Control of Documents\n' + TAIL), ['QPP-075-1 Control of Documents ' + TAIL], row('QPP-075-1\nControl of Documents', TAIL), [[['QPP-075-1 Control of Documents'], [TAIL]]] as MetaBlock[]]) expect(read(b, UNL).fields, JSON.stringify(b).slice(0, 60)).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents' });
  });
  it('a next cell that is a label, a pair or a date is not a title', () => {
    expect(read(row('QPP-075-1', 'Issued by: Example Co'), UNL).fields).not.toHaveProperty('title'); expect(read(row('QPP-075-1', 'Revision', 'B'), UNL).fields).not.toHaveProperty('title'); expect(read(row('QPP-075-1', 'Effective Date: 9/1/2026'), UNL).fields).not.toHaveProperty('title');
  });
  it('a docx header with the id, a tab stop and the title is read the same way (the line with tab stops is one row of cells)', () => {
    const part = hdrPart('<w:p><w:r><w:t>QPP-075-1</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>Control of Documents</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>' + TAIL + '</w:t></w:r></w:p>');
    const b = readDocxBlocks(docxFixture({ body: '<w:p/>', headerParts: [part] }), { header: true, page1: false }).header!; expect(read(b, UNL).fields).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents', effective_date: '2026-09-01' });
  });
});

describe('c. text glued with no separator', () => {
  it('unglue puts a space where a known label is glued to the text before it, and only then', () => {
    const rm = defaultMetadata();
    expect(unglue('Quality ManualEffective 9/1/2026', rm)).toBe('Quality Manual Effective 9/1/2026'); expect(unglue('Control of DocumentsRevision B', rm)).toBe('Control of Documents Revision B'); expect(unglue('Example CoIssued by: QA', rm)).toBe('Example Co Issued by: QA');
    expect(unglue('SOP 12Effective Date: 9/1/2026', rm)).toBe('SOP 12 Effective Date: 9/1/2026'); expect(unglue('ManualRev. C', rm)).toBe('Manual Rev. C');
    for (const same of ['Quality Manual Effective 9/1/2026', 'Prevention of Revision', 'The Ownership of the Process', 'iPhoneType', 'Status quo', 'EffectiveDate', 'Revisions are listed below']) expect(unglue(same, rm), same).toBe(same);
  });
  it('a glued label is read as a label: the title ends there, a colon label gives its value', () => {
    expect(read(row('Quality ManualEffective 9/1/2026'), { fields: { title: { unlabelled: 'first-cell' } } }).fields).toEqual({ title: 'Quality Manual' });
    expect(read(row('QPP-075-1 Control of DocumentsRevision B'), UNL).fields).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents' });
    expect(read(row('Quality ManualEffective Date: 9/1/2026 Example CoApproved: A. Jones')).fields).toMatchObject({ effective_date: '2026-09-01', approved: 'A. Jones' });
  });
  it('two runs in two content controls, or either side of an absolute-position tab, are two texts in a docx header', () => {
    const sdt = (t: string): string => `<w:sdt><w:sdtContent><w:r><w:t>${t}</w:t></w:r></w:sdtContent></w:sdt>`;
    const a = readDocxBlocks(docxFixture({ body: '<w:p/>', headerParts: [hdrPart(`<w:p>${sdt('Quality Manual')}${sdt('Effective Date: 9/1/2026')}</w:p>`)] }), { header: true, page1: false }).header!;
    expect(read(a, { fields: { title: { unlabelled: 'first-cell' } } }).fields).toMatchObject({ title: 'Quality Manual', effective_date: '2026-09-01' });
    const b = readDocxBlocks(docxFixture({ body: '<w:p/>', headerParts: [hdrPart('<w:p><w:r><w:t>Quality Manual</w:t></w:r><w:r><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/></w:r><w:r><w:t>Effective Date: 9/1/2026</w:t></w:r></w:p>')] }), { header: true, page1: false }).header!;
    expect(read(b).fields).toMatchObject({ effective_date: '2026-09-01' });
    const split = readDocxBlocks(docxFixture({ body: '<w:p/>', headerParts: [hdrPart('<w:p><w:r><w:t>Effective Da</w:t></w:r><w:r><w:t>te: 9/1/2026</w:t></w:r></w:p>')] }), { header: true, page1: false }).header!; expect(read(split).fields).toMatchObject({ effective_date: '2026-09-01' });   // runs inside one word are NOT separated
  });
});
