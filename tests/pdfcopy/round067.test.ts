// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.6.7: 0.6.6 made a table's page so hard to earn that tables of one form were flagged as approximate although the flagged range always held the right page (a field report: 2 approximate pages of 826 became 48). A table that no distinctive cell places is now
// looked up once more INSIDE the stretch between its confident neighbours, with the cells of its first row with content and of its last row, even a cell of 2 words that is common elsewhere: found on ONE page of the stretch, it places the table exactly.
// `pageMap066.ts` is the frozen 0.6.6 mapper: each fixture asserts that it flags the tables and that the current code does not (and is right). The guards of 0.6.6 stay in round066.test.ts.
import { describe, expect, it } from 'vitest';
import { mapPassagesToPages } from '../../src/pdfPageMap.js';
import { mapPassagesToPages as map066 } from './pageMap066.js';
import { para } from './synth.js';
import { checklist, md } from './tableFixtures.js';

import type { Want } from './tableFixtures.js';
const same = (g: { page?: number; pageEnd?: number }, w: Want): boolean => g.page === w.page && g.pageEnd === w.pageEnd;
interface Run { flagged: number; wrong: number; exactWrong: number; tables: number }
function judge(pages: string[], texts: string[], at: number[], want: Want[], f: typeof mapPassagesToPages): Run {
  const r = f(pages, texts).passages; let flagged = 0, wrong = 0, exactWrong = 0;
  at.forEach((idx, k) => { const x = r[idx]!; if (x.approx) flagged++; if (!same(x, want[k]!)) { wrong++; if (!x.approx) exactWrong++; } });
  return { flagged, wrong, exactWrong, tables: at.length };
}

describe('0.6.7: the audit checklist shape (25 tables, a spanning title row each, common content cells)', () => {
  const cases = [
    ['ids restart in every table, titles at the head of the first row', { restart: true, pool: 4, rpp: 3, title: 'each' }],
    ['ids run on over the whole form', { restart: false, pool: 4, rpp: 3, title: 'each' }],
    ['a bigger pool of phrases, 4 rows to a page', { restart: true, pool: 6, rpp: 4, title: 'each' }],
    ['a reviewer note between the tables', { restart: true, pool: 4, rpp: 3, title: 'each', between: true }],
    ['the unique title row stands at the foot of the page BEFORE the first content row', { restart: true, pool: 4, rpp: 3, title: 'orphan' }],
  ] as const;
  for (const [name, o] of cases) {
    it(name + ': 0.6.6 flags most tables, 0.6.7 flags none, and every page is the first content row\'s (to the last row\'s)', () => {
      const f = checklist(o); expect(f.nPages).toBeGreaterThanOrEqual(30);   // (a long form, a table breaks over a page often)
      const old = judge(f.pages, f.texts, f.at, f.want, map066); const now = judge(f.pages, f.texts, f.at, f.want, mapPassagesToPages);
      expect(old.flagged).toBeGreaterThanOrEqual(0.5 * old.tables);   // 0.6.6: flagged noise (the flagged range held the right page)
      expect(old.exactWrong).toBe(0);
      expect(now).toEqual({ flagged: 0, wrong: 0, exactWrong: 0, tables: 25 });
      if (o.title === 'orphan') {   // a chunk that starts on a page of its own is not put on the page where its title row stands
        expect(f.aligned).toBeGreaterThan(0);
        f.at.forEach((idx, k) => { if (k > 0) expect(mapPassagesToPages(f.pages, f.texts).passages[idx]!.page).toBe(f.want[k]!.page); });
      }
      console.log(`[0.6.7 checklist: ${name}] ${f.nPages} pages, 25 tables: 0.6.6 approximate ${old.flagged}, 0.6.7 approximate ${now.flagged}, wrong ${now.wrong}`);
    });
  }
});

describe('0.6.7: the supplier questionnaire shape (5 chunks of 10 to 20 rows, no spanning row, one page each)', () => {
  // the rows are [a 2-word number, Yes / No, Yes / No, empty]: no cell is distinctive and the numbers restart in every chunk (from 1, 6 or 11, so that the first line of a page is not taken for a running header); the neighbours are far away (form text on page 2 and on page 8)
  const sizes = [12, 18, 10, 20, 15]; const start = [1, 6, 11, 1, 6];
  const build = () => {
    const rowsOf = sizes.map((s, k) => Array.from({ length: s }, (_, j) => [`Item ${start[k]! + j}`, (j + k) % 3 ? 'Yes' : 'No', (j * 2 + k) % 3 ? 'Yes' : 'No', '']));
    const pages = [para(1), para(2), ...rowsOf.map((rs) => rs.map((r) => r.slice(0, 3).join(' ')).join('\n')), para(91), para(92)];
    const texts = [para(1), para(2), ...rowsOf.map((rs) => md([['Number', 'Answer', 'Rating', 'Remark'], ...rs])), para(91), para(92)];
    return { pages, texts, at: sizes.map((_, k) => 2 + k), want: sizes.map((_, k) => ({ page: 3 + k })) as Want[] };
  };
  it('0.6.6 flags the single page of every chunk, 0.6.7 is exact (the numbers are found once in the stretch)', () => {
    const f = build(); const old = judge(f.pages, f.texts, f.at, f.want, map066); const now = judge(f.pages, f.texts, f.at, f.want, mapPassagesToPages);
    expect(old.flagged).toBe(5); expect(old.exactWrong).toBe(0); expect(now).toEqual({ flagged: 0, wrong: 0, exactWrong: 0, tables: 5 });
    console.log(`[0.6.7 questionnaire] 5 tables: 0.6.6 approximate ${old.flagged}, 0.6.7 approximate ${now.flagged}`);
  });
  it('a window that is one page by its confident neighbours is exact in both versions (the table is on that page)', () => {
    const pages = [para(1), para(2) + '\nItem 1 Yes\nItem 2 No\nItem 3 Yes\n' + para(3), para(4), para(5)];
    const texts = [para(1), para(2), md([['Number', 'Answer'], ['Item 1', 'Yes'], ['Item 2', 'No'], ['Item 3', 'Yes']]), para(3), para(4), para(5)];
    expect(map066(pages, texts).passages[2]).toMatchObject({ page: 2, approx: false }); expect(mapPassagesToPages(pages, texts).passages[2]).toMatchObject({ page: 2, approx: false });
  });
});

