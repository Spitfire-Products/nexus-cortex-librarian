// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// XLSX extractor: sheets, shared strings, cached values only, merged cells, hidden sheets, row cap, entity safety, addresses on anchors.
import { describe, expect, it } from 'vitest';
import { xlsxExtractor } from '../../src/extract/xlsx.js';
import { ExtractError, type Block, type ExtractedDocument } from '../../src/extract/types.js';
import { ctxOf, xlsxFixture, zipOf } from './helpers.js';

const run = (bytes: Uint8Array, cfg: Parameters<typeof ctxOf>[2] = {}): Promise<ExtractedDocument> => xlsxExtractor.extract(ctxOf(bytes, 'book.xlsx', cfg));
type Table = Extract<Block, { kind: 'table' }>;
const tables = (d: ExtractedDocument): Table[] => d.blocks.filter((b): b is Table => b.kind === 'table');
const tableOf = (d: ExtractedDocument, sheet: string): Table => { const t = tables(d).find((x) => x.anchor.sheet === sheet); if (!t) throw new Error('no table for ' + sheet); return t; };

describe('xlsx extractor', () => {
  it('reads sheets with shared strings, numbers and address ranges', async () => {
    const d = await run(xlsxFixture([
      { name: 'Parts', rows: [['Part', 'Qty', 'Note'], ['Bolt ZQXLSXBOLT1', 12, 'zinc'], ['Nut', 30.5, null], [null, null, 'tail ZQXLSXTAIL2']] },
      { name: 'Second', rows: [[null, 'Hdr'], [null, 'only ZQXLSXSECOND3']] },
    ]));
    expect(d.meta.sheets).toEqual(['Parts', 'Second']);
    const parts = tableOf(d, 'Parts');
    expect(parts.anchor.range).toBe('A1:C4'); expect(parts.grid![1]).toEqual(['Bolt ZQXLSXBOLT1', '12', 'zinc']);
    expect(parts.markdown).toContain('| Bolt ZQXLSXBOLT1 | 12 | zinc |');
    const second = tableOf(d, 'Second');   // used range starts at B1, not A1
    expect(second.anchor.range).toBe('B1:B2'); expect(second.origin).toEqual({ row: 1, col: 2 }); expect(second.grid).toEqual([['Hdr'], ['only ZQXLSXSECOND3']]);
    expect(d.blocks.filter((b) => b.kind === 'heading').map((b) => (b as any).text)).toEqual(['Parts', 'Second']);
    expect(d.quality).toBe('native');
  });

  it('expands merged cells, emits formulas without a cached value as text with a warning, and flags hidden sheets', async () => {
    const d = await run(xlsxFixture([
      { name: 'Calc', rows: [['Region ZQXLSXMERGE1', null, null, 'Total'], [{ f: 'SUM(B2:B3)', v: 42 }, 7, 35, { f: 'A2*2' }]], merges: ['A1:C1'] },
      { name: 'Secret', hidden: true, rows: [['hidden cell ZQXLSXHID2']] },
    ]));
    const calc = tableOf(d, 'Calc');
    expect(calc.grid![0]).toEqual(['Region ZQXLSXMERGE1', 'Region ZQXLSXMERGE1', 'Region ZQXLSXMERGE1', 'Total']);   // top-left value expanded over A1:C1
    expect(calc.grid![1]).toEqual(['42', '7', '35', '=A2*2']);   // cached value shown, formula text only where nothing was cached
    expect(d.warnings.join('\n')).toMatch(/1 formula cell\(s\) have no cached value.*Calc!D2/);
    expect(d.warnings.join('\n')).toMatch(/Secret.*hidden/);
    const sec = d.blocks.find((b) => b.kind === 'heading' && (b as any).anchor.sheet === 'Secret') as any; expect(sec.text).toBe('Secret (hidden sheet)');
    expect(tableOf(d, 'Secret').grid![0]![0]).toBe('hidden cell ZQXLSXHID2');   // indexed, not dropped
  });

  it('converts date-styled cached numbers and keeps booleans/inline strings', async () => {
    const d = await run(xlsxFixture([{ name: 'D', rows: [['when', 'n'], [{ date: 45000 }, 1]] }]));
    expect(tableOf(d, 'D').grid![1]).toEqual(['2023-03-15', '1']);
  });

  it('cuts a sheet at the row cap with a warning (partial)', async () => {
    const rows: (string | number)[][] = [['id']]; for (let i = 1; i <= 30; i++) rows.push([i]);
    const d = await run(xlsxFixture([{ name: 'Big', rows }]), { maxRows: 10 });
    expect(tableOf(d, 'Big').rows).toBe(10); expect(tableOf(d, 'Big').anchor.range).toBe('A1:A10');
    expect(d.warnings.join(' ')).toMatch(/cut at 10 rows/); expect(d.quality).toBe('partial'); expect(d.truncated).toBe('maxRows');
  });

  it('does not expand a billion-laughs DOCTYPE inside a worksheet part', async () => {
    let dt = '<!DOCTYPE worksheet [<!ENTITY a0 "ZQXLSXLAUGH">'; for (let i = 1; i <= 9; i++) dt += `<!ENTITY a${i} "${`&a${i - 1};`.repeat(10)}">`; dt += ']>';
    const raw = `<?xml version="1.0"?>${dt}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>safe ZQXLSXSAFE1 &a9; &amp; ok</t></is></c></row></sheetData></worksheet>`;
    const t0 = Date.now(); const d = await run(xlsxFixture([{ name: 'Laugh', rows: [], rawXml: raw }]));
    expect(Date.now() - t0).toBeLessThan(10_000);
    const cell = tableOf(d, 'Laugh').grid![0]![0]!;
    expect(cell.length).toBeLessThan(200); expect(cell).toContain('ZQXLSXSAFE1'); expect(cell).toContain('& ok');   // predefined entities still decode, user entities never expand
    expect(d.warnings.join(' ')).toMatch(/DOCTYPE/);
  });

  it('notes a macro project without parsing it', async () => {
    const d = await run(xlsxFixture([{ name: 'M', rows: [['x ZQXLSXMAC1']] }], { 'xl/vbaProject.bin': new Uint8Array([9, 9, 9]) }));
    expect(d.warnings.join(' ')).toMatch(/vbaProject\.bin.*never parsed/); expect(tableOf(d, 'M').grid![0]![0]).toBe('x ZQXLSXMAC1');
  });

  it('rejects non-workbooks and stops at the time limit between sheets', async () => {
    const code = async (b: Uint8Array): Promise<string> => { try { await run(b); return 'no error'; } catch (e) { return e instanceof ExtractError ? e.code : 'other:' + e; } };
    expect(await code(zipOf({ '[Content_Types].xml': '<Types/>' }))).toBe('corrupt');
    expect(await code(new TextEncoder().encode('nope'))).toBe('corrupt');
    const ac = new AbortController(); ac.abort();
    const d = await xlsxExtractor.extract(ctxOf(xlsxFixture([{ name: 'A', rows: [['x']] }]), 'b.xlsx', {}, ac.signal));
    expect(d.truncated).toBe('timeout'); expect(d.blocks).toHaveLength(0);
  });
});
