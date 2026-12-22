import type { CorpusConfig, LibrarianConfig } from './config.js';
import type { MetaSummary } from './metaTypes.js';
/** Counters the tests read to prove the cache works. */
export declare const metaPerf: {
    sourceReads: number;
    interpretations: number;
};
/** Read the metadata of every document of `corpus` that needs it. Returns null when no metadata block applies (and removes what an earlier configuration stored). */
export declare function metaCorpus(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o?: {
    force?: boolean;
}): Promise<MetaSummary | null>;
/** The one line `index` and `refresh` print (and the lines for a mistake in the settings, when there is one). */
export declare function formatMetaSummary(s: MetaSummary): string;
/** What `doctor` says about the metadata of one library: counts from the stored readings (nothing is read from a document). Undefined when no block applies. */
export interface MetaReport {
    documents: number;
    read: number;
    withPlaceholders: number;
    withoutBlock: number; /** the settings changed since the last `index` (or `index` has not run with a block yet): run `nexus-librarian index <id>` */
    outOfDate?: true; /** only when not zero: files a search finds that are new or changed since the metadata was last read (a search never reads metadata): run `nexus-librarian index <id>` */
    unread?: number; /** only when the last `index` saw sidecar keys that are no declared field: their names */
    undeclaredKeys?: string[]; /** only when the last `index` saw undeclared sidecar keys that hold lists or objects (never read as fields): their names */
    listKeys?: string[];
    listKeysHoldObjects?: true;
    problems?: string[];
}
/** For `status`: how many files of a library a search finds without current metadata; 0 for a library without a `metadata` block. */
export declare function metaUnread(cfg: LibrarianConfig, corpus: CorpusConfig, store: string): number;
/** The sentence of `doctor` and `status` for such files. */
export declare const formatUnread: (id: string, n: number) => string;
export declare function metaReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, documents: number): MetaReport | undefined;
export declare function formatMetaReport(id: string, r: MetaReport): string;
