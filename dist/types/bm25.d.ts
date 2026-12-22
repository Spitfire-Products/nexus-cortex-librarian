/** Pure-TS BM25 over chunks. No native dependencies: it must work on any machine the package is installed on. */
import type { Chunk } from './chunk.js';
export declare const tokenize: (s: string, stem?: boolean) => string[];
export declare function stripAnswerInstruction(query: string): string;
export interface Scored {
    chunk: Chunk;
    score: number; /** share (0..1) of the query's rarity mass that this chunk's words cover: how much of the QUESTION the passage answers, whatever its score */
    cover: number;
}
export declare class Bm25 {
    private chunks;
    private k1;
    private b;
    private minMass;
    private stem;
    private tf;
    private len;
    private df;
    private avg;
    constructor(chunks: Chunk[], k1?: number, b?: number, minMass?: number, stem?: boolean);
    /** `minMass` (0.12.0): the coverage floor of THIS call, default the one the index was built with; the second word pass of a search with a neural leg (retrieve.ts) lowers it. `allow` (metadata filter): only the passages it accepts are scored; the statistics of the whole library still weigh the words, so scores stay comparable with an unfiltered search. */
    search(query: string, k?: number, allow?: (c: Chunk) => boolean, minMass?: number): Scored[];
}
