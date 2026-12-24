import type { Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig, SemanticEngine } from './config.js';
import { type EmbeddingSettings } from './embed.js';
import type { RedactionNotice, ScanContext } from './redact/index.js';
import { type Guarding } from './redaction.js';
import { type LocalOpts } from './embed/localEmbedder.js';
import { type LocalFacts } from './embed/localStatus.js';
import { type SgrepHint } from './sgrep.js';
import { type FoundIdentity, type VectorTask } from './vectors.js';
export interface NeuralCtx {
    guarding?: Guarding; /** one question is embedded once per search, whatever the number of libraries that share the endpoint */
    queries: Map<string, Promise<Float32Array>>;
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>; /** how the built-in embedder is run (tests, hosts) */
    local?: LocalOpts;
}
/** How the last neural call for a library went. `absent` = no vector for any current passage (run `index`); `reindex` = vectors exist but cannot answer (model, dimension, prefix or endpoint changed, or the file is damaged). */
export type NeuralOutcomeState = 'ok' | 'absent' | 'reindex' | 'timeout' | 'error';
export interface NeuralOutcome {
    state: NeuralOutcomeState;
    ms: number;
    hits: number;
    at: string; /** why, for a state that is not ok */
    message?: string; /** the built-in embedder only: the one thing to do about it */
    fix?: string; /** set when the built-in embedder (not an endpoint) answered or failed */
    provider?: 'local'; /** ok only: passages without a vector yet, and the number of passages */
    missing?: number;
    total?: number;
}
/** The recorded outcome of the last neural call per library (a copy). Per process and per worker thread. */
export declare function neuralHealth(): Record<string, NeuralOutcome>;
export declare function resetNeuralHealth(): void;
/** The context of every passage to be embedded, by content key: `passageContext`, the same parts every other route builds it from. The same words under two lead-ins are one passage to the embedder: any label above one of
 *  them counts. */
export declare function passageContexts(corpus: CorpusConfig, store: string, chunks: Chunk[], keys: readonly string[]): Map<string, ScanContext>;
/** The passages the neural leg proposes for a question (best first) and how the call went. The best `depth` by similarity are candidates; those under `semanticMin` carry `fill`: retrieve.ts keeps them out of the list and out of the fusion and offers them to a reranker; they are returned only when at least one passage cleared the floor (a question the library has nothing on gets nothing). `outcome.hits` counts the passages that cleared the floor. Never throws: every failure is an outcome. */
export declare function neuralHits(corpus: CorpusConfig, s: EmbeddingSettings, query: string, chunks: Chunk[], store: string, env: NodeJS.ProcessEnv, ctx: NeuralCtx, depth: number, allow?: (c: Chunk) => boolean): Promise<{
    hits: Array<{
        chunk: Chunk;
        score: number; /** under `semanticMin`: a candidate that only fills the pool */
        fill?: true;
    }>;
    outcome: NeuralOutcome;
}>;
/** What the built-in embedder has loaded in this process: the hashes and the runtime (undefined until the model has loaded: nothing is hashed just to answer a question). */
export declare function foundOf(s: EmbeddingSettings, local?: LocalOpts): FoundIdentity | undefined;
/** What a search says when the neural leg did not (fully) answer; null when it did. `fallback` names what answered instead. */
export declare function neuralNote(id: string, o: NeuralOutcome, fallback: string): string | null;
/** The sentence part for what answers instead of the neural leg. */
export declare const fallbackLabel: (engine: SemanticEngine, env: NodeJS.ProcessEnv, hint?: SgrepHint) => string;
/** none = no embedding block applies; off = a block exists but is not used (reason); invalid = it cannot be used (reason); absent = no vectors yet; reindex = vectors that cannot answer (reason); ready = vectors match
 *  (endpoint not probed); stale = some passages have no vector yet; ok = the endpoint answered a probe and every passage has a vector; timeout | error = the probe failed. */
