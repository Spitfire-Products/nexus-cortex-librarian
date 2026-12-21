// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Making the graph of one library: the step `index`, `refresh` and `add` run (never a search) for a library that has a `graph` block. The rules (graphRules.ts) read each passage once; what they found is kept per document
 *  (`graph.docs.json`) under a signature of the document's passages, so a refresh reads only the documents whose passages changed; the merge below then makes the whole graph from the findings of every document (it is cheap, and it is
 *  what resolves references between documents). A passage is identified by its CONTENT KEY (file, heading trail, text: vectors.ts), never by its position, so a heading inserted above does not move any mention.
 *  Everything here is deterministic: the same documents and settings give the same ids and the same file (apart from `builtAt`). No model, no network. */
import crypto from 'node:crypto';
import path from 'node:path';
import type { Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { resolveGraph, type GraphSettings } from './graphConfig.js';
import { cleanName, extractChunk, foldText, identKey, isRunningLine, joinSpaced, looksLikePerson, makeMatchers, oneLine, ownNumbers, slug, termKey, weakOwnNumbers, type ChunkEx, type Found } from './graphRules.js';
import { docStem } from './perDocument.js';
import { readDocsCache, readGraphFile, graphDocsPath, graphPath, writeJsonAtomic, forgetGraph, type DocEx, type DocsCache } from './graphStore.js';
import { GRAPH_RULES_VERSION, GRAPH_VERSION, type GraphEntity, type GraphFile, type GraphMentionsCut, type GraphRelation, type GraphTruncation } from './graphTypes.js';
import { relTo } from './retrieve.js';
import { buildIndex } from './store.js';
import { chunkKeys } from './vectors.js';

const TOPIC_KIND = 'topic'; const DOC_KIND = 'document'; const TERM_KIND = 'term';
/** The built-in kinds whose names are identifiers (merged by their capitals-and-hyphens form, not as words). */
const IDENT_KINDS = new Set(['standard', 'document', 'part']);
/** Things named in one passage at most this many take part in its co-mention edges. */
const COMENTION_PER_PASSAGE = 12;
/** The dictionary of defined terms is matched in groups this big (one regular expression each). */
const DICT_GROUP = 300;
const PLURAL = '(?:es|s)?';
const ABBR_NAME = /^[A-Z][A-Z0-9/.&-]{1,11}$/;
const sha1 = (...parts: string[]): string => { const h = crypto.createHash('sha1'); for (const p of parts) h.update(p).update('\0'); return h.digest('hex'); };
const escapeRx = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface GraphSummary {
  /** built = made now; unchanged = nothing it is made from changed; invalid = the block cannot be used (reason) */ state: 'built' | 'unchanged' | 'invalid' | 'failed'; reason?: string;
  entities: number; relations: number; /** the files of the library */ documents: number; /** document numbers that are cited but are not files of the library (0.10.2) */ citedNumbers?: number; mentions: number; reextracted: number; reused: number; truncated: boolean; dropped?: GraphTruncation; /** only when some entities list fewer mentions than they have (not a truncation) */ mentionsCut?: GraphMentionsCut; problems?: string[]; ms: number;
}

// ---- the merge -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** How many times one passage-level thing was counted, by document and by copy. A document with copies (the same file name with another extension) counts a thing ONCE: the count of the copy that names it most, not the sum of the copies. */
class Tally {
  private m = new Map<number, number[]>();
  add(group: number, copy: number): void { let a = this.m.get(group); if (!a) { a = []; this.m.set(group, a); } a[copy] = (a[copy] ?? 0) + 1; }
  /** how many documents (groups of copies) have at least one thing counted */ documents(): number { return this.m.size; }
  total(): number { let t = 0; for (const a of this.m.values()) { let mx = 0; for (const v of a) if (v !== undefined && v > mx) mx = v; t += mx; } return t; }
}
interface Ent { id: string; kind: string; name: string; aliases: Set<string>; keys: Set<string>; t: Tally; n: number; doc?: number }
interface Rel { id: string; src: string; dst: string; kind: string; weight: number; t: Tally; evidence: string; chunkKey: string }

/** A heading that stands as a heading at least this many times in ONE document is a line repeated on its pages (a running header or footer), not a topic. */
export const REPEATED_HEADING = 4;
/** A standard written with its year (`ISO 9001:2015`) and without it is one thing; the year is cut off for the id and the merge. */
const standardBase = (name: string): string => name.replace(/:\d{4}$/, '');
/** The extensions that make the PDF copy of a Word file the SECOND copy: the primary copy of a document with copies is the one that is not a PDF, then the first path. */
const copyRank = (ext: string): number => (ext === 'pdf' ? 1 : 0);

/** The graph of one library from what the rules found in each of its documents (sorted by path). `textOf` gives the text of a passage by its content key (for the dictionary of defined terms and the evidence lines). */
export function mergeGraph(corpus: string, docs: readonly DocEx[], textOf: (key: string) => string | undefined, s: GraphSettings, meta: { inputKey: string; builtAt: number; problems: string[] }): GraphFile {
  const idOf = (kind: string, name: string): string => {
    const base = slug(IDENT_KINDS.has(kind) ? identKey(name) : termKey(name)); const k = kind.replace(/[^a-z0-9_-]/g, '');
    return `${corpus}:${k}:${base || 'u-' + sha1(name).slice(0, 10)}`;
  };
  const ents = new Map<string, Ent>(); const rels = new Map<string, Rel>();
  const getEnt = (kind: string, name: string, id = idOf(kind, name)): Ent => { let e = ents.get(id); if (!e) { e = { id, kind, name, aliases: new Set(), keys: new Set(), t: new Tally(), n: 0 }; ents.set(id, e); } return e; };
  const alias = (e: Ent, a: string): void => { const t = cleanName(a); if (t && t.toLowerCase() !== e.name.toLowerCase() && e.aliases.size < 8) e.aliases.add(t); };
  // a thing counted in a passage: `gi` = the document (a group of copies), `ci` = which copy of it
  const addRel = (kind: string, src: string, dst: string, chunkKey: string, evidence: string, gi: number, ci: number): void => {
    if (src === dst) return; const [a, b] = kind === 'related_to' && src > dst ? [dst, src] : [src, dst]; const id = 'r_' + sha1(kind, a, b).slice(0, 12);
    let r = rels.get(id); if (!r) { r = { id, kind, src: a, dst: b, weight: 1, t: new Tally(), evidence, chunkKey }; rels.set(id, r); }
    if (kind !== 'part_of') r.t.add(gi, ci);
  };
  const ev = (key: string, pos: number): string => { const t = textOf(key); if (!t) return ''; const a = t.lastIndexOf('\n', pos - 1) + 1; const b = t.indexOf('\n', pos); return oneLine(t.slice(a, b < 0 ? t.length : b), 140); };
  const mentionOf = (e: Ent, key: string, gi: number, ci: number): void => { if (!e.keys.has(key)) { e.keys.add(key); e.t.add(gi, ci); } };

  // -- the documents. Files whose path differs only by the extension (`Manual.docx`, `Manual.pdf`: the key `--dedupe stem` uses) are ONE document (a group; the first non-PDF copy is its primary one) unless `mergeCopies` is off.
  const byKey = new Map<string, number[]>(); docs.forEach((d, i) => { const k = s.mergeCopies ? docStem(d.rel) : d.rel; const l = byKey.get(k); if (l) l.push(i); else byKey.set(k, [i]); });
  const groups = [...byKey.values()].map((m) => m.sort((a, b) => copyRank(docs[a]!.ext) - copyRank(docs[b]!.ext) || (docs[a]!.rel < docs[b]!.rel ? -1 : 1))).sort((a, b) => (docs[a[0]!]!.rel < docs[b[0]!]!.rel ? -1 : 1));
  const stemOf = (rel: string): string => rel.split('/').pop()!.replace(/\.[^.]+$/, '');
  // A document number written some other way than LETTERS-digits (a space, an underscore, lower case in a file name) counts only when the library writes the same number as LETTERS-digits somewhere: in a passage, or as the number a document carries itself.
  const known = new Set<string>(); for (const d of docs) { for (const n of d.numbers) known.add(n); for (const c of d.chunks) for (const f of c.f) if (f.kind === DOC_KIND && !f.w) known.add(identKey(f.name)); }
  const numsOf = docs.map((d) => (d.numbers.length ? d.numbers : (d.weak ?? []).filter((n) => known.has(n))));
  const groupNums = groups.map((m) => [...new Set(m.flatMap((i) => numsOf[i]!))]);
  // The node of a document is named by the number it carries (`<library>:document:sop-114`: the number's id wins over the id of the file name), else by its file name; the file name is kept as an alias, so `entity <number>` and `entity <file name>` both find it.
  const stemCount = new Map<string, number>(); for (const m of groups) { const k = stemOf(docs[m[0]!]!.rel).toLowerCase(); stemCount.set(k, (stemCount.get(k) ?? 0) + 1); }
  const docName = groups.map((m, g) => groupNums[g]![0] ?? ((stemCount.get(stemOf(docs[m[0]!]!.rel).toLowerCase()) ?? 1) > 1 ? docs[m[0]!]!.rel.replace(/\.[^.]+$/, '') : stemOf(docs[m[0]!]!.rel)));
  const docEntId = groups.map((_, g) => idOf(DOC_KIND, docName[g]!));
  const numberIndex = new Map<string, number>(); groups.forEach((_, g) => { for (const n of groupNums[g]!) if (!numberIndex.has(n)) numberIndex.set(n, g); });
  const relIndex = new Map<string, number>();
  groups.forEach((m, g) => { for (const i of m) { const lc = docs[i]!.rel.toLowerCase(); relIndex.set(lc, g); const noExt = lc.replace(/\.[^./]+$/, ''); if (!relIndex.has(noExt)) relIndex.set(noExt, g); } });
  const docEnt = (g: number): Ent => { const e = getEnt(DOC_KIND, docName[g]!, docEntId[g]!); e.doc = g; const st = stemOf(docs[groups[g]![0]!]!.rel); if (st.toLowerCase() !== docName[g]!.toLowerCase()) alias(e, st); return e; };
  const resolveLink = (target: string, fromRel: string): number | undefined => {
    let t = target.split('#')[0]!.split('?')[0]!; if (!t) return undefined; try { t = decodeURIComponent(t); } catch { /* keep as written */ }
    const joined = t.startsWith('/') ? t.slice(1) : path.posix.join(path.posix.dirname(fromRel), t); const norm = path.posix.normalize(joined);
    if (norm.startsWith('../') || norm === '..' || path.posix.isAbsolute(norm)) return undefined;
    const lc = norm.toLowerCase(); return relIndex.get(lc) ?? relIndex.get(lc.replace(/\.[^./]+$/, '')) ?? relIndex.get(lc + '.md');
  };

  // -- standards: one entity with and without its year (the id has no year; the name is the form without it when the library writes that, else the one form it writes; the years seen are aliases)
  const stdForms = new Map<string, Set<string>>();
  for (const d of docs) for (const c of d.chunks) for (const f of c.f) if (f.kind === 'standard') { const k = identKey(standardBase(f.name)); const l = stdForms.get(k) ?? new Set<string>(); l.add(f.name); stdForms.set(k, l); }
  const stdEnt = (name: string): Ent => {
    const base = standardBase(name); const forms = [...(stdForms.get(identKey(base)) ?? new Set([name]))].sort();
    const bare = forms.find((f) => f === standardBase(f)); const display = bare ?? (forms.length === 1 ? forms[0]! : standardBase(forms[0]!));
    const e = getEnt('standard', display, idOf('standard', base)); for (const f of forms) alias(e, f); return e;
  };

  // -- the defined terms of the library, merged: by case, by plural, by abbreviation
  const terms = new Map<string, { name: string; aliases: Set<string> }>(); const abbrOf = new Map<string, string>();
  const defsOf = (f: Found[]): Found[] => f.filter((x) => x.def && x.kind === TERM_KIND);
  for (const d of docs) for (const c of d.chunks) for (const f of defsOf(c.f)) for (const a of f.aliases ?? []) { if (!abbrOf.has(a)) abbrOf.set(a, termKey(f.name)); }
  for (const d of docs) for (const c of d.chunks) for (const f of defsOf(c.f)) {
    let key = termKey(f.name); const redirect = ABBR_NAME.test(f.name) ? abbrOf.get(f.name) : undefined; if (redirect && redirect !== key) key = redirect;
    const t = terms.get(key) ?? { name: redirect ? (terms.get(redirect)?.name ?? f.name) : f.name, aliases: new Set<string>() }; terms.set(key, t);
    if (f.name !== t.name) t.aliases.add(f.name);
    for (const a of f.aliases ?? []) t.aliases.add(a);
  }
  // a term seen only as an abbreviation's expansion is already there; an abbreviation that names two different terms belongs to the first one
  const dictNames: Array<{ key: string; form: string }> = []; const dictAbbr = new Map<string, string>(); const formKey = new Map<string, string>();
  const addForm = (key: string, form: string): void => { if (ABBR_NAME.test(form)) { if (!dictAbbr.has(form)) dictAbbr.set(form, key); } else if (form.length >= 3 && !/^\d+$/.test(form)) { dictNames.push({ key, form }); if (!formKey.has(termKey(form))) formKey.set(termKey(form), key); } };
  for (const [key, t] of terms) { addForm(key, t.name); for (const a of t.aliases) addForm(key, a); }
  const nameRx: RegExp[] = []; dictNames.sort((a, b) => b.form.length - a.form.length || (a.form < b.form ? -1 : 1));
  for (let i = 0; i < dictNames.length; i += DICT_GROUP) nameRx.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${dictNames.slice(i, i + DICT_GROUP).map((x) => escapeRx(x.form).replace(/\s+/g, '\\s+')).join('|')})${PLURAL}(?![\\p{L}\\p{N}])`, 'giu'));
  const abbrKeys = [...dictAbbr.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1)); const abbrRx: RegExp[] = [];
  for (let i = 0; i < abbrKeys.length; i += DICT_GROUP) abbrRx.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${abbrKeys.slice(i, i + DICT_GROUP).map(escapeRx).join('|')})(?![\\p{L}\\p{N}])`, 'gu'));
  const termEnt = (key: string): Ent => { const t = terms.get(key)!; const e = getEnt(TERM_KIND, t.name, idOf(TERM_KIND, t.name)); for (const a of t.aliases) alias(e, a); return e; };
  const dictionaryHits = (text: string): Array<{ key: string; pos: number }> => {
    const out: Array<{ key: string; pos: number }> = [];
    for (const rx of nameRx) for (const m of text.matchAll(rx)) { const k2 = formKey.get(termKey(m[0].replace(/\s+/g, ' '))); if (k2 && terms.has(k2)) out.push({ key: k2, pos: m.index ?? 0 }); }
    for (const rx of abbrRx) for (const m of text.matchAll(rx)) { const key = dictAbbr.get(m[0]); if (key) out.push({ key, pos: m.index ?? 0 }); }
    return out;
  };

  // -- every passage: topics, identifiers, defined terms, references, co-mentions
  const chunkInfo = new Map<string, [number, number, number, string]>(); const mentionKeys = new Set<string>();
  groups.forEach((members, gi) => {
    const primary = docs[members[0]!]!; const topicIdByPath = new Map<string, string>(); const numbering = new Map<string, string>(); const own = docEnt(gi).id;
    /** The topic node of a heading path (its ancestors are made first). Its NAME is the heading itself (the file name is in its id and in its `part_of` edge to the document). A heading that is a running header / footer line or repeated on many pages (`rep`) is left out of the path; a letter-spaced one is joined first. */
    const wantsDocs = !s.kinds || s.kinds.includes(DOC_KIND);
    /** A heading that is only a document number and a title (`SOP-114 Lockout Tagout`) is that document, not a topic next to it: the number's document entity takes its passages (`headNums`: the number heading of each name of this document). */
    const numberOf = (n: string, nh: ReadonlyMap<string, { key: string; w?: true }>): string | undefined => { const h = nh.get(n); return h && wantsDocs && (!h.w || known.has(h.key)) ? h.key : undefined; };
    const topicFor = (path0: string[], rep: ReadonlySet<string>, nh: ReadonlyMap<string, { key: string; w?: true }>): string | undefined => {
      if (!s.topics) return undefined;
      const kept: string[] = []; for (const h of path0) { const n = cleanName(joinSpaced(h)); if (n && !looksLikePerson(n) && !isRunningLine(n) && !rep.has(foldText(n)) && numberOf(n, nh) === undefined) kept.push(n); }
      if (!kept.length) return undefined; const pkey = kept.join('\u0001'); const got = topicIdByPath.get(pkey); if (got) return got;
      const id = `${corpus}:${TOPIC_KIND}:${slug(primary.rel.replace(/\.[^.]+$/, '') + ' ' + kept.join(' ')) || 'u-' + sha1(primary.rel, pkey).slice(0, 10)}`;
      const e = getEnt(TOPIC_KIND, kept[kept.length - 1]!, id); topicIdByPath.set(pkey, e.id);
      const parent = kept.length > 1 ? topicFor(kept.slice(0, -1), rep, nh) : own; if (parent) addRel('part_of', e.id, parent, '', '', gi, 0);
      const num = /^(?:section\s+|clause\s+)?(\d{1,3}(?:\.\d{1,3}){0,4})[.)]?\s/i.exec(kept[kept.length - 1]!); if (num && !numbering.has(num[1]!)) numbering.set(num[1]!, e.id);
      return e.id;
    };
    members.forEach((di, ci) => {
      const d = docs[di]!; const nh = new Map<string, { key: string; w?: true }>(); for (const c of d.chunks) for (const x of c.hn ?? []) if (!nh.has(x[0])) nh.set(x[0], { key: x[1], ...(x[2] ? { w: true as const } : {}) });
      const heads = new Map<string, number>(); for (const c of d.chunks) if (c.hl) { const k = foldText(cleanName(joinSpaced(c.hl))); heads.set(k, (heads.get(k) ?? 0) + 1); }
      const rep = new Set([...heads].filter(([, c]) => c >= REPEATED_HEADING).map(([k]) => k));
      for (const c of d.chunks) topicFor(c.t, rep, nh);   // (make every heading first, so "see Section 4.2" can find a heading that comes later in the file)
      for (const c of d.chunks) {
        const here = new Map<string, { ent: Ent; pos: number }>();
        const note = (e: Ent, pos: number): void => { mentionOf(e, c.k, gi, ci); if (!here.has(e.id) || here.get(e.id)!.pos > pos) here.set(e.id, { ent: e, pos }); };
        const leaf = topicFor(c.t, rep, nh); if (leaf) mentionOf(ents.get(leaf)!, c.k, gi, ci);
        for (const h of c.t) { const key = numberOf(cleanName(joinSpaced(h)), nh); if (key !== undefined) { const g2 = numberIndex.get(key); mentionOf(g2 !== undefined ? docEnt(g2) : getEnt(DOC_KIND, key), c.k, gi, ci); } }   // (the passages of a heading that is a document number belong to that document)
        for (const f of c.f) {
          if (f.kind === TERM_KIND && f.def) { const key = termKey(f.name); const redirect = ABBR_NAME.test(f.name) ? abbrOf.get(f.name) : undefined; const k2 = terms.has(redirect ?? key) ? (redirect ?? key) : key; if (terms.has(k2)) note(termEnt(k2), f.pos); continue; }
          if (f.kind === DOC_KIND) {
            if (f.w && !known.has(identKey(f.name))) continue;   // ("Section 4" and "Rev 12" are not document numbers: the space form needs the hyphen form elsewhere)
            const g2 = numberIndex.get(identKey(f.name));
            if (g2 !== undefined) { const t = docEnt(g2); note(t, f.pos); if (g2 !== gi) addRel('references', own, t.id, c.k, ev(c.k, f.pos), gi, ci); }
            else note(getEnt(DOC_KIND, identKey(f.name)), f.pos);
            continue;
          }
          if (f.kind === 'standard') { note(stdEnt(f.name), f.pos); continue; }
          note(getEnt(f.kind, f.name), f.pos);
        }
        if (terms.size) { const tx = textOf(c.k); if (tx) for (const h of dictionaryHits(tx)) note(termEnt(h.key), h.pos); }
        for (const r of c.r) {
          if (r.type === 'link') { const t = resolveLink(r.target, d.rel); if (t !== undefined && t !== gi) addRel('references', own, docEnt(t).id, c.k, ev(c.k, r.pos), gi, ci); }
          else { const target = numbering.get(r.number); if (target && target !== leaf) addRel('references', leaf ?? own, target, c.k, ev(c.k, r.pos), gi, ci); }
        }
        // co-mentions: the things named in one passage (the document's own node and the headings are not "named")
        const named = [...here.values()].filter((x) => x.ent.kind !== TOPIC_KIND && x.ent.id !== own).sort((a, b) => a.pos - b.pos || (a.ent.id < b.ent.id ? -1 : 1)).slice(0, COMENTION_PER_PASSAGE);
        for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) addRel('related_to', named[i]!.ent.id, named[j]!.ent.id, c.k, ev(c.k, named[i]!.pos), gi, ci);
        chunkInfo.set(c.k, [gi, c.s, c.e, c.t.join(' › ')]);
      }
    });
  });
  for (const e of ents.values()) e.n = e.t.total(); for (const r of rels.values()) r.weight = r.kind === 'part_of' ? 1 : r.t.total();

  // -- caps
  const dropped: GraphTruncation = {}; let keepEnts = [...ents.values()];
  if (s.kinds) { const ok = new Set(s.kinds); keepEnts = keepEnts.filter((e) => ok.has(e.kind)); }
  if (keepEnts.length > s.maxEntities) {
    const rank = (e: Ent): number => (e.kind === TOPIC_KIND ? 0 : e.kind === DOC_KIND && e.n === 0 ? 1 : 2);
    keepEnts = keepEnts.sort((a, b) => rank(b) - rank(a) || b.n - a.n || (a.id < b.id ? -1 : 1)).slice(0, s.maxEntities); dropped.entities = { kept: keepEnts.length, total: ents.size };
  }
  const kept = new Set(keepEnts.map((e) => e.id)); keepEnts.sort((a, b) => (a.id < b.id ? -1 : 1));
  let relList = [...rels.values()].filter((r) => kept.has(r.src) && kept.has(r.dst));
  if (relList.length > s.maxRelations) {
    const prio = (k: string): number => (k === 'references' ? 2 : k === 'part_of' ? 1 : 0);
    const total = relList.length; relList = relList.sort((a, b) => prio(b.kind) - prio(a.kind) || b.weight - a.weight || (a.id < b.id ? -1 : 1)).slice(0, s.maxRelations); dropped.relations = { kept: relList.length, total };
  }
  relList.sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : 1));

  const entities: Record<string, GraphEntity> = {}; const mentions: Record<string, string[]> = {}; let cappedEntities = 0; let mentionTotal = 0;
  for (const e of keepEnts) {
    const keys = [...e.keys]; const list = keys.length > s.maxMentions ? keys.slice(0, s.maxMentions) : keys; if (list.length < keys.length) cappedEntities++;
    entities[e.id] = { kind: e.kind, name: e.name, ...(e.aliases.size ? { aliases: [...e.aliases].sort() } : {}), n: e.n, ...(list.length < keys.length ? { nd: e.t.documents() } : {}), ...(e.doc !== undefined ? { doc: e.doc } : {}) }; if (list.length) { mentions[e.id] = list; mentionTotal += list.length; for (const k of list) mentionKeys.add(k); }
  }
  const chunks: GraphFile['chunks'] = {}; for (const k of mentionKeys) { const i = chunkInfo.get(k); if (i) chunks[k] = i; }
  const truncated = Object.keys(dropped).length > 0;   // (a mentions list cut to `maxMentions` drops nothing: the count is kept; it is `mentionsCut`, not a truncation)
  return {
    version: GRAPH_VERSION, corpus, builtAt: meta.builtAt, mode: 'rules', rulesVersion: GRAPH_RULES_VERSION, inputKey: meta.inputKey, settingsKey: s.key, kinds: [...new Set(keepEnts.map((e) => e.kind))].sort(),
    counts: { entities: keepEnts.length, relations: relList.length, documents: groups.length, mentions: mentionTotal, citedNumbers: keepEnts.filter((e) => e.kind === DOC_KIND && e.doc === undefined).length }, truncated, ...(truncated ? { dropped } : {}), ...(cappedEntities ? { mentionsCut: { entities: cappedEntities, max: s.maxMentions } } : {}), ...(meta.problems.length ? { problems: meta.problems } : {}),
    documents: groups.map((m) => { const p = docs[m[0]!]!; return { rel: p.rel, title: p.title, ext: p.ext, ...(m.length > 1 ? { copies: m.slice(1).map((i) => docs[i]!.rel) } : {}) }; }), entities, mentions, chunks,
    relations: relList.map((r): GraphRelation => ({ id: r.id, src: r.src, dst: r.dst, kind: r.kind, weight: r.weight, ...(r.evidence ? { evidence: r.evidence } : {}), ...(r.chunkKey ? { chunkKey: r.chunkKey } : {}) })),
  };
}

