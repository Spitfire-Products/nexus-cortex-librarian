import { type BackendFactory } from './localBackend.js';
import { type EngineInit, type LoadedInfo, type Pooling, type WorkerReply, type WorkerRequest } from './localEngine.js';
/** A question that finds the model not loaded yet waits at most this long. */
export declare const COLD_QUERY_WAIT_MS = 3000;
/** How long a failed load is remembered (a question does not retry the load before that). */
export declare const LOAD_FAILURE_MS = 60000;
/** Default time `prepare()` and the first indexing batch may take to load the model. */
export declare const DEFAULT_LOAD_TIMEOUT_MS = 60000;
/** How the embedder is run: tests and hosts only. `backend` (a function, so inline only) replaces the real runtime; `backendModule` does the same inside a worker; `workerFile: null` forces the inline path;
 *  `runtimeFrom` is the file the "where the librarian is installed" lookup starts from. */
export interface LocalOpts {
    workerFile?: string | null;
    backend?: BackendFactory;
    backendModule?: string;
    runtimeFrom?: string;
    cwd?: string;
}
/** What the embedder needs from the settings of a library. */
export interface LocalTarget {
    modelDir: string;
    modelFile: string;
    threads: number;
    runtimeDir?: string;
}
export interface JobOptions {
    priority: 'query' | 'index';
    pooling: Pooling;
    maxTokens: number;
    batch: number;
    timeoutMs: number;
}
/** The dist/embedWorker.js next to this code (this code sits in dist/index.js or a dist/chunk-*.js, the same folder); null in a source checkout. */
export declare function defaultEmbedWorkerFile(fromUrl?: string): string | null;
export interface Transport {
    send(req: WorkerRequest): Promise<WorkerReply>;
    close(): void;
    readonly thread: 'worker' | 'inline';
}
export interface EmbedderState {
    loaded: boolean;
    loading: boolean;
    thread: 'worker' | 'inline';
    info: LoadedInfo | null; /** ms since the load began, while it is running */
    loadingMs?: number;
    failure?: {
        kind: string;
        message: string;
        fix?: string;
        at: string;
    };
}
export declare class LocalEmbedder {
    readonly init: EngineInit;
    private readonly make;
    private transport;
    private queue;
    private current;
    private seq;
    private closed;
    private info;
    private failure;
    private loadStart;
    private threadKind;
    constructor(init: EngineInit, make: (onExit: () => void) => Transport, thread: 'worker' | 'inline');
    get loadedInfo(): LoadedInfo | null;
    state(): EmbedderState;
    private enqueue;
    private pump;
    private remembered;
    /** Load the model now (a host calls this at start-up). `retry` forgets a remembered failure first. Resolves with what the engine knows about itself. */
    prepare(o?: {
        timeoutMs?: number;
        retry?: boolean;
    }): Promise<LoadedInfo>;
    /** One vector per text, in order, normalised (not yet stored as int8). A question (`priority: 'query'`) goes ahead of queued indexing batches. */
    embed(texts: string[], o: JobOptions): Promise<Float32Array[]>;
    /** Stop the worker and free the model; the next call starts it again. */
    close(): Promise<void>;
}
/** The embedder for a model file (the same one for every library and every `createLibrarian` instance of this process that names it; the folder the runtime lookup starts from is the first caller's). */
export declare function getLocalEmbedder(t: LocalTarget, o?: LocalOpts): LocalEmbedder;
/** Stop every embedder this process started (tests and hosts that shut down; an idle worker never keeps a process alive by itself). */
export declare function closeLocalEmbedders(): Promise<void>;
