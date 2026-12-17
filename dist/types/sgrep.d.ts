export interface SgrepHit {
    file: string;
    start: number;
    end: number;
    score: number;
}
/** An sgrep path that a caller or a configuration file names (`createLibrarian({ sgrepPath })`, `"semantic": { "sgrepPath": ... }`): tried BEFORE the environment and the usual places. `from` says which of the two set it. */
export interface SgrepHint {
    path: string;
    from: 'option' | 'config';
}
/** Where the binary in use was found, for `doctor` and `status` (printed only when a hint was given). */
export type SgrepSource = 'option' | 'config' | 'SGREP' | '~/.cortex/bin' | '~/.local/bin' | '/usr/local/bin';
export interface SgrepResolution {
    /** the binary in use; null = none found */ binary: string | null; /** how it was found (absent when none was) */
    source?: SgrepSource;
    /** only when a hint was given: the path it named and whether that path was usable (an existing executable file); when it was not, the search went on down the list */ configured?: {
        path: string;
        from: 'option' | 'config';
        usable: boolean;
    };
}
/** The sgrep binary and where it came from. Order, first usable wins: the hint (option, else configuration), `$SGREP`, `~/.cortex/bin/sgrep`, `~/.local/bin/sgrep`, `/usr/local/bin/sgrep` (home = `$CORTEX_HOME`, else `$HOME`). */
export declare function sgrepResolve(env?: NodeJS.ProcessEnv, hint?: SgrepHint): SgrepResolution;
export declare function sgrepBinary(env?: NodeJS.ProcessEnv, hint?: SgrepHint): string | null;
/** One line about an sgrep path that was named: which binary is in use and who set it; says so when the named path could not be used. */
export declare function formatSgrep(r: SgrepResolution): string;
export declare function parseSgrep(stdout: string, root: string): SgrepHit[];
/** How the last semantic call for a folder went. `absent` = no sgrep binary; `timeout` = it did not answer within the limit; `error` = it failed or printed something that is not a result list. */
export type SemanticState = 'ok' | 'absent' | 'timeout' | 'error';
export interface SemanticOutcome {
    state: SemanticState; /** wall time of the call, milliseconds */
    ms: number; /** rows sgrep returned (before the score floor) */
    hits: number; /** ISO time of the call */
    at: string; /** the sgrep binary used, null when none was found */
    binary: string | null;
}
/** The recorded outcome of the last sgrep call per folder (a copy). Per process, and per worker thread: a worker keeps its own record. */
export declare function semanticHealth(): Record<string, SemanticOutcome>;
export declare function resetSemanticHealth(): void;
export declare const DEFAULT_SGREP_TIMEOUT_MS = 8000;
/** How long one sgrep run may take: LIBRARIAN_SGREP_TIMEOUT_MS (a package-level variable, not a harness lever), default 8000. */
export declare function sgrepTimeoutMs(env?: NodeJS.ProcessEnv): number;
export declare function sgrepSearch(query: string, root: string, k: number, cacheDir: string, env?: NodeJS.ProcessEnv, hint?: SgrepHint): SgrepHit[];
