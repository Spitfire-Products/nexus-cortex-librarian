// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The `metadata` block: what is read from the configuration, how a library's block lays over the top-level one (field by field), and the RESOLVED form every other metadata file works with (label table, label
 *  scanner, placeholder tests, status and class maps, a signature that changes when anything that changes how a document is read changes). Pure: no file is touched here. */
import { createHash } from 'node:crypto';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import type { DateOrder, MetadataConfig, MetaFieldConfig, MetaFieldType, MetaSourceName } from './metaTypes.js';

/** Bump when the way a document's header / first page is READ (the stored source) or read into fields changes: every stored reading is then made again. */
export const READER_VERSION = 2;   // 2 (0.6.3): an absolute-position tab is a tab stop and adjacent content controls are separate texts in a Word header: the stored source text is read again from the files
/** Bump when the way the stored text is read INTO fields changes (a new default label, a new flag): every stored reading is made again from the stored text (`meta.src.json`), without opening the files. 2 = the `Date` label of forms, `blank_template`, `revisionIsDefault`, `patternMiss`, the unlabelled first cell. */
export const INTERPRET_VERSION = 6;   // 6 (0.6.6): page 1 of a PDF takes a STRUCTURED id from its first 8 lines, with the nearest plain text line as the title; 5 (0.6.5): the id search anywhere is for header cells only, number-looking matches must stand alone;   // 3 (0.6.3): the id in the middle of the first cell, the title from the next cell, glued labels; 4 (0.6.4): the id in any cell of the first table, the title of a header whose id is in a later cell, `Rev. C` with no colon
export const DEFAULT_SOURCES: readonly MetaSourceName[] = ['sidecar', 'header', 'page1'];
const SOURCE_NAMES: readonly string[] = ['sidecar', 'header', 'page1'];
const RESERVED = new Set(['provenance', 'placeholders', 'raw', 'patternMiss', 'blank_template', 'revisionIsDefault']);

export interface FieldDef { name: string; type: MetaFieldType; labels: readonly string[] }
/** The built-in fields and their default label texts. Case, `No.` / `No` / `Number` / `#` and a trailing colon do not matter; the field's own name (`effective_date` = `effective date`) is always a label too. */
export const DEFAULT_FIELDS: readonly FieldDef[] = [
  { name: 'doc_id', type: 'string', labels: ['Process No', 'Document No', 'Doc No', 'Doc ID', 'Document ID', 'Process ID', 'Procedure No', 'SOP No', 'Form No', 'Control No', 'Record No', 'Document Control No'] },
  { name: 'title', type: 'string', labels: ['Title', 'Document Title', 'Process Title', 'Procedure Title', 'Document Name', 'Subject'] },
  { name: 'class', type: 'string', labels: ['Class', 'Document Class', 'Document Type', 'Doc Type', 'Doc Class', 'Type', 'Category'] },
  { name: 'department', type: 'string', labels: ['Department', 'Dept', 'Owning Department', 'Responsible Department'] },
  { name: 'revision', type: 'revision', labels: ['Revision', 'Rev', 'Rev Level', 'Revision Level', 'Rev No', 'Revision No', 'Revision Letter', 'Rev Letter'] },
  { name: 'effective_date', type: 'date', labels: ['Effective Date', 'Effective', 'Eff Date', 'Date Effective', 'Effective On'] },
  { name: 'revised_date', type: 'date', labels: ['Revised Date', 'Revision Date', 'Rev Date', 'Date Revised', 'Last Revised', 'Last Revision', 'Last Updated', 'Revised'] },
  { name: 'issued_date', type: 'date', labels: ['Issued', 'Issue Date', 'Date Issued', 'Issued Date', 'Original Issue Date', 'Date of Issue'] },
  { name: 'issued_by', type: 'string', labels: ['Issued By', 'Issuer', 'Author', 'Prepared By', 'Originator', 'Written By', 'Created By'] },
  { name: 'approved', type: 'string', labels: ['Approved', 'Approved By', 'Approver', 'Approval'] },
  { name: 'owner', type: 'string', labels: ['Owner', 'Process Owner', 'Document Owner', 'Responsible', 'Responsible Person', 'Owned By'] },
  { name: 'replaces', type: 'string', labels: ['Replaces', 'Supersedes', 'Supercedes', 'Replaces Document', 'Supersedes Document'] },
  { name: 'status', type: 'string', labels: ['Status', 'Document Status', 'Doc Status', 'Approval Status'] },
];
export const DEFAULT_FIELD_NAMES: readonly string[] = DEFAULT_FIELDS.map((f) => f.name);

