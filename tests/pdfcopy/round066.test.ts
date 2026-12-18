// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.6.6: exactness of a table's page is EARNED. The synthetic copies below reproduce how 0.6.5 gave a table a confident wrong page (any cell found placed it): a date or `Yes` that also stands on an earlier page, a cell merged over rows printed after a page break.
// `pageMap065.ts` is the frozen 0.6.5 mapper: each fixture asserts that it is confidently WRONG here and that the current code is right or flags the passage.
import { describe, expect, it } from 'vitest';
import { distinctive, mapPassagesToPages } from '../../src/pdfPageMap.js';
import { mapPassagesToPages as map065 } from './pageMap065.js';
import { para, sentence } from './synth.js';
const sentenceOf = (k: number): string => sentence(900 + k);

const md = (rows: string[][]): string => rows.map((r, i) => `| ${r.join(' | ')} |` + (i === 0 ? `\n| ${r.map(() => '---').join(' | ')} |` : '')).join('\n');

describe('0.6.6: a table page is earned (6-page copy, tables on pages 3 and 4)', () => {
  // page 2 carries text no passage owns (a floating box): `Reviewed 9/1/2026 Yes 9/2/2026 No`, inside the stretch between the neighbours of the table
  const stray = 'Reviewed 9/1/2026 Yes 9/2/2026 No';
  const distinct = [['9/3/2026', 'Torque wrench calibration tags checked'], ['9/4/2026', 'Supplier certificates are filed in the binder'], ['9/5/2026', 'Out of tolerance items are quarantined at once']];
  it('a date and Yes that also stand on page 2 do not place a table whose other rows are distinctive: right page, exact, the last page is the last row', () => {
    const rows = [['9/1/2026', 'Yes'], ...distinct];   // (a chunk of a table that starts at a data row)
    const pages = [para(1), para(2) + '\n' + stray, para(3) + '\n9/1/2026 Yes\n9/3/2026 Torque wrench calibration tags checked', '9/4/2026 Supplier certificates are filed in the binder\n9/5/2026 Out of tolerance items are quarantined at once', para(5), para(6)];
    const passages = [para(1), para(2), md(rows), para(5), para(6)];
    const old = map065(pages, passages).passages[2]!; expect(old).toMatchObject({ page: 2, approx: false });   // 0.6.5: confident, wrong (the table starts on page 3)
    const now = mapPassagesToPages(pages, passages); expect(now.passages[2]).toMatchObject({ page: 3, pageEnd: 4, approx: false });
    expect(now.passages.map((p) => p.page)).toEqual([1, 2, 3, 5, 6]);
  });
  it('a table of short common values only, whose values also stand on page 2, is flagged and never gets page 2 as an exact page', () => {
    const rows = [['9/1/2026', 'Yes'], ['9/2/2026', 'No']];
    const pages = [para(1), para(2) + '\n' + stray, '9/1/2026 Yes\n9/2/2026 No\n' + para(3), para(4), para(5), para(6)];   // (a 7th passage: the paragraph after the table)
    const passages = [para(1), para(2), md(rows), para(3), para(4), para(5), para(6)];
    expect(map065(pages, passages).passages[2]).toMatchObject({ page: 2, approx: false });   // 0.6.5: confident, wrong (the table is on page 3)
    const now = mapPassagesToPages(pages, passages).passages[2]!; expect(now.approx).toBe(true); expect(now.page).toBeLessThanOrEqual(3); expect(now.pageEnd ?? now.page).toBeGreaterThanOrEqual(3);
  });
  it('a table of short values whose last row value also stands on a later page: the end is not exact either', () => {
    const rows = [['9/1/2026', 'Yes'], ['9/2/2026', 'No']]; const later = 'Closed 9/2/2026 No';
    const pages = [para(1), para(2), '9/1/2026 Yes\n9/2/2026 No', para(4) + '\n' + later, para(5), para(6)];
    const now = mapPassagesToPages(pages, [para(1), para(2), md(rows), para(4), para(5), para(6)]).passages[2]!; expect(now.approx).toBe(true);
  });
  it('a merged cell found on the wrong side of a page break: 0.6.5 is exact and wrong, now the first row is doubted and the page is the next row\'s', () => {
    const rows = [['Calibration records control requirement', 'Gauge tags are visible on every gauge'], ['', 'Certificates are on file for each gauge'], ['', 'Out of tolerance items are quarantined'], ['', 'Records are kept for the retention period']];
    // the converter lost the words of the first check (a garbled line), printed the merged cell after the break (beside the middle rows) and broke the table between row 2 and row 3
    const pages = [para(1), para(2), para(3) + '\nQuorbit stanza fluxion vermillion\nCertificates are on file for each gauge', 'Calibration records control requirement\nOut of tolerance items are quarantined\nRecords are kept for the retention period', para(5), para(6)];
    const passages = [para(1), para(2), para(3), md(rows), para(5), para(6)];
    expect(map065(pages, passages).passages[3]).toMatchObject({ page: 4, approx: false });   // 0.6.5: confident, wrong
    const now = mapPassagesToPages(pages, passages).passages[3]!; expect(now).toMatchObject({ page: 3, approx: true }); expect(now.pageEnd).toBe(4);
  });
  it('a merged cell printed beside the middle of its rows with the other cells of the first row found: exact, as before', () => {
    const rows = [['Calibration records control requirement', 'Gauge tags are visible on every gauge'], ['', 'Certificates are on file for each gauge'], ['', 'Out of tolerance items are quarantined']];
    const pages = [para(1), para(2), para(3) + '\nGauge tags are visible on every gauge\nCertificates are on file for each gauge', 'Calibration records control requirement\nOut of tolerance items are quarantined', para(5), para(6)];
    expect(mapPassagesToPages(pages, [para(1), para(2), para(3), md(rows), para(5), para(6)]).passages[3]).toMatchObject({ page: 3, pageEnd: 4, approx: false });
  });
  it('a distinctive cell found on two pages of the stretch is ambiguous (flagged, the earliest page); one match in the stretch is exact even when the text also stands on an earlier page', () => {
    const phrase = 'Operator signs the batch record before release';
    const rows = [['Step', 'Action'], ['1', phrase], ['2', 'Inspector verifies the lot number against the order']];
    const twice = [para(1), para(2), para(3) + '\n' + phrase, 'Step Action\n1 ' + phrase + '\n2 Inspector verifies the lot number against the order', para(5), para(6)];
    const two = mapPassagesToPages(twice, [para(1), para(2), para(3), md(rows), para(5), para(6)]).passages[3]!; expect(two).toMatchObject({ page: 3, approx: true });
    const earlier = [para(1), para(2) + '\n' + phrase, para(3), 'Step Action\n1 ' + phrase + '\n2 Inspector verifies the lot number against the order', para(5), para(6)];
    expect(mapPassagesToPages(earlier, [para(1), para(2) + ' ' + phrase, para(3), md(rows), para(5), para(6)]).passages[3]).toMatchObject({ page: 4, approx: false });
  });
  it('the first-row cells on different pages: the earliest page, flagged', () => {
    const rows = [['Item', 'Check'], ['Calibration records control requirement', 'Gauge tags are visible on every gauge'], ['x', 'Certificates are on file for each gauge']];
    const pages = [para(1), para(2), 'Item Check\nGauge tags are visible on every gauge', 'Calibration records control requirement\nCertificates are on file for each gauge', para(5), para(6)];
    expect(mapPassagesToPages(pages, [para(1), para(2), md(rows), para(5), para(6)]).passages[2]).toMatchObject({ page: 3, approx: true });
  });
  it('distinctive: three words, or a long token; a date, Yes, N/A and a form name are not', () => {
    for (const t of [['torque', 'wrench', 'tags'], ['calibration'], ['qpp-083-1-f1'.replace(/-/g, '')]]) expect(distinctive(t)).toBe(true);
    for (const t of [['9', '1', '2026'], ['yes'], ['n', 'a'], ['form', 'qpp', '083'], ['10', 'mm']]) expect(distinctive(t)).toBe(false);
  });
});

