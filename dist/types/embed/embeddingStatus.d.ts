/** `embeddingStatus()` of the programmatic API: for one library, what a host needs to manage the neural leg without the command line: the provider and model, whether the runtime and the model files were found (and
 *  where it looked), the hashes the vectors recorded against the ones found, how many vectors there are, whether they need to be rebuilt and why, and (when the model is loaded in this process) the load time
 *  and the resident memory. It reads the stored index and the vector file. It hashes the two model files only when asked (`hash: true`: about a second for a 200 MB model, read as a stream), and never loads the model. */
import type { CorpusConfig, LibrarianConfig } from '../config.js';
import { type NeuralReport, type NeuralState } from '../neural.js';
import type { LocalOpts } from './localEmbedder.js';
export interface EmbeddingStatus {
    /** the library */ id: string; /** none = no embedding block applies; off / invalid = a block that is not used (see `reason`); the other states are those of `status` and `doctor` */
    state: NeuralState;
    provider: 'local' | 'openai-compatible' | 'gemini' | null;
    model?: string;
    engine: NeuralReport['engine'];
    reason?: string; /** the one thing to do about it */
    fix?: string;
    /** stored vectors: how many rows, how many passages of the library have one, how many passages there are */ vectors: {
        rows: number;
        embedded: number;
        passages: number;
    };
    /** true when the stored vectors cannot answer for the current settings (or the files found), and why */ needsReindex: boolean;
    reindexReason?: string;
    /** the built-in embedder only: the files and the runtime found, the hashes recorded and found, the load time and resident memory */ local?: NeuralReport['local'] & {
        hashed?: boolean;
    };
}
export declare function embeddingStatusOf(cfg: LibrarianConfig, c: CorpusConfig, store: string, env: NodeJS.ProcessEnv, o?: {
    hash?: boolean;
    local?: LocalOpts;
}): Promise<EmbeddingStatus>;
