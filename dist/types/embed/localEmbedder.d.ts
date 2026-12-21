import { type BackendFactory } from './localBackend.js';
import { type EngineInit, type LoadedInfo, type Pooling, type WorkerReply, type WorkerRequest } from './localEngine.js';
/** A question that finds the model not loaded yet waits at most this long. */
export declare const COLD_QUERY_WAIT_MS = 3000;
/** How long a failed load is remembered (a question does not retry the load before that). */
export declare const LOAD_FAILURE_MS = 60000;
/** Default time `prepare()` and the first indexing batch may take to load the model. */
export declare const DEFAULT_LOAD_TIMEOUT_MS = 60000;
/** How long `close()` waits for the worker to release the model before it stops the worker anyway. */
export declare const CLOSE_WAIT_MS = 2000;
/** How the embedder is run: tests and hosts only. `backend` (a function, so inline only) replaces the real runtime; `backendModule` does the same inside a worker; `workerFile: null` forces the inline path;
 *  `runtimeFrom` is the file the "where the librarian is installed" lookup starts from. */
export interface LocalOpts {
    workerFile?: string | null;
    backend?: BackendFactory;
    backendModule?: string;
    runtimeFrom?: string;
    cwd?: string;
    /** Who uses the embedder (a `createLibrarian` instance passes itself): `close()` of the last owner releases it. Not part of the key that picks the embedder. */ owner?: object;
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
/** `close` asks the engine to release the model (bounded by `waitMs`), then stops the thread; it never rejects. */
export interface Transport {
    send(req: WorkerRequest): Promise<WorkerReply>;
    close(waitMs?: number): Promise<void>;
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
    private closing;
    /** who named this embedder through `LocalOpts.owner` (a `createLibrarian` instance); the last one to close releases it */ readonly owners: Set<object>; /** set by `getLocalEmbedder`: takes this embedder out of its registry */
    onClosed: (() => void) | null;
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
    get isClosed(): boolean;
    /** True while the model is being created (a native call that cannot be cancelled: stopping the thread inside it makes the runtime abort the whole process). */
    get loading(): boolean;
    /** Release the model and stop the worker. Work waiting in the queue and the request under way are rejected as `stopped`; the worker is asked to release the model first and is stopped after at most `CLOSE_WAIT_MS`
     *  even if it does not answer. A load that is still running is the one thing that cannot be cut off safely (the runtime aborts the process when its thread is stopped inside the native call that creates the session):
     *  `loadWaitMs` lets a command-line run wait that long for it instead (default `CLOSE_WAIT_MS`: a host that closes while the model loads accepts that risk). A closed embedder is not handed out again (`getLocalEmbedder` makes a new one) and answers every call with `stopped`. Safe to call twice. */
    close(o?: {
        loadWaitMs?: number;
    }): Promise<void>;
}
/** The embedder for a model file (the same one for every library and every `createLibrarian` instance of this process that names it; the folder the runtime lookup starts from is the first caller's).
 *  A closed embedder is never returned: after `close()` the next call makes a new one. */
export declare function getLocalEmbedder(t: LocalTarget, o?: LocalOpts): LocalEmbedder;
/** An owner (a `createLibrarian` instance) lets go: every embedder it used and that no other owner uses is closed. Resolves when they are released. */
export declare function releaseLocalEmbedders(owner: object): Promise<void>;
/** Stop every embedder this process started, those made with a `backend` factory included, and forget them. A command-line run, a script and a host that shuts down call it at the end (an idle worker does not hold a process open, but the model is released cleanly). `loadWaitMs`: see `LocalEmbedder.close`. */
export declare function closeLocalEmbedders(o?: {
    loadWaitMs?: number;
}): Promise<void>;
