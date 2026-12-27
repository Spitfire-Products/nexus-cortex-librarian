// COPIED from packages/redact/src/openers.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** WHICH LEAD-IN OPENED A LIST, AND A NAMED PERSON'S CLEARANCE OF IT. The engine does not guess where a list of passwords ends. It reports which line made the lines below it read as a list, and a person who has looked may
 *  clear a line of running text that only reads like the start of one. What exists only because of a lead-in is found by reading the text once more with that line's label words taken out: what is masked then is masked
 *  by something else and stays. */
import { headingLabel, leadInLine, leadLabel, setextDepth } from './rules.js';
import type { Finding } from './types.js';
import { cellsOfLine } from './rules.js';
import { columnLabel, fillers, hasVerb, LEADS_IN, listOpener } from './lists.js';

export type OpenerKind = 'label' | 'heading' | 'sentence';
/** A lead-in that opened a list: its line number in the text given, what it is, and on how many lines something is masked because of it. `id` belongs to this line of THIS text: it is made from the line, its number and a
 *  digest of the whole text (with what stood above it), so a text that differs by one character has other ids. */
export interface Opener { id: string; line: number; kind: OpenerKind; masks: number }
export interface Clearance { opener: string; by: string }
export interface Cleared { opener: string; by: string; /** lines on which a mask was not applied */ lifted: number; applied: boolean;
  /** why not: `not_reported` (this call reports no such opener: the text changed, or it is another text), `not_a_sentence`, `withheld`, `policy_not_usable` */ reason?: 'not_reported' | 'not_a_sentence' | 'withheld' | 'policy_not_usable' }
export interface Span { f: Finding }

const WORD = /pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot[ _-]de[ _-]passe|clave|secret|token|credentials?|(?<![a-z])(?:keys?|codes?|pins?|combinations?|combo)(?![a-z])/gi;
const VERB_END = /(?:(?<![\p{L}])(?:is|are|was|were|be|to|now|follows|below)|[ \t][-–—]|…|\.\.\.)[ \t]*[*_"'”’)\]]*$/iu;
/** A line that goes on past its label word as a sentence does: it ends in a WORD that asks for more. */
const GOES_ON = /(?<![\p{L}])(?:is|are|was|were|be|to|now|follows|below)[ \t]*[*_"'”’)\]]*$/iu;
/** A finished sentence: four words or more, then its full stop, and something after it ("Ver. 2", "Unit No. 4" and "Contact Bob." are none). */
const FINISHED = /(?:[^\s.!?]+[ \t]+){3}[^\s.!?]+[.!?]["'”’)\]*_]{0,3}[ \t]/;
const COLON_END = /[:=][ \t]*[*_"'”’)\]]*$/;
const MARK = /^[ \t]{0,12}(?:(?:[-*+]|>|\d{1,3}[.)])[ \t]{1,4})?/;
const HEADING = /^[ \t]{0,3}#{1,6}[ \t]+(.*)$/;
/** A line that ENDS with its label word (a number, a note in brackets and marks aside). */
const ENDS_WITH_LABEL = /(?<![\p{L}])(?:pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot[ _-]de[ _-]passe|clave|secrets?|tokens?|credentials?|keys?|codes?|pins?|combinations?|combo|log-?ins?)$/iu;
/** ONLY A LABEL: the line ends with its label word and no verb of the closed list stands before it ("Panels of hall no. 2 passwords"). Such a line is no sentence, whatever stands in front, and cannot be cleared. */
const onlyALabel = (t: string): boolean => {
  const open = t.replace(/\([^()]{0,200}\)/g, ' ');
  let end = open.length; while (end > 0 && /[\s\d*_`"'”’)\]>.:;,!?…|#–—-]/u.test(open[end - 1]!)) end--;   // (walked from the end: no pattern is retried along a long run of marks)
  const core = open.slice(0, end);
  const word = ENDS_WITH_LABEL.exec(core); return !!word && !hasVerb(core.slice(0, word.index));
};
/** "Here are the passwords": a short line with a verb that ends in the word. */
const onlyHere = (t: string): boolean => /^(?:here|these|below) (?:are|is) /i.test(t.replace(/[*_`]/g, ''));
/** The word a line of logins opens with is none of the label words above: taken out only for a line these rules add. */
const LOGIN_WORD = /log-?ins?/gi;
/** At most this many lines of a kind are read one at a time, to say exactly what each one holds; the others are given what stands below them. */
const ONE_BY_ONE = 12;

interface Candidate { id: string; index: number; kind: OpenerKind; /** it holds no label word but a word for logins */ login?: true }
/** SHA-256 (no `node:` import: this module runs in a browser and in a Worker too). The input is JSON, so that every code unit counts. */
const ROUND = /* @__PURE__ */ (() => { const out: number[] = []; for (let n = 2; out.length < 64; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; } if (prime) out.push((Math.cbrt(n) % 1) * 2 ** 32 >>> 0); } return out; })();
const START = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text); const blocks = ((bytes.length + 8) >> 6) + 1; const data = new DataView(new ArrayBuffer(blocks * 64));
  new Uint8Array(data.buffer).set(bytes); data.setUint8(bytes.length, 0x80); data.setUint32(blocks * 64 - 8, Math.floor(bytes.length / 0x20000000)); data.setUint32(blocks * 64 - 4, (bytes.length * 8) >>> 0);
  const h = [...START]; const w = new Int32Array(64); const turn = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
  for (let block = 0; block < blocks; block++) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? data.getInt32(block * 64 + i * 4) : (w[i - 16]! + (turn(w[i - 15]!, 7) ^ turn(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3)) + w[i - 7]! + (turn(w[i - 2]!, 17) ^ turn(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10))) | 0;
    let [a, b, c, d, e, f, g, k] = h as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const one = (k + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + ROUND[i]! + w[i]!) | 0; const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + one) | 0; d = c; c = b; b = a; a = (one + two) | 0;
    }
    [a, b, c, d, e, f, g, k].forEach((x, i) => { h[i] = (h[i]! + x) | 0; });
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