// ---- the step ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface GraphStepOptions { /** read every document again (ignore what is kept) */ force?: boolean; env?: NodeJS.ProcessEnv }

/** The rules' view of the passages of a library: per document (sorted by path) its passages and their content keys. */
export function groupByDocument(c: CorpusConfig, store: string, chunks: Chunk[]): Array<{ rel: string; chunks: Array<{ chunk: Chunk; key: string }> }> {
  const keys = chunkKeys(c, store, chunks); const by = new Map<string, Array<{ chunk: Chunk; key: string }>>();
  chunks.forEach((chunk, i) => { const rel = relTo(c.paths, chunk.loc?.src ?? chunk.file); (by.get(rel) ?? by.set(rel, []).get(rel)!).push({ chunk, key: keys[i]! }); });
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([rel, list]) => ({ rel, chunks: list }));
}
/** The key of what a graph is made from: the rules, the settings and every document's passages. Equal = nothing to do. */
export function inputKeyOf(settingsKey: string, docs: ReadonlyArray<{ rel: string; sig: string }>): string { return sha1(String(GRAPH_VERSION), String(GRAPH_RULES_VERSION), settingsKey, ...docs.flatMap((d) => [d.rel, d.sig])); }
export const docSignature = (list: ReadonlyArray<{ key: string }>): string => sha1(...list.map((x) => x.key));

