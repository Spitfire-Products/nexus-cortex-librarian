/** The pattern rules of `nexus.redact.rules/1`, profile `content`. Every rule is a shape with a prefix, a length, a checksum or a label in front of it: none of them masks "any long run" of characters,
 *  so part numbers, drawing numbers, digests, torques and limits pass. No rule finds a person's name. No model call decides anything. */
import type { DataClass } from './types.js';
export declare const RULES_VERSION = "nexus.redact.rules/1";
export interface Span {
    class: DataClass;
    kind: string;
    rule: string;
    start: number;
    end: number;
}
export declare function loneValue(text: string, at: number): [number, number] | null;
/** What a label's head word opens: a secret (masked for every reader), a short access code, or a personal detail. */
export type LabelTier = 'sure' | 'code' | 'weak' | 'listed' | 'personal';
/** A label of machine-made KEYS AND TOKENS and of nothing else ("API keys", "ANTHROPIC_API_KEY", "Access tokens"): what stands under it is read by shape, as such values are long and mixed and documentation about them is common. Under
 *  every other sure label (passwords, passcodes, PINs, logins, credentials, secrets, Wi-Fi keys) a named line is masked whole (`wholeValue`). One password word in the label decides for that. */
export declare const keyLabel: (label: string) => boolean;
/** A HEADING labels everything under it when its head word is its LAST word ("Panel passwords"), when it is the label in the plural (above), or a list of them. "Password policy" is a heading about a policy. */
export declare function headingLabel(heading: string): Exclude<LabelTier, 'personal'> | undefined;
/** A line that introduces what follows it: a short line ending in `:`, or a bold line alone. */
export declare const leadInLine: (line: string) => boolean;
/** What a lead-in line names; undefined = nothing that is masked (or not a lead-in). */
export declare function leadLabel(line: string): LabelTier | undefined;
/** In what was carried from above a passage: the cut between two passages, counted here as a blank line (0.14.0 did not see it: released-rules.ts). */
export declare const CUT = "\u0002";
/** WHAT A LABEL COVERS. `level` 0 = the block a lead-in (or a label that ends its line) introduces; 1 to 6 = the section of a heading of that depth. The rest is the block's shape, learned from its first entry. */
export interface Block {
    level: number; /** true = list items; false = plain lines */
    list?: boolean; /** plain or listed `name: value` lines */
    named?: boolean; /** how many words the last name had */
    words?: number; /** the first word of the last entry */
    first?: string;
    blank?: boolean;
    table?: boolean; /** sentences before the first entry */
    intro?: number;
    /** an entry has been read */ seen?: boolean; /** a blank line stood above the first entry */
    spaced?: boolean; /** two entries stood with no blank line between them */
    tight?: boolean; /** the last line that led on was a group line */
    grouped?: boolean;
}
export declare const firstWord: (line: string) => string;
export declare function strongSecret(v: string): boolean;
/** Does this line end what the label covers for sure? (The block's shape is learned on the way.) `next` = the next line that holds anything.
 *  A lead-in's block ends at a heading, at another lead-in line, at a sentence (one that is not an item of the list), or where the shape changes (list items, then a line that is none; plain `name: value` lines, then a blank line and a line of another form).
 *  A heading's section ends at a heading of the same or a higher level; there too another lead-in line starts its own block. An entry left blank ("HMI panel 3:") is no lead-in, and neither is a group line ("Hall 2:")
 *  followed by items of the same form. THIS IS THE SURE SCOPE ONLY: beyond it, up to the next heading, a value with a secret's shape is still `secret.listed` (underLabel). */
export declare function endsBlock(b: Block, line: string, next: () => string, paragraph?: () => readonly string[]): boolean;
/** Is `line` (with `under` directly below it) a setext heading? Its depth, else 0. */
export declare const setextDepth: (line: string, under: string) => number;
/** The cells of one pipe-table line with their offsets in the line (trimmed). An escaped pipe stays inside its cell. */
export declare function cellsOfLine(line: string): Array<{
    text: string;
    start: number;
    end: number;
}>;
export interface HeaderClass {
    class: DataClass;
    kind: string;
    rule: string;
}
/** What a column header, a key of a key/value row or a metadata field's name or label says about the values under it; undefined = nothing. "Code" and "Key" alone are part codes. */
export declare function headerClass(header: string): HeaderClass | undefined;
/** Is a cell under a secret header something other than a value: a placeholder, the NAME of a variable, a path, or, in the row of a variable's name, words about it ("Claude (Anthropic)")? */
export declare function notAValue(cell: string, header: string): boolean;
/** A header as it is compared: no markdown emphasis, no trailing `(...)`, colon or full stop, lower case, single spaces. A very long text is not a header. */
export declare const normalizeHeader: (h: string) => string;
export declare function luhnOk(digits: string): boolean;
/** The column headers under which a number is read as a card. */
export declare const cardHeaders: () => ReadonlySet<string>;
/** The first index of `list` (ascending) whose value is greater than `at`. */
export declare function after(list: readonly number[], at: number): number;
export declare function ibanOk(compact: string): boolean;
export interface Allow {
    mailDomains?: readonly string[];
    roleMailboxes?: readonly string[];
    departmentNumbers?: readonly string[];
    phrases?: readonly string[];
}
/** Every pattern finding in a text. Overlaps are the caller's to merge. Every rule costs what the length of the text costs. */
export declare function patternSpans(text: string, allow?: Allow, inCardColumn?: (start: number, end: number) => boolean): Span[];
