// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The rules that find things in ONE passage (no model, no network, no state). What they find:
 *   defined terms        `**Term**: definition`, `**Term:** definition` (a label is a term only inside a glossary / definitions / terms / abbreviations section, or when the text after the colon reads as a definition: an article, "means", "is a", "refers to", "stands for",
 *                        or the expansion of the abbreviation; text that starts with a verb ("run the script") is an instruction, never a definition), `Term (ABBR)` where ABBR is the initials of the words before it, the rows of a glossary table, `"Term" means ...`, `Term: definition` inside a glossary section
 *   identifiers          the built-in patterns (standards numbers, document numbers, labelled part numbers) and the configured ones (graph.patterns)
 *   references           a Markdown link to a file, "see / per / refer to Section 4.2", and (found among the identifiers) a document number
 *  What they never find: people. A name that looks like a person (a common given name first, or a title in front) is dropped wherever it would have become an entity, and the label lines of a contact, author or approval
 *  section are not read as definitions. Every name is cleaned (control characters, bidirectional marks, markup characters at the ends) and cut to 80 characters. */
import crypto from 'node:crypto';
import type { GraphSettings } from './graphConfig.js';
import { directRunner, guardedRunner, type PatternRunner } from './graphRegex.js';

export interface Found { kind: string; name: string; /** true = the space form of a document number (`SOP 114`): kept only when the library also writes it as LETTERS-digits (graphBuild.ts) */ w?: true; /** other spellings met with it (the abbreviation of a defined term) */ aliases?: string[]; /** where in the passage text it starts (for the evidence line) */ pos: number; /** true = a definition (the passage DEFINES this term) */ def?: true }
export type RefRaw = { type: 'link'; target: string; pos: number } | { type: 'section'; number: string; pos: number };
/** What the rules found in one passage. `k` is its content key. */
export interface ChunkEx { k: string; t: string[]; s: number; e: number; f: Found[]; r: RefRaw[]; /** only a passage that starts with a heading line: the text of that heading (so a line repeated as a heading on many pages can be told from a real heading) */ hl?: string }

// ---- names ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
/** A name as the graph keeps it: one line, no control or bidirectional characters, no markup characters at the ends, at most 80 characters. */
export function cleanName(s: string): string {
  let t = s.normalize('NFKC').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[\s*_`"'“”‘’«»[\](){}<>#:;,.\-–—]+/, '').replace(/[\s*_`"'“”‘’«»[\](){}<>#:;,.\-–—]+$/, '');
  return t.length > 80 ? t.slice(0, 80).trim() : t;
}
/** One line of text for a person to read, from anything (control characters out, whitespace folded, cut to `max`). */
export function oneLine(s: string, max = 160): string { const t = s.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t; }

/** A name as the part of an id: lower case letters, digits and hyphens. A long one is cut to 70 characters and closed by 8 characters of a hash of the whole, so two long names that start alike never share an id. Empty for a name with no Latin letter or digit. */
export function slug(s: string): string {
  const t = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (t.length <= 80) return t;
  return t.slice(0, 70).replace(/-+$/g, '') + '-' + crypto.createHash('sha1').update(t).digest('hex').slice(0, 8);
}
/** The plural of the last word taken off: gauges -> gauge, inspections -> inspection, batteries -> battery, gases -> gas; process, analysis and status stay. */
export function singular(w: string): string {
  if (w.length < 4) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(?:ss|us|is|ous)$/.test(w)) return w;
  if (/(?:[sxz]|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}
/** The merge key of a TERM or other word-made name: lower case, one space between words, the last word singular. */
export function termKey(name: string): string {
  const words = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s/-]+/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length) words[words.length - 1] = singular(words[words.length - 1]!);
  return words.join(' ');
}
/** The merge key of an IDENTIFIER (standard, document number, part number): upper case, runs of spaces and hyphens one hyphen. */
export const identKey = (name: string): string => name.normalize('NFKC').toUpperCase().replace(/[\s\u00a0_-]+/g, '-');
/** Standards are shown with one space after the body (`ISO 9001:2015`): the display form of a standard. */
export const standardName = (name: string): string => name.replace(/^([A-Z]+(?:\/[A-Z]+)?)[\s\u00a0-]+/, '$1 ');