/** The lines that may open a list. A line too many changes nothing (taking its words out then takes no mask away); a line too few is not reported and cannot be cleared. */
function candidates(lines: readonly string[], digest: string): Candidate[] {
  const out: Candidate[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/\r$/, ''); if (line.length > 2000) continue;
    // a line that opens a list by the rules of lists.ts, and a cell that opens its column: reported like every other (a column, and a label, cannot be cleared)
    const list = listOpener(line); const column = line.trimStart().startsWith('|') && (() => { const cells = cellsOfLine(line); return cells.some((c) => columnLabel(c.text) !== undefined); })();
    WORD.lastIndex = 0; let word = WORD.exec(line); let login: true | undefined;
    if (!word) { if (!list && !column) continue; LOGIN_WORD.lastIndex = 0; word = LOGIN_WORD.exec(line); if (!word) continue; login = true; }
    const t = line.trim(); const heading = HEADING.exec(line); const under = !heading && setextDepth(line, lines[i + 1] ?? '') > 0;
    let kind: OpenerKind;
    if (heading || under) { if (headingLabel(heading ? heading[1]! : t) === undefined) continue; kind = 'heading'; }
    else {
      const words = t.replace(MARK, '').split(/\s+/).length;
      if (!(list || column || COLON_END.test(t) || VERB_END.test(t) || words <= 4 || (leadInLine(t) && leadLabel(t) !== undefined))) continue;
      // a sentence: no colon after the label word, and running text that is no part of the label: the line goes on as a sentence does ("... the password is"), with running text before the label word ("Password is" and
      // "The admin password is" are labels), or a finished sentence stands before the label word. A line that is only the label is a label however long it is, bold or not
      const before = line.slice(0, word.index).replace(MARK, '');
      const running = /[.!?]["'”’)\]*_]{0,3}[ \t]/.test(before) || (before.match(/(?:^|[ \t])["'“‘(\[*_]{0,3}[\p{L}\p{N}]/gu)?.length ?? 0) >= 4;
      kind = !/[:=]/.test(line.slice(word.index)) && ((running && GOES_ON.test(t)) || FINISHED.test(before)) ? 'sentence' : 'label';
      // only from 'sentence' to 'label' (the safe direction), and for the sentences these rules add, which no other rule reads
      if (kind === 'sentence' && onlyALabel(t)) kind = 'label';
      if (list?.sentence && !leadInLine(t) && !/[:=]/.test(line.slice(word.index)) && (LEADS_IN.test(t.replace(/[*_`]/g, '')) || onlyHere(t))) kind = 'sentence';
      // A SENTENCE HOLDS A VERB of the closed list: "… passwords as follows" behind an abbreviation is a label and cannot be cleared
      if (column || (kind === 'sentence' && !hasVerb(t))) kind = 'label';
    }
    out.push({ id: `op-${sha256(JSON.stringify([digest, i + 1, line])).slice(0, 24)}`, index: i, kind, ...(login ? { login } : {}) });
  }
  return out;
}

/** `above` = what stood above the text in its document, when the call was given it. */
export function readOpeners<X extends Span>(text: string, acted: readonly X[], again: (other: string) => readonly X[], clearances: readonly Clearance[] = [], above?: string): { acted: X[]; openers: Opener[]; cleared: Cleared[];
  /** for each line (from 0) on which something is masked because of a lead-in: that lead-in */ byLine: Map<number, { line: number; kind: OpenerKind }> } {
  const lines = text.split('\n'); const starts: number[] = []; let at = 0; for (const l of lines) { starts.push(at); at += l.length + 1; }
  const lineOf = (p: number): number => { let lo = 0; let hi = starts.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid]! <= p) lo = mid + 1; else hi = mid; } return lo - 1; };
  const all = acted.some((x) => x.f.class === 'secret') ? candidates(lines, sha256(JSON.stringify([above ?? null, text]))) : [];
  /** the text with the label words of these lines taken out (same length, same lines) */
  const without = (these: readonly Candidate[]): string => { const copy = [...lines]; const q = (w: string): string => 'q'.repeat(w.length); for (const c of these) { const line = copy[c.index]!.replace(WORD, q); copy[c.index] = c.login ? line.replace(LOGIN_WORD, q) : line; } return copy.join('\n'); };
  /** the lines on which a mask of this reading is no longer there when those lines open nothing */
  const gone = (these: readonly Candidate[]): Set<number> => {
    const other = again(without(these)); const own = new Set(these.map((c) => c.index)); const out = new Set<number>();
    const covered = new Uint8Array(text.length); for (const { f } of other) covered.fill(1, f.start, f.end);
    for (const { f } of acted) { if (f.class !== 'secret') continue; for (let p = f.start; p < f.end; p++) if (!covered[p] && !/\s/.test(text[p]!)) { const n = lineOf(p); if (!own.has(n)) out.add(n); break; } }
    return out;
  };

  const openers: Opener[] = []; const byLine = new Map<number, { line: number; kind: OpenerKind }>(); const lead = (c: Candidate): { line: number; kind: OpenerKind } => ({ line: c.index + 1, kind: c.kind });
  if (all.length) {
    const any = gone(all);
    if (any.size) {
      const count = new Map<Candidate, number>(); const given = new Set<number>(); const sentences = all.filter((c) => c.kind === 'sentence');
      if (sentences.length <= ONE_BY_ONE) for (const c of sentences) { const own = all.length === 1 ? any : gone([c]); if (own.size) { count.set(c, own.size); for (const n of own) { given.add(n); byLine.set(n, lead(c)); } } }
      for (const n of any) { if (given.has(n)) continue; let lo = 0; let hi = all.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (all[mid]!.index < n) lo = mid + 1; else hi = mid; } const c = all[lo - 1]; if (c) { count.set(c, (count.get(c) ?? 0) + 1); byLine.set(n, lead(c)); } }
      for (const c of all) { const masks = count.get(c); if (masks) openers.push({ id: c.id, line: c.index + 1, kind: c.kind, masks }); }
    }
  }

  // THE CLEARANCE: only of an opener THIS call reports, so of this very text, and only of a sentence. Never the opener's line, and never the line DIRECTLY after it: the first one that is neither blank nor a filler
  const named = new Set(clearances.map((c) => c.opener)); const reported = new Set(openers.map((o) => o.id)); const chosen = all.filter((c) => c.kind === 'sentence' && reported.has(c.id) && named.has(c.id));
  const cleared: Cleared[] = clearances.map((c) => {
    const reason = !reported.has(c.opener) ? ('not_reported' as const) : chosen.some((x) => x.id === c.opener) ? undefined : ('not_a_sentence' as const);
    return { opener: c.opener, by: c.by, lifted: 0, applied: reason === undefined, ...(reason ? { reason } : {}) };
  });
  if (!chosen.length) return { acted: [...acted], openers, cleared, byLine };
  const rest = again(without(chosen));
  // HELD, BY POSITION: the lead-in and every line down to the first one that holds something (a blank line has nothing; a filler has no value), that line included, whether or not anything on it is masked. A value
  // written directly after the sentence keeps its mask; where the sentence simply goes on there is nothing to protect. No content is guessed
  const kept = new Set<number>(); let from = lines.length; const filler = fillers(lines);
  for (const c of chosen) {
    from = Math.min(from, c.index + 1);
    let n = c.index + 1; while (n < lines.length && filler(n)) n++;
    for (let i = c.index; i <= n; i++) kept.add(i);
  }
  const out: X[] = []; const lifted = new Set<number>();
  for (const x of acted) {
    const first = lineOf(x.f.start); const last = lineOf(Math.max(x.f.start, x.f.end - 1));
    let held = x.f.class !== 'secret' || first < from; for (let n = first; n <= last && !held; n++) held = kept.has(n);
    if (held) { out.push(x); continue; }
    // what something else still masks of it stays
    let stays = 0;
    for (const y of rest) { const start = Math.max(x.f.start, y.f.start); const end = Math.min(x.f.end, y.f.end); if (end > start) { out.push({ ...y, f: { ...y.f, start, end } }); stays += end - start; } }
    if (stays < x.f.end - x.f.start) lifted.add(first);
  }
  for (const n of lifted) { const by = [...chosen].reverse().find((c) => c.index < n) ?? chosen[0]!; cleared.find((c) => c.opener === by.id)!.lifted++; }
  return { acted: out.sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end), openers, cleared, byLine };
}
