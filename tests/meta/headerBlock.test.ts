// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The header-block READER and its settings (pure functions, no file): label / value pairs from table cells and text lines, two-column and four-column header tables, a row of labels over a row of values, merged and multi-line
// cells, noise, dates in all three orders, revision forms, placeholders (template text is never a value), unknown labels, the `metadata` block (labels, addLabels, pattern, type, maps, placeholders, per-library override).
// Every document, name and number here is invented.
import { describe, expect, it } from 'vitest';
import { cleanMetadataBlock, defaultMetadata, isPlaceholder, normalizeDate, normalizeRevision, readHeaderBlock, resolveBlocks, resolveMetadata, type MetaBlock, type MetadataConfig } from '../../src/index.js';

const rm = defaultMetadata();
const read = (input: string | readonly MetaBlock[], block?: MetadataConfig) => readHeaderBlock(input, block ? resolveBlocks(block, undefined) : rm);
const table = (...rows: string[][]): MetaBlock[] => [rows];

describe('label / value pairs from text lines and table cells', () => {
  const cases: Array<[string, string | MetaBlock[], Record<string, string>]> = [
    ['a pipe row (label | value)', 'Revision | B', { revision: 'B' }],
    ['a colon line', 'Effective Date: 03/04/2025', { effective_date: '2025-03-04' }],
    ['a colon line, spaces before the colon, any case', 'REVISION :  b', { revision: 'B' }],
    ['an approval with a date and a name', 'Approved: 2025-03-04 - J. Smith', { approved: '2025-03-04 - J. Smith' }],
    ['three pairs on one line: each value runs to the next label', 'Revision: B   Effective Date: 03/04/2025   Department: Quality Assurance', { revision: 'B', effective_date: '2025-03-04', department: 'Quality Assurance' }],
    ['Process No. / Process # / Process Number / Doc ID / Document No are one field', 'Process No.: QMS-100\nProcess #: IGNORED-2\nDoc ID: IGNORED-3', { doc_id: 'QMS-100' }],
    ['"Number" is read as "No"', 'Document Number: SOP-0042', { doc_id: 'SOP-0042' }],
    ['the field name itself is a label (front matter style)', 'effective_date: 2025-03-04\nissued_by: A. Jones\nreplaces: SOP-0041', { effective_date: '2025-03-04', issued_by: 'A. Jones', replaces: 'SOP-0041' }],
    ['a two-column header table', table(['Process No', 'QMS-1042'], ['Revision', 'B'], ['Effective Date', '03/04/2025'], ['Approved', '2025-03-04 - J. Smith']), { doc_id: 'QMS-1042', revision: 'B', effective_date: '2025-03-04', approved: '2025-03-04 - J. Smith' }],
    ['a four-column header table (label, value, label, value)', table(['Process No', 'QMS-1042', 'Issued', '01/15/2020'], ['Revision', 'B', 'Effective Date', '03/04/2025'], ['Owner', 'Quality Manager', 'Department', 'Quality']), { doc_id: 'QMS-1042', issued_date: '2020-01-15', revision: 'B', effective_date: '2025-03-04', owner: 'Quality Manager', department: 'Quality' }],
    ['labels with a trailing colon in their own cell', table(['Revision:', 'C'], ['Status:', 'Draft']), { revision: 'C', status: 'draft' }],
    ['a row of labels over a row of values', table(['Process No', 'Revision', 'Effective Date'], ['QMS-1042', 'rev c', '4 March 2025']), { doc_id: 'QMS-1042', revision: 'C', effective_date: '2025-03-04' }],
    ['a merged title row above the pairs (empty cells after a spanning cell)', table(['Example Co Document Control', '', '', ''], ['Process No', 'QMS-7', 'Revision', 'D']), { doc_id: 'QMS-7', revision: 'D' }],
    ['a value cell that spans two columns (empty cell after it)', table(['Title', 'Gauge Calibration', '', ''], ['Owner', 'Quality Manager', '', '']), { title: 'Gauge Calibration', owner: 'Quality Manager' }],
    ['an empty cell between the label and its value', table(['Revision', '', 'B']), { revision: 'B' }],
    ['a multi-line cell: label, then value on the next line', table(['Revision\nB', 'Status\nIn Review']), { revision: 'B', status: 'in_review' }],
    ['a label that wraps in a narrow cell is one label (Effective / Date, Process / No.)', table(['Effective\nDate', '03/04/2025', 'Process\nNo.', 'QMS-12']), { doc_id: 'QMS-12', effective_date: '2025-03-04' }],
    ['a wrapped label with its value in the next cell of the row below', table(['Revision\nLevel', 'Document\nStatus'], ['C', 'Draft']), { revision: 'C', status: 'draft' }],
    ['a multi-line cell: a label with a colon and the value on the next line', table(['Approved:\nJ. Smith']), { approved: 'J. Smith' }],
    ['a multi-line cell with several colon lines', table(['Revision: B\nEffective: 03/04/2025\nDept: QA']), { revision: 'B', effective_date: '2025-03-04', department: 'QA' }],
    ['a label alone on a line, its value on the next line', ['Revision', 'B', 'Status', 'Effective'], { revision: 'B', status: 'effective' }],
    ['a label and its value in one run with no colon (the shape of the value decides): date and revision', 'Revision B Effective Date 03/04/2025', { revision: 'B', effective_date: '2025-03-04' }],
    ['Supersedes / Supercedes / Replaces are one field', 'Supercedes: QMS-100 Rev A', { replaces: 'QMS-100 Rev A' }],
    ['Class and Document Type', table(['Document Type', 'Work Instruction']), { class: 'work instruction' }],
    ['a value spelled like a label: "Status | Effective" is a status, not an effective date', table(['Status', 'Effective']), { status: 'effective' }],
    ['... also when another pair follows it in the row', table(['Status', 'Effective', 'Effective Date', '2025-03-04']), { status: 'effective', effective_date: '2025-03-04' }],
    ['... and "Approved" as a status value on its own line', ['Status', 'Approved'], { status: 'Approved' }],
    ['a row of labels over values is NOT read with one label as the value of the next', table(['Status', 'Effective Date'], ['Draft', '03/04/2025']), { status: 'draft', effective_date: '2025-03-04' }],
  ];
  for (const [name, input, want] of cases) it(name, () => { expect(read(input as string | MetaBlock[]).fields).toEqual(want); });

  it('noise is ignored: unknown labels, page numbers, a company name, prose', () => {
    const r = read(table(['Fruit', 'Apple'], ['Page 1 of 3', ''], ['Example Co', 'Confidential'], ['Colour', 'red']));
    expect(r.fields).toEqual({}); expect(r.placeholders).toEqual([]); expect(r.found).toBe(false);
    expect(read('The quarterly review took place in March and nobody wrote down who approved the minutes.\nWe discussed status updates.').fields).toEqual({});
  });
  it('a revision-history table is not the header of the document', () => {
    const r = read(table(['Rev', 'Date', 'Description', 'Author'], ['A', '01/02/2020', 'Initial release', 'J. Smith'], ['B', '03/04/2025', 'Updated limits', 'A. Jones']));
    expect(r.fields).toEqual({}); expect(r.found).toBe(false);
  });
  it('the first value of a field wins; a later label of the same field does not overwrite it', () => { expect(read('Revision: B\nRevision: C').fields).toEqual({ revision: 'B' }); });
  it('the order of the fields in the result is the order of the settings, not of the text', () => { expect(Object.keys(read('Status: Draft\nRevision: B\nProcess No: QMS-9').fields)).toEqual(['doc_id', 'revision', 'status']); });
});

