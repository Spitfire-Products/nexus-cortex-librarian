// COPIED from packages/redact/src/site.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** SITE RULES: what a deployment adds in its policy. Three closed forms, never a regular expression from the file: label words that open a value on the line, literal values, a simple character template.
 *  They only ADD masks. Every walk here is linear in the text (templates: the text times the number and length of the templates, both bounded). */
import { after } from './rules.js';
import { normalizeHeader } from './structure.js';
import type { DataClass } from './types.js';

export interface SiteRule {
  id: string; title: string; class?: DataClass; kind?: string;
  /** exactly one of the three */ labels?: string[]; values?: string[]; template?: string;
  by: string; at: string;
}
export interface DisabledDefault { rule: string; by: string; at: string }
export interface SiteSpan { class: DataClass; kind: string; rule: string; start: number; end: number }

/** Over one of these a policy is not valid: it is never read slowly. */
export const SITE_LIMITS = { rules: 200, words: 1000, wordLength: 100, templates: 20, templateLength: 32 } as const;

const CLASSES_: readonly string[] = ['secret', 'personal', 'sensitive'];
const KEYS = ['id', 'title', 'class', 'kind', 'labels', 'values', 'template', 'by', 'at'];
const RESERVED = ['listed', 'contents_page', 'access-code', 'pin'];
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const KIND = /^[a-z][a-z0-9 -]{0,30}$/;
const EDGE = /^[\p{L}\p{N}](?:.*[\p{L}\p{N}])?$/u;
const line = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most && v.trim().length > 0 && !/[\r\n\u2028\u2029]/.test(v);

/** Why ONE candidate rule cannot be used; undefined = it can. The sentence names the field and never a value. */
export function siteRuleProblem(rule: unknown): string | undefined {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return 'a rule must be an object';
  const r = rule as Record<string, unknown>;
  if (Object.keys(r).some((k) => !KEYS.includes(k))) return `a rule has a field that is not part of the schema (allowed: ${KEYS.join(', ')})`;
  if (typeof r['id'] !== 'string' || !ID.test(r['id'])) return 'id must be 1 to 64 of a-z, 0-9, ".", "_", "-", beginning with a letter or digit';
  if (!line(r['title'], 120)) return 'title must be one line of 1 to 120 characters';
  if (r['class'] !== undefined && !CLASSES_.includes(r['class'] as string)) return `class must be one of ${CLASSES_.join(', ')}`;
  const kind = r['kind'];
  if (kind !== undefined && (typeof kind !== 'string' || !KIND.test(kind) || RESERVED.includes(kind) || kind in {})) return `kind must be 1 to 31 of a-z, 0-9, space or "-", and none of ${RESERVED.join(', ')}`;
  if (!line(r['by'], 500)) return 'by is required (who added the rule)';
  if (!line(r['at'], 500)) return 'at is required (when the rule was added)';
  const given = ['labels', 'values', 'template'].filter((k) => r[k] !== undefined);
  if (given.length !== 1) return 'a rule needs exactly one of labels, values, template';
  if (given[0] === 'template') {
    const t = r['template'];
    if (!line(t, SITE_LIMITS.templateLength) || t.length < 3 || t !== t.trim() || !/[9AX]/.test(t)) return `template must be one line of 3 to ${SITE_LIMITS.templateLength} characters with at least one of 9 (a digit), A (a letter), X (either), no space at its ends`;
    return undefined;
  }
  const list = r[given[0]!]; const labels = given[0] === 'labels';
  if (!Array.isArray(list) || !list.length) return `${given[0]} must be a list with at least one entry`;
  if (list.length > SITE_LIMITS.words) return `${given[0]} has more than ${SITE_LIMITS.words} entries`;
  for (const w of list as unknown[]) {
    if (!line(w, SITE_LIMITS.wordLength) || w !== w.trim()) return `every entry of ${given[0]} must be one line of at most ${SITE_LIMITS.wordLength} characters with no space at its ends`;
    if (labels ? !(w.length >= 2 && EDGE.test(w)) : !(w.length >= 3 && /[\p{L}\p{N}]/u.test(w))) return labels ? 'a label word has at least 2 characters and begins and ends with a letter or digit' : 'a value has at least 3 characters and holds a letter or digit';
  }
  return undefined;
}

