// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// CSV / TSV through the table renderer: quoting, embedded newlines, delimiters, BOM, row cap, empty file.
import { describe, expect, it } from 'vitest';
import { csvExtractor, parseDelimited } from '../../src/extract/csv.js';
import type { ExtractedDocument } from '../../src/extract/types.js';
import { ctxOf } from './helpers.js';

const run = (text: string, file = 'data.csv', cfg: Parameters<typeof ctxOf>[2] = {}): Promise<ExtractedDocument> => csvExtractor.extract(ctxOf(new TextEncoder().encode(text), file, cfg));

describe('csv extractor', () => {
  it('parses quoted fields, escaped quotes, embedded newlines and CRLF', () => {
    expect(parseDelimited('a,"b,1","say ""hi"""\r\n"line\nbreak",x,\r\n\r\nlast,row,here', ',').rows).toEqual([['a', 'b,1', 'say "hi"'], ['line\nbreak', 'x', ''], ['last', 'row', 'here']]);
  });

  it('renders a CSV as one table with the file name as its sheet and an A1 range', async () => {
    const d = await run('id,name,note\n1,Bolt ZQCSVBOLT1,"zinc, plated"\n2,Nut,\n');
    const t = d.blocks.find((b) => b.kind === 'table')!;
    expect(t).toMatchObject({ rows: 3, cols: 3, anchor: { sheet: 'data.csv', range: 'A1:C3' }, origin: { row: 1, col: 1 } });
    if (t.kind === 'table') expect(t.markdown).toBe('| id | name | note |\n| --- | --- | --- |\n| 1 | Bolt ZQCSVBOLT1 | zinc, plated |\n| 2 | Nut |  |');
    expect(d.meta.format).toBe('csv'); expect(d.quality).toBe('native');
  });

  it('uses tabs for .tsv, semicolons when the header line says so, and drops a BOM', async () => {
    const tsv = await run('a\tb\n1\t2\n', 'x.tsv'); expect((tsv.blocks[1] as any).grid).toEqual([['a', 'b'], ['1', '2']]);
    const semi = await run('﻿a;b;c\n1;2;3\n'); expect((semi.blocks[1] as any).grid).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
  });

  it('caps rows with a warning and reports an empty file as empty', async () => {
    const d = await run('h\n' + Array.from({ length: 20 }, (_, i) => String(i)).join('\n'), 'big.csv', { maxRows: 5 });
    expect((d.blocks[1] as any).rows).toBe(5); expect(d.truncated).toBe('maxRows'); expect(d.quality).toBe('partial'); expect(d.warnings.join(' ')).toMatch(/cut at 5 rows/);
    const e = await run(''); expect(e.quality).toBe('empty'); expect(e.blocks).toHaveLength(0);
  });
});
