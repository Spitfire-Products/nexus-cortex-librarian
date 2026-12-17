import type { Extractor } from './types.js';
/** Parse delimited text into rows. Quotes may contain the delimiter and newlines; `""` is a literal quote. */
export declare function parseDelimited(text: string, delim: string, maxRows?: number): {
    rows: string[][];
    cut: boolean;
};
export declare const csvExtractor: Extractor;
