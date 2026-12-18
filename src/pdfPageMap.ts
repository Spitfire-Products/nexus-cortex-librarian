// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Which page of a PDF copy of a Word file does each passage of that Word file sit on? PURE: strings in, numbers out (no file, no process, no clock).
 *
 *  The passages are the chunks of the Word file as the extraction phase made them (Markdown text: headings, pipe tables, list marks); the pages are the per-page text of the copy a converter made of the same file.
 *  The two texts say the same words in nearly the same order, with noise on both sides: the PDF repeats a header and a footer on every page, breaks a long word with a hyphen at the end of a line, uses ligatures and
 *  typographic quotes, may read table cells in another order (cells of several lines), and the Markdown has marks (`#`, `|`, `---`, list numbers) the PDF does not.
 *
 *  THE ALGORITHM (one paragraph): both texts are normalised (case, ligatures, quotes, dashes, bullets, soft hyphens; hyphenation at a line end is joined on the PDF side) and cut into words; text that repeats at the start or the
 *  end of most pages is removed from the PDF side. The two word lists are then aligned like a patience diff: word groups (4, 3, 2 or 1 words, by the size of the range) that occur exactly once on both sides inside the range are
 *  anchors; the longest increasing chain of anchors fixes a monotone skeleton; the stretches between anchors are aligned again with the same rule, and a stretch with no anchor at all (the same paragraph repeated several times)
 *  is matched greedily in order, a pair of words at a time. Because the chain is monotone, a repeated phrase is always resolved in reading order. A passage then takes the page of its first and its last matched word
 *  (`pageEnd` when they differ). A passage with too few matched words is marked approximate; a passage with none takes the page of its nearest located neighbour and is marked approximate.
 *  Two kinds of passage are not read that way (0.6.2): the Word file's header / footer note (`> Header: ...`, `> Footer: ...`, which the extraction appends after the body) belongs to page 1 of the copy and is exact (`kind: 'header'`); its words are also left out of any other passage they were packed into.
 *  A passage with a TABLE in it is aligned cell by cell: each non-empty cell is looked up in the stretch of the copy between what the passages before and after it matched (a converter may print the cells of a row in another order, or interleave a cell of several lines with its neighbours),
 *  the page is that of the first cell found and the last page that of the last cell found; the repeated header row of a table continued from the passage before is not a cell of its own. It is approximate only when its first or its last cell cannot be found at all. */

export interface PassagePage {
  /** the page of the copy the passage starts on; absent only when no passage of the document could be located at all */ page?: number;
  /** the last page, only when the passage runs onto a later page */ pageEnd?: number;
  /** true = a guess (too few of the passage's own words were found, or none and the neighbour's page was taken) */ approx: boolean;
  /** true = the passage's own words were found in the copy */ located: boolean;
  /** share of the passage's words that were matched, 0 to 1 */ coverage: number;
  /** `header` = the passage is the Word file's header / footer text (no page of the body holds it): it is placed on page 1 of the copy, exactly */ kind?: 'header';
}
export interface PageMapResult {
  passages: PassagePage[];
  /** passages located with confidence */ mapped: number;
  /** passages with a page that is a guess (`approx: true`) */ approx: number;
  /** passages that got no page at all */ none: number;
  /** pages of the copy that were read */ pages: number;
}

