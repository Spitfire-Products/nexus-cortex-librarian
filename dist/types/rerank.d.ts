import type { CorpusConfig, LibrarianConfig } from './config.js';
import { type LocalOpts } from './embed/localEmbedder.js';
import { type LocalRerankFacts, type LocalRerankSettings } from './embed/rerankStatus.js';
import { type Hit } from './retrieve.js';
import type { ScanContext } from './redact/index.js';
import { type Guarding, type PassageParts } from './redaction.js';
export declare const DEFAULT_RERANK_TOP_N = 24;
export declare const DEFAULT_RERANK_BLEND = 0.5;
export declare const DEFAULT_RERANK_MAX_CHARS = 2000;
export declare const DEFAULT_RERANK_TIMEOUT_MS = 6000;
/** 0.13.1, `provider: "workers-ai"`: the default address, `{accountId}` filled from the block. */
export declare const WORKERS_AI_BASE_URL = "https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run";
/** 0.13.1: the most `keepFused` may be. */
export declare const MAX_KEEP_FUSED = 20;
/** The default of `documentSlots`: how many of the first documents of a one-result-per-document search are sure of a passage in the reranker's window. Never more than half of `topN`, rounded down (0.13.4; 0.13.3's default was
 *  half of `topN`, which is what `"half"` still means, and it cost a long document the places of its later passages). */
export declare const DEFAULT_RERANK_DOCUMENT_SLOTS = 4;
/** The built-in reranker (`provider: "local"`, 0.12.0): the weights file a cross-encoder export is usually called, 2 threads and pairs of at most 256 tokens (measured: 0.6 s for 12 passages of about 200 tokens), the best 12 passages, and a time limit
 *  that is a second more than a rerank takes on a loaded machine. Pairs go through the model 8 at a time (a larger batch only costs memory). */
