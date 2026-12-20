import type { CorpusConfig, LibrarianConfig } from './config.js';
import type { Hit } from './retrieve.js';
export declare const DEFAULT_RERANK_TOP_N = 24;
export declare const DEFAULT_RERANK_BLEND = 0.5;
export declare const DEFAULT_RERANK_MAX_CHARS = 2000;
export declare const DEFAULT_RERANK_TIMEOUT_MS = 6000;
/** How many of the best passages of the FUSED order are always kept in the answer window, whatever the reranker thinks (a table scores near zero with a reranker); at most half of the window. */
export declare const RERANK_FUSED_KEEP = 3;
export interface RerankSettings {
    provider: 'cohere-compatible' | 'tei';
    baseUrl: string; /** host[:port] of baseUrl: all that is ever stored or printed of it (a URL may carry a path or a token) */
    host: string; /** loopback or private network */
    private: boolean;
    model?: string;
    apiKeyEnv?: string;
    topN: number;
    blend: number;
    maxChars: number;
    timeoutMs: number;
}
/** none = no `rerank` block (nothing to report, ever); off = a block exists but is not used (reason; `killed` = the package kill switch, worth a note); invalid = the block cannot be used (reason; `refusal` = the privacy rule). */
export type ResolvedRerank = {
    kind: 'none';
} | {
    kind: 'off';
    reason: string;
    killed?: true;
} | {
    kind: 'invalid';
    reason: string;
    refusal?: true;
} | {
    kind: 'on';
    s: RerankSettings;
};
/** LIBRARIAN_NO_RERANK=1 (also true, yes, on): no rerank call is made. A package-level variable, not a harness lever. */
export declare function rerankKilled(env?: NodeJS.ProcessEnv): boolean;
/** The settings for a search that reads `searched`. Privacy: an endpoint on this machine or a private network is used as it is; any other endpoint needs `"private": false` AND https, and is never used when a library that
 *  is read is marked `sensitive` (nothing lifts that). The sentences name no host: a search result may reach a caller who must not learn where the reranker is (`doctor` shows the host). */
export declare function resolveRerank(cfg: LibrarianConfig, searched: readonly Pick<CorpusConfig, 'sensitive'>[], env?: NodeJS.ProcessEnv): ResolvedRerank;
/** timeout = the endpoint did not answer in time; error = anything else (refused, HTTP error, a reply that is not a list of scores for these passages). The message never contains the key. */
export declare class RerankError extends Error {
    readonly state: 'timeout' | 'error';
    readonly status?: number | undefined;
    constructor(state: 'timeout' | 'error', message: string, status?: number | undefined);
}
export interface RerankCall {
    env: NodeJS.ProcessEnv;
    fetchFn?: typeof fetch;
}
/** One score per document, in the order the documents were sent. Accepts the cohere shape `{ results: [{ index, relevance_score }] }`, the TEI shape `[{ index, score }]` and `{ results: [{ index, score }] }`.
 *  Every document must be scored exactly once with a finite number: anything else is an error (a half-trusted reply would order passages by chance). */
export declare function parseScores(json: unknown, want: number): number[];
/** POST {baseUrl}/rerank; returns one score per document, in order. One call, no retry (a search waits for it); redirects are never followed. Throws RerankError. */
export declare function rerankScores(s: RerankSettings, query: string, docs: string[], o: RerankCall): Promise<number[]>;
/** The order of the candidates (indices into the fused list, best first) after blending the fused order with the reranker's, BY RANK: the fused score (a reciprocal-rank sum, about 0.03 to 0.05) and a reranker
 *  score (0 to 1, or a logit) are on unrelated scales, so neither is added to the other. Each candidate gets, in each list, `1 - rank / (n - 1)` (1 for the first, 0 for the last; ties of the reranker break
 *  by fused order), and `total = (1 - blend) * fused + blend * reranker`. Best total first; equal totals: the higher reranker score, then the better fused rank. blend 0 = the fused order exactly, 1 = the reranker order. */
export declare function blendOrder(scores: readonly number[], blend: number): number[];
/** Which passages, in which order, a search of `k` returns. `order` = the blend order of the reranked head (indices 0..head-1 of the fused list); the fused list continues after it (`pool` passages in all, in fused order).
 *  THE TABLE RULE: the first `min(RERANK_FUSED_KEEP, floor(k / 2), head)` passages of the FUSED order are always in the result, wherever the reranker puts them (a reranker scores a table near zero); the other places are
 *  filled from the blend order, best first. The result is shown in blend order. So the result is the union of (the top by blend) and (the top by fused rank). */
export declare function arrangeWindow(order: readonly number[], pool: number, k: number): number[];
/** How a search's reranking went (present on a result only when a `rerank` block is configured). `order`: `blend` = the passages are in blend order (the first `candidates` were reranked), `fused` = the fused order, untouched.
 *  The reason names no host and no model. */
export interface RerankInfo {
    state: 'ok' | 'failed' | 'off' | 'skipped';
    order: 'blend' | 'fused'; /** why, for a state that is not ok */
    reason?: string; /** ok only */
    blend?: number; /** ok only: how many passages were sent */
    candidates?: number;
}
export interface Reranked {
    hits: Hit[];
    info: RerankInfo; /** only when the reranker is configured and did not answer (or is switched off): the sentence for the result's `note` */
    note?: string;
}
/** Rerank the fused top of `pool` (all passages, best first, already deduplicated) and return at most `k`. Never throws: every failure keeps the fused order and is reported in `info` and `note`. */
export declare function rerankHits(resolved: ResolvedRerank, query: string, pool: Hit[], k: number, o: RerankCall & {
    lexical?: boolean;
}): Promise<Reranked>;
/** off = switched off (reason); invalid = the block cannot be used (reason); configured = settings are valid (the endpoint is not probed: `status`); ok | timeout | error = the endpoint answered a probe or not (`doctor`). */
export type RerankState = 'off' | 'invalid' | 'configured' | 'ok' | 'timeout' | 'error';
export interface RerankReport {
    state: RerankState;
    reason?: string;
    provider?: 'cohere-compatible' | 'tei';
    host?: string;
    private?: boolean;
    model?: string;
    topN?: number;
    blend?: number;
    maxChars?: number;
    timeoutMs?: number;
    /** a key variable is named and is (not) set in the environment: its value is never shown */ keySet?: boolean;
    probe?: {
        state: 'ok' | 'timeout' | 'error';
        ms: number;
        message?: string;
    };
}
/** The state of reranking from the configuration alone (no network); undefined when no `rerank` block exists. `libraries` are the libraries the report covers (a sensitive one forbids a public endpoint). */
export declare function rerankReport(cfg: LibrarianConfig, libraries: readonly Pick<CorpusConfig, 'sensitive'>[], env?: NodeJS.ProcessEnv): RerankReport | undefined;
/** The fixed probe: two tiny passages and the doctor's neutral question. Only a report that is `configured` is probed; any other report is returned as it is. */
export declare function probeRerank(cfg: LibrarianConfig, libraries: readonly Pick<CorpusConfig, 'sensitive'>[], env: NodeJS.ProcessEnv, report: RerankReport, probeQuery: string, o?: {
    fetchFn?: typeof fetch;
}): Promise<RerankReport>;
/** The lines `doctor` and `status` print for the reranking of the install (nothing when no block exists). */
export declare function formatRerank(r: RerankReport | undefined): string[];
