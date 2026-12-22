// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.0, the extractive answer (no answer model) follows the best passage order: its sentences are taken in the order of the passages it is given (the order after a reranker when one ran), the first line comes from the first
// passage that can speak, and a passage that is mostly a header block (number, revision, owner, dates) gives way to prose of its own document. Invented passages only. The old behaviour is kept here as `legacy`, and without a
// header block, in the fused order, the new answer is byte for byte the old one.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractiveAnswer, isHeaderBlock } from '../src/answer.js';
import { tokenize } from '../src/bm25.js';
import { chunkText } from '../src/chunk.js';
import type { Hit } from '../src/retrieve.js';

const hit = (n: number, file: string, text: string, score: number, heading = file): Hit => ({ n, corpus: 'c', file: `/lib/${file}.md`, rel: `${file}.md`, heading, start: 1, end: 5, text, score, via: ['semantic'], cover: 0 });
const HEADER = '# Torque procedure: wheel hub bolts\n\nDocument no. SOP-101 | Revision A | Owner: Quality office | Issued 2025-01-15 | Next review 2027-01-15 | Approved: Works manager';
const VALUES = 'Tighten the hub bolts in two passes. First pass is 90 Nm and the second pass is 165 Nm. Use the blue-handled click wrench from the tool crib.';
const OTHER = 'The gearbox cover bolts are tightened to 24 Nm in one pass. The aluminium thread strips easily, so never go above 26 Nm.';

/** the 0.11.1 function, as it was */
function legacy(query: string, hits: Hit[]): string {
  const q = new Set(tokenize(query)); const lines: string[] = []; const top = hits[0]!.score;
  for (const h of hits.slice(0, 3).filter((x, i) => i === 0 || x.score >= top * 0.5)) {
    const sentences = h.text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter((s) => s.length > 20);
    const ranked = sentences.map((s, i) => ({ s, i, hit: tokenize(s).filter((t) => q.has(t)).length })).sort((a, b) => b.hit - a.hit || a.i - b.i);
    const take = ranked.filter((r) => r.hit > 0).slice(0, 2).sort((a, b) => a.i - b.i).map((r) => r.s); const body = (take.length ? take : sentences.slice(0, 1)).join(' ').slice(0, 420); if (body) lines.push(`${body} [${h.n}]`);
  }
  return lines.join('\n\n');
}

describe('isHeaderBlock', () => {
  it('a document number, revision, owner, dates and approver, with the title line, is a header block', () => {
    expect(isHeaderBlock(HEADER)).toBe(true); expect(isHeaderBlock('Doc no: 44\nRevision: C\nOwner: Safety officer\nIssued: 2024-03-01')).toBe(true);
  });
  it('prose is not, a short list of plain items is not, a table row is not, and two fields are not enough', () => {
    expect(isHeaderBlock(VALUES)).toBe(false); expect(isHeaderBlock('Wear gloves\nCheck the guard\nSwitch off the supply\nTag the isolator')).toBe(false);
    expect(isHeaderBlock('Owner: Quality office | Revision B')).toBe(false); expect(isHeaderBlock('| Gauge | Interval |\n|---|---|\n| pin gauge | calibration interval is 12 months for the pin gauge |')).toBe(false); expect(isHeaderBlock('')).toBe(false);
  });
  it('a header block with a line of prose is not mostly header', () => {
    expect(isHeaderBlock(`${HEADER}\n\nThis procedure covers the eight M14 bolts that hold the front and rear wheel hubs on the trailer axle and nothing else at all.`)).toBe(false);
  });
  it('over the invented library of the ranking fixture: the first passage of exactly the documents listed as header-block documents is one, and none of the 219 passages is one otherwise', () => {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ranking-eval'); const q = JSON.parse(fs.readFileSync(path.join(dir, 'questions.json'), 'utf8')) as { headerBlockDocs: string[] }; const hdr = new Set(q.headerBlockDocs); let total = 0; const wrong: string[] = [];
    for (const f of fs.readdirSync(path.join(dir, 'corpus'))) { const slug = f.replace(/\.md$/, ''); const chunks = chunkText(path.join(dir, 'corpus', f), fs.readFileSync(path.join(dir, 'corpus', f), 'utf8'), '.md'); total += chunks.length; chunks.forEach((c, i) => { const want = i === 0 && hdr.has(slug); if (isHeaderBlock(c.text) !== want) wrong.push(`${slug}#${i}`); }); }
    expect(total).toBe(219); expect(hdr.size).toBe(30); expect(wrong).toEqual([]);
  });
});

