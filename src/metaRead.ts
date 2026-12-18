// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The header-block READER: label / value pairs out of table cells and text lines, values normalised (dates to YYYY-MM-DD, a revision to an upper-case token, a status and a class through their maps), template text
 *  (placeholders) recognised and NOT reported as a value. Pure functions on strings: no file, no clock, no network. The sources that produce the text (Word header parts, PDF page 1, sidecar files) are in metaSource.ts. */
import { defaultMetadata, keyOf, normLabel, type ResolvedField, type ResolvedMetadata } from './metaConfig.js';
import type { DateOrder, DocumentMeta, MetaBlock, MetaFieldType, MetaSourceName } from './metaTypes.js';

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();

// ---- dates -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const MONTHS = new Map<string, number>([['jan', 1], ['january', 1], ['feb', 2], ['february', 2], ['mar', 3], ['march', 3], ['apr', 4], ['april', 4], ['may', 5], ['jun', 6], ['june', 6], ['jul', 7], ['july', 7], ['aug', 8], ['august', 8], ['sep', 9], ['sept', 9], ['september', 9], ['oct', 10], ['october', 10], ['nov', 11], ['november', 11], ['dec', 12], ['december', 12]]);
const pad = (n: number): string => String(n).padStart(2, '0');
const daysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
function ymd(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1900 || y > 2199 || m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
const year2 = (yy: number): number => (yy <= 69 ? 2000 + yy : 1900 + yy);

/** The first date in `text`: its ISO form, where it starts and how long the text of it is. Numbers only (`03/04/2025`): read in `order` (a date that cannot be read that way but can the other way round, `13/04/2025`, is read the other way); a year first (`2025-03-04`), a compact `20250304` and a written month (`4 Mar 2025`, `March 4, 2025`) are not ambiguous. */
export function findDate(text: string, order: DateOrder = 'mdy'): { iso: string; at: number; len: number } | null {
  const s = text.normalize('NFKC'); const found: Array<{ iso: string; at: number; len: number; rank: number }> = [];
  const add = (m: RegExpMatchArray | RegExpExecArray, iso: string | null, rank: number): void => { if (iso) found.push({ iso, at: m.index ?? 0, len: m[0].length, rank }); };
  for (const m of s.matchAll(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) add(m, ymd(+m[1]!, +m[2]!, +m[3]!), 0);
  for (const m of s.matchAll(/(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)/g)) add(m, ymd(+m[1]!, +m[2]!, +m[3]!), 1);
  for (const m of s.matchAll(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/g)) {
    const a = +m[1]!; const b = +m[2]!; const cs = m[3]!; const c = cs.length === 2 ? year2(+cs) : +cs; let iso: string | null;
    if (order === 'ymd' && cs.length === 2) iso = ymd(year2(a), b, +cs);
    else if (order === 'dmy') iso = ymd(c, b, a) ?? ymd(c, a, b);
    else iso = ymd(c, a, b) ?? ymd(c, b, a);   // mdy (and ymd with the year last): month first, then the other way
    add(m, iso, 2);
  }
  for (const m of s.matchAll(/(?<![A-Za-z])(\d{1,2})(?:st|nd|rd|th)?[\s\-./]*(?:of\s+)?([A-Za-z]{3,9})\.?,?[\s\-./]*(\d{4}|\d{2})(?!\d)/gi)) { const mo = MONTHS.get(m[2]!.toLowerCase()); if (mo) add(m, ymd(m[3]!.length === 2 ? year2(+m[3]!) : +m[3]!, mo, +m[1]!), 3); }
  for (const m of s.matchAll(/(?<![A-Za-z])([A-Za-z]{3,9})\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?[\s\-./]+(\d{4})(?!\d)/gi)) { const mo = MONTHS.get(m[1]!.toLowerCase()); if (mo) add(m, ymd(+m[3]!, mo, +m[2]!), 4); }
  found.sort((x, y) => x.at - y.at || x.rank - y.rank);
  const f = found[0]; return f ? { iso: f.iso, at: f.at, len: f.len } : null;
}
/** A date as YYYY-MM-DD, or null when none can be read from `raw`. */
export function normalizeDate(raw: string, order: DateOrder = 'mdy'): string | null { return findDate(raw, order)?.iso ?? null; }

// ---- revisions -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const REV_TOKEN = '([A-Za-z]{1,2}|[A-Za-z]\\d{1,3}|\\d+(?:\\.\\d+){0,2}[A-Za-z]?)';
const REV = new RegExp(`^\\s*(?:(?:revision|rev)\\b\\.?\\s*(?:level|letter|no\\.?|number|#)?\\s*[:#.\\-]?\\s*)?${REV_TOKEN}(?=$|[\\s(,;\\-–—/])`, 'i');
/** The revision of `raw` as an upper-case letter (A, B ... AA) or number token (2, 02, 2.1, A1): `Rev B`, `Revision: b`, `B (03/04/2025)`, `REV. C - released`. Null when it holds no such token (`Draft`, `Original`). */
export function normalizeRevision(raw: string): string | null { const m = REV.exec(raw.normalize('NFKC')); return m ? m[1]!.toUpperCase() : null; }

// ---- a value ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export type Accepted = { kind: 'ok'; value: string; raw: string; /** `patternMode: 'prefer'`: the text did not match the field's pattern and was kept */ miss?: true } | { kind: 'placeholder' } | { kind: 'rejected'; raw: string };
const MAX_VALUE = 200; const MAX_TITLE = 300;
/** Is this whole value template text that nobody filled in? */
export function isPlaceholder(value: string, type: MetaFieldType, rm: ResolvedMetadata = defaultMetadata()): boolean { const v = collapse(value); return rm.placeholders.some((p) => p.test(v, type)); }

/** One candidate text of a field, read into a value: a placeholder is recognised first, then the field's pattern, then the type (date, revision, status / class map, length). Null when the text is empty. A text that does not match the pattern is `rejected` (the default, `require`), or kept and marked `miss` (`patternMode: 'prefer'`). */
export function acceptValue(field: ResolvedField, text: string, rm: ResolvedMetadata): Accepted | null {
  const raw = collapse(text).replace(/^[\s|;,]+|[\s|;,]+$/g, ''); if (!raw) return null;
  if (isPlaceholder(raw, field.type, rm)) return { kind: 'placeholder' };
  let v = raw; let miss = false;
  if (field.pattern) {
    const m = field.pattern.exec(v);
    if (m) { v = collapse(m[1] ?? m[0]); if (!v) return { kind: 'rejected', raw }; if (isPlaceholder(v, field.type, rm)) return { kind: 'placeholder' }; }
    else if (field.prefer) miss = true;
    else return { kind: 'rejected', raw };
  }
  const flag = miss ? { miss: true as const } : {};
  if (field.type === 'date') { const iso = normalizeDate(v, rm.dateOrder); return iso ? { kind: 'ok', value: iso, raw, ...flag } : { kind: 'rejected', raw }; }
  if (field.type === 'revision') { const r = normalizeRevision(v); return r ? { kind: 'ok', value: r, raw, ...flag } : { kind: 'rejected', raw }; }
  if (v.length > (field.name === 'title' ? MAX_TITLE : MAX_VALUE)) return { kind: 'rejected', raw };
  const mapped = field.name === 'status' ? rm.statusMap.get(keyOf(v)) : field.name === 'class' ? rm.classMap.get(keyOf(v)) : undefined;
  return { kind: 'ok', value: mapped ?? v, raw, ...flag };
}

/** A filter value or a stored value of `field`, brought to the form it is compared in: a date as YYYY-MM-DD, a revision upper case, a status / class through the maps, any other text lower case with its spaces collapsed. Null when it cannot be read. */
export function comparable(field: ResolvedField, value: string, rm: ResolvedMetadata): string | null {
  const t = collapse(value); if (!t) return null;
  if (field.type === 'date') return normalizeDate(t, rm.dateOrder);
  if (field.type === 'revision') return normalizeRevision(t);
  const mapped = field.name === 'status' ? rm.statusMap.get(keyOf(t)) : field.name === 'class' ? rm.classMap.get(keyOf(t)) : undefined;
  return keyOf(mapped ?? t);
}

// ---- reading text ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Plain text as blocks: consecutive lines with a `|` are one table (a leading and trailing pipe and a Markdown separator row are dropped), every other non-empty line is a text line. */
export function textToBlocks(text: string): MetaBlock[] {
  const out: MetaBlock[] = []; let table: string[][] | null = null;
  const close = (): void => { if (table?.length) out.push(table); table = null; };
  for (const line of text.split(/\r?\n/)) {
    if (line.includes('|')) {
      if (/^[\s|:\-]+$/.test(line)) continue;
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()); (table ??= []).push(cells); continue;
    }
    close(); const t = line.trim(); if (t) out.push(t);
  }
  close(); return out;
}

interface Pair { field: string; text: string }
type Unit = { k: 'pairs'; pairs: Pair[]; /** the pairs came from a label that was not followed by a colon (`Rev. C`): the cell may also just be a value */ loose?: true; cell: string } | { k: 'label'; field: string; text: string } | { k: 'text'; text: string } | { k: 'blank' };
const HISTORY_WORDS = new Set(['description', 'change', 'changes', 'change description', 'description of change', 'description of changes', 'reason for change', 'details', 'summary', 'history']);
const MAX_LABEL_CELL = 60; const MAX_LOOSE_LINE = 160;

function fieldOfLabel(text: string, rm: ResolvedMetadata): string | null {
  const t = text.trim(); if (!t || t.length > MAX_LABEL_CELL) return null;
  const n = normLabel(t); if (!n) return null;
  return rm.labelToField.get(n) ?? rm.labelRes.find((x) => x.re.test(t))?.field ?? null;
}

/** `Label: value` pairs in one line of text (several per line are fine: the value runs to the next label). A label with nothing after the colon gives a pair with an empty text. */
function colonPairs(line: string, rm: ResolvedMetadata): Pair[] {
  if (!rm.scan) return []; const re = new RegExp(rm.scan.source, rm.scan.flags); const hits: Array<{ field: string; start: number; end: number }> = [];
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const field = fieldOfLabel(m[0], rm); if (!field) { if (m[0] === '') re.lastIndex++; continue; }
    const after = /^\s*[:：]\s*/.exec(line.slice(m.index + m[0].length)); hits.push({ field, start: m.index, end: m.index + m[0].length + (after ? after[0].length : 0) });
  }
  return hits.map((h, i) => ({ field: h.field, text: collapse(line.slice(h.end, hits[i + 1]?.start ?? line.length)) }));
}

