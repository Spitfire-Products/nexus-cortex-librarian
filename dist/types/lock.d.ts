export declare const LOCK_FILE = ".lock";
/** A heartbeat older than this means the holder is not working any more (whatever its pid says). */
export declare const STALE_MS = 120000;
/** How often the holder touches the lock file. */
export declare const HEARTBEAT_MS = 10000;
/** `LIBRARIAN_LOCK_WAIT_SEC` default: how long a second indexer waits for the first. */
export declare const DEFAULT_LOCK_WAIT_SEC = 120;
export declare const lockPath: (storeDir: string, corpusId: string) => string;
/** What a lock file holds. */
export interface LockInfo {
    pid: number; /** ISO time the holder took the lock */
    started: string;
    token: string;
}
/** The wait is over and another process still holds the lock. The message is the one the command line prints (exit code 3). */
export declare class LibraryBusyError extends Error {
    readonly corpus: string;
    readonly holder: Partial<LockInfo> | undefined;
    readonly waitedSec: number;
    readonly code: "busy";
    constructor(corpus: string, holder: Partial<LockInfo> | undefined, waitedSec: number);
}
/** `LIBRARIAN_LOCK_WAIT_SEC`: seconds (a fraction is fine; 0 = do not wait); anything else is the default. */
export declare function lockWaitSec(env?: NodeJS.ProcessEnv): number;
export interface LockOptions {
    env?: NodeJS.ProcessEnv;
    /** seconds to wait for a lock another process holds (default: `LIBRARIAN_LOCK_WAIT_SEC`, else 120) */ waitSec?: number;
    /** called once, when the lock is held by another process and the wait begins */ onWait?: (holder: Partial<LockInfo> | undefined, waitSec: number) => void;
    /** tests: the stale age (default 120 000 ms), the heartbeat interval (10 000 ms) and the polling interval (200 ms) */ staleMs?: number;
    heartbeatMs?: number;
    pollMs?: number;
}
export interface HeldLock {
    file: string;
    token: string;
    release(): void;
}
/** Take the lock of a library, waiting for another process that holds it (see the protocol above). Returns the held lock, or null when no lock file can be made here (the work then runs unlocked). Throws `LibraryBusyError` when the wait ends and the lock is still held. */
export declare function acquireLibraryLock(storeDir: string, corpusId: string, o?: LockOptions): Promise<HeldLock | null>;
/** Run `fn` holding the lock of the library; the lock is released when it ends, whatever way it ends. */
export declare function withLibraryLock<T>(storeDir: string, corpusId: string, fn: () => Promise<T> | T, o?: LockOptions): Promise<T>;
