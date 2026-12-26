// COPIED from packages/redact/src/scan.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** `scan`: the pattern rules, the declared columns and the policy's labels over one text. It returns places and rule names, never values. */
import { defaultPolicy, type Label, type Policy } from './policy.js';
import { openedLists } from './lists.js';
import { after, cardHeaders, patternSpans, type Span } from './rules.js';
import { declaredCells, declaredRows, headerClass, normalizeHeader } from './structure.js';
import { headingLabel, keyLabel, loneValue, notAValue } from './rules.js';
import type { Finding, ScanContext } from './types.js';

const list = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const lower = (v: string | string[] | undefined): string[] => list(v).map((x) => x.trim().toLowerCase());
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Do the label's scope keys hold here? A label that also names columns or words applies to a document whose department or class is not known (it cannot be ruled out). */
function inScope(label: Label, c: ScanContext): boolean {
  const m = label.match; const content = m.column !== undefined || m.words !== undefined;
  if (m.library !== undefined && !lower(m.library).includes((c.library ?? '').toLowerCase())) return false;
  if (m.folder !== undefined) {
    const folder = (c.folder ?? (c.path ? c.path.replace(/\\/g, '/').split('/').slice(0, -1).join('/') : '')).replace(/\\/g, '/').toLowerCase();
    if (!lower(m.folder).some((f) => { const want = f.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''); return folder === want || folder.startsWith(want + '/'); })) return false;
  }
  if (m.heading !== undefined) { const have = (c.headings ?? []).map(normalizeHeader); if (!list(m.heading).map(normalizeHeader).some((h) => have.includes(h))) return false; }
  for (const [key, value] of [['department', c.department], ['documentClass', c.documentClass]] as const) {
    const want = m[key]; if (want === undefined) continue;
    if (value === undefined ? !content : !lower(want).includes(value.trim().toLowerCase())) return false;
  }
  return true;
}

type Column = { class: Finding['class']; kind: string; rule: string; label?: string; fromProject?: true };
const addColumn = (columns: Map<string, Column[]>, header: string, d: Column): void => { const h = normalizeHeader(header); columns.set(h, [...(columns.get(h) ?? []), d]); };
/** A text with what stood above it put back, and where a place in that longer text stands in the text itself (a place in what was added becomes the place where it was added). The labels (the innermost heading that labels, then
 *  what was carried) are written as HEADING lines, so only what can be a value is taken under them ("Overview" is not), and stand after the text's own heading lines; a carried table header stands directly before the first row. */