/** A label followed by its value in the same text with no colon (`Revision B Effective Date 03/04/2025`): only at the start of a short line, only when the value after it has the SHAPE of the field (a date, a revision token, or the field's own pattern), and chained to the next label. */
function loosePairs(line: string, rm: ResolvedMetadata): Pair[] {
  if (!rm.head || line.length > MAX_LOOSE_LINE) return [];
  const out: Pair[] = []; let rest = line.trim();
  for (let guard = 0; guard < 12 && rest; guard++) {
    const m = rm.head.exec(rest); if (!m) break;
    const field = fieldOfLabel(m[0], rm); const f = field ? rm.byName.get(field) : undefined; if (!f) break;
    const after = rest.slice(m[0].length).trimStart(); let len = 0; let text = '';
    if (f.type === 'date') { const d = findDate(after, rm.dateOrder); if (!d || d.at > 1) break; len = d.at + d.len; text = after.slice(0, len); }
    else if (f.type === 'revision') { const t = /^\S+/.exec(after); if (!t || !/^(?:[A-Za-z]{1,2}|[A-Za-z]\d{1,3}|\d+(?:\.\d+){0,2}[A-Za-z]?)[,;]?$/.test(t[0])) break; len = t[0].length; text = t[0]; }
    else if (f.pattern) { const p = f.pattern.exec(after); if (!p || p.index > 1) break; len = p.index + p[0].length; text = p[0]; }
    else break;
    out.push({ field: f.name, text }); rest = after.slice(len).trimStart();
  }
  return out;
}

