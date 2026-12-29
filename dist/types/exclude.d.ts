import { type CorpusConfig, type LibrarianConfig } from './config.js';
import type { Chunk } from './chunk.js';
import type { GraphFile } from './graphTypes.js';
import { type Guarding, type Reader } from './redaction.js';
export declare const MAX_EXCLUDE = 500;
/** Why a value cannot be used as `exclude`, or undefined. (Absent and an empty list are fine: nothing is left out.) */
export declare function excludeProblem(v: unknown): string | undefined;
/** The one line a text result says about names that matched nothing. */
export declare const unknownLine: (unknown: readonly string[]) => string;
export interface Exclusion {
    /** the files of this library left out of the call (absolute paths of the ORIGINAL files) */ dropped(corpus: CorpusConfig): ReadonlySet<string>;
    /** the names that matched no file of the libraries searched that the reader is shown a passage of, each once, in the order given */ unknown: string[];
}
/** The exclusion of one call. `searched` = the libraries the call reads (what `unknown` is judged against); `reader` = who gets the result (absent = the calling program, which is shown everything). */
export declare function resolveExclusion(cfg: LibrarianConfig, env: NodeJS.ProcessEnv, names: readonly string[] | undefined, searched: readonly CorpusConfig[], reader: Reader | undefined, g: Guarding): Exclusion | undefined;
/** The passages without those of the files left out. The same list in = the same list out (the BM25 and vector memos are keyed by the list); nothing to leave out = `chunks` itself. */
export declare function without(chunks: Chunk[], drop: ReadonlySet<string> | undefined): Chunk[];
/** Every file a semantic engine could answer with for the files left out: the originals and the text copies their passages were cut from. */
export declare const goneFiles: (chunks: readonly Chunk[], drop: ReadonlySet<string> | undefined) => ReadonlySet<string>;
/** How many document files waiting for `refresh` there are once the files left out are not counted. */
export declare function pendingWithout(cfg: LibrarianConfig, env: NodeJS.ProcessEnv, corpus: CorpusConfig, counts: {
    pending: number;
    total: number;
}, drop: ReadonlySet<string> | undefined, isCurrent: (file: string, entry: {
    mtimeMs: number;
    size: number;
}) => boolean): {
    pending: number;
    total: number;
};
/** The graph of a library as if the files left out had not been read: their mentions, passages, relations and documents are gone. A document with copies keeps the copies that were not named. */
export declare function graphWithout(g: GraphFile, corpus: CorpusConfig, store: string, chunks: Chunk[], drop: ReadonlySet<string> | undefined): GraphFile;
