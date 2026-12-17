/** JSON with sorted keys, so the same slice always hashes the same. */
export declare function stableJson(v: unknown): string;
export declare function cacheKey(sourceSha256: string, extractor: {
    id: string;
    version: string;
}, configSlice: unknown): string;
export declare function cachePaths(dir: string, key: string): {
    shard: string;
    md: string;
    json: string;
};
/** Both files present and the JSON parses, or null. A half-written or corrupt entry is a miss. */
export declare function cacheGet<M = Record<string, unknown>>(dir: string, key: string): {
    markdown: string;
    meta: M;
    mdPath: string;
} | null;
export declare function cachePut(dir: string, key: string, markdown: string, meta: unknown): string;