/** One cell (or one line) as what it holds. A cell of several lines is read line by line: a label with nothing after it takes the next line as its value (`Approved:` / `J. Smith`). */
function analyseCell(cell: string, rm: ResolvedMetadata): Unit {
  const lines = cell.split(/\r?\n/).map(collapse).filter(Boolean); if (!lines.length) return { k: 'blank' };
  if (lines.length > 1) { const whole = fieldOfLabel(lines.join(' '), rm); if (whole && !colonPairs(lines.join(' '), rm).length) return { k: 'label', field: whole, text: lines.join(' ') }; }   // a label that wraps in a narrow cell (`Effective` / `Date`) is one label
  const pairs: Pair[] = []; let label: string | null = null; let labelText = ''; let looseOnly = false; const texts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!; const cp = colonPairs(line, rm);
    if (cp.length) {
      for (let j = 0; j < cp.length; j++) {
        const p = cp[j]!;
        if (!p.text && j === cp.length - 1) { const next = lines[i + 1]; if (next !== undefined && !colonPairs(next, rm).length && !fieldOfLabel(next, rm)) { pairs.push({ field: p.field, text: next }); i++; } else { label = p.field; labelText = line; } }
        else pairs.push(p);
      }
      continue;
    }
    const bare = fieldOfLabel(line, rm);
    if (bare) {
      const next = lines[i + 1]; if (next !== undefined && !colonPairs(next, rm).length && !fieldOfLabel(next, rm)) { pairs.push({ field: bare, text: next }); i++; } else if (lines.length === 1) { label = bare; labelText = line; } else pairs.push({ field: bare, text: '' });
      continue;
    }
    const loose = loosePairs(line, rm); if (loose.length) { pairs.push(...loose); looseOnly = true; continue; }
    texts.push(line);
  }
  if (pairs.length) { if (label) pairs.push({ field: label, text: '' }); return { k: 'pairs', pairs, cell: lines.join(' '), ...(looseOnly && lines.length === 1 ? { loose: true as const } : {}) }; }
  if (label) return { k: 'label', field: label, text: labelText };
  return { k: 'text', text: texts.join(' ') };
}

