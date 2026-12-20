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

/** The deepest nesting of `mc:AlternateContent` a Word part may have (a text box holding a drawing that is itself an AlternateContent holding a text box ...). The 148 real Word files of a field check nested them at most 1 deep; the passes that read pictures walk every nested element again, so a crafted file that nests them 14 deep (and writes each level twice) took 38 seconds. */
export const MAX_ALTERNATE_CONTENT_DEPTH = 8;
/** The most `mc:AlternateContent` elements one Word part may hold (a real long document has some hundreds). */
export const MAX_ALTERNATE_CONTENT_COUNT = 100_000;
/** One linear pass over the text of a Word part: a one-line reason when it nests `mc:AlternateContent` deeper than MAX_ALTERNATE_CONTENT_DEPTH or holds more than MAX_ALTERNATE_CONTENT_COUNT of them, else undefined. It stops at the first element that breaks a limit, so a hostile file is refused after a few kilobytes of text. */
export function alternateContentLimit(xml: string): string | undefined {
  if (!xml.includes('<mc:AlternateContent')) return undefined;
  const re = /<(\/?)mc:AlternateContent(?=[\s>/])[^>]*?(\/?)>/g; let depth = 0; let count = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[1]) { if (depth > 0) depth--; continue; }
    if (++count > MAX_ALTERNATE_CONTENT_COUNT) return `this file is too complex to read (more than ${MAX_ALTERNATE_CONTENT_COUNT} alternate-content elements in one part)`;
    if (!m[2]) { depth++; if (depth > MAX_ALTERNATE_CONTENT_DEPTH) return `this file is nested too deeply to read (alternate content inside alternate content more than ${MAX_ALTERNATE_CONTENT_DEPTH} levels)`; }
  }
  return undefined;
}
