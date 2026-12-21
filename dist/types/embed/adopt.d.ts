import type { CorpusConfig, LibrarianConfig } from '../config.js';
import { type LocalOpts } from './localEmbedder.js';
export declare const ADOPT_SAMPLE = 20;
export type AdoptState = 'adopted' | 'differs' | 'already' | 'nothing' | 'unusable';
export interface AdoptResult {
    corpus: string;
    state: AdoptState; /** rows re-embedded for the check */
    checked: number; /** of them, byte for byte the stored row */
    identical: number; /** the lowest cosine between a re-embedded row and its stored row (null when nothing was compared) */
    minCosine: number | null;
    /** stored rows in the file */ rows: number; /** the lines the command prints */
    lines: string[]; /** 0 adopted or already built by the built-in embedder; 1 the rows differ; 3 the settings or the files cannot be used */
    exitCode: number;
    ms: number;
}
/** Which keys are checked: the stored keys that are still passages of the library, sorted, `n` of them evenly spaced (all of them when there are not more than `n`). */
export declare function sampleKeys(keys: string[], n?: number): string[];
/** The cosine of two stored rows of the same format. */
export declare function rowCosine(a: Uint8Array, b: Uint8Array, quantize: 'int8' | 'float32'): number;
export declare function verifyAdopt(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, o?: {
    sample?: number;
    local?: LocalOpts;
}): Promise<AdoptResult>;