/** The candidates of one group of rows (a table, or a run of text lines): horizontal pairs (`label | value`, also four columns), then a row of labels over a row of values, then a lone label over its value. A value that is spelled like a label (`Status | Effective`) is a value when nothing follows it that it could be the label of. */
function groupCandidates(rows: string[][], rm: ResolvedMetadata, out: Pair[], seen: { labels: number }): void {
  const units = rows.map((r) => r.map((c) => analyseCell(c, rm))); const present = (r: Unit[] | undefined): Unit[] => (r ?? []).filter((u) => u.k !== 'blank');
  const isString = (field: string): boolean => (rm.byName.get(field)?.type ?? 'string') === 'string';
  for (let ri = 0; ri < rows.length; ri++) {
    const row = units[ri]!; const cells = rows[ri]!; const next = units[ri + 1];
    if (!row.some((u) => u.k === 'pairs' || u.k === 'label')) continue;
    if (cells.some((c) => HISTORY_WORDS.has(normLabel(c)))) continue;   // a revision-history table (Rev | Date | Description | Author): its first row is not this document's header
    const mine = present(row); const labelRow = mine.length >= 2 && mine.every((u) => u.k === 'label') && present(next).some((u) => u.k === 'text');   // labels over values: no label of this row is a value of another
    const unresolved: Array<{ field: string; col: number }> = [];
    for (let c = 0; c < row.length; c++) {
      const u = row[c]!;
      if (u.k === 'pairs') { for (const p of u.pairs) { seen.labels++; if (p.text) out.push(p); else unresolved.push({ field: p.field, col: c }); } continue; }
      if (u.k !== 'label') continue;
      seen.labels++;
      let j = c + 1; while (j < row.length && row[j]!.k === 'blank') j++;
      const v = row[j];
      if (v && v.k === 'text') { out.push({ field: u.field, text: v.text }); c = j; }
      else if (v && v.k === 'pairs' && v.loose) { out.push({ field: u.field, text: v.cell }); c = j; }   // (`Revision | Rev. C`: the second cell is a value that happens to start with a label)
      else if (v && v.k === 'label' && !labelRow && isString(u.field)) {
        let k = j + 1; while (k < row.length && row[k]!.k === 'blank') k++;
        if (row[k]?.k !== 'text') { out.push({ field: u.field, text: v.text }); c = j; } else unresolved.push({ field: u.field, col: c });
      } else unresolved.push({ field: u.field, col: c });
    }
    if (unresolved.length >= 2 && next) { for (const u of unresolved) { const v = next[u.col]; if (v && v.k === 'text') out.push({ field: u.field, text: v.text }); } }
    else if (unresolved.length === 1 && mine.length === 1 && present(next).length === 1) {
      const v = present(next)[0]!; const after = present(units[ri + 2]);
      if (v.k === 'text') out.push({ field: unresolved[0]!.field, text: v.text });
      else if (v.k === 'label' && isString(unresolved[0]!.field) && after[0]?.k !== 'text') out.push({ field: unresolved[0]!.field, text: v.text });
    }
  }
}

/** What reading one source gave: accepted values (with the text as written), the fields whose only text was a placeholder, the fields whose text could not be read, and whether any label was seen at all. */
export interface SourceRead { fields: Map<string, { value: string; raw: string; miss?: true }>; placeholders: string[]; rejected: Map<string, string>; found: boolean }

function finish(cands: Pair[], labels: number, rm: ResolvedMetadata): SourceRead {
  const by = new Map<string, string[]>(); for (const c of cands) (by.get(c.field) ?? by.set(c.field, []).get(c.field)!).push(c.text);
  const fields = new Map<string, { value: string; raw: string; miss?: true }>(); const placeholders: string[] = []; const rejected = new Map<string, string>();
  for (const f of rm.fields) {
    const texts = by.get(f.name); if (!texts) continue; let ph = false; let rej: string | undefined;
    for (const t of texts) {
      const a = acceptValue(f, t, rm); if (!a) continue;
      if (a.kind === 'ok') { fields.set(f.name, { value: a.value, raw: a.raw, ...(a.miss ? { miss: true as const } : {}) }); ph = false; rej = undefined; break; }
      if (a.kind === 'placeholder') ph = true; else rej ??= a.raw;
    }
    if (!fields.has(f.name)) { if (ph) placeholders.push(f.name); else if (rej) rejected.set(f.name, rej); }
  }
  return { fields, placeholders, rejected, found: labels > 0 };
}

