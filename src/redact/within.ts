// COPIED from packages/redact/src/within.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** A PASSAGE NEVER MASKS LESS THAN ITS WHOLE DOCUMENT. A splitter cuts a document, and a passage read alone (even with the lead-in carried above it) can miss what the whole document makes clear: a label line with no colon,
 *  a blank line, a list that begins the next passage. So the document is read whole, by both readings, and what it finds in the passage's own lines is added to the passage's findings. It only adds. */
import { contentsPages } from './contents.js';
import { headingLabel } from './rules.js';
import type { Policy } from './policy.js';
import { scan as releasedScan } from './released-scan.js';
import { scan } from './scan.js';
import type { Finding, ScanContext, Within } from './types.js';

/** Findings in the order of their starts, and for each place the furthest end so far: the ones that can touch a passage are found without reading them all. */
interface Sorted { all: Finding[]; reach: number[] }
const sorted = (all: Finding[]): Sorted => { let far = 0; return { all, reach: all.map((f) => (far = Math.max(far, f.end))) }; };
interface Read { found: Sorted; was: Sorted; pages?: Array<[number, number]>; /** each trimmed line of the document to the places where it stands */ lines?: Map<string, number[]> }
/** Each document is read once per policy and library context, for as long as its object lives. */
const reads = new WeakMap<object, WeakMap<Policy, Map<string, Read>>>();
function readOf(document: Within['document'], context: ScanContext, policy: Policy): Read {
  // (what is known of the document as a whole: not the passage's headings or what stood above it, which the document holds itself)
  const { library, path, folder, department, documentClass } = context;
  const known: ScanContext = { ...(library !== undefined ? { library } : {}), ...(path !== undefined ? { path } : {}), ...(folder !== undefined ? { folder } : {}), ...(department !== undefined ? { department } : {}), ...(documentClass !== undefined ? { documentClass } : {}) };
  let of = reads.get(document); if (!of) reads.set(document, (of = new WeakMap()));
  let under = of.get(policy); if (!under) of.set(policy, (under = new Map()));
  const key = JSON.stringify(known); let read = under.get(key);
  if (!read) under.set(key, (read = { found: sorted(scan(document.text, known, { policy })), was: sorted(releasedScan(document.text, known, { policy })) }));
  return read;
}

/** Where the lines of `text` stand in the document: [place in the text, place in the document, length]. A text that stands there as it is gives one piece; else its lines are matched one after the other, whole lines,
 *  white space at their ends aside (a splitter trims and joins; a line it changed is not matched). */
function places(read: Read, document: string, from: number, text: string): Array<[number, number, number]> {
  // (looked for only near where it begins: a search to the end of a long document for every passage would cost the square of its length)
  const near = document.slice(from, from + 2 * text.length + 4096).indexOf(text); if (near >= 0) return [[0, from + near, text.length]];
  if (!read.lines) {
    read.lines = new Map();
    for (let at = 0; at <= document.length;) {
      const nl = document.indexOf('\n', at); const end = nl < 0 ? document.length : nl; const line = document.slice(at, end); const body = line.trim();
      if (body) { const where = at + line.indexOf(body); const have = read.lines.get(body); if (have) have.push(where); else read.lines.set(body, [where]); }
      at = end + 1;
    }
  }
  const out: Array<[number, number, number]> = []; let at = from; let pos = 0;
  for (const line of text.split('\n')) {
    const body = line.trim(); const have = body ? read.lines.get(body) : undefined;
    if (have) {
      let lo = 0; let hi = have.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (have[mid]! < at) lo = mid + 1; else hi = mid; }
      const where = have[lo];
      if (where !== undefined) { out.push([pos + line.indexOf(body), where, body.length]); at = where + body.length; }
    }
    pos += line.length + 1;
  }
  return out;
}

/** What the whole documents find inside `text`, at its places: of this reading, of the released one, and the proven page numbers of a table of contents. */
export function fromDocuments(within: readonly Within[], text: string, context: ScanContext, policy: Policy): { found: Finding[]; was: Finding[]; pages: Map<number, number> } {
  const found: Finding[] = []; const was: Finding[] = []; const pages = new Map<number, number>();
  const labelled = context.headings?.some((h) => headingLabel(h) !== undefined) === true;   // (nothing is a page number under a heading that labels)
  for (const { document, from } of within) {
    const read = readOf(document, context, policy); const at = places(read, document.text, from, text); if (!at.length) continue;
    const ends = at.map((p) => p[1] + p[2]); const first = at[0]![1]; const last = ends[ends.length - 1]!;
    const take = ({ all, reach }: Sorted, out: Finding[]): void => {
      let n = 0; let top = all.length; while (n < top) { const mid = (n + top) >> 1; if (reach[mid]! <= first) n = mid + 1; else top = mid; }
      for (; n < all.length && all[n]!.start < last; n++) {
        const f = all[n]!;
        // (the pieces stand in document order: the first one that ends after the finding starts, and on while they begin before it ends)
        let lo = 0; let hi = ends.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid]! <= f.start) lo = mid + 1; else hi = mid; }
        for (let i = lo; i < at.length && at[i]![1] < f.end; i++) {
          const [here, there, length] = at[i]!; const start = Math.max(f.start, there) - there + here; const end = Math.min(f.end, there + length) - there + here;
          if (end > start) out.push({ ...f, start, end });
        }
      }
    };
    take(read.found, found); take(read.was, was);
    read.pages ??= contentsPages(document.text);
    for (const [start, end] of labelled ? [] : read.pages) for (const [here, there, length] of at) if (start >= there && end <= there + length) pages.set(start - there + here, end - there + here);
  }
  return { found, was, pages };
}
