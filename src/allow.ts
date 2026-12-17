// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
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
export function normalizeAllowList(input: unknown): readonly string[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw new LibrarianError('invalid_argument', 'allowedCorpora must be an array of library ids (an empty array allows no library).');
  const out: string[] = [];
  for (const x of input as unknown[]) {
    if (typeof x !== 'string') throw new LibrarianError('invalid_argument', 'allowedCorpora must contain only library ids (strings).');
    if (!out.includes(x)) out.push(x);
  }
  return Object.freeze(out);
}

/** The configuration a caller limited to `allowed` may see: only the libraries whose id is in the list. `allowed === undefined` returns `cfg` itself.
 *  A configuration that is already restricted can only be narrowed further (the result holds the libraries in BOTH lists). */
export function restrictConfig(cfg: LibrarianConfig, allowed: readonly string[] | undefined): LibrarianConfig {
  const list = normalizeAllowList(allowed); if (list === undefined) return cfg;
  const effective = cfg.allowedCorpora ? list.filter((id) => cfg.allowedCorpora!.includes(id)) : list;
  const keep = new Set(effective);
  return { ...cfg, corpora: cfg.corpora.filter((c) => keep.has(c.id)), allowedCorpora: Object.freeze([...effective]) };
}

/** How an id the caller typed is shown back in a message: control characters out, at most 80 characters. */
const shown = (id: string): string => { const t = id.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > 80 ? t.slice(0, 80) + '…' : t; };

/** The error for a library that does not exist for this caller. The same for an id that was never registered and for one that exists outside the allow-list: the message names the id the caller typed
 *  and the libraries that ARE visible to it, nothing else. */
export function unknownCorpusError(id: string, cfg: LibrarianConfig): LibrarianError {
  const known = cfg.corpora.map((c) => c.id);
  return new LibrarianError('unknown_corpus', `No library "${shown(id)}". Known: ${known.length ? known.map(shown).join(', ') : '(none)'}.`);
}