describe('dates', () => {
  const cases: Array<[string, 'mdy' | 'dmy' | 'ymd', string | null]> = [
    ['03/04/2025', 'mdy', '2025-03-04'], ['03/04/2025', 'dmy', '2025-04-03'], ['25/03/04', 'ymd', '2025-03-04'], ['3/4/25', 'mdy', '2025-03-04'], ['3.4.25', 'dmy', '2025-04-03'],
    ['13/04/2025', 'mdy', '2025-04-13'], ['04/13/2025', 'dmy', '2025-04-13'],   // impossible in the stated order, possible the other way: read the other way
    ['2025-03-04', 'dmy', '2025-03-04'], ['2025/3/4', 'mdy', '2025-03-04'], ['20250304', 'mdy', '2025-03-04'],
    ['4 March 2025', 'mdy', '2025-03-04'], ['March 4, 2025', 'dmy', '2025-03-04'], ['Mar 4th, 2025', 'mdy', '2025-03-04'], ['04-Mar-25', 'mdy', '2025-03-04'], ['4th of March 2025', 'mdy', '2025-03-04'], ['Sept 9 2024', 'mdy', '2024-09-09'],
    ['1/2/70', 'mdy', '1970-01-02'], ['1/2/69', 'mdy', '2069-01-02'],
    ['03/04/2025 (rev B)', 'mdy', '2025-03-04'], ['effective 2025-03-04 per memo', 'mdy', '2025-03-04'],
    ['02/30/2025', 'mdy', null], ['31/04/2025', 'dmy', null], ['2025-13-01', 'mdy', null], ['sometime in spring', 'mdy', null], ['', 'mdy', null], ['MM/DD/YYYY', 'mdy', null],
  ];
  for (const [input, order, want] of cases) it(`${JSON.stringify(input)} (${order}) -> ${want}`, () => { expect(normalizeDate(input, order)).toBe(want); });
  it('the dateOrder setting changes how a field of the header is read, and the text as written is kept in `raw`', () => {
    expect(read('Effective Date: 03/04/2025', { dateOrder: 'dmy' })).toMatchObject({ fields: { effective_date: '2025-04-03' }, raw: { effective_date: '03/04/2025' } });
    expect(read('Effective Date: 25.03.04', { dateOrder: 'ymd' }).fields).toEqual({ effective_date: '2025-03-04' });
  });
  it('a date field with text that is no date is not set; the text is kept in `raw` and it is not a placeholder', () => { expect(read('Effective Date: after the audit')).toMatchObject({ fields: {}, raw: { effective_date: 'after the audit' }, placeholders: [] }); });
});

