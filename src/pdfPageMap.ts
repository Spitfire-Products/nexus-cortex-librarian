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
 *  (`pageEnd` when they differ). A passage with too few matched words is marked approximate; a passage with none takes the page of its nearest located neighbour and is marked approximate. */

export interface PassagePage {
  /** the page of the copy the passage starts on; absent only when no passage of the document could be located at all */ page?: number;
  /** the last page, only when the passage runs onto a later page */ pageEnd?: number;
  /** true = a guess (too few of the passage's own words were found, or none and the neighbour's page was taken) */ approx: boolean;
  /** true = the passage's own words were found in the copy */ located: boolean;
  /** share of the passage's words that were matched, 0 to 1 */ coverage: number;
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
/** Text that opens or closes most pages (a running header, `Page 3 of 12`) is not content of any passage: it is removed from the PDF side. Digits are ignored when pages are compared (`page # of #`), so a page number does not hide a footer (a group with more than two numbers in it is not taken: a body that ends in a reference number would be cut).
 *  Needs at least 3 pages; only a repeated group of 2 or more words, or one with a number in it, counts, so a word that happens to start many pages is left alone. */
export function stripRepeatedEdges(pages: readonly string[][]): string[][] {
  const n = pages.length; if (n < 3) return pages.map((p) => [...p]);
  const out = pages.map((p) => [...p]);
  const keyOf = (t: readonly string[]): string => t.map((x) => (/\d/.test(x) ? x.replace(/\d+/g, '#') : x)).join(' ');
  for (const side of ['head', 'tail'] as const) {
    for (let k = MAX_EDGE; k >= 1; k--) {
      const counts = new Map<string, number>();
      for (const p of out) { if (p.length < k + 5) continue; const key = keyOf(side === 'head' ? p.slice(0, k) : p.slice(p.length - k)); counts.set(key, (counts.get(key) ?? 0) + 1); }
      let best: string | undefined; for (const [key, c] of counts) if (c > n / 2 && (k >= 2 || key.includes('#')) && key.split(' ').filter((w) => w.includes('#')).length <= 2 && (best === undefined || c > counts.get(best)!)) best = key;
      if (best === undefined) continue;
      for (const p of out) { if (p.length < k + 5) continue; const key = keyOf(side === 'head' ? p.slice(0, k) : p.slice(p.length - k)); if (key === best) { if (side === 'head') p.splice(0, k); else p.splice(p.length - k, k); } }
      break;
    }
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

/** The page (and last page) of every passage. `pages[0]` is page 1. `passages` are the texts of the Word file's passages in document order. */
export function mapPassagesToPages(pages: readonly string[], passages: readonly string[], opts: PageMapOptions = {}): PageMapResult {
  const minCoverage = opts.minCoverage ?? 0.5;
  const pageTokens = stripRepeatedEdges(pages.map((p) => tokenize(joinHyphenation(p))));
  const T: string[] = []; const pageOfT: number[] = [];
  pageTokens.forEach((p, i) => { for (const t of p) { T.push(t); pageOfT.push(i + 1); } });
  const W: string[] = []; const spans: Array<[number, number]> = [];
  for (const p of passages) { const a = W.length; for (const t of tokenize(p)) W.push(t); spans.push([a, W.length]); }
  const mw = W.length && T.length ? alignWords(W, T) : new Int32Array(W.length).fill(-1);

  const res: PassagePage[] = spans.map(([a, b]) => {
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
