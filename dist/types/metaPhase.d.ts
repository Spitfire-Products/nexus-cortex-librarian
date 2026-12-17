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
    outOfDate?: true;
    problems?: string[];
}
export declare function metaReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, documents: number): MetaReport | undefined;
export declare function formatMetaReport(id: string, r: MetaReport): string;
