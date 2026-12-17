import { type ExtractResult } from './core.js';
import type { ExtractConfig } from './types.js';
export * from './types.js';
export { normalize, locForLine, locForRange, NORMALIZE_VERSION, type Loc } from './normalize.js';
export { resolveExtractor, sniffFormat, EXTRACTORS } from './registry.js';
export { cacheKey, cacheGet, cachePut } from './cache.js';
export { readZipSafe, inspectZip, DEFAULT_ZIP_LIMITS } from './zipGuard.js';
export { DEFAULT_EXTRACT_CONFIG, truncateText, type ExtractResult, type ExtractStatus } from './core.js';
export declare function extractFile(file: string, config?: Partial<ExtractConfig>, cacheDir?: string): Promise<ExtractResult>;
