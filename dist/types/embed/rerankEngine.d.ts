import { type BackendFactory, type LocalBackend } from './localBackend.js';
import type { EngineInit, LoadedInfo } from './localEngine.js';
import { WordPiece } from './wordpiece.js';
export interface RerankParams {
    maxTokens: number; /** pairs per model run */
    batch: number;
}
/** One score per passage, in order, through one backend (pure given the backend). */
export declare function scorePairs(backend: LocalBackend, tok: WordPiece, query: string, texts: string[], p: RerankParams): Promise<number[]>;
export declare class RerankEngine {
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
    score(query: string, texts: string[], p: RerankParams): Promise<number[]>;
    /** Release the model. A load that is still running is waited for first, so its session is not left behind. */
    close(): Promise<void>;
}
/** The rerank engines of one thread (a worker, or the calling thread for the inline path): one per model file and settings, made when the first request names it. */
export declare class RerankEngines {
    private readonly factory?;
    private readonly engines;
    constructor(factory?: BackendFactory | undefined);
    for(init: EngineInit): RerankEngine;
    closeAll(): Promise<void>;
}
