import type { CorpusConfig, LibrarianConfig } from './config.js';
import { type FontReport } from './pdfCopyFonts.js';
/** A failed conversion is tried again by every `index` / `refresh`, this many times in all (a converter failure is often transient: a profile lock, a killed batch, out of memory). */
export declare const MAX_ATTEMPTS = 3;
/** Why a Word file can certainly never be rendered, found without starting the converter; undefined when nothing is wrong with the package itself. */
export declare function wordFileProblem(bytes: Uint8Array): string | undefined;
export interface PdfCopyProgress {
    done: number;
    total: number;
    rel: string;
    status: 'ok' | 'failed' | 'unchanged';
    ms: number;
    reason?: string;
}
export interface PdfCopyOptions {
    force?: boolean;
    env?: NodeJS.ProcessEnv;
    onProgress?: (p: PdfCopyProgress) => void;
}
export interface PdfCopyConverterState {
    state: 'present' | 'absent';
    path?: string;
    version?: string;
    reason?: string; /** `unsupported` = this runtime cannot read a PDF (Node.js 22 or newer is needed): nothing was converted */
    reading?: 'ok' | 'unsupported';
    readingReason?: string;
}
export interface PdfCopySummary {
    corpus: string;
    /** Word files of the library (of the types the block names) */ words: number;
    /** of them with a PDF copy in place now */ rendered: number;
    /** rendered in this run */ converted: number;
    /** already rendered and current: nothing was run for them */ unchanged: number;
    /** of them whose conversion failed (the reason is in `pdfcopy.json`); a failed file is tried again by every run until it has failed 3 times */ failed: number;
    /** of the failed: the ones that used their 3 attempts, or whose Word file is certainly unreadable: left alone until the file changes or `index --force` */ gaveUp: number;
    /** without a copy because the converter is absent (or this runtime cannot read the copies) */ absent: number;
    /** without a copy yet because they are not extracted yet or were not reached (run `index` again) */ pending: number;
    /** passages of the rendered files: located with confidence / in all / with a guessed page */ mapped: number;
    passages: number;
    approx: number;
    /** soffice processes started for the conversions (one per chunk of at most 25 files; a chunk that failed is not counted again for its one-by-one retries) */ batches: number;
    converter: PdfCopyConverterState;
    /** the fonts the Word files name and whether each has a metric-compatible face here (only with a converter and at least one rendered or failed file) */ fonts?: FontReport;
    /** mistakes in the `pdfCopy` block */ problems?: string[];
    ms: number;
}
export declare function pdfCopyCorpus(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o?: PdfCopyOptions): Promise<PdfCopySummary | null>;
/** The line `index` and `refresh` print. */
export declare function formatPdfCopySummary(s: PdfCopySummary): string;
export interface PdfCopyReport {
    /** the converter: where it is, its version (only when `probe` ran `--version`) or why it is absent */ converter: PdfCopyConverterState;
    /** Word files in the library's index of the types the block names */ words: number;
    rendered: number;
    failed: number;
    /** of the failed: the ones that failed MAX_ATTEMPTS (3) times and are left alone until the file changes or `index --force` */ gaveUp: number;
    /** of the failed: the ones whose Word file is certainly unreadable (never tried again) */ unreadable: number;
    /** without a copy because the converter is absent */ absent: number;
    /** without a copy yet, with a converter present: `index` has not reached them */ pending: number;
    /** `prefer` or `fallback` */ pages: 'prefer' | 'fallback';
    /** the fontconfig file the converter and the font check use (the `fontconfig` setting) */ fontconfig?: string;
    /** the fonts the Word files name and whether each has a metric-compatible face here (doctor only: it runs `fc-match`) */ fonts?: FontReport;
    problems?: string[];
}
/** The state of a library's PDF copies from the stored index and `pdfcopy.json`; undefined when no `pdfCopy` block applies. With `probe` the converter is asked `--version` (a short time limit); without it only its place is looked up. */
export declare function pdfCopyReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, env?: NodeJS.ProcessEnv, probe?: boolean): PdfCopyReport | undefined;
/** The lines of a library for `doctor` and `status`: the count line the field asked for, the converter, and a mistake in the block. */
export declare function formatPdfCopyReport(id: string, r: PdfCopyReport, o?: {
    converter?: boolean;
}): string[];
