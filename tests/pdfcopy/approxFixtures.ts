// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Synthetic Word documents for the "exact pages" round (0.6.2): documents with a header and a footer part, long tables (continued over pages, cells in the other order), and a paragraph / table mix. Every name and sentence is invented.
// `units` is what the fake soffice prints, one unit per paragraph or table row, so the page of every line is known without the code under test.
import { docxFixture, wp, wtable } from '../extract/helpers.js';
import { para } from './synth.js';

export interface FixtureDoc { name: string; bytes: Uint8Array; units: string[] }
const rowOf = (doc: number, i: number): string[] => [`PN-${doc}${String(i).padStart(3, '0')}`, `Bracket ${i % 7} grade ${(i * 3) % 5}`, `${10 + i} mm`, i % 2 ? 'steel' : 'brass'];

/** A document made of blocks: `p` a paragraph, `h` a heading, `t` a table of n rows (the first row is the table's header row, as a Word table has). */
function build(name: string, doc: number, blocks: Array<{ k: 'h' | 'p'; n: number } | { k: 't'; rows: number }>, o: { headers?: string[]; footers?: string[] } = {}): FixtureDoc {
  let body = ''; const units: string[] = []; let pn = 0;
  for (const b of blocks) {
    if (b.k === 't') { const head = ['Part', 'Name', 'Size', 'Material']; const rows = Array.from({ length: b.rows }, (_, i) => rowOf(doc, i)); body += wtable([head, ...rows]); units.push(head.join(' '), ...rows.map((r) => r.join(' '))); }
    else { const t = para(doc * 100 + pn++, b.k === 'h' ? 1 : b.n || 2) + ` Marker zqd${doc}n${pn}x.`; body += wp(t, b.k === 'h' ? { style: 'Heading1' } : {}); units.push(t); }
  }
  return { name, bytes: docxFixture({ body, ...(o.headers ? { headers: o.headers } : {}), ...(o.footers ? { footers: o.footers } : {}) }), units };
}
const HF = { headers: ['Quality Manual rev B Doc No QM-001 Controlled copy'], footers: ['Printed copies are not controlled'] };

/** 9 documents: 4 with header and footer text (plain bodies of different length; one ends in a paragraph so long that the notes stand alone in a passage), 4 with tables of 24 to 60 rows (one of them with a header and footer), 1 mixing paragraphs and two tables. */
export function approxFixtures(): FixtureDoc[] {
  return [
    build('Plain-1.docx', 1, [{ k: 'h', n: 0 }, ...Array.from({ length: 8 }, () => ({ k: 'p' as const, n: 0 }))], HF),
    build('Plain-2.docx', 2, [{ k: 'h', n: 0 }, ...Array.from({ length: 21 }, () => ({ k: 'p' as const, n: 0 }))], HF),
    build('Plain-3.docx', 3, [{ k: 'h', n: 0 }, { k: 'p', n: 0 }], { headers: ['Short header'], footers: ['Short footer'] }),
    build('Plain-4.docx', 9, [{ k: 'h', n: 0 }, { k: 'p', n: 0 }, { k: 'p', n: 0 }, { k: 'p', n: 28 }], HF),
    build('Parts-1.docx', 4, [{ k: 'h', n: 0 }, { k: 'p', n: 0 }, { k: 't', rows: 24 }, { k: 'p', n: 0 }]),
    build('Parts-2.docx', 5, [{ k: 'h', n: 0 }, { k: 't', rows: 60 }]),
    build('Parts-3.docx', 6, [{ k: 'h', n: 0 }, { k: 'p', n: 0 }, { k: 't', rows: 40 }, { k: 'p', n: 0 }, { k: 'p', n: 0 }], HF),
    build('Parts-4.docx', 7, [{ k: 't', rows: 35 }]),
    build('Mixed-1.docx', 8, [{ k: 'h', n: 0 }, { k: 'p', n: 0 }, { k: 't', rows: 14 }, { k: 'p', n: 0 }, { k: 'h', n: 0 }, { k: 't', rows: 30 }, { k: 'p', n: 0 }], HF),
  ];
}

/** The first and last unit a passage covers, found by walking its lines against the printed units in order (a table's header row repeated by a later group is not a unit: it is passed over: passages are walked in order, `from` is the unit after the last one the passage before covered). Only for passages that are not header / footer text. */
export function unitSpan(text: string, units: readonly string[], from = 0): { first: number; last: number } | null {
  let ptr = from; let first = -1; let last = -1;
  for (const raw of text.split('\n')) {
    const line = raw.trim(); if (!line || line.startsWith('>') || /^\|\s*:?-{2,}/.test(line)) continue;
    const u = line.startsWith('|') ? line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()).filter(Boolean).join(' ') : line.replace(/^#+\s+/, '');
    const i = units.findIndex((x, k) => k >= ptr && x.replace(/\s+/g, ' ') === u.replace(/\s+/g, ' ')); if (i < 0) continue;
    if (first < 0) first = i; last = i; ptr = i + 1;
  }
  return first < 0 ? null : { first, last };
}
