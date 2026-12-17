/** Which file types go through the extraction layer, and the per-corpus `extract` settings with their defaults (design 3.8). Pure data and tiny helpers on purpose: the scanner, the index builder and the
 *  search path import THIS file, never src/extract/ (which loads mammoth / unpdf), so a search worker starts as light as before. A test keeps these lists equal to the extractor registry. */
import type { ExtractConfig } from './extract/types.js';
export type ExtractFormat = 'docx' | 'xlsx' | 'pdf' | 'csv';
/** Extensions an extractor reads. */
export declare const EXTRACT_EXTENSIONS: readonly string[];
/** Extensions the extraction phase only REPORTS (status `unsupported` with the reason), so a corpus that lists them never reads binary bytes as text. */
export declare const REPORT_ONLY_EXTENSIONS: readonly string[];
export declare function formatOfExt(ext: string): ExtractFormat | null;
/** True for every type that must never be read as UTF-8 text by the indexer (extracted, or reported as unsupported). */
export declare function isExtractExt(ext: string): boolean;
/** The `extract` block of a corpus in corpora.json. Unknown keys are ignored; `ocr` and `vision` blocks are accepted and ignored in this version. */
export interface ExtractSettings {
    docx?: boolean;
    xlsx?: boolean;
    pdf?: boolean;
    csv?: boolean;
    maxFileMB?: number;
    maxPages?: number;
    maxTextKB?: number;
    timeoutSec?: number;
    concurrency?: number;
}
export declare const DEFAULT_EXTRACT_SETTINGS: {
    readonly maxFileMB: 100;
    readonly maxPages: 400;
    readonly maxTextKB: 2000;
    readonly timeoutSec: 120;
    readonly concurrency: 2;
};
/** Keep only the known keys with usable values (a bad value falls back to the default, never throws). */
export declare function cleanExtractSettings(raw: unknown): ExtractSettings | undefined;
/** The effective extraction config of a corpus: its `extract` block over the defaults. */
export declare function resolveExtractConfig(corpus: {
    extract?: ExtractSettings;
}): ExtractConfig & {
    concurrency: number;
};
/** Is extraction of this file's type switched off for the corpus (`extract.<format>: false`)? */
export declare function formatSwitchedOff(ext: string, corpus: {
    extract?: ExtractSettings;
}): boolean;
