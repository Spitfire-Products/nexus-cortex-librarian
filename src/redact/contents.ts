// COPIED from packages/redact/src/contents.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** A TABLE OF CONTENTS, PROVEN BY STRUCTURE. `7.1.1 Setting/Changing password . . . . 106` reads as a password and its value; 106 is a page. This says which page numbers stand in a proven contents list, and nothing else:
 *  what is done with them is guard.ts's (a person at the command line is shown them; for every other reader they stay masked and are only counted under their own kind). Dot leaders alone prove nothing: a sheet of codes can
 *  put leaders before a code. Every doubt is "not proven", and what is not proven is masked as before. */
import { headingLabel, leadLabel, setextDepth } from './rules.js';

/** Lines of one list: at least this many. */
const LEAST = 3;
/** Two entries in a row are never further apart than this many pages (codes picked at random are). */
const GAP = 200;
/** Under a `Contents` heading with nothing else to prove it, the list begins at the front of a document: its first page is below this. */
const FRONT = 100;

interface Entry { line: number; title: string; number?: readonly string[]; page: number; start: number; end: number }

/** A section number at the start of an entry's head: `7`, `7.1.2`, `A.3`, also after `Chapter` or `Section`. */
const NUMBER = /^(?:(?:chapter|section)[ \t]+)?((?:\d{1,3}|[A-Z](?=\.\d))(?:\.\d{1,3}){0,5})(?![\p{L}\p{N}])[.)]?(?:[ \t]+|$)/iu;
const BACK_MATTER = /^(?:appendix|annex)(?![\p{L}])/iu;
const BULLET = /^(?:[-*+•][ \t]+)/;
const HEADING = /^[ \t]{0,3}(#{1,6})[ \t]+(.*)$/;
const PROOF_HEADING = /^(?:table of contents|contents|index)$/i;
const UNDERLINE = /^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*$/;

const leader = (c: string): boolean => c === ' ' || c === '\t' || c === '.' || c === '\u2026' || c === '\u00b7' || c === '\u00a0';
/** One line as an entry: a section number or a title, leaders (or space), and a whole number of at most four digits at its end. Read from the end, once: a long run of dots costs its length. */
function entryOf(line: string, at: number, index: number): Entry | undefined {
  if (line.length > 300) return undefined;
  let end = line.length; while (end > 0 && /\s/.test(line[end - 1]!)) end--;
  let from = end; while (from > 0 && line.charCodeAt(from - 1) >= 48 && line.charCodeAt(from - 1) <= 57) from--;
  const digits = end - from; if (digits < 1 || digits > 4 || (digits > 1 && line[from] === '0')) return undefined;   // (a page has no leading zero)
  let cut = from; let dots = 0; let gap = false; while (cut > 0 && leader(line[cut - 1]!)) { const c = line[--cut]!; if (c === '.') dots++; else gap = true; }
  if (!gap && dots < 2) return undefined;   // ("v1.5" is one word)
  let head = line.slice(0, cut).trim().replace(BULLET, '');
  if (!head || head.startsWith('|') || head.startsWith('#') || head.includes('=')) return undefined;
  const m = NUMBER.exec(head); const number = m ? m[1]!.split('.') : undefined; if (m) head = head.slice(m[0].length);
  const title = head.trim(); if (title.length > 150 || !/^["'“(\[]?\p{L}/u.test(title) || /[:\-–—]$/.test(title)) return undefined;
  return { line: index, title, ...(number ? { number } : {}), page: Number(line.slice(from, end)), start: at + from, end: at + end };
}

/** Is `b` the section number that may follow `a`: a first or zeroth part under it (7.1 → 7.1.1), or the next at its own or a higher level (7.1.2 → 7.2, 7.2 → 8, 7.2 → 8.1)? */
function follows(a: readonly string[], b: readonly string[]): boolean {
  const ones = (from: number): boolean => b.slice(from).every((x) => x === '1' || x === '0');
  if (b.length > a.length && a.every((x, i) => x === b[i]) && ones(a.length)) return true;
  for (let k = 0; k < a.length && k < b.length; k++) {
    const next = /^\d+$/.test(a[k]!) ? String(Number(a[k]) + 1) : String.fromCharCode(a[k]!.charCodeAt(0) + 1);
    if (a.slice(0, k).every((x, i) => x === b[i]) && b[k] === next && ones(k + 1)) return true;
  }
  return false;
}
function numberedInSequence(entries: readonly Entry[]): boolean {
  let last: readonly string[] | undefined; let deep = 0;
  for (const e of entries) {
    if (!e.number) { if (BACK_MATTER.test(e.title)) continue; return false; }
    if (last && !follows(last, e.number)) return false;
    last = e.number; if (e.number.length >= 2) deep++;
  }
  return deep >= 2;
}

/** A title or a line as they are compared: no heading mark, section number, emphasis or closing punctuation. */
const plain = (s: string): string => s.replace(/^[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*|__)?/, '').replace(NUMBER, '').replace(/[ \t#*_.:;,]+$/, '').replace(/\s+/g, ' ').toLowerCase();

/** The places of the page numbers of every proven table of contents in a text. `headings` = the headings above the text (a passage cut under `Contents`). */
export function contentsPages(text: string, headings: readonly string[] = []): Array<[number, number]> {
  if (headings.some((h) => headingLabel(h) !== undefined)) return [];
  const lines = text.split('\n'); const offsets: number[] = []; let at = 0;
  for (const l of lines) { offsets.push(at); at += l.length + 1; }
  const out: Array<[number, number]> = [];
  let lastSeen: Map<string, number> | undefined;
  const standsAgain = (title: string, after: number): boolean => {
    if (!lastSeen) { lastSeen = new Map(); for (let i = 0; i < lines.length; i++) if (lines[i]!.length <= 200) { const p = plain(lines[i]!.trim()); if (p) lastSeen.set(p, i); } }
    return (lastSeen.get(title) ?? -1) > after;
  };
  // the headings open above the place, each with whether it labels; and whether a label's lead-in stands above in the same section
  const open: Array<{ depth: number; labels: boolean }> = []; let led = false; let above: string | undefined;
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!; const t = line.trim();
    if (!t) { i++; continue; }
    const first = entryOf(line, offsets[i]!, i);
    if (!first) {
      const h = HEADING.exec(line.replace(/\r$/, '')); const depth = h ? h[1]!.length : setextDepth(line, lines[i + 1] ?? '');
      if (depth) { while (open.length && open[open.length - 1]!.depth >= depth) open.pop(); const words = (h ? h[2]! : t).replace(/[ \t#]+$/, ''); open.push({ depth, labels: headingLabel(words) !== undefined }); led = false; above = words; i += h ? 1 : 2; continue; }
      if (leadLabel(line.replace(/\r$/, '')) !== undefined) led = true;
      if (!UNDERLINE.test(line)) above = t;
      i++; continue;
    }
    const entries: Entry[] = [first]; let j = i + 1;
    for (; j < lines.length; j++) { if (!lines[j]!.trim()) continue; const e = entryOf(lines[j]!, offsets[j]!, j); if (!e) break; entries.push(e); }
    i = j;
    const covered = led || open.some((o) => o.labels); const head = (above ?? headings[headings.length - 1] ?? '').replace(/^[#* \t]+|[#*: \t]+$/g, '');
    above = lines[entries[entries.length - 1]!.line]!.trim();
    if (entries.length < LEAST || covered || headingLabel(head) !== undefined) continue;
    if (entries.some((e, k) => k > 0 && (e.page < entries[k - 1]!.page || e.page - entries[k - 1]!.page > GAP))) continue;
    let proven = (PROOF_HEADING.test(head) && first.page < FRONT) || numberedInSequence(entries);
    if (!proven) {
      const again = new Set<string>(); const end = entries[entries.length - 1]!.line;
      for (const e of entries) { const p = plain(e.title); if (p.replace(/[^\p{L}]/gu, '').length >= 4 && standsAgain(p, end)) again.add(p); if (again.size >= 2) { proven = true; break; } }
    }
    if (proven) for (const e of entries) out.push([e.start, e.end]);
  }
  return out;
}
