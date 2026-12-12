// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// DOCX extractor: headings with level, paragraphs, lists, tables, header/footer, text boxes, page hints, macros as data, entity safety.
import { describe, expect, it } from 'vitest';
import { docxExtractor } from '../../src/extract/docx.js';
import { ExtractError, type Block, type ExtractedDocument } from '../../src/extract/types.js';
import { ctxOf, docxFixture, textBoxPara, wp, wtable, zipOf } from './helpers.js';

const run = (bytes: Uint8Array, name = 'f.docx'): Promise<ExtractedDocument> => docxExtractor.extract(ctxOf(bytes, name));
const find = (d: ExtractedDocument, token: string): Block => { const b = d.blocks.find((x) => JSON.stringify(x).includes(token)); if (!b) throw new Error('token not found: ' + token + ' in ' + JSON.stringify(d.blocks)); return b; };

describe('docx extractor', () => {
  it('turns headings, paragraphs, lists and tables into blocks with heading paths', async () => {
    const body = [
      wp('Quality Manual', { style: 'Heading1' }), wp('Intro paragraph ZQDOCXINTRO1 about scope.'),
      wp('Calibration', { style: 'Heading2' }), wp('Gauge checks ZQDOCXGAUGE2 are monthly.'),
      wp('First step ZQDOCXLI3', { num: { id: 1 } }), wp('Second step ZQDOCXLI4', { num: { id: 1 } }), wp('Nested ZQDOCXLI5', { num: { id: 1, lvl: 1 } }),
      wp('Numbered one ZQDOCXOL6', { num: { id: 2 } }), wp('Numbered two', { num: { id: 2 } }),
      wtable([['Part', 'Qty'], ['Bolt ZQDOCXCELL7', '12'], ['Nut', '30|40']]),
      wp('Records', { style: 'Heading2' }), wp('Kept ten years ZQDOCXREC8.'),
    ].join('');
    const d = await run(docxFixture({ body, core: { title: 'Manual', creator: 'Nobody' } }));
    const h1 = d.blocks.find((b) => b.kind === 'heading' && b.level === 1)!;
    expect(h1).toMatchObject({ text: 'Quality Manual', anchor: { headingPath: ['Quality Manual'] } });
    expect(find(d, 'ZQDOCXINTRO1')).toMatchObject({ kind: 'para', anchor: { headingPath: ['Quality Manual'] } });
    const gauge = find(d, 'ZQDOCXGAUGE2'); expect(gauge.anchor.headingPath).toEqual(['Quality Manual', 'Calibration']);
    const bullets = find(d, 'ZQDOCXLI3'); expect(bullets).toMatchObject({ kind: 'list', ordered: false });
    if (bullets.kind === 'list') expect(bullets.items).toEqual(['First step ZQDOCXLI3', 'Second step ZQDOCXLI4', '  Nested ZQDOCXLI5']);
    const ol = find(d, 'ZQDOCXOL6'); expect(ol).toMatchObject({ kind: 'list', ordered: true });
    const table = find(d, 'ZQDOCXCELL7'); expect(table.kind).toBe('table');
    if (table.kind === 'table') {
      expect(table.markdown).toBe('| Part | Qty |\n| --- | --- |\n| Bolt ZQDOCXCELL7 | 12 |\n| Nut | 30\\|40 |');
      expect(table.rows).toBe(3); expect(table.cols).toBe(2); expect(table.anchor.headingPath).toEqual(['Quality Manual', 'Calibration']);
    }
    expect(find(d, 'ZQDOCXREC8').anchor.headingPath).toEqual(['Quality Manual', 'Records']);
    expect(d.meta).toMatchObject({ format: 'docx', title: 'Manual', author: 'Nobody' });
    expect(d.quality).toBe('native');
  });

  it('adds header and footer text as note blocks', async () => {
    const d = await run(docxFixture({ body: wp('Body text ZQDOCXBODY1'), headers: ['Doc header ZQDOCXHEAD2'], footers: ['Doc footer ZQDOCXFOOT3'] }));
    expect(find(d, 'ZQDOCXHEAD2')).toMatchObject({ kind: 'note', text: 'Header: Doc header ZQDOCXHEAD2' });
    expect(find(d, 'ZQDOCXFOOT3')).toMatchObject({ kind: 'note', text: 'Footer: Doc footer ZQDOCXFOOT3' });
  });

  it('reads text boxes once (not the legacy fallback copy) and attaches them to the nearest heading', async () => {
    const body = wp('Safety', { style: 'Heading1' }) + wp('Plain text ZQDOCXPLAIN1') + textBoxPara('Boxed warning ZQDOCXBOX2') + wp('After the box ZQDOCXAFTER3');
    const d = await run(docxFixture({ body }));
    const boxes = d.blocks.filter((b) => b.kind === 'note' && JSON.stringify(b).includes('ZQDOCXBOX2')); expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ text: 'Text box: Boxed warning ZQDOCXBOX2', anchor: { headingPath: ['Safety'] } });
    expect(d.blocks.findIndex((b) => b === boxes[0])).toBeLessThan(d.blocks.findIndex((b) => JSON.stringify(b).includes('ZQDOCXAFTER3')));
  });

  it('gives page hints from lastRenderedPageBreak (and does not double count a hard break)', async () => {
    const body = wp('Page one text ZQDOCXPG1') + wp('Page two text ZQDOCXPG2', { lr: true }) + wp('Still page two ZQDOCXPG2B') + wp('Hard break', { brPage: true }) + wp('Page three text ZQDOCXPG3', { lr: true });
    const d = await run(docxFixture({ body }));
    expect(find(d, 'ZQDOCXPG1').anchor.page).toBe(1);
    expect(find(d, 'ZQDOCXPG2').anchor.page).toBe(2);
    expect(find(d, 'ZQDOCXPG2B').anchor.page).toBe(2);
    expect(find(d, 'ZQDOCXPG3').anchor.page).toBe(3);
    expect(d.meta.pages).toBe(3);
    expect(d.warnings.join(' ')).toMatch(/hints from the last saved layout/);
  });

  it('falls back to hard page breaks when the file has no layout marks, and leaves pages unset when there are none', async () => {
    const hard = await run(docxFixture({ body: wp('First ZQDOCXHB1') + wp('Second ZQDOCXHB2', { brPage: true }) + wp('Third ZQDOCXHB3', { pageBreakBefore: true }) }));
    expect(find(hard, 'ZQDOCXHB1').anchor.page).toBe(1); expect(find(hard, 'ZQDOCXHB2').anchor.page).toBe(2); expect(find(hard, 'ZQDOCXHB3').anchor.page).toBe(3);
    const none = await run(docxFixture({ body: wp('Only ZQDOCXNP1') }));
    expect(find(none, 'ZQDOCXNP1').anchor.page).toBeUndefined();
  });

  it('reads a macro-enabled file as data and only warns about vbaProject.bin', async () => {
    const d = await run(docxFixture({ body: wp('Macro doc text ZQDOCXMAC1'), macro: true, contentType: 'application/vnd.ms-word.document.macroEnabled.main+xml' }), 'm.docm');
    expect(find(d, 'ZQDOCXMAC1').kind).toBe('para'); expect(d.warnings.join(' ')).toMatch(/vbaProject\.bin.*never parsed/);
  });

  it('does not expand a billion-laughs DOCTYPE in word/document.xml', async () => {
    let dt = '<!DOCTYPE w:document [<!ENTITY a0 "ZQDOCXLAUGH">'; for (let i = 1; i <= 9; i++) dt += `<!ENTITY a${i} "${`&a${i - 1};`.repeat(10)}">`; dt += ']>';
    const t0 = Date.now();
    const d = await run(docxFixture({ body: wp('Safe text ZQDOCXSAFE1 &a9;'), docXmlPrefix: dt }));
    expect(Date.now() - t0).toBeLessThan(10_000);
    expect(JSON.stringify(d.blocks).length).toBeLessThan(5_000);
    expect(JSON.stringify(d.blocks)).toContain('ZQDOCXSAFE1');
    expect(d.warnings.join(' ')).toMatch(/DOCTYPE/);
  });

  it('rejects things that are not Word documents', async () => {
    const code = async (b: Uint8Array): Promise<string> => { try { await run(b); return 'no error'; } catch (e) { return e instanceof ExtractError ? e.code : 'other:' + e; } };
    expect(await code(zipOf({ 'readme.txt': 'hello' }))).toBe('corrupt');                         // a ZIP without [Content_Types].xml
    expect(await code(zipOf({ '[Content_Types].xml': '<Types/>' }))).toBe('corrupt');             // no word/document.xml
    expect(await code(new TextEncoder().encode('not a zip'))).toBe('corrupt');
    expect(await code(zipOf({ '[Content_Types].xml': '<Types/>', '../x.xml': '<x/>' }))).toBe('unsafe');
  });
});
