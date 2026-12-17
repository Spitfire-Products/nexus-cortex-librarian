export interface CopyPages {
    /** the text of page 1, 2, ... (an empty string for a page with no text layer) */ pages: string[];
    /** pages the PDF has */ total: number;
    /** true = the reading stopped before the last page (the page limit or the time limit) */ truncated: boolean;
}
/** More pages than any document is expected to have; a longer copy is read up to here and `truncated` says so. */
export declare const COPY_MAX_PAGES = 5000;
/** The text of each page of a PDF. Throws an `ExtractError` (`corrupt`, `protected`, `unsupported` ...) when the PDF cannot be read. */
export declare function readPdfPages(bytes: Uint8Array, o?: {
    timeoutSec?: number;
    maxPages?: number;
}): Promise<CopyPages>;
/** Can this runtime read a PDF at all? (Node.js 20 cannot: the PDF library needs `Iterator`; Node.js 22 and newer can.) Asked once per process, before any file is converted, so a runtime that cannot read the copies does not spend the converter's time for nothing. */
export declare function canReadPdf(): Promise<{
    ok: boolean;
    reason?: string;
}>;
export declare const resetCanReadPdf: () => void;
