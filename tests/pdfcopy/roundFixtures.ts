// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Synthetic documents for the 0.6.5 round (every name and sentence invented; only the STRUCTURE comes from a field run):
//   B: a short document whose last passage is a few body words followed by two note lines;
//   C: tables with merged cells (gridSpan, vMerge, both) in a document whose header table is different on the first page;
//   D: a text box in the body that the converter prints out of reading order.
// `units` is what the fake soffice prints, one unit per paragraph or table row, so the page of every line is known without the code under test.
import { docxFixture, textBoxPara, wp, hdrPart, hdrTable, type HCell } from '../extract/helpers.js';
import { para } from './synth.js';

export interface RoundDoc { name: string; bytes: Uint8Array; units: string[]; /** the header text the fake prints (from page `headerFromPage`) */ header?: string }
type Cell = string | HCell;
const cellText = (c: Cell): string => (typeof c === 'string' ? c : c.vm === 'cont' ? '' : c.t ?? (c.lines ?? []).join(' '));
type Block = { k: 'text'; text: string } | { k: 'h'; n: number } | { k: 'p'; n: number; s?: number } | { k: 'box'; text: string } | { k: 't'; rows: Cell[][] };

/** Build a document from blocks. `hdr` rows become a header part TABLE (a header that is different on the first page is simulated by the fake, which prints it from page 2). */
export function round(name: string, doc: number, blocks: Block[], o: { hdr?: Cell[][]; footer?: string; headerFromPage?: number } = {}): RoundDoc {
  let body = ''; const units: string[] = []; let pn = 0;
  for (const b of blocks) {
    if (b.k === 't') { body += hdrTable(b.rows); units.push(...b.rows.map((r) => r.map(cellText).join(' '))); }
    else if (b.k === 'text') { body += wp(b.text); units.push(b.text); }
    else if (b.k === 'box') { body += textBoxPara(b.text); units.push(b.text); }
    else { const t = para(doc * 100 + pn++, b.k === 'h' ? 1 : b.s ?? 2) + ` Marker zqr${doc}n${pn}x.`; body += wp(t, b.k === 'h' ? { style: 'Heading1' } : {}); units.push(t); }
  }
  const hdrText = o.hdr ? o.hdr.map((r) => r.map(cellText).join(' ')).join(' ') : undefined;
  return { name, bytes: docxFixture({ body, ...(o.hdr ? { headerParts: [hdrPart(hdrTable(o.hdr))] } : {}), ...(o.footer ? { footers: [o.footer] } : {}) }), units, ...(hdrText ? { header: hdrText } : {}) };
}
const w = (n: number, tag: string): string => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(' ');

/** C: three tables with merged cells in a document of several pages whose header (a table) is on pages 2 and later only. */
export function mergedTableDocs(): RoundDoc[] {
  const hdr: Cell[][] = [[{ t: 'Quality System Procedure Alpha', span: 2 }, 'Doc QSP-100 Rev B'], ['Issued by: Example Co', 'Effective Date: 9/1/2026', 'Pg. 2 of 9']];
  const T1: Cell[][] = [[{ t: 'Requirement summary of the first table spanning every column', span: 3 }], ['Item', 'Owner', 'Effective Date: 9/1/2026'], [`first row ${w(10, 'aa')}`, `owner ${w(8, 'ab')}`, `due ${w(8, 'ac')}`], [`second row ${w(10, 'ad')}`, `owner ${w(8, 'ae')}`, `due ${w(8, 'af')}`]];
  const T2: Cell[][] = [['Group', 'Check', 'Method'], [{ t: `shared group ${w(6, 'ba')}`, vm: 'restart' }, `check ${w(9, 'bb')}`, `method ${w(9, 'bc')}`], [{ vm: 'cont' }, `check ${w(9, 'bd')}`, `method ${w(9, 'be')}`], [{ vm: 'cont' }, `check ${w(9, 'bf')}`, `method ${w(9, 'bg')}`]];
  const T3: Cell[][] = [[{ t: `both kinds of merge ${w(5, 'ca')}`, span: 2 }, 'Result'], [{ t: `left merged ${w(6, 'cb')}`, vm: 'restart' }, `cell ${w(8, 'cc')}`, `result ${w(7, 'cd')}`], [{ vm: 'cont' }, `cell ${w(8, 'ce')}`, `result ${w(7, 'cf')}`], [{ t: `tail row ${w(6, 'cg')}`, span: 3 }]];
  const filler = (n: number): Block[] => Array.from({ length: n }, () => ({ k: 'p' as const, n: 0 }));
  return [
    round('Merged-1.docx', 11, [{ k: 'h', n: 0 }, ...filler(3), { k: 'h', n: 0 }, { k: 't', rows: T1 }, ...filler(3), { k: 'h', n: 0 }, { k: 't', rows: T2 }, ...filler(3), { k: 'h', n: 0 }, { k: 't', rows: T3 }, ...filler(3)], { hdr, footer: 'Printed copies are not controlled' }),
    round('Merged-2.docx', 12, [{ k: 'h', n: 0 }, ...filler(2), { k: 'h', n: 0 }, { k: 't', rows: T3 }, ...filler(4), { k: 'h', n: 0 }, { k: 't', rows: T1 }, ...filler(2), { k: 'h', n: 0 }, { k: 't', rows: T2 }, ...filler(4)], { hdr }),
  ];
}
/** B: short documents (1 to 3 pages) whose LAST passage is a few body words with the footer and header notes packed after them; the words are ones that occur all through the document (a closing list), so they cannot be aligned uniquely. */
export function shortDocs(): RoundDoc[] {
  const HF = { footer: 'Page 1 of 1', hdr: [['PROCESS NO QPP-0831 Control of Documents Rev C']] as Cell[][] };
  const tail = (words: string): Block => ({ k: 'text', text: words });
  const closing = 'The operator records the shift log. The inspector signs the shift log. The operator records the shift log.';
  const mk = (name: string, doc: number, mid: Block[], last: string): RoundDoc => round(name, doc, [{ k: 'h', n: 0 }, ...mid, tail(last)], HF);
  const big = (n: number): Block => ({ k: 'p', n: 0, s: n });
  return [
    mk('Short-1.docx', 31, [big(15), big(2)], closing), mk('Short-2.docx', 32, [big(15), big(15), big(2)], 'The inspector signs the shift log. The operator records the shift log.'),
    mk('Short-3.docx', 33, [big(15)], closing), mk('Short-4.docx', 34, [big(15), big(15), big(15)], closing), mk('Short-5.docx', 35, [big(15)], 'Page 1 of 1 The inspector signs the shift log and the operator records it'),
  ].map((d) => ({ ...d, header: undefined as unknown as string }));
}
export const MERGED_HEADER = (): string => mergedTableDocs()[0]!.header!;

/** D: plain body text with a text box in it; the converter prints the box at the foot of its page. */
export function textBoxDocs(): RoundDoc[] {
  const long = (n: number): Block => ({ k: 'p', n: 0, s: n });
  return [
    round('Box-1.docx', 21, [{ k: 'h', n: 0 }, long(6), { k: 'box', text: `Floating note ${w(12, 'xa')}` }, long(6), long(6), { k: 'p', n: 0 }, long(6), long(6)]),
    round('Box-2.docx', 22, [{ k: 'h', n: 0 }, long(7), long(7), { k: 'box', text: `Side panel ${w(25, 'xb')}` }, long(7), { k: 'p', n: 0 }, long(7), long(7)]),
  ];
}
