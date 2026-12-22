import { type BackendFactory } from './localBackend.js';
import { type EngineInit, type LoadedInfo, type Pooling, type WorkerReply, type WorkerRequest } from './localEngine.js';
export { disableRuntimeTelemetry, RUNTIME_TELEMETRY_ENV } from './runtimeTelemetry.js';
/** A question that finds the model not loaded yet waits at most this long. */
export declare const COLD_QUERY_WAIT_MS = 3000;
/** The environment variable with which a command-line run says how many seconds it waits for a model to load: a question, `doctor` and `index` alike (default DEFAULT_LOAD_TIMEOUT_MS). */
export declare const LOAD_WAIT_ENV = "LIBRARIAN_LOAD_WAIT_SEC";
/** How long a failed load is remembered (a question does not retry the load before that). */
export declare const LOAD_FAILURE_MS = 60000;
/** Default time `prepare()` and the first indexing batch may take to load the model. */
export declare const DEFAULT_LOAD_TIMEOUT_MS = 60000;
/** How long `close()` waits for the worker to release the model before it stops the worker anyway. */
export declare const CLOSE_WAIT_MS = 2000;
/** The wait of a one-shot process for a model load, in ms: LIBRARIAN_LOAD_WAIT_SEC when it is a number above zero (at most an hour), else DEFAULT_LOAD_TIMEOUT_MS. */
export declare function coldWaitFromEnv(env?: NodeJS.ProcessEnv): number;
/** How the embedder is run: tests and hosts only. `backend` (a function, so inline only) replaces the real runtime; `backendModule` does the same inside a worker; `workerFile: null` forces the inline path;
 *  `runtimeFrom` is the file the "where the librarian is installed" lookup starts from. */
