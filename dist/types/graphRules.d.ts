import type { GraphSettings } from './graphConfig.js';
import { type PatternRunner } from './graphRegex.js';
export interface Found {
    kind: string;
    name: string; /** other spellings met with it (the abbreviation of a defined term) */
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
export interface ChunkEx {
    k: string;
    t: string[];
    s: number;
    e: number;
    f: Found[];
    r: RefRaw[];
}
/** A name as the graph keeps it: one line, no control or bidirectional characters, no markup characters at the ends, at most 80 characters. */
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
export interface Matchers {
    runners: Array<{
        kind: string;
        runner: PatternRunner;
        builtin: boolean;
    }>;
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
/** The number a document carries itself: the first document number in its file name, its first heading, or a "Document no." line near the top. */
export declare function ownNumbers(rel: string, firstHeading: string, head: string, m: Matchers): string[];