describe('revisions', () => {
  const cases: Array<[string, string | null]> = [['B', 'B'], ['b', 'B'], ['Rev B', 'B'], ['REV. C', 'C'], ['Revision: d', 'D'], ['Revision Level B', 'B'], ['Rev No. 3', '3'], ['02', '02'], ['2.1', '2.1'], ['A1', 'A1'], ['AA', 'AA'], ['B (03/04/2025)', 'B'], ['C - released', 'C'], ['Rev 0', '0'],
    ['Draft', null], ['Original', null], ['Revision', null], ['', null]];
  for (const [input, want] of cases) it(`${JSON.stringify(input)} -> ${want}`, () => { expect(normalizeRevision(input)).toBe(want); });
  it('the raw text is kept when reading changed it', () => { expect(read('Revision: Rev. b')).toMatchObject({ fields: { revision: 'B' }, raw: { revision: 'Rev. b' } }); });
  it('a revision that is not a token is not set and not a placeholder', () => { expect(read('Revision: Original issue')).toMatchObject({ fields: {}, raw: { revision: 'Original issue' }, placeholders: [] }); });
});

describe('placeholders: template text is never reported as a value', () => {
  const ph: Array<[string, string]> = [['doc_id', '000'], ['doc_id', '0000'], ['doc_id', '00-000'], ['doc_id', 'XXX'], ['doc_id', 'XX-XXX'], ['doc_id', '###'], ['doc_id', '____'], ['doc_id', 'TBD'], ['doc_id', 'tba'], ['doc_id', 'N/A'], ['doc_id', 'n.a.'], ['doc_id', '-'], ['doc_id', '{{doc_id}}'], ['doc_id', 'QMS-{{number}}'], ['doc_id', '[Insert number]'], ['doc_id', '<number>'], ['doc_id', 'Click or tap here to enter text.'], ['doc_id', 'Choose an item.'],
    ['effective_date', 'MM/DAY/YEAR'], ['effective_date', 'MM/DD/YYYY'], ['effective_date', 'DD-MON-YYYY'], ['effective_date', 'YYYY-MM-DD'], ['effective_date', 'mm/dd/yy'], ['effective_date', '00/00/0000'], ['effective_date', 'Click or tap to enter a date.'], ['effective_date', 'Date'],
    ['revision', 'XXX'], ['revision', 'TBD'], ['revision', '[Rev]'], ['owner', 'N/A'], ['replaces', 'None'], ['status', 'TBD'], ['title', '{{title}}']];
  for (const [field, value] of ph) it(`${field}: ${JSON.stringify(value)} is a placeholder`, () => {
    const r = read(table([field === 'doc_id' ? 'Process No' : field === 'effective_date' ? 'Effective Date' : field === 'revision' ? 'Revision' : field === 'owner' ? 'Owner' : field === 'replaces' ? 'Replaces' : field === 'status' ? 'Status' : 'Title', value]));
    expect(r.fields).toEqual({}); expect(r.placeholders).toEqual([field]); expect(r.raw).toEqual({});
  });
  const real: Array<[string, string, string]> = [['Process No', 'QMS-0', 'QMS-0'], ['Process No', '1000', '1000'], ['Process No', 'X-100', 'X-100'], ['Revision', '0', '0'], ['Revision', '00', '00'], ['Revision', 'M', 'M'], ['Department', 'Maintenance', 'Maintenance'], ['Owner', 'Naomi Tan', 'Naomi Tan']];
  for (const [label, value, want] of real) it(`${label}: ${JSON.stringify(value)} is a real value`, () => { const r = read(table([label, value])); expect(Object.values(r.fields)).toEqual([want]); expect(r.placeholders).toEqual([]); });

  it('a header that is all placeholders gives no field and lists them (a template)', () => {
    const r = read(table(['Process No', '000', 'Issued', 'MM/DAY/YEAR'], ['Revision', 'XXX', 'Effective Date', 'MM/DD/YYYY'], ['Approved', 'TBD', 'Owner', '[Name]']));
    expect(r.fields).toEqual({}); expect(r.placeholders.sort()).toEqual(['approved', 'doc_id', 'effective_date', 'issued_date', 'owner', 'revision']); expect(r.found).toBe(true);
  });
  it('a real value in a later cell of the same field beats an earlier placeholder', () => { expect(read('Process No: 000\nProcess No: QMS-55')).toMatchObject({ fields: { doc_id: 'QMS-55' }, placeholders: [] }); });
  it('your own placeholders are added to the built-in ones: a plain text (whole value, any case) or /regex/flags', () => {
    const b: MetadataConfig = { placeholders: ['to be assigned', '/^pending\\b/'] };
    expect(read(table(['Process No', 'To Be Assigned'], ['Owner', 'pending selection'], ['Department', 'Quality']), b)).toMatchObject({ fields: { department: 'Quality' }, placeholders: ['doc_id', 'owner'] });
    expect(read(table(['Process No', '000']), b).placeholders).toEqual(['doc_id']);   // the built-ins still apply
  });
  it('defaultPlaceholders: false turns the built-in ones off', () => { expect(read(table(['Process No', '000']), { defaultPlaceholders: false })).toMatchObject({ fields: { doc_id: '000' }, placeholders: [] }); });
  it('isPlaceholder answers for a value and a field type', () => { expect(isPlaceholder('000', 'string')).toBe(true); expect(isPlaceholder('0', 'revision')).toBe(false); expect(isPlaceholder('QMS-100', 'string')).toBe(false); });
});

