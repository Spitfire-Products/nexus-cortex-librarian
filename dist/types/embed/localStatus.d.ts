/** What `status`, `doctor` and the API's `embeddingStatus()` say about the built-in embedder: the facts (which files and which runtime were found, where it looked, what the stored vectors recorded against what was found, what
 *  is loaded) and, for each problem, ONE line that says how to fix it. Reading the facts stats two files and one package.json: it loads nothing, hashes nothing and starts no thread. */
import type { EmbeddingSettings } from '../embed.js';
import type { VectorMeta } from '../vectors.js';
import { type LocalOpts } from './localEmbedder.js';
import type { LocalEmbedError } from './localBackend.js';
export interface LocalFacts {
    provider: 'local';
    modelDir: string;
    modelDirFound: boolean;
    modelFile: string;
    modelFileFound: boolean;
    modelBytes?: number;
    tokenizerFound: boolean;
    tokenizerBytes?: number;
    runtime: {
        found: boolean; /** where it was found */
        path?: string;
        version?: string; /** which of the three places held it */
        via?: string; /** what was examined */
        looked: string[];
    };
    /** 0.12.4: the runtime's own usage telemetry from this thread: `off`, or `refused` = it cannot be switched off from here, so the runtime is not loaded (absent with a runtime given by the host) */ runtimeTelemetry?: 'off' | 'refused';
    /** the configured runtimeDir, if any */ runtimeDir?: string;
    threads: number;
    batch: number;
    maxTokens: number;
    pooling: 'cls' | 'mean';
    /** what the stored vectors recorded (absent when there are none) */ recorded?: {
        provider: string;
        runtime?: string;
        modelFile?: string;
        modelSha256?: string;
        tokenizerSha256?: string;
        pooling?: string;
        maxTokens?: number;
        precision?: string;
        endpointHost: string;
    };
    /** what the loaded model has (only when it is loaded in this process: the hashes are never computed just to answer `status`) */ found?: {
        runtime: string;
        modelSha256: string;
        tokenizerSha256: string;
    };
    /** present while the model is loaded or loading in this process */ loaded?: {
        loadMs: number;
        hashMs: number;
        loadedAt: string;
        thread: 'worker' | 'inline'; /** resident memory of the whole process, in MB */
        rssMb: number;
    };
    /** present while a load was started and has not finished */ loading?: {
        ms: number;
    };
}
/** 0.12.4: what the reports say about the runtime's telemetry from this thread (in the main thread this switches it off). */
export declare const telemetryState: () => "off" | "refused";
/** The facts about the built-in embedder for these settings (and the stored vectors' meta, when there are some). */
export declare function localFacts(s: EmbeddingSettings, meta: VectorMeta | undefined, o?: {
    cwd?: string;
    local?: LocalOpts;
}): LocalFacts;
/** The fields of the facts of the embedder or the reranker that say what is missing on this machine. */
export type ProblemFacts = Pick<LocalFacts, 'modelDir' | 'modelDirFound' | 'modelFile' | 'modelFileFound' | 'tokenizerFound' | 'runtime' | 'runtimeDir' | 'runtimeTelemetry'>;
/** The first thing missing on this machine (the model folder, a file, the runtime), as one sentence and its one-line fix; null when nothing is missing. `block` names the settings block the fix points at (`embedding`, or `rerank` for the reranker). */
export declare function localProblem(f: ProblemFacts, block?: 'embedding' | 'rerank'): {
    reason: string;
    fix: string;
    kind: LocalEmbedError['kind'];
} | null;
