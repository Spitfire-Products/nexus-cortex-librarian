import type { CorpusConfig, LibrarianConfig, SemanticEngine } from './config.js';
import { type LocalOpts } from './embed/localEmbedder.js';
import type { ScanContext } from './redact/index.js';
import { type Guarding, type PassageParts } from './redaction.js';
export declare const DEFAULT_QUERY_TIMEOUT_MS = 4000;
export declare const DEFAULT_INDEX_TIMEOUT_MS = 30000;
export declare const DEFAULT_BATCH = 32;
export declare const DEFAULT_SEMANTIC_MIN = 0.3;
/** 0.12.0: the neural leg takes this many candidates (a reranker or the fusion needs a pool of about this size), and a word search that found nothing is repeated with this share of the question's rarity mass required. Measured on the invented shop library (README: "0.12.0"). */
export declare const DEFAULT_NEURAL_DEPTH = 24;
export declare const DEFAULT_WORDS_FLOOR = 0.2;
/** The built-in embedder's defaults, from the measurements on a 4-core machine: 2 threads, batches of 8 (larger batches only cost memory), 512 tokens (the model's limit). A question may wait behind a running batch, so its limit is longer than an endpoint's. */
export declare const DEFAULT_LOCAL_THREADS = 2;
export declare const DEFAULT_LOCAL_BATCH = 8;
export declare const DEFAULT_LOCAL_MAX_TOKENS = 512;
export declare const DEFAULT_LOCAL_QUERY_TIMEOUT_MS = 8000;
export declare const DEFAULT_LOCAL_INDEX_TIMEOUT_MS = 120000;
/** 0.13.0, `provider: "gemini"`: the API's own address (a `baseUrl` replaces it, for a proxy), the task types sent, and the limits of one request. */
export declare const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
export declare const GEMINI_DOCUMENT_TASK = "RETRIEVAL_DOCUMENT";
export declare const GEMINI_QUERY_TASK = "RETRIEVAL_QUERY";
export declare const GEMINI_MAX_BATCH = 100;
export declare const GEMINI_MAX_TEXT_CHARS = 8000;
export declare const GEMINI_MAX_TITLE_CHARS = 200;
/** 0.13.0: how long one `index` run of a library waits in all for a rate limit (`embedding.rateLimitWaitMs`). */
export declare const DEFAULT_RATE_LIMIT_WAIT_MS = 600000;
/** The host name recorded in the vectors of the built-in embedder (there is no endpoint). */
export declare const LOCAL_HOST = "in-process";
/** The settings of the built-in embedder (`provider: "local"`). */
export interface LocalSettings {
    /** absolute folder holding the weights file and tokenizer.json */ modelDir: string; /** the weights file inside it */
    modelFile: string; /** absolute folder whose node_modules holds onnxruntime-node (else it is looked for where the librarian is installed, then in the current project) */
    runtimeDir?: string;
    threads: number;
    maxTokens: number;
    pooling: 'cls' | 'mean'; /** a label for the weights (for example "fp16-optimised"), recorded in the vector file */
    precision?: string;
}
export interface EmbeddingSettings {
    /** absent = openai-compatible (settings built by hand before the built-in embedder existed) */ provider?: 'openai-compatible' | 'local' | 'gemini'; /** endpoints only: the most `index` waits for a rate limit in one run (default 600000 ms) */
    rateLimitWaitMs?: number; /** only with provider "local" */
    local?: LocalSettings;
    /** empty for the built-in embedder */ baseUrl: string; /** host[:port] of baseUrl: all that is ever stored or printed of it (a URL may carry a path or a token) */
    host: string; /** loopback or private network: passages may go there without --yes (the built-in embedder: always, nothing leaves the process) */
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
    engine: SemanticEngine; /** how many neural candidates are taken (0.12.0) */
    depth: number; /** the coverage floor of the second word pass (0.12.0) */
    wordsFloor: number;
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
    readonly fix?: string | undefined;
    rateLimited?: true; /** 0.13.0, only with `rateLimited`: how long the endpoint asked to wait */
    retryAfterMs?: number;
    constructor(state: 'timeout' | 'error', message: string, status?: number | undefined, /** the one thing to do about it (the built-in embedder: an install line, the files to copy) */ fix?: string | undefined);
}
export interface EmbedCall {
    /** the built-in embedder: a question goes ahead of indexing batches (default index) */ priority?: 'query' | 'index'; /** the built-in embedder: how it is run (tests, hosts) */
    local?: LocalOpts;
    env: NodeJS.ProcessEnv; /** the whole call, retries included */
    timeoutMs: number; /** extra tries after a 429 or a 5xx (default 2) */
    retries?: number; /** first wait before a retry, doubled each time (default 400) */
    backoffMs?: number;
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    /** 0.13.0, `provider: "gemini"`: what the texts are (default: passages of documents) and, for passages, the title of the document each one is from */ task?: 'query' | 'document';
    titles?: ReadonlyArray<string | undefined>;
    /** 0.13.0: hand a rate limit (429, or 503 with a time to come back) back at once, with `retryAfterMs`, instead of retrying it here (`index` waits those out itself) */ deferRateLimit?: boolean;
    /** the redaction policy and tally of this operation (default: read from `env`), and what is known about each text (same order) and its name in the tally */ guarding?: Guarding;
    contexts?: ReadonlyArray<ScanContext | undefined>;
    sources?: ReadonlyArray<string>;
}
export { l2normalize } from './embed/vecmath.js';
/** How long a 429 / 503 asks to be left alone, in ms (undefined = it did not say): the `Retry-After` header (seconds or a date), else the `retryDelay` of a Google error body. Only that number is ever taken from the body. */
export declare function retryAfterOf(header: string | null, body: string, now?: number): number | undefined;
/** Where the texts of these settings go (the built-in embedder: nowhere). */
export declare const embeddingDestination: (s: EmbeddingSettings) => {
    url?: string;
    inProcess?: boolean;
};
/** A passage to embed: the configured prefix, its heading trail and its text, apart. */
export interface EmbedPassage extends PassageParts {
    prefix: string;
}
/** The one string a passage is sent as: the prefix, the heading trail, then the text (vectors.ts `embedInput`). */
export declare const joinedInput: (p: EmbedPassage) => string;
/** One text (a question) or passage as it may be embedded. A passage is guarded by parts, with its context, and joined afterwards. The configured prefix is not part of the document (a table header must stay at the start of
 *  its line), so it is put back after the guard. */
export declare function safeToEmbed(s: EmbeddingSettings, text: string | EmbedPassage, g: Guarding, context: ScanContext, source: string): {
    text: string;
    blocked?: true;
    refused?: string;
};
/** POST {baseUrl}/embeddings with `{ model, input: [...], dimensions? }` (provider `gemini`: Google's own shape, see `requestOf`); returns one L2-normalised vector per input, in order. 429 and 5xx are retried with a doubling wait (bounded by the call's time limit and `retries`);
 *  nothing else is retried. Throws EmbedError. */
export declare function embedTexts(s: EmbeddingSettings, unsafe: Array<string | EmbedPassage>, call: EmbedCall): Promise<Float32Array[]>;
/** A failure of the built-in embedder as the error the rest of the package already knows: a timeout stays a timeout, everything else is an error, and the one-line fix travels with it. */
export declare function toEmbedError(e: unknown): EmbedError;
/** The query side: the query prefix, then one embedding; short time limit and one retry (a search waits for it). */
export declare function embedQuery(s: EmbeddingSettings, query: string, o: {
    env: NodeJS.ProcessEnv;
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    local?: LocalOpts;
    guarding?: Guarding;
    context?: ScanContext;
}): Promise<Float32Array>;
