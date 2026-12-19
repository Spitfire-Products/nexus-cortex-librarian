export declare const PAGE_READ_FILE_VERSION = 1;
/** A failed page is tried again by every run until it has failed this many times (a reader failure is often transient: a server that was busy or restarting). */
export declare const PAGE_MAX_ATTEMPTS = 3;
export declare const pageReadDir: (storeDir: string, corpusId: string) => string;
/** One page tried. `read` with no text = the reader found nothing on the page (a blank page): it is never sent again either. */
export interface PageEntry {
    /** the key (model, prompt, resolution, format) the page was read under */ key: string;
    status: 'read' | 'failed';
    /** the text the reader returned, as received (trimmed); `read` only */ text?: string;
    /** failed: why, in one line (never holds a key or a server's reply body) */ reason?: string;
    /** failed: how many times in a row this page failed under this key */ attempts?: number;
    /** ISO time of the last try */ at: string;
    /** milliseconds the last try took */ ms?: number;
    /** read: how many `[?]` marks (words the reader could not make out) the text holds */ unsure?: number;
}
export interface PageFile {
    version: 1; /** SHA-256 of the PDF */
    hash: string; /** pages the PDF has */
    total: number;
    /** the pages that have no text layer, ascending (found once per file: the PDF is not opened again for it) */ noText: number[];
    pages: Record<string, PageEntry>;
}
export declare const pageFilePath: (dir: string, hash: string) => string | null;
/** The stored pages of one PDF, or null when there is no usable file (missing, damaged, another version or another file). */
export declare function readPageFile(dir: string, hash: string): PageFile | null;
export declare function writePageFile(dir: string, pf: PageFile): void;
/** Delete the stored pages of every file whose hash is not in `keep` (a changed or removed PDF), and any leftover `.tmp` file. Only ever inside `dir`. Returns how many files went. */
export declare function sweepPageFiles(dir: string, keep: ReadonlySet<string>): number;
/** The pages of a file that are read under `key`, by page number. */
export declare const readPagesOf: (pf: PageFile | null, key: string) => Map<number, PageEntry>;
/** The pages of a file whose last tries failed under `key` (with their attempts), by page number. */
export declare const failedPagesOf: (pf: PageFile | null, key: string) => Map<number, PageEntry>;
