import type { CorpusConfig } from './config.js';
export interface FormatCoverage {
    /** file type, with the dot (`.pdf`) */ ext: string;
    /** files of this type in the corpus (extraction candidates) */ files: number;
    /** extracted: status ok or partial */ extracted: number;
    /** of those, cut short (first pages only, text cap, rows) */ partial: number;
    /** read, but no text in them (a scan, or an empty file) */ empty: number;
    protected: number;
    /** failed, by status (`failed:corrupt` ...) */ failed: Record<string, number>;
    /** a type the librarian cannot read, or a link / secret-looking name (status unsupported / skipped) */ skipped: Record<string, number>;
    /** the per-file time limit stopped it; the pages done are kept */ timedOut: number;
    /** no up-to-date extraction yet: run `nexus-librarian index` */ pending: number;
    /** PDF pages with no text layer, and pages beyond maxPages that were not read */ pagesNoText: number;
    pagesCut: number;
    /** PDF pages with 1 to 24 characters of text: indexed, but possibly scans that carry only a page number */ pagesSparse: number;
    /** only when some were read: PDF pages with no text layer that a model read from their pictures (a library with an enabled `vision` block); they are indexed and are not in `pagesNoText` */ pagesRead?: number;
}
export interface ExtractionCoverage {
    formats: FormatCoverage[];
    /** PDF pages that are not in the index (no text layer, or beyond maxPages) */ unindexedPages: number;
    /** files over `extract.maxFileMB`, never opened (per corpus, all types) */ sourceTooLarge: number;
    /** files of a switched-off format */ switchedOff: number;
    /** false whenever any file or page was left out or is pending */ complete: boolean;
}
export declare function extractionCoverage(corpus: CorpusConfig, storeDir: string): ExtractionCoverage | undefined;
/** Plain lines, one per file type, then the unindexed-pages line and the verdict. */
export declare function formatCoverage(c: ExtractionCoverage, indent?: string): string[];