/** Common given names and title words. A name whose FIRST word is one of these (2 to 4 words, no digit), or that starts with a title, is a person and never becomes an entity. A list can never be complete: a name that is not on it, outside a contact / author / approval section, can still be read as a term (README: what the rules do not find). */
const GIVEN = new Set(('james john robert michael william david richard joseph thomas charles christopher daniel matthew anthony mark donald steven paul andrew joshua kenneth kevin brian george timothy ronald edward jason jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander frank patrick raymond jack dennis jerry tyler aaron jose adam nathan henry douglas zachary peter kyle walter ethan jeremy harold keith christian roger noah gerald carl terry sean austin arthur lawrence jesse dylan bryan joe jordan billy bruce albert willie gabriel logan alan juan wayne roy ralph randy eugene vincent russell elijah louis bobby philip johnny ' +
  'mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa nancy betty margaret sandra ashley kimberly emily donna michelle carol amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen amy angela shirley anna brenda pamela emma nicole helen samantha katherine christine debra rachel carolyn janet catherine maria heather diane ruth julie olivia joyce virginia victoria kelly lauren christina joan evelyn judith megan andrea cheryl hannah jacqueline martha gloria teresa ann sara madison frances kathryn janice jean abigail alice julia judy sophia grace denise amber doris marilyn danielle beverly isabella theresa diana natalie brittany charlotte marie kayla alexis lori ' +
  'pierre jean luc marc hans klaus stefan jurgen wolfgang dieter heinz carlos miguel luis pedro jorge pablo diego fernando antonio manuel francisco javier ricardo raul sergio giovanni marco paolo giuseppe luca matteo andrei ivan dmitri sergei vladimir boris olga natasha irina svetlana wei li chen hiroshi takeshi kenji akira yuki haruto ahmed mohamed mohammed ali omar hassan ibrahim fatima aisha priya anil rajesh sanjay amit sunita ananya lars sven erik nils anders ingrid astrid magnus').split(/\s+/));