const REV_SHAPE = /^(?:[A-Za-z]{1,2}|[A-Za-z]\d{1,3}|\d+(?:\.\d+){0,2}[A-Za-z]?)[,;]?$/;
/** Where the text of an unlabelled first cell ends: the index of the first label in `text` that is really a label (it has a colon, or nothing after it where a date or revision belongs, or it is followed by a value of its own shape); -1 when none. */
function labelBoundary(text: string, rm: ResolvedMetadata): number {
  if (!rm.bare) return -1; const re = new RegExp(rm.bare.source, rm.bare.flags);
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === '') { re.lastIndex++; continue; }
    const field = fieldOfLabel(m[0], rm); const f = field ? rm.byName.get(field) : undefined; if (!f) continue;
    const after = text.slice(m.index + m[0].length); const t = after.trimStart();
    if (/^[:：]/.test(t)) return m.index;
    if (f.type === 'string') { if (f.pattern) { const p = f.pattern.exec(t); if (p && p.index <= 1) return m.index; } continue; }   // (a word that is also a label, `Approved Supplier List`, stays in a title unless it has a colon)
    if (!t) return m.index;   // a date or revision label at the very end: its value is in the next cell
    if (f.type === 'date') { const d = findDate(t, rm.dateOrder); if (d && d.at <= 1) return m.index; }
    else { const x = /^\S+/.exec(t); if (x && REV_SHAPE.test(x[0])) return m.index; }
  }
  return -1;
}
/** The first non-empty cell (or line) of a list of blocks, and the next non-empty cell of the same row (a Word header that puts the id and the title in two cells, or in two tab stops of one line). */
function firstCell(blocks: readonly MetaBlock[]): { cell: string; next?: string } | null {
  for (const b of blocks) {
    if (typeof b === 'string') { if (b.trim()) return { cell: b }; continue; }
    for (const row of b) for (let i = 0; i < row.length; i++) if (row[i]!.trim()) { const n = row.slice(i + 1).find((c) => c.trim()); return { cell: row[i]!, ...(n !== undefined ? { next: n } : {}) }; }
  }
  return null;
}
const unglueCache = new WeakMap<ResolvedMetadata, RegExp | null>();
/** The pattern that finds a known label GLUED to the text before it (`Quality ManualEffective 9/1/2026`: two runs or cells joined with no separator): a label that starts with a capital right after a lower-case letter, a digit or a closing bracket, and that is a label for what follows it (a colon, a number, a single letter). */
function glueRe(rm: ResolvedMetadata): RegExp | null {
  if (unglueCache.has(rm)) return unglueCache.get(rm)!;
  const ci = (c: string): string => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const labels = [...rm.labelToField.keys()].filter((l) => l.length >= 3 && /^[a-z]/.test(l)).sort((a, b) => b.length - a.length);
  // only the first letter of the first word must be a capital: that is what shows the text before it ended
  const alt = labels.map((l) => { const w = l.split(' ').map((x, i) => (i === 0 ? x[0]!.toUpperCase() + [...x.slice(1)].map(ci).join('') : [...x].map(ci).join(''))); return w.join('\\s+'); });
  const re = alt.length ? new RegExp(`(?<=[a-z0-9)\\]])(${alt.join('|')})(?=\\s*[:：]|\\.?\\s+\\d|\\.?\\s+[A-Z]\\.?(?:\\s|$))`, 'g') : null;
  unglueCache.set(rm, re); return re;
}
/** `Quality ManualEffective 9/1/2026` as `Quality Manual Effective 9/1/2026`: a space where a known label is glued to the text before it. */
export function unglue(text: string, rm: ResolvedMetadata): string { const re = glueRe(rm); return re ? text.replace(re, ' $1') : text; }
const ungluedBlocks = (blocks: readonly MetaBlock[], rm: ResolvedMetadata): MetaBlock[] => blocks.map((b) => (typeof b === 'string' ? unglue(b, rm) : b.map((row) => row.map((c) => unglue(c, rm)))));
/** An id that looks like one (0.6.6, page 1 of a PDF): a letter, a digit AND a hyphen (`QPP-083-1-F1`), or at least 5 characters with both letters and digits (`SOP0831`). Digits only (`1`, `0831`), a short token (`A1`) and a size (`10x20`) are not. */
export function isStructuredId(id: string): boolean {
  const L = /[A-Za-z]/.test(id), D = /\d/.test(id); if (!L || !D || /^\d+[xX×]\d+$/.test(id)) return false;
  return /-/.test(id) ? id.replace(/-/g, '').length >= 3 : id.length >= 5;
}
/** The doc_id pattern as a search for the id ANYWHERE in a text (first match in reading order), on word edges: not glued to a letter, a digit or a dash before it, ending where a word does. A match of digits and punctuation only (what a broad pattern such as `[0-9]{1,4}`
 *  finds in `Plotter 1:1 scale` or `Section 2.3`) is taken when it is the ENTIRE text of the cell, or a whole standalone token (spaces, brackets, bars or commas on both sides), never when it is joined to other characters (`1:1`, `2.3`, `3/4`, `A1`). */
function findIdIn(f: ResolvedField, text: string, structured = false): string | undefined {
  const re = new RegExp('(?<![A-Za-z0-9-])(?:' + f.pattern!.source + ')(?=$|[\\s:|,;)])', f.pattern!.flags.replace(/[gy]/g, '') + 'g'); const whole = text.trim();
  for (const m of text.matchAll(re)) {
    const hit = m[0].trim(); const at = m.index ?? 0; const id = collapse(m[1] ?? m[0]);
    if (!id) continue;
    if (structured) { if (isStructuredId(id)) return id; continue; }   // (page 1 of a PDF: only an id that looks like one: no digits-only match, no short token)
    if (/[A-Za-z]/.test(hit)) return id;   // an id with letters in it (QPP-083-1): word edges are enough
    if (hit === whole) return id;   // a number that is the whole cell
    const before = at === 0 ? '' : text[at - 1]!; const after = text[at + m[0].length] ?? '';
    if ((before === '' || /[\s(|,;]/.test(before)) && (after === '' || /[\s)|,;]/.test(after)) && !/[:/.]/.test(m[0])) return id;   // a standalone number
  }
  return undefined;
}
/** `unlabelled: 'first-cell'`: the first cell of the block reads `<ID> <title> ...`. The id is picked from its START with the doc_id pattern; the title is what follows it up to the first label. Where the id is not at the start, the same pattern is looked for (0.6.3) anywhere in that
 *  cell, and (0.6.4) in the cells of the FIRST TABLE of the block in reading order (the id alone in the last cell of a row, or the second run of a cell); an id found in another cell leaves the first cell as the title when it is plain text. A value a label already gave is kept. */