describe('0.6.7: what is still flagged (exact stays earned)', () => {
  const rows = [['Number', 'Answer'], ['Item 1', 'Yes'], ['Item 2', 'No'], ['Item 3', 'Yes'], ['Item 4', 'No']];
  const texts = [para(1), para(2), md(rows), para(7), para(8), para(9)];
  it('every number of the table found on two pages of the stretch (a recap copy of the form text) is not guessed: flagged, the range holds the real page', () => {
    const pages = [para(1), para(2), 'Item 1 Yes\nItem 2 No', 'Item 3 Yes\nItem 4 No\nRecap Item 1 Yes Item 2 No Item 3 Yes Item 4 No ' + para(7), para(8), para(9)];
    for (const f of [map066, mapPassagesToPages]) expect(f(pages, texts).passages[2]!.approx).toBe(true);   // (unchanged: the window gives no single page, so nothing is claimed)
  });
  it('the numbers of the table on a page of the stretch that is a recap of them: flagged (a recap on a later page is not mistaken for the table)', () => {
    const pages = [para(1), para(2), 'Item 1 Yes\nItem 2 No\nItem 3 Yes\nItem 4 No', 'Recap Item 1 Yes Item 2 No Item 3 Yes Item 4 No ' + para(7), para(8), para(9)];
    expect(mapPassagesToPages(pages, texts).passages[2]!.approx).toBe(true);
  });
  it('common numbers that also stand on an EARLIER page (outside the stretch) do not decide the page; inside the stretch they do: 0.6.6 flags, 0.6.7 is exact on the real pages', () => {
    const pages = [para(1), 'Item 1 Yes Item 2 No Item 3 Yes Item 4 No\n' + para(2), 'Item 1 Yes\nItem 2 No\nItem 3 Yes', 'Item 4 No\n' + para(7), para(8), para(9)];
    expect(map066(pages, texts).passages[2]!.approx).toBe(true);
    expect(mapPassagesToPages(pages, texts).passages[2]).toMatchObject({ page: 3, pageEnd: 4, approx: false });
  });
  it('the cells of one row on different pages (the converter printed them in another order): flagged', () => {
    const t = [para(1), para(2), md([['Number', 'Answer'], ['Item 1 first check', 'Blue line closed']]), para(7), para(8), para(9)];
    const pages = [para(1), para(2), 'Item 1 first check', 'Blue line closed ' + para(7), para(8), para(9)];
    expect(mapPassagesToPages(pages, t).passages[2]!.approx).toBe(true);
  });
  it('the numbers of the table stand only OUTSIDE the stretch (on two earlier pages) and its own page lost them: flagged, never placed by an earlier page', () => {
    const pages = ['Item 1 Yes Item 2 No Item 3 Yes Item 4 No\n' + para(1), 'Item 1 Yes Item 2 No Item 3 Yes Item 4 No\n' + para(2), 'Quorbit stanza fluxion vermillion', para(7), para(8), para(9)];
    for (const f of [map066, mapPassagesToPages]) expect(f(pages, texts).passages[2]!.approx).toBe(true);
  });
  it('a date or Yes / No only (no cell of 2 words with letters) stays flagged however few places it has', () => {
    const t = [para(1), para(2), md([['Date', 'Ok'], ['9/1/2026', 'Yes'], ['9/2/2026', 'No'], ['9/3/2026', 'No'], ['9/4/2026', 'Yes']]), para(7), para(8), para(9)];
    const pages = [para(1), para(2), '9/1/2026 Yes\n9/2/2026 No', '9/3/2026 No\n9/4/2026 Yes\n' + para(7), para(8), para(9)];
    expect(mapPassagesToPages(pages, t).passages[2]!.approx).toBe(true);
  });
  it('a spanning title row that stands on a page of its own never places the chunk: the page is the first content row\'s', () => {
    const t = [para(1), para(2), md([['Section audit of the gauge room', '', '', '', ''], ['Item 1', 'Yes', '', '', ''], ['Item 2', 'No', '', '', '']]), para(7), para(8), para(9)];
    const pages = [para(1), para(2) + '\nSection audit of the gauge room', 'Item 1 Yes\nItem 2 No', para(7), para(8), para(9)];
    expect(mapPassagesToPages(pages, t).passages[2]).toMatchObject({ page: 3, approx: false });
  });
});