/** Built-in raw text to state / class (compared case-insensitively, spaces and underscores alike). The configuration's maps are laid over these. */
export const DEFAULT_STATUS_MAP: Readonly<Record<string, string>> = {
  'draft': 'draft', 'in draft': 'draft', 'working draft': 'draft',
  'in review': 'in_review', 'under review': 'in_review', 'review': 'in_review', 'pending review': 'in_review', 'pending approval': 'in_review',
  'effective': 'effective', 'active': 'effective', 'current': 'effective', 'released': 'effective', 'in force': 'effective',
  'superseded': 'superseded', 'obsolete': 'superseded', 'retired': 'superseded', 'withdrawn': 'superseded', 'cancelled': 'superseded', 'canceled': 'superseded',
};
export const DEFAULT_CLASS_MAP: Readonly<Record<string, string>> = {
  'qms': 'QMS', 'sop': 'SOP', 'standard operating procedure': 'SOP', 'work instruction': 'work instruction', 'work instructions': 'work instruction', 'wi': 'work instruction',
  'form': 'form', 'forms': 'form', 'guide': 'guide', 'guideline': 'guide', 'guidelines': 'guide',
};

/** A label as it is compared: lower case, `_` `-` `.` `:` and `#` read as separators, `number` / `num` / `#` as `no`, spaces collapsed. */
export function normLabel(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/№/g, ' no ').replace(/#/g, ' no ').replace(/[_\-–—.:：]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b(?:number|num|nr)\b/g, 'no').replace(/\s+/g, ' ').trim();
}
/** A value of a map key: lower case, spaces and underscores collapsed. */
export const keyOf = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[_\s]+/g, ' ').trim();
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The regular-expression source that finds a label (normalised form) in running text, whatever the separators between its words. */
function labelSource(norm: string): string {
  const parts = norm.split(' ').filter(Boolean).map((t) => (t === 'no' ? '(?:no|number|num|nr|#|№)' : esc(t)));
  return parts.join('(?:\\.[\\s\\-–—_]*|[\\s\\-–—_]+)') + '\\.?';
}

export interface PlaceholderRule { source: string; test: (value: string, type: MetaFieldType) => boolean }
export interface ResolvedField { name: string; type: MetaFieldType; labels: string[]; pattern?: RegExp; patternSource?: string; /** `patternMode: 'prefer'`: a labelled value that does not match the pattern is kept (and flagged) */ prefer?: true; /** only doc_id and title: the value at the start of the header block (`unlabelled: 'first-cell'`) */ unlabelled?: 'first-cell' }
export interface ResolvedMetadata {
  sources: MetaSourceName[]; dateOrder: DateOrder; fields: ResolvedField[]; byName: Map<string, ResolvedField>;
  /** normalised label to the field it names */ labelToField: Map<string, string>;
  /** finds `Label:` in running text (global, unicode); null when no field has a label */ scan: RegExp | null;
  /** a label at the very start of a text that is followed by something (`Revision B ...`), no colon needed; null when no field has a label */ head: RegExp | null;
  /** every label as a whole word anywhere in a text, a colon or not (where the title of an unlabelled first cell ends); null when no field has a label */ bare: RegExp | null;
  /** the whole label of each field, for a lookup of a text found by `scan` or of a whole cell */ labelRes: Array<{ field: string; re: RegExp }>;
  /** the fields read from the start of the first cell of a header block (only with `unlabelled: 'first-cell'`); null = none */ unlabelled: { id?: ResolvedField; title?: ResolvedField } | null;
  /** the same settings with `Date` as one more label of effective_date (forms): used only for a document whose header has no label of effective_date at all; undefined when the field has labels of your own (or is off) */ dateFallback?: ResolvedMetadata;
  placeholders: PlaceholderRule[]; statusMap: Map<string, string>; classMap: Map<string, string>;
  /** changes whenever anything that changes how a document is read changes */ sig: string;
  /** mistakes found in the block (an unknown key, a regular expression that does not compile ...); none = clean */ problems: string[];
}

