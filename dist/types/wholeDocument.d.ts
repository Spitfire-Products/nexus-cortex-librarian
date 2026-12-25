import { type Chunk } from './chunk.js';
import type { Within } from './redact/index.js';
/** a hit carries where its passage came from, for the redaction rules */
export declare const WHOLE: unique symbol;
export interface PassageOf {
    chunks: Chunk[];
    chunk: Chunk;
}
/** `chunks`: the library's passages in the order the index holds them. undefined = the passage is all there is to read. */
export declare function withinOf(chunks: Chunk[], chunk: Chunk): Within[] | undefined;
