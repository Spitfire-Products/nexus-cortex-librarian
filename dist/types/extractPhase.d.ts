import type { CorpusConfig } from './config.js';
export interface ExtractProgress {
    done: number;
    total: number;
    file: string;
    rel: string;
    status: string;
    cached: boolean;
    ms: number;
}
export interface ExtractPhaseOptions {
    force?: boolean;
    onProgress?: (p: ExtractProgress) => void; /** rewrite the index every N files (default 20) so an interrupted run keeps its progress */
    flushEvery?: number;
}
export interface ExtractPhaseSummary {
    corpus: string; /** files of an extracted type in the corpus */
    total: number; /** files read in this run */
    processed: number; /** files whose recorded extraction was current and not read again */
    unchanged: number; /** of the processed files: served from the extraction cache */
    cacheHits: number;
    byStatus: Record<string, number>; /** extracted text would pass the 200 MB cap: the rest was not extracted */
    overCap?: string;
    ms: number;
    mirrorDir: string;
}
/** <store>/<corpus-id>/mirror/<path relative to the corpus folder>.md ; a file outside every corpus folder gets a hashed name. */
export declare function mirrorPathFor(corpus: CorpusConfig, storeDir: string, file: string): string;
export declare function extractCorpus(corpus: CorpusConfig, storeDir: string, o?: ExtractPhaseOptions): Promise<ExtractPhaseSummary>;
/** One line per progress event or a short summary; shared by the CLI and the set-up summary. */
export declare function formatExtractSummary(s: ExtractPhaseSummary): string;
