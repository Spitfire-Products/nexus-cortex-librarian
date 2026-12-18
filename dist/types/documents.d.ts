import { type CorpusConfig, type LibrarianConfig } from './config.js';
import type { DocumentInfo, DocumentMeta, MetaFilter } from './metaTypes.js';
export interface ListDocumentsOptions {
    /** only documents whose metadata matches (a library without a `metadata` block has none that match) */ filter?: {
        meta?: MetaFilter;
    };
    /** the order: a field name (`'effective_date'`, `'rel'`, `'size'`, `'mtime'`, `'corpus'` or any metadata field) or `{ by, dir }`; `'-revised_date'` is descending. Rows with no value come last. Default: library, then path. */ sort?: string | {
        by: string;
        dir?: 'asc' | 'desc';
    };
}
/** The metadata of a hit or a row copied with only what the contract names (nothing shared with the stored data). */
export declare function copyMeta(m: DocumentMeta): DocumentMeta;
/** Every field name the libraries read (the built-in ones first), for checking a filter or a sort. */
export declare function metaFieldsOf(cfg: LibrarianConfig, corpora: readonly CorpusConfig[]): {
    names: string[];
    dates: string[];
};
/** The documents of these libraries, filtered and sorted. `corpora` must already be the libraries this caller may read (the allow-list is applied before this, by `restrictConfig`). */
export declare function listDocuments(cfg: LibrarianConfig, corpora: readonly CorpusConfig[], env: NodeJS.ProcessEnv, o?: ListDocumentsOptions): DocumentInfo[];
/** Revisions in the order a person reads them: numbers by value (2 before 10, 2.1 after 2), letters by length then alphabet (Z before AA), numbers before letters. */
export declare function compareRevision(a: string, b: string): number;
/** Stable sort by one key; rows without a value for it come last whatever the direction. Ties fall back to library then path. */
export declare function sortDocuments(rows: DocumentInfo[], sort: string | {
    by: string;
    dir?: 'asc' | 'desc';
}, fields: readonly string[]): DocumentInfo[];
/** The rows as CSV (RFC 4180 quoting, `\n` line ends): library, path, size, time, extraction, then every metadata field (the built-in ones first, then yours), then `placeholders` (names joined by `;`). The flags of a reading (`blank_template`, `revisionIsDefault`, `patternMiss`) are in `--json` and the API only. */
export declare function documentsCsv(rows: readonly DocumentInfo[]): string;
/** The rows as plain text for a person: one line per document. */
export declare function formatDocuments(rows: readonly DocumentInfo[]): string;
