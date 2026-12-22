// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What of a Markdown file is not passage text (0.12.3): a leading front matter block (metadata, not prose), HTML comments and empty HTML anchors. The chunker asks for the lines as they should be read, one for one with the
 *  lines of the file (`null` = nothing on that line is shown), so the line range of a passage still points into the file. Code (fenced, indented, inline) is shown as written, and so is whatever these rules cannot read
 *  for certain (a comment that is never closed). Pure functions on strings: no file, no clock (this is also part of the browser build). */

/** Bump when these rules change what a passage holds: a stored Markdown entry that still shows something of the kind is then read again (store.ts). It is not part of a passage's key. */
export const MD_HYGIENE_VERSION = 3;

export const isMarkdownExt = (ext: string): boolean => ext === '.md' || ext === '.mdx' || ext === '.markdown';

/** The closing `---` of a front matter block is looked for in this many lines, the opening one included. */
export const FRONT_MATTER_MAX_LINES = 100;
const RULE_LINE = /^---[ \t]*$/;
const CLOSE_LINE = /^(?:---|\.\.\.)[ \t]*$/;   // a block is closed by `---`, or by YAML's `...`
const PLAIN_KEY = "[\\p{L}_][\\p{L}\\p{N}_ .\\-()/'’]{0,63}";
/** `key: value`: a plain key (an apostrophe may be in it), a key with namespaces (`dc:title`), or a quoted key. */
const KEY_LINE = new RegExp(`^(?:${PLAIN_KEY}(?::${PLAIN_KEY})*|(?:"(?:[^"\\\\]|\\\\.){1,64}"|'(?:[^']|''){1,64}')[ \\t]*):(?:[ \\t]|$)`, 'u');
const COMMENT_LINE = /^#/;   // a YAML comment
const MORE_LINE = /^(?:[ \t]*$|[ \t]+\S|-(?:[ \t]|$))/;   // a blank line, an indented continuation, a list item
const LEFT_LIST_ITEM = /^-(?:[ \t]|$)/;   // a list item at the left edge
const OPENS_A_VALUE = /^(?:$|[#&!])/;   // after `key:`: nothing, a comment, an anchor or a tag, so the value may be the list that follows
/** (0.13.0) The words a page uses to speak to its reader. As the FIRST key, written with a capital (`Warning: hot surface`), they open a page of text and no front matter; `note:` in small letters is a key like any other. */
const READER_WORDS = ['Note', 'Warning', 'Caution', 'Danger', 'Important', 'Attention', 'Notice', 'Tip', 'Hint', 'Remember', 'NB'];
const TO_THE_READER = new RegExp(`^(?:${[...new Set(READER_WORDS.flatMap((x) => [x, x.toUpperCase()]))].join('|')})(?: \\d{1,3})?[ \\t]*:`);

/** How many lines at the start of the file are its front matter (0 = none): `---` on the first line, then (after any `#` comment lines, with no blank line) a `key: value` line, only key / comment / blank / list and continuation lines, then `---` or `...`. A page that merely starts with a horizontal rule is not one, and neither is a block with a blank line before its first key.
 *  (0.13.0) Neither is a block whose first key speaks to the reader (`Note:`, `Warning:` ...), nor one with a list at the left edge under a key that already has a value (that is an ordinary list under an ordinary line, and no YAML). */
export function frontMatterLines(lines: readonly string[]): number {
  if (!RULE_LINE.test((lines[0] ?? '').replace(/^\uFEFF/, ''))) return 0;
  const end = Math.min(lines.length, FRONT_MATTER_MAX_LINES); let i = 1;
  while (i < end && COMMENT_LINE.test(lines[i]!)) i++;
  if (i >= end || !KEY_LINE.test(lines[i]!) || TO_THE_READER.test(lines[i]!)) return 0;
  let listMayFollow = false;
  for (; i < end; i++) {
    const l = lines[i]!; if (CLOSE_LINE.test(l)) return i + 1;
    const key = KEY_LINE.exec(l); if (key) { listMayFollow = OPENS_A_VALUE.test(l.slice(key[0].length).trim()); continue; }
    if (!MORE_LINE.test(l) && !COMMENT_LINE.test(l)) return 0;
    if (LEFT_LIST_ITEM.test(l) && !listMayFollow) return 0;
  }
  return 0;
}

const FENCE_OPEN = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]*)*(`{3,}(?=[^`]*$)|~{3,})/;
const INDENTED = /^(?: {4}| {0,3}\t)/;
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
/** A blank line, a fence or a heading ends a paragraph: a code span or a comment inside a line of prose does not reach past it. */
const PARAGRAPH_END = /\n(?=[ \t]*(?:\n|$)|[ \t]*(?:`{3}|~{3})|#{1,6}[ \t])/g;
const BLANK = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]+)*$/;   // what may stand before a comment that starts a line (a quote or list marker included)
const ANCHOR = /<a(?=\s)[^<>]*?(?:\/>|>[ \t]*\n?[ \t]*<\/a[ \t]*>)/iy;

/** The character ranges of `text` that hold comments and empty anchors, in order. */
function noiseRanges(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = []; const special = /\\[^\n]|`+|<!--|<a(?=\s)|\n/gi;
  let lineStart = 0; let blankUpTo = 0; let atLineStart = true; let previousBlank = true; let inCode = false; let inList = false;
  let noCommentEnd = false; const unpaired = new Map<number, number>();   // (so that many openers without a closer do not each search the whole text again)
  let ends = -1;   // the reading only moves forward, so the end found last holds until it is passed
  const paragraphEnd = (from: number): number => { if (from > ends) { PARAGRAPH_END.lastIndex = from; const m = PARAGRAPH_END.exec(text); ends = m ? m.index : text.length; } return ends; };
  let pos = 0;
  while (pos < text.length) {
    if (atLineStart) {
      atLineStart = false; lineStart = pos; blankUpTo = pos;
      let eol = text.indexOf('\n', pos); if (eol < 0) eol = text.length; const line = text.slice(pos, eol);
      const blank = line.trim() === ''; const indented = INDENTED.test(line);
      inCode = !blank && indented && !inList && (previousBlank || inCode);
      previousBlank = blank; if (!blank && !indented) inList = LIST_ITEM.test(line);
      const fence = inCode ? null : FENCE_OPEN.exec(line);
      if (fence) {   // the whole fenced block is code; an unclosed one runs to the end of the file
        const close = new RegExp(`\\n[ \\t]*(?:>[ \\t]*)*${fence[1]![0]}{${fence[1]!.length},}[ \\t]*(?=\\n|$)`, 'g'); close.lastIndex = eol; const m = close.exec(text);
        pos = m ? m.index + m[0].length + 1 : text.length; atLineStart = true; previousBlank = false; continue;
      }
      if (inCode || blank) { pos = eol + 1; atLineStart = true; continue; }
    }
    special.lastIndex = pos; const m = special.exec(text); if (!m) break;
    const at = m.index; const tok = m[0]; pos = at + tok.length;
    if (tok === '\n') { atLineStart = true; continue; }
    if (tok[0] === '\\') continue;
    if (tok[0] === '`') {   // an inline code span: skip to the run of the same length that closes it
      const n = tok.length; if (pos < (unpaired.get(n) ?? 0)) continue;
      const end = paragraphEnd(pos); const run = new RegExp(`(?<!\`)\`{${n}}(?!\`)`, 'g'); run.lastIndex = pos; const c = run.exec(text.slice(0, end));
      if (!c) { unpaired.set(n, end); continue; }
      const nl = text.slice(pos, c.index).lastIndexOf('\n'); if (nl >= 0) { lineStart = pos + nl + 1; blankUpTo = lineStart; }
      pos = c.index + n; blankUpTo = Math.min(blankUpTo, lineStart); continue;
    }
    let stop = -1;
    if (tok === '<!--') {
      if (noCommentEnd) continue;
      const close = text.indexOf('-->', at + 2); if (close < 0) { noCommentEnd = true; continue; }
      if (!BLANK.test(text.slice(blankUpTo, at)) && close >= paragraphEnd(at)) continue;   // inside a line of prose it must close in the same paragraph
      stop = close + 3;
    } else {
      ANCHOR.lastIndex = at; const a = ANCHOR.exec(text);
      if (!a || !/\s(?:id|name)\s*=/i.test(a[0]) || /\shref\s*=/i.test(a[0])) continue;
      stop = at + a[0].length;
    }
    out.push([at, stop]);
    const startsLine = BLANK.test(text.slice(blankUpTo, at)); const nl = text.slice(at, stop).lastIndexOf('\n');
    if (nl >= 0) { lineStart = at + nl + 1; blankUpTo = startsLine ? stop : lineStart; } else if (startsLine) blankUpTo = stop;
    pos = stop;
  }
  return out;
}

/** The lines of a Markdown file as passages read them: the same number of lines, `null` where a line holds nothing to show (a front matter line, a line that was only a comment or an anchor). Every other line is as written, without the comments and anchors it held. */
export function markdownLines(lines: readonly string[]): Array<string | null> {
  const front = frontMatterLines(lines); const body = front ? lines.slice(front) : lines.slice();
  const head: Array<string | null> = new Array<null>(front).fill(null);
  const text = body.join('\n');
  if (!/<!--|<a\s/i.test(text)) return [...head, ...body];
  const ranges = noiseRanges(text); const out: Array<string | null> = head; let from = 0; let r = 0;
  for (const line of body) {
    const to = from + line.length;
    while (r < ranges.length && ranges[r]![1] <= from) r++;
    const pieces: string[] = []; let cursor = from; let touched = false;
    for (let i = r; i < ranges.length; i++) {
      const [a, b] = ranges[i]!; if (a > to || (a === to && b > a)) break;
      touched = true; if (a > cursor) addPiece(pieces, text.slice(cursor, a)); cursor = Math.max(cursor, Math.min(b, to));
    }
    if (!touched) out.push(line);
    else {
      if (cursor < to) addPiece(pieces, text.slice(cursor, to));
      const kept = pieces.join('');
      if (!kept.trim()) out.push(null); else out.push((/^\s/.test(line) ? kept : kept.trimStart()).trimEnd());
    }
    from = to + 1;
  }
  return out;
}
/** The next piece of a line after something removed: one space between the two, not two. */
function addPiece(pieces: string[], next: string): void {
  const last = pieces[pieces.length - 1]; const piece = last !== undefined && (last.endsWith(' ') || last.endsWith('\t')) ? next.replace(/^[ \t]+/, '') : next;
  if (piece) pieces.push(piece);
}

const LEFTOVER = /<!--|-->|<a\s/i;
// a block with a `#` comment line is cut at that line, so no stored passage starts with its `---`: a passage that holds its closing line still shows it after a key line (two searches, so a long passage is read once), and one
// cut at the comment starts with that line and a key line right after it
const COMMENT_THEN_KEY = /^#[^\n]*\n[^\s:#-][^\n]*:(?:[ \t]|\n|$)/;
const SHOWN_KEY = /^[^\s:][^\n]*:(?:[ \t]|$)/m;
const SHOWN_CLOSE = /^(?:---|\.\.\.)[ \t]*$/gm;
function showsClosedBlock(text: string): boolean { const k = SHOWN_KEY.exec(text); if (!k) return false; SHOWN_CLOSE.lastIndex = k.index + k[0].length; return SHOWN_CLOSE.test(text); }
/** (0.13.0) Could a stored entry with these passages hide a block the rules now leave as text? Only a file that opens with a `---` line and whose first passage starts after such a block can (`---`, a key, `---` are three lines). The caller then reads the file. */
export const mayHideTopBlock = (chunks: ReadonlyArray<{ start: number }>): boolean => chunks.length === 0 || chunks[0]!.start > 3;
export const opensWithRuleLine = (firstChars: string): boolean => RULE_LINE.test(firstChars.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '');

/** Do these passages of one file still show something the rules above may remove? Used to find a stored entry that was cut before them (and to stamp one that keeps such text because it is code). It may say yes too often (the entry is then read once more, with the same result); it is meant never to say no for front matter, a comment or an anchor that a passage shows. */
export const showsMarkdownNoise = (chunks: ReadonlyArray<{ start: number; heading: string; text: string }>): boolean =>
  chunks.some((c) => (c.start === 1 && c.text.startsWith('---')) || (c.start <= FRONT_MATTER_MAX_LINES && (showsClosedBlock(c.text) || COMMENT_THEN_KEY.test(c.text))) || LEFTOVER.test(c.text) || LEFTOVER.test(c.heading));
