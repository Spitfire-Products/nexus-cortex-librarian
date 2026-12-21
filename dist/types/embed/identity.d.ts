/** What the vector file records about the built-in embedder that made it: the loaded model's hashes and runtime, with the pooling, text length and precision label of the settings. */
import type { EmbeddingSettings } from '../embed.js';
import type { EmbedderIdentity } from '../vectors.js';
import type { LoadedInfo } from './localEngine.js';
export declare function embedderIdentityOf(s: EmbeddingSettings, info: Pick<LoadedInfo, 'runtime' | 'modelFile' | 'modelSha256' | 'tokenizerSha256'>): EmbedderIdentity;
