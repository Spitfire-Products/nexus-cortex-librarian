/** THE CHOKE POINT of the caller-scoped allow-list (`allowedCorpora`).
 *
 *  A caller that is limited to some libraries gets a configuration in which the other libraries DO NOT EXIST: `restrictConfig` removes their entries before any other code sees the configuration. Everything
 *  that follows (searching, answering, listing, status, doctor, refresh, the MCP tools, the worker thread) works on that configuration and can only ever see what is left, so there is no per-operation check to
 *  forget and nothing for an error message, a note, a plan or a count to leak. A library outside the list behaves exactly like one that was never registered because, for that caller, it was not.
 *
 *  Rules (contract v1): matching is exact id equality (no globs, no prefix, no case folding, no Unicode normalisation); an empty list allows NOTHING (never "everything"); an entry that names no registered
 *  library is accepted and matches nothing; `undefined` means "no restriction" and leaves the configuration untouched (the same object, so every output stays what it was).
 *  Every path that obtains a configuration for a restricted caller calls `restrictConfig` once: `loadConfig` (4th parameter), `libraryStatus` / `doctorReport` / the setup functions (option `allowedCorpora`),
 *  `createLibrarianMCP` and `createLibrarian`. Limits: this is isolation between the callers of ONE process through this package's API, not an operating-system sandbox (see the README). */
import type { LibrarianConfig } from './config.js';
import { LibrarianError } from './errors.js';
/** The allow-list as the package keeps it: a frozen copy (the caller's array can change afterwards without changing the list), or `undefined` for "no restriction".
 *  Anything that is not an array of strings is refused (`invalid_argument`): a misconfigured list must never read as "everything". */
export declare function normalizeAllowList(input: unknown): readonly string[] | undefined;
/** The configuration a caller limited to `allowed` may see: only the libraries whose id is in the list. `allowed === undefined` returns `cfg` itself.
 *  A configuration that is already restricted can only be narrowed further (the result holds the libraries in BOTH lists). */
export declare function restrictConfig(cfg: LibrarianConfig, allowed: readonly string[] | undefined): LibrarianConfig;
/** The error for a library that does not exist for this caller. The same for an id that was never registered and for one that exists outside the allow-list: the message names the id the caller typed
 *  and the libraries that ARE visible to it, nothing else. */
export declare function unknownCorpusError(id: string, cfg: LibrarianConfig): LibrarianError;
