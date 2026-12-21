// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Regular expressions written by a user (the `graph.patterns` of a configuration) are never trusted. Two guards, both always on:
 *   1. STATIC: a pattern longer than MAX_PATTERN_CHARS, with a flag other than i / m / s / u, with a back-reference, that does not compile, that matches the empty text, or that REPEATS a group which itself holds a
 *      repeat or an alternative (`(a+)+`, `(a|aa)*`, `(\d+\.)+`: the shapes whose matching time can grow exponentially) is refused, and the reason is reported by `doctor`. The graph is made with the patterns that remain.
 *   2. DYNAMIC: every match of a user pattern runs in a separate V8 context with a time limit per passage (`vm` `timeout`), so a pattern the static check cannot judge (`(?:a?){40}a{40}`) cannot hang `index`:
 *      the passage is skipped, and a pattern that runs out of time on three passages is switched off for the rest of the run and reported.
 *  The built-in patterns are written by us, are linear, and run directly (they never go through the context). */
import vm from 'node:vm';

export const MAX_PATTERN_CHARS = 400;
export const ALLOWED_FLAGS = 'imsu';
/** The time one user pattern may take on one passage (milliseconds). */
export const PATTERN_BUDGET_MS = 40;
/** A pattern that runs out of time on this many passages in one run is switched off for the rest of it. */
export const PATTERN_STRIKES = 3;
/** Text beyond this many characters of one passage is not looked at by a pattern. */
export const MAX_SCAN_CHARS = 20_000;
/** Matches one pattern may return for one passage. */
export const MAX_MATCHES_PER_PASSAGE = 200;

/** `{n}`, `{n,}`, `{n,m}` at `src[i]` (which is `{`): the largest repeat count (Infinity for `{n,}`), and where the quantifier ends; null when it is not a quantifier (a literal brace). */
function braceQuantifier(src: string, i: number): { max: number; end: number } | null {
  const m = /^\{(\d{1,5})(?:(,)(\d{0,5}))?\}/.exec(src.slice(i, i + 16)); if (!m) return null;
  const max = m[2] === undefined ? Number(m[1]) : m[3] === '' ? Infinity : Number(m[3]);
  return { max, end: i + m[0].length };
}

/** The reason a pattern is refused before it is ever run, or null. Pure. */
export function staticProblem(source: string, flags = ''): string | null {
  if (typeof source !== 'string' || !source) return 'the pattern is empty';
  if (source.length > MAX_PATTERN_CHARS) return `the pattern is longer than ${MAX_PATTERN_CHARS} characters`;
  if (typeof flags !== 'string' || [...flags].some((f) => !ALLOWED_FLAGS.includes(f)) || new Set(flags).size !== flags.length) return `flags may only be some of ${[...ALLOWED_FLAGS].join(', ')} (once each)`;
  interface Frame { varQuant: boolean; alt: boolean }
  const stack: Frame[] = [{ varQuant: false, alt: false }]; let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === '\\') {
      const n = source[i + 1];
      if (n === undefined) return 'the pattern ends with a backslash';
      if (/[1-9]/.test(n) || (n === 'k' && source[i + 2] === '<')) return 'back-references are not allowed (they can take exponential time)';
      if ((n === 'p' || n === 'P' || n === 'u' || n === 'x') && source[i + 2] === '{') { const close = source.indexOf('}', i + 3); i = close < 0 ? source.length : close + 1; continue; }
      i += 2; continue;
    }
    if (ch === '[') {   // a character class: skip to its closing bracket
      i++; while (i < source.length && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      i++; continue;
    }
    if (ch === '(') {
      stack.push({ varQuant: false, alt: false }); i++;
      if (source[i] === '?') { const t = source.slice(i, i + 4); i += t.startsWith('?<=') || t.startsWith('?<!') ? 3 : t.startsWith('?<') && !t.startsWith('?<=') && !t.startsWith('?<!') ? source.indexOf('>', i) - i + 1 : 2; }
      continue;
    }
    if (ch === ')') {
      if (stack.length < 2) return 'unbalanced parentheses';
      const f = stack.pop()!; i++;
      let max = 1;
      const q = source[i];
      if (q === '*' || q === '+') max = Infinity; else if (q === '?') max = 1; else if (q === '{') { const b = braceQuantifier(source, i); if (b) max = b.max; }
      if (max > 1 && (f.varQuant || f.alt)) return 'a repeated group holds a repeat or an alternative (nested repeats can take exponential time): rewrite it without nesting';
      const parent = stack[stack.length - 1]!; parent.varQuant ||= f.varQuant || max > 1; parent.alt ||= f.alt;
      continue;
    }
    if (ch === '|') { stack[stack.length - 1]!.alt = true; i++; continue; }
    if (ch === '*' || ch === '+') { stack[stack.length - 1]!.varQuant = true; i++; continue; }
    if (ch === '{') { const b = braceQuantifier(source, i); if (b) { if (b.max > 1) stack[stack.length - 1]!.varQuant = true; i = b.end; continue; } }
    i++;
  }
  if (stack.length !== 1) return 'unbalanced parentheses';
  let rx: RegExp; try { rx = new RegExp(source, flags + 'g'); } catch (e) { return `not a valid regular expression (${String((e as Error).message).replace(/^Invalid regular expression: /, '').slice(0, 120)})`; }
  if (new RegExp(rx.source, rx.flags.replace('g', '')).test('')) return 'the pattern matches the empty text';
  return null;
}

