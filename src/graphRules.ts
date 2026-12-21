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
/** A heading that is only a document number and a title (`SOP-114 Lockout Tagout`): `[the heading as the graph names it, the number as an identifier key, true = the number is written with a space]`. */
export type HeadingNumber = [string, string, true?];
export interface ChunkEx { k: string; t: string[]; s: number; e: number; f: Found[]; r: RefRaw[]; /** only a passage that starts with a heading line: the text of that heading (so a line repeated as a heading on many pages can be told from a real heading) */ hl?: string; /** only a passage under a heading that is a document number and a title: which headings of its trail (graphBuild.ts makes no topic of them: the document is that number) */ hn?: HeadingNumber[] }

// ---- names ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
const CLOSE_OF: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const OPEN_OF: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
/** The index of the bracket that closes the opener at `i` (-1 = none). */
function closerOf(t: string, i: number): number { const o = t[i]!; const c = CLOSE_OF[o]!; let d = 0; for (let j = i; j < t.length; j++) { if (t[j] === o) d++; else if (t[j] === c) { d--; if (d === 0) return j; } } return -1; }
/** Does the closer at `j` have its opener before it? */
function hasOpener(t: string, j: number): boolean { const c = t[j]!; const o = OPEN_OF[c]!; let d = 0; for (let k = j; k >= 0; k--) { if (t[k] === c) d++; else if (t[k] === o) { d--; if (d === 0) return true; } } return false; }
/** The index of the first opening bracket that is never closed (-1 = every bracket is balanced). */
function firstOpenBracket(t: string): number {
  const stack: Array<[string, number]> = [];
  for (let i = 0; i < t.length; i++) { const ch = t[i]!; if (CLOSE_OF[ch]) stack.push([ch, i]); else if (OPEN_OF[ch]) { const k = stack.map((x) => x[0]).lastIndexOf(OPEN_OF[ch]!); if (k >= 0) stack.splice(k, 1); } }
  return stack.length ? Math.min(...stack.map((x) => x[1])) : -1;
}
const EDGE_CHAR = /[\s*_`"'“”‘’«»<>#:;,.\-–—]/;
/** Punctuation and markup off both ends. A bracket is taken off an end only when it has no partner (`(draft` or `draft)`), or when one pair wraps the whole name (`(draft)`); `Retention period (30 days, renewable)` keeps its closing bracket. */
function trimEnds(s: string): string {
  let t = s;
  for (let guard = 0; guard < 60; guard++) {
    const before = t;
    while (t && EDGE_CHAR.test(t[0]!)) t = t.slice(1);
    while (t && EDGE_CHAR.test(t[t.length - 1]!)) t = t.slice(0, -1);
    if (!t) return t;
    const f = t[0]!; if (CLOSE_OF[f]) { const m = closerOf(t, 0); if (m < 0) t = t.slice(1); else if (m === t.length - 1) t = t.slice(1, -1); } else if (OPEN_OF[f]) t = t.slice(1);
    if (t) { const l = t[t.length - 1]!; if (CLOSE_OF[l]) t = t.slice(0, -1); else if (OPEN_OF[l] && !hasOpener(t, t.length - 1)) t = t.slice(0, -1); }
    if (t === before) break;
  }
  return t;
}
/** A name as the graph keeps it: one line, no control or bidirectional characters, no markup characters at the ends, at most 80 characters, and never an unbalanced bracket: a pair inside the name stays whole (`Retention period (30 days, renewable)`), an opening bracket that is never closed (a name cut short) is dropped with what follows it (`Retention period`). */
export function cleanName(s: string): string {
  let t = trimEnds(s.normalize('NFKC').replace(CONTROL, ' ').replace(/\s+/g, ' '));
  if (t.length > 80) t = t.slice(0, 80);
  for (let guard = 0; guard < 20; guard++) { t = trimEnds(t); const i = firstOpenBracket(t); if (i < 0) break; t = t.slice(0, i); }
  return t;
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
const ARTICLES = new Set(['a', 'an', 'the']);
/** A name that ends on one of these is a piece of a longer phrase ("Terms of"); not "a" or "an" ("Class A", "Vitamin A"). */
const ENDS_CUT = new Set(['of', 'and', 'the', 'for', 'to', 'in', 'on', 'by', 'with', 'or', 'per', 'from', 'at', 'as', 'is', 'are']);
const PRONOUN_START = new Set(['this', 'that', 'these', 'those', 'its', 'our', 'your', 'their', 'my', 'his', 'her', 'there', 'here', 'it', 'they', 'we', 'you']);
/** A lower-case function word first is a piece of a sentence ("of the press", "when used"); the same word with a capital in a title ("In-Process Inspection", "On Hold") can begin a name. */
const LOWER_FUNCTION_START = new Set(['of', 'and', 'or', 'for', 'to', 'in', 'on', 'by', 'with', 'from', 'at', 'as', 'if', 'when', 'while', 'since', 'because', 'although', 'unless', 'until', 'than', 'then', 'not', 'is', 'are', 'was', 'were', 'be', 'been', 'into', 'per', 'after', 'before', 'about', 'but', 'so']);
const PARTICIPLE_PREP = new Set(['from', 'to', 'in', 'on', 'at', 'by', 'with', 'since', 'until', 'after', 'before', 'for', 'under', 'over', 'between', 'as', 'than', 'into', 'when', 'if', 'during']);
const AUX_WORDS = new Set(['is', 'are', 'was', 'were', 'has', 'have', 'had', 'will', 'would', 'can', 'could', 'should', 'must', 'shall', 'does', 'did']);
/** What may follow an imperative verb in a phrase that is an instruction: "Check the seals", "Verify all", "Turn on it". */
const DETERMINER_AFTER_VERB = new Set(['the', 'a', 'an', 'all', 'each', 'every', 'any', 'your', 'this', 'that', 'these', 'those', 'it', 'them', 'to', 'if', 'both', 'at', 'in', 'on', 'with', 'before', 'after', 'for', 'only', 'no', 'not', 'out', 'up', 'off']);
/** Verbs that are verbs only (not also a noun such as check, set, test, build, run, change): a name that starts with one of them and has another word is an instruction, not a term. */
const UNAMBIGUOUS_VERBS = new Set(('enable disable use click select enter go make create add remove delete install configure ensure verify apply paste choose pick download upload submit avoid do dont never always keep follow wait try execute invoke specify provide replace navigate visit refer consult include exclude isolate confirm collect ask tell remember please let deploy').split(/\s+/));
/** The last word of the name of a role: a job title is not a term of the library. */
const ROLE_WORDS = new Set(['lead', 'leader', 'manager', 'supervisor', 'operator', 'engineer', 'inspector', 'technician', 'officer', 'director', 'coordinator', 'administrator', 'approver', 'reviewer', 'auditor', 'specialist', 'analyst', 'foreman', 'superintendent', 'planner', 'buyer', 'clerk', 'representative', 'assistant', 'associate', 'executive']);
/** Words that, before a role word, make a job title (`Shift Lead`, `Quality Manager`, `Press Operator`); a name with another word in front (`Boolean Operator`) is not one. */
const ROLE_QUALIFIERS = new Set(['shift', 'quality', 'production', 'maintenance', 'safety', 'team', 'line', 'project', 'plant', 'site', 'area', 'department', 'process', 'senior', 'junior', 'chief', 'general', 'assistant', 'deputy', 'operations', 'warehouse', 'engineering', 'manufacturing', 'inspection', 'material', 'materials', 'supply', 'customer', 'account', 'sales', 'press', 'machine', 'floor', 'lead', 'group', 'unit', 'section', 'division', 'program', 'programme', 'product', 'test', 'laboratory', 'lab', 'document', 'compliance', 'training', 'health', 'environment']);
/** The names of the kinds of document a library holds (singular, lower case); the name of a kind is not a defined term of the library. */
const DOCUMENT_KINDS = new Set(['work instruction', 'standard operating procedure', 'sop', 'procedure', 'policy', 'form', 'record', 'manual', 'specification', 'checklist', 'template', 'instruction', 'guideline', 'job aid', 'work order', 'handbook', 'report', 'plan', 'memo', 'protocol', 'quality manual', 'quality policy']);
/** The last word of the name of a family of processes or products. */
const PROCESS_FAMILY = new Set(['process', 'processes', 'family', 'families']);

/** Why a name is not the name of a defined term (undefined = it can be one). A term is a noun phrase: it does not start with an article, a pronoun or a lower-case function word, is not a verb in the imperative ("Check the seals"), is not a piece of a sentence ("Changed from X and earlier", "Operator is responsible") and is not cut off ("Terms of"). Applied to every way a term is found, whatever the cue. Roles, kinds of document and process families are not refused here: see `weakNameProblem`. */
export function termNameProblem(name: string): string | undefined {
  const words = name.split(/\s+/).filter(Boolean); if (!words.length) return 'empty';
  const w0 = words[0]!; const k0 = w0.toLowerCase(); const last = words[words.length - 1]!.toLowerCase();
  if (ARTICLES.has(k0)) return 'starts with an article';
  if (PRONOUN_START.has(k0)) return 'starts with a pronoun or a demonstrative';
  if (/^\p{Ll}/u.test(w0) && LOWER_FUNCTION_START.has(k0)) return 'starts with a lower-case function word';
  if (words.length >= 2 && /^\p{L}{2,}ed$/iu.test(w0) && PARTICIPLE_PREP.has(words[1]!.toLowerCase())) return 'a piece of a sentence';
  if (words.length >= 3 && words.slice(1).some((x) => AUX_WORDS.has(x.toLowerCase()))) return 'a piece of a sentence';
  if (words.length >= 2 && ENDS_CUT.has(last)) return 'cut off at a function word';
  if (words.length >= 2 && IMPERATIVE.has(k0)) { if (DETERMINER_AFTER_VERB.has(words[1]!.toLowerCase())) return 'an imperative phrase'; if (UNAMBIGUOUS_VERBS.has(k0)) return 'starts with a verb'; }
  return undefined;
}
/** A name that is a WEAK term: the name of a role (`Shift Lead`, `Operator`), of a kind of document (`Work Instruction`) or of a process family (`Receiving Process`). Such names are headings and job titles far more often than definitions, but a glossary does define them: they count as terms only inside a glossary section or a glossary table, or with a strong cue (`means`, `is a / an / the`, `is defined as`, `refers to`, `stands for`, or an abbreviation with its words). A technical name that merely ends on a role word (`Boolean Operator`) is none of the three: only a role word alone, or after a word that names a place or a kind of job (`Quality Manager`), is a role. */
export function weakNameProblem(name: string): string | undefined {
  const words = name.split(/\s+/).filter(Boolean); if (!words.length) return undefined;
  const lw = words.map((x) => x.toLowerCase()); const last = lw[lw.length - 1]!;
  if (ROLE_WORDS.has(last) && lw.slice(0, -1).every((x) => ROLE_QUALIFIERS.has(x))) return 'the name of a role';
  const kind = lw.join(' ');
  if (DOCUMENT_KINDS.has(kind) || DOCUMENT_KINDS.has(kind.replace(/^(?:controlled|quality)\s+/, '')) || DOCUMENT_KINDS.has(kind.replace(/s$/, ''))) return 'the name of a kind of document';
  if (words.length >= 2 && PROCESS_FAMILY.has(last)) return 'the name of a process family';
  return undefined;
}
const okTerm = (name: string, weakOk = false): boolean => {
  if (name.length < 2 || name.length > 60) return false;
  const words = name.split(/\s+/); if (words.length > 6) return false;
  if (!/\p{L}/u.test(name)) return false;
  const k = name.toLowerCase(); if (STOP_TERMS.has(k) || FIELD_LABELS.test(name)) return false;
  if (looksLikePerson(name)) return false;
  if (termNameProblem(name)) return false;
  if (!weakOk && weakNameProblem(name)) return false;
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
const STRONG_START = /^(?:(?:means|denotes|describes|represents)\b|(?:is|are)\s+(?:a|an|the)\b|(?:is|are)\s+defined\s+as\b|refers?\s+to\b|stands?\s+for\b)/i;
const ARTICLE_START = /^(?:a|an|the)\s/i;
/** How the text after a label's colon backs the label as a definition: `strong` = it says so (means, is a / an / the, is defined as, refers to, stands for, or it spells out the abbreviation); `article` = it starts with an article (a weak sign: "**Deploy note**: A restart is needed" starts with one); undefined = no sign, or an instruction. */
export function definitionCue(name: string, rest: string): 'strong' | 'article' | undefined {
  const t = rest.trim().replace(/^[("'“*_`\s]+/, ''); if (isInstruction(t)) return undefined;
  if (STRONG_START.test(t)) return 'strong';
  if (/^[A-Z][A-Z0-9/.&-]{1,11}$/.test(name)) {   // `SPC: Statistical Process Control` (the words are the initials of the abbreviation)
    const words = t.replace(/[^\p{L}\p{N}'’\s/-]+/gu, ' ').split(/\s+/).filter(Boolean); const want = name.replace(/[^A-Z0-9]/g, '');
    for (let n = Math.max(1, want.length - 1); n <= Math.min(words.length, want.length + 3); n++) { const c = words.slice(0, n); if (c.map((x) => x[0]!.toUpperCase()).join('') === want || c.filter((x) => !FUNCTION_WORDS.has(x.toLowerCase())).map((x) => x[0]!.toUpperCase()).join('') === want) return 'strong'; }
  }
  return ARTICLE_START.test(t) ? 'article' : undefined;
}
/** Does the text after the colon read as a definition of `name`: it starts with an article or "means", "is a / an / the", "refers to", "stands for", or it spells out the abbreviation `name` (its initials)? */
export function readsAsDefinition(name: string, rest: string): boolean { return definitionCue(name, rest) !== undefined; }
/** Words that start a statement about a state or a value, not a definition: "**PRIVATE**: Only the owner can read it", "**Unset**: no value is stored", "**Running total**: shown in the footer". */
const STATE_START = new Set(['only', 'also', 'shown', 'displayed', 'visible', 'hidden', 'enabled', 'disabled', 'optional', 'required', 'default', 'defaults', 'yes', 'no', 'true', 'false', 'none', 'off', 'on', 'not', 'if', 'when', 'per', 'see', 'as', 'currently', 'always', 'never', 'otherwise', 'unless', 'except']);
const startsWithState = (rest: string): boolean => STATE_START.has(rest.trim().toLowerCase().replace(/^[("'“*_`\s]+/, '').split(/[\s,;:]+/)[0] ?? '');
/** A defining clause: at least three words, and not an instruction ("level of service for one customer group"; not "no value"). */
const isClause = (rest: string): boolean => rest.trim().split(/\s+/).filter(Boolean).length >= 3 && !isInstruction(rest);
/** One bold word in capitals such as PRIVATE, UNSET or READONLY (six letters or more): a value of a setting, not a term. An abbreviation is shorter, and one that is spelled out has a strong cue. */
const isConstantLike = (name: string): boolean => /^[A-Z][A-Z0-9_]{5,}$/.test(name);
/** Is a label with this text after it, as one line of a list, a table or a bold label, a definition? `where` says how sure the place is: inside a glossary an instruction never is one, and anything else needs a clause or a cue; outside a glossary a name of one word needs a strong cue (an article is not enough: "**Host**: the machine to connect to" is a setting), a name of several words needs a cue. A constant in capitals needs a strong cue wherever it stands. */
function labelIsDefinition(name: string, rest: string, glossary: boolean): boolean {
  const cue = definitionCue(name, rest); const one = !/\s/.test(name);
  if (isConstantLike(name) && cue !== 'strong') return false;
  if (glossary) { if (isInstruction(rest) || (cue === undefined && startsWithState(rest))) return false; return !one || cue !== undefined || isClause(rest); }
  return cue === 'strong' || (cue === 'article' && !one);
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
    if (rest.trim().length < 12 || !okTerm(name, glossary || definitionCue(name, rest) === 'strong')) continue;
    if (!labelIsDefinition(name, rest, glossary)) continue;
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
        if (okTerm(name, true)) out.push({ kind: 'term', name, aliases: [abbr], pos: m.index ?? 0, def: true });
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
    if (next && isSeparatorRow(next) && !isSeparatorRow(cells)) { const h = (cells[0] ?? '').toLowerCase(); abbrCol = /^(?:abbreviation|acronym|abbr\.?)s?$/.test(h); const h2 = (cells[1] ?? '').toLowerCase(); termCol = /^(?:term|word|keyword)s?$/.test(h) || (h === 'name' && /^(?:definition|meaning|explanation)s?$/.test(h2)) || abbrCol; continue; }
    if (isSeparatorRow(cells) || cells.length < 2) continue;
    if (!termCol && !glossary) continue;
    const first = plainCell(cells[0]!); const second = plainCell(cells[1]!);
    if (abbrCol && /^[A-Z][A-Z0-9/.&-]{1,11}$/.test(first) && second && second.split(/\s+/).length <= 8) {
      if (okTerm(second, true)) out.push({ kind: 'term', name: second, aliases: [first], pos: here, def: true });
    } else if (okTerm(first, true) && second.length >= 8 && !(isConstantLike(first) && definitionCue(first, second) !== 'strong') && (definitionCue(first, second) !== undefined || (!startsWithState(second) && (/\s/.test(first) || isClause(second))))) out.push({ kind: 'term', name: first, pos: here, def: true });
  }
}

/** `"Term" means ...` anywhere, and `Term means ...` at the start of a sentence (one to five words, not a pronoun). */
function means(text: string, out: Found[]): void {
  const verb = '(?:means|shall mean|is defined as|are defined as|is the term for)';
  for (const m of text.matchAll(new RegExp(`["“]([\\p{L}][\\p{L}\\p{N} '’/-]{1,50}?)["”]\\s+${verb}\\b`, 'gu'))) { const name = cleanName(m[1]!); if (okTerm(name, true)) out.push({ kind: 'term', name, pos: m.index ?? 0, def: true }); }
  for (const m of text.matchAll(new RegExp(`(?:^|[.!?]\\s+|\\n)(?:\\*\\*|__)?(\\p{Lu}[\\p{L}\\p{N}'’/-]*(?:[ \\t]+[\\p{L}\\p{N}'’/-]+){0,4}?)(?:\\*\\*|__)?[ \\t]+${verb}\\b`, 'gu'))) {
    const name = cleanName(m[1]!); if (NOT_A_SUBJECT.has(name.split(/\s+/)[0]!.toLowerCase()) || /^(?:the|a|an)\s/i.test(name) || !okTerm(name, true)) continue;
    out.push({ kind: 'term', name, pos: (m.index ?? 0) + m[0].indexOf(m[1]!), def: true });
  }
}

/** `Term: definition` lines, only inside a glossary section. */
function plainDefinitions(text: string, out: Found[]): void {
  for (const m of text.matchAll(/^[ \t]*(?:[-*+][ \t]+)?(\p{Lu}[^:\n|]{1,50}?)[ \t]*[:–—][ \t]+(\S[^\n]{10,})$/gmu)) {
    const raw = m[1]!.replace(/[*_`]/g, ''); if (firstOpenBracket(raw) >= 0) continue;   // ("Mix (ratio 1:2): ..." is cut inside its brackets: not a name)
    const name = cleanName(raw); if (okTerm(name, true) && !/^(?:https?|mailto|see|note|example)$/i.test(name) && labelIsDefinition(name, m[2]!, true)) out.push({ kind: 'term', name, pos: m.index ?? 0, def: true });
  }
}

/** The text with the target of every Markdown link blanked out (a file name in a link is a reference, not a document number mentioned in the prose). Same length, so positions still fit the passage. */
const blankLinkTargets = (text: string): string => text.replace(/\]\(([^)\n]{0,300})\)/g, (m) => '](' + ' '.repeat(m.length - 3) + ')');

const HEADING_LINE = /^(?:#{1,6}|={1,6})\s+(.*\S)\s*#*\s*$/;
const SECTION_REF = /\b(?:see|per|refer(?:ring)?\s+to|in\s+accordance\s+with|as\s+(?:per|described\s+in)|according\s+to)\s+(?:also\s+)?(?:the\s+)?(?:section|clause|paragraph|§)\s*(\d{1,3}(?:\.\d{1,3}){0,4})\b(?!\s+of\b)/gi;
const LINK = /\[([^\]\n]{0,200})\]\(\s*<?([^)\s>]{1,300})>?(?:\s+"[^"\n]*")?\s*\)/g;

export interface Matchers { runners: Array<{ kind: string; runner: PatternRunner; builtin: boolean; /** the built-in space form of a document number */ weak?: true }>; /** what the rules found in a heading, by its text (one heading stands over many passages) */ heads?: Map<string, HeadingNumber | null>; }
/** One runner per pattern: built-in ones run directly, configured ones in the guarded context (graphRegex.ts). */
export function makeMatchers(s: GraphSettings): Matchers {
  return { heads: new Map(), runners: s.patterns.map((p) => ({ kind: p.kind, builtin: p.builtin, ...(p.weak ? { weak: true as const } : {}), runner: p.builtin ? directRunner(p.source, p.flags) : guardedRunner(p.source, p.flags) })) };
}

/** Is this heading only a document number and a title (`SOP-114 Lockout Tagout`, `WI-0021: Press set-up`, `SOP-114`)? The number must stand at the very start of the heading (the built-in patterns and the configured ones of kind `document`; the space form is flagged, graphBuild.ts accepts it only where the library also writes the number with a hyphen), and what follows it is a title of at most 12 words. */
function headingNumber(heading: string, m: Matchers, timeouts: Set<number>): HeadingNumber | null {
  const name = cleanName(joinSpaced(heading)); if (!name) return null;
  const memo = m.heads; if (memo?.has(name)) return memo.get(name)!;
  let best: HeadingNumber | null = null;
  m.runners.forEach((p, idx) => {
    if (p.kind !== 'document') return; if (best && !best[2] && p.weak) return;
    const res = p.runner.run(name); if (res === 'timeout') { timeouts.add(idx); return; }
    for (const h of res) {
      const raw = h.group ?? h.text; const at = h.group !== undefined ? h.index + Math.max(0, h.text.indexOf(h.group)) : h.index; if (at !== 0) continue;
      const rest = name.slice(raw.length).replace(/^[\s:–—.\-|)]+/, ''); if (rest.split(/\s+/).filter(Boolean).length > 12) continue;
      const num = cleanName(raw); if (!num) continue;
      if (!best || (best[2] && !p.weak)) best = p.weak ? [name, identKey(num), true] : [name, identKey(num)];
    }
  });
  memo?.set(name, best); return best;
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
  const hn: HeadingNumber[] = []; for (const h of trail) { const x = headingNumber(h, m, timeouts); if (x) hn.push(x); }
  return { k: key, t: trail, s: c.start, e: c.end, f: found, r: refs, ...(hm ? { hl: cleanName(hm[1]!).slice(0, 120) } : {}), ...(hn.length ? { hn } : {}) };
}

/** The labels that introduce a document's own number in its first lines: `Document No:`, `Doc. No.`, `Document Number`, `Document ID`, `Document Code`, `Document Ref`, `Doc Control No`, and the same with the kind of document (`Procedure No.`, `Policy Number`, `Form No`, `SOP No`, `Instruction ID`). A bare `Reference:` is not one (it usually names ANOTHER document). */
const OWN_NUMBER_LABEL = /\b(?:(?:document|doc)\.?\s*(?:control\s*)?(?:no\.?|nr\.?|number|num\.?|id|code|ident(?:ifier)?|ref(?:erence)?\.?|#)|(?:procedure|policy|form|instruction|specification|record|sop|work instruction|wi)\.?\s*(?:no\.?|nr\.?|number|id|code|#))\s*[:|=#.-]?\s*([^\n]{2,40})/i;
/** The number a document carries itself: the first document number in its file name, its first heading, a "Document no." line near the top (the labels of OWN_NUMBER_LABEL; after that label a number may also be written with a space or an underscore: `Document No: WI 204`; the label makes it safe), or, when none of these has one, a first line that begins or ends with one (a title written as a plain line: `SOP-114 Lockout Tagout`, `Lockout Tagout - SOP-114`, `Lockout Tagout (SOP-114)`). Numbers in other forms are `weakOwnNumbers`. */
export function ownNumbers(rel: string, firstHeading: string, head: string, m: Matchers): string[] {
  const docRunners = m.runners.filter((p) => p.kind === 'document' && !p.weak); const out: string[] = [];
  const stem = rel.split('/').pop()!.replace(/\.[^.]+$/, '');
  const titleLine = (head.split('\n').map((l) => l.replace(/^\s*#{1,6}\s+/, '').replace(/[*_`]/g, '').trim()).find((l) => l.length > 0) ?? '');   // (a title line is short: a long first line is a sentence)
  const title = titleLine.length <= 100 ? titleLine : '';
  const where = [stem.replace(/[_.]+/g, ' ').replace(/-(?=\p{L})/gu, ' '), firstHeading, (OWN_NUMBER_LABEL.exec(head) ?? [])[1] ?? '', title];
  where.forEach((text, i) => {
    if (!text || out.length) return;
    for (const p of docRunners) {
      const res = p.runner.run(text); if (res === 'timeout') continue;
      for (const h of res) {
        if (i === 3) { const at = h.group !== undefined ? h.index + Math.max(0, h.text.indexOf(h.group)) : h.index; const raw = h.group ?? h.text; const atStart = /^[\s([]*$/.test(text.slice(0, at)); const atEnd = /[-–—:|([]\s*$/.test(text.slice(0, at)) && /^[\s)\]]*$/.test(text.slice(at + raw.length)); if (!atStart && !atEnd) continue; }   // (in a title line only a number at the start of it, or at its end after a dash, a colon or a bracket, is the document's own: "Lockout (SOP-114)", not "Lockout per SOP-114 rules" or a sentence that ends with a number)
        const n = cleanName(h.group ?? h.text); if (n) out.push(identKey(n));
      }
    }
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

const LETTER_TOKEN = /^([("'“‘«[{]*)(\p{L})([)"”’'»\]}:;,.!?]*)$/u;
/** A letter-spaced heading ("S A F E T Y") joined: a run of three or more single letters separated by spaces becomes one word. The gap that is the narrowest in the run is the space between letters of one word; a gap two or more spaces wider is a word boundary ("S A F E T Y   P R O C E D U R E" is "SAFETY PROCEDURE"; "S  A  F  E  T  Y", spaced by two everywhere, is "SAFETY"); a gap one wider is a word boundary only when a word of three letters or more stands on one side and a single letter or another word of three on the other ("S A F E T Y  R U L E S" and "P A R T  A" split; "S A  F E T Y" does not, the odd gap is noise). A bracket or a punctuation mark on the first or last letter stays where it was ("S A F E T Y:", "(S A F E T Y)"). Anything else is left as it is. */
export function joinSpaced(raw: string): string {
  const parts = raw.split(/(\s+)/);   // token, separator, token, separator ...
  const out: string[] = []; let i = 0;
  while (i < parts.length) {
    const first = i % 2 === 0 ? LETTER_TOKEN.exec(parts[i]!) : null;
    if (!first) { out.push(parts[i]!); i++; continue; }
    const toks = [first]; const gaps: string[] = []; let j = i;
    while (!toks[toks.length - 1]![3] && j + 2 < parts.length) { const nx = LETTER_TOKEN.exec(parts[j + 2]!); if (!nx || nx[1]) break; toks.push(nx); gaps.push(parts[j + 1]!); j += 2; }
    if (toks.length < 3) { out.push(parts[i]!); i++; continue; }   // (too short to be letter-spacing; the next token is looked at on its own)
    const d = Math.min(...gaps.map((g) => g.length)); const cut = gaps.map((g) => g.length >= d + 2);
    const stretches: Array<[number, number]> = []; let from = 0; cut.forEach((c, k) => { if (c) { stretches.push([from, k + 1]); from = k + 1; } }); stretches.push([from, toks.length]);
    for (const [a, b] of stretches) {
      let segStart = a;
      for (let g = a; g < b - 1; g++) {
        if (gaps[g]!.length !== d + 1) continue;
        const left = g - segStart + 1; const right = b - (g + 1);
        if ((left >= 3 && (right >= 3 || right === 1)) || (right >= 3 && left === 1)) { cut[g] = true; segStart = g + 1; }
      }
    }
    let w = toks[0]![1]! + toks[0]![2]!; for (let k = 1; k < toks.length; k++) w += (cut[k - 1] ? ' ' : '') + toks[k]![2]!;
    out.push(w + toks[toks.length - 1]![3]!); i = j + 1;   // (the separator after the run is handled by the loop)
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
