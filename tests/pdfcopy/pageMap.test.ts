// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The page mapping (pure): which page of the PDF copy is each passage of the Word file on. Documents are synthetic; the expected page comes from the paragraph-per-page layout, not from the algorithm under test.
import { describe, expect, it } from 'vitest';
import { alignWords, joinHyphenation, mapPassagesToPages, normalizeForMatch, stripRepeatedEdges, tokenize } from '../../src/pdfPageMap.js';
import { accuracy, groupPassages, paginate, para, rng, sentence } from './synth.js';

describe('normalising', () => {
  it('folds case, ligatures, smart quotes, dashes, bullets and soft hyphens', () => {
    expect(tokenize('The ﬁrst “quoted” word – isn’t it?')).toEqual(['the', 'first', 'quoted', 'word', 'isn\'t', 'it']);
    expect(tokenize('• Step one\u00AD ok  – done')).toEqual(['step', 'one', 'ok', 'done']);
    expect(normalizeForMatch('ﬃ ﬂ')).toBe('ffi fl');
  });
  it('joins a word broken at the end of a line, and leaves a real hyphen alone', () => {
    expect(joinHyphenation('the exam- ple of a state-of-the-art tool - and more')).toBe('the example of a state-of-the-art tool - and more');
    expect(tokenize(joinHyphenation('calibra- tion interval'))).toEqual(['calibration', 'interval']);
  });
  it('removes a header and a footer that repeat on most pages (digits ignored) and keeps a lone word that starts many pages', () => {
    const body = (k: number): string[] => tokenize(`${['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'][k]} ${para(k)}`);   // (pages that begin with the same word would make that word part of the "header")
    const page = (k: number): string[] => [...tokenize('acme quality manual controlled copy'), ...body(k), ...tokenize(`page ${k} of 9`)];
    const out = stripRepeatedEdges([1, 2, 3, 4, 5].map(page));
    expect(out[2]).toEqual(body(3));
    const the = (k: number): string[] => ['the', ...tokenize(`${['pump', 'valve', 'motor', 'belt'][k - 1]} ${para(k + 20)}`)];
    expect(stripRepeatedEdges([1, 2, 3, 4].map(the))[0]![0]).toBe('the');
    expect(stripRepeatedEdges([page(1)])[0]).toEqual(page(1)); expect(stripRepeatedEdges([page(1), page(2)])[0]).toEqual(body(1));   // one page: nothing is removed; two pages: a header and a footer on both are
  });
});

