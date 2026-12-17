import type { CorpusConfig, LibrarianConfig, SemanticEngine } from './config.js';
export declare const DEFAULT_QUERY_TIMEOUT_MS = 4000;
export declare const DEFAULT_INDEX_TIMEOUT_MS = 30000;
export declare const DEFAULT_BATCH = 32;
export declare const DEFAULT_SEMANTIC_MIN = 0.3;
export interface EmbeddingSettings {
    baseUrl: string; /** host[:port] of baseUrl: all that is ever stored or printed of it (a URL may carry a path or a token) */
    host: string; /** loopback or private network: passages may go there without --yes */
    private: boolean;
    model: string;
    apiKeyEnv?: string;
    dimensions?: number;
    queryPrefix: string;
    documentPrefix: string;
    batch: number;
    /** the time one embedding call may take: the configured timeoutMs, else 4 s for a query and 30 s for an indexing batch */ queryTimeoutMs: number;
    indexTimeoutMs: number;
    quantize: 'int8' | 'float32';
    semanticMin: number;
    engine: SemanticEngine;
}
/** none = no embedding block applies (nothing to report, ever); off = a block exists but is not used (reason; `killed` = the package kill switch, worth a note); invalid = the block cannot be used (reason; `refusal` = a sensitive library and an endpoint outside this machine / private network). */
export type ResolvedEmbedding = {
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
    s: EmbeddingSettings;
};
/** LIBRARIAN_EMBEDDING=off (also 0, false, no): no embedding call is made and no stored vector is read. A package-level variable, not a harness lever. */
export declare function embeddingKilled(env?: NodeJS.ProcessEnv): boolean;
/** The engine a library uses: its own `semantic.engine`, else the top-level one, else auto. An unknown value is auto. */
export declare function engineOf(cfg: LibrarianConfig, corpus: CorpusConfig): SemanticEngine;
export declare function resolveEmbedding(cfg: LibrarianConfig, corpus: CorpusConfig, env?: NodeJS.ProcessEnv): ResolvedEmbedding;
/** timeout = the endpoint did not answer in time; error = anything else (refused, HTTP error, a reply that is not an embedding list, the wrong dimension). The message never contains the key. */
export declare class EmbedError extends Error {
    readonly state: 'timeout' | 'error';
    readonly status?: number | undefined;
    constructor(state: 'timeout' | 'error', message: string, status?: number | undefined);
}
export interface EmbedCall {
    env: NodeJS.ProcessEnv; /** the whole call, retries included */
    timeoutMs: number; /** extra tries after a 429 or a 5xx (default 2) */
    retries?: number; /** first wait before a retry, doubled each time (default 400) */
    backoffMs?: number;
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
}
export declare function l2normalize(v: ArrayLike<number>): Float32Array;
/** POST {baseUrl}/embeddings with `{ model, input: [...], dimensions? }`; returns one L2-normalised vector per input, in order. 429 and 5xx are retried with a doubling wait (bounded by the call's time limit and `retries`);
 *  nothing else is retried. Throws EmbedError. */
export declare function embedTexts(s: EmbeddingSettings, texts: string[], o: EmbedCall): Promise<Float32Array[]>;
/** The query side: the query prefix, then one embedding; short time limit and one retry (a search waits for it). */
export declare function embedQuery(s: EmbeddingSettings, query: string, o: {
    env: NodeJS.ProcessEnv;
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
}): Promise<Float32Array>;
