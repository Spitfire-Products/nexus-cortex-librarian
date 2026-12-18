// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The metadata items of the 0.6.1 round (all from field data, structure only; every name and number is invented):
//   1. an id and a title with no label, at the start of the first cell of the header block (`unlabelled: "first-cell"`),
//   2. `patternMode: "prefer"` (a labelled value that does not fit the pattern is kept and flagged, not dropped),
//   3. `Date` as the label of effective_date for a form that has no `Effective` label,
//   4. `meta.blank_template`, `meta.revisionIsDefault` and the `blank_template` filter,
//   5. the spreadsheet recipe: scripts/csv-to-sidecar.mjs and the 15-line script of the README.
// Defaults stay what they were: a block with none of the new options reads exactly as before (the earlier tests are untouched).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanMetadataBlock, createLibrarian, defaultMetadata, interpretSources, LibrarianError, readHeaderBlock, resolveBlocks, type Librarian, type MetaBlock, type MetadataConfig } from '../../src/index.js';
import { documentsCsv, formatDocuments } from '../../src/documents.js';
import { parseMetaFlags, validateMetaFilter } from '../../src/metaFilter.js';
import { resetCaches } from '../../src/store.js';
import { metaPerf } from '../../src/metaPhase.js';
import { metaPath } from '../../src/metaStore.js';
import { docxFixture, hdrPart, hdrTable, wp } from '../extract/helpers.js';
import { makeMetaWorld, SOPS, type MetaWorld } from './metaWorld.js';

const table = (...rows: string[][]): MetaBlock[] => [rows];
const settings = (b: MetadataConfig) => resolveBlocks(b, undefined);
const read = (input: string | readonly MetaBlock[], b?: MetadataConfig) => readHeaderBlock(input, b ? settings(b) : defaultMetadata());
const ID = '([A-Z]{2,5}-\\d{2,6}(?:-\\d+)?)';   // the id of the invented layout: QPP-075-1
const UNL: MetadataConfig = { fields: { doc_id: { pattern: ID, unlabelled: 'first-cell' }, title: { unlabelled: 'first-cell' } } };