describe('the alignment', () => {
  it('is monotone and matches identical lists word for word', () => {
    const w = tokenize('one two three four five six seven eight'); const m = alignWords(w, w); expect([...m]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
  it('skips words only one side has and keeps the order', () => {
    const w = tokenize('a1 b2 c3 d4 e5 f6 g7 h8 i9 j10'); const t = tokenize('a1 b2 NOISE c3 d4 e5 EXTRA MORE f6 g7 h8 i9 j10');
    const m = [...alignWords(w, t)]; expect(m).toEqual([0, 1, 3, 4, 5, 8, 9, 10, 11, 12]);
    for (let i = 1; i < m.length; i++) expect(m[i]!).toBeGreaterThan(m[i - 1]!);
  });
});

describe('mapping passages to pages', () => {
  it('maps every passage of a plain 40-paragraph document to its page (4 paragraphs per page)', () => {
    const paras = Array.from({ length: 40 }, (_, i) => para(i)); const lay = paginate(paras, 4); const ps = groupPassages(paras, lay);
    const r = mapPassagesToPages(lay.pages, ps.map((p) => p.text)); const a = accuracy(r.passages, ps);
    expect(a.pctExact).toBe(100); expect(r.mapped).toBe(ps.length); expect(r.approx).toBe(0); expect(r.pages).toBe(10);
    expect(ps.some((p) => p.pageEnd !== undefined)).toBe(true);   // the fixture does contain passages across a page break
  });
  it('a passage across a page break gets page and pageEnd = page + 1', () => {
    const paras = Array.from({ length: 6 }, (_, i) => para(i)); const lay = paginate(paras, 3);
    const r = mapPassagesToPages(lay.pages, [paras[0]!, paras.slice(2, 4).join('\n\n'), paras[5]!]);
    expect(r.passages.map((p) => [p.page, p.pageEnd])).toEqual([[1, undefined], [1, 2], [2, undefined]]);
  });
  it('resolves repeated phrases in reading order: one boilerplate paragraph every third paragraph, and near-identical sentences', () => {
    const boiler = 'NOTE: Do not proceed until the previous step has been signed off by the inspector in the log book.';
    const paras: string[] = []; for (let i = 0; i < 45; i++) paras.push(i % 3 === 2 ? boiler : `The operator records the gauge reading for station ${i % 4} and signs the shift log before the next shift starts, item ${i}.`);
    const lay = paginate(paras, 5); const ps = groupPassages(paras, lay, 2, 11);
    const r = mapPassagesToPages(lay.pages, ps.map((p) => p.text)); const a = accuracy(r.passages, ps);
    expect(a.pctExact).toBeGreaterThanOrEqual(95); expect(r.passages.every((p, i) => i === 0 || (p.page ?? 0) >= (r.passages[i - 1]!.page ?? 0))).toBe(true);
  });
  it('ignores a header and a footer printed on every page', () => {
    const paras = Array.from({ length: 36 }, (_, i) => para(i)); const lay = paginate(paras, 4, (b, p, n) => `ACME Quality Manual Controlled Copy\n${b}\nRev B  Page ${p} of ${n}`); const ps = groupPassages(paras, lay);
    const a = accuracy(mapPassagesToPages(lay.pages, ps.map((p) => p.text)).passages, ps); expect(a.pctExact).toBe(100); expect(a.approx).toBe(0);
  });
  it('reads through hyphenation at line ends, ligatures and typographic quotes in the PDF', () => {
    const paras = ['The ﬁrst calibration interval is twelve months and the “gauge” must be tagged after every check by the inspector on duty.', 'Records of the inspection are kept in the controlled binder for ten years by the quality department.', 'The supplier’s certificate is filed with the incoming inspection report before the lot is released to stock.', 'Torque values are verified with a calibrated wrench at the start of every shift and recorded on the checklist.'];
    const pages = ['The ﬁrst calibra- tion interval is twelve months and the “gauge” must be tagged after every check by the inspector on duty.\nRecords of the inspec- tion are kept in the controlled binder for ten years by the quality department.', 'The supplier’s certificate is filed with the incoming inspection report before the lot is released to stock.\nTorque values are verified with a cali- brated wrench at the start of every shift and recorded on the checklist.'];
    const r = mapPassagesToPages(pages, [paras[0]!.replace('ﬁ', 'fi'), paras[1]!, paras[2]!.replace('’', "'"), paras[3]!]);
    expect(r.passages.map((p) => p.page)).toEqual([1, 1, 2, 2]); expect(r.approx).toBe(0);
  });
  it('a long table: rows are found page by page, also when the PDF reads the cells of a row in another order', () => {
    const rows = Array.from({ length: 60 }, (_, i) => [`PN-${2000 + i}`, `Bracket ${sentence(i).split(' ').slice(1, 3).join(' ')}`, `${10 + (i % 7)} mm`, i % 2 ? 'steel' : 'brass']);
    const md = (from: number, to: number): string => `| Part | Name | Size | Material |\n| --- | --- | --- | --- |\n` + rows.slice(from, to).map((r) => `| ${r.join(' | ')} |`).join('\n');
    const perPage = 15; const pages = Array.from({ length: 4 }, (_, p) => 'Parts list\n' + rows.slice(p * perPage, (p + 1) * perPage).map((r) => `${r[3]} ${r[0]} ${r[1]} ${r[2]}`).join('\n'));   // cells in another order
    const groups = [[0, 8], [8, 17], [17, 30], [30, 41], [41, 52], [52, 60]]; const want = groups.map(([a, b]) => ({ page: Math.floor(a! / perPage) + 1, ...(Math.floor((b! - 1) / perPage) + 1 > Math.floor(a! / perPage) + 1 ? { pageEnd: Math.floor((b! - 1) / perPage) + 1 } : {}) }));
    const r = mapPassagesToPages(pages, groups.map(([a, b]) => md(a!, b!))); const a = accuracy(r.passages, want);
    expect(a.pctExact).toBeGreaterThanOrEqual(83);   // (a passage that starts on the last row of a page is the one place where the first matched word can fall on the next page)
    expect(r.passages.every((p) => p.located)).toBe(true);
  });
  it('a passage whose words are not in the copy (a header note, a text box) takes its neighbour\'s page and is marked approximate; the neighbour itself is exact', () => {
    const paras = Array.from({ length: 8 }, (_, i) => para(i)); const lay = paginate(paras, 4);
    const r = mapPassagesToPages(lay.pages, [paras.slice(0, 4).join('\n\n'), paras.slice(4).join('\n\n'), 'Header: Zorblax Quillion Ministry of Tessellation', 'Text box: Frumious Bandersnatch']);
    expect(r.passages[0]).toMatchObject({ page: 1, approx: false, located: true }); expect(r.passages[0]).not.toHaveProperty('pageEnd'); expect(r.passages[1]).toMatchObject({ page: 2, approx: false });
    expect(r.passages[2]).toMatchObject({ page: 2, approx: false }); expect(r.passages[3]).toMatchObject({ page: 2, approx: false }); expect(r.approx).toBe(0); expect(r.none).toBe(0);   // 0.6.5: both bounds are page 2 (the passage before ends there, the copy ends there): exact
    const three = paginate(Array.from({ length: 12 }, (_, i) => para(i)), 4); const mid = mapPassagesToPages(three.pages, [Array.from({ length: 4 }, (_, i) => para(i)).join('\n\n'), 'Zorblax Quillion Tessellation', Array.from({ length: 4 }, (_, i) => para(i + 8)).join('\n\n')]);
    expect(mid.passages[1]).toMatchObject({ page: 1, pageEnd: 3, approx: true, located: false });   // between page 1 and page 3: the range, approximate
  });
  it('a passage with few of its words in the copy is located but approximate', () => {
    const paras = Array.from({ length: 4 }, (_, i) => para(i)); const lay = paginate(paras, 2);
    const noisy = paras[2]! + ' ' + Array.from({ length: 40 }, (_, i) => `zz${i}qq`).join(' ');
    const r = mapPassagesToPages(lay.pages, [paras[0]!, noisy]); expect(r.passages[1]).toMatchObject({ page: 2, located: true, approx: true });
  });
  it('nothing in common, no pages, no passages: no page at all, no crash', () => {
    expect(mapPassagesToPages(['lorem ipsum dolor sit amet consectetur'], ['entirely different words about welding rods']).passages[0]).toMatchObject({ page: 1, approx: false });   // a copy of one page: every passage is on it
    expect(mapPassagesToPages(['lorem ipsum dolor sit amet', 'consectetur adipiscing elit sed do', 'eiusmod tempor incididunt'], ['entirely different words about welding rods']).passages[0]).toMatchObject({ page: 1, pageEnd: 3, located: false, approx: true });
    expect(mapPassagesToPages([], ['some passage text here']).none).toBe(1); expect(mapPassagesToPages(['page text'], []).passages).toEqual([]);
  });
  it('measured on noisy copies: 3 % of the words dropped and 2 % replaced in the PDF text, a header and a footer, repeated boilerplate every fifth paragraph', () => {
    let total = 0, exact = 0, approx = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = rng(seed * 101); const boiler = 'NOTE: Do not proceed until the previous step has been signed off by the inspector in the log book.';
      const paras = Array.from({ length: 90 }, (_, i) => (i % 5 === 4 ? boiler : para(i + seed * 1000, 2))); const lay = paginate(paras, 3, (b, p, n) => `ACME Controlled Copy rev ${seed}\n${b}\nPage ${p} of ${n}`);
      const noisy = lay.pages.map((pg) => pg.split(/(\s+)/).map((w) => { if (/^\s+$/.test(w) || !w) return w; const x = r(); return x < 0.03 ? '' : x < 0.05 ? 'qzx' + Math.floor(r() * 99) : w; }).join(''));
      const ps = groupPassages(paras, lay, 3, seed); const a = accuracy(mapPassagesToPages(noisy, ps.map((p) => p.text)).passages, ps); total += a.passages; exact += a.exact; approx += a.approx;
    }
    console.log(`[pdfcopy mapping, noisy] ${exact} of ${total} passages on the right page (${Math.round((1000 * exact) / total) / 10} %), ${approx} approximate (${Math.round((1000 * approx) / total) / 10} %)`);
    expect(exact / total).toBeGreaterThanOrEqual(0.95);
  });
  it('header / footer text is page 1, exact, kind header; a header note packed into a body passage is left out of its words', () => {
    const paras = Array.from({ length: 12 }, (_, i) => para(i)); const lay = paginate(paras, 4);
    const note = '> Footer: Controlled copy QM-001\n\n> Header: Quality Manual rev B';
    const r = mapPassagesToPages(lay.pages, [paras.slice(0, 4).join('\n\n'), paras.slice(8).join('\n\n') + '\n\n' + note, note, '> Header: x']);
    expect(r.passages[2]).toEqual({ page: 1, approx: false, located: true, coverage: 1, kind: 'header' }); expect(r.passages[3]).toMatchObject({ page: 1, kind: 'header', approx: false });
    expect(r.passages[1]).toMatchObject({ page: 3, approx: false, located: true }); expect(r.passages[1]).not.toHaveProperty('kind'); expect(r.approx).toBe(0); expect(r.mapped).toBe(4);
    expect(mapPassagesToPages([], [note]).passages[0]).toMatchObject({ located: false, approx: true });   // no page to put it on
  });
  const rowsOf = (n: number): string[][] => Array.from({ length: n }, (_, i) => [`PN-${5000 + i}`, `Bracket ${i % 7} ${sentence(i).split(' ')[1]}`, `${10 + i} mm`, i % 2 ? 'steel' : 'brass']);
  const md = (rows: string[][], head = ['Part', 'Name', 'Size', 'Material']): string => [head, ...rows].map((r, i) => `| ${r.join(' | ')} |` + (i === 0 ? '\n| --- | --- | --- | --- |' : '')).join('\n');
  it('a table is aligned cell by cell: cells in another order, or a cell of two lines interleaved with its neighbours, still give the exact first and last page, and no approximate mark', () => {
    const rows = rowsOf(60); const perPage = 15; const pageOf = (i: number): number => Math.floor(i / perPage) + 1;
    const pageTexts = (mk: (r: string[]) => string): string[] => Array.from({ length: 4 }, (_, p) => 'Parts list\n' + (p ? '' : mk(['Part', 'Name', 'Size', 'Material']) + '\n') + rows.slice(p * perPage, (p + 1) * perPage).map(mk).join('\n'));
    const groups = [[0, 9], [9, 22], [22, 31], [31, 47], [47, 60]]; const want = groups.map(([a, b]) => ({ page: pageOf(a!), ...(pageOf(b! - 1) > pageOf(a!) ? { pageEnd: pageOf(b! - 1) } : {}) }));
    const passages = groups.map(([a, b]) => md(rows.slice(a, b)));
    const reversed = mapPassagesToPages(pageTexts((r) => [...r].reverse().join(' ')), passages); expect(accuracy(reversed.passages, want)).toMatchObject({ pctExact: 100, approx: 0 });
    const interleaved = mapPassagesToPages(pageTexts((r) => `${r[0]} ${r[1].split(' ')[0]} ${r[2]} ${r[3]}\n${r[1].split(' ').slice(1).join(' ')}`), passages); expect(accuracy(interleaved.passages, want)).toMatchObject({ pctExact: 100, approx: 0 });
    expect(reversed.mapped).toBe(5);
  });
  it('the header row a continued table repeats is not a cell of its own; the first group\'s header row is (the table starts on its page)', () => {
    const rows = rowsOf(20); const pageTexts = [0, 1].map((p) => (p ? '' : 'Part Name Size Material\n') + rows.slice(p * 10, p * 10 + 10).map((r) => r.join(' ')).join('\n'));   // the converter prints the header row once, on page 1
    const r = mapPassagesToPages(pageTexts, [md(rows.slice(0, 10)), md(rows.slice(10, 20))]); expect(r.passages.map((p) => [p.page, p.pageEnd ?? null, p.approx])).toEqual([[1, null, false], [2, null, false]]);
  });
  it('a cell that cannot be found: passed over, the page comes from the next one and is marked approximate; cells in the middle that are missing do not matter', () => {
    const rows = rowsOf(20); const pageTexts = [0, 1].map((p) => (p ? '' : 'Part Name Size Material\n') + rows.slice(p * 10, p * 10 + 10).map((r) => r.join(' ')).join('\n'));
    const gone = pageTexts.map((t) => t.replace('PN-5010', '').replace('PN-5019 ', '').replace('PN-5003', ''));
    const r = mapPassagesToPages(gone, [md(rows.slice(5, 20))]); expect(r.passages[0]).toMatchObject({ page: 1, pageEnd: 2, located: true });
    const edge = mapPassagesToPages(pageTexts.map((t) => t.split('\n').filter((l) => !l.startsWith('PN-5010')).join('\n')), [md(rows.slice(0, 10)), md(rows.slice(10, 20))]); expect(edge.passages[1]).toMatchObject({ page: 2 });   // its first ROW is not there: the page is that of the cells that are (a row's other cells may be found elsewhere in the stretch: not approximate then)
    expect(mapPassagesToPages(pageTexts, [md(rows.slice(2, 8))]).passages[0]).toMatchObject({ page: 1, approx: false });
  });
  it('a passage of a paragraph and a table: the page of the paragraph, the last page of the table', () => {
    const rows = rowsOf(12); const intro = para(7); const pageTexts = ['Parts\n' + intro + '\nPart Name Size Material\n' + rows.slice(0, 4).map((r) => r.join(' ')).join('\n'), rows.slice(4, 8).map((r) => r.join(' ')).join('\n'), rows.slice(8).map((r) => r.join(' ')).join('\n')];
    const r = mapPassagesToPages(pageTexts, [`# Parts\n\n${intro}\n\n${md(rows)}`]); expect(r.passages[0]).toMatchObject({ page: 1, pageEnd: 3, approx: false });
  });
  it('0.6.5 B: the last passage of a short document that cannot be aligned lies between the page the one before ends on and the last page; one page between is exact', () => {
    const paras = Array.from({ length: 6 }, (_, i) => para(i)); const lay = paginate(paras, 3); const notes = '\n\n> Footer: Page 1 of 1\n\n> Header: PROCESS NO QPP-0831 Control of Documents Rev C';
    const fragment = 'Zorblax quillion tessellation frumious bandersnatch ministry today';
    const two = mapPassagesToPages(lay.pages, [paras.slice(0, 3).join('\n\n'), paras.slice(3).join('\n\n'), fragment + notes]);
    expect(two.passages[2]).toMatchObject({ page: 2, approx: false, located: true }); expect(two.passages[2]).not.toHaveProperty('pageEnd');   // the one before ends on page 2, the copy ends on page 2
    const three = paginate(Array.from({ length: 9 }, (_, i) => para(i)), 3); const spans = mapPassagesToPages(three.pages, [Array.from({ length: 3 }, (_, i) => para(i)).join('\n\n'), fragment + notes]);
    expect(spans.passages[1]).toMatchObject({ page: 1, pageEnd: 3, approx: true });   // the one before ends on page 1, the copy has 3 pages: the range, approximate
    const first = mapPassagesToPages(lay.pages, [fragment, paras.slice(0, 3).join('\n\n'), paras.slice(3).join('\n\n')]); expect(first.passages[0]).toMatchObject({ page: 1, approx: false });   // before the first: page 1, up to where the next starts: page 1
    const weak = mapPassagesToPages(lay.pages, [paras.slice(0, 3).join('\n\n'), paras.slice(3).join('\n\n'), 'the of ' + Array.from({ length: 14 }, (_, i) => `qzx${i}`).join(' ') + ' the operator records' + notes]); expect(weak.passages[2]).toMatchObject({ page: 2, approx: false });   // a weak match inside a one-page range is exact
    expect(mapPassagesToPages([lay.pages[0]!], [fragment, paras[0]!]).passages.every((p) => p.page === 1 && !p.approx)).toBe(true);   // a copy of one page
  });
  it('0.6.5 C: a header table of 30 words on pages 2 and later is stripped whole; what is left of it is not found as a cell of a body table on the wrong page', () => {
    const hdr = 'Quality System Procedure Alpha Beta Doc QSP-100 Rev B Issued by: Example Co Quality Effective Date: 9/1/2026 Controlled copy Printed copies are not controlled Pg. {p} of 4';
    const pages = [0, 1, 2, 3].map((p) => (p ? hdr.replace('{p}', String(p + 1)) + '\n' : '') + para(p + 20) + (p === 2 ? '\nItem Owner Issued by: Example Co Quality Effective Date: 9/1/2026 Controlled copy\nfirst row aa0 aa1 aa2 aa3 aa4 owner ab0 ab1 ab2 ab3 due ac0 ac1 ac2 ac3' : ''));
    const table = '| Item | Owner | Notes |\n| --- | --- | --- |\n| first row aa0 aa1 aa2 aa3 aa4 | owner ab0 ab1 ab2 ab3 | due ac0 ac1 ac2 ac3 |';
    const cell = '| Item | Owner | Issued by: Example Co Quality Effective Date: 9/1/2026 Controlled copy |\n| --- | --- | --- |\n| first row aa0 aa1 aa2 aa3 aa4 | owner ab0 ab1 ab2 ab3 | due ac0 ac1 ac2 ac3 |';
    for (const t of [table, cell]) { const r = mapPassagesToPages(pages, [para(20), para(21), para(22) + '\n\n' + t, para(23)]); expect(r.passages[2], t).toMatchObject({ page: 3, approx: false }); expect(r.passages[2]).not.toHaveProperty('pageEnd'); }
  });
  it('a 300-page document with 3000 passages is mapped in well under ten seconds', () => {
    const paras = Array.from({ length: 1500 }, (_, i) => para(i)); const lay = paginate(paras, 5, (b, p, n) => `ACME Controlled Copy\n${b}\nPage ${p} of ${n}`); const ps = groupPassages(paras, lay, 1, 3);
    const t0 = Date.now(); const r = mapPassagesToPages(lay.pages, ps.map((p) => p.text)); const ms = Date.now() - t0;
    expect(accuracy(r.passages, ps).pctExact).toBeGreaterThanOrEqual(99); expect(ms).toBeLessThan(10000);
  });
});