// ---- normalising ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The text as it is compared: compatibility forms and ligatures folded (NFKC), soft hyphens and zero-width characters gone, typographic quotes and dashes made plain, bullet glyphs made spaces, lower case. */
export function normalizeForMatch(s: string): string {
  return s.normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u00B4`]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2022\u2023\u25E6\u2043\u2219\u25AA\u25AB\u25CF\u25CB\u25A0\u25A1\u25B6\u25BA\u27A2\u2192\uF0B7\uF0A7\uF076\uF0D8\uF0FC]/g, ' ')
    .toLowerCase();
}
/** A PDF breaks a word with a hyphen at the end of a line; the lines of a page arrive joined by a space (`exam- ple`): the two halves are joined again. A hyphen with no space after it (`state-of-the-art`) is left alone. */
export const joinHyphenation = (s: string): string => s.replace(/(\p{L})-\s+(\p{Ll})/gu, '$1$2');
const WORD = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu;
/** The words of a text, normalised (letters and digits; an apostrophe inside a word stays). */
export const tokenize = (s: string): string[] => normalizeForMatch(s).match(WORD) ?? [];

const MAX_EDGE = 14;
/** Text that opens or closes most pages (a running header, `Page 3 of 12`) is not content of any passage: it is removed from the PDF side. The page's own number is masked when pages are compared (`page # of #`), so a page number does not hide a footer; any other number counts as itself (0.6.2: the row ids of a table were taken for a header when every number was masked, and rows at the edge of a page were cut).
 *  Needs at least 3 pages; only a repeated group of 2 or more words, or one with a number in it, counts, so a word that happens to start many pages is left alone. */
export function stripRepeatedEdges(pages: readonly string[][]): string[][] {
  const n = pages.length; if (n < 3) return pages.map((p) => [...p]);
  const out = pages.map((p) => [...p]);
  // a number that is the page's own number (or one less: a cover page that is not counted) is the same on every page once it is masked; any other number is itself (the ids of the rows of a table are not a header)
  const keyOf = (t: readonly string[], page: number): string => t.map((x) => (/^\d+$/.test(x) && (Number(x) === page || Number(x) === page - 1) ? '#' : x)).join(' ');
  const edge = (p: string[], i: number, side: 'head' | 'tail', k: number): string => keyOf(side === 'head' ? p.slice(0, k) : p.slice(p.length - k), i + 1);
  const best = (side: 'head' | 'tail', k: number): { key: string; count: number } | undefined => {
    const counts = new Map<string, number>(); out.forEach((p, i) => { if (p.length < k + 5) return; const key = edge(p, i, side, k); counts.set(key, (counts.get(key) ?? 0) + 1); });
    let top: { key: string; count: number } | undefined; for (const [key, count] of counts) if (!top || count > top.count) top = { key, count }; return top;
  };
  for (const side of ['head', 'tail'] as const) {
    // the repeated group: the shortest group of 2 words (or one with a page number in it) that most pages share, grown word by word while nearly every one of those pages still shares it (a word that only some pages share is body text)
    let k = 0; let base = 0; let chosen: string | undefined;
    for (let j = 1; j <= MAX_EDGE; j++) {
      const t = best(side, j); if (!t || t.count <= n / 2) continue;
      if (chosen === undefined) { if (j >= 2 || t.key.includes('#')) { chosen = t.key; k = j; base = t.count; } continue; }
      if (t.count >= 0.9 * base && (side === 'head' ? t.key.startsWith(chosen + ' ') : t.key.endsWith(' ' + chosen))) { chosen = t.key; k = j; } else break;
    }
    if (chosen === undefined || chosen.split(' ').filter((w) => w === '#').length > 2) continue;
    out.forEach((p, i) => { if (p.length < k + 5) return; if (edge(p, i, side, k) === chosen) { if (side === 'head') p.splice(0, k); else p.splice(p.length - k, k); } });
  }
  return out;
}

// ---- the alignment -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Positions (i in W, j in T) of a group of `len` words that occurs exactly once in W[i0, i1) and exactly once in T[j0, j1). */
interface Anchor { i: number; j: number; len: number }
function uniqueAnchors(W: readonly string[], T: readonly string[], i0: number, i1: number, j0: number, j1: number, s: number): Anchor[] {
  if (i1 - i0 < s || j1 - j0 < s) return [];
  const seen = new Map<string, { ic: number; i: number; jc: number; j: number }>();
  const key = (A: readonly string[], p: number): string => { let k = A[p]!; for (let t = 1; t < s; t++) k += '\u0001' + A[p + t]!; return k; };
  for (let i = i0; i + s <= i1; i++) { const k = key(W, i); const e = seen.get(k); if (e) e.ic++; else seen.set(k, { ic: 1, i, jc: 0, j: -1 }); }
  for (let j = j0; j + s <= j1; j++) { const e = seen.get(key(T, j)); if (e) { e.jc++; e.j = j; } }
  const out: Anchor[] = []; for (const e of seen.values()) if (e.ic === 1 && e.jc === 1) out.push({ i: e.i, j: e.j, len: s });
  return out.sort((a, b) => a.i - b.i);
}

/** The longest chain of anchors whose j also increases (patience sorting with parents). */
function chainOf(anchors: readonly Anchor[]): Anchor[] {
  const tails: number[] = []; const parent: number[] = new Array(anchors.length).fill(-1);   // tails[k] = index of the anchor ending the best chain of length k+1
  for (let x = 0; x < anchors.length; x++) {
    let lo = 0, hi = tails.length; const j = anchors[x]!.j;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (anchors[tails[mid]!]!.j < j) lo = mid + 1; else hi = mid; }
    if (lo > 0) parent[x] = tails[lo - 1]!; tails[lo] = x;
  }
  const out: Anchor[] = []; for (let x = tails.length ? tails[tails.length - 1]! : -1; x >= 0; x = parent[x]!) out.push(anchors[x]!);
  return out.reverse();
}