// ---- cleaning what a configuration file holds ------------------------------------------------------------------------------------------------------------------------------------------------------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const strList = (x: unknown): string[] | undefined => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : undefined);
const strMap = (x: unknown): Record<string, string> | undefined => {
  if (!isObj(x)) return undefined; const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(x)) if (typeof v === 'string' && v.trim() !== '') out[k] = v;
  return out;
};
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/** A `metadata` value from a configuration file: `false` (off for this library), or a block (`true` and an empty object mean "on, with the defaults"). A mistake is kept in `_problems` and reported by `doctor`; it never throws and never silently becomes a default. */
export function cleanMetadataBlock(raw: unknown): MetadataConfig | false | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (raw === false) return false;
  if (raw === true) return {};
  if (!isObj(raw)) return { _problems: ['"metadata" must be an object (or true / false); the defaults are used'] };
  const problems: string[] = [...(strList(raw['_problems']) ?? [])];   // (a block that was cleaned before keeps what was found then)
  const out: MetadataConfig = {};
  const known = new Set(['sources', 'fields', 'placeholders', 'defaultPlaceholders', 'statusMap', 'classMap', 'dateOrder', '_problems']);
  for (const k of Object.keys(raw)) if (!known.has(k)) problems.push(`unknown key "${k}" in the metadata block (ignored)`);
  if (raw['sources'] !== undefined) {
    const l = strList(raw['sources']);
    if (!l) problems.push('"sources" must be a list of source names (ignored)');
    else { const ok = l.filter((s): s is MetaSourceName => SOURCE_NAMES.includes(s)); for (const s of l) if (!SOURCE_NAMES.includes(s)) problems.push(`unknown source "${s}" (use sidecar, header or page1)`); out.sources = [...new Set(ok)]; }
  }
  if (raw['fields'] !== undefined) {
    if (!isObj(raw['fields'])) problems.push('"fields" must be an object (ignored)');
    else {
      const fields: Record<string, MetaFieldConfig | false> = {};
      for (const [name, v] of Object.entries(raw['fields'])) {
        if (!FIELD_NAME.test(name) || RESERVED.has(name)) { problems.push(`field name "${name.slice(0, 40)}" is not allowed (letters, digits and _, starting with a letter; not provenance, placeholders, raw, patternMiss, blank_template or revisionIsDefault)`); continue; }
        if (v === false) { fields[name] = false; continue; }
        if (!isObj(v)) { problems.push(`field "${name}" must be an object or false (ignored)`); continue; }
        const f: MetaFieldConfig = {}; const labels = strList(v['labels']); const add = strList(v['addLabels']);
        if (v['labels'] !== undefined && !labels) problems.push(`field "${name}": "labels" must be a list of texts (ignored)`);
        if (labels) f.labels = labels; if (add) f.addLabels = add;
        if (typeof v['pattern'] === 'string' && v['pattern'] !== '') f.pattern = v['pattern']; else if (v['pattern'] !== undefined) problems.push(`field "${name}": "pattern" must be a non-empty text (ignored)`);
        if (v['type'] !== undefined) { if (v['type'] === 'string' || v['type'] === 'date' || v['type'] === 'revision') f.type = v['type']; else problems.push(`field "${name}": type must be string, date or revision (ignored)`); }
        if (v['patternMode'] !== undefined) { if (v['patternMode'] === 'require' || v['patternMode'] === 'prefer') f.patternMode = v['patternMode']; else problems.push(`field "${name}": patternMode must be require or prefer (ignored)`); }
        if (v['unlabelled'] !== undefined) {
          if (v['unlabelled'] !== 'first-cell') problems.push(`field "${name}": unlabelled must be "first-cell" (ignored)`);
          else if (name !== 'doc_id' && name !== 'title') problems.push(`field "${name}": unlabelled is only for doc_id and title (ignored)`);
          else f.unlabelled = 'first-cell';
        }
        fields[name] = f;
      }
      out.fields = fields;
    }
  }
  if (raw['placeholders'] !== undefined) { const l = strList(raw['placeholders']); if (l) out.placeholders = l; else problems.push('"placeholders" must be a list of texts (ignored)'); }
  if (raw['defaultPlaceholders'] !== undefined) { if (typeof raw['defaultPlaceholders'] === 'boolean') out.defaultPlaceholders = raw['defaultPlaceholders']; else problems.push('"defaultPlaceholders" must be true or false (ignored)'); }
  for (const m of ['statusMap', 'classMap'] as const) if (raw[m] !== undefined) { const x = strMap(raw[m]); if (x) out[m] = x; else problems.push(`"${m}" must be an object of texts (ignored)`); }
  if (raw['dateOrder'] !== undefined) { if (raw['dateOrder'] === 'mdy' || raw['dateOrder'] === 'dmy' || raw['dateOrder'] === 'ymd') out.dateOrder = raw['dateOrder']; else problems.push('"dateOrder" must be mdy, dmy or ymd (ignored)'); }
  if (problems.length) out._problems = problems;
  return out;
}

