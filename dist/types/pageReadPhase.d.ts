import type { CorpusConfig, LibrarianConfig } from './config.js';
/** What the run says when the reader did not answer at all (a connection-level failure): no page is counted as an attempt. */
export declare const NO_REPLY = "the reader did not answer; no page was counted as an attempt";
/** What a model returned for one page, made safe to store: line ends unified, control characters out, an enclosing code fence taken off, trimmed, cut at 60 000 characters. */
export declare function cleanPageText(raw: string): string;
/** The lines one read page adds to the extracted text: its marker `<!-- p:N ocr -->`, the text (through the package's own normaliser: a line that looks like a heading or a marker is escaped), and a blank line. Empty when the page holds no text. */
export declare function ocrSection(page: number, text: string): string[];
/** The extracted text of a PDF with the read pages put in, each before the first page marker of a later page (at the end when there is none; before the truncation marker when the text was cut). `plain` must hold no read page (see stripOcrPages). */
export declare function mergeOcrPages(plain: string, pages: ReadonlyArray<{
    page: number;
    text: string;
}>): string;
/** The inverse of mergeOcrPages: the extracted text without the read pages (a read page runs from its marker to the next page marker, the truncation marker or the end). */
export declare function stripOcrPages(md: string): string;
export interface PageReadProgress {
    done: number;
    total: number;
    rel: string;
    page: number;
    status: 'read' | 'failed';
    ms: number;
    reason?: string;
}
export interface PageReadOptions {
    probeTimeoutMs?: number;
    env?: NodeJS.ProcessEnv; /** try the pages that gave up after 3 attempts again */
    force?: boolean;
    fetchFn?: typeof fetch;
    onProgress?: (p: PageReadProgress) => void;
}
export interface PageReadSummary {
    corpus: string;
    /** `on` = the step ran; `refused` = the privacy rules refused the endpoint; `invalid` = the block has mistakes; in both of those nothing was sent */ state: 'on' | 'refused' | 'invalid';
    host?: string;
    model?: string; /** the host is this machine or a private network */
    private?: boolean;
    /** why `refused` / `invalid`, or why the run could not go on (no rasteriser) */ reason?: string;
    problems?: string[];
    /** PDF files with pages that have no text layer */ files: number;
    /** pages with no text layer in them */ pagesNoText: number;
    /** pages sent to the endpoint in this run (requests made) */ sent: number;
    /** of those, the ones the reader ACCEPTED (it answered, with a text or an error): 0 with `sent` above 0 means the reader did not answer at all, and no page was counted as an attempt */ accepted: number;
    /** of those, answered */ read: number;
    /** pages already read earlier: not sent again */ cached: number;
    /** of the sent pages, failed now (tried again by the next run, up to 3 attempts in all) */ failed: number;
    /** pages that failed 3 times and are left alone (until the file changes, `--force`, or another model or prompt) */ gaveUp: number;
    /** pages left unread because their file has more than `maxPages` pages without a text layer */ skipped: number;
    /** pages that wait for the next run: beyond `maxPagesPerRun`, or the run stopped */ deferred: number;
    /** of the pages read, those the reader found nothing on (blank pages) */ blank: number;
    /** of the pages read now, those with `[?]` marks (words the reader could not make out) */ unsure: number;
    /** files whose page could not be looked at (unreadable PDF, or changed since it was extracted) */ unreadable: number;
    rasteriser: 'present' | 'absent';
    /** why the run stopped early */ stopped?: string;
    seconds: number;
}
export declare function pageReadCorpus(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o?: PageReadOptions): Promise<PageReadSummary | null>;
/** The line(s) `index` and `refresh` print. */
export declare function formatPageReadSummary(s: PageReadSummary): string;
export interface PageReadPlan {
    corpus: string;
    state: 'none' | 'off' | 'refused' | 'invalid' | 'on';
    reason?: string;
    host?: string;
    model?: string;
    private?: boolean;
    files: number;
    pagesNoText: number; /** already read: not sent again */
    cached: number;
    gaveUp: number; /** over `maxPages` of their file */
    skipped: number;
    /** pages a run would send (at most `maxPagesPerRun`) */ wouldSend: number; /** pages beyond `maxPagesPerRun`: they wait for the next run */
    deferred: number;
    maxPages?: number;
    maxPagesPerRun?: number;
    rasteriser?: 'present' | 'absent';
    unreadable: number;
    /** false = the library has no stored index yet: the pages are found when its PDFs are extracted (`index`) */ indexed?: false;
}
/** How many pages `index` would send now. Opens the PDFs that have pages without a text layer (to find which pages), writes nothing, sends nothing. */
export declare function pageReadPlan(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o?: {
    env?: NodeJS.ProcessEnv;
    force?: boolean;
}): Promise<PageReadPlan>;
export declare function formatPageReadPlan(p: PageReadPlan): string;
export interface VisionReport {
    /** `off` = a block with `enabled` false (or "vision": false); `configured` = on (status does not ask the endpoint); `ready` / `unreachable` = doctor asked `<endpoint>/models`; `refused` = the privacy rules refuse the endpoint; `invalid` = mistakes in the block */
    state: 'off' | 'configured' | 'ready' | 'unreachable' | 'refused' | 'invalid';
    host?: string; /** the host is this machine or a private network */
    private?: boolean;
    model?: string;
    sensitive?: boolean;
    reason?: string;
    problems?: string[];
    /** doctor only, state `ready` / `unreachable` */ probe?: {
        ok: boolean;
        ms: number;
        message?: string;
    };
    /** only when the step is on */ rasteriser?: {
        state: 'present' | 'absent';
        path?: string;
        version?: string;
        reason?: string;
    };
    limits?: {
        maxPages: number;
        maxPagesPerRun: number;
        dpi: number;
        maxPixels: number;
        imageFirst: boolean;
        timeoutSec: number;
        concurrency: number;
    };
    pages: {
        /** PDF files with pages that have no text layer */ files: number;
        /** pages with no text layer */ noText: number;
        /** of them read from the page image (and in the index) */ read: number;
        /** failed, tried again by the next run; and gave up */ failed: number;
        gaveUp: number;
        /** over `maxPages` of their file: not read */ overLimit: number;
        /** pages a refresh would send now (at most `maxPagesPerRun`) and pages that would wait for the next run */ wouldSend: number;
        deferred: number;
    };
}
/** The state of a library's page reading from the stored index and the stored pages; undefined when no `vision` block applies. Nothing is drawn, opened or sent. With `probe` the rasteriser is asked its version; without `counts` the stored index is not read (the page counts are 0: `list()` only needs the state). */
export declare function pageReadReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, env?: NodeJS.ProcessEnv, probe?: boolean, counts?: boolean): VisionReport | undefined;
/** doctor: ask the endpoint of a `configured` report whether it answers (`GET <endpoint>/models`, a short time limit; no page is sent). */
export declare function probeVisionReport(cfg: LibrarianConfig, corpus: CorpusConfig, r: VisionReport, o?: {
    env?: NodeJS.ProcessEnv;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
}): Promise<VisionReport>;
/** The lines of a library for `doctor` and `status`. */
export declare function formatVisionReport(id: string, r: VisionReport, o?: {
    rasteriser?: boolean;
}): string[];