/** A stretch with no anchor (a paragraph repeated, or nothing in common): walk both in order and take a word when the next word agrees too, looking a short way ahead in T. */
function greedy(W: readonly string[], T: readonly string[], i0: number, i1: number, j0: number, j1: number, mw: Int32Array): void {
  const LOOK = 40; let j = j0;
  for (let i = i0; i < i1; i++) {
    const end = Math.min(j1, j + LOOK);
    for (let q = j; q < end; q++) {
      if (T[q] !== W[i]) continue;
      if (i + 1 < i1 && q + 1 < j1 && T[q + 1] !== W[i + 1]) continue;
      mw[i] = q; j = q + 1; break;
    }
  }
}

/** mw[i] = the position in T of the word W[i], or -1. Monotone: i < i' and both matched imply mw[i] < mw[i']. */
export function alignWords(W: readonly string[], T: readonly string[]): Int32Array {
  const mw = new Int32Array(W.length).fill(-1);
  const stack: Array<[number, number, number, number]> = [[0, W.length, 0, T.length]]; let guard = 0;
  while (stack.length && guard++ < 2_000_000) {
    let [i0, i1, j0, j1] = stack.pop()!;
    while (i0 < i1 && j0 < j1 && W[i0] === T[j0]) { mw[i0] = j0; i0++; j0++; }
    while (i0 < i1 && j0 < j1 && W[i1 - 1] === T[j1 - 1]) { mw[i1 - 1] = j1 - 1; i1--; j1--; }
    if (i0 >= i1 || j0 >= j1) continue;
    const n = Math.min(i1 - i0, j1 - j0);
    const sizes = n >= 400 ? [4, 3, 2] : n >= 60 ? [3, 2] : n >= 12 ? [2, 1] : [1];
    let chain: Anchor[] = [];
    for (const s of sizes) { chain = chainOf(uniqueAnchors(W, T, i0, i1, j0, j1, s)); if (chain.length) break; }
    if (!chain.length) { greedy(W, T, i0, i1, j0, j1, mw); continue; }
    let pi = i0, pj = j0;
    for (const a of chain) {
      if (a.i < pi || a.j < pj) {
        // overlaps what is already taken: harmless on the same diagonal, otherwise this anchor loses
        if (!(a.i - a.j === pi - pj && a.i + a.len > pi)) continue;
      }
      if (a.i > pi && a.j > pj) stack.push([pi, a.i, pj, a.j]);
      for (let t = 0; t < a.len; t++) mw[a.i + t] = a.j + t;
      pi = Math.max(pi, a.i + a.len); pj = Math.max(pj, a.j + a.len);
    }
    if (pi < i1 && pj < j1) stack.push([pi, i1, pj, j1]);
  }
  return mw;
}

