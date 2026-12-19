// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The three string helpers the Word picture readers share (docxGroups.ts, docxShapes.ts, docxView.ts, docxTextBoxes.ts): an attribute of a tag text, the outermost ranges of an element, the end of an element. Pure string code. */

/** The value of an attribute of a tag text, written with double or single quotes. */
export const attrOf = (tag: string, name: string): string | undefined => { const m = new RegExp(`(?<![\\w:.-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag); return m ? (m[1] ?? m[2]) : undefined; };

/** Index just after the close tag that matches the open tag at `open` (same element name, nesting counted); -1 when unbalanced. */
export function findClose(s: string, name: string, open: number): number {
  const re = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*?(/?)>`, 'g'); re.lastIndex = open; let depth = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m[1]) { depth--; if (depth === 0) return m.index + m[0].length; }
    else if (m[2]) { if (depth === 0) return m.index + m[0].length; }   // a self-closing element at the start
    else depth++;
  }
  return -1;
}

/** Outermost ranges of an element name inside a text. */
export function rangesOf(s: string, name: string): Array<[number, number]> {
  const out: Array<[number, number]> = []; const re = new RegExp(`<${name}(?=[\\s>/])`, 'g'); let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { const e = findClose(s, name, m.index); if (e < 0) break; out.push([m.index, e]); re.lastIndex = e; }
  return out;
}

/**
 * The own `mc:Choice` (the first one) and `mc:Fallback` of the text of ONE `mc:AlternateContent`, as ranges `[start, end)` in that text. Only its direct children are looked at: an `mc:AlternateContent` inside the Choice (a picture written as its own AlternateContent inside a text box) has a Fallback of its own, and the first `<mc:Fallback` in the text is that one, not the outer element's.
 */
export function altParts(seg: string): { choice?: [number, number]; fallback?: [number, number] } {
  const out: { choice?: [number, number]; fallback?: [number, number] } = {};
  const open = /^<mc:AlternateContent(?=[\s>/])[^>]*>/.exec(seg); if (!open || open[0].endsWith('/>')) return out;
  const re = /<mc:(Choice|Fallback)(?=[\s>/])/g; re.lastIndex = open[0].length; let m: RegExpExecArray | null;
  while ((m = re.exec(seg))) {
    const e = findClose(seg, `mc:${m[1]}`, m.index); if (e < 0) break;
    if (m[1] === 'Choice') out.choice ??= [m.index, e]; else out.fallback ??= [m.index, e];
    re.lastIndex = e;   // the children's own children are skipped
  }
  return out;
}