/** One match: where it starts, the whole match, and the first capture group when the pattern has one. */
export interface PatternMatch { index: number; text: string; group?: string }
/** `timeout` = the pattern ran out of time on this passage. */
export type MatchRun = PatternMatch[] | 'timeout';

export interface PatternRunner { run(text: string): MatchRun; /** passages this pattern ran out of time on in this run */ strikes(): number; /** the pattern was switched off (too many strikes) */ off(): boolean }

/** A direct runner for a TRUSTED (built-in) pattern. */
export function directRunner(source: string, flags = ''): PatternRunner {
  const rx = new RegExp(source, flags.includes('g') ? flags : flags + 'g');
  return { run: (text) => collect(rx, text.length > MAX_SCAN_CHARS ? text.slice(0, MAX_SCAN_CHARS) : text), strikes: () => 0, off: () => false };
}
function collect(rx: RegExp, text: string): PatternMatch[] {
  const out: PatternMatch[] = []; rx.lastIndex = 0; let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) { out.push({ index: m.index, text: m[0], ...(m[1] !== undefined ? { group: m[1] } : {}) }); if (out.length >= MAX_MATCHES_PER_PASSAGE) break; if (m[0] === '') rx.lastIndex++; }
  return out;
}

// The script runs INSIDE the context: it builds the regular expression there, so the time limit reaches the matching loop. It only reads three variables and returns plain arrays.
const SCRIPT = new vm.Script(`(function () {
  const rx = new RegExp(__src, __flags); const out = []; let m;
  while ((m = rx.exec(__text)) !== null) { out.push([m.index, m[0], m[1] === undefined ? null : m[1]]); if (out.length >= __max) break; if (m[0] === '') rx.lastIndex++; }
  return out;
})()`, { filename: 'librarian-graph-pattern.js' });

/** A guarded runner for a USER pattern (see the file comment). `budgetMs` is the limit per passage. */
export function guardedRunner(source: string, flags: string, budgetMs: number = PATTERN_BUDGET_MS): PatternRunner {
  const ctx = vm.createContext(Object.create(null) as object, { name: 'librarian-graph', codeGeneration: { strings: false, wasm: false } });
  const c = ctx as Record<string, unknown>; c['__src'] = source; c['__flags'] = flags.includes('g') ? flags : flags + 'g'; c['__max'] = MAX_MATCHES_PER_PASSAGE;
  let strikes = 0;
  return {
    run: (text) => {
      if (strikes >= PATTERN_STRIKES) return 'timeout';
      c['__text'] = text.length > MAX_SCAN_CHARS ? text.slice(0, MAX_SCAN_CHARS) : text;
      try {
        const rows = SCRIPT.runInContext(ctx, { timeout: budgetMs, breakOnSigint: false }) as Array<[number, string, string | null]>;
        return rows.map((r) => ({ index: r[0], text: r[1], ...(r[2] !== null ? { group: r[2] } : {}) }));
      } catch (e) {
        if ((e as { code?: string }).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') { strikes++; return 'timeout'; }
        return [];   // (anything else: this pattern finds nothing in this passage)
      } finally { c['__text'] = ''; }
    },
    strikes: () => strikes, off: () => strikes >= PATTERN_STRIKES,
  };
}
