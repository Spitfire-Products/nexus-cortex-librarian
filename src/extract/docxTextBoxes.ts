// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Text boxes whose words arrive twice. Word writes a text box as `mc:AlternateContent`: the DrawingML box in the `Choice` and a VML copy of the same box in the `Fallback`. The own pass over word/document.xml reads the Choice and puts the words in a "Text box:" note; the converter (mammoth) reads only the Fallback and puts the same words in an ordinary paragraph. So the words are in the text twice. Reading each box once is an OPTION (`dedupeTextBoxes`), because it changes the extracted text and so the lines and passages after it: this module counts the boxes read twice and, when asked, takes the `w:t` elements out of the Fallback's boxes in the guarded copy that goes to the converter (pictures in the Fallback are not touched; the original is never changed). Only a box whose Fallback holds exactly the words of the Choice's box (same boxes, same order) counts and is changed: a Fallback that says something else is left as it is. Pure string code, no `node:` module (it runs in the browser entry). */
import { decodeEntities } from './xmlUtil.js';
import { findClose, rangesOf } from './docxGroups.js';

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** The words of one text box content: every `w:t`, joined, spaces collapsed. */
const wordsOf = (content: string): string => norm([...content.matchAll(/<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => decodeEntities(m[1]!)).join(' '));
/** Outermost text box contents of a part (nested boxes are part of their host box). */
const boxesOf = (part: string): Array<{ s: number; e: number; words: string }> => rangesOf(part, 'w:txbxContent').map(([s, e]) => ({ s, e, words: wordsOf(part.slice(s, e)) }));

/**
 * Count the text boxes whose words are read twice and, with `blank`, take the words out of the Fallback's copy. `twice` counts boxes (a drawing group of three boxes with a VML copy is three).
 * `xml` is returned unchanged when nothing is read twice or `blank` is false.
 */
export function readTwiceBoxes(xml: string, blank: boolean): { xml: string; twice: number } {
  if (!xml.includes('<mc:Fallback') || !xml.includes('w:txbxContent')) return { xml, twice: 0 };
  let out = ''; let pos = 0; let twice = 0; const re = /<mc:AlternateContent(?=[\s>])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const end = findClose(xml, 'mc:AlternateContent', m.index); if (end < 0) break;
    const seg = xml.slice(m.index, end); re.lastIndex = end;
    const cs = seg.indexOf('<mc:Choice'); const ce = cs >= 0 ? findClose(seg, 'mc:Choice', cs) : -1;
    const fs = seg.indexOf('<mc:Fallback'); const fe = fs >= 0 ? findClose(seg, 'mc:Fallback', fs) : -1;
    if (cs < 0 || ce <= cs || fs < 0 || fe <= fs) continue;
    const choice = boxesOf(seg.slice(cs, ce)); const fb = seg.slice(fs, fe); const fbox = boxesOf(fb);
    if (!choice.length || choice.length !== fbox.length || choice.some((b, i) => !b.words || b.words !== fbox[i]!.words)) continue;
    twice += choice.length;
    if (!blank) continue;
    let nf = ''; let at = 0;
    for (const b of fbox) { nf += fb.slice(at, b.s) + fb.slice(b.s, b.e).replace(/<w:t(?=[\s>])[^>]*>[\s\S]*?<\/w:t>/g, ''); at = b.e; }
    nf += fb.slice(at);
    out += xml.slice(pos, m.index) + seg.slice(0, fs) + nf + seg.slice(fe); pos = end;
  }
  return { xml: pos ? out + xml.slice(pos) : xml, twice };
}