// ---- the pages ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface PageMapOptions {
  /** a passage whose matched words are fewer than this share of its words is marked approximate (default 0.5) */ minCoverage?: number;
}

const HF_LINE = /^\s*>\s*(?:header|footer):/i;
const isRule = (cells: string[]): boolean => cells.length > 0 && cells.every((c) => /^\s*:?-{2,}:?\s*$/.test(c));
/** The cells of a Markdown table row (`| a | b |`), split on a bar that is not escaped. */
const cellsOf = (line: string): string[] => { const t = line.trim().replace(/^\|/, '').replace(/\|$/, ''); return t.split(/(?<!\\)\|/).map((c) => c.trim()); };

/** A piece of a passage that has a place of its own in the copy: a cell of a table, or a line of text next to a table. */
interface Unit { tokens: string[]; /** where its words sit in the list of all passages' words */ wa: number; wb: number; headerRow?: boolean }
interface Prep { tokens: string[]; /** only header / footer text */ header: boolean; /** the units, only when the passage holds a table */ units?: Unit[]; /** the words of the first row of its first table (to tell a continued table) */ headKey?: string }

/** Cut a passage into what is matched. Header / footer note lines are not part of any body; table rows become cells. `at` is the index its first word will have in the list of all words. */
function prepare(text: string, at: number): Prep {
  const lines = text.split(/\r?\n/); const body = lines.filter((l) => !HF_LINE.test(l)); const hadNote = body.length !== lines.length;
  if (hadNote && body.every((l) => !l.trim())) return { tokens: [], header: true };
  const tokens: string[] = []; const units: Unit[] = []; let table = false; let hasTable = false; let headKey: string | undefined; let firstRowOfTable = false;
  for (const line of body) {
    if (/^\s*\|/.test(line)) {
      const cells = cellsOf(line); if (isRule(cells)) continue;
      if (!table) { table = true; firstRowOfTable = true; } hasTable = true;
      const rowTokens: string[] = [];
      for (const c of cells) { const t = tokenize(c); if (!t.length) continue; const wa = at + tokens.length; tokens.push(...t); rowTokens.push(...t); units.push({ tokens: t, wa, wb: at + tokens.length, ...(firstRowOfTable ? { headerRow: true } : {}) }); }
      if (firstRowOfTable && headKey === undefined) headKey = rowTokens.join(' ');
      firstRowOfTable = false;
    } else {
      table = false; const t = tokenize(line); if (!t.length) continue;
      const wa = at + tokens.length; tokens.push(...t); units.push({ tokens: t, wa, wb: at + tokens.length });
    }
  }
  return { tokens, header: false, ...(hasTable ? { units, ...(headKey !== undefined ? { headKey } : {}) } : {}) };
}

/** The first (or, with `last`, the last) place in T[from, to) where `seq` stands; -1 when there is none. */
function find(T: readonly string[], seq: readonly string[], from: number, to: number, last: boolean): number {
  const n = seq.length; if (!n) return -1; const end = Math.min(to, T.length) - n;
  const at = (i: number): boolean => { for (let k = 0; k < n; k++) if (T[i + k] !== seq[k]) return false; return true; };
  if (last) { for (let i = end; i >= from; i--) if (at(i)) return i; } else { for (let i = Math.max(0, from); i <= end; i++) if (at(i)) return i; }
  return -1;
}

