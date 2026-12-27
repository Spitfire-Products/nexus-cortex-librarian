import type { Finding } from './types.js';
export type OpenerKind = 'label' | 'heading' | 'sentence';
/** A lead-in that opened a list: its line number in the text given, what it is, and on how many lines something is masked because of it. `id` belongs to this line of THIS text: it is made from the line, its number and a
 *  digest of the whole text (with what stood above it), so a text that differs by one character has other ids. */
export interface Opener {
    id: string;
    line: number;
    kind: OpenerKind;
    masks: number;
}
export interface Clearance {
    opener: string;
    by: string;
}
export interface Cleared {
    opener: string;
    by: string; /** lines on which a mask was not applied */
    lifted: number;
    applied: boolean;
    /** why not: `not_reported` (this call reports no such opener: the text changed, or it is another text), `not_a_sentence`, `withheld`, `policy_not_usable` */ reason?: 'not_reported' | 'not_a_sentence' | 'withheld' | 'policy_not_usable';
}
export interface Span {
    f: Finding;
}
export declare function sha256(text: string): string;
/** `above` = what stood above the text in its document, when the call was given it. */
export declare function readOpeners<X extends Span>(text: string, acted: readonly X[], again: (other: string) => readonly X[], clearances?: readonly Clearance[], above?: string): {
    acted: X[];
    openers: Opener[];
    cleared: Cleared[];
    /** for each line (from 0) on which something is masked because of a lead-in: that lead-in */ byLine: Map<number, {
        line: number;
        kind: OpenerKind;
    }>;
};
