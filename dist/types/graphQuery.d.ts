/** Reading the graph: the small graph and the related documents of a search result, one entity, and the entities and related documents of a document or a passage. Only libraries that have a usable `graph` block are read, and only the
 *  libraries of the configuration it is given: for a caller limited to an allow-list that configuration already holds nothing else (allow.ts), so no entity, mention, edge or document of another library can be reached from here, by id,
 *  by name or by a path, and a library that is not visible behaves exactly like one that does not exist. Reads one file per library (`graph.json`); no index is built, no network is used. Every name that leaves is cut to one line of
 *  plain text (control characters out), so what a document contains can never break the JSON or a terminal. */
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { type EntityResult, type GraphView, type RelatedResult } from './graphTypes.js';
import type { Hit } from './retrieve.js';
export declare const VIEW_HIT_NODES = 24;
export declare const VIEW_NEIGHBOURS = 16;
export declare const VIEW_EDGES = 60;
export declare const VIEW_RELATED = 8;
export declare const ENTITY_EDGES = 40;
export declare const ENTITY_PASSAGES = 20;
export declare const ENTITY_DOCUMENTS = 20;
/** The libraries among `corpora` that have a usable graph block (and the graph is not switched off). */
export declare function graphLibraries(cfg: LibrarianConfig, env: NodeJS.ProcessEnv, corpora?: readonly CorpusConfig[]): Array<{
    c: CorpusConfig;
    key: string;
}>;
export declare const graphActive: (cfg: LibrarianConfig, env?: NodeJS.ProcessEnv) => boolean;
/** The graph and related documents for the passages a search returned. null = no searched library has a usable `graph` block (the result carries no graph fields at all). A searched library with a block but no usable graph adds a `note`. */
export declare function graphForHits(cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, hits: readonly Hit[], searched: readonly string[]): GraphView | null;
/** One entity of the libraries in `libs`, by id (`<library>:<kind>:<name>`) or by name (a name, an alias, an abbreviation). Several candidates: `matches`, no `entity`. Nothing found (or an id of a library not in `libs`): the empty result. */
export declare function entityOf(cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, ref: string, only?: readonly string[]): EntityResult;
/** What `related` was given: a document (`<library>:<path inside the library>`, or the path alone), optionally followed by `:<line>` or `:<first>-<last>` to name one passage. */
export declare function relatedOf(cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, target: string, only?: readonly string[]): RelatedResult;