export type NeuralState = 'none' | 'off' | 'invalid' | 'absent' | 'reindex' | 'ready' | 'stale' | 'ok' | 'timeout' | 'error';
export interface NeuralReport {
    state: NeuralState;
    engine: SemanticEngine;
    reason?: string;
    model?: string;
    host?: string;
    dim?: number;
    quantize?: 'int8' | 'float32'; /** passages with a vector / passages */
    embedded: number;
    total: number;
    /** 0.13.0, only with `provider: "gemini"`: the task types these settings send */ task?: VectorTask;
    /** a key variable is named and is (not) set in the environment: its value is never shown */ keySet?: boolean;
    probe?: {
        state: 'ok' | 'timeout' | 'error';
        ms: number;
        message?: string;
    };
    /** only with the built-in embedder (`provider: "local"`): */ provider?: 'local'; /** the one thing to do about a state that is not ready or ok */
    fix?: string; /** the files and runtime found, what the vectors recorded, what is loaded */
    local?: LocalFacts;
}
/** The state of the neural leg from the configuration and the stored vectors alone: no network, no embedding call. */
export declare function neuralReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, env: NodeJS.ProcessEnv, chunks: Chunk[], local?: LocalOpts): NeuralReport;
/** Run one real embedding call (the fixed probe question) against a report that is `ready` or `stale`; any other report is returned as it is. */
export declare function probeNeural(cfg: LibrarianConfig, corpus: CorpusConfig, env: NodeJS.ProcessEnv, report: NeuralReport, probeQuery: string, o?: {
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    local?: LocalOpts;
}): Promise<NeuralReport>;
export interface EmbedIndexOptions {
    /** the person agreed that passages leave this machine for an endpoint that is not on a private network */ yes?: boolean; /** print the estimate, send nothing, write nothing */
    dryRun?: boolean; /** ignore the stored vectors and embed everything again */
    force?: boolean;
    onProgress?: (p: {
        done: number;
        total: number;
        ms: number;
    }) => void; /** 0.13.0: called before each wait for a rate limit */
    onWait?: (w: RateLimitWait) => void;
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>; /** how the built-in embedder is run (tests, hosts) */
    local?: LocalOpts; /** write what is embedded so far every N batches (default 10) so an interrupted run keeps its progress */
    flushEvery?: number;
}
export interface EmbedEstimate {
    passages: number;
    chars: number;
    tokens: number;
}
/** 0.13.0: one wait for a rate limit: the status the endpoint answered with, how long this wait is, how long the run has waited before it, the limit, and the passages done. */
export interface RateLimitWait {
    status: number;
    waitMs: number;
    waitedMs: number;
    limitMs: number;
    done: number;
    total: number;
}
/** 0.13.0: the waits for a rate limit are never shorter than what the endpoint asks for, and never shorter than a backoff that starts here, doubles and stops here. */
export declare const RATE_LIMIT_FIRST_WAIT_MS = 2000;
export declare const RATE_LIMIT_MAX_BACKOFF_MS = 60000;
/** The one line of a wait (the command line prints it on stderr). */
export declare const rateLimitLine: (w: RateLimitWait) => string;
export interface EmbedIndexResult {
    corpus: string;
    state: 'none' | 'off' | 'invalid' | 'up-to-date' | 'dry-run' | 'refused' | 'embedded' | 'failed'; /** unique passages (by content key) */
    total: number;
    reused: number;
    embedded: number;
    estimate?: EmbedEstimate;
    /** the lines `index` prints (nothing at all when no embedding block applies) */ lines: string[]; /** 0 ok; 1 the endpoint failed; 3 refused, or the settings are unusable */
    exitCode: number;
    ms: number; /** only when something was masked before it was embedded, or withheld from the embedder */
    redaction?: RedactionNotice;
}
/** Embed the passages of one library that have no stored vector, in batches, reusing every vector whose content key is unchanged. A first run against an endpoint outside this machine and private networks prints
 *  the estimate and stops unless `yes`; a `sensitive` library never sends anything to such an endpoint. */
export declare function embedIndex(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, o?: EmbedIndexOptions): Promise<EmbedIndexResult>;