export interface LocalOpts {
    workerFile?: string | null;
    backend?: BackendFactory;
    backendModule?: string;
    runtimeFrom?: string;
    cwd?: string;
    /** Who uses the embedder (a `createLibrarian` instance passes itself): `close()` of the last owner releases it. Not part of the key that picks the embedder. */ owner?: object;
    /** 0.12.1, for a process that asks and then ends (the command line sets it): a question that finds a model not loaded waits this long for the load (counted from when the load began) instead of COLD_QUERY_WAIT_MS, and a timeout says so instead of promising anything about a later question. From 0.12.2 the same limit is the one for a load made by a probe (`doctor`) or by `prepare()` (`index`), and a limit under COLD_QUERY_WAIT_MS holds for every question, not only the first. Not part of the key that picks the embedder. */ coldWaitMs?: number;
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
    timeoutMs: number; /** a question only: see LocalOpts.coldWaitMs */
    coldWaitMs?: number;
}
/** `coldWaitMs` of these options as `prepare()` takes it; nothing for a long-lived host. */
export declare const coldWaitOf: (o: LocalOpts | undefined) => {
    coldWaitMs?: number;
};
/** The dist/embedWorker.js next to this code (this code sits in dist/index.js or a dist/chunk-*.js, the same folder); null in a source checkout. */
export declare function defaultEmbedWorkerFile(fromUrl?: string): string | null;
/** `close` asks the engine to release the model (bounded by `waitMs`), then stops the thread; it never rejects. */
export interface Transport {
    send(req: WorkerRequest): Promise<WorkerReply>;
    close(waitMs?: number): Promise<void>;
    readonly thread: 'worker' | 'inline';
}
/** The state of one model of the worker, as `state()` gives it for the embedder. */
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
    private readonly own;
    private readonly rr;
    private threadKind;
    constructor(init: EngineInit, make: (onExit: () => void) => Transport, thread: 'worker' | 'inline');
    get loadedInfo(): LoadedInfo | null;
    private stateOf;
    state(): EmbedderState;
    /** The state of one reranker in this worker (nothing loaded, nothing failed, until it is used). */
    rerankState(target: EngineInit): EmbedderState;
    private enqueue;
    private pump;
    private remembered;
    /** Load the model now (a host calls this at start-up). `retry` forgets a remembered failure first. `coldWaitMs` (a one-shot process, see LocalOpts) replaces `timeoutMs` as the limit of the load. Resolves with what the engine knows about itself. */
    prepare(o?: {
        timeoutMs?: number;
        retry?: boolean;
        coldWaitMs?: number;
    }): Promise<LoadedInfo>;
    /** One vector per text, in order, normalised (not yet stored as int8). A question (`priority: 'query'`) goes ahead of queued indexing batches. */
    embed(texts: string[], o: JobOptions): Promise<Float32Array[]>;
    private rerankTrack;
    /** 0.12.0: load a reranker (one more session in this worker) now; `retry` forgets a remembered failure first. */
    prepareRerank(target: EngineInit, o?: {
        timeoutMs?: number;
        retry?: boolean;
        coldWaitMs?: number;
    }): Promise<LoadedInfo>;
    /** 0.12.0: one score per passage, in order (raw logits of a cross-encoder). A rerank is a QUESTION: it goes ahead of queued indexing batches, and one that finds the model not loaded waits at most COLD_QUERY_WAIT_MS (or `coldWaitMs`, see LocalOpts). */
    rerank(target: EngineInit, query: string, texts: string[], o: {
        maxTokens: number;
        batch: number;
        timeoutMs: number;
        coldWaitMs?: number;
    }): Promise<number[]>;
    get isClosed(): boolean;
    /** True while a model is being created (a native call that cannot be cancelled: stopping the thread inside it makes the runtime abort the whole process): the embedder's or a reranker's. */
    get loading(): boolean;
    /** Release the model and stop the worker. Work waiting in the queue and the request under way are rejected as `stopped`; the worker is asked to release the model first and is stopped after at most `CLOSE_WAIT_MS`
     *  even if it does not answer. A load that is still running is the one thing that cannot be cut off safely (the runtime aborts the process when its thread is stopped inside the native call that creates the session):
     *  `loadWaitMs` lets a command-line run wait that long for it instead (default `CLOSE_WAIT_MS`: a host that closes while the model loads accepts that risk). A closed embedder is not handed out again (`getLocalEmbedder` makes a new one) and answers every call with `stopped`. Safe to call twice. */
    close(o?: {
        loadWaitMs?: number;
    }): Promise<void>;
}
export declare function getLocalEmbedder(t: LocalTarget, o?: LocalOpts): LocalEmbedder;
/** An owner (a `createLibrarian` instance) lets go: every embedder it used and that no other owner uses is closed. Resolves when they are released. */
export declare function releaseLocalEmbedders(owner: object): Promise<void>;
/** Stop every embedder this process started, those made with a `backend` factory included, and forget them. A command-line run, a script and a host that shuts down call it at the end (an idle worker does not hold a process open, but the model is released cleanly). `loadWaitMs`: see `LocalEmbedder.close`. */
export declare function closeLocalEmbedders(o?: {
    loadWaitMs?: number;
}): Promise<void>;
/** The built-in reranker for a model file: a handle on one session in a worker thread, behind the embedder's queue (a rerank has question priority). It joins the worker of an embedder that is already running in this process
 *  the same way (same `backend` store, same worker file option), so the process keeps ONE worker thread; with no embedder running it makes a worker of its own. Closing the host (`closeLocalEmbedders`, `Librarian.close()`,
 *  the command line's ending) releases the reranker too. */
export declare class LocalReranker {
    readonly host: LocalEmbedder;
    readonly init: EngineInit;
    constructor(host: LocalEmbedder, init: EngineInit);
    /** load the model now; resolves with the hashes and the load time */
    prepare(o?: {
        timeoutMs?: number;
        retry?: boolean;
        coldWaitMs?: number;
    }): Promise<LoadedInfo>;
    /** one raw logit per passage, in order */
    score(query: string, texts: string[], o: {
        maxTokens: number;
        batch: number;
        timeoutMs: number;
        coldWaitMs?: number;
    }): Promise<number[]>;
    state(): EmbedderState;
    get loadedInfo(): LoadedInfo | null;
}
/** The reranker for a model file in this process (see `LocalReranker`). Looked up on every call: a closed host is never reused, the next call finds or makes another. */
export declare function getLocalReranker(t: LocalTarget, o?: LocalOpts): LocalReranker;
/** The reranker handle for a model file when a worker for these options is already running in this process; null when none is (nothing is started: `status` uses this to report what is loaded). */
export declare function peekLocalReranker(t: LocalTarget, o?: LocalOpts): LocalReranker | null;
