export declare const MAX_PATTERN_CHARS = 400;
export declare const ALLOWED_FLAGS = "imsu";
/** The time one user pattern may take on one passage (milliseconds). */
export declare const PATTERN_BUDGET_MS = 40;
/** A pattern that runs out of time on this many passages in one run is switched off for the rest of it. */
export declare const PATTERN_STRIKES = 3;
/** Text beyond this many characters of one passage is not looked at by a pattern. */
export declare const MAX_SCAN_CHARS = 20000;
/** Matches one pattern may return for one passage. */
export declare const MAX_MATCHES_PER_PASSAGE = 200;
/** The reason a pattern is refused before it is ever run, or null. Pure. */
export declare function staticProblem(source: string, flags?: string): string | null;
/** One match: where it starts, the whole match, and the first capture group when the pattern has one. */
export interface PatternMatch {
    index: number;
    text: string;
    group?: string;
}
/** `timeout` = the pattern ran out of time on this passage. */
export type MatchRun = PatternMatch[] | 'timeout';
export interface PatternRunner {
    run(text: string): MatchRun; /** passages this pattern ran out of time on in this run */
    strikes(): number; /** the pattern was switched off (too many strikes) */
    off(): boolean;
}
/** A direct runner for a TRUSTED (built-in) pattern. */
export declare function directRunner(source: string, flags?: string): PatternRunner;
/** A guarded runner for a USER pattern (see the file comment). `budgetMs` is the limit per passage. */
export declare function guardedRunner(source: string, flags: string, budgetMs?: number): PatternRunner;