/** The problems of a `site_rules` list, each naming a field; empty = it can be used. */
export function siteRulesProblems(list: unknown): string[] {
  if (!Array.isArray(list)) return ['site_rules must be a list'];
  if (list.length > SITE_LIMITS.rules) return [`site_rules has more than ${SITE_LIMITS.rules} rules`];
  const out: string[] = []; const ids = new Set<string>(); let words = 0; let templates = 0;
  for (const [i, r] of (list as unknown[]).entries()) {
    const problem = siteRuleProblem(r);
    if (problem) { out.push(`site_rules[${i}]: ${problem}`); if (out.length >= 3) break; continue; }
    const rule = r as SiteRule;
    if (ids.has(rule.id)) out.push(`site_rules[${i}].id is used twice`);
    ids.add(rule.id); words += (rule.labels?.length ?? 0) + (rule.values?.length ?? 0); if (rule.template !== undefined) templates++;
    if (words > SITE_LIMITS.words) break;
  }
  if (words > SITE_LIMITS.words) out.push(`site_rules holds more than ${SITE_LIMITS.words} label words and values together`);
  if (templates > SITE_LIMITS.templates) out.push(`site_rules holds more than ${SITE_LIMITS.templates} templates`);
  return out;
}

/** The same length, place by place: upper case as lower case, a tab or a no-break space as a space. */
const fold = (t: string): string => t.replace(/[\t\u00a0]/g, ' ').replace(/[\p{Lu}\p{Lt}]/gu, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; });

// ---- many words at once, in one walk of the text (Aho-Corasick) --------------------------------------------------------------------------------------------------------------------------------
interface Node { next: Map<number, Node>; fail?: Node; /** the word that ends here */ end?: { length: number; rule: number }; /** the next shorter word that ends here too */ shorter?: Node }
function automaton(words: ReadonlyArray<{ word: string; rule: number }>): Node {
  const root: Node = { next: new Map() };
  for (const { word, rule } of words) {
    let at = root;
    for (let i = 0; i < word.length; i++) { const c = word.charCodeAt(i); let n = at.next.get(c); if (!n) at.next.set(c, (n = { next: new Map() })); at = n; }
    at.end ??= { length: word.length, rule };
  }
  const queue: Node[] = [];
  for (const n of root.next.values()) { n.fail = root; queue.push(n); }
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q]!;
    for (const [c, n] of at.next) {
      let f = at.fail!; while (f !== root && !f.next.has(c)) f = f.fail!;
      n.fail = f.next.get(c) ?? root; const short = n.fail.end ? n.fail : n.fail.shorter; if (short) n.shorter = short; queue.push(n);
    }
  }
  return root;
}
/** At every place where words end: the node of the longest of them. */
function walk(root: Node, text: string, found: (node: Node, to: number) => void): void {
  let at = root;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    while (at !== root && !at.next.has(c)) at = at.fail!;
    at = at.next.get(c) ?? root;
    const hit = at.end ? at : at.shorter; if (hit) found(hit, i + 1);
  }
}

interface Compiled { labels?: Node; values?: Node; headers: Map<string, number>; templates: Array<{ t: string; rule: number }> }
const compiled = new WeakMap<readonly SiteRule[], Compiled>();
function compile(rules: readonly SiteRule[]): Compiled {
  let c = compiled.get(rules); if (c) return c;
  const labels: Array<{ word: string; rule: number }> = []; const values: Array<{ word: string; rule: number }> = []; const headers = new Map<string, number>(); const templates: Compiled['templates'] = [];
  rules.forEach((r, i) => {
    for (const w of r.labels ?? []) { labels.push({ word: fold(w), rule: i }); const h = normalizeHeader(w); if (!headers.has(h)) headers.set(h, i); }
    for (const w of r.values ?? []) values.push({ word: fold(w), rule: i });
    if (r.template !== undefined) templates.push({ t: r.template, rule: i });
  });
  c = { ...(labels.length ? { labels: automaton(labels) } : {}), ...(values.length ? { values: automaton(values) } : {}), headers, templates };
  compiled.set(rules, c); return c;
}

const DIGIT = 1; const LETTER = 2;
const PLACEHOLDER = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;
const CLOSING = ' \t\u00a0*_`"\'”’)]';