/** Make (or update) the graph of one library. null = no `graph` block applies (or it is switched off with LIBRARIAN_NO_GRAPH=1): nothing is read or written. */
export async function graphCorpus(c: CorpusConfig, cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv = process.env, o: GraphStepOptions = {}): Promise<GraphSummary | null> {
  try { return await graphStep(c, cfg, store, env, o); }
  catch (e) { return { state: 'failed', reason: `could not be made (${String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 160)}); the index and the other steps are not affected`, entities: 0, relations: 0, documents: 0, mentions: 0, reextracted: 0, reused: 0, truncated: false, ms: 0 }; }   // (a graph that cannot be made never stops an index)
}
async function graphStep(c: CorpusConfig, cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, o: GraphStepOptions): Promise<GraphSummary | null> {
  const r = resolveGraph(cfg, c, env);
  if (r.kind === 'none' || r.kind === 'off') return null;
  const t0 = Date.now(); const empty = { entities: 0, relations: 0, documents: 0, mentions: 0, reextracted: 0, reused: 0, truncated: false, ms: 0 };
  if (r.kind === 'invalid') return { state: 'invalid', reason: r.reason, ...empty };
  const s = r.s; const idx = buildIndex(c, store); const docsIn = groupByDocument(c, store, idx.chunks);
  const sigs = docsIn.map((d) => ({ rel: d.rel, sig: docSignature(d.chunks) })); const inputKey = inputKeyOf(s.key, sigs);
  const file = graphPath(store, c.id); const stored = readGraphFile(file);
  if (!o.force && stored && stored.inputKey === inputKey && stored.rulesVersion === GRAPH_RULES_VERSION) {
    return { state: 'unchanged', entities: stored.counts.entities, relations: stored.counts.relations, documents: stored.counts.documents, citedNumbers: citedNumbersOf(stored), mentions: stored.counts.mentions, reextracted: 0, reused: stored.counts.documents, truncated: stored.truncated, ...(stored.dropped ? { dropped: stored.dropped } : {}), ...(stored.mentionsCut ? { mentionsCut: stored.mentionsCut } : {}), ...(stored.problems ? { problems: stored.problems } : {}), ms: Date.now() - t0 };
  }
  const cache = o.force ? null : readDocsCache(graphDocsPath(store, c.id)); const usable = cache && cache.settingsKey === s.key ? cache.docs : {};
  const matchers = makeMatchers(s); const timeouts = new Set<number>(); const docs: DocEx[] = []; let reextracted = 0; let reused = 0; let lap = Date.now();
  const texts = new Map<string, string>();
  for (let i = 0; i < docsIn.length; i++) {
    const d = docsIn[i]!; const sig = sigs[i]!.sig; for (const x of d.chunks) texts.set(x.key, x.chunk.text);
    const old = usable[d.rel];
    if (old && old.sig === sig) { docs.push(old); reused++; continue; }
    const exs: ChunkEx[] = d.chunks.map((x) => { try { return extractChunk(x.chunk, x.key, matchers, timeouts); } catch { return { k: x.key, t: x.chunk.heading ? x.chunk.heading.split(' › ').filter(Boolean) : [], s: x.chunk.start, e: x.chunk.end, f: [], r: [] }; } });
    const head = d.chunks.slice(0, 2).map((x) => x.chunk.text).join('\n').slice(0, 1500); const firstHeading = exs.find((x) => x.t.length)?.t[0] ?? '';
    docs.push({ rel: d.rel, title: d.rel.split('/').pop()!.replace(/\.[^.]+$/, ''), ext: (d.rel.match(/\.([^./]+)$/)?.[1] ?? '').toLowerCase(), sig, numbers: ownNumbers(d.rel, firstHeading, head, matchers), weak: weakOwnNumbers(d.rel, firstHeading), chunks: exs });
    reextracted++;
    if (Date.now() - lap >= 25) { await new Promise<void>((res) => setImmediate(res)); lap = Date.now(); }
  }
  const problems = [...s.problems];
  matchers.runners.forEach((m, i) => { if (!m.builtin && m.runner.strikes() > 0) problems.push(`pattern "${s.patterns[i]!.kind}" ran out of time on ${m.runner.strikes()} ${m.runner.strikes() === 1 ? 'passage' : 'passages'}${m.runner.off() ? ' and was switched off for the rest of this run' : ''}: write it without nested repeats`); });
  const builtAt = Date.now(); const graph = mergeGraph(c.id, docs, (k) => texts.get(k), s, { inputKey, builtAt, problems });
  const dc: DocsCache = { version: 1, rulesVersion: GRAPH_RULES_VERSION, settingsKey: s.key, docs: Object.fromEntries(docs.map((d) => [d.rel, d])) };
  writeJsonAtomic(graphDocsPath(store, c.id), dc); writeJsonAtomic(file, graph); forgetGraph(store, c.id);
  return { state: 'built', entities: graph.counts.entities, relations: graph.counts.relations, documents: graph.counts.documents, citedNumbers: citedNumbersOf(graph), mentions: graph.counts.mentions, reextracted, reused, truncated: graph.truncated, ...(graph.dropped ? { dropped: graph.dropped } : {}), ...(graph.mentionsCut ? { mentionsCut: graph.mentionsCut } : {}), ...(problems.length ? { problems } : {}), ms: Date.now() - t0 };
}

