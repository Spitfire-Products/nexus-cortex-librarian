// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The sources of the metadata text: the header and footer parts of a Word file (a bordered header table is kept as a table; merged and multi-line cells), the beginning of the body when there is no header (the page-1 fallback), page 1 of a PDF
// (cells split at the column gaps), the first lines of a text file, and the sidecar files (the file's own, the library's, the order of precedence). Also what the existing extraction does with a header: it reads it, flattened into one note at the end.
// Everything is built from synthetic parts; every name and number is invented.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultMetadata, interpretSources, readBlocks, resolveBlocks, type MetadataConfig } from '../../src/index.js';
import { extractFile } from '../../src/extract/index.js';
import { pdfRows, readDocxBlocks, readPdfPage1, readSource, readTextBlocks, SidecarReader } from '../../src/metaSource.js';
import { docxFixture, hdrPart, hdrTable, pdfFixture, wp, wtable } from '../extract/helpers.js';

let tmp: string;
beforeEach(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-metasrc-'))); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const w = (rel: string, data: string | Uint8Array): string => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
const rm = defaultMetadata();
const body = (t: string): string => wp('Purpose', { style: 'Heading1' }) + wp(t);
const HEADER = hdrTable([
  [{ t: 'Example Co Quality System', span: 4 }],
  ['Process No', 'QMS-1042', 'Issued', '01/15/2020'],
  ['Revision', 'B', 'Effective Date', '03/04/2025'],
  [{ t: 'Approved:', lines: ['Approved:', 'J. Smith'] }, 'Owner', 'Quality Manager'],
  [{ t: 'Department', vm: 'restart' }, 'Quality', 'Class', 'SOP'],
  [{ t: '', vm: 'cont' }, { t: 'Gauge Calibration', span: 3 }],
]);

describe('what the extraction already does with a Word header (settles "is the header part read?")', () => {
  it('it IS read: word/header*.xml becomes one note at the END of the text, with the table flattened (cell boundaries lost)', async () => {
    const f = w('Calibration.docx', docxFixture({ body: body('Pin gauges follow the twelve month calibration interval ZQHDRNOTE.'), headerParts: [hdrPart(HEADER)] }));
    const r = await extractFile(f); expect(r.status).toBe('ok');
    const lines = r.markdown!.split('\n'); const note = lines.find((l) => l.startsWith('> Header:'))!;
    expect(note).toContain('Process No QMS-1042 Issued 01/15/2020 Revision B Effective Date 03/04/2025');   // one line: which cell is a label and which a value is no longer visible
    expect(lines.indexOf(note)).toBeGreaterThan(lines.findIndex((l) => l.includes('ZQHDRNOTE')));
  });
});

describe('Word: the header and footer parts as tables', () => {
  it('a bordered header table keeps its rows and cells; a spanning cell is followed by empty cells; a merged cell continues empty; a multi-line cell keeps its lines', () => {
    const f = docxFixture({ body: body('Body text about gauges that is long enough to be a passage of its own.'), headerParts: [hdrPart(HEADER + '<w:p/>')] });
    const src = readDocxBlocks(f, { header: true, page1: false }); expect(src.header).toHaveLength(1); expect(src.page1).toBeUndefined();
    const t = src.header![0] as string[][];
    expect(t[0]).toEqual(['Example Co Quality System', '', '', '']); expect(t[1]).toEqual(['Process No', 'QMS-1042', 'Issued', '01/15/2020']); expect(t[3]![0]).toBe('Approved:\nJ. Smith');
    expect(t[4]).toEqual(['Department', 'Quality', 'Class', 'SOP']); expect(t[5]).toEqual(['', 'Gauge Calibration', '', '']);
    const r = interpretSources(rm, { header: src.header });
    expect(r.meta).toMatchObject({ doc_id: 'QMS-1042', issued_date: '2020-01-15', revision: 'B', effective_date: '2025-03-04', approved: 'J. Smith', owner: 'Quality Manager', department: 'Quality', class: 'SOP', provenance: { doc_id: 'header' }, placeholders: [] });
    expect(r.found).toBe(true);
  });
  it('first-page, even and default headers that say the same thing are read once; footers are read after the headers; a plain-paragraph header is a line', () => {
    const same = hdrPart(hdrTable([['Process No', 'QMS-5', 'Revision', 'C']]));
    const f = docxFixture({ body: body('Body text that is long enough to be indexed on its own here.'), headerParts: [same, same], footers: ['Page footer Revision: C'], headers: ['Status: Draft'] });
    const src = readDocxBlocks(f, { header: true, page1: false }); const flat = JSON.stringify(src.header);
    expect(src.header).toHaveLength(3); expect(src.header![0]).toBe('Status: Draft'); expect(Array.isArray(src.header![1])).toBe(true); expect(src.header![2]).toBe('Page footer Revision: C');
    expect(flat.match(/QMS-5/g)).toHaveLength(1);
  });
  it('a header whose every value is template text: no field, the fields are listed as placeholders (and the document counts as having a block)', () => {
    const f = docxFixture({ body: body('Template body text that is long enough to be indexed on its own.'), headerParts: [hdrPart(hdrTable([['Process No', '000', 'Issued', 'MM/DAY/YEAR'], ['Revision', 'XXX', 'Effective Date', 'MM/DD/YYYY'], ['Approved', 'TBD', 'Owner', '[Name]']]))] });
    const r = interpretSources(rm, { header: readDocxBlocks(f, { header: true, page1: false }).header });
    expect(r.found).toBe(true); expect(r.meta.placeholders.sort()).toEqual(['approved', 'doc_id', 'effective_date', 'issued_date', 'owner', 'revision']);
    expect(Object.keys(r.meta.provenance)).toEqual([]); expect(r.meta.doc_id).toBeUndefined(); expect(r.meta.effective_date).toBeUndefined();
  });
  it('a Word file with no header part: the beginning of the body is the page-1 fallback (its first table, then its first lines)', () => {
    const f = docxFixture({ body: wp('Work Instruction WI-0007') + wtable([['Document No', 'WI-0007'], ['Revision', 'Rev. C'], ['Status', 'Active']]) + wp('Effective Date: 03/04/2025') + body('Body text about torque that is long enough to be indexed.') });
    const src = readDocxBlocks(f, { header: true, page1: true }); expect(src.header).toEqual([]); expect(src.page1!.length).toBeGreaterThan(2);
    const r = interpretSources(rm, { header: src.header, page1: src.page1 });
    expect(r.meta).toMatchObject({ doc_id: 'WI-0007', revision: 'C', status: 'effective', effective_date: '2025-03-04', provenance: { doc_id: 'page1', revision: 'page1', status: 'page1', effective_date: 'page1' }, raw: { status: 'Active', revision: 'Rev. C' } });
  });
  it('the header wins over page 1 field by field, and sources: ["page1", "header"] turns that round', () => {
    const f = docxFixture({ body: wp('Revision: Z') + wp('Owner: Body Owner') + body('Body text that is long enough to be indexed on its own here.'), headerParts: [hdrPart(hdrTable([['Revision', 'B']]))] });
    const src = readDocxBlocks(f, { header: true, page1: true });
    expect(interpretSources(rm, { header: src.header, page1: src.page1 }).meta).toMatchObject({ revision: 'B', owner: 'Body Owner', provenance: { revision: 'header', owner: 'page1' } });
    const flipped = resolveBlocks({ sources: ['page1', 'header'] }, undefined);
    expect(interpretSources(flipped, { header: src.header, page1: src.page1 }).meta).toMatchObject({ revision: 'Z', owner: 'Body Owner', provenance: { revision: 'page1', owner: 'page1' } });
    const only = resolveBlocks({ sources: ['header'] }, undefined); expect(interpretSources(only, { header: src.header, page1: src.page1 }).meta.owner).toBeUndefined();
  });
  it('a header written with tab stops and no table: each line is a row of cells, with or without colons', () => {
    const tabs = (...parts: string[]): string => `<w:p>${parts.map((t, i) => `${i ? '<w:r><w:tab/></w:r>' : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`).join('')}</w:p>`;
    const f = docxFixture({ body: body('Body text that is long enough to be indexed on its own here.'), headerParts: [hdrPart(tabs('Process No', 'QMS-1042', 'Revision', 'B') + tabs('Effective Date:', '03/04/2025', 'Owner:', 'Quality Manager') + tabs('Page 1 of 3') + tabs('', 'Status: Draft'))] });
    const src = readDocxBlocks(f, { header: true, page1: false });
    expect(src.header).toEqual([[['Process No', 'QMS-1042', 'Revision', 'B']], [['Effective Date:', '03/04/2025', 'Owner:', 'Quality Manager']], 'Page 1 of 3', 'Status: Draft']);
    expect(interpretSources(rm, { header: src.header }).meta).toMatchObject({ doc_id: 'QMS-1042', revision: 'B', effective_date: '2025-03-04', owner: 'Quality Manager', status: 'draft' });
  });
  it('text boxes in the header are read as lines; a corrupt package gives no blocks, never an error (readSource)', async () => {
    const box = '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx><w:txbxContent><w:p><w:r><w:t>Revision: E</w:t></w:r></w:p></w:txbxContent></wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent><w:p><w:r><w:t>Revision: E</w:t></w:r></w:p></w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>';
    expect(readDocxBlocks(docxFixture({ body: body('Body text that is long enough to be indexed on its own here.'), headerParts: [hdrPart(box)] }), { header: true, page1: false }).header).toEqual(['Revision: E']);
    const bad = w('broken.docx', new Uint8Array([1, 2, 3, 4])); expect(await readSource(bad, rm, 1e9)).toEqual({});
    expect(await readSource(w('big.docx', docxFixture({ body: body('Body text that is long enough to be indexed on its own here.') })), rm, 10)).toEqual({});   // over the size limit
  });
});

describe('PDF: page 1, cells split at the column gaps', () => {
  it('pdfRows: items on one baseline are a row; a wide gap starts a new cell; a normal word gap does not', () => {
    const items = [{ str: 'Revision', x: 72, y: 700, w: 40, size: 10 }, { str: 'B', x: 200, y: 700, w: 6, size: 10 }, { str: 'Effective', x: 300, y: 700, w: 44, size: 10 }, { str: ' ', x: 344, y: 700, w: 3, size: 10 }, { str: 'Date', x: 347, y: 700, w: 22, size: 10 }, { str: '03/04/2025', x: 420, y: 700, w: 50, size: 10 }, { str: 'Process No: QMS-9', x: 72, y: 680, w: 80, size: 10 }];
    expect(pdfRows(items)).toEqual([['Revision', 'B', 'Effective Date', '03/04/2025'], ['Process No: QMS-9']]);
  });
  it('a PDF whose page 1 holds a header block (colon form and column form): fields come from page1; page 2 is never read', async () => {
    const f = pdfFixture([
      { lines: [{ text: 'Example Co Work Instruction', y: 760, size: 16 }, { text: 'Revision', x: 72, y: 730 }, { text: 'D', x: 190, y: 730 }, { text: 'Effective Date', x: 300, y: 730 }, { text: '04/05/2025', x: 420, y: 730 }, { text: 'Doc ID: SPEC-77', y: 710 }, { text: 'Status: Draft', y: 690 }, { text: 'Body text of the specification about welding procedures and the checks that follow.', y: 640 }] },
      { lines: [{ text: 'Owner: Page Two Owner', y: 700 }] },
    ]);
    const blocks = await readPdfPage1(f); expect(blocks).toHaveLength(1); const rows = blocks![0] as string[][];
    expect(rows[1]).toEqual(['Revision', 'D', 'Effective Date', '04/05/2025']);
    const r = interpretSources(rm, { page1: blocks! }); expect(r.meta).toMatchObject({ doc_id: 'SPEC-77', revision: 'D', effective_date: '2025-04-05', status: 'draft', provenance: { doc_id: 'page1' } }); expect(r.meta.owner).toBeUndefined();
  });
  it('an encrypted PDF and a damaged file give nothing; readSource says {} for them', async () => {
    expect(await readPdfPage1(pdfFixture([{ lines: [{ text: 'Revision: B', y: 700 }] }], { encrypt: true }))).toBeNull();
    expect(await readSource(w('bad.pdf', 'not a pdf at all'), rm, 1e9)).toEqual({});
  });
});

describe('text files: the first lines', () => {
  it('front matter, a pipe table and lines are read; HTML is reduced to its text; only the beginning of the file is looked at', () => {
    const md = w('sop.md', '---\ntitle: Gauge Calibration\nstatus: In Review\nrevision: C\n---\n\n| Process No | SOP-12 |\n| --- | --- |\n| Owner | Quality Manager |\n\n# Purpose\n\nBody.\n');
    const r = interpretSources(rm, { page1: readTextBlocks(md, '.md') }); expect(r.meta).toMatchObject({ title: 'Gauge Calibration', status: 'in_review', revision: 'C', doc_id: 'SOP-12', owner: 'Quality Manager' });
    const html = w('page.html', '<html><body><table><tr><td>Revision</td><td>F</td></tr><tr><td>Effective Date</td><td>3 May 2025</td></tr></table><script>var Revision="X"</script></body></html>');
    expect(interpretSources(rm, { page1: readTextBlocks(html, '.html') }).meta).toMatchObject({ revision: 'F', effective_date: '2025-05-03' });
    const long = w('long.md', 'x\n'.repeat(500) + 'Owner: Hidden Far Below\n'); expect(interpretSources(rm, { page1: readTextBlocks(long, '.md') }).meta.owner).toBeUndefined();
  });
  it('readBlocks over a Block list is what readHeaderBlock does for a string', () => { expect(readBlocks(['Revision: B'], rm).fields.get('revision')?.value).toBe('B'); });
});

describe('sidecar files', () => {
  const settings = (b: MetadataConfig = {}) => resolveBlocks(b, undefined);
  it('<file>.meta.json next to the document, and library.meta.json at the library root keyed by relative path; the file\'s own sidecar wins field by field', () => {
    const root = path.join(tmp, 'lib'); const a = w('lib/Manual.pdf', 'x'); const b = w('lib/sub/Guide.docx', 'x'); const c = w('lib/other.md', 'x');
    w('lib/library.meta.json', JSON.stringify({ $comment: 'ignored', 'Manual.pdf': { doc_id: 'LIB-1', status: 'effective', owner: 'From Library' }, 'sub/Guide.docx': { doc_id: 'LIB-2' } }));
    w('lib/Manual.pdf.meta.json', JSON.stringify({ doc_id: 'OWN-1', revision: 'b' }));
    const sc = new SidecarReader([root]);
    expect(sc.for(a).obj).toEqual({ doc_id: 'OWN-1', status: 'effective', owner: 'From Library', revision: 'b' }); expect(sc.for(b).obj).toEqual({ doc_id: 'LIB-2' }); expect(sc.for(c)).toEqual({ sig: '' });
    expect(sc.for(a).sig).not.toBe(sc.for(b).sig); expect(sc.problems).toEqual([]);
  });
  it('sidecar values go through the same rules (dates, revision, status map, placeholders); an unknown key is ignored; provenance says sidecar', () => {
    const r = interpretSources(settings(), { sidecar: { doc_id: 'QMS-9', effective_date: '12/31/2024', revision: 'rev b', status: 'Active', owner: 'TBD', bogus: 'x', title: 7 } });
    expect(r.meta).toMatchObject({ doc_id: 'QMS-9', effective_date: '2024-12-31', revision: 'B', status: 'effective', title: '7', placeholders: ['owner'], provenance: { doc_id: 'sidecar', status: 'sidecar' } }); expect(r.meta.bogus).toBeUndefined();
  });
  it('precedence is field by field in the order of `sources`: the sidecar wins over the header by default, the header over the sidecar when sources say so', () => {
    const header = [[['Revision', 'B'], ['Owner', 'Header Owner']]]; const sidecar = { revision: 'Q' };
    expect(interpretSources(settings(), { sidecar, header }).meta).toMatchObject({ revision: 'Q', owner: 'Header Owner', provenance: { revision: 'sidecar', owner: 'header' } });
    expect(interpretSources(settings({ sources: ['header', 'sidecar'] }), { sidecar, header }).meta).toMatchObject({ revision: 'B', provenance: { revision: 'header' } });
    expect(interpretSources(settings({ sources: ['header'] }), { sidecar, header }).meta.provenance).toEqual({ revision: 'header', owner: 'header' });
  });
  it('a placeholder in the sidecar does not hide a real value of a later source', () => { expect(interpretSources(settings(), { sidecar: { doc_id: '000' }, header: [[['Process No', 'QMS-5']]] }).meta).toMatchObject({ doc_id: 'QMS-5', placeholders: [], provenance: { doc_id: 'header' } }); });
  it('mistakes are collected, never thrown: invalid JSON, a non-object, an entry that is not an object, a symbolic link, a file over 1 MB', () => {
    const root = path.join(tmp, 'lib'); const a = w('lib/a.md', 'x'); const b = w('lib/b.md', 'x'); const c = w('lib/c.md', 'x'); const d = w('lib/d.md', 'x');
    w('lib/a.md.meta.json', '{ not json'); w('lib/b.md.meta.json', '[1,2]'); w('lib/library.meta.json', JSON.stringify({ 'c.md': 'text' })); w('lib/real.json', '{"doc_id":"LINK-1"}'); fs.symlinkSync(path.join(root, 'real.json'), path.join(root, 'd.md.meta.json'));
    const sc = new SidecarReader([root]); for (const f of [a, b, c, d]) expect(sc.for(f).obj).toBeUndefined();
    expect(sc.problems.join('\n')).toMatch(/a\.md\.meta\.json: not valid JSON/); expect(sc.problems.join('\n')).toMatch(/b\.md\.meta\.json: must be an object/); expect(sc.problems.join('\n')).toMatch(/entry for c\.md must be an object/); expect(sc.problems.join('\n')).toMatch(/d\.md\.meta\.json: a symbolic link is never followed/);
    w('lib/e.md', 'x'); w('lib/e.md.meta.json', JSON.stringify({ doc_id: 'x'.repeat(1_100_000) })); const sc2 = new SidecarReader([root]); expect(sc2.for(path.join(root, 'e.md')).obj).toBeUndefined(); expect(sc2.problems.join()).toMatch(/larger than 1 MB/);
    w('lib/library.meta.json', '"just a string"'); expect(new SidecarReader([root]).problems).toEqual([]);
  });
});