export declare const DEFAULT_LOCAL_RERANK_MODEL_FILE = "model_int8.onnx";
export declare const DEFAULT_LOCAL_RERANK_THREADS = 2;
export declare const DEFAULT_LOCAL_RERANK_MAX_TOKENS = 256;
export declare const DEFAULT_LOCAL_RERANK_TOP_N = 12;
export declare const DEFAULT_LOCAL_RERANK_TIMEOUT_MS = 2500;
export declare const LOCAL_RERANK_BATCH = 8;
/** The host name shown for a reranker that runs inside this process. */
export declare const LOCAL_RERANK_HOST = "in-process";
/** 0.13.4: the places of the reranker's window a one-result-per-document search keeps for candidates under the embedding floor, however long the list is (never more than `documentSlots`). */
export declare const RERANK_RESERVED_CANDIDATES = 4;
/** How many of the best passages of the FUSED order are always kept in the answer window, whatever the reranker thinks (a table scores near zero with a reranker); at most half of the window. */
export declare const RERANK_FUSED_KEEP = 3;
/** The most candidates under the embedding floor (not admitted by the search) that a reranker may let into one result, however many it likes (0.12.0). */
export declare const RERANK_MAX_ADMITTED = 2;
/** The fewest passages the search DID admit that the reranker's window must hold before any candidate under the floor may be let in (0.12.1). With one or two the bar is a single score and can be very low: in a thin list a passage the reranker scored far below zero came in. */
export declare const RERANK_MIN_LISTED_TO_ADMIT = 3;
export interface RerankSettings {
    provider: 'cohere-compatible' | 'tei' | 'local' | 'workers-ai'; /** 0.13.1, only when set to "similarity" */
    blendBy?: 'similarity'; /** 0.13.1, only when set: in place of RERANK_FUSED_KEEP */
    keepFused?: number; /** 0.13.3: the number of places (`"half"` and the libraries' own values worked out; absent = the default) */
    documentSlots?: number; /** only with provider "local" */
    local?: LocalRerankSettings; /** empty for the built-in reranker */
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
type Searched = Pick<CorpusConfig, 'sensitive' | 'rerank'> & {
    id?: string;
};
/** The settings for a search that reads `searched`. Privacy: an endpoint on this machine or a private network is used as it is; any other endpoint needs `"private": false` AND https, and is never used when a library that
 *  is read is marked `sensitive` (nothing lifts that). The sentences name no host: a search result may reach a caller who must not learn where the reranker is (`doctor` shows the host). */
export declare function resolveRerank(cfg: LibrarianConfig, searched: readonly Searched[], env?: NodeJS.ProcessEnv): ResolvedRerank;
/** timeout = the endpoint did not answer in time; error = anything else (refused, HTTP error, a reply that is not a list of scores for these passages). The message never contains the key. */
export declare class RerankError extends Error {
    readonly state: 'timeout' | 'error';
    readonly status?: number | undefined;
    readonly fix?: string | undefined;
    constructor(state: 'timeout' | 'error', message: string, status?: number | undefined, /** the one thing to do about it (the built-in reranker: an install line, the files to copy) */ fix?: string | undefined);
}
export interface RerankCall {
    env: NodeJS.ProcessEnv;
    fetchFn?: typeof fetch; /** the built-in reranker: how the worker is run (tests, hosts: where its worker file is, a stand-in runtime) */
    local?: LocalOpts; /** the redaction policy and tally of this search (default: read from `env`) */
    guarding?: Guarding; /** what is known about each passage (same order) and its name in the tally */
    contexts?: ReadonlyArray<ScanContext | undefined>;
    sources?: ReadonlyArray<string>; /** cut each passage to this many characters AFTER it passed the policy */
    maxChars?: number; /** filled with the positions of the passages that were not sent (the policy withholds them): their score is the lowest of the others */
    withheld?: Set<number>;
}
/** One score per document, in the order the documents were sent. Accepts the cohere shape `{ results: [{ index, relevance_score }] }`, the TEI shape `[{ index, score }]` and `{ results: [{ index, score }] }`.
 *  Every document must be scored exactly once with a finite number: anything else is an error (a half-trusted reply would order passages by chance). */
export declare function parseScores(json: unknown, want: number): number[];
/** The `workers-ai` reply: `{ result: { response: [{ id, score }] } }` (the REST address wraps the model's output) or the bare `{ response: [...] }`; `id` is the position of the context in the request. Held to the same rules as the other shapes. */
export declare function parseWorkersAiScores(json: unknown, want: number): number[];
/** POST {baseUrl}/rerank (`workers-ai`: POST {baseUrl}/{model}); returns one score per document, in order. One call, no retry (a search waits for it); redirects are never followed. Throws RerankError. */
export declare function rerankScores(s: RerankSettings, query: string, unsafe: Array<string | PassageParts>, o: RerankCall): Promise<number[]>;
/** The order of the candidates (indices into the fused list, best first) after blending the fused order with the reranker's, BY RANK: the fused score (a reciprocal-rank sum, about 0.03 to 0.05) and a reranker
 *  score (0 to 1, or a logit) are on unrelated scales, so neither is added to the other. Each candidate gets, in each list, `1 - rank / (n - 1)` (1 for the first, 0 for the last; ties of the reranker break
 *  by fused order), and `total = (1 - blend) * fused + blend * reranker`. Best total first; equal totals: the higher reranker score, then the better fused rank. blend 0 = the fused order exactly, 1 = the reranker order. */
export declare function blendOrder(scores: readonly number[], blend: number): number[];
/** 0.13.1, `blendBy: "similarity"`: the order (indices, best first) by `(1 - blend) * similarity + blend * score`, both AS THEY COME (no ranks, no scaling), so it means what it says only when the two are on comparable scales
 *  (a cosine similarity and a score of 0 to 1; a logit outweighs the similarity). Equal totals: the higher reranker score, then the better fused rank. */
export declare function blendValues(similarities: readonly number[], scores: readonly number[], blend: number): number[];
/** Which passages, in which order, a search of `k` returns. `order` = the blend order of the reranked head (indices 0..head-1 of the fused list); the fused list continues after it (`pool` passages in all, in fused order).
 *  THE TABLE RULE: the first `min(keep, floor(k / 2), head)` (`keep` = RERANK_FUSED_KEEP unless the block says otherwise) passages of the FUSED order are always in the result, wherever the reranker puts them (a reranker scores a table near zero); the other places are
 *  filled from the blend order, best first. The result is shown in blend order. So the result is the union of (the top by blend) and (the top by fused rank). */
export declare function arrangeWindow(order: readonly number[], pool: number, k: number, keep?: number): number[];
/** How a search's reranking went (present on a result only when a `rerank` block is configured). `order`: `blend` = the passages are in blend order (the first `candidates` were reranked), `fused` = the fused order, untouched.
 *  The reason names no host and no model. */
export interface RerankInfo {
    state: 'ok' | 'failed' | 'off' | 'skipped';
    order: 'blend' | 'fused'; /** why, for a state that is not ok */
    reason?: string; /** 0.12.0, the built-in reranker only, a state that is not ok: the one thing to do about it */
    fix?: string; /** ok only */
    blend?: number; /** ok only: how many passages were sent */
    candidates?: number; /** 0.13.1, ok only, when the order is the blend of meaning similarity and reranker score (`blendBy: "similarity"`) */
    blendBy?: 'similarity'; /** 0.13.2, ok only, when the search asked for the per-document step (`perDocument` / `dedupe`): that step ran AFTER the reranker, on the reranked order (without the field it ran on the fused order) */
    perDocumentAfter?: true; /** 0.13.3, ok only, with the per-document step: how many of the first `documentSlots` documents of the list have their best passage in the window; absent when none */
    documentSlots?: number;
}
export interface Reranked {
    hits: Hit[];
    info: RerankInfo; /** only when the reranker is configured and did not answer (or is switched off): the sentence for the result's `note` */
    note?: string;
}
/** Rerank the fused top of `pool` (all passages, best first, already deduplicated) and return at most `k`. Never throws: every failure keeps the fused order and is reported in `info` and `note`.
 *  `o.extra` (0.12.0): candidates the admission rule of the search did NOT let into `pool` (a neural score under `semanticMin`, a passage only the second word pass found), best first. They join the window behind the pool as
 *  candidates only, and after the blend one is shown ONLY when the window holds at least RERANK_MIN_LISTED_TO_ADMIT pool passages (0.12.1) and the reranker's own score puts it above their median, and at most RERANK_MAX_ADMITTED (the two it scores highest); the others are dropped. A shown one
 *  carries `admittedBy: 'rerank'`. Whenever the reranker is not used or does not answer, the result is `pool` alone, as the search admitted it.
 *  `o.perDocument` (0.13.2): the per-document step of the search. `candidates` = the passages before that step (best first; `pool` is what the step made of them). The window is then cut from `candidates` (0.13.3:
 *  `documentWindow`, which makes sure the first `documentSlots` documents have a passage in it), and the step runs on the reranked order (`reduceReranked`). A passage of `candidates` that is not sent follows the reranked ones in
 *  fused order. Every path on which the reranker is not used or does not answer still returns `pool`. */
export declare function rerankHits(resolved: ResolvedRerank, query: string, pool: Hit[], k: number, o: RerankCall & {
    lexical?: boolean;
    extra?: Hit[];
    perDocument?: {
        candidates: Hit[];
        reduce: (hits: Hit[]) => Hit[];
    };
}): Promise<Reranked>;
/** off = switched off (reason); invalid = the block cannot be used (reason); configured = settings are valid (the endpoint is not probed: `status`); ok | timeout | error = the endpoint answered a probe or not (`doctor`). The built-in reranker is also `error` (with `fix`) when a file or the runtime is missing, which `status` can see without loading anything. */
export type RerankState = 'off' | 'invalid' | 'configured' | 'ok' | 'timeout' | 'error';
export interface RerankReport {
    state: RerankState;
    reason?: string;
    provider?: 'cohere-compatible' | 'tei' | 'local' | 'workers-ai'; /** 0.13.1, only when set to "similarity" */
    blendBy?: 'similarity'; /** 0.13.1, only when not the default */
    keepFused?: number; /** 0.13.3, only when `documentSlots` is set (in the block or by a library): the places a one-result-per-document search over these libraries gives to one passage of a document each */
    documentSlots?: number; /** 0.13.3, only when a library sets its own: those values, by library id */
    libraryDocumentSlots?: Record<string, number>; /** 0.13.4, only when libraries set their own and the value in force is none of them: where it comes from */
    documentSlotsFrom?: 'block' | 'default';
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
    /** only with the built-in reranker (`provider: "local"`): the one thing to do about a state that is not ready or ok */ fix?: string; /** the files and runtime found, the hashes and the load time of what is loaded */
    local?: LocalRerankFacts;
}
/** The state of reranking from the configuration alone (no network, no model load); undefined when no `rerank` block exists. `libraries` are the libraries the report covers (a sensitive one forbids a public endpoint). `local`: how the built-in reranker is run (tests, hosts). */
export declare function rerankReport(cfg: LibrarianConfig, libraries: readonly Searched[], env?: NodeJS.ProcessEnv, local?: LocalOpts): RerankReport | undefined;
/** The fixed probe: two tiny passages and the doctor's neutral question. Only a report that is `configured` is probed; any other report is returned as it is. The built-in reranker is LOADED here (the one slow step, paid by `doctor` so it shows what a first question would wait for). */
export declare function probeRerank(cfg: LibrarianConfig, libraries: readonly Searched[], env: NodeJS.ProcessEnv, report: RerankReport, probeQuery: string, o?: {
    fetchFn?: typeof fetch;
    local?: LocalOpts;
}): Promise<RerankReport>;
/** The lines `doctor` and `status` print for the reranking of the install (nothing when no block exists). */
export declare function formatRerank(r: RerankReport | undefined): string[];
export {};
