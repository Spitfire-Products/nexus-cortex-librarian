/** What `status` and `doctor` say about the graph of a library, only for a library that has a `graph` block (the report of one without it is exactly what it was). Nothing is built here: the stored `graph.json` is read,
 *  and `doctor` also compares it with the passages the library holds now (it indexes anyway), to say that `index` is due. */
import type { Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { type EntityResult, type GraphReport, type GraphView, type RelatedResult } from './graphTypes.js';
/** undefined = no `graph` block applies to the library. `chunks` (doctor): the library's passages now, to see whether the graph is out of date. */
export declare function graphReport(cfg: LibrarianConfig, c: CorpusConfig, store: string, env?: NodeJS.ProcessEnv, chunks?: Chunk[]): GraphReport | undefined;
/** The path of a `graph.json` that is on disk for a library to which NO `graph` block applies any more (the block was removed): it is not used, and `status` says so. undefined for a library with a block, and for one with no such file (then nothing is said and nothing is read). */
export declare function leftoverGraph(cfg: LibrarianConfig, c: CorpusConfig, store: string, env?: NodeJS.ProcessEnv): string | undefined;
export declare const formatLeftoverGraph: (file: string) => string;
/** The lines `status` and `doctor` print for one library's graph. */
export declare function formatGraphReport(id: string, g: GraphReport, indent?: string): string[];
/** The two lines (plus a note) a text result shows under its passages: the things named in them and the documents that share them. */
export declare function formatGraphView(v: GraphView, indent?: string): string[];
/** `nexus-librarian entity` as text. */
export declare function formatEntityResult(ref: string, r: EntityResult): string;
/** `nexus-librarian related` as text. */
export declare function formatRelatedResult(ref: string, r: RelatedResult): string;