/** Every place the site rules take in a text. `column` = the text is one cell under this header: a label word that IS the header takes the whole cell. */
export function siteSpans(text: string, rules: readonly SiteRule[], column?: string): SiteSpan[] {
  if (!text || !rules.length) return [];
  const c = compile(rules); const out: SiteSpan[] = [];
  const span = (i: number, start: number, end: number): SiteSpan => ({ class: rules[i]!.class ?? 'secret', kind: rules[i]!.kind ?? 'site', rule: `site.${rules[i]!.id}`, start, end });
  if (column !== undefined) { const i = c.headers.get(normalizeHeader(column)); if (i !== undefined) out.push(span(i, 0, text.length)); }
  const folded = c.labels || c.values || c.templates.length ? fold(text) : '';

  if (c.labels) {
    // LABEL WORDS: the word (no letter or digit before it), marks, ":" or "=", and then the rest of the line (of a table row: the rest of the cell)
    let done = 0; let lineStart = 0; let lineEnd = -1; let row = false;   // (the line in hand is found once, however many words stand on it)
    walk(c.labels, folded, (node, to) => {
      if (to <= done) return;
      let hit: Node | undefined = node;
      while (hit) { const from = to - hit.end!.length; if (from === 0 || !/[\p{L}\p{N}]/u.test(text[from - 1]!)) break; hit = hit.shorter; }
      if (!hit) return;
      let j = to; while (j < text.length && CLOSING.includes(text[j]!)) j++;
      if (text[j] !== ':' && text[j] !== '=' && text[j] !== '\uff1a') return;
      j++;
      let marks = j; while (marks < text.length && '*_`'.includes(text[marks]!)) marks++;
      if (marks === text.length || /\s/.test(text[marks]!)) j = marks;   // (the closing marks of "**Label:** value")
      while (j < text.length && text[j] !== '\n' && /\s/.test(text[j]!)) j++;
      if (to > lineEnd) {
        lineStart = text.lastIndexOf('\n', to - 1) + 1; lineEnd = text.indexOf('\n', to); if (lineEnd < 0) lineEnd = text.length;
        let head = lineStart; while (head < lineEnd && (text[head] === ' ' || text[head] === '\t')) head++; row = text[head] === '|';
      }
      let stop = lineEnd; if (row) for (let k = j; k < lineEnd; k++) if (text[k] === '|') { stop = k; break; }
      let end = stop; while (end > j && /\s/.test(text[end - 1]!)) end--;
      if (end > j) { out.push(span(hit.end!.rule, j, end)); done = end; }
    });
  }

  if (c.values) {
    // LITERAL VALUES: wherever their characters stand. Places that touch or overlap, under one class and kind, are one
    const taken: SiteSpan[] = [];
    walk(c.values, folded, (node, to) => {
      const s = span(node.end!.rule, to - node.end!.length, to);
      for (let last = taken[taken.length - 1]; last && last.end >= s.start && last.class === s.class && last.kind === s.kind; last = taken[taken.length - 1]) { s.start = Math.min(s.start, last.start); s.rule = last.rule; taken.pop(); }
      taken.push(s);
    });
    for (const s of taken) out.push(s);
  }

  if (c.templates.length) {
    const kind = new Uint8Array(text.length + 1);
    for (const re of [[/\p{Nd}/gu, DIGIT], [/\p{L}/gu, LETTER]] as const) for (const m of text.matchAll(re[0])) kind.fill(re[1], m.index, m.index + m[0].length);
    // a match stands alone: no letter or digit directly before or after it. ONE place for all the matches that touch one another (many templates, or one that matches everywhere, make no more places than the text has)
    const all = c.templates.map(({ t, rule }) => ({ t, low: fold(t), rule })); const rank = (s: SiteSpan): number => (s.class === 'secret' ? 3 : s.class === 'personal' ? 2 : 1);
    let last: SiteSpan | undefined;
    for (let s = 0; s < text.length; s++) {
      if (s > 0 && kind[s - 1]) continue;
      for (const { t, low, rule } of all) {
        if (s + t.length > text.length) continue;
        let i = 0;
        for (; i < t.length; i++) { const want = t[i]!; const have = kind[s + i]!; if (want === '9' ? have !== DIGIT : want === 'A' ? have !== LETTER : want === 'X' ? !have : folded[s + i] !== low[i]) break; }
        if (i !== t.length || kind[s + t.length]) continue;
        const found = span(rule, s, s + t.length);
        if (!last || s >= last.end) out.push((last = found));
        else { const end = Math.max(last.end, found.end); if (rank(found) > rank(last)) Object.assign(last, found, { start: last.start }); last.end = end; }
      }
    }
  }

  // what lies wholly inside a placeholder of an earlier mask is left as it is
  if (out.length && text.includes('[')) {
    const marks = [...text.matchAll(PLACEHOLDER)].map((m) => [m.index, m.index + m[0].length] as const); const starts = marks.map((m) => m[0]);
    if (marks.length) return out.filter((s) => { const m = marks[after(starts, s.start) - 1]; return !(m && s.end <= m[1]); });
  }
  return out;
}