function withAbove(context: ScanContext, text: string): { text: string; place: (at: number) => number } | undefined {
  // (the nearest heading that labels; a heading that is only ABOUT secrets gives way to one above it that is the label)
  let heading = ''; let about = '';
  for (let i = (context.headings?.length ?? 0) - 1; i >= 0 && !heading; i--) { const tier = headingLabel(context.headings![i]!); if (tier === 'listed') about = '## Secrets overview'; else if (tier) heading = tier === 'sure' ? (keyLabel(context.headings![i]!) ? '## API keys' : '## Passwords') : tier === 'code' ? '## Door codes' : '## Certificates'; }
  // (a password heading above a heading of keys covers it, as it does in the file)
  if (heading === '## API keys' && context.headings!.some((h) => headingLabel(h) === 'sure' && !keyLabel(h))) heading = '## Passwords';
  heading ||= about;
  // (a carried header of a delimited block is marked with U+0001; it stands in front of the passage's first line, a Markdown header in front of its first row)
  const carried = context.above?.split('\n') ?? []; const isRow = (l: string): boolean => l.startsWith('|') || l.startsWith('\u0001');
  const rows = carried.filter(isRow).map((l) => (l.startsWith('\u0001') ? l.slice(1) : l)).join('\n'); const delimited = carried.some((l) => l.startsWith('\u0001'));
  const labels = [...(heading ? [heading] : []), ...carried.filter((l) => !isRow(l))].join('\n');
  const row = rows && !delimited ? /(?:^|\n)[ \t]*\|/.exec(text) : null;
  if (!labels && !row && !delimited) return undefined;
  const own = labels || delimited ? /^(?:[ \t]*(?:#{1,6}[ \t][^\n]*)?\n)*/.exec(text)![0].length : 0; const front = labels ? labels.length + 1 : 0;
  const at = delimited ? own : row ? Math.max(own, row.index + (row[0].startsWith('\n') ? 1 : 0)) : text.length; const middle = row || delimited ? rows.length + 1 : 0;
  const full = text.slice(0, own) + (labels ? `${labels}\n` : '') + text.slice(own, at) + (row || delimited ? `${rows}\n` : '') + text.slice(at);
  return { text: full, place: (p) => { if (p <= own) return p; const q = p - front; return q <= own ? own : q <= at ? q : q <= at + middle ? at : q - middle; } };
}
const HEAD_ALONE = /^(?:\*{0,2})(?:(?:admin|user|root|login|default|new|wi-?fi|network|panel|hmi) )?(?:password|passwd|passphrase|passcode|passwort|kennwort)s?(?:\*{0,2}):?$/i;
const PLACEHOLDER = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;

export interface ScanOptions { policy?: Policy }

/** `context.above` of a passage cut from a file holds this mark, then what 0.14.0 put above the same passage, when the two differ (guard.ts reads that one as 0.14.0 did). */
export const AS_RELEASED = '\u0003';

/** Every finding in a text, by position. A placeholder a mask left behind is never found again. */
export function scan(text: string, context: ScanContext = {}, options: ScanOptions = {}): Finding[] {
  const policy = options.policy ?? defaultPolicy();
  const labels = policy.labels.filter((l) => inScope(l, context));
  // WHAT STOOD ABOVE is read with the text: the heading that labels everything under it, a lead-in or a table header the passage was cut from. Only what is found IN the text is kept, at its place in the text.
  const mark = context.above?.indexOf(AS_RELEASED) ?? -1; if (mark >= 0) context = { ...context, above: context.above!.slice(0, mark) };
  const whole = text; const above = context.column === undefined ? withAbove(context, text) : undefined; if (above) text = above.text;
  // an unbroken card number stands under a card column (structure), next to a card word, or it is not taken for one (rules.ts)
  const table = /[|,;\t]/.test(text); const cardHeader = (h: string): boolean => cardHeaders().has(h);
  const cardCells = table && /\d{4}/.test(text) ? [...declaredCells(text, cardHeader), ...declaredRows(text, cardHeader)].sort((a, b) => a.start - b.start) : [];
  const cardStarts = cardCells.map((c) => c.start);
  const oneCardCell = context.column !== undefined && cardHeader(normalizeHeader(context.column));
  const found: Array<Span & { label?: string; fromProject?: true }> = [...patternSpans(text, policy.allow, (start, end) => { if (oneCardCell) return true; const c = cardCells[after(cardStarts, start) - 1]; return !!c && end <= c.end; })];

  // the lists no rule above opens: under a bare label line or a lead-in, and in a column under a password cell (lists.ts). They only add
  if (context.column === undefined) for (const s of openedLists(text)) found.push(s);

  // declared columns: the built-in headers and those of the labels in scope (only where the text can hold a table or a delimited block, or is one named cell)
  if (table || context.column !== undefined) {
    const columns = new Map<string, Column[]>();
    for (const l of labels) for (const header of list(l.match.column)) addColumn(columns, header, { class: l.class, kind: l.name, rule: 'structure.column', label: l.name, ...(l.fromProject ? { fromProject: true as const } : {}) });
    const wanted = (h: string): boolean => columns.has(h) || !!headerClass(h);
    const declared = (h: string): Column[] => { const own = headerClass(h); return [...(own ? [own] : []), ...(columns.get(h) ?? [])]; };
    // (a column or a row found by the grammar of its header: what stands there must be able to be a value; a policy's own column is taken as declared)
    if (table) for (const cell of [...declaredCells(text, wanted), ...declaredRows(text, wanted)]) for (const d of declared(cell.header)) {
      if (d.class === 'secret' && d.label === undefined && notAValue(text.slice(cell.start, cell.end), cell.header)) continue;
      found.push({ ...d, start: cell.start, end: cell.end });
    }
    if (context.column !== undefined && text.length) for (const d of declared(normalizeHeader(context.column))) found.push({ ...d, start: 0, end: text.length });
  }

  if (above) { for (let i = found.length - 1; i >= 0; i--) { const f = found[i]!; const start = above.place(f.start); const end = above.place(f.end); if (end <= start) found.splice(i, 1); else found[i] = { ...f, start, end }; } text = whole; }

  // a passage under a heading that is only a secret's head word ("## Password"): the value alone on its first line
  const under = context.headings?.[context.headings.length - 1];
  if (under && HEAD_ALONE.test(under)) { const span = loneValue(text, 0); if (span) found.push({ class: 'secret', kind: 'password', rule: 'secret.labelled', start: span[0], end: span[1] }); }

  // labels: words inside their scope, or the whole text when the label names no column and no words
  for (const l of labels) {
    const extra = { class: l.class, kind: l.name, label: l.name, ...(l.fromProject ? { fromProject: true as const } : {}) };
    for (const word of list(l.match.words)) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(word.trim()).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu');
      for (let m = re.exec(text); m; m = re.exec(text)) found.push({ ...extra, rule: 'policy.words', start: m.index, end: m.index + m[0].length });
    }
    if (l.match.column === undefined && l.match.words === undefined && l.match.tableColumn === undefined && text.length) found.push({ ...extra, rule: 'policy.label', start: 0, end: text.length });
  }

  const taken: Array<[number, number]> = [];
  if (text.includes('[')) for (let m = new RegExp(PLACEHOLDER.source, 'g'), x = m.exec(text); x; x = m.exec(text)) taken.push([x.index, x.index + x[0].length]);
  const phrases = new Set((policy.allow.phrases ?? []).map((p) => p.toLowerCase()));
  const takenStarts = taken.map(([a]) => a);   // (the placeholders do not overlap: the last one that starts before a finding ends is the one that can meet it)
  const meets = (f: { start: number; end: number }): boolean => { const t = taken[after(takenStarts, f.end - 1) - 1]; return !!t && f.start < t[1]; };
  const kept = found.filter((f) => f.end > f.start && !meets(f)
    && !(f.class === 'personal' && phrases.has(text.slice(f.start, f.end).toLowerCase())));
  if (context.librarySensitive === true && text.length) kept.push({ class: 'sensitive', kind: 'library', rule: 'library.sensitive', start: 0, end: text.length });
  return kept.sort((a, b) => a.start - b.start || b.end - a.end);
}