describe('the metadata block: labels, pattern, type, maps, fields, per-library override', () => {
  it('labels REPLACE the default labels of a field; addLabels add to them', () => {
    expect(read('Document No: A-1\nPlan Ref: P-9', { fields: { doc_id: { labels: ['Plan Ref'] } } }).fields).toEqual({ doc_id: 'P-9' });
    expect(read('Document No: A-1', { fields: { doc_id: { addLabels: ['Plan Ref'] } } }).fields).toEqual({ doc_id: 'A-1' });
    expect(read('Plan Ref: P-9', { fields: { doc_id: { addLabels: ['Plan Ref'] } } }).fields).toEqual({ doc_id: 'P-9' });
  });
  it('a pattern must match: it picks the value out of a longer text (capture group 1, else the match) and refuses a value that does not fit', () => {
    const b: MetadataConfig = { fields: { doc_id: { pattern: '[A-Z]{2,4}-\\d{3,6}' } } };
    expect(read('Process No: see QMS-1042 (draft)', b).fields).toEqual({ doc_id: 'QMS-1042' });
    expect(read('Process No: n/a', b).placeholders).toEqual(['doc_id']);
    expect(read('Process No: 12', b)).toMatchObject({ fields: {}, raw: { doc_id: '12' }, placeholders: [] });
    expect(read('Process No: QMS-1042', { fields: { doc_id: { pattern: '^(?:QMS|SOP)-(\\d+)$' } } }).fields).toEqual({ doc_id: '1042' });
  });
  it('a pattern that is not a regular expression is reported and the field is read without it', () => {
    const res = resolveBlocks({ fields: { doc_id: { pattern: '[A-' } } }, undefined); expect(res.problems.join()).toMatch(/pattern is not a valid regular expression/);
    expect(readHeaderBlock('Process No: A-1', res).fields).toEqual({ doc_id: 'A-1' });
  });
  it('type makes a field of yours a date or a revision; fields of your own have their own labels and the field name as a label', () => {
    const b: MetadataConfig = { fields: { review_due: { labels: ['Next Review'], type: 'date' }, grade: { type: 'revision' } } };
    expect(read('Next Review: 15 June 2026\ngrade: g', b).fields).toEqual({ review_due: '2026-06-15', grade: 'G' });
  });
  it('a field switched off with false is not read; the built-in labels of the others still work', () => { expect(read('Owner: A. Jones\nStatus: Draft', { fields: { owner: false } }).fields).toEqual({ status: 'draft' }); });
  it('statusMap and classMap are laid over the built-in ones, case-insensitively; a status with no entry stays as written', () => {
    const b: MetadataConfig = { statusMap: { Released: 'effective', 'Awaiting sign-off': 'in_review', 'Out of date': 'superseded' }, classMap: { 'Quality Manual': 'QMS' } };
    expect(read('Status: released', b).fields).toEqual({ status: 'effective' }); expect(read('Status: Awaiting sign-off', b).fields).toEqual({ status: 'in_review' }); expect(read('Status: Under Review', b).fields).toEqual({ status: 'in_review' });
    expect(read('Status: Frozen', b)).toMatchObject({ fields: { status: 'Frozen' } }); expect(read('Class: quality manual\nType: SOP', b).fields).toEqual({ class: 'QMS' });
    expect(read('Class: Standard Operating Procedure').fields).toEqual({ class: 'SOP' }); expect(read('Class: WI').fields).toEqual({ class: 'work instruction' });
  });
  it('a library block lays over the top-level block field by field; metadata: false switches a library off; no block anywhere = no metadata', () => {
    const top: MetadataConfig = { dateOrder: 'dmy', fields: { doc_id: { labels: ['Plan Ref'], pattern: 'P-\\d+' }, owner: { labels: ['Steward'] } }, placeholders: ['pending'] };
    const own: MetadataConfig = { fields: { doc_id: { labels: ['Doc Ref'] }, owner: false, status: { addLabels: ['State'] } }, placeholders: ['later'] };
    const m = resolveMetadata({ metadata: top }, { metadata: own })!;
    expect(m.dateOrder).toBe('dmy'); expect(m.byName.get('doc_id')!.labels).toContain('Doc Ref'); expect(m.byName.get('doc_id')!.labels).not.toContain('Plan Ref'); expect(m.byName.get('doc_id')!.patternSource).toBe('P-\\d+');
    expect(m.byName.has('owner')).toBe(false); expect(m.byName.get('status')!.labels).toEqual(expect.arrayContaining(['Status', 'State']));
    expect(readHeaderBlock('Doc Ref: P-12\nState: Draft\nOwner: A. Jones', m).fields).toEqual({ doc_id: 'P-12', status: 'draft' });
    expect(isPlaceholder('pending', 'string', m)).toBe(true); expect(isPlaceholder('later', 'string', m)).toBe(true);
    expect(resolveMetadata({ metadata: top }, { metadata: false })).toBeNull(); expect(resolveMetadata({}, {})).toBeNull();
    expect(resolveMetadata({}, { metadata: {} })).not.toBeNull(); expect(resolveMetadata({ metadata: {} }, {})).not.toBeNull();
    expect(resolveMetadata({ metadata: {} }, { builtin: true })).toBeNull(); expect(resolveMetadata({ metadata: {} }, { builtin: true, metadata: {} })).not.toBeNull();   // the built-in docs are left out of a top-level block
    expect(resolveMetadata({ metadata: top }, { metadata: own })).toBe(m);   // the same settings are compiled once
    expect(resolveMetadata({}, { metadata: { fields: { doc_id: { pattern: 'x' } } } })!.sig).not.toBe(resolveMetadata({}, { metadata: {} })!.sig);   // the signature changes with the settings
  });
  it('cleaning a block reports mistakes instead of replacing them with defaults', () => {
    const c = cleanMetadataBlock({ sources: ['header', 'footer'], dateOrder: 'ydm', fields: { 'bad name': {}, owner: 5, doc_id: { labels: 'x' } }, wat: 1 }) as MetadataConfig;
    expect(c.sources).toEqual(['header']); expect(c._problems!.join('\n')).toMatch(/unknown source "footer"/); expect(c._problems!.join('\n')).toMatch(/dateOrder/); expect(c._problems!.join('\n')).toMatch(/unknown key "wat"/); expect(c._problems!.join('\n')).toMatch(/field name "bad name"/); expect(c._problems!.join('\n')).toMatch(/field "owner" must be an object/);
    expect(cleanMetadataBlock(true)).toEqual({}); expect(cleanMetadataBlock(false)).toBe(false); expect(cleanMetadataBlock(undefined)).toBeUndefined(); expect((cleanMetadataBlock('yes') as MetadataConfig)._problems!.length).toBe(1);
    expect(cleanMetadataBlock(cleanMetadataBlock({ sources: ['nope'] }))).toMatchObject({ _problems: [expect.stringMatching(/unknown source "nope"/)] });   // cleaning twice keeps what was found, adds nothing
  });
});