// ---- the placeholders ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();
const DATE_TOKEN = '(?:mmmm|mmm|mon|mm|dd|yyyy|yy|day|month|year|m|d|y)'; const DATE_SEP = '[\\s/.,\\-–—]+';
const DATE_TEMPLATE = new RegExp(`^${DATE_TOKEN}(?:${DATE_SEP}${DATE_TOKEN})+$`, 'i');
const DATE_WORD = /^(?:date|day|month|year|mm|dd|yy|yyyy)$/i;
/** Text that stands for a value nobody filled in. Applied to the whole value, case-insensitive. */
const BUILTIN: PlaceholderRule[] = [
  { source: 'empty or only dashes and dots', test: (v) => /^[\s\-–—_.…?]*$/.test(v) },
  { source: 'zero-only number (000, 0-000)', test: (v, t) => t !== 'revision' && /^[0\s\-–—./_]*0[0\s\-–—./_]*$/.test(v) },
  { source: 'XXX / ### / ___ style fill', test: (v, t) => { const core = v.replace(/[\s\-–—./]/g, ''); return /^[x#_?*]+$/i.test(core) && (core.length >= 2 || t !== 'revision'); } },
  { source: 'TBD, TBA, TBC, N/A, none, nil', test: (v) => /^(?:tbd|tba|tbc|n\s*\/\s*a|n\.a\.?|na|none|nil|null|not applicable|not assigned|unassigned)$/i.test(v) },
  { source: 'date template (MM/DD/YYYY, MM/DAY/YEAR ...)', test: (v) => DATE_TEMPLATE.test(v) || DATE_WORD.test(v) || /^0{1,4}[/.\-]0{1,2}[/.\-]0{1,4}$/.test(v) },
  { source: '{{template}} text', test: (v) => /\{\{[^}]*\}\}/.test(v) },
  { source: '[bracketed], {braced} or <angle> text as the whole value', test: (v) => /^\[[^\]]*\]$/.test(v) || /^\{[^}]*\}$/.test(v) || /^<[^>]*>$/.test(v) },
  { source: 'a Word content-control prompt ("Click or tap here to enter text")', test: (v) => /^(?:click (?:or tap )?(?:here )?to (?:enter|choose|select)\b.*|choose an item\.?|enter (?:text|a date|date|name|number)\b.*|type (?:here|text)\b.*|insert (?:text|date|name|number)\b.*)$/i.test(v) },
];

function userRule(text: string, problems: string[]): PlaceholderRule | null {
  const m = /^\/(.+)\/([a-z]*)$/s.exec(text);
  if (m) {
    try { const re = new RegExp(m[1]!, m[2]!.includes('i') ? m[2] : m[2] + 'i'); return { source: text, test: (v) => re.test(v) }; }
    catch { problems.push(`the placeholder ${text.slice(0, 60)} is not a valid regular expression (ignored)`); return null; }
  }
  const lit = collapse(text).toLowerCase(); if (!lit) return null;
  return { source: text, test: (v) => collapse(v).toLowerCase() === lit };
}

// ---- resolving --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The metadata settings that apply to a library, or null when none do (no block anywhere, or `metadata: false` on the library). The library's block lays over the top-level one: `sources`, `dateOrder` and `defaultPlaceholders` from the library when it has them;
 *  `placeholders` added; `statusMap` and `classMap` key by key; `fields` field by field, and inside a field `labels`, `pattern` and `type` each from the library when it gives them (`addLabels` of both are added); `fields.<name>: false` removes a field. */
export function resolveMetadata(cfg: Pick<LibrarianConfig, 'metadata'>, corpus: Pick<CorpusConfig, 'metadata' | 'builtin'>): ResolvedMetadata | null {
  const own = cleanMetadataBlock(corpus.metadata); const top = cleanMetadataBlock(cfg.metadata);   // (cleaning is idempotent: a block read from a file is already clean, one given in code may not be)
  if (own === false) return null;
  if (own === undefined && (top === undefined || top === false || corpus.builtin === true)) return null;   // (the built-in docs are not a library of controlled documents: a top-level block does not reach them)
  const key = JSON.stringify([top === false ? null : top, own ?? null]); const hit = resolved.get(key); if (hit) return hit;
  const r = resolveBlocks(top === false ? undefined : top, own); resolved.set(key, r); while (resolved.size > 32) { const o = resolved.keys().next().value; if (o === undefined) break; resolved.delete(o); }
  return r;
}
const resolved = new Map<string, ResolvedMetadata>();   // (compiling the label scanner takes a moment: one search asks for the same settings once per library)