describe('0.6.6: a table whose chunks all begin with the same spanning title row', () => {
  // The real shape: one table of 25 content rows in a 6-page copy; every chunk of 3 to 4 rows starts with the same title row (6 words in the first cell, the 4 other cells empty); the title row is printed ONCE, on page 3 where the table starts;
  // the content rows (a 2-word cell, a cell of 40 to 78 words, 3 empty cells) are on pages 3 to 5. A chunk gets the page of its first row WITH CONTENT, never the page of the title row, and none is approximate.
  const TITLE = 'Audit checklist for the quality process area';
  const content = (i: number): string[] => [`Item ${i + 1}`, para(i + 40, 3 + (i % 3) * 1) + ` clause ${i + 700}`, '', '', ''];
  const rowPage = (i: number): number => (i < 8 ? 3 : i < 17 ? 4 : 5);
  const rows = Array.from({ length: 25 }, (_, i) => content(i));
  const printed = (from: number, to: number): string => rows.slice(from, to).map((r) => `${r[0]} ${r[1]}`).join('\n');
  const pages = [para(1), para(2), para(3) + '\n' + TITLE + '\n' + printed(0, 8), printed(8, 17), printed(17, 25), para(6)];
  const cut: number[] = []; for (let i = 0, k = 0; i < 25; k++) { cut.push(i); i += 3 + (k % 2); }   // chunks of 3, 4, 3, 4 ... rows
  const chunks = cut.map((a, k) => ({ a, b: Math.min(25, cut[k + 1] ?? 25) }));
  const chunkText = (c: { a: number; b: number }): string => md([[TITLE, '', '', '', ''], ...rows.slice(c.a, c.b)]);
  const want = (c: { a: number; b: number }): { page: number; pageEnd?: number } => ({ page: rowPage(c.a), ...(rowPage(c.b - 1) > rowPage(c.a) ? { pageEnd: rowPage(c.b - 1) } : {}) });
  for (const [name, between] of [['chunks one after the other', false], ['a paragraph between the chunks (the repeated title row is not recognised as a repeat)', true]] as const) {
    it(name + ': every chunk is on the page of its first content row, none on the title row\'s page, none approximate', () => {
      const texts: string[] = [para(1), para(2)]; const idx: number[] = [];
      chunks.forEach((c, k) => { idx.push(texts.length); texts.push(chunkText(c)); if (between && k < chunks.length - 1) texts.push('Reviewer note ' + sentenceOf(k)); });
      texts.push(para(6));
      const pg = between ? pages.map((p, i) => p) : pages;
      const r = mapPassagesToPages(pg, texts).passages;
      if (between) { const old = map065(pg, texts).passages; expect(chunks.filter((c, k) => old[idx[k]!]!.page !== want(c).page).length).toBe(0); }   // 0.6.5 was right on this shape (a field report): the 0.6.6 rule must not lose it
      chunks.forEach((c, k) => { expect(r[idx[k]!], `chunk ${k}`).toMatchObject({ ...want(c), approx: false }); if (k > 0 && want(c).page > 3) expect(r[idx[k]!]!.page).not.toBe(3); });
    });
  }
});
