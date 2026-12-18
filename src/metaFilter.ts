// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The metadata FILTER of a search and of `documents()`: `filter.meta = { revision: 'B', status: ['effective', 'in_review'], effective_date: { from: '2025-01-01' } }`. A value is compared after the same normalisation the stored value went through (a date as YYYY-MM-DD, a revision upper case, a status / class through the
 *  library's maps, other text lower case with its spaces collapsed): exact match, nothing partial. All fields given must match; a list is "any of". A document with no value for a field never matches a filter on it. */
import { LibrarianError } from './errors.js';
import type { ResolvedMetadata } from './metaConfig.js';
import { comparable } from './metaRead.js';
import type { DocumentMeta, MetaFilter } from './metaTypes.js';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const validIso = (s: string): boolean => { const m = ISO.exec(s); if (!m) return false; const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)); return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!; };
const bad = (m: string): LibrarianError => new LibrarianError('invalid_argument', m);
/** The flag `meta.blank_template` (true only for a blank template): `filter.meta.blank_template` is `true` or `false`. */
export const BLANK_TEMPLATE = 'blank_template';

/** A filter as a caller gave it, checked: only `known` field names (a range only for `dateFields`), every value a text, a non-empty list of texts or a `{ from, to }` range of YYYY-MM-DD dates. Returns a copy. `known` = the fields of the libraries this call may see. */
export function validateMetaFilter(raw: unknown, known: readonly string[], where = 'filter.meta', dateFields?: readonly string[]): MetaFilter {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw bad(`${where} must be an object that maps a metadata field to the value it must have.`);
  const out: MetaFilter = {};
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
    if (name === BLANK_TEMPLATE && known.length) {   // (not a field of the header but a flag of the reading: `true` = only blank templates, `false` = none; `'true'` / `'false'` from a flag of the CLI)
      const b = typeof v === 'boolean' ? v : typeof v === 'string' && /^(?:true|false)$/i.test(v.trim()) ? v.trim().toLowerCase() === 'true' : undefined;
      if (b === undefined) throw bad(`${where}.${name} must be true or false.`); out[name] = b; continue;
    }
    if (!known.includes(name)) throw bad(`${where}: unknown metadata field "${name.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 60)}". Known: ${known.length ? known.join(', ') : '(none: no library has a metadata block)'}.`);
    if (typeof v === 'string') { if (!v.trim()) throw bad(`${where}.${name} must not be empty.`); out[name] = v; }
    else if (Array.isArray(v)) {
      if (!v.length) throw bad(`${where}.${name} is an empty list: leave the field out to not filter on it.`);
      if (v.some((x) => typeof x !== 'string' || !x.trim())) throw bad(`${where}.${name} must be a list of non-empty texts.`); out[name] = [...(v as string[])];
    } else if (typeof v === 'object' && v !== null) {
      if (dateFields && !dateFields.includes(name)) throw bad(`${where}.${name}: a { from, to } range is for date fields (${dateFields.join(', ') || 'none here'}).`);
      const r = v as Record<string, unknown>; const range: { from?: string; to?: string } = {};
      for (const k of Object.keys(r)) if (k !== 'from' && k !== 'to') throw bad(`${where}.${name}: a range has only "from" and "to".`);
      for (const k of ['from', 'to'] as const) if (r[k] !== undefined) { if (typeof r[k] !== 'string' || !validIso(r[k] as string)) throw bad(`${where}.${name}.${k} must be a date written YYYY-MM-DD.`); range[k] = r[k] as string; }
      if (range.from === undefined && range.to === undefined) throw bad(`${where}.${name}: give "from", "to" or both.`);
      if (range.from !== undefined && range.to !== undefined && range.from > range.to) throw bad(`${where}.${name}: "from" is after "to".`);
      out[name] = range;
    } else throw bad(`${where}.${name} must be a text, a list of texts or a { from, to } range of dates.`);
  }
  return out;
}

/** Is `name` a date field in these settings? (A range filter is only for those.) */
export function isRangeField(rm: ResolvedMetadata, name: string): boolean { return rm.byName.get(name)?.type === 'date'; }

/** The test of one library: does this stored metadata satisfy the filter? A library that does not read one of the fields can match nothing. */
export function compileMetaFilter(filter: MetaFilter, rm: ResolvedMetadata): (m: DocumentMeta | undefined) => boolean {
  type Rule = { name: string; any?: Set<string>; from?: string; to?: string; flag?: boolean };
  const rules: Rule[] = [];
  for (const [name, v] of Object.entries(filter)) {
    if (name === BLANK_TEMPLATE && typeof v === 'boolean') { rules.push({ name, flag: v }); continue; }
    const f = rm.byName.get(name); if (!f) return () => false;
    if (typeof v === 'string' || Array.isArray(v)) {
      const set = new Set<string>(); for (const x of (typeof v === 'string' ? [v] : (v as readonly string[]))) { const c = comparable(f, x, rm); if (c !== null) set.add(c); }
      rules.push({ name, any: set });
    } else { if (f.type !== 'date' || typeof v === 'boolean') return () => false; const r = v as { from?: string; to?: string }; rules.push({ name, ...(r.from !== undefined ? { from: r.from } : {}), ...(r.to !== undefined ? { to: r.to } : {}) }); }
  }
  return (m) => {
    if (!m) return false;
    for (const r of rules) {
      if (r.flag !== undefined) { if ((m[r.name] === true) !== r.flag) return false; continue; }
      const raw = m[r.name]; if (typeof raw !== 'string') return false;
      if (r.any) { const f = rm.byName.get(r.name)!; const c = comparable(f, raw, rm); if (c === null || !r.any.has(c)) return false; }
      else { if (r.from !== undefined && raw < r.from) return false; if (r.to !== undefined && raw > r.to) return false; }
    }
    return true;
  };
}

/** `key=value` flags of the CLI (`--meta revision=B --meta status=effective,in_review --meta effective_date=2025-01-01..2025-06-30`) as a filter: a comma separates alternatives, `from..to` is a range (either end may be empty). Throws an Error with a plain message. */
export function parseMetaFlags(flags: readonly string[]): MetaFilter {
  const out: MetaFilter = {};
  for (const f of flags) {
    const i = f.indexOf('='); if (i <= 0 || i === f.length - 1) throw new Error(`--meta needs key=value (for example --meta revision=B), got "${f}".`);
    const key = f.slice(0, i).trim(); const val = f.slice(i + 1).trim();
    const r = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/.exec(val);
    if (r) { if (!r[1] && !r[2]) throw new Error(`--meta ${key}: give a date on at least one side of "..".`); out[key] = { ...(r[1] ? { from: r[1] } : {}), ...(r[2] ? { to: r[2] } : {}) }; continue; }
    const parts = val.split(',').map((x) => x.trim()).filter(Boolean); if (!parts.length) throw new Error(`--meta ${key} has no value.`);
    out[key] = parts.length === 1 ? parts[0]! : parts;
  }
  return out;
}
