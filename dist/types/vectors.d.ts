import type { Chunk } from './chunk.js';
import type { CorpusConfig } from './config.js';
import type { EmbeddingSettings } from './embed.js';
export declare const VECTORS_BIN = "vectors.bin";
export declare const VECTORS_META = "vectors.meta.json";
export interface VectorMeta {
    version: 1;
    model: string;
    endpointHost: string;
    dim: number;
    quantize: 'int8' | 'float32';
    count: number;
    keys: string[];
    prefixes: {
        query: string;
        document: string;
    };
    builtAt: string;
    buildId: string;
}
export declare const vectorDir: (storeDir: string, corpusId: string) => string;
/** sha1 over file, heading and text (separated by a NUL so that moving a character between the fields changes the key). */
export declare function chunkKey(file: string, heading: string, text: string): string;
/** The file part of a passage's key: its path relative to the library folder (or to the text copies of extracted documents), so moving the folder does not re-embed everything. */
export declare function keyFile(corpus: CorpusConfig, storeDir: string, file: string): string;
/** The content key of every passage, in order (computed once per index array). */
export declare function chunkKeys(corpus: CorpusConfig, storeDir: string, chunks: Chunk[]): string[];
/** What is sent to the endpoint for a passage: the document prefix, the heading trail, then the text. */
export declare const embedInput: (c: Chunk, documentPrefix: string) => string;
export interface VectorSet {
    meta: VectorMeta;
    dim: number;
    count: number;
    quantize: 'int8' | 'float32';
    rowOf: Map<string, number>;
    /** the dot product of a normalised query with a stored row = its cosine similarity (int8: within about 0.01) */ dot(q: Float32Array, row: number): number;
    /** the stored bytes of a row (carried over unchanged when the vectors are rewritten) */ raw(row: number): Uint8Array;
}
export type VectorRead = {
    state: 'absent';
} | {
    state: 'corrupt';
    reason: string;
} | {
    state: 'ok';
    set: VectorSet;
};
export declare function forgetVectors(storeDir: string, corpusId: string): void;
export declare function readVectors(storeDir: string, corpusId: string): VectorRead;
/** The component times 127, rounded, as stored (a normalised vector's components are in [-1, 1]). */
export declare function quantizeInt8(v: Float32Array): Uint8Array;
export declare function float32Bytes(v: Float32Array): Uint8Array;
/** The stored bytes of a new vector in the configured format. */
export declare const encodeRow: (v: Float32Array, quantize: "int8" | "float32") => Uint8Array;
export interface VectorRow {
    key: string;
    raw: Uint8Array;
}
export interface VectorInfo {
    model: string;
    endpointHost: string;
    dim: number;
    quantize: 'int8' | 'float32';
    prefixes: {
        query: string;
        document: string;
    };
}
/** Write the whole store: vectors.bin first, vectors.meta.json (the commit marker) second, each through a temp file and a rename. */
export declare function writeVectors(storeDir: string, corpusId: string, rows: VectorRow[], info: VectorInfo): VectorMeta;
/** Why stored vectors cannot answer for these settings (null = they can). Model, dimension and document prefix change what a vector means; the host is part of it so that a configuration file cannot redirect questions to another server until `index` has been run for it. */
export declare function vectorCompat(meta: VectorMeta, s: EmbeddingSettings): string | null;
/** Can `index` carry these vectors over? Same as vectorCompat without the host (running `index` is what confirms a new host) and with the same storage format. */
export declare function vectorReusable(meta: VectorMeta, s: EmbeddingSettings): boolean;
export interface Alignment {
    rows: Int32Array;
    embedded: number;
    total: number;
}
/** Which passages of the current index have a stored vector (computed once per index array and vector file). */
export declare function alignChunks(set: VectorSet, corpus: CorpusConfig, storeDir: string, chunks: Chunk[]): Alignment;
/** The `k` best passages by cosine similarity, best first, each at least `min`. Ties keep index order. */
export declare function topK(set: VectorSet, q: Float32Array, al: Alignment, k: number, min: number, allow?: (index: number) => boolean): Array<{
    index: number;
    score: number;
}>;