function applyUnlabelled(blocks: readonly MetaBlock[], rm: ResolvedMetadata, r: SourceRead, anywhere: boolean, pdfPage1 = false): void {
  const u = rm.unlabelled; if (!u) return; const first = firstCell(blocks); if (!first) return; const cell = first.cell;
  const lines = cell.split(/\r?\n/).map(collapse).filter(Boolean); const line = lines[0]; if (!line) return;
  const raw = line.length > 200 ? line.slice(0, 200) : line; const idField = rm.byName.get('doc_id'); let idText: string | undefined; let rest = line; let mid: string | undefined; let elsewhere: string | undefined; let pdfTitle: string | undefined;
  if (idField?.pattern) {
    const m = new RegExp('^\\s*(?:' + idField.pattern.source + ')', idField.pattern.flags.replace(/[gy]/g, '')).exec(line);
    if (m && /^(?:$|[\s:|])/.test(line.slice(m[0].length))) { idText = collapse(m[1] ?? m[0]); rest = line.slice(m[0].length); }   // (the id ends where a word does: `QPP-075` of `QPP-075-1` is the pattern being too narrow, not an id)
    else if (u.id) {
      const any = anywhere ? findIdIn(idField, collapse(cell.replace(/\r?\n/g, ' '))) : undefined; if (any) mid = any;   // in the MIDDLE of the first cell (`Issued by: QA QPP-083-1-F1 Revision: A`): no title is taken from such a cell
      else if (pdfPage1 && !r.fields.has(idField.name) && !r.placeholders.includes(idField.name)) {
        // 0.6.6, page 1 of a PDF: a STRUCTURED id (see isStructuredId) in the first 8 non-empty lines, first match in reading order; its title is the nearest line of plain text (no label, no page count) BEFORE it, and only when none stands before it the nearest one after it, within those lines
        const rows = ((blocks.find((b): b is string[][] => typeof b !== 'string') ?? []) as string[][]).filter((row) => row.some((c) => c.trim())).slice(0, 8);
        let at = -1; scan2: for (let i = 0; i < rows.length; i++) for (const c of rows[i]!) { const x = findIdIn(idField, collapse(c.replace(/\r?\n/g, ' ')), true); if (x) { elsewhere = x; at = i; break scan2; } }
        if (at >= 0) {
          const text = (row: string[]): string | undefined => { for (const c of row) { const t = collapse(c.replace(/\r?\n/g, ' ')); if (t && !t.includes(elsewhere!) && !/^(?:pg|page)\b/i.test(t) && !/\b\d+\s+of\s+\d+\b/i.test(t) && labelBoundary(t, rm) < 0 && !colonPairs(t, rm).length && !/[:：]\s*\S/.test(t) && analyseCell(t, rm).k === 'text' && /\p{L}{2}/u.test(t)) return t; } return undefined; };
          for (let d = 1; d <= at && pdfTitle === undefined; d++) pdfTitle = text(rows[at - d]!);   // (before the id first: a title is above the id, a line below it is body text)
          for (let d = 1; at + d < rows.length && pdfTitle === undefined; d++) pdfTitle = text(rows[at + d]!);
        }
      }
      else {
        const table = blocks.find((b): b is string[][] => typeof b !== 'string');   // in another cell of the first table, first match in reading order
        scan: for (const row of anywhere ? table ?? [] : []) for (const c of row) { const x = findIdIn(idField, collapse(c.replace(/\r?\n/g, ' '))); if (x) { elsewhere = x; break scan; } }
      }
    }
  }
  const set = (f: ResolvedField, text: string | undefined): void => {
    if (text === undefined || r.fields.has(f.name)) return; const a = acceptValue({ ...f, pattern: undefined as never }, text, rm); if (!a) return;
    if (a.kind === 'ok') { r.fields.set(f.name, { value: a.value, raw }); r.rejected.delete(f.name); const i = r.placeholders.indexOf(f.name); if (i >= 0) r.placeholders.splice(i, 1); r.found = true; }
    else if (a.kind === 'placeholder' && !r.placeholders.includes(f.name)) { r.placeholders.push(f.name); r.found = true; }
  };
  if (u.id) set(u.id, mid ?? elsewhere ?? idText);
  if (u.title) {
    if (mid !== undefined) return;
    if (pdfTitle !== undefined) { set(u.title, pdfTitle); return; }
    if (u.id && idText === undefined) {
      if (elsewhere === undefined) return;   // (an id was expected first and the block has none: it is not the "<ID> <title>" cell)
      if (analyseCell(cell, rm).k === 'text') { const t = lines[0]!; const b = labelBoundary(t, rm); set(u.title, (b >= 0 ? t.slice(0, b) : t).replace(/[\s:|\-–—,;]+$/, '')); }   // (the id is in a later cell: the first cell that holds text, a logo cell being empty, is the title)
      return;
    }
    let t = rest.replace(/^[\s:|\-–—]+/, ''); if (!t && lines[1] && labelBoundary(lines[1], rm) !== 0) t = lines[1];
    if (!t && first.next) { const nl = collapse(first.next.split(/\r?\n/).find((x) => x.trim()) ?? ''); const b0 = nl ? labelBoundary(nl, rm) : 0; const nx = analyseCell(first.next, rm); if (nl && (b0 > 0 || (b0 < 0 && nx.k === 'text'))) t = nl; /* the title is the next cell of the row (the id and the title in two cells, or two tab stops) */ }
    const b = labelBoundary(t, rm); if (b >= 0) t = t.slice(0, b);
    set(u.title, t.replace(/[\s:|\-–—,;]+$/, ''));
  }
}

