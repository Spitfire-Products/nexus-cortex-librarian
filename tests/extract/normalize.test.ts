// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Normalizer: Markdown layout, page / sheet markers, table row groups with repeated headers, and the line -> loc mapping a later slice stamps on chunks.
import { describe, expect, it } from 'vitest';
import { chunkText } from '../../src/chunk.js';
import { locForLine, locForRange, normalize } from '../../src/extract/normalize.js';
import type { Block } from '../../src/extract/types.js';
import { renderTable } from '../../src/extract/tableRender.js';

describe('normalize', () => {
  it('goes on numbering when a numbered list directly follows another (a picture between two steps), and starts again after text', () => {
    const a = { headingPath: [] as string[] };
    const md = normalize({ blocks: [
      { kind: 'list', ordered: true, items: ['Isolate the pump.', 'Remove the bolts.'], anchor: a },
      { kind: 'list', ordered: true, items: ['Inspect the gasket.', '  Look for cuts.', 'Clean the faces.'], anchor: a },
      { kind: 'list', ordered: false, items: ['a bullet'], anchor: a },
      { kind: 'list', ordered: true, items: ['Refit the cover.'], anchor: a },
      { kind: 'para', text: 'Second procedure.', anchor: a },
      { kind: 'list', ordered: true, items: ['Start over.'], anchor: a },
    ] } as never);
    expect(md.split('\n').filter(Boolean)).toEqual(['1. Isolate the pump.', '2. Remove the bolts.', '3. Inspect the gasket.', '  1. Look for cuts.', '4. Clean the faces.', '- a bullet', '1. Refit the cover.', 'Second procedure.', '1. Start over.']);
  });
  it('lays blocks out as Markdown with one page marker per page change', () => {
    const blocks: Block[] = [
      { kind: 'heading', level: 1, text: 'Manual', anchor: { page: 1, headingPath: ['Manual'] } },
      { kind: 'para', text: 'First para on page one.', anchor: { page: 1 } },
      { kind: 'para', text: 'Second para on page two.\n\n\nwith a stray blank line', anchor: { page: 2 } },
      { kind: 'list', items: ['one', '  nested'], ordered: false, anchor: { page: 2 } },
      { kind: 'list', items: ['first', 'second'], ordered: true, anchor: { page: 2 } },
      { kind: 'note', text: 'Header: top', anchor: {} },
    ];
    expect(normalize({ blocks })).toBe(['<!-- p:1 -->', '# Manual', '', 'First para on page one.', '', '<!-- p:2 -->', 'Second para on page two.', 'with a stray blank line', '', '- one', '  - nested', '', '1. first', '2. second', '', '<!-- p:- -->', '> Header: top', ''].join('\n'));
  });

  it('escapes text that would be read as a heading or a marker', () => {
    const md = normalize({ blocks: [{ kind: 'para', text: '# not a heading\n<!-- p:9 -->', anchor: {} }] });
    expect(md).toBe('\\# not a heading\n\\<!-- p:9 -->\n');
    expect(locForLine(md).every((l) => l.page === undefined && !l.headingPath)).toBe(true);
  });

  it('splits a large sheet table into row groups with the header repeated and the right cell range per group', () => {
    const grid: string[][] = [['Part', 'Qty']]; const rowNums = [1]; for (let i = 0; i < 30; i++) { grid.push([`item ${i} ZQNORM${i}`, String(i)]); rowNums.push(i + 2); }
    const b: Block = { kind: 'table', markdown: renderTable(grid), rows: grid.length, cols: 2, grid, header: true, origin: { row: 1, col: 1 }, rowNums, anchor: { sheet: 'Parts', range: 'A1:B31' } };
    const md = normalize({ blocks: [{ kind: 'heading', level: 1, text: 'Parts', anchor: { sheet: 'Parts', range: 'A1:B31' } }, b] }, { maxGroupChars: 300 });
    const groups = md.split('\n\n').filter((g) => g.includes('| Part | Qty |'));
    expect(groups.length).toBeGreaterThanOrEqual(3);
    for (const g of groups) { expect(g.split('\n')[0]).toMatch(/^<!-- sheet:Parts range:A\d+:B\d+ -->$/); expect(g).toContain('| Part | Qty |\n| --- | --- |'); expect(g.length).toBeLessThan(450); }
    for (let i = 0; i < 30; i++) expect(md.split(`ZQNORM${i} |`).length - 1).toBe(1);   // every data row exactly once
    const ranges = groups.map((g) => /range:(\S+) -->/.exec(g)![1]); expect(ranges[0]).toMatch(/^A2:B\d+$/); expect(ranges[ranges.length - 1]).toMatch(/^A\d+:B31$/);
    // each group's range covers exactly its rows
    for (const g of groups) { const m = /range:A(\d+):B(\d+)/.exec(g)!; const n = g.split('\n').filter((l) => l.startsWith('| item')).length; expect(Number(m[2]) - Number(m[1]) + 1).toBe(n); }
  });

  it('keeps a small table whole, and renders a header-less grid with an empty header', () => {
    const md = normalize({ blocks: [{ kind: 'table', markdown: '', rows: 2, cols: 2, grid: [['a', 'b'], ['c', 'd']], header: false, anchor: {} }] });
    expect(md).toBe('|  |  |\n| --- | --- |\n| a | b |\n| c | d |\n');
  });

  it('maps every line to its running location', () => {
    const md = ['<!-- p:3 -->', '# Alpha', '', 'text a', '', '## Beta', '', 'text b', '', '<!-- p:4 -->', 'text c', '', '<!-- sheet:Parts range:A12:F18 -->', '# Parts', '| x |'].join('\n');
    const l = locForLine(md);
    expect(l[0]).toEqual({ page: 3, marker: true });
    expect(l[3]).toEqual({ page: 3, headingPath: ['Alpha'] });
    expect(l[7]).toEqual({ page: 3, headingPath: ['Alpha', 'Beta'] });
    expect(l[10]).toEqual({ page: 4, headingPath: ['Alpha', 'Beta'] });
    expect(l[12]).toEqual({ page: 4, headingPath: ['Alpha', 'Beta'], sheet: 'Parts', range: 'A12:F18', marker: true });
    expect(l[14]).toEqual({ page: 4, headingPath: ['Parts'], sheet: 'Parts', range: 'A12:F18' });
  });

  it('agrees with the existing chunker: a chunk can be stamped from its start/end lines (page, pageEnd, heading path, sheet range)', () => {
    const blocks: Block[] = [
      { kind: 'heading', level: 1, text: 'Quality Manual', anchor: { page: 1 } },
      { kind: 'para', text: 'Intro text on page one with the token ZQNORMCHUNK1 inside it.', anchor: { page: 1 } },
      { kind: 'heading', level: 2, text: 'Calibration', anchor: { page: 2 } },
      { kind: 'para', text: 'Gauge text on page two with the token ZQNORMCHUNK2 inside it.', anchor: { page: 2 } },
      { kind: 'para', text: 'Carry over on page three with the token ZQNORMCHUNK3 inside it.', anchor: { page: 3 } },
    ];
    const md = normalize({ blocks }); const locs = locForLine(md); const chunks = chunkText('x.md', md, '.md');
    const c1 = chunks.find((c) => c.text.includes('ZQNORMCHUNK1'))!; expect(locForRange(locs, c1.start, c1.end)).toEqual({ page: 1, headingPath: ['Quality Manual'] });
    const c2 = chunks.find((c) => c.text.includes('ZQNORMCHUNK2'))!; const loc2 = locForRange(locs, c2.start, c2.end);
    expect(loc2).toMatchObject({ page: 2, headingPath: ['Quality Manual', 'Calibration'], pageEnd: 3 });   // the chunk runs over the page-3 marker
    expect(c2.heading).toBe(loc2.headingPath!.join(' › '));
    const xl = normalize({ blocks: [{ kind: 'heading', level: 1, text: 'Parts', anchor: { sheet: 'Parts', range: 'A1:C2' } }, { kind: 'table', markdown: '', rows: 2, cols: 3, grid: [['a', 'b', 'c'], ['ZQNORMCELL4', 'e', 'f']], origin: { row: 1, col: 1 }, anchor: { sheet: 'Parts', range: 'A1:C2' } }] });
    const xc = chunkText('b.md', xl, '.md').find((c) => c.text.includes('ZQNORMCELL4'))!; expect(locForRange(locForLine(xl), xc.start, xc.end)).toMatchObject({ sheet: 'Parts', range: 'A1:C2', headingPath: ['Parts'] });
  });
});
