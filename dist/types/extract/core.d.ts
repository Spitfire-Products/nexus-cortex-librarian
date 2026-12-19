import { type ExtractConfig, type ExtractedDocument, type ExtractedImage, type Extractor, type PageStatus } from './types.js';
/** After the per-file timeout fires, how long a cooperative extractor may take to hand back the pages it has before the file is given up on. */
export declare const TIMEOUT_GRACE_MS = 3000;
export declare const DEFAULT_EXTRACT_CONFIG: ExtractConfig;
export type ExtractStatus = 'ok' | 'partial' | 'empty' | 'protected' | 'failed:corrupt' | 'failed:unsafe' | 'failed:error' | 'unsupported' | 'sourceTooLarge' | 'timeout';
export interface ExtractResult {
    status: ExtractStatus;
    /** One line, no paths: why the status is not `ok`. */
    reason?: string;
    file: string;
    sha256?: string;
    size?: number;
    extractor?: {
        id: string;
        version: string;
    };
    /** Normalized Markdown (present for ok, partial, empty and timeout-with-pages). */
    markdown?: string;
    meta?: ExtractedDocument['meta'];
    quality?: ExtractedDocument['quality'];
    warnings: string[];
    pageStatus?: PageStatus[];
    /** The extracted text was cut at `maxTextKB`. */
    textTruncated?: boolean;
    cached: boolean;
    cachePath?: string;
    /** Only when the `images` option is on (and the format can hold pictures): the pictures in document order, each with its place in `markdown`. Absent otherwise; an empty list = none found. Never cached. */
    images?: ExtractedImage[];
    /** Only with `images` and `imageDetail` (Word): how many picture files only a header or footer uses (not returned, no warning). Absent when none. */
    headerFooterImages?: number;
}
/** Only the settings that change what an extractor produces belong in the cache key (not the timeout). */
export declare function configSlice(c: ExtractConfig): unknown;
export declare function truncateText(md: string, maxTextKB: number): {
    text: string;
    cut: boolean;
};
/** A failed result: the base fields, then `extra`, then the status and reason. */
export declare const failure: (base: ExtractResult, status: ExtractStatus, reason: string, extra?: Partial<ExtractResult>) => ExtractResult;
export type Plan = {
    kind: 'fail';
    status: ExtractStatus;
    reason: string;
} | {
    kind: 'run';
    id: string;
    notes: string[];
};
/** The per-file gate: which extractor (by id) reads these bytes, or why none does. Nothing is loaded or run. */
export declare function planExtraction(file: string, bytes: Uint8Array, cfg: ExtractConfig): Plan;
/** Run one extractor over the bytes under the per-file timeout and normalize the result. Never throws for a bad file: the result carries the status and reason. Does not look at a cache. */
export declare function runExtractor(x: Extractor, notes: string[], file: string, bytes: Uint8Array, sha256: string, cfg: ExtractConfig, base: ExtractResult, known: Partial<ExtractResult>): Promise<ExtractResult>;
