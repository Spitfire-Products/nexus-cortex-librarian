import type { Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { type GraphSettings } from './graphConfig.js';
import { type DocEx } from './graphStore.js';
import { type GraphFile, type GraphMentionsCut, type GraphTruncation } from './graphTypes.js';
export interface GraphSummary {
    /** built = made now; unchanged = nothing it is made from changed; invalid = the block cannot be used (reason) */ state: 'built' | 'unchanged' | 'invalid' | 'failed';
    reason?: string;
    entities: number;
    relations: number; /** the files of the library */
    documents: number; /** document numbers that are cited but are not files of the library (0.10.2) */
    citedNumbers?: number;
    mentions: number;
    reextracted: number;
    reused: number;
    truncated: boolean;
    dropped?: GraphTruncation; /** only when some entities list fewer mentions than they have (not a truncation) */
    mentionsCut?: GraphMentionsCut;
    problems?: string[];
    ms: number;
}
/** A heading that stands as a heading at least this many times in ONE document is a line repeated on its pages (a running header or footer), not a topic. */
export declare const REPEATED_HEADING = 4;
/** The graph of one library from what the rules found in each of its documents (sorted by path). `textOf` gives the text of a passage by its content key (for the dictionary of defined terms and the evidence lines). */
export declare function mergeGraph(corpus: string, docs: readonly DocEx[], textOf: (key: string) => string | undefined, s: GraphSettings, meta: {
    inputKey: string;
    builtAt: number;
    problems: string[];
}): GraphFile;
export interface GraphStepOptions {
    force?: boolean;
    env?: NodeJS.ProcessEnv;
}
/** The rules' view of the passages of a library: per document (sorted by path) its passages and their content keys. */
export declare function groupByDocument(c: CorpusConfig, store: string, chunks: Chunk[]): Array<{
    rel: string;
    chunks: Array<{
        chunk: Chunk;
        key: string;
    }>;
}>;
/** The key of what a graph is made from: the rules, the settings and every document's passages. Equal = nothing to do. */
export declare function inputKeyOf(settingsKey: string, docs: ReadonlyArray<{
    rel: string;
    sig: string;
}>): string;
export declare const docSignature: (list: ReadonlyArray<{
    key: string;
}>) => string;
/** Make (or update) the graph of one library. null = no `graph` block applies (or it is switched off with LIBRARIAN_NO_GRAPH=1): nothing is read or written. */
export declare function graphCorpus(c: CorpusConfig, cfg: LibrarianConfig, store: string, env?: NodeJS.ProcessEnv, o?: GraphStepOptions): Promise<GraphSummary | null>;
/** How many document numbers a graph names that are not files of the library (an older file has no count: they are the document entities that are not a file). */
export declare const citedNumbersOf: (g: GraphFile) => number;
/** The documents of a library and the document numbers it only cites, in plain words: `42 documents in the library; 43 other document numbers are cited but are not files here`. The cited part is left out when there are none. */
export declare function formatDocumentCounts(documents: number, cited: number | undefined): string;
/** The line for a mentions list cut to `maxMentions`: a count, not a truncation (nothing is dropped; the true count of each entity is kept). */
export declare const formatMentionsCut: (c: GraphMentionsCut) => string;
/** The lines `index` and `refresh` print for the graph step. */
export declare function formatGraphSummary(id: string, g: GraphSummary): string;