const n = (x: number): string => x.toLocaleString('en-US');
/** How many document numbers a graph names that are not files of the library (an older file has no count: they are the document entities that are not a file). */
export const citedNumbersOf = (g: GraphFile): number => g.counts.citedNumbers ?? Object.values(g.entities).filter((e) => e.kind === DOC_KIND && e.doc === undefined).length;
/** The documents of a library and the document numbers it only cites, in plain words: `42 documents in the library; 43 other document numbers are cited but are not files here`. The cited part is left out when there are none. */
export function formatDocumentCounts(documents: number, cited: number | undefined): string {
  const files = `${n(documents)} ${documents === 1 ? 'document' : 'documents'} in the library`;
  return cited ? `${files}; ${n(cited)} other document ${cited === 1 ? 'number is' : 'numbers are'} cited but ${cited === 1 ? 'is' : 'are'} not ${cited === 1 ? 'a file' : 'files'} here` : files;
}
/** The line for a mentions list cut to `maxMentions`: a count, not a truncation (nothing is dropped; the true count of each entity is kept). */
export const formatMentionsCut = (c: GraphMentionsCut): string => `${n(c.entities)} ${c.entities === 1 ? 'entity lists' : 'entities list'} only ${c.entities === 1 ? 'its' : 'their'} first ${n(c.max)} mentions; the true count is kept (maxMentions sets the length of the list)`;
/** The lines `index` and `refresh` print for the graph step. */
export function formatGraphSummary(id: string, g: GraphSummary): string {
  if (g.state === 'invalid' || g.state === 'failed') return `${id}: entity graph not made: ${g.reason}`;
  const cut = g.truncated ? `; TRUNCATED (${[g.dropped?.entities ? `entities ${n(g.dropped.entities.kept)} of ${n(g.dropped.entities.total)}` : '', g.dropped?.relations ? `relations ${n(g.dropped.relations.kept)} of ${n(g.dropped.relations.total)}` : ''].filter(Boolean).join(', ')}): raise maxEntities or maxRelations in the graph block` : '';
  const lines = [`${id}: entity graph ${g.state === 'unchanged' ? 'up to date' : 'made'}: ${n(g.entities)} entities, ${n(g.relations)} relations; ${formatDocumentCounts(g.documents, g.citedNumbers)} (rules v${GRAPH_RULES_VERSION}; ${g.reextracted} read now, ${g.reused} unchanged)${cut}`];
  if (g.mentionsCut) lines.push(`  ${formatMentionsCut(g.mentionsCut)}`);
  for (const p of g.problems ?? []) lines.push(`  graph: ${p}`);
  return lines.join('\n');
}
