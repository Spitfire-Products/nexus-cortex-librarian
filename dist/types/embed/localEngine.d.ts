import { type BackendFactory, type LocalBackend, type LocalProblem } from './localBackend.js';
import { RerankEngines, type RerankParams } from './rerankEngine.js';
import { WordPiece } from './wordpiece.js';
export type Pooling = 'cls' | 'mean';
/** Everything a worker needs to start: plain data, no functions. `backendModule` (tests only) names a module whose default export is a BackendFactory, used instead of the real runtime. */
export interface EngineInit {
    modelDir: string;
    modelFile: string;
    threads: number;
    runtimeDir?: string;
    cwd: string;
    runtimeFrom?: string;
    backendModule?: string;
}
/** What a loaded engine knows about itself; the hashes go into the vector file. */
export interface LoadedInfo {
    runtime: string;
    modelFile: string;
    modelBytes: number;
    modelSha256: string;
    tokenizerBytes: number;
    tokenizerSha256: string; /** ms to create the session */
    loadMs: number; /** ms to hash the two files */
    hashMs: number;
    loadedAt: string;
}
export interface EmbedParams {
    pooling: Pooling;
    maxTokens: number;
    batch: number;
}
/** The pooled, normalised vectors of already tokenized texts through one backend (pure given the backend). */
export declare function embedWith(backend: LocalBackend, tok: WordPiece, texts: string[], p: EmbedParams): Promise<Float32Array[]>;
export declare class LocalEngine {
    private readonly init;
    private readonly factory?;
    private backend;
    private loading;
    private info;
    private readonly tokenizers;
    constructor(init: EngineInit, factory?: BackendFactory | undefined);
    get loaded(): LoadedInfo | null;
    private tokenizer;
    /** Check the files, create the session, hash the two files. Safe to call twice (the second call waits for the first). */
    load(): Promise<LoadedInfo>;
    embed(texts: string[], p: EmbedParams): Promise<Float32Array[]>;
    /** Release the model. A load that is still running is waited for first, so its session is not left behind. */
    close(): Promise<void>;
}
export type WorkerRequest = {
    id: number;
    op: 'load';
} | ({
    id: number;
    op: 'embed';
    texts: string[];
} & EmbedParams) | {
    id: number;
    op: 'close';
}
/** 0.12.0, the reranker (one more session in the same worker; `target` names its model folder and settings): load it, or score the passages against the question */
 | {
    id: number;
    op: 'rerank-load';
    target: EngineInit;
} | ({
    id: number;
    op: 'rerank';
    target: EngineInit;
    query: string;
    texts: string[];
} & RerankParams);
/** True for the two requests that belong to the reranker (its loaded state is kept apart from the embedder's). */
export declare const isRerankRequest: (r: WorkerRequest) => r is Extract<WorkerRequest, {
    op: "rerank-load" | "rerank";
}>;
export type WorkerReply = {
    id: number;
    ok: true;
    result: unknown;
    info: LoadedInfo | null;
} | {
    id: number;
    ok: false;
    error: {
        kind: LocalProblem;
        message: string;
        fix?: string;
    };
};
/** Answer one request with an engine: the same code runs in the worker thread and inline. Never throws: a failure is a reply. */
export declare function serve(engine: LocalEngine, m: WorkerRequest, rerankers?: RerankEngines): Promise<WorkerReply>;
