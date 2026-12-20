// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.8.1: the line range of a chunk (`start`, `end`) is the range of the chunk's OWN text. 0.1 to 0.8.0 added the lines already used by the earlier packs of a section to the `end` of every pack after the first (and assumed one blank line between paragraphs for the `start`), so a long Markdown / text file came back with ranges that grew chunk after chunk and overlapped.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chunkText, type Chunk } from '../src/chunk.js';
import { CHUNK_RULE_VERSION, buildIndex, indexPath, readIndexFile, resetCaches, writeIndexFile } from '../src/store.js';
import { extractBytes, passagesFromMarkdown } from '../src/extract/browser.js';
import { docxFixture, wp } from './extract/helpers.js';

const HEADING = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;
function rng(seed: number): () => number { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const WORDS = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango'.split(' ');

interface Gen { text: string; singleBlank: boolean }
/** A random document of `lines` source lines: paragraphs of 1 to 6 lines, headings, list items, tab-indented lines, runs of 1 to 3 blank lines, whitespace-only lines, CRLF or LF, a trailing newline or none. */
function genDoc(r: () => number, lines: number, o: { multiBlank: boolean; crlf: boolean; ws: boolean }): Gen {
  const out: string[] = []; let singleBlank = true; const ri = (n: number): number => Math.floor(r() * n);
  const sentence = (): string => Array.from({ length: 1 + ri(14) }, () => WORDS[ri(WORDS.length)]!).join(' ');
  while (out.length < lines) {
    const k = ri(10);
    if (k === 0) out.push('#'.repeat(1 + ri(3)) + ' Heading ' + out.length);
    else if (k === 1) { for (let i = 0, n = 1 + ri(4); i < n; i++) out.push('- item ' + sentence()); }
    else if (k === 2) out.push('\t' + sentence() + '\t');
    else if (k === 3) out.push(sentence() + sentence() + sentence());   // a long line
    else for (let i = 0, n = 1 + ri(6); i < n; i++) out.push(sentence());
    const gap = o.multiBlank ? ri(4) : 1; if (gap !== 1) singleBlank = false;
    for (let i = 0; i < gap; i++) out.push('');
    if (o.ws && ri(8) === 0) { out.push('  \t'); singleBlank = false; }
  }
  out.length = Math.min(out.length, lines);
  const eol = o.crlf ? '\r\n' : '\n';
  return { text: out.join(eol) + (r() < 0.5 ? eol : ''), singleBlank: singleBlank && !o.ws };
}

/** What the chunker's own text of source lines `start..end` must equal: those lines joined, every run of blank lines cut to one, trimmed at the two edges. These are the only differences (the documented trimming). */
const expectedText = (src: string[], c: Chunk): string => src.slice(c.start - 1, c.end).join('\n').replace(/\n{2,}/g, '\n\n').trim();

function checkChunks(raw: string, ch: Chunk[], maxChars: number, singleBlank: boolean): void {
  const src = raw.split(/\r?\n/);
  let prevEnd = 0;
  for (const c of ch) {
    expect(c.start).toBeGreaterThanOrEqual(1); expect(c.end).toBeGreaterThanOrEqual(c.start); expect(c.end).toBeLessThanOrEqual(src.length);
    expect(c.start).toBeGreaterThan(prevEnd);   // in order, and no overlap: the chunker has none
    prevEnd = c.end;
    expect(c.text).toBe(expectedText(src, c));
    expect(src[c.start - 1]!.trim()).not.toBe(''); expect(src[c.end - 1]!.trim()).not.toBe('');   // a chunk starts and ends on a line with text
    if (singleBlank) expect(c.end - c.start + 1).toBe(c.text.split('\n').length);   // one blank line between paragraphs: the range is exactly the text's lines
    // a pack closes when the next paragraph would pass maxChars: everything before its last paragraph fits
    const paras = c.text.split(/\n{2,}/); const before = paras.slice(0, -1).join('\n\n');
    expect(before.length).toBeLessThanOrEqual(maxChars);
  }
  // every non-blank line is in a chunk, except those of a section that is shorter than the chunker's 20-character floor
  const covered = new Uint8Array(src.length + 2); for (const c of ch) for (let i = c.start; i <= c.end; i++) covered[i] = 1;
  const heads: number[] = [0]; src.forEach((l, i) => { if (HEADING.test(l)) heads.push(i); }); heads.push(src.length);
  const starts = [...new Set(heads)].sort((a, b) => a - b);
  for (let h = 0; h < starts.length - 1; h++) {
    const a = starts[h]!; const b = starts[h + 1]!; const sec = src.slice(a, b);
    if (sec.join('\n').trim().length < 20) continue;
    for (let i = a; i < b; i++) if (src[i]!.trim() !== '') expect(covered[i + 1], `line ${i + 1} is in no chunk`).toBe(1);
  }
}

describe('chunk line ranges (0.8.1)', () => {
  it('the 300-paragraph Markdown file of the field report: 38 chunks, each range is the chunk own', () => {
    const r = rng(7);
    const para = (i: number): string => `Paragraph ${i}: ` + Array.from({ length: 25 }, () => WORDS[Math.floor(r() * 16)]).join(' ') + '.';
    const text = Array.from({ length: 300 }, (_, i) => (i % 10 === 0 ? `${i / 10 + 1} Section ${i}` : i % 10 === 1 ? '- item ' + i : para(i))).join('\n\n');
    const ch = chunkText('x.md', text, '.md');
    expect(text.split('\n').length).toBe(599);
    expect(ch.length).toBeGreaterThan(30);
    for (const c of ch) expect(c.end - c.start + 1).toBe(c.text.split('\n').length);
    expect(new Set(ch.map((c) => c.start + '-' + c.end)).size).toBe(ch.length);   // 0.8.0: every chunk after the first overlapped the next ones
    checkChunks(text, ch, 1200, true);
  });

  it('a second pack of one section starts after the first one ends (the pinned example)', () => {
    const p = (w: string): string => (w + ' word ').repeat(120).trim();
    const text = ['# Head', '', p('one'), '', p('two'), '', p('three')].join('\n');
    const ch = chunkText('a.md', text, '.md', 1300);
    expect(ch.map((c) => [c.start, c.end])).toEqual([[1, 3], [5, 5], [7, 7]]);
  });

  it('blank lines of any number between paragraphs, and blank lines before a section, do not move the range', () => {
    const text = '\n\n# T\n\n\n\nfirst paragraph of the section with words\n\n\n\n\nsecond paragraph with other words in it\n\n\n\n';
    const ch = chunkText('b.md', text, '.md', 60);
    expect(ch.map((c) => [c.start, c.end, c.text])).toEqual([[3, 7, '# T\n\nfirst paragraph of the section with words'], [12, 12, 'second paragraph with other words in it']]);
  });

  it('CRLF, tabs, a whitespace-only line and no final newline', () => {
    const text = '# T\r\n\r\n\talpha beta gamma delta epsilon\t\r\n  \r\n\r\nsecond paragraph here and there';
    const ch = chunkText('c.txt', text, '.txt');
    for (const c of ch) expect(c.text).toBe(expectedText(text.split(/\r?\n/), c));
    expect(ch[0]!.start).toBe(1); expect(ch[ch.length - 1]!.end).toBe(6);
  });

  it('property: generated documents of 1 to 5000 lines (blank-line paragraphs, long lines, lists, headings, CRLF, tabs, trailing newline or none)', () => {
    const r = rng(20261219); let docs = 0; let chunks = 0;
    const sizes = [1, 2, 3, 5, 8, 13, 40, 120, 400, 1500, 5000];
    for (let n = 0; n < 220; n++) {
      const lines = n < sizes.length ? sizes[n]! : 1 + Math.floor(r() * (n % 7 === 0 ? 5000 : 300));
      const g = genDoc(r, lines, { multiBlank: n % 3 === 1, crlf: n % 4 === 2, ws: n % 5 === 3 });
      const maxChars = [1200, 1200, 300, 120, 2400][n % 5]!;
      const ext = n % 2 ? '.md' : '.txt';
      const ch = chunkText('g' + ext, g.text, ext, maxChars);
      checkChunks(g.text, ch, maxChars, g.singleBlank); docs++; chunks += ch.length;
    }
    expect(docs).toBe(220); expect(chunks).toBeGreaterThan(500);
  });

  it('the ids run 0..n-1 and the text of a chunk is what 0.8.0 returned (only start / end were wrong)', () => {
    const text = '# A\n\n' + Array.from({ length: 20 }, (_, i) => `Paragraph ${i} with some more words to fill the line up.`).join('\n\n');
    const ch = chunkText('d.md', text, '.md', 200);
    expect(ch.map((c) => c.id)).toEqual(ch.map((_, i) => 'd.md#' + i));
    expect(ch.map((c) => c.text).join('\n\n')).toBe(text);
  });
});

describe('the other producers of start / end', () => {
  it('a generated .docx (read to Markdown, then cut): ranges are the lines of the Markdown, the text matches them but for the page / sheet marker lines', async () => {
    const body = wp('Intro', { style: 'Heading1' }) + Array.from({ length: 60 }, (_, i) => wp(`Paragraph ${i} of the generated Word file with enough words to be a passage of its own.`)).join('') + wp('Second part', { style: 'Heading1' }) + Array.from({ length: 30 }, (_, i) => wp(`Another paragraph ${i} in the second part, long enough to fill a pack with its neighbours.`)).join('');
    const res = await extractBytes({ name: 'generated.docx', bytes: docxFixture({ body }) });
    expect(res.markdown).toBeTruthy();
    const md = res.markdown!; const src = md.split('\n');
    const ch = passagesFromMarkdown(md, 'generated.docx');
    expect(ch.length).toBeGreaterThan(3);
    let prev = 0;
    for (const c of ch) {
      expect(c.start).toBeGreaterThan(prev); prev = c.end;
      const own = src.slice(c.start - 1, c.end).filter((l) => !/^<!-- .* -->$/.test(l)).join('\n').replace(/\n{2,}/g, '\n\n').trim();
      expect(c.text).toBe(own);
      expect(c.end - c.start + 1).toBeGreaterThanOrEqual(c.text.split('\n').length);
    }
    expect(new Set(ch.map((c) => c.start + '-' + c.end)).size).toBe(ch.length);
  });

  it('a .csv (the table is cut into passages by rows): ranges are the lines of the Markdown table', async () => {
    const rows = ['id,name,note', ...Array.from({ length: 400 }, (_, i) => `${i},item ${i},a note about item number ${i} that fills the row`)];
    const res = await extractBytes({ name: 'big.csv', bytes: new TextEncoder().encode(rows.join('\n') + '\n') });
    expect(res.markdown).toBeTruthy();
    const md = res.markdown!; const src = md.split('\n');
    const ch = passagesFromMarkdown(md, 'big.csv');
    expect(ch.length).toBeGreaterThan(2);
    let prev = 0;
    for (const c of ch) {
      expect(c.start).toBeGreaterThan(prev); prev = c.end; expect(c.end).toBeLessThanOrEqual(src.length);
      const own = src.slice(c.start - 1, c.end).filter((l) => !/^<!-- .* -->$/.test(l)).join('\n').replace(/\n{2,}/g, '\n\n').trim();
      expect(c.text).toBe(own);
    }
  });

  it('extracted-document chunks are byte-identical to 0.8.0 for the Markdown the readers write (one blank line between blocks, a marker glued to the block after it)', () => {
    const md = '<!-- p:1 -->\n# Title\n\nFirst paragraph of the page, long enough to count.\n\n<!-- p:2 -->\nSecond page paragraph that is long enough to count too.\n\n';
    const ch = chunkText('m.md', md, '.md', 70, { src: 'o.docx' });   // (the same ranges 0.8.0 gave)
    expect(ch.map((c) => [c.start, c.end, c.loc?.page, c.loc?.pageEnd ?? null])).toEqual([[2, 4, 1, null], [6, 7, 2, null]]);
  });
});

describe('a stored index of 0.8.0 or older is re-read', () => {
  let tmp: string; let docs: string; let store: string;
  beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-chunkv-'))); docs = path.join(tmp, 'docs'); store = path.join(tmp, 'store'); fs.mkdirSync(docs); });
  afterAll(() => { if (tmp.startsWith(fs.realpathSync(os.tmpdir()) + path.sep)) fs.rmSync(tmp, { recursive: true, force: true }); });

  it('a text entry without the rule stamp (written by 0.8.0) is cut again on the next build; a current one is reused', () => {
    const p = (w: string): string => (w + ' word ').repeat(120).trim();
    const file = path.join(docs, 'long.md'); fs.writeFileSync(file, ['# Head', '', p('one'), '', p('two'), '', p('three')].join('\n'));
    const corpus = { id: 'c', title: 'c', paths: [docs], root: docs, extensions: ['.md'], semantic: false, minMass: 0.35 };
    resetCaches(); const first = buildIndex(corpus, store);
    expect(first.reparsed).toBe(1); expect(readIndexFile(indexPath(store, 'c'))!.files[file]!.chunkv).toBe(CHUNK_RULE_VERSION);
    resetCaches(); expect(buildIndex(corpus, store).reparsed).toBe(0);   // current: reused
    // what 0.8.0 stored: the same file, no stamp, a wrong end
    const idx = readIndexFile(indexPath(store, 'c'))!; const e = idx.files[file]!; delete e.chunkv; e.chunks = e.chunks.map((c, i) => ({ ...c, end: c.end + i * 5 }));
    writeIndexFile(indexPath(store, 'c'), corpus, idx.files);
    resetCaches(); const again = buildIndex(corpus, store);
    expect(again.reparsed).toBe(1);
    expect(again.chunks.map((c) => [c.start, c.end])).toEqual(chunkText(file, fs.readFileSync(file, 'utf8'), '.md').map((c) => [c.start, c.end]));
    expect(fs.existsSync(file)).toBe(true);   // nothing of the library is deleted
  });
});
