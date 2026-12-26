/** TWO LISTS THAT NO OTHER RULE OPENS (0.14.3): a list under a line that is only a password label, or under a sentence that leads in to one, and a spreadsheet column under a password cell. These rules ONLY ADD spans to what
 *  the other rules find; they take nothing away and change no other rule. A list OPENS only with two entries of one form; an opened list ends only at a structural end. */
import { type Span } from './rules.js';
export declare function fillers(lines: readonly string[]): (n: number) => boolean;
/** EVERY FORM THAT OPENS A LIST, closed: the matchers below are built from this table and from nothing else, and the README prints it (a test compares the two). `line`: a line that ends in it opens the list under it, and a
 *  cell that holds it opens its column. Else it is a singular, which opens a column only. (In a form, a space may also be `-` or `_`; upper and lower case are the same. The `_` spellings are read by a second walk: `underscoreOpener`.) */
export declare const OPENER_FORMS: ReadonlyArray<{
    readonly form: string;
    readonly line: boolean;
}>;
export declare const hasVerb: (text: string) => boolean;
/** A sentence that leads in to what stands under it. ("is" alone is not here: the other rules read "… the password is".) */
export declare const LEADS_IN: RegExp;
export interface ListOpener {
    sentence: boolean;
}
/** A line that is only a password label of at most six words that ends in a plural or list word (bold or not, with a heading mark or not, no colon), or a sentence that holds such a word and ends "… are", "… are as follows",
 *  "… are listed below". A line that ends in a colon is left to the other rules. */
export declare function listOpener(line: string): ListOpener | undefined;
/** A token that is hardly an ordinary word: a digit, a symbol, or mixed case inside; not a date, a version, a path, an address of the web, a year or a number of one or two digits. */
export declare function looksLikeAValue(token: string): boolean;
/** What a cell says about the column under it: undefined = nothing; `sure` = it opens whatever stands there; else (the singular alone: "Password", "Confirm password") only when something under it has a value's shape. */
export declare function columnLabel(cell: string): {
    sure: boolean;
} | undefined;
/** Every span these rules add to a text. The cost is the length of the text: no line is read by more than one list or column of its place in a walk, and there are at most two walks. */
export declare function openedLists(text: string): Span[];