/** The page (and last page) of every passage. `pages[0]` is page 1. `passages` are the texts of the Word file's passages in document order. */
export function mapPassagesToPages(pages: readonly string[], passages: readonly string[], opts: PageMapOptions = {}): PageMapResult {
  const minCoverage = opts.minCoverage ?? 0.5;
  const pageTokens = stripRepeatedEdges(pages.map((p) => tokenize(joinHyphenation(p))));
  const T: string[] = []; const pageOfT: number[] = [];
  pageTokens.forEach((p, i) => { for (const t of p) { T.push(t); pageOfT.push(i + 1); } });
  const W: string[] = []; const spans: Array<[number, number]> = []; const preps: Prep[] = [];
  for (const p of passages) { const a = W.length; const pr = prepare(p, a); preps.push(pr); for (const t of pr.tokens) W.push(t); spans.push([a, W.length]); }
  const mw = W.length && T.length ? alignWords(W, T) : new Int32Array(W.length).fill(-1);
  // what the passages before and after matched: the stretch of the copy a passage must lie in
  const before = new Int32Array(W.length + 1).fill(-1); for (let i = 0; i < W.length; i++) before[i + 1] = mw[i]! >= 0 ? mw[i]! : before[i]!;
  const after = new Int32Array(W.length + 1).fill(T.length); for (let i = W.length - 1; i >= 0; i--) after[i] = mw[i]! >= 0 ? mw[i]! : after[i + 1]!;

  let cursor = 0; let prevHead: string | undefined;
  const res: PassagePage[] = spans.map(([a, b], k) => {
    const pr = preps[k]!;
    if (pr.header) { prevHead = undefined; return pages.length ? { page: 1, approx: false, located: true, coverage: 1, kind: 'header' as const } : { approx: true, located: false, coverage: 0 }; }
    if (pr.units) {
      const t = tablePassage(pr, pageOfT, T, mw, Math.max(before[a]! + 1, cursor), after[b]!, prevHead);
      prevHead = pr.headKey; if (t.end >= 0) cursor = t.end + 1;
      if (t.page !== undefined) return { page: t.page, ...(t.pageEnd !== undefined && t.pageEnd > t.page ? { pageEnd: t.pageEnd } : {}), approx: t.approx, located: true, coverage: t.coverage };
    } else prevHead = undefined;
    const total = b - a; const hit: number[] = []; for (let i = a; i < b; i++) if (mw[i]! >= 0) hit.push(i);
    if (!hit.length) return { approx: true, located: false, coverage: 0 };
    // a stray match far from its neighbours is dropped at either end
    const far = (x: number, y: number): boolean => mw[y]! - mw[x]! > Math.max(40, 4 * (y - x));
    let lo = 0, hi = hit.length - 1;
    while (hi - lo >= 1 && far(hit[lo]!, hit[lo + 1]!)) lo++;
    while (hi - lo >= 1 && far(hit[hi - 1]!, hit[hi]!)) hi--;
    const first = hit[lo]!, last = hit[hi]!; const page = pageOfT[mw[first]!]!; const end = pageOfT[mw[last]!]!;
    const coverage = (hi - lo + 1) / Math.max(1, total); const slack = Math.max(6, Math.ceil(0.25 * total));
    const weak = coverage < minCoverage || first - a > slack || b - 1 - last > slack;
    cursor = Math.max(cursor, mw[last]! + 1);
    return { page, ...(end > page ? { pageEnd: end } : {}), approx: weak, located: true, coverage: Math.round(coverage * 1000) / 1000 };
  });
  // a passage no word of which was found takes the page of its nearest located neighbour (the one before it first)
  const have = res.map((r) => r.located);
  res.forEach((r, k) => {
    if (r.located) return;
    let p = -1; for (let x = k - 1; x >= 0; x--) if (have[x]) { p = x; break; }
    let q = -1; for (let x = k + 1; x < res.length; x++) if (have[x]) { q = x; break; }
    const nb = p >= 0 ? res[p]!.pageEnd ?? res[p]!.page : q >= 0 ? res[q]!.page : undefined;
    if (nb !== undefined) res[k] = { page: nb, approx: true, located: false, coverage: 0 };
  });
  const mapped = res.filter((r) => r.located && !r.approx).length; const approx = res.filter((r) => r.page !== undefined && r.approx).length; const none = res.filter((r) => r.page === undefined).length;
  return { passages: res, mapped, approx, none, pages: pages.length };
}

