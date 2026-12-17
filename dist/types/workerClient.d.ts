import { Worker } from 'node:worker_threads';
import type { ReadArgs, ReadOp } from './ops.js';
export declare class WorkerUnavailableError extends Error {
    constructor(m: string);
}
export declare class WorkerTimeoutError extends Error {
    constructor(m: string);
}
export declare const DEFAULT_TIMEOUT_MS = 30000;
export declare const workerDisabled: (env: NodeJS.ProcessEnv) => boolean;
export declare function workerTimeoutMs(env: NodeJS.ProcessEnv): number;
/** The worker file next to this module: dist/searchWorker.js in the built package (this code sits in dist/index.js or a dist/chunk-*.js, the same directory).
 *  Under a TypeScript checkout (src/*.ts, vitest) there is no such file, so the answer is null and everything runs inline; tests pass an explicit file. */
export declare function defaultWorkerFile(fromUrl?: string): string | null;
export declare class WorkerClient {
    private readonly file;
    private worker;
    private ready;
    private pending;
    private seq;
    private crashes;
    private closed;
    /** the worker could not be started or keeps dying: every call is unavailable (callers run inline) */
    disabled: boolean;
    /** how many times a dead worker was replaced (tests, diagnostics) */
    restarts: number;
    constructor(file?: string | null);
    /** TEST HOOK: the live worker thread, if any. */
    get current(): Worker | null;
    private start;
    private failAll;
    private kill;
    private once;
    /** Run a read operation on the worker. A worker that dies mid-request is replaced once and the request retried; failing again, or a worker that cannot start, throws WorkerUnavailableError. */
    call(op: ReadOp, args: ReadArgs, o: {
        env: NodeJS.ProcessEnv;
        cwd: string;
        timeoutMs?: number; /** limit this call to these libraries (allow.ts); sent with the request, never kept by the worker */
        allowedCorpora?: readonly string[];
    }): Promise<unknown>;
    /** After a corpus_add / corpus_remove / corpus_refresh: drop the worker's memoised indexes (the main thread's own setup code does the same with resetCaches()). Fire and forget; starts nothing. */
    invalidate(): void;
    /** Stop the worker; later calls are unavailable. */
    close(): void;
}
export declare function acquireWorkerClient(file?: string | null | undefined): {
    client: WorkerClient;
    release(): void;
};