describe('unlabelled: "first-cell" (an id and a title at the start of the first cell, no label)', () => {
  const cases: Array<[string, MetaBlock[], Record<string, string>]> = [
    ['the layout of the field data: id, title, then `Issued by:` in the same cell', table(['QPP-075-1 Control of Documents Issued by: Example Co Quality', 'Revision', 'B']), { doc_id: 'QPP-075-1', title: 'Control of Documents', issued_by: 'Example Co Quality', revision: 'B' }],
    ['the same cell as lines of a multi-paragraph cell', table(['QPP-075-1 Control of Documents\nIssued by: Example Co Quality', 'Revision', 'B']), { doc_id: 'QPP-075-1', title: 'Control of Documents', issued_by: 'Example Co Quality', revision: 'B' }],
    ['the id and the title on two lines', table(['QPP-075-1\nControl of Documents']), { doc_id: 'QPP-075-1', title: 'Control of Documents' }],
    ['the title ends at `Effective` followed by a date', table(['QPP-075-1 Control of Documents Effective 03/04/2025']), { doc_id: 'QPP-075-1', title: 'Control of Documents' }],
    ['the title ends at `Revision` followed by a revision', table(['QPP-075-1 Control of Documents Revision B']), { doc_id: 'QPP-075-1', title: 'Control of Documents' }],
    ['the title ends at a date or revision label at the very end (the value is in the next cell)', table(['QPP-075-1 Control of Documents Effective', '03/04/2025']), { doc_id: 'QPP-075-1', title: 'Control of Documents' }],
    ['a word that is also a label stays in the title when nothing marks it as one', table(['QPP-075-2 Approved Supplier List Revision C']), { doc_id: 'QPP-075-2', title: 'Approved Supplier List' }],
    ['a colon, a dash or a bar after the id', table(['QPP-075-1: Control of Documents']), { doc_id: 'QPP-075-1', title: 'Control of Documents' }],
    ['... a dash', table(['QPP-075-1 - Control of Documents']), { doc_id: 'QPP-075-1', title: 'Control of Documents' }],
    ['... a bar', table(['QPP-075-1 | Control of Documents']), { doc_id: 'QPP-075-1', title: 'Control of Documents' }],
    ['the first LINE of a text block (page 1 of a PDF read as text)', ['QPP-075-1 Control of Documents', 'Revision: B'], { doc_id: 'QPP-075-1', title: 'Control of Documents', revision: 'B' }],
    ['a company name in the first cell is not an "<ID> <title>" cell: nothing is read from it', table(['Example Co Quality System'], ['Revision', 'B']), { revision: 'B' }],
    ['the pattern is too narrow for the id (it would cut `QPP-075-1` to `QPP-075`): the id ends where a word does, so nothing is read', table(['QPP-075-1 Control of Documents']), {}],
  ];
  for (const [name, blocks, want] of cases) it(name, () => {
    const narrow = name.startsWith('the pattern is too narrow');
    expect(read(blocks, narrow ? { fields: { doc_id: { pattern: '[A-Z]{3}-\\d{3}', unlabelled: 'first-cell' }, title: { unlabelled: 'first-cell' } } } : UNL).fields).toEqual(want);
  });
  it('the provenance is the source the block came from, and `raw` is the first line as written', () => {
    const m = interpretSources(settings(UNL), { header: table(['QPP-075-1 Control of Documents Issued by: Example Co Quality']) }).meta;
    expect(m).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents', provenance: { doc_id: 'header', title: 'header', issued_by: 'header' }, raw: { doc_id: 'QPP-075-1 Control of Documents Issued by: Example Co Quality', title: 'QPP-075-1 Control of Documents Issued by: Example Co Quality' } });
    expect(interpretSources(settings(UNL), { page1: table(['QPP-075-1 Control of Documents']) }).meta.provenance).toEqual({ doc_id: 'page1', title: 'page1' });
  });
  it('a labelled value wins; a placeholder in a label does not beat a real unlabelled id', () => {
    expect(read(table(['QPP-075-1 Control of Documents'], ['Process No', 'QPP-999']), UNL).fields).toEqual({ doc_id: 'QPP-999', title: 'Control of Documents' });
    expect(read(table(['QPP-075-1 Control of Documents'], ['Process No', '000']), UNL)).toMatchObject({ fields: { doc_id: 'QPP-075-1' }, placeholders: [] });
    expect(read(table(['QPP-075-1 Control of Documents'], ['Title', 'Document Control']), UNL).fields).toEqual({ doc_id: 'QPP-075-1', title: 'Document Control' });
  });
  it('an unlabelled id that is a placeholder is reported as one', () => { expect(read(table(['000 Procedure Template']), { fields: { doc_id: { pattern: '([A-Z]{2,5}-\\d+|\\d{3})', unlabelled: 'first-cell' }, title: { unlabelled: 'first-cell' } } })).toMatchObject({ fields: { title: 'Procedure Template' }, placeholders: ['doc_id'] }); });
  it('title alone: the id is taken off the front when the doc_id pattern finds one; with no doc_id pattern the whole first line up to the first label is the title', () => {
    expect(read(table(['QPP-075-1 Control of Documents Issued by: A. Jones']), { fields: { doc_id: { pattern: ID }, title: { unlabelled: 'first-cell' } } }).fields).toEqual({ title: 'Control of Documents', issued_by: 'A. Jones' });
    expect(read(table(['Control of Documents Revision B']), { fields: { title: { unlabelled: 'first-cell' } } }).fields).toEqual({ title: 'Control of Documents' });
  });
  it('without the option nothing is read from a first cell (the default is what it was)', () => { expect(read(table(['QPP-075-1 Control of Documents Issued by: Example Co Quality'])).fields).toEqual({ issued_by: 'Example Co Quality' }); });
  it('a mistake in the option is reported and the option is not used: other fields, a value that is not first-cell, doc_id with no pattern', () => {
    const c = cleanMetadataBlock({ fields: { owner: { unlabelled: 'first-cell' }, doc_id: { unlabelled: 'last-cell' }, title: { patternMode: 'sometimes' } } }) as MetadataConfig;
    expect(c._problems!.join('\n')).toMatch(/field "owner": unlabelled is only for doc_id and title/); expect(c._problems!.join('\n')).toMatch(/field "doc_id": unlabelled must be "first-cell"/); expect(c._problems!.join('\n')).toMatch(/field "title": patternMode must be require or prefer/);
    const noPattern = settings({ fields: { doc_id: { unlabelled: 'first-cell' } } }); expect(noPattern.problems.join('\n')).toMatch(/doc_id": unlabelled needs a pattern/); expect(noPattern.unlabelled).toBeNull();
  });
  it('the signature changes with the option, and a block without any of the new options keeps the signature layout of its fields', () => {
    expect(settings(UNL).sig).not.toBe(settings({ fields: { doc_id: { pattern: ID } } }).sig); expect(settings({ fields: { doc_id: { pattern: ID, patternMode: 'prefer' } } }).sig).not.toBe(settings({ fields: { doc_id: { pattern: ID } } }).sig);
    expect(settings({ fields: { doc_id: { pattern: ID, patternMode: 'require' } } }).sig).toBe(settings({ fields: { doc_id: { pattern: ID } } }).sig);   // ("require" is the default: spelling it out changes nothing)
  });
});

describe('patternMode: "prefer"', () => {
  const P = { fields: { doc_id: { pattern: '[A-Z]{2,4}-\\d{3,6}' } } } as const;
  const prefer: MetadataConfig = { fields: { doc_id: { pattern: '[A-Z]{2,4}-\\d{3,6}', patternMode: 'prefer' } } };
  it('the default (require) is the old behaviour: a labelled value that does not fit is dropped and kept in raw', () => { expect(read('Process No: 12', P)).toMatchObject({ fields: {}, raw: { doc_id: '12' }, placeholders: [] }); expect(read('Process No: 12', { fields: { doc_id: { ...P.fields.doc_id, patternMode: 'require' } } })).toMatchObject({ fields: {}, raw: { doc_id: '12' } }); });
  it('prefer keeps the value that does not fit, and flags it; a value that fits is not flagged; the pattern still picks the value out of a longer text', () => {
    expect(read('Process No: 12', prefer)).toMatchObject({ fields: { doc_id: '12' }, patternMiss: ['doc_id'] });
    expect(read('Process No: QPP-1042', prefer)).toMatchObject({ fields: { doc_id: 'QPP-1042' } }); expect(read('Process No: QPP-1042', prefer)).not.toHaveProperty('patternMiss');
    expect(read('Process No: see QMS-1042 (draft)', prefer)).toMatchObject({ fields: { doc_id: 'QMS-1042' } }); expect(read('Process No: see QMS-1042 (draft)', prefer)).not.toHaveProperty('patternMiss');
    expect(read('Process No: SOP 77 A', prefer)).toMatchObject({ fields: { doc_id: 'SOP 77 A' }, patternMiss: ['doc_id'] });
  });
  it('a placeholder is still a placeholder, a date or revision field still has to be one, and a value over the length limit is still refused', () => {
    expect(read('Process No: TBD', prefer)).toMatchObject({ fields: {}, placeholders: ['doc_id'] });
    const d: MetadataConfig = { fields: { effective_date: { pattern: '\\d{4}-\\d{2}-\\d{2}', patternMode: 'prefer' } } };
    expect(read('Effective Date: 03/04/2025', d)).toMatchObject({ fields: { effective_date: '2025-03-04' }, patternMiss: ['effective_date'] }); expect(read('Effective Date: after the audit', d)).toMatchObject({ fields: {}, raw: { effective_date: 'after the audit' } });
  });
  it('in a document: meta.patternMiss names the fields (and only then); a sidecar value goes through the same rule', () => {
    const rm = settings(prefer);
    expect(interpretSources(rm, { header: table(['Process No', '12'], ['Revision', 'B']) }).meta).toMatchObject({ doc_id: '12', patternMiss: ['doc_id'] });
    expect(interpretSources(rm, { header: table(['Process No', 'QPP-1042']) }).meta).not.toHaveProperty('patternMiss');
    expect(interpretSources(rm, { sidecar: { doc_id: 'x-12' } }).meta).toMatchObject({ doc_id: 'x-12', patternMiss: ['doc_id'], provenance: { doc_id: 'sidecar' } });
  });
  it('a library block can switch it on over a top-level pattern; with no pattern anywhere it is reported', () => {
    const m = resolveBlocks({ fields: { doc_id: { pattern: 'ABC-\\d+' } } }, { fields: { doc_id: { patternMode: 'prefer' } } }); expect(readHeaderBlock('Process No: 77', m)).toMatchObject({ fields: { doc_id: '77' }, patternMiss: ['doc_id'] });
    expect(settings({ fields: { doc_id: { patternMode: 'prefer' } } }).problems.join('\n')).toMatch(/patternMode "prefer" has no effect without a pattern/);
  });
});

describe('Date as the label of effective_date when the header has no Effective label (forms)', () => {
  const cases: Array<[string, string | MetaBlock[], Record<string, string>, MetadataConfig?]> = [
    ['a form with only `Date:`', 'Date: 03/04/2025', { effective_date: '2025-03-04' }],
    ['a `Date | value` row of a header table next to other pairs', table(['Prepared By', 'A. Jones'], ['Date', '03/04/2025']), { issued_by: 'A. Jones', effective_date: '2025-03-04' }],
    ['an Effective label wins and `Date` is not used', 'Effective Date: 01/02/2020\nDate: 03/04/2025', { effective_date: '2020-01-02' }],
    ['an Effective label with template text is still "the header has the label": `Date` is not used', 'Effective Date: MM/DD/YYYY\nDate: 03/04/2025', {}],
    ['an Effective label whose text is not a date: `Date` is not used', 'Effective: after the audit\nDate: 03/04/2025', {}],
    ['a revision-history table is not a header (its Date column is not a label)', table(['Rev', 'Date', 'Description', 'Author'], ['A', '01/02/2020', 'Initial release', 'J. Smith']), {}],
    ['labels of your own for effective_date replace the defaults, and `Date` with them', 'Date: 03/04/2025', {}, { fields: { effective_date: { labels: ['In Force From'] } } }],
    ['addLabels keeps the default labels, and `Date` is one of them', 'Date: 03/04/2025', { effective_date: '2025-03-04' }, { fields: { effective_date: { addLabels: ['In Force From'] } } }],
    ['the field switched off: nothing', 'Date: 03/04/2025', {}, { fields: { effective_date: false } }],
  ];
  for (const [name, input, want, block] of cases) it(name, () => { expect(read(input, block).fields).toEqual(want); });
  it('across sources: a real Effective label on page 1 beats a `Date` in the header; `Date` is the fallback only when no source has an Effective label', () => {
    const rm = defaultMetadata();
    expect(interpretSources(rm, { header: table(['Date', '01/02/2020']), page1: table(['Effective Date', '2025-03-04']) }).meta).toMatchObject({ effective_date: '2025-03-04', provenance: { effective_date: 'page1' } });
    expect(interpretSources(rm, { header: table(['Date', '01/02/2020']), page1: table(['Revision', 'B']) }).meta).toMatchObject({ effective_date: '2020-01-02', provenance: { effective_date: 'header' } });
    expect(interpretSources(rm, { sidecar: { effective_date: '2024-12-31' }, header: table(['Date', '01/02/2020']) }).meta).toMatchObject({ effective_date: '2024-12-31', provenance: { effective_date: 'sidecar' } });
  });
  it('the second reading takes effective_date only: no other field changes', () => { expect(interpretSources(defaultMetadata(), { header: table(['Process No', 'FRM-9', 'Date', '03/04/2025']) }).meta).toMatchObject({ doc_id: 'FRM-9', effective_date: '2025-03-04' }); });
});

describe('blank_template and revisionIsDefault', () => {
  const rm = defaultMetadata();
  const meta = (...rows: string[][]) => interpretSources(rm, { header: table(...rows) }).meta;
  it('doc_id and every date are placeholders or absent and one placeholder was seen: blank_template', () => {
    expect(meta(['Process No', '000', 'Issued', 'MM/DAY/YEAR'], ['Revision', 'XXX', 'Effective Date', 'MM/DD/YYYY'], ['Approved', 'TBD', 'Owner', '[Name]'])).toMatchObject({ blank_template: true });
    expect(meta(['Process No', '000'], ['Department', 'Quality'])).toMatchObject({ blank_template: true, department: 'Quality' });   // (other fields may have values)
    expect(meta(['Effective Date', 'MM/DD/YYYY'])).toMatchObject({ blank_template: true });   // (no doc_id label at all: absent)
  });
  it('not blank: a real doc_id, a real date, no placeholder seen', () => {
    expect(meta(['Process No', 'QMS-1', 'Effective Date', 'MM/DD/YYYY'])).not.toHaveProperty('blank_template');
    expect(meta(['Process No', '000', 'Effective Date', '03/04/2025'])).not.toHaveProperty('blank_template');
    expect(meta(['Process No', '000', 'Issued', '01/15/2020'])).not.toHaveProperty('blank_template');
    expect(meta(['Revision', 'B'])).not.toHaveProperty('blank_template'); expect(interpretSources(rm, {}).meta).not.toHaveProperty('blank_template');
    expect(interpretSources(rm, { sidecar: { doc_id: 'QMS-1' }, header: table(['Effective Date', 'MM/DD/YYYY']) }).meta).not.toHaveProperty('blank_template');
  });
  it('a date field of your own counts as a date field', () => {
    const r = settings({ fields: { review_due: { labels: ['Next Review'], type: 'date' } } });
    expect(interpretSources(r, { header: table(['Process No', '000'], ['Next Review', '15 June 2026']) }).meta).not.toHaveProperty('blank_template'); expect(interpretSources(r, { header: table(['Process No', '000'], ['Next Review', 'TBD']) }).meta).toMatchObject({ blank_template: true });
  });
  it('revisionIsDefault: the revision is a template default (0, 00, 1, 01, A, Rev 0) while the doc_id is a placeholder', () => {
    for (const v of ['0', '00', '1', '01', 'A', 'Rev 0', 'rev. a']) expect(meta(['Process No', '000'], ['Revision', v]), v).toMatchObject({ revisionIsDefault: true });
    expect(meta(['Process No', '000'], ['Revision', 'B'])).not.toHaveProperty('revisionIsDefault');   // a real revision letter
    expect(meta(['Process No', 'QMS-1'], ['Revision', 'A'])).not.toHaveProperty('revisionIsDefault');   // a real document
    expect(meta(['Revision', 'A'])).not.toHaveProperty('revisionIsDefault');   // doc_id absent, not a placeholder
    expect(meta(['Process No', '000'], ['Revision', 'XXX'])).not.toHaveProperty('revisionIsDefault'); expect(meta(['Process No', '000'], ['Revision', 'XXX'])).toMatchObject({ placeholders: ['doc_id', 'revision'] });
  });
  it('the flags are absent, not false, when they do not apply (a hit of a normal document has exactly the keys it had)', () => { expect(Object.keys(meta(['Process No', 'QMS-1042'], ['Revision', 'B'])).sort()).toEqual(['doc_id', 'placeholders', 'provenance', 'revision']); });
});

describe('the blank_template filter, the register and the CSV', () => {
  let wd: MetaWorld; let l: Librarian;
  beforeEach(() => { resetCaches(); }); afterEach(() => wd?.cleanup());
  const setup = async (metadata: MetadataConfig = { fields: { doc_id: { pattern: '[A-Z]{2,5}-\\d{2,6}' } } }): Promise<void> => { wd = makeMetaWorld({ metadata }); l = createLibrarian({ config: wd.cfg, env: wd.env, cwd: wd.tmp }); await l.refresh('sops'); };
  it('documents() lists the blank template with the flag; the filter takes true and false', async () => {
    await setup(); const all = await l.documents('sops'); const blank = all.filter((d) => d.meta?.blank_template === true).map((d) => d.rel); expect(blank).toEqual([SOPS.template]);
    expect(all.find((d) => d.rel === SOPS.template)!.meta).toMatchObject({ blank_template: true, placeholders: expect.arrayContaining(['doc_id', 'effective_date']) });
    expect((await l.documents('sops', { filter: { meta: { blank_template: true } } })).map((d) => d.rel)).toEqual([SOPS.template]);
    const not = (await l.documents('sops', { filter: { meta: { blank_template: false } } })).map((d) => d.rel); expect(not).not.toContain(SOPS.template); expect(not.length).toBe(all.length - 1); expect(not).toContain('Gauge Calibration.docx');
    expect((await l.documents('sops', { filter: { meta: { blank_template: false, revision: 'B' } } })).map((d) => d.rel)).toEqual(['Gauge Calibration.docx']);
  });
  it('search takes the same filter, and a search finds the template only when asked for it', async () => {
    await setup(); const t = await l.search('template text for a new procedure', { corpus: 'sops', filter: { meta: { blank_template: true } } }); expect(t.hits.map((h) => h.rel)).toEqual([SOPS.template]); expect(t.hits[0]!.meta).toMatchObject({ blank_template: true });
    expect((await l.search('template text for a new procedure', { corpus: 'sops', filter: { meta: { blank_template: false } } })).hits.map((h) => h.rel)).not.toContain(SOPS.template);
  });
  it('the value must be true or false; the flag does not exist for a library without a metadata block; the CLI spelling (--meta blank_template=true) is the same', async () => {
    await setup(); const e = await l.documents('sops', { filter: { meta: { blank_template: 'maybe' as never } } }).catch((x: unknown) => x); expect(e).toBeInstanceOf(LibrarianError); expect((e as LibrarianError).code).toBe('invalid_argument'); expect((e as LibrarianError).message).toMatch(/blank_template must be true or false/);
    expect(validateMetaFilter({ blank_template: 'TRUE' }, ['doc_id'])).toEqual({ blank_template: true }); expect(validateMetaFilter(parseMetaFlags(['blank_template=false']), ['doc_id'])).toEqual({ blank_template: false });
    expect(() => validateMetaFilter({ blank_template: true }, [])).toThrow(/unknown metadata field "blank_template"/);
    const none = await l.documents('legal', { filter: { meta: { blank_template: true } } }).catch((x: unknown) => x); expect((none as LibrarianError).code).toBe('invalid_argument');
  });
  it('the CSV and the text listing keep the columns and the lines they always had (the flags are in --json and the API)', async () => {
    await setup(); const rows = await l.documents('sops', { sort: 'rel' }); const csv = documentsCsv(rows).split('\n'); expect(csv[0]).toBe('corpus,rel,size,mtime,extraction,doc_id,title,class,department,revision,effective_date,revised_date,issued_date,issued_by,approved,owner,replaces,status,placeholders');
    expect(csv.find((x) => x.startsWith('sops,Procedure Template.docx,'))!.split(',').length).toBe(csv[0]!.split(',').length); expect(formatDocuments(rows)).not.toMatch(/blank/);
  });
  it('stored readings made under older reading rules are made again from the stored text, without opening a file (the signature carries the version of the rules)', async () => {
    await setup(); const file = metaPath(wd.store, 'sops'); const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { cfg: string; docs: Record<string, { sig: string }> };
    doc.cfg = 'older-rules'; for (const d of Object.values(doc.docs)) d.sig = 'older-rules'; fs.writeFileSync(file, JSON.stringify(doc)); const before = metaPerf.interpretations; const sources = metaPerf.sourceReads;
    const r = await l.refresh('sops'); expect(r.metadata).toMatchObject({ unchanged: 0, opened: 0 }); expect(metaPerf.interpretations - before).toBe(7); expect(metaPerf.sourceReads).toBe(sources);
    expect((await l.refresh('sops')).metadata).toMatchObject({ unchanged: 7, opened: 0 });
  });
  it('a Word header with `Date` and an unlabelled first cell is read end to end (index, store, documents)', async () => {
    wd = makeMetaWorld({ metadata: { fields: { doc_id: { pattern: ID, unlabelled: 'first-cell', patternMode: 'prefer' }, title: { unlabelled: 'first-cell' } } } });
    wd.write('sops/Layout.docx', docxFixture({ body: wp('Body text of the unlabelled layout ZQLAYOUT.'), headerParts: [hdrPart(hdrTable([['QPP-075-1 Control of Documents Issued by: Example Co Quality', 'Revision', 'B'], ['Status', 'Draft', 'Date', '03/04/2025']]) + '<w:p/>')] }));
    l = createLibrarian({ config: wd.cfg, env: wd.env, cwd: wd.tmp }); await l.refresh('sops'); const row = (await l.documents('sops')).find((d) => d.rel === 'Layout.docx')!;
    expect(row.meta).toMatchObject({ doc_id: 'QPP-075-1', title: 'Control of Documents', issued_by: 'Example Co Quality', revision: 'B', status: 'draft', effective_date: '2025-03-04', provenance: { doc_id: 'header', title: 'header', effective_date: 'header' } });
    expect(row.meta).not.toHaveProperty('patternMiss');
  });
});

describe('a sidecar from a spreadsheet: scripts/csv-to-sidecar.mjs and the script in the README', () => {
  const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); const script = path.join(pkg, 'scripts', 'csv-to-sidecar.mjs');
  let dir: string; let wd2: MetaWorld | undefined; beforeEach(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-csv-'))); }); afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); wd2?.cleanup(); wd2 = undefined; });
  const run = (args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', timeout: 20000 });
  it('turns a sheet (relative path, then one column per field) into library.meta.json: quotes, commas and line breaks in a cell, a BOM, CRLF, empty cells left out, backslashes in a path', () => {
    const csv = '\uFEFFpath,doc_id,revision,effective_date,title,owner\r\nQuality Manual.docx,QMS-0001,B,03/04/2025,"Quality Manual, ""controlled"" copy",\r\n"Archive\\Old Manual.pdf",QMS-0000,A,,Old manual,"Q. Manager"\r\n\r\nwork/WI-7.docx,WI-7,,,"two\nlines",\r\n';
    fs.writeFileSync(path.join(dir, 'sheet.csv'), csv); const r = run(['sheet.csv']); expect(r.status, r.stderr).toBe(0); expect(r.stdout).toMatch(/^3 documents/);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'library.meta.json'), 'utf8'))).toEqual({ 'Quality Manual.docx': { doc_id: 'QMS-0001', revision: 'B', effective_date: '03/04/2025', title: 'Quality Manual, "controlled" copy' }, 'Archive/Old Manual.pdf': { doc_id: 'QMS-0000', revision: 'A', title: 'Old manual', owner: 'Q. Manager' }, 'work/WI-7.docx': { doc_id: 'WI-7', title: 'two\nlines' } });
  });
  it('an output path as the second argument; no argument = usage and exit 2; a missing file = exit 1 with a message', () => {
    fs.writeFileSync(path.join(dir, 'a.csv'), 'file,doc_id\nx.md,QMS-1\n'); expect(run(['a.csv', 'out.json']).status).toBe(0); expect(JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8'))).toEqual({ 'x.md': { doc_id: 'QMS-1' } });
    const u = run([]); expect(u.status).toBe(2); expect(u.stderr).toMatch(/usage: node csv-to-sidecar\.mjs/); const m = run(['nope.csv']); expect(m.status).not.toBe(0); expect(m.stderr.length).toBeGreaterThan(0);
  });
  it('the result is read as a sidecar by the librarian (the values go through the usual rules: a date written 03/04/2025 is 2025-03-04)', async () => {
    const w2 = (wd2 = makeMetaWorld({ metadata: { sources: ['sidecar'] } })); w2.write('sops/Sheet Doc.md', '# Sheet doc\n\nA document described only by the spreadsheet ZQSHEET.\n');
    fs.writeFileSync(path.join(dir, 'sheet.csv'), 'path,doc_id,revision,effective_date,status\nSheet Doc.md,QMS-7,rev b,03/04/2025,Active\n'); expect(run(['sheet.csv', path.join(w2.sops, 'library.meta.json')]).status).toBe(0);
    const lib = createLibrarian({ config: w2.cfg, env: w2.env, cwd: w2.tmp }); await lib.refresh('sops'); expect((await lib.documents('sops')).find((d) => d.rel === 'Sheet Doc.md')!.meta).toMatchObject({ doc_id: 'QMS-7', revision: 'B', effective_date: '2025-03-04', status: 'effective', provenance: { doc_id: 'sidecar' } });
  });
  it('the README shows the same script, in at most 16 lines of code, with no import but node:fs', () => {
    const readme = fs.readFileSync(path.join(pkg, 'README.md'), 'utf8'); const i = readme.indexOf('### A sidecar from a spreadsheet'); expect(i).toBeGreaterThan(0);
    const block = /```js\n([\s\S]*?)```/.exec(readme.slice(i))![1]!.trimEnd(); const file = fs.readFileSync(script, 'utf8').split('\n').filter((x) => !x.startsWith('#!') && !x.startsWith('//')).join('\n').trim();
    expect(block).toBe(file); expect(block.split('\n').length).toBeLessThanOrEqual(16); expect([...block.matchAll(/from '([^']+)'/g)].map((m) => m[1])).toEqual(['node:fs']);
    expect(JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).files).toContain('scripts/csv-to-sidecar.mjs');
  });
});