/** Where a passage with a table starts and ends, cell by cell. `from` / `to` bound the stretch of the copy it lies in. Unit by unit, from the front for the start and from the back for the end: the place the global alignment gave the unit's own first (last) word, else a look-up
 *  of its first (last) words in the stretch, shortened to 3 and 2 words when the converter broke the cell (a cell of several lines is interleaved with its neighbours). A unit that cannot be found is passed over and the page is marked approximate. */
function tablePassage(pr: Prep, pageOfT: readonly number[], T: readonly string[], mw: Int32Array, from: number, to0: number, prevHead: string | undefined): { page?: number; pageEnd?: number; approx: boolean; coverage: number; end: number } {
  const to = to0 > from ? to0 : T.length; let units = pr.units!;
  if (pr.headKey !== undefined && pr.headKey === prevHead) units = units.filter((u) => !u.headerRow);   // the header row a continued table repeats is not a cell of this passage
  const head = (t: readonly string[]): string[][] => { const n = t.length; const c: string[][] = [t.slice(0, Math.min(n, 8))]; if (n > 3) c.push(t.slice(0, 3)); if (n > 2) c.push(t.slice(0, 2)); return c; };
  const tail = (t: readonly string[]): string[][] => { const n = t.length; const c: string[][] = [t.slice(Math.max(0, n - 8))]; if (n > 3) c.push(t.slice(n - 3)); if (n > 2) c.push(t.slice(n - 2)); return c; };
  // The global alignment is monotone, so a cell of one or two words (`steel`, `10 mm`) can be matched to an earlier copy of itself when the converter printed the cells of a row in another order: the place it gave and the place a look-up in the
  // stretch gives are both taken, the earlier for the start of a unit and the later for its end.
  const startOf = (u: Unit): number => {
    const c: number[] = []; if (mw[u.wa]! >= 0) c.push(mw[u.wa]!);
    for (const seq of head(u.tokens)) { const i = find(T, seq, from, to, false); if (i >= 0) { c.push(i); break; } }
    if (c.length) return Math.min(...c);
    for (let i = u.wa; i < u.wb; i++) if (mw[i]! >= 0) return mw[i]!;
    return -1;
  };
  const endOf = (u: Unit): number => {
    const c: number[] = []; if (mw[u.wb - 1]! >= 0) c.push(mw[u.wb - 1]!);
    for (const seq of tail(u.tokens)) { const i = find(T, seq, from, to, true); if (i >= 0) { c.push(i + seq.length - 1); break; } }
    if (c.length) return Math.max(...c);
    for (let i = u.wb - 1; i >= u.wa; i--) if (mw[i]! >= 0) return mw[i]!;
    return -1;
  };
  let s = -1, e = -1, skipped = 0; let approx = false;
  for (const u of units) { const x = startOf(u); if (x >= 0) { s = x; break; } skipped++; }
  if (s < 0) return { approx: true, coverage: 0, end: -1 };
  if (skipped) approx = true;
  skipped = 0; for (let i = units.length - 1; i >= 0; i--) { const x = endOf(units[i]!); if (x >= 0) { e = x; break; } skipped++; }
  if (skipped) approx = true;
  if (e < 0) { e = s; approx = true; }
  const p1 = pageOfT[s]!, p2 = pageOfT[e]!; let found = 0; for (const u of units) if (mw[u.wa]! >= 0 || mw[u.wb - 1]! >= 0) found++;
  return { page: Math.min(p1, p2), pageEnd: Math.max(p1, p2), approx, coverage: Math.round((found / Math.max(1, units.length)) * 1000) / 1000, end: Math.max(s, e) };
}