/** `Rev. C` / `Rev 2` in a header with no `Revision:` label: the revision of a block that wrote the label without a colon in the middle of a line that has no `Label:` in it (`Controlled copy Rev 2.1 Pg. 1 of 3`) or in a cell of its own. Only a single letter or a number counts (`Rev. Draft` is not a revision). */
const IMPLICIT_REV = /(?<![A-Za-z0-9])(?:Rev|REV|rev)\.?\s+([A-Za-z]|\d{1,3}(?:\.\d{1,2})?)(?=$|[\s,;|)])/;
function applyImplicitRevision(blocks: readonly MetaBlock[], rm: ResolvedMetadata, r: SourceRead): void {
  const f = rm.byName.get('revision'); if (!f || r.fields.has('revision') || r.placeholders.includes('revision') || r.rejected.has('revision')) return;
  const texts = blocks.flatMap((b) => (typeof b === 'string' ? [b] : b.flatMap((row) => row)));
  for (const t of texts) for (const line of t.split(/\r?\n/)) {
    if (colonPairs(line, rm).length) continue;   // (a line with a `Label:` is the value of that label: `Supersedes: QMS-100 Rev A` is not this document's revision)
    const m = IMPLICIT_REV.exec(line); if (!m) continue; const a = acceptValue(f, m[1]!, rm); if (!a || a.kind !== 'ok') continue;
    r.fields.set('revision', { value: a.value, raw: collapse(m[0]) }); r.found = true; return;
  }
}

/** Read blocks (text lines and tables) into fields. Without `rm` the built-in settings are used. */
export function readBlocks(blocks0: readonly MetaBlock[], rm: ResolvedMetadata = defaultMetadata(), o: { implicitRevision?: boolean; /** look for the id anywhere in the first cell and in the cells of the first table (only the header of a Word file: never page 1 of a PDF or the beginning of a body) */ anywhere?: boolean; /** page 1 of a PDF: only a structured id is looked for, in the first 8 lines */ pdfPage1?: boolean } = {}): SourceRead {
  const blocks = ungluedBlocks(blocks0, rm); const cands: Pair[] = []; const seen = { labels: 0 }; let lines: string[][] = [];
  const flush = (): void => { if (lines.length) groupCandidates(lines, rm, cands, seen); lines = []; };
  for (const b of blocks) { if (typeof b === 'string') { lines.push([b]); continue; } flush(); groupCandidates(b, rm, cands, seen); }
  flush(); const r = finish(cands, seen.labels, rm); applyUnlabelled(blocks, rm, r, o.anywhere === true, o.pdfPage1 === true); if (o.implicitRevision) applyImplicitRevision(blocks, rm, r); return r;
}

/** Does this read say anything about effective_date (a value, template text, or text that could not be read)? Then the header HAS a label for it. */
const sawEffective = (r: SourceRead): boolean => r.fields.has('effective_date') || r.placeholders.includes('effective_date') || r.rejected.has('effective_date');
/** Forms write `Date:` where a controlled document writes `Effective Date:`: when a block has no label of effective_date at all, it is read again with `Date` as one. Only effective_date is taken from the second reading. */
function addDateFallback(rm: ResolvedMetadata, reads: SourceRead[], again: (rm2: ResolvedMetadata, i: number) => SourceRead): void {
  const fb = rm.dateFallback; if (!fb || reads.some(sawEffective)) return;
  for (let i = 0; i < reads.length; i++) {
    const r2 = again(fb, i); const v = r2.fields.get('effective_date'); const base = reads[i]!;
    if (v) base.fields.set('effective_date', v); else if (r2.placeholders.includes('effective_date')) base.placeholders.push('effective_date'); else if (r2.rejected.has('effective_date')) base.rejected.set('effective_date', r2.rejected.get('effective_date')!); else continue;
    base.found = true; return;
  }
}

/** What `readHeaderBlock` returns: the values as plain data. `fields` holds only values that are really there (a placeholder is NOT one); `raw` the text as written for a value that reading changed, or for a field whose text could not be read (then it is not in `fields`). `patternMiss` only with `patternMode: 'prefer'`. */
export interface HeaderRead { fields: Record<string, string>; raw: Record<string, string>; placeholders: string[]; found: boolean; patternMiss?: string[] }

/** THE READER. `input` is the text of a header block (lines; a line with `|` is a table row) or structured blocks (a string is a line, an array a table of rows of cells). Finds `Label: value` and `label | value` pairs (two columns, four columns, a row of labels over a row of values,
 *  merged and multi-line cells), writes the values in their normal form and sets template text aside. `rm` = the settings (default: the built-in labels, placeholders and maps, `mdy` dates). */
export function readHeaderBlock(input: string | readonly MetaBlock[], rm: ResolvedMetadata = defaultMetadata()): HeaderRead {
  const blocks = typeof input === 'string' ? textToBlocks(input) : input; const r = readBlocks(blocks, rm, { implicitRevision: true, anywhere: true }); addDateFallback(rm, [r], (rm2) => readBlocks(blocks, rm2));
  const fields: Record<string, string> = {}; const raw: Record<string, string> = {}; const miss: string[] = [];
  for (const f of rm.fields) { const v = r.fields.get(f.name); if (v) { fields[f.name] = v.value; if (v.raw !== v.value) raw[f.name] = v.raw; if (v.miss) miss.push(f.name); } else { const x = r.rejected.get(f.name); if (x) raw[f.name] = x; } }
  return { fields, raw, placeholders: [...r.placeholders], found: r.found, ...(miss.length ? { patternMiss: miss } : {}) };
}

