/** The one error type of the programmatic API (`createLibrarian`, contract v1). */
/** What went wrong, in four values a caller can branch on (part of contract v1: a code is never renamed or removed within it).
 *  - `unknown_corpus`: the library named does not exist FOR THIS CALLER. A library that exists but is outside the caller's allow-list gives exactly this code and the same message shape as an id that was never registered.
 *  - `invalid_argument`: a call argument is missing, has the wrong type or is out of range (never depends on which libraries exist).
 *  - `read_only`: the package was told not to change anything (LIBRARIAN_READONLY=1) and the call would.
 *  - `failed`: the operation itself failed (a folder that is gone, an unreadable index, a write that did not succeed). The message says why. */
export type LibrarianErrorCode = 'unknown_corpus' | 'invalid_argument' | 'read_only' | 'failed';
export declare class LibrarianError extends Error {
    readonly code: LibrarianErrorCode;
    constructor(code: LibrarianErrorCode, message: string);
    /** `JSON.stringify(error)` gives `{ code, message }`. */
    toJSON(): {
        code: LibrarianErrorCode;
        message: string;
    };
}