const TITLE_WORDS = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'sir', 'mx', 'herr', 'frau', 'mme', 'mlle', 'sra', 'sig']);
export function looksLikePerson(name: string): boolean {
  const n = name.trim(); if (!n || /\d/.test(n)) return false;
  const words = n.split(/\s+/); if (words.length < 2 || words.length > 4) return false;
  if (TITLE_WORDS.has(words[0]!.toLowerCase().replace(/\.$/, '')) && /^\p{Lu}/u.test(words[1]!)) return true;
  if (/^(?:jr|sr|ii|iii|phd|md)\.?$/i.test(words[words.length - 1]!) && words.length >= 2) return true;
  return words.every((w) => /^\p{Lu}[\p{L}'’.-]*$/u.test(w)) && GIVEN.has(words[0]!.toLowerCase().replace(/[^\p{L}]/gu, ''));
}

/** Words that name a part of any document, never a defined term of the library. */
const STOP_TERMS = new Set(['scope', 'purpose', 'definition', 'definitions', 'responsibility', 'responsibilities', 'general', 'overview', 'introduction', 'references', 'reference', 'procedure', 'procedures', 'note', 'notes', 'example', 'examples', 'summary', 'contents', 'appendix', 'revision', 'history', 'abbreviations', 'abbreviation', 'terms', 'term', 'description', 'details', 'status', 'owner', 'author', 'date', 'version', 'title', 'page', 'section', 'table', 'figure', 'yes', 'no', 'none', 'n/a', 'tbd', 'step', 'steps', 'warning', 'caution', 'important', 'see', 'required', 'optional']);
/** Labels of the lines at the top of a document or in a form; never a definition. */
const FIELD_LABELS = /^(?:author|authors|owner|approved(?: by)?|prepared(?: by)?|reviewed(?: by)?|issued(?: by)?|checked(?: by)?|signed(?: by)?|signature|department|dept|revision|rev|version|date|effective(?: date)?|review(?: date)?|status|document(?: no\.?| number| id)?|doc(?: no\.?| number| id)?|classification|class|contact|phone|tel|email|e-mail|title|subject|distribution|supersedes|page|pages|copy|location|site|name)$/i;
/** A section that lists people, never definitions. */
const PEOPLE_SECTION = /(?:contact|team|staff|people|personnel|author|approv|signature|sign-?off|revision history|distribution|owner|committee|attendee|reviewer|prepared by|issued by)/i;
const GLOSSARY_SECTION = /(?:glossar|definition|terminology|abbreviation|acronym|terms)/i;
const FUNCTION_WORDS = new Set(['of', 'and', 'the', 'for', 'per', 'to', 'in', 'on', 'a', 'an', 'by', 'with', 'or', 'de', 'la', 'des', 'du', 'von', 'der', 'und', 'fur', 'für']);
const NOT_A_SUBJECT = new Set(['this', 'that', 'it', 'which', 'what', 'there', 'these', 'those', 'here', 'where', 'when', 'who', 'he', 'she', 'they', 'we', 'you', 'i', 'also', 'if', 'then', 'thus', 'however', 'therefore', 'note', 'because', 'as', 'while', 'and', 'but', 'or', 'so', 'each', 'any', 'all', 'some', 'no', 'one']);

const okTerm = (name: string): boolean => {
  if (name.length < 2 || name.length > 60) return false;
  const words = name.split(/\s+/); if (words.length > 6) return false;
  if (!/\p{L}/u.test(name)) return false;
  const k = name.toLowerCase(); if (STOP_TERMS.has(k) || FIELD_LABELS.test(name)) return false;
  if (looksLikePerson(name)) return false;
  return true;
};

// ---- the rules -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const lineAt = (text: string, pos: number): { start: number; end: number } => { const a = text.lastIndexOf('\n', pos - 1) + 1; const b = text.indexOf('\n', pos); return { start: a, end: b < 0 ? text.length : b }; };

/** Text after a colon that is an instruction, not a definition: a verb first ("run the script", "enable it", "see Section 4"). A word that is also a noun ("set of rules", "list of ...") is not read as an instruction when "of", "for", "that" or "which" follows it. */
const IMPERATIVE = new Set(('run set enable disable use see open close click select press type enter go check make create add remove delete install start stop build configure ensure verify apply copy paste save load call read write edit choose pick turn switch update refresh reset restart ' +
  'download upload send submit review note avoid do don\'t dont never always keep follow wait try test execute invoke pass specify provide replace move change define list toggle tick navigate visit refer consult contact insert launch register sign log include exclude mark fill attach print export import clean wipe lock tag isolate confirm record collect measure ' +
  'ask take put get give find look write commit push pull merge deploy publish tell make sure remember please let if when once after before to').split(/\s+/));
const NOUN_FOLLOW = new Set(['of', 'for', 'that', 'which', 'used', 'is', 'are', 'was']);
/** Does the text after a label's colon start with a verb (an instruction)? */
export function isInstruction(rest: string): boolean {
  const w = rest.trim().toLowerCase().replace(/^[("'“*_`\s]+/, '').split(/[\s,;:]+/).filter(Boolean); if (!w.length) return false;
  return IMPERATIVE.has(w[0]!.replace(/[.!?]+$/, '')) && !NOUN_FOLLOW.has(w[1] ?? '');
}
const DEFINITION_START = /^(?:(?:a|an|the)\s|(?:means|denotes|describes|represents)\b|(?:is|are)\s+(?:a|an|the)\b|refers?\s+to\b|stands?\s+for\b)/i;
/** Does the text after the colon read as a definition of `name`: it starts with an article or "means", "is a / an / the", "refers to", "stands for", or it spells out the abbreviation `name` (its initials)? */
export function readsAsDefinition(name: string, rest: string): boolean {
  const t = rest.trim().replace(/^[("'“*_`\s]+/, ''); if (isInstruction(t)) return false;
  if (DEFINITION_START.test(t)) return true;
  if (/^[A-Z][A-Z0-9/.&-]{1,11}$/.test(name)) {   // `SPC: Statistical Process Control` (the words are the initials of the abbreviation)
    const words = t.replace(/[^\p{L}\p{N}'’\s/-]+/gu, ' ').split(/\s+/).filter(Boolean); const want = name.replace(/[^A-Z0-9]/g, '');
    for (let n = Math.max(1, want.length - 1); n <= Math.min(words.length, want.length + 3); n++) { const c = words.slice(0, n); if (c.map((x) => x[0]!.toUpperCase()).join('') === want || c.filter((x) => !FUNCTION_WORDS.has(x.toLowerCase())).map((x) => x[0]!.toUpperCase()).join('') === want) return true; }
  }
  return false;
}

/** `**Term**: definition` and `**Term:** definition`. A bold label is a defined term only when it IS a definition: inside a glossary section (unless the text is an instruction), or when the text after the colon reads as one (readsAsDefinition). Labels such as `**Build**: run the script` are not. */
function boldLabels(text: string, inPeopleSection: boolean, glossary: boolean, out: Found[]): void {
  if (inPeopleSection) return;
  const rules: RegExp[] = [
    /^[ \t]*(?:[-*+][ \t]+|\d{1,3}[.)][ \t]+)?(?:\*\*|__)([^*_\n]{2,60}?)(?:\*\*|__)[ \t]*[:：][ \t]*(?=\S)/gm,
    /^[ \t]*(?:[-*+][ \t]+|\d{1,3}[.)][ \t]+)?(?:\*\*|__)([^*_\n]{2,60}?)[ \t]*[:：](?:\*\*|__)[ \t]*(?=\S)/gm,
  ];
  for (const rx of rules) for (const m of text.matchAll(rx)) {
    const name = cleanName(m[1] ?? ''); const rest = text.slice((m.index ?? 0) + m[0].length, lineAt(text, (m.index ?? 0) + m[0].length).end);
    if (rest.trim().length < 12 || !okTerm(name)) continue;
    if (glossary ? isInstruction(rest) : !readsAsDefinition(name, rest)) continue;
    out.push({ kind: 'term', name, pos: m.index ?? 0, def: true });
  }
}

/** `Term (ABBR)`: the words before an all-capitals abbreviation in brackets, when the abbreviation is their initials (small words such as "of" do not count). */
function abbreviations(text: string, out: Found[]): void {
  for (const m of text.matchAll(/\(([A-Z][A-Z0-9]{1,9})\)/g)) {
    const abbr = m[1]!; const before = text.slice(Math.max(0, (m.index ?? 0) - 90), m.index ?? 0);
    const words = before.replace(/[^\p{L}\p{N}'’\s/-]+/gu, ' ').split(/\s+/).filter(Boolean);
    if (words.length < 2) continue;
    for (let n = abbr.length; n <= Math.min(words.length, abbr.length + 3); n++) {
      const cand = words.slice(-n); const sig = cand.filter((w) => !FUNCTION_WORDS.has(w.toLowerCase())).map((w) => w[0]!.toUpperCase()).join(''); const sigAll = cand.map((w) => w[0]!.toUpperCase()).join('');   // ("Bill of Materials" is BOM or BM)
      if ((sig === abbr || sigAll === abbr) && !FUNCTION_WORDS.has(cand[0]!.toLowerCase())) {
        const name = cleanName(cand.join(' '));
        if (okTerm(name)) out.push({ kind: 'term', name, aliases: [abbr], pos: m.index ?? 0, def: true });
        break;
      }
    }
  }
}

function splitRow(line: string): string[] | null {
  const t = line.trim(); if (!t.startsWith('|') || t.length < 3) return null;
  return t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}
const isSeparatorRow = (cells: string[]): boolean => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
const plainCell = (c: string): string => cleanName(c.replace(/<br\s*\/?>/gi, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, ''));

/** Glossary tables: a header row naming a term column (Term, Abbreviation, Acronym ...) followed by a separator row, or any table row inside a glossary section. */
function glossaryTables(text: string, glossary: boolean, out: Found[]): void {
  const lines = text.split('\n'); let abbrCol = false; let termCol = false; let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!; const here = pos; pos += line.length + 1;
    const cells = splitRow(line); if (!cells) { abbrCol = false; termCol = false; continue; }
    const next = i + 1 < lines.length ? splitRow(lines[i + 1]!) : null;
    if (next && isSeparatorRow(next) && !isSeparatorRow(cells)) { const h = (cells[0] ?? '').toLowerCase(); abbrCol = /^(?:abbreviation|acronym|abbr\.?)s?$/.test(h); termCol = /^(?:term|word|name|keyword)s?$/.test(h) || abbrCol; continue; }
    if (isSeparatorRow(cells) || cells.length < 2) continue;
    if (!termCol && !glossary) continue;
    const first = plainCell(cells[0]!); const second = plainCell(cells[1]!);
    if (abbrCol && /^[A-Z][A-Z0-9/.&-]{1,11}$/.test(first) && second && second.split(/\s+/).length <= 8) {
      if (okTerm(second)) out.push({ kind: 'term', name: second, aliases: [first], pos: here, def: true });
    } else if (okTerm(first) && second.length >= 8) out.push({ kind: 'term', name: first, pos: here, def: true });
  }
}

/** `"Term" means ...` anywhere, and `Term means ...` at the start of a sentence (one to five words, not a pronoun). */
function means(text: string, out: Found[]): void {
  const verb = '(?:means|shall mean|is defined as|are defined as|is the term for)';
  for (const m of text.matchAll(new RegExp(`["“]([\\p{L}][\\p{L}\\p{N} '’/-]{1,50}?)["”]\\s+${verb}\\b`, 'gu'))) { const name = cleanName(m[1]!); if (okTerm(name)) out.push({ kind: 'term', name, pos: m.index ?? 0, def: true }); }
  for (const m of text.matchAll(new RegExp(`(?:^|[.!?]\\s+|\\n)(?:\\*\\*|__)?(\\p{Lu}[\\p{L}\\p{N}'’/-]*(?:[ \\t]+[\\p{L}\\p{N}'’/-]+){0,4}?)(?:\\*\\*|__)?[ \\t]+${verb}\\b`, 'gu'))) {
    const name = cleanName(m[1]!); if (NOT_A_SUBJECT.has(name.split(/\s+/)[0]!.toLowerCase()) || /^(?:the|a|an)\s/i.test(name) || !okTerm(name)) continue;
    out.push({ kind: 'term', name, pos: (m.index ?? 0) + m[0].indexOf(m[1]!), def: true });
  }
}

/** `Term: definition` lines, only inside a glossary section. */
function plainDefinitions(text: string, out: Found[]): void {
  for (const m of text.matchAll(/^[ \t]*(?:[-*+][ \t]+)?(\p{Lu}[^:\n|]{1,50}?)[ \t]*[:–—][ \t]+(\S[^\n]{10,})$/gmu)) {
    const name = cleanName(m[1]!.replace(/[*_`]/g, '')); if (okTerm(name) && !/^(?:https?|mailto|see|note|example)$/i.test(name) && !isInstruction(m[2]!)) out.push({ kind: 'term', name, pos: m.index ?? 0, def: true });
  }
}

/** The text with the target of every Markdown link blanked out (a file name in a link is a reference, not a document number mentioned in the prose). Same length, so positions still fit the passage. */
const blankLinkTargets = (text: string): string => text.replace(/\]\(([^)\n]{0,300})\)/g, (m) => '](' + ' '.repeat(m.length - 3) + ')');

const HEADING_LINE = /^(?:#{1,6}|={1,6})\s+(.*\S)\s*#*\s*$/;
const SECTION_REF = /\b(?:see|per|refer(?:ring)?\s+to|in\s+accordance\s+with|as\s+(?:per|described\s+in)|according\s+to)\s+(?:also\s+)?(?:the\s+)?(?:section|clause|paragraph|§)\s*(\d{1,3}(?:\.\d{1,3}){0,4})\b(?!\s+of\b)/gi;
const LINK = /\[([^\]\n]{0,200})\]\(\s*<?([^)\s>]{1,300})>?(?:\s+"[^"\n]*")?\s*\)/g;

export interface Matchers { runners: Array<{ kind: string; runner: PatternRunner; builtin: boolean; /** the built-in space form of a document number */ weak?: true }>; }
/** One runner per pattern: built-in ones run directly, configured ones in the guarded context (graphRegex.ts). */
export function makeMatchers(s: GraphSettings): Matchers {
  return { runners: s.patterns.map((p) => ({ kind: p.kind, builtin: p.builtin, ...(p.weak ? { weak: true as const } : {}), runner: p.builtin ? directRunner(p.source, p.flags) : guardedRunner(p.source, p.flags) })) };
}

/** What the rules find in one passage. `key` is its content key; `trail` its heading trail; `timeouts` collects the patterns that ran out of time here. */
export function extractChunk(c: { heading: string; text: string; start: number; end: number }, key: string, m: Matchers, timeouts: Set<number>): ChunkEx {
  const trail = c.heading ? c.heading.split(' › ').filter(Boolean) : []; const text = c.text; const found: Found[] = [];
  const peopleSection = trail.some((h) => PEOPLE_SECTION.test(h)); const glossary = trail.some((h) => GLOSSARY_SECTION.test(h));
  // defined terms
  boldLabels(text, peopleSection, glossary, found); abbreviations(text, found); glossaryTables(text, glossary && !peopleSection, found); means(text, found); if (glossary && !peopleSection) plainDefinitions(text, found);
  // identifiers: configured patterns first (they win an overlap), then the built-in ones
  const scan = blankLinkTargets(text); const claimed: Array<[number, number]> = [];
  const free = (a: number, b: number): boolean => claimed.every(([x, y]) => b <= x || a >= y);
  m.runners.forEach((p, idx) => {
    const res = p.runner.run(scan);
    if (res === 'timeout') { timeouts.add(idx); return; }
    for (const h of res) {
      const raw = h.group ?? h.text; const at = h.group !== undefined ? h.index + Math.max(0, h.text.indexOf(h.group)) : h.index; const end = at + raw.length;
      if (!free(at, end)) continue;
      let name = cleanName(raw); if (!name) continue;
      if (p.kind === 'standard') name = standardName(name);
      if (p.builtin && p.kind === 'part' && !/\d/.test(name)) continue;
      if (!p.builtin && looksLikePerson(name)) continue;
      claimed.push([at, end]); found.push({ kind: p.kind, name, pos: at, ...(p.weak ? { w: true as const } : {}) });
    }
  });
  found.sort((a, b) => a.pos - b.pos);   // (in the order they stand in the passage; the sort is stable)
  // references
  const refs: RefRaw[] = [];
  for (const m2 of text.matchAll(LINK)) {
    const t = (m2[2] ?? '').trim(); if (!t || t.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('//')) continue;
    refs.push({ type: 'link', target: t, pos: m2.index ?? 0 });
  }
  for (const m2 of scan.matchAll(SECTION_REF)) refs.push({ type: 'section', number: m2[1]!, pos: m2.index ?? 0 });
  const firstLine = text.slice(0, text.indexOf('\n') < 0 ? text.length : text.indexOf('\n')).trim(); const hm = HEADING_LINE.exec(firstLine);
  return { k: key, t: trail, s: c.start, e: c.end, f: found, r: refs, ...(hm ? { hl: cleanName(hm[1]!).slice(0, 120) } : {}) };
}

/** The number a document carries itself: the first document number in its file name, its first heading, or a "Document no." line near the top (after that label a number may also be written with a space or an underscore: `Document No: WI 204`; the label makes it safe). Numbers in other forms are `weakOwnNumbers`. */
export function ownNumbers(rel: string, firstHeading: string, head: string, m: Matchers): string[] {
  const docRunners = m.runners.filter((p) => p.kind === 'document' && !p.weak); const out: string[] = [];
  const stem = rel.split('/').pop()!.replace(/\.[^.]+$/, '');
  const where = [stem.replace(/[_.]+/g, ' ').replace(/-(?=\p{L})/gu, ' '), firstHeading, (/(?:document|doc)\.?\s*(?:no\.?|number|id|#)\s*[:|]?\s*([^\n]{2,40})/i.exec(head) ?? [])[1] ?? ''];
  where.forEach((text, i) => {
    if (!text || out.length) return;
    for (const p of docRunners) { const res = p.runner.run(text); if (res === 'timeout') continue; for (const h of res) { const n = cleanName(h.group ?? h.text); if (n) out.push(identKey(n)); } }
    if (!out.length && i === 2) { const lab = LABEL_NUMBER.exec(text); if (lab && !STD_BODY.test(lab[1]!)) out.push(identKey(`${lab[1]}-${lab[2]}`)); }
  });
  return [...new Set(out)];
}
const LABEL_NUMBER = /^\s*([A-Za-z]{2,5})[ _\u00a0-]?(\d{2,6}(?:-\d{1,3})?)(?![\w-])/;
const STD_BODY = /^(?:ISO|IEC|ASTM|ASME|ANSI|DIN|EN|BS|IEEE|NFPA|SAE|API|AWS|OSHA|UL|HTTP|UTF|COVID|RFC|ISBN)$/i;
/** Numbers a document seems to carry that are NOT written as LETTERS-digits: `SOP 114 Lockout.docx`, `wi_204_press.pdf`, `sop-114-lockout.md`, a first heading `WI 204 Press`. Only candidates (identifier keys): graphBuild.ts accepts one when the library writes the same number as LETTERS-digits somewhere, so "Section 4" or "Rev 2" never become numbers. */
export function weakOwnNumbers(rel: string, firstHeading: string): string[] {
  const stem = rel.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[_.]+/g, ' ');
  const out: string[] = []; const rx = /(?<![\p{L}\p{N}])([A-Za-z]{2,5})[ \u00a0-](\d{2,6}(?:-\d{1,3})?)(?![\p{L}\p{N}])(?!-\d)/gu;
  for (const text of [stem, firstHeading]) for (const h of text.matchAll(rx)) { if (STD_BODY.test(h[1]!)) continue; out.push(identKey(`${h[1]}-${h[2]}`)); }
  return [...new Set(out)];
}

// ---- headings ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const isLetter = (t: string | undefined): boolean => !!t && /^\p{L}$/u.test(t);
/** A letter-spaced heading ("S A F E T Y") joined: a run of three or more single letters separated by spaces becomes one word; two or more spaces between the letters of a run are a word boundary ("S A F E T Y   P R O C E D U R E" is "SAFETY PROCEDURE"). Anything else is left as it is. */
export function joinSpaced(raw: string): string {
  const parts = raw.split(/(\s+)/);   // token, separator, token, separator ...
  const out: string[] = []; let i = 0;
  while (i < parts.length) {
    if (i % 2 === 1 || !isLetter(parts[i])) { out.push(parts[i]!); i++; continue; }
    let j = i; const run: string[] = []; const gaps: string[] = [];
    while (j < parts.length && isLetter(parts[j])) { run.push(parts[j]!); if (isLetter(parts[j + 2])) gaps.push(parts[j + 1]!); j += 2; }
    if (run.length >= 3) { let w = run[0]!; for (let k = 1; k < run.length; k++) w += (gaps[k - 1]!.length >= 2 ? ' ' : '') + run[k]!; out.push(w); }
    else for (let k = 0; k < run.length; k++) { out.push(run[k]!); if (k < gaps.length) out.push(gaps[k]!); }
    i = j - 1;   // (the separator after the run's last letter is handled by the loop)
  }
  return out.join('');
}

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_ONLY = new RegExp(`^(?:(?:date|effective(?: date)?|issued|issue date|revised|revision date|printed|last (?:updated|revised))\\s*[:\\-]?\\s*)?(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+\\d{2,4}|${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{2,4}|${MONTH}\\.?\\s+\\d{4})$`, 'i');
const PAGE_OF = /(?<![\p{L}\p{N}])(?:page|pg|p)\.?\s*\d+\s*(?:of|\/|\\)\s*\d+(?![\p{L}\p{N}])/iu;
const PAGE_ONLY = /^(?:page|pg|p)\.?\s*\d+$/i;
const REV_ONLY = /^rev(?:ision)?\.?\s*[:#]?\s*[A-Za-z0-9]{1,3}(?:\.\d{1,2})?(?:\s*[,;|]?\s*(?:(?:page|pg)\b.*|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}))?$/i;
/** Is this heading a running header / footer line of a page, not a heading of the text: "Page 2 of 5", "Pg. 2 of 2" (alone or after other words: "Revision: A Pg. 2 of 2"), "Rev B", "Revision: A", or a line that is only a date? (A line repeated as a heading on many pages of one document is judged by graphBuild.ts, which can count it.) */
export function isRunningLine(name: string): boolean {
  const t = name.trim(); if (!t) return false;
  return PAGE_OF.test(t) || PAGE_ONLY.test(t) || REV_ONLY.test(t) || DATE_ONLY.test(t);
}
/** A passage text folded for comparing two copies of one document: lower case, no punctuation, one space. */
export const foldText = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
