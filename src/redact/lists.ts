// COPIED from packages/redact/src/lists.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** TWO LISTS THAT NO OTHER RULE OPENS (0.14.3): a list under a line that is only a password label, or under a sentence that leads in to one, and a spreadsheet column under a password cell. These rules ONLY ADD spans to what
 *  the other rules find; they take nothing away and change no other rule. A list OPENS only with two entries of one form; an opened list ends only at a structural end. */
import { cellsOfLine, endsBlock, headerClass, headingLabel, leadInLine, leadLabel, normalizeHeader, setextDepth, type Block, type Span } from './rules.js';

// ---- lines that hold no value ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** The lines that hold no value of their own, so that none of them is a list's first entry: a non-breaking-space or other entity, a tag, a comment, a code fence, "as follows", "here they are", "these are", a group line that
 *  ends in a colon, a table's header or rule, a bare list number (also in brackets), a picture, a note in brackets with no digit and no symbol in it, punctuation only (a blank line is one of these). (For a clearance a line
 *  taken for one of these in error is only held together with the line after it: more stays masked, never less.) */
const ENTITY = /&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,30});/gi;
const INTRODUCES = /^(?:(?:these|they|it|which) (?:is|are) )?(?:as follows|as below|see below|listed below|shown below|below|the following|following|as shown(?: below)?)$/i;
const HERE = /^(?:here (?:they|it) (?:are|is)|here (?:are|is)(?: they| them)?|these are(?: they| them)?)$/i;
const PICTURE = /^!\[[^\]\n]{0,200}\]\([^)\n]{0,400}\)$/;
const WORDS_IN_BRACKETS = /^\(\p{L}+(?:(?:['’-]|[,.;:]? )\p{L}+){0,11}[,.;:]?\)$/u;   // (a separator between the words is required: no run is split two ways)
export function fillers(lines: readonly string[]): (n: number) => boolean {
  let commented: Set<number> | undefined;
  /** the lines that a comment over several lines holds whole */
  const inComment = (): Set<number> => {
    const out = new Set<number>(); let open = false;
    for (let i = 0; i < lines.length; i++) { const l = lines[i]!; const rest = open ? (l.includes('-->') ? l.slice(l.indexOf('-->') + 3) : '') : l; if (open && !rest.trim()) out.add(i); if (open && l.includes('-->')) open = false; if (rest.lastIndexOf('<!--') > rest.lastIndexOf('-->')) open = true; }
    return out;
  };
  return (n) => {
    const line = lines[n]!.replace(/\r$/, ''); if (line.length > 2000) return false;
    if (/^[ \t>]*(?:```|~~~)/.test(line) || (commented ??= inComment()).has(n)) return true;
    const t = line.replace(/<!--.*?(?:-->|$)/g, ' ').replace(/<\/?[A-Za-z][^<>]{0,200}>/g, ' ').replace(ENTITY, ' ').replace(/[*_`]/g, '').trim();
    if (!/[\p{L}\p{N}]/u.test(t) || t.endsWith(':') || /^(?:[-+>] ?)?(?:\d{1,3}|[A-Za-z])[.)]$/.test(t)) return true;
    if (/^(?:[-+>] ?)?\(\d{1,3}\)$/.test(t) || PICTURE.test(line.trim()) || WORDS_IN_BRACKETS.test(t)) return true;
    const said = t.replace(/^[-+>(] ?|[\s.…:)-]+$/g, '');
    if (INTRODUCES.test(said) || HERE.test(said)) return true;
    return t.startsWith('|') && /^\s*\|?\s*:?-{2,}/.test(lines[n + 1] ?? '');
  };
}

// ---- which line opens a list ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** EVERY FORM THAT OPENS A LIST, closed: the matchers below are built from this table and from nothing else, and the README prints it (a test compares the two). `line`: a line that ends in it opens the list under it, and a
 *  cell that holds it opens its column. Else it is a singular, which opens a column only. (In a form, a space may also be `-` or `_`; upper and lower case are the same. The `_` spellings are read by a second walk: `underscoreOpener`.) */
export const OPENER_FORMS: ReadonlyArray<{ readonly form: string; readonly line: boolean }> = [
  ...['passwords', 'pass words', 'passcodes', 'pass codes', 'passphrases', 'pass phrases', 'logins', 'log-ins',
    'password details', 'password data', 'password list', 'password table', 'password sheet', 'password register',
    'passcode details', 'passcode data', 'passcode list', 'passcode table', 'passcode sheet', 'passcode register',
    'login details', 'login data', 'login list', 'login table', 'login sheet', 'login register',
    'log-in details', 'log-in data', 'log-in list', 'log-in table', 'log-in sheet', 'log-in register',
    'login credentials', 'log-in credentials', 'admin credentials', 'user credentials', 'access credentials', 'system credentials'].map((form) => ({ form, line: true })),
  ...['password', 'pass word', 'passcode', 'pass code', 'passphrase', 'pass phrase', 'passwort', 'kennwort'].map((form) => ({ form, line: false })),
];
const patternOf = (forms: ReadonlyArray<{ form: string }>): string => `(?:${[...forms].sort((a, b) => b.form.length - a.form.length).map((f) => f.form.replace(/ /g, '[ _-]')).join('|')})`;
const MANY = patternOf(OPENER_FORMS.filter((f) => f.line));
const ENDS_IN_MANY = new RegExp(String.raw`(?<![\p{L}])${MANY}$`, 'iu');
const HOLDS_MANY = new RegExp(String.raw`(?<![\p{L}])${MANY}(?![\p{L}])`, 'iu');
/** THE VERBS THAT MAKE A LEAD-IN A SENTENCE, closed (the README prints them). `can`, `may`, `will` and `might` only in lower case (`May`, `Will` are also names). The words that only point downwards ("as follows",
 *  "listed below") hold no verb of this list: they are taken out first. */
const VERB = /(?<![\p{L}])(?:[Ii]s|[Aa]re|[Ww]as|[Ww]ere|[Hh]as|[Hh]ave|[Hh]ad|[Dd]oes|[Dd]id|[Cc]ould|[Ww]ould|[Ss]hall|[Ss]hould|[Mm]ust|[Ff]ollow|can|may|will|might)(?![\p{L}'’])/u;
const POINTS_DOWN = /(?<![\p{L}])(?:as follows|as below|(?:listed|shown|given) below|the following)(?![\p{L}])/giu;
export const hasVerb = (text: string): boolean => VERB.test(text.replace(POINTS_DOWN, ' '));
/** A sentence that leads in to what stands under it. ("is" alone is not here: the other rules read "… the password is".) */
export const LEADS_IN = /(?<![\p{L}])(?:are|(?:are|is) (?:as follows|as below|listed below|shown below|given below|the following))[.…]?[ \t]*[*_"'”’)\]]*$/iu;
/** (with no verb, the words that point downwards are set aside: "Passwords as follows" is a label) */
const AS_FOLLOWS = /[ \t]+(?:as follows|as below|listed below|shown below|given below|below)[ \t]*$/i;
export interface ListOpener { sentence: boolean }
/** A line that is only a password label of at most six words that ends in a plural or list word (bold or not, with a heading mark or not, no colon), or a sentence that holds such a word and ends "… are", "… are as follows",
 *  "… are listed below". A line that ends in a colon is left to the other rules. */
export function listOpener(line: string): ListOpener | undefined {
  if (line.length > 300 || !HOLDS_MANY.test(line)) return undefined;
  const t = line.trim().replace(/^(?:(?:[-*+]|>|\d{1,3}(?:\.\d{1,3}){0,4}[.)]?)[ \t]+|>[ \t]*|#{1,6}[ \t]+)+/, '').replace(/[ \t#]+$/, '').replace(/[*_`]/g, '').trim();
  if (!t || t.startsWith('|') || /[:=]$/.test(t)) return undefined;
  if (LEADS_IN.test(t)) return { sentence: true };
  const core = t.replace(/\([^()]{0,80}\)/g, ' ').trim().replace(AS_FOLLOWS, '').replace(/[ \t]+\d{1,4}$/, '').trim();
  if (core.split(/\s+/).length > 6 || !ENDS_IN_MANY.test(core) || /[.!?][ \t]*$/.test(t)) return undefined;
  return { sentence: hasVerb(core) };
}

// ---- the entries under it --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** (group 1: how far in a list item stands) */
const ITEM = /^([ \t]{0,40})(?:[-*+]|\d{1,3}[.)])[ \t]/;
const MARK = /^[ \t]{0,12}(?:(?:(?:[-*+]|\d{1,3}[.)])[ \t]{1,4}|>[ \t]{0,4}))?/;
const NAME_MARK = /->|=>|→|:(?!\/\/)|=|\||(?<=[ \t])(?:[-–—]|\/)(?=[ \t])/;
/** Names of lines about the document itself: no entry of a list. */
const ABOUT_THE_DOCUMENT = /^(?:version|revision|rev\.?|date|page|owner|author|status|chapter|section|updated|last updated|document|doc|title|issue|note|see|step \d+|problem|symptom|cause|remedy|solution)$/i;
const NOT_A_VALUE = /^(?:\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):.*|\$\{[^}]*\}|\$\([^)]*\)|\$[A-Z_]{2,}|<[A-Za-z_ -]*>|\{\{.*\}\}|.*:\/\/.*|[.~]?(?:\/[\w.-]+){2,}\/?|[A-Z]+(?:_[A-Z]+)+|v?\d+(?:\.\d+)+|\d{1,4}([./-])\d{1,2}\1\d{1,4}|\d{1,2}:\d{2}(?::\d{2})?|(?:19|20)\d\d|\d{1,2}|.*\.(?:txt|md|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|png|jpe?g|html?))$/i;
const bare = (v: string): string => v.replace(/^(?:\*\*|__|[`"'“‘(\[])+/, '').replace(/(?:\*\*|__|[`"'”’.,;:)\]])+$/, '');
/** A token that is hardly an ordinary word: a digit, a symbol, or mixed case inside; not a date, a version, a path, an address of the web, a year or a number of one or two digits. */
export function looksLikeAValue(token: string): boolean {
  if (token.length > 200) return false; const v = bare(token); if (v.length < 3 || NOT_A_VALUE.test(v)) return false;
  return /\d|[!@#$%^&*+=?~{}\\£€§]/.test(v) || (/.[A-Z]/.test(v) && /[a-z]/.test(v));
}
interface Entry { form: 'named' | 'token' | 'row'; /** places in the line */ spans: Array<[number, number]>; /** it has the shape of a value */ strong: boolean; /** alone it would not make a list one (a plain word on its own line) */ weak: boolean }
const CONNECTS = /^(?:\/|\||&|,|;|-|–|—|->|=>|→|or|and)$/i;
/** `text` without the blanks at its end (walked from the end: a pattern is retried along every run of blanks inside a line, which took seconds on a long one). */
const trimBlanksAtEnd = (text: string): string => { let b = text.length; while (b > 0 && (text[b - 1] === ' ' || text[b - 1] === '\t' || text[b - 1] === '\r')) b--; return text.slice(0, b); };
function namedEntry(line: string, from: number): Entry | undefined {
  const body = trimBlanksAtEnd(line.slice(from)); if (body.length > 300) return undefined;
  const open = body.replace(/\([^()]{0,200}\)/g, (m) => ' '.repeat(m.length));
  const m = NAME_MARK.exec(open); if (!m) return undefined;
  const name = open.slice(0, m.index).replace(/[*_`]/g, '').trim(); if (!name || name.split(/\s+/).length > 6 || ABOUT_THE_DOCUMENT.test(name)) return undefined;
  const after = m.index + m[0].length;
  const tokens = open.slice(after).split(/\s+/).map(bare).filter((x) => x && !CONNECTS.test(x)); if (!tokens.length || tokens.length > 3) return undefined;
  const strong = tokens.some(looksLikeAValue);
  if (!strong && (tokens.length > 1 ? !/(?:^|\s)\/(?:\s|$)/.test(open.slice(after)) : /^\p{L}+$/u.test(tokens[0]!) && /[.!?]$/.test(open.trimEnd()))) return undefined;
  let a = from + after; let b = from + body.length;
  while (a < b && /[ \t*_]/.test(line[a]!)) a++;
  while (b > a && /[*_]/.test(line[b - 1]!)) b--;
  return b > a ? { form: 'named', spans: [[a, b]], strong, weak: false } : undefined;
}
function tokenEntry(line: string, from: number): Entry | undefined {
  const body = line.slice(from).trim(); if (/\s/.test(body) || body.length > 200) return undefined;
  const v = bare(body); if (v.length < 3 || !/[\p{L}\p{N}]/u.test(v) || HOLDS_MANY.test(v)) return undefined;
  const a = line.indexOf(v, from); const strong = looksLikeAValue(v);
  return { form: 'token', spans: [[a, a + v.length]], strong, weak: !strong };
}
/** A table row: every cell but the first. Under a header row (`ruled`) only what has a value's shape; a row of a table with no header is taken as a named line is. */
function rowEntry(line: string, ruled: boolean): Entry | undefined {
  const cells = cellsOfLine(line.replace(/\r$/, '')); if (!cells.length) return undefined;
  const spans: Array<[number, number]> = []; let strong = false;
  for (const c of cells.length === 1 ? cells : cells.slice(1)) {
    if (c.text.length > 300) continue; const tokens = c.text.split(/\s+/).map(bare).filter((x) => x && !CONNECTS.test(x)); if (!tokens.length || tokens.length > 3) continue;
    const s = tokens.some(looksLikeAValue); strong ||= s;
    if (s || (!ruled && tokens.length === 1 && !NOT_A_VALUE.test(tokens[0]!))) spans.push([c.start, c.end]);
  }
  return { form: 'row', spans, strong, weak: false };
}
const RULE_ROW = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t\r]*$/;
const HEADING = /^[ \t]{0,3}#{1,6}[ \t]/;
/** Entities, pictures and the plain tags of HTML: none of them is a value. */
const MARKUP_ONLY = /&(?:#\d{1,7}|#x[0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,30});|!\[[^\]\n]{0,200}\]\([^)\n]{0,400}\)|<\/?(?:br|p|div|span|b|i|u|em|strong|hr|wbr)(?![A-Za-z0-9])[^<>]{0,200}>|<!--[^\n]{0,2000}?-->/g;
const FENCE = /^[ \t]{0,3}(?:`{3}|~{3})/;

/** What is masked of one line of an OPENED list, whatever it looks like: every cell of a row but the first; after a name's mark, all of it; else the whole line. */
function valueOf(line: string, row: boolean, push: (a: number, b: number) => void): void {
  if (row) { const cells = cellsOfLine(line); for (const c of cells.length === 1 ? cells : cells.slice(1)) if (HOLDS.test(c.text)) push(c.start, c.end); return; }
  let a = MARK.exec(line)![0].length; let b = line.length;
  const open = line.length > 2000 ? line : line.replace(/\([^()]{0,200}\)/g, (m) => ' '.repeat(m.length));
  const m = NAME_MARK.exec(open.slice(a)); if (m) a += m.index + m[0].length;
  while (a < b && ' \t*_'.includes(line[a]!)) a++;
  while (b > a && ' \t\r*_'.includes(line[b - 1]!)) b--;
  if (b > a && HOLDS.test(line.slice(a, b))) push(a, b);
}
const HOLDS = /[\p{L}\p{N}!@#$%^&+?~]/u;

const asEntry = (line: string): string => {
  if (line.length > 300) return line;
  const m = NAME_MARK.exec(line); if (!m) return line;
  const name = line.slice(MARK.exec(line)![0].length, m.index).replace(/[*_`]/g, '').trim(); const value = line.slice(m.index + m[0].length).trim();
  return !name || !value || /\s/.test(value) || ABOUT_THE_DOCUMENT.test(name) ? line : 'x: Zz9#zz9Q';
};
/** The list under the opener at line `from`. It OPENS with at least two entries of one form, directly under it (lines of one token each also need one that has a value's shape somewhere in the list). ONCE OPENED, EVERY LINE IS
 *  AN ENTRY, whatever it looks like, down to a STRUCTURAL end: a blank line as the older rules treat it (`endsBlock`), a heading (also a line that is only bold), another password label or lead-in, a code fence, the end of a
 *  table, or, under a label that is itself a list item, the next item beside it. Returns the line it stopped at. */
function listUnder(lines: readonly string[], from: number, filler: (n: number) => boolean, push: (line: number, a: number, b: number) => void): number {
  const block: Block = { level: 0 }; const found: Array<[number, boolean]> = []; let form: Entry['form'] | undefined; let opening = 0; let strong = false; let ruled = false; let blank = false; let asList = false;
  // (a label that is itself a list item: the items beside it are its neighbours, not its entries)
  const item = ITEM.exec(lines[from]!)?.[1]?.length;
  const next = (i: number): string => { for (let j = i + 1; j < lines.length && j < i + 6; j++) if (lines[j]!.trim()) return lines[j]!; return ''; };
  // (after a blank line the older rule asks whether the paragraph is a further list, and looks at how strong a value is: a `name: value` line with ONE word of a value is shown to it as a strong one, so that
  // no entry ends the list by its shape)
  const paragraph = (i: number): string[] => { const out: string[] = []; for (let j = i; j < lines.length && out.length < 200 && lines[j]!.trim(); j++) out.push(asEntry(lines[j]!)); return out; };
  let i = from + 1;
  for (; i < lines.length; i++) {
    const line = lines[i]!.replace(/\r$/, '');
    if (!line.trim()) { endsBlock(block, line, () => next(i)); blank = true; continue; }
    const row = line.trimStart().startsWith('|');
    if (row && RULE_ROW.test(line)) { ruled = true; continue; }
    // the structural ends that a line shows by itself (before any line is passed over: each line is then read under one opener only)
    const named = !row && NAME_MARK.test(line);
    // a line with no value of its own: a comment, a group line, a rule, a filler on which nothing has a value's shape
    const fill = !row && filler(i) && (line.trimStart().startsWith('<!--') || /:[ \t*_]*$/.test(line) || !line.replace(MARKUP_ONLY, ' ').split(/\s+/).some(looksLikeAValue));
    if (HEADING.test(line) || FENCE.test(line) || setextDepth(line, lines[i + 1] ?? '') || (!named && !fill && listOpener(line))) break;
    if (!row && leadInLine(line) && (leadLabel(line) !== undefined || (!/:[ \t*_]*$/.test(line) && line.trim().split(/\s+/).length > 1))) break;
    if (item !== undefined && (ITEM.exec(line)?.[1]?.length ?? Infinity) <= item) break;
    if (row && RULE_ROW.test(lines[i + 1] ?? '')) {
      // a header of a table: one whose header declares its own secret column is read by that column, as the older rules read it; else the first row is read as a row (a Word or Excel file gives it as the header)
      if (cellsOfLine(line).some((c) => headerClass(normalizeHeader(c.text))?.class === 'secret')) break;
      ruled = true; if (opening > 0) break;
    }
    if (row ? form !== undefined && form !== 'row' : form === 'row' && !line.trimStart().startsWith('<!--')) break;   // the table begins or ends
    // it is passed over. Before the first entry one that opens a list itself ends this walk (the walk from it reads the same lines): so no run of lines is walked again and again
    if (fill) { if (opening === 0 && listOpener(line)) break; continue; }
    const at = MARK.exec(line)![0].length;
    // THE END RULE IS THE OLDER ONE (`endsBlock`), shown the FORM of the line and not its words: only what a blank line does is left to it
    const listed = ITEM.test(line); if (found.length === 0) asList = listed;
    const mark = (blank ? listed : asList) ? '- ' : '';
    const shown = row ? '| a | b |' : named ? `${mark}x: y` : !/\s/.test(line.slice(at).trim()) ? `${mark}x1` : blank ? line : `${mark}x: y`;
    if (endsBlock(block, shown, () => next(i), () => paragraph(i))) break;
    blank = false;
    if (opening < 2) {
      const e = row ? rowEntry(line, ruled) : (namedEntry(line, at) ?? tokenEntry(line, at));
      if (!e || (form && e.form !== form)) break;
      form = e.form; strong ||= !e.weak; if (e.spans.length) opening++;
    } else strong ||= line.split(/\s+/).some(looksLikeAValue);
    found.push([i, row]);
  }
  if (opening < 2) return from + 1;   // (it did not open: a line passed on the way may open a list of its own)
  if (!strong) return i;
  for (const [n, row] of found) valueOf(lines[n]!.replace(/\r$/, ''), row, (a, b) => push(n, a, b));
  return i;
}

// ---- a column under a password cell ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
const CELL_LABEL = new RegExp(String.raw`(?<![\p{L}])(${patternOf(OPENER_FORMS)})(?:[ \t]+(?:is|are))?$`, 'iu');
const SINGULAR = new RegExp(String.raw`^${patternOf(OPENER_FORMS.filter((f) => !f.line))}$`, 'iu');
/** What a cell says about the column under it: undefined = nothing; `sure` = it opens whatever stands there; else (the singular alone: "Password", "Confirm password") only when something under it has a value's shape. */
export function columnLabel(cell: string): { sure: boolean } | undefined {
  if (cell.length > 160 || !/pass|log-?in|credential|kennwort/i.test(cell)) return undefined;
  const t = cell.replace(/\\\|/g, '|').replace(/[*_`]/g, '').replace(/\([^()]{0,80}\)/g, ' ').replace(/[ \t]*[:=]?[ \t]*$/, '').trim();
  const m = CELL_LABEL.exec(t); if (!m) return undefined;
  const words = t.split(/\s+/).length; const sentence = /(?<![\p{L}])(?:is|are)$/iu.test(t);
  if (words > (sentence ? 20 : 6)) return undefined;
  return { sure: sentence || /[:=][ \t]*[*_`]*[ \t]*$/.test(cell) || !SINGULAR.test(m[1]!) };
}
const SHEET_MARK = /^<!-- sheet:(.*) range:[A-Za-z0-9:]+ -->$/;
/** What the columns ask of a line, worked out once however many columns stand under password cells (a wide sheet was read once for every such column). */
interface SheetLine { text: string; blank: boolean; sheet: string | undefined; row: boolean; rule: () => boolean; trimmed: string; cells: () => ReturnType<typeof cellsOfLine> }
function sheetLines(lines: readonly string[]): (n: number) => SheetLine {
  const made: Array<SheetLine | undefined> = [];
  return (n) => made[n] ?? (made[n] = ((): SheetLine => {
    const text = lines[n]!.replace(/\r$/, ''); let cells: ReturnType<typeof cellsOfLine> | undefined; const trimmed = text.trim();
    const sheet = SHEET_MARK.exec(text)?.[1]; const row = trimmed.startsWith('|'); let rule: boolean | undefined;
    return { text, blank: !trimmed, sheet, row, rule: () => (rule ??= RULE_ROW.test(text)), trimmed, cells: () => (cells ??= cellsOfLine(text)) };
  })());
}
function columns(lines: readonly string[], at: (n: number) => SheetLine, labelOf: typeof columnLabel, words: RegExp, push: (line: number, a: number, b: number) => void): void {
  let sheet: string | undefined; const done: number[] = []; let head = -1; let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const line = at(i); if (line.sheet !== undefined) { sheet = line.sheet; inTable = false; continue; }
    if (!line.row) { inTable = false; continue; }
    if (!inTable) { inTable = true; head = i; }   // (the header of the table, found once for all its rows)
    if (!words.test(line.text)) continue;
    const cells = line.cells(); let filled = 0; for (const c of cells) if (c.text !== '') filled++;
    for (let k = 0; k < cells.length; k++) {
      if (i < (done[k] ?? 0)) continue;
      const label = labelOf(cells[k]!.text); if (!label) continue;
      // (a sheet that is cut into groups of rows repeats its header above every group)
      const header = at(head).trimmed;
      const under: Array<[number, number, number]> = []; let strong = false; let j = i + 1;
      for (; j < lines.length; j++) {
        const next = at(j);
        if (next.blank) continue;
        if (next.sheet !== undefined) { if (next.sheet !== sheet) break; continue; }
        if (!next.row) break;
        if (next.rule()) continue;
        // (a row with a rule under it is a header: the same one again is the next group of the sheet, another one is another table)
        if (j + 1 < lines.length && at(j + 1).rule()) { if (next.trimmed === header) continue; break; }
        const row = next.cells(); if (row.length !== cells.length) break;
        const c = row[k]!; if (!c.text) break;
        const tokens = c.text.split(/\s+/); const value = tokens.some(looksLikeAValue);
        if (tokens.length >= 8 && !value && /[.!?]$/.test(c.text)) continue;   // (a long sentence is left)
        strong ||= value; under.push([j, c.start, c.end]);
      }
      done[k] = j;
      // (beside other columns the singular "Password" is a header: whatever stands under it counts)
      const named = filled > (cells[k]!.text !== '' ? 1 : 0);
      if (label.sure || named || strong) for (const [n, a, b] of under) push(n, a, b);
    }
  }
}

// ---- the same words written with `_` --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** A line or a cell with every `_` between two letters written as a space (`log_in` as `log-in`), at the same places: `password_list` as `password list`. */
const spaced = (text: string): string => text.replace(/(?<![\p{L}])(log)_(ins?)(?![\p{L}])/giu, '$1-$2').replace(/(?<=\p{L})_(?=\p{L})/gu, ' ');
/** A line that opens a list ONLY when its `_` are read as spaces (a mark of emphasis hides them otherwise). */
function underscoreOpener(line: string): ListOpener | undefined {
  if (line.length > 300 || !line.includes('_') || listOpener(line)) return undefined;
  return listOpener(spaced(line));
}
function underscoreColumn(cell: string): { sure: boolean } | undefined {
  if (cell.length > 160 || !cell.includes('_') || columnLabel(cell)) return undefined;
  return columnLabel(spaced(cell));
}

/** Every span these rules add to a text. The cost is the length of the text: no line is read by more than one list or column of its place in a walk, and there are at most two walks. */
export function openedLists(text: string): Span[] {
  const out: Span[] = [];
  const written = /pass|log-?in|credential|kennwort/i; const joined = /pass|log[-_]?in|credential|kennwort/i;
  const plain = written.test(text); const underscored = text.includes('_') && joined.test(text);
  if (!plain && !underscored) return out;
  const lines = text.split('\n'); const starts: number[] = []; let at = 0; for (const l of lines) { starts.push(at); at += l.length + 1; }
  const push = (n: number, a: number, b: number): void => { out.push({ class: 'secret', kind: 'password', rule: 'secret.labelled', start: starts[n]! + a, end: starts[n]! + b }); };
  const filler = fillers(lines);
  // UNDER A HEADING OR A BOLD LEAD-IN THAT THE OLDER RULES ALREADY READ AS A LABEL, they decide what a person sees: what these rules add there is `listed` (kept from models, agents and network callers, shown to a person)
  const older = (i: number): boolean => { const line = lines[i]!.replace(/\r$/, ''); const mark = /^[ \t]{0,3}#{1,6}[ \t]+/.exec(line); if (mark) return headingLabel(line.slice(mark[0].length).replace(/[ \t#]+$/, '')) !== undefined; return setextDepth(line, lines[i + 1] ?? '') ? headingLabel(line.trim()) !== undefined : leadLabel(line) !== undefined; };
  const listed = (n: number, a: number, b: number): void => { out.push({ class: 'secret', kind: 'listed', rule: 'secret.listed', start: starts[n]! + a, end: starts[n]! + b }); };
  const sheet = sheetLines(lines);
  // (a line that stands inside an opened list is its entry and opens no list of its own: every line is walked once)
  const walk = (opens: typeof listOpener, labelOf: typeof columnLabel, words: RegExp): void => {
    for (let i = 0, read = 0; i < lines.length; i++) if (i >= read && opens(lines[i]!.replace(/\r$/, ''))) read = listUnder(lines, i, filler, older(i) ? listed : push);
    columns(lines, sheet, labelOf, words, push);
  };
  if (plain) walk(listOpener, columnLabel, written);
  // THE `_` SPELLINGS ARE A WALK OF THEIR OWN, beside the first and after it: the first is what it was, so this one can only add
  if (underscored) walk(underscoreOpener, underscoreColumn, joined);
  return out;
}
