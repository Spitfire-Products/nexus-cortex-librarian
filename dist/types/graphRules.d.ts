import type { GraphSettings } from './graphConfig.js';
import { type PatternRunner } from './graphRegex.js';
export interface Found {
    kind: string;
    name: string; /** true = the space form of a document number (`SOP 114`): kept only when the library also writes it as LETTERS-digits (graphBuild.ts) */
    w?: true; /** other spellings met with it (the abbreviation of a defined term) */
    aliases?: string[]; /** where in the passage text it starts (for the evidence line) */
    pos: number; /** true = a definition (the passage DEFINES this term) */
    def?: true;
}
export type RefRaw = {
    type: 'link';
    target: string;
    pos: number;
} | {
    type: 'section';
    number: string;
    pos: number;
};
/** What the rules found in one passage. `k` is its content key. */
/** A heading that is only a document number and a title (`SOP-114 Lockout Tagout`): `[the heading as the graph names it, the number as an identifier key, true = the number is written with a space]`. */
export type HeadingNumber = [string, string, true?];
export interface ChunkEx {
    k: string;
    t: string[];
    s: number;
    e: number;
    f: Found[];
    r: RefRaw[]; /** only a passage that starts with a heading line: the text of that heading (so a line repeated as a heading on many pages can be told from a real heading) */
    hl?: string; /** only a passage under a heading that is a document number and a title: which headings of its trail (graphBuild.ts makes no topic of them: the document is that number) */
    hn?: HeadingNumber[];
}
/** A name as the graph keeps it: one line, no control or bidirectional characters, no markup characters at the ends, at most 80 characters, and never an unbalanced bracket: a pair inside the name stays whole (`Retention period (30 days, renewable)`), an opening bracket that is never closed (a name cut short) is dropped with what follows it (`Retention period`). */
export declare function cleanName(s: string): string;
/** One line of text for a person to read, from anything (control characters out, whitespace folded, cut to `max`). */
export declare function oneLine(s: string, max?: number): string;
/** A name as the part of an id: lower case letters, digits and hyphens. A long one is cut to 70 characters and closed by 8 characters of a hash of the whole, so two long names that start alike never share an id. Empty for a name with no Latin letter or digit. */
export declare function slug(s: string): string;
/** The plural of the last word taken off: gauges -> gauge, inspections -> inspection, batteries -> battery, gases -> gas; process, analysis and status stay. */
export declare function singular(w: string): string;
/** The merge key of a TERM or other word-made name: lower case, one space between words, the last word singular. */
export declare function termKey(name: string): string;
/** The merge key of an IDENTIFIER (standard, document number, part number): upper case, runs of spaces and hyphens one hyphen. */
export declare const identKey: (name: string) => string;
/** Standards are shown with one space after the body (`ISO 9001:2015`): the display form of a standard. */
export declare const standardName: (name: string) => string;
export declare function looksLikePerson(name: string): boolean;
/** Why a name is not the name of a defined term (undefined = it can be one). A term is a noun phrase: it does not start with an article, a pronoun or a lower-case function word, is not a verb in the imperative ("Check the seals"), is not a piece of a sentence ("Changed from X and earlier", "Operator is responsible") and is not cut off ("Terms of"). Applied to every way a term is found, whatever the cue. Roles, kinds of document and process families are not refused here: see `weakNameProblem`. */
export declare function termNameProblem(name: string): string | undefined;
/** A name that is a WEAK term: the name of a role (`Shift Lead`, `Operator`), of a kind of document (`Work Instruction`) or of a process family (`Receiving Process`). Such names are headings and job titles far more often than definitions, but a glossary does define them: they count as terms only inside a glossary section or a glossary table, or with a strong cue (`means`, `is a / an / the`, `is defined as`, `refers to`, `stands for`, or an abbreviation with its words). A technical name that merely ends on a role word (`Boolean Operator`) is none of the three: only a role word alone, or after a word that names a place or a kind of job (`Quality Manager`), is a role. */
export declare function weakNameProblem(name: string): string | undefined;
/** Does the text after a label's colon start with a verb (an instruction)? */
export declare function isInstruction(rest: string): boolean;
/** How the text after a label's colon backs the label as a definition: `strong` = it says so (means, is a / an / the, is defined as, refers to, stands for, or it spells out the abbreviation); `article` = it starts with an article (a weak sign: "**Deploy note**: A restart is needed" starts with one); undefined = no sign, or an instruction. */
export declare function definitionCue(name: string, rest: string): 'strong' | 'article' | undefined;
/** Does the text after the colon read as a definition of `name`: it starts with an article or "means", "is a / an / the", "refers to", "stands for", or it spells out the abbreviation `name` (its initials)? */
export declare function readsAsDefinition(name: string, rest: string): boolean;
export interface Matchers {
    runners: Array<{
        kind: string;
        runner: PatternRunner;
        builtin: boolean; /** the built-in space form of a document number */
        weak?: true;
    }>; /** what the rules found in a heading, by its text (one heading stands over many passages) */
    heads?: Map<string, HeadingNumber | null>;
}
/** One runner per pattern: built-in ones run directly, configured ones in the guarded context (graphRegex.ts). */
export declare function makeMatchers(s: GraphSettings): Matchers;
/** What the rules find in one passage. `key` is its content key; `trail` its heading trail; `timeouts` collects the patterns that ran out of time here. */
export declare function extractChunk(c: {
    heading: string;
    text: string;
    start: number;
    end: number;
}, key: string, m: Matchers, timeouts: Set<number>): ChunkEx;
/** The number a document carries itself: the first document number in its file name, its first heading, a "Document no." line near the top (the labels of OWN_NUMBER_LABEL; after that label a number may also be written with a space or an underscore: `Document No: WI 204`; the label makes it safe), or, when none of these has one, a first line that begins or ends with one (a title written as a plain line: `SOP-114 Lockout Tagout`, `Lockout Tagout - SOP-114`, `Lockout Tagout (SOP-114)`). Numbers in other forms are `weakOwnNumbers`. */
export declare function ownNumbers(rel: string, firstHeading: string, head: string, m: Matchers): string[];
/** Numbers a document seems to carry that are NOT written as LETTERS-digits: `SOP 114 Lockout.docx`, `wi_204_press.pdf`, `sop-114-lockout.md`, a first heading `WI 204 Press`. Only candidates (identifier keys): graphBuild.ts accepts one when the library writes the same number as LETTERS-digits somewhere, so "Section 4" or "Rev 2" never become numbers. */
export declare function weakOwnNumbers(rel: string, firstHeading: string): string[];
/** A letter-spaced heading ("S A F E T Y") joined: a run of three or more single letters separated by spaces becomes one word. The gap that is the narrowest in the run is the space between letters of one word; a gap two or more spaces wider is a word boundary ("S A F E T Y   P R O C E D U R E" is "SAFETY PROCEDURE"; "S  A  F  E  T  Y", spaced by two everywhere, is "SAFETY"); a gap one wider is a word boundary only when a word of three letters or more stands on one side and a single letter or another word of three on the other ("S A F E T Y  R U L E S" and "P A R T  A" split; "S A  F E T Y" does not, the odd gap is noise). A bracket or a punctuation mark on the first or last letter stays where it was ("S A F E T Y:", "(S A F E T Y)"). Anything else is left as it is. */
export declare function joinSpaced(raw: string): string;
/** Is this heading a running header / footer line of a page, not a heading of the text: "Page 2 of 5", "Pg. 2 of 2" (alone or after other words: "Revision: A Pg. 2 of 2"), "Rev B", "Revision: A", or a line that is only a date? (A line repeated as a heading on many pages of one document is judged by graphBuild.ts, which can count it.) */
export declare function isRunningLine(name: string): boolean;
/** A passage text folded for comparing two copies of one document: lower case, no punctuation, one space. */
export declare const foldText: (s: string) => string;