/** The settings of ONE block over the built-in defaults (no library, no top level): what `readHeaderBlock` uses when it is given nothing else. */
export function resolveBlocks(top: MetadataConfig | undefined, own: MetadataConfig | undefined): ResolvedMetadata {
  const problems = [...(top?._problems ?? []), ...(own?._problems ?? [])];
  const { rm, dateEligible } = resolveCore(top, own, false, problems);
  if (dateEligible) rm.dateFallback = resolveCore(top, own, true, []).rm;   // (the second compile reports nothing: its mistakes are the first one's)
  return rm;
}

function resolveCore(top: MetadataConfig | undefined, own: MetadataConfig | undefined, withDate: boolean, problems: string[]): { rm: ResolvedMetadata; dateEligible: boolean } {
  const sources = (own?.sources ?? top?.sources ?? [...DEFAULT_SOURCES]) as MetaSourceName[]; const dateOrder = own?.dateOrder ?? top?.dateOrder ?? 'mdy';
  const names: string[] = [...DEFAULT_FIELD_NAMES]; for (const src of [top?.fields, own?.fields]) for (const n of Object.keys(src ?? {})) if (!names.includes(n)) names.push(n);
  const fields: ResolvedField[] = []; let dateEligible = false;
  for (const name of names) {
    const t = top?.fields?.[name]; const o = own?.fields?.[name]; const def = DEFAULT_FIELDS.find((f) => f.name === name);
    if (o === false || (o === undefined && t === false)) continue;
    const tt = typeof t === 'object' ? t : undefined; const oo = typeof o === 'object' ? o : undefined;
    const given = oo?.labels ?? tt?.labels;   // labels you give are the ones used; with none given the default labels (and the field's own name, `effective date` for effective_date) are
    const labels = [...(given ?? [...(def?.labels ?? []), name.replace(/_/g, ' ')]), ...(tt?.addLabels ?? []), ...(oo?.addLabels ?? [])];
    const type = oo?.type ?? tt?.type ?? def?.type ?? 'string';
    if (name === 'effective_date' && given === undefined && type === 'date') { dateEligible = true; if (withDate) labels.push('Date'); }
    const patternSource = oo?.pattern ?? tt?.pattern; let pattern: RegExp | undefined;
    if (patternSource) { try { pattern = new RegExp(patternSource); } catch { problems.push(`field "${name}": the pattern is not a valid regular expression (the field is read without it)`); } }
    const mode = oo?.patternMode ?? tt?.patternMode; if (mode === 'prefer' && !pattern && patternSource === undefined) problems.push(`field "${name}": patternMode "prefer" has no effect without a pattern`);
    let unlabelled: 'first-cell' | undefined = oo?.unlabelled ?? tt?.unlabelled;
    if (unlabelled && name === 'doc_id' && !pattern) { problems.push('field "doc_id": unlabelled needs a pattern (the id is picked from the start of the first cell with it); it is not read without one'); unlabelled = undefined; }
    fields.push({ name, type, labels: [...new Set(labels.map((l) => collapse(l)).filter(Boolean))], ...(pattern ? { pattern, patternSource: patternSource! } : {}), ...(pattern && mode === 'prefer' ? { prefer: true as const } : {}), ...(unlabelled ? { unlabelled } : {}) });
  }
  const byName = new Map(fields.map((f) => [f.name, f] as const));
  const labelToField = new Map<string, string>(); const labelNorms: string[] = [];
  for (const f of fields) for (const l of f.labels) { const n = normLabel(l); if (!n || labelToField.has(n)) continue; labelToField.set(n, f.name); labelNorms.push(n); }
  const sorted = [...labelNorms].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  let scan: RegExp | null = null; let head: RegExp | null = null; let bare: RegExp | null = null; const labelRes: ResolvedMetadata['labelRes'] = [];
  if (sorted.length) {
    scan = new RegExp('(?<![\\p{L}\\p{N}])(?:' + sorted.map(labelSource).join('|') + ')(?=\\s*[:：])', 'giu');
    head = new RegExp('^(?:' + sorted.map(labelSource).join('|') + ')(?=\\s+\\S)', 'iu');
    bare = new RegExp('(?<![\\p{L}\\p{N}])(?:' + sorted.map(labelSource).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
    for (const n of sorted) labelRes.push({ field: labelToField.get(n)!, re: new RegExp('^(?:' + labelSource(n) + ')$', 'iu') });
  }
  const useDefaults = own?.defaultPlaceholders ?? top?.defaultPlaceholders ?? true; const userTexts = [...new Set([...(top?.placeholders ?? []), ...(own?.placeholders ?? [])])];
  const placeholders: PlaceholderRule[] = useDefaults ? [...BUILTIN] : [];
  for (const p of userTexts) { const r = userRule(p, problems); if (r) placeholders.push(r); }
  const statusMap = new Map<string, string>(); const classMap = new Map<string, string>();
  for (const [k, v] of Object.entries(DEFAULT_STATUS_MAP)) statusMap.set(keyOf(k), v); for (const src of [top?.statusMap, own?.statusMap]) for (const [k, v] of Object.entries(src ?? {})) statusMap.set(keyOf(k), v);
  for (const [k, v] of Object.entries(DEFAULT_CLASS_MAP)) classMap.set(keyOf(k), v); for (const src of [top?.classMap, own?.classMap]) for (const [k, v] of Object.entries(src ?? {})) classMap.set(keyOf(k), v);
  const idF = byName.get('doc_id'); const titleF = byName.get('title'); const uid = idF?.unlabelled ? idF : undefined; const utitle = titleF?.unlabelled ? titleF : undefined;
  const unlabelledFields = uid || utitle ? { ...(uid ? { id: uid } : {}), ...(utitle ? { title: utitle } : {}) } : null;
  // (the signature of a block with none of the newer options is what it was before them, apart from the reader version: only that makes the stored readings be made again, from the stored text)
  const sig = createHash('sha256').update(JSON.stringify({ v: READER_VERSION, i: INTERPRET_VERSION, sources, dateOrder, fields: fields.map((f) => [f.name, f.type, f.labels, f.patternSource ?? null, ...(f.prefer || f.unlabelled ? [{ ...(f.prefer ? { prefer: 1 } : {}), ...(f.unlabelled ? { unlabelled: f.unlabelled } : {}) }] : [])]), ph: [useDefaults, userTexts], s: [...statusMap], c: [...classMap] })).digest('hex').slice(0, 24);
  return { rm: { sources, dateOrder, fields, byName, labelToField, scan, head, bare, labelRes, unlabelled: unlabelledFields, placeholders, statusMap, classMap, sig, problems }, dateEligible };
}

/** Two top-level blocks from two configuration files: `over` wins key by key; fields by name; placeholders are added; the maps merge key by key. */
export function mergeMetadataBlocks(base: MetadataConfig | undefined, over: MetadataConfig | undefined): MetadataConfig | undefined {
  if (!base) return over; if (!over) return base;
  const fields = base.fields || over.fields ? { ...base.fields, ...over.fields } : undefined; const placeholders = base.placeholders || over.placeholders ? [...new Set([...(base.placeholders ?? []), ...(over.placeholders ?? [])])] : undefined;
  const statusMap = base.statusMap || over.statusMap ? { ...base.statusMap, ...over.statusMap } : undefined; const classMap = base.classMap || over.classMap ? { ...base.classMap, ...over.classMap } : undefined;
  const problems = [...(base._problems ?? []), ...(over._problems ?? [])];
  const out: MetadataConfig = { ...(over.sources ?? base.sources ? { sources: over.sources ?? base.sources! } : {}), ...(fields ? { fields } : {}), ...(placeholders ? { placeholders } : {}),
    ...(over.defaultPlaceholders ?? base.defaultPlaceholders) !== undefined ? { defaultPlaceholders: (over.defaultPlaceholders ?? base.defaultPlaceholders)! } : {}, ...(statusMap ? { statusMap } : {}), ...(classMap ? { classMap } : {}),
    ...(over.dateOrder ?? base.dateOrder ? { dateOrder: (over.dateOrder ?? base.dateOrder)! } : {}), ...(problems.length ? { _problems: problems } : {}) };
  return out;
}

let defaults: ResolvedMetadata | undefined;
/** The built-in settings, with no configuration at all. */
export function defaultMetadata(): ResolvedMetadata { return (defaults ??= resolveBlocks(undefined, undefined)); }
/** The names of the fields a library's block reads (the filter of a search may name these). */
export const metaFieldNames = (rm: ResolvedMetadata): string[] => rm.fields.map((f) => f.name);
