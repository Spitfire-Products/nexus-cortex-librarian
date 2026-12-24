import type { Chunk } from './chunk.js';
import type { CorpusConfig } from './config.js';
import { type EmbeddingSettings } from './embed.js';
export declare const VECTORS_BIN = "vectors.bin";
export declare const VECTORS_META = "vectors.meta.json";
/** 0.13.0: the task types of an index built with `provider: "gemini"`. */
export interface VectorTask {
    document: string;
    query: string;
}
/** The task types a settings block sends (undefined = none). */
export declare const taskOf: (s: EmbeddingSettings) => VectorTask | undefined;
/** What makes the vectors of the built-in embedder what they are: the runtime, the weights file and the tokenizer (by hash: another conversion of the same model gives different numbers), how the hidden states are pooled, the longest text, and the label of the precision. */
export interface EmbedderIdentity {
    runtime: string;
    modelFile: string;
    modelSha256: string;
    tokenizerSha256: string;
    pooling: 'cls' | 'mean';
    maxTokens: number;
    precision?: string;
}
/** How an index built through an embedding service was taken over by the built-in embedder (`index --verify-adopt`): where the rows came from and what the check found. */
export interface AdoptedFrom {
    endpointHost: string;
    at: string; /** passages re-embedded for the check */
    checked: number; /** of them, rows that were byte for byte the stored ones */
    identical: number; /** the lowest cosine between a re-embedded row and its stored row */
    minCosine: number;
}
/** vectors.meta.json. The fields after `buildId` are optional and only written by the built-in embedder (`provider: "local"`); a file without `provider` was built through an endpoint. Old readers ignore them. */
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
    /** 0.13.0, only with `provider: "gemini"`: the task types the passages were embedded with and the questions are meant to be embedded with. Absent = no task type was sent */ task?: VectorTask;
    provider?: 'openai-compatible' | 'local' | 'gemini';
    runtime?: string;
    modelFile?: string;
    modelSha256?: string;
    tokenizerSha256?: string;
    pooling?: 'cls' | 'mean';
    maxTokens?: number;
    precision?: string;
    adoptedFrom?: AdoptedFrom;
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
/** The same passage with its parts apart: what goes to the guard (they are joined afterwards). */
export declare const embedParts: (c: Chunk, documentPrefix: string) => {
    prefix: string;
    heading: string;
    text: string;
};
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
    }; /** 0.13.0: set by `provider: "gemini"` */
    task?: VectorTask; /** the built-in embedder's identity (absent for an endpoint) */
    embedder?: EmbedderIdentity;
    adoptedFrom?: AdoptedFrom;
}
/** Write the whole store: vectors.bin first, vectors.meta.json (the commit marker) second, each through a temp file and a rename. */
export declare function writeVectors(storeDir: string, corpusId: string, rows: VectorRow[], info: VectorInfo): VectorMeta;
/** Rewrite ONLY vectors.meta.json: the rows (vectors.bin, and the build id both files carry) are untouched. Used to hand an index to another embedder that was shown to reproduce its rows (`index --verify-adopt`). Returns the new meta, or null when there is no readable pair. */
export declare function rewriteMeta(storeDir: string, corpusId: string, change: (m: VectorMeta) => VectorMeta): VectorMeta | null;
/** What the built-in embedder found on this machine, to compare with what the vectors recorded (the hashes are only known after the files were read). */
export interface FoundIdentity {
    runtime?: string;
    modelSha256?: string;
    tokenizerSha256?: string;
}
/** What differs between the embedder that made these vectors and the one the settings name (null = nothing recorded differs). Only what BOTH sides know is compared. */
export declare function localIdentityMismatch(meta: Pick<VectorMeta, 'pooling' | 'maxTokens' | 'precision' | 'modelSha256' | 'tokenizerSha256' | 'runtime'>, s: EmbeddingSettings, found?: FoundIdentity): string | null;
/** Why the way the passages were embedded and the way questions would be embedded now do not match (null = they do). */
export declare function taskMismatch(meta: Pick<VectorMeta, 'task'>, s: EmbeddingSettings): string | null;
/** Why stored vectors cannot answer for these settings (null = they can). Model, dimension and document prefix change what a vector means; the host is part of it so that a configuration file cannot redirect questions to another server until `index` has been run for it.
 *  With the built-in embedder the vectors must also have been made by it (never rows of another embedder, even of the same model name) and, where both sides recorded them, with the same pooling, text length and
 *  precision label; `found` (the hashes of the files the embedder loaded) adds the weights, the tokenizer and the runtime. */
export declare function vectorCompat(meta: VectorMeta, s: EmbeddingSettings, found?: FoundIdentity): string | null;
/** Can `index` carry these vectors over? Same as vectorCompat without the host (running `index` is what confirms a new host) and with the same storage format; never across embedders (a service and the built-in one, or two different weights files). */
export declare function vectorReusable(meta: VectorMeta, s: EmbeddingSettings, found?: FoundIdentity): boolean;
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
