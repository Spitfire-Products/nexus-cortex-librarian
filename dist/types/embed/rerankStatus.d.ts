/** What `status`, `doctor` and the level report say about the built-in RERANKER (0.12.0), the way localStatus.ts does for the embedder: which files and which runtime were found, what is loaded, and for each problem ONE line
 *  that says how to fix it. Reading the facts stats two files and one package.json: it loads nothing, hashes nothing and starts no thread (a worker that already runs is only asked what it holds). */
import { type LocalOpts } from './localEmbedder.js';
/** The settings of the built-in reranker as rerank.ts resolves them. */
export interface LocalRerankSettings {
    modelDir: string;
    modelFile: string;
    runtimeDir?: string;
    threads: number;
    maxTokens: number;
}
export interface LocalRerankFacts {
    provider: 'local';
    modelDir: string;
    modelDirFound: boolean;
    modelFile: string;
    modelFileFound: boolean;
    modelBytes?: number;
    tokenizerFound: boolean;
    tokenizerBytes?: number;
    runtime: {
        found: boolean;
        path?: string;
        version?: string;
        via?: string;
        looked: string[];
    }; /** as LocalFacts.runtimeTelemetry */
    runtimeTelemetry?: 'off' | 'refused';
    runtimeDir?: string;
    threads: number;
    maxTokens: number;
    /** what the loaded model has (only when it is loaded in this process: the hashes are never computed just to answer `status`) */ found?: {
        runtime: string;
        modelSha256: string;
        tokenizerSha256: string;
    };
    /** present while the model is loaded in this process */ loaded?: {
        loadMs: number;
        hashMs: number;
        loadedAt: string;
        thread: 'worker' | 'inline';
        rssMb: number;
    };
    /** present while a load was started and has not finished */ loading?: {
        ms: number;
    };
    /** the first thing missing on this machine, with its one-line fix (absent when nothing is missing) */ problem?: {
        reason: string;
        fix: string;
        kind: string;
    };
}
export declare function localRerankFacts(l: LocalRerankSettings, o?: {
    cwd?: string;
    local?: LocalOpts;
}): LocalRerankFacts;
/** Load the model (the one slow step, paid here so `doctor` shows what a first question would wait for) and return the facts with the hashes and the load time. Throws what the reranker throws. */
export declare function loadRerankFacts(l: LocalRerankSettings, o?: {
    cwd?: string;
    local?: LocalOpts;
    timeoutMs?: number;
}): Promise<LocalRerankFacts>;
