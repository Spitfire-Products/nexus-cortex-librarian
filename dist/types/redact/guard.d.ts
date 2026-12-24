/** `guard`: what may pass from a text to a point, and the notice that says what was done. A result holds the safe text, counts and positions; never a matched value. */
import { type Policy } from './policy.js';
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
    sentence: string;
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
}
export interface GuardResult {
    /** the text that may pass */ text: string;
    action: Action;
    point: PointName;
    counts: Counts;
    /** places and rule names, never values */ findings: Finding[];
    /** only for `refuse`: what and why, never a value */ reason?: string;
    restore(answer: string): string;
}
/** Which row of the table a call means. `model` (and `hosted` / `local`) are decided by the destination: only an in-process engine or a listed host:port is local. */
export declare function resolvePoint(policy: Policy, point: Point, destination: Destination | undefined): PointName;
export declare function guard(text: string, point: Point, destination: Destination | undefined, role: string | undefined, context?: ScanContext, options?: GuardOptions): GuardResult;