/** A sidecar object read as a source: the keys that name a field (exact name, case-insensitive), the values as text or number, through the same rules as a header. */
export function readSidecar(obj: Record<string, unknown>, rm: ResolvedMetadata): SourceRead {
  const fields = new Map<string, { value: string; raw: string; miss?: true }>(); const placeholders: string[] = []; const rejected = new Map<string, string>(); let found = false;
  const byLower = new Map(rm.fields.map((f) => [f.name.toLowerCase(), f] as const));
  for (const f of rm.fields) {
    const key = Object.keys(obj).find((k) => byLower.get(k.toLowerCase()) === f); if (key === undefined) continue; const v = obj[key];
    if (typeof v !== 'string' && typeof v !== 'number') continue; found = true;
    const a = acceptValue(f, String(v), rm); if (!a) continue;
    if (a.kind === 'ok') fields.set(f.name, { value: a.value, raw: a.raw, ...(a.miss ? { miss: true as const } : {}) }); else if (a.kind === 'placeholder') placeholders.push(f.name); else rejected.set(f.name, a.raw);
  }
  return { fields, placeholders, rejected, found };
}

/** The values that stand for "nobody changed the template": a revision that is one of these, while the doc_id is a placeholder, is not a real revision. */
const TEMPLATE_REVISIONS: ReadonlySet<string> = new Set(['0', '00', '1', '01', 'A']);

/** The metadata of one document from its sources, in the order of `rm.sources`: for each field the first source with a value wins; a field whose every text was a placeholder is listed in `placeholders` and not set. `found` = at least one label or sidecar field was seen.
 *  Also: `patternMiss` (a value kept although it did not match its pattern, `patternMode: 'prefer'`), `blank_template` (doc_id and every date field are placeholders or absent, and at least one placeholder was seen) and `revisionIsDefault` (the revision is a template default and the doc_id a placeholder). */
export function interpretSources(rm: ResolvedMetadata, parts: { sidecar?: Record<string, unknown> | undefined; header?: readonly MetaBlock[] | undefined; page1?: readonly MetaBlock[] | undefined; /** `page1` is page 1 of a PDF (its text as rows of cells) */ page1Pdf?: boolean | undefined }): { meta: DocumentMeta; found: boolean } {
  const reads = new Map<MetaSourceName, SourceRead>();
  for (const s of rm.sources) {
    if (s === 'sidecar') { if (parts.sidecar) reads.set(s, readSidecar(parts.sidecar, rm)); }
    else { const b = parts[s]; if (b && b.length) reads.set(s, readBlocks(b, rm, s === 'header' ? { implicitRevision: true, anywhere: true } : parts.page1Pdf ? { pdfPage1: true } : {})); }
  }
  if (rm.dateFallback) {   // (a source that is not a header or first page, the sidecar, has no `Date` label to find: it reads as nothing)
    const keys = [...reads.keys()]; addDateFallback(rm, [...reads.values()], (rm2, i) => { const k = keys[i]!; return k === 'sidecar' ? { fields: new Map(), placeholders: [], rejected: new Map(), found: false } : readBlocks(parts[k]!, rm2); });
  }
  const meta: Record<string, unknown> = {}; const provenance: Record<string, MetaSourceName> = {}; const raw: Record<string, string> = {}; const placeholders: string[] = []; const patternMiss: string[] = []; let found = false;
  for (const r of reads.values()) found ||= r.found;
  for (const f of rm.fields) {
    let done = false;
    for (const s of rm.sources) { const v = reads.get(s)?.fields.get(f.name); if (v) { meta[f.name] = v.value; provenance[f.name] = s; if (v.raw !== v.value) raw[f.name] = v.raw; if (v.miss) patternMiss.push(f.name); done = true; break; } }
    if (done) continue;
    if ([...reads.values()].some((r) => r.placeholders.includes(f.name))) { placeholders.push(f.name); continue; }
    for (const r of reads.values()) { const x = r.rejected.get(f.name); if (x) { raw[f.name] = x; break; } }
  }
  const dateFields = rm.fields.filter((f) => f.type === 'date').map((f) => f.name);
  const blank = placeholders.length > 0 && meta['doc_id'] === undefined && dateFields.every((n) => meta[n] === undefined);
  const defaultRevision = typeof meta['revision'] === 'string' && TEMPLATE_REVISIONS.has(meta['revision']) && placeholders.includes('doc_id');
  return { meta: { ...meta, provenance, placeholders, ...(Object.keys(raw).length ? { raw } : {}), ...(patternMiss.length ? { patternMiss } : {}), ...(blank ? { blank_template: true as const } : {}), ...(defaultRevision ? { revisionIsDefault: true as const } : {}) } as DocumentMeta, found: found || Object.keys(provenance).length > 0 };
}

/** Does this stored metadata show that any header block (or sidecar field) was found? */
export const metaFound = (m: DocumentMeta): boolean => Object.keys(m.provenance).length > 0 || m.placeholders.length > 0 || (m.raw !== undefined && Object.keys(m.raw).length > 0);