describe('the extractive answer follows the order of the passages', () => {
  const Q = 'how tight do I do up the hub bolts';
  it('the first line comes from the first passage and the others follow in the order they are given, with the numbers of their positions', () => {
    const hits = [hit(1, 'a', VALUES, 0.03), hit(2, 'b', OTHER, 0.029)]; const t = extractiveAnswer(Q, hits).text.split('\n\n'); expect(t).toHaveLength(2); expect(t[0]).toMatch(/Tighten the hub bolts.* \[1\]$/); expect(t[1]).toMatch(/\[2\]$/);
    const swapped = [hit(1, 'b', OTHER, 0.029), hit(2, 'a', VALUES, 0.03)]; expect(extractiveAnswer(Q, swapped).text.split('\n\n')[0]).toMatch(/gearbox cover.* \[1\]$/);   // the order given IS the order (a reranker's order, not the fused scores)
  });
  it('after a reranker the floor is taken against the best fused score of the first three, not against the first passage', () => {
    const hits = [hit(1, 'a', VALUES, 0.012), hit(2, 'b', OTHER, 0.032), hit(3, 'c', 'The wheel nuts are checked after fifty kilometres of driving by the driver.', 0.031)];
    const t = extractiveAnswer(Q, hits).text.split('\n\n'); expect(t).toHaveLength(3); expect(t[0]).toMatch(/\[1\]$/);   // the first is never left out; the others clear half of 0.032
    const weak = [hit(1, 'a', VALUES, 0.03), hit(2, 'b', OTHER, 0.001)]; expect(extractiveAnswer(Q, weak).text.split('\n\n')).toHaveLength(1);
  });
});

describe('a header block gives way to prose of its own document', () => {
  const Q = 'how tight do I do up the hub bolts';
  it('the lead comes from the prose passage of the same document; the header passage stays in the sources', () => {
    const hits = [hit(1, 'hub', HEADER, 0.032, 'Torque procedure'), hit(2, 'hub', VALUES, 0.031, 'Torque procedure › Values'), hit(3, 'gear', OTHER, 0.03)]; const a = extractiveAnswer(Q, hits); const t = a.text.split('\n\n');
    expect(t[0]).toMatch(/^Tighten the hub bolts.* \[2\]$/); expect(a.text).not.toContain('Document no.'); expect(a.sources.map((s) => s.n)).toEqual([1, 2, 3]); expect(t).toHaveLength(2);
    expect(legacy(Q, hits).split('\n\n')[0]).toMatch(/Document no\. \[1\]$/);   // before, the header block spoke first (its first "sentence" ends at "Document no.")
  });
  it('a header block speaks only when header material is all there is', () => {
    const only = [hit(1, 'hub', HEADER, 0.032, 'T')]; expect(extractiveAnswer(Q, only).text).toContain('Document no. SOP-101 | Revision A');
    const justHeaders = [hit(1, 'hub', HEADER, 0.032, 'T'), hit(2, 'gear', HEADER.replace('101', '102'), 0.031, 'T')]; expect(extractiveAnswer(Q, justHeaders).text.split('\n\n').map((l) => /\[(\d)\]$/.exec(l)![1])).toEqual(['1', '2']);
  });
  it('a skipped header block takes no place: three prose passages still speak after it', () => {
    const hits = [hit(1, 'hub', HEADER, 0.032, 'T'), hit(2, 'hub', VALUES, 0.031), hit(3, 'g', OTHER, 0.03), hit(4, 'h', 'The torque wrench is calibrated every twelve months by the quality office.', 0.029)];
    expect(extractiveAnswer(Q, hits).text.split('\n\n').map((l) => /\[(\d)\]$/.exec(l)![1])).toEqual(['2', '3', '4']);
  });
});

