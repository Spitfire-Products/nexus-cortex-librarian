import { type Policy } from './policy.js';
import { type Clearance, type Cleared, type Opener } from './openers.js';
import { type Approval, type Item, type Printed } from './items.js';
import type { Action, ClassCounts, Counts, DataClass, Destination, Finding, Point, PointName, ScanContext } from './types.js';
/** Placeholders this process can map back, `[PERSONAL:phone:A]` or `[SECRET:access-code:A]` (letters, never digits): personal details and the short codes a person may see. A sure secret never gets one. The map lives in memory only: it is not serialised. */
export interface TokenMap {
    tokenFor(kind: string, value: string, cls?: DataClass): string;
    restore(text: string): string;
    readonly size: number;
    toJSON(): Record<string, never>;
}
export declare function createTokenMap(): TokenMap;
export declare const emptyCounts: () => Counts;
export declare const isQuiet: (c: Counts) => boolean;
/** Counts per SOURCE (a passage, the question): the same passage guarded for the embedder, the reranker and the output is counted once, with the largest count seen. */
export declare class Tally {
    private readonly sources;
    add(source: string, counts: Counts): void;
    merge(other: Tally): void;
    counts(): Counts;
}
export interface RedactionNotice {
    policyRevision: number | null;
    rulesVersion: string;
    masked: ClassCounts;
    blocked: number;
    sentence: string; /** the lead-ins that opened a list (redactText) */
    openers?: Opener[]; /** what a named person's clearance lifted (redactText) */
    cleared?: Cleared[]; /** only where a policy handed over by the caller cannot be used: why, naming its field */
    problem?: string;
}
/** The sentence and the machine object; undefined when nothing was masked or withheld. */
export declare function notice(counts: Counts, policy?: Policy): RedactionNotice | undefined;
export interface GuardOptions {
    policy?: Policy; /** give one to have personal details at a hosted model tokenised, so the answer can be mapped back */
    tokens?: TokenMap;
    now?: number;
    /** whoever reads what comes back from a model: what this reader may not be shown is masked for the model too, and gets no way back */ reader?: {
        point: Point;
        role?: string;
    };
    /** say which lead-ins opened a list (`openers`), and do not apply what exists only because of a sentence a named person cleared. Only a caller who renders a text asks for this: no route of the librarian does */ openers?: {
        cleared?: readonly Clearance[];
    };
    /** the lines that stand directly above the text in its document. READ FOR SCOPE ONLY: never returned, never counted, and the places of the findings are places in the text */ before?: string;
    /** say what is masked place by place, and leave in clear what two named people approved. Only at the points `terminal` (a person at a page) and `published`; ignored at every other */ items?: {
        approved?: readonly Approval[];
    };
}
export interface GuardResult {
    /** the text that may pass */ text: string;
    action: Action;
    point: PointName;
    counts: Counts;
    /** places and rule names, never values */ findings: Finding[];
    /** only for `refuse`: what and why, never a value */ reason?: string;
    restore(answer: string): string;
    openers?: Opener[];
    cleared?: Cleared[];
    /** only with `options.items`: one for every place that is masked, in text order; and the places printed by two approvals */ items?: Item[];
    printed?: Printed[];
}
/** Which row of the table a call means. `model` (and `hosted` / `local`) are decided by the destination: only an in-process engine or a listed host:port is local. */
export declare function resolvePoint(policy: Policy, point: Point, destination: Destination | undefined): PointName;
export declare function guard(text: string, point: Point, destination: Destination | undefined, role: string | undefined, context?: ScanContext, options?: GuardOptions): GuardResult;
