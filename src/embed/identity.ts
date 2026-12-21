// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What the vector file records about the built-in embedder that made it: the loaded model's hashes and runtime, with the pooling, text length and precision label of the settings. */
import type { EmbeddingSettings } from '../embed.js';
import type { EmbedderIdentity } from '../vectors.js';
import type { LoadedInfo } from './localEngine.js';

export function embedderIdentityOf(s: EmbeddingSettings, info: Pick<LoadedInfo, 'runtime' | 'modelFile' | 'modelSha256' | 'tokenizerSha256'>): EmbedderIdentity {
  const l = s.local!; return { runtime: info.runtime, modelFile: info.modelFile, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256, pooling: l.pooling, maxTokens: l.maxTokens, ...(l.precision ? { precision: l.precision } : {}) };
}