describe('a header-only fragment is never taken while any passage has a sentence of prose (0.12.1)', () => {
  const Q = 'how do I clean the glue pot';
  const PROSE = 'Scrape the warm pot with the wooden paddle. Rinse the glue pot with hot water and leave it upside down to dry.';
  const FRAGMENTS = {
    'the title with the number on the next line': '# Glue pot cleaning\n\nDocument no.\nWS-12',
    'a header with pipes': '# Glue pot cleaning\n\nDocument no. WS-12 | Revision B | Owner: Workshop lead',
    'a header on separate lines under a plain title': 'Glue pot cleaning\nDoc no: WS-12\nRevision: B\nOwner: Workshop lead',
    'owner and issue date without a number': '## Glue pot cleaning\nOwner: Workshop lead | Issued 2025-02-01',
    'a heading alone': '# Cleaning the glue pot at the end of the day',
  };
  for (const [name, fragment] of Object.entries(FRAGMENTS)) {
    it(`${name}: not taken, wherever it ranks, in the same document or another`, () => {
      for (const file of ['glue', 'other']) for (const fragmentFirst of [true, false]) {
        const a = hit(1, file, fragment, 0.032); const b = hit(2, 'glue', PROSE, 0.031); const hits = fragmentFirst ? [a, b] : [hit(1, 'glue', PROSE, 0.032), hit(2, file, fragment, 0.031)];
        const r = extractiveAnswer(Q, hits); expect(r.text, `${file} ${fragmentFirst}`).toBe(`Scrape the warm pot with the wooden paddle. Rinse the glue pot with hot water and leave it upside down to dry. [${fragmentFirst ? 2 : 1}]`); expect(r.sources).toHaveLength(2);
      }
    });
    it(`${name}: alone, it is still shown`, () => { expect(extractiveAnswer(Q, [hit(1, 'glue', fragment, 0.032)]).text).toMatch(/[Gg]lue pot.* \[1\]$/); });
  }
  it('a fragment takes no place, so three passages of prose still speak; a weak first passage of prose is not left out', () => {
    const f = FRAGMENTS['a header with pipes']; const hits = [hit(1, 'x', f, 0.04), hit(2, 'glue', PROSE, 0.012), hit(3, 'b', 'The glue brush is washed in the same water as the pot.', 0.03), hit(4, 'c', 'Clean the bench before the glue has time to set hard.', 0.03)];
    expect(extractiveAnswer(Q, hits).text.split('\n\n').map((l) => /\[(\d)\]$/.exec(l)![1])).toEqual(['2', '3', '4']);
  });
  it('a list of specifications and a table of numbers are not header material', () => {
    for (const spec of ['## Pot settings\nTemperature: 60 degrees\nCapacity: 2 litres of glue', '| Glue | Temperature |\n|---|---|\n| Hide glue 192 | 60 degrees |']) {
      const r = extractiveAnswer('pot temperature glue', [hit(1, 's', spec, 0.032), hit(2, 'glue', PROSE, 0.031)]); expect(r.text).toMatch(/60 degrees.* \[1\]/);
    }
  });
  it('inside one passage the heading and its number are passed over and the prose after them is taken', () => {
    const r = extractiveAnswer(Q, [hit(1, 'glue', 'Document no. WS-12, issued by the workshop.\nScrape the warm pot with the wooden paddle.', 0.032)]); expect(r.text).toContain('Scrape the warm pot');
  });
});

describe('the cut into sentences does not end at an abbreviation that goes on with a number or a bracket', () => {
  const lead = (text: string): string => extractiveAnswer('gauge', [hit(1, 'a', text, 0.03)]).text;
  it('No., no., Rev., Fig. and Sec.', () => {
    for (const s of ['Fit the gauge to bench No. 4 before you begin.', 'The gauge is listed as item no. GA-77 in the crib book.', 'The gauge drawing was changed at Rev. 3 of the sheet.', 'Set the gauge as shown in Fig. (b) of the card.', 'The gauge limits are given in Sec. 2.4 of the manual.']) expect(lead(`${s} Then stop.`), s).toBe(`${s} [1]`);
  });
  it('and still ends at them when words follow', () => {
    expect(lead('The gauge was refused and the answer was no. Return the gauge to the crib today.')).toBe('The gauge was refused and the answer was no. Return the gauge to the crib today. [1]');
    expect(lead('The first gauge answer on the card is a plain no. Nothing else about pins is written there.')).toBe('The first gauge answer on the card is a plain no. [1]');
  });
});

describe('dark: without a header block, in the fused order, the answer is byte for byte the 0.11.1 answer', () => {
  const texts = [VALUES, OTHER, 'The wheel nuts are checked after fifty kilometres of driving by the driver. Re-torque them when the trailer is cold.', 'No sentence here is long', 'Calibration is done by the quality office every twelve months. The certificate is filed with the tool crib records.'];
  it('many invented lists, many questions: the same text', () => {
    let same = 0;
    for (let seed = 0; seed < 60; seed++) {
      const k = 1 + (seed % 5); const hits = Array.from({ length: k }, (_, i) => hit(i + 1, `d${(seed + i) % 4}`, texts[(seed * 3 + i) % texts.length]!, 0.033 - i * (0.001 + (seed % 7) * 0.0008))); const q = ['hub bolts tight', 'wheel nuts', 'who calibrates the wrench', 'unrelated words only'][seed % 4]!;
      expect(extractiveAnswer(q, hits).text, `seed ${seed}`).toBe(legacy(q, hits)); same++;
    }
    expect(same).toBe(60);
  });
  it('no passage: the sentence that says where it looked, as before', () => { expect(extractiveAnswer('x', [], ['handbook']).text).toMatch(/^No passage in handbook matches that question\./); });
});
