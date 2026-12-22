// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The seam between the embedder and the neural network runtime. Everything above it (the tokenizer, padding, pooling, normalisation, the stored int8 rule, batching) is ordinary code that is tested with a
 *  small deterministic stand-in; only `localRuntime.ts` (onnxruntime-node, found at run time, never imported when the package loads) implements it for real. */

/** The input of one call: three int64 tensors of shape [batch, length], row by row. */
export interface BackendInput { ids: BigInt64Array; mask: BigInt64Array; typeIds: BigInt64Array; batch: number; length: number }
/** The hidden states of the last layer, [batch, length, dim] flattened. */
export interface BackendOutput { data: Float32Array; dim: number }

/** What a cross-encoder gives for a batch of pairs: `width` numbers per pair (one relevance logit, or two for a two-class head), [batch, width] flattened. */
export interface BackendScores { data: Float32Array; width: number }

export interface LocalBackend {
  /** one forward pass; it may block the thread it runs in for the whole call (the real runtime does), so the embedder runs it in a worker thread */
  run(input: BackendInput): Promise<BackendOutput>;
  /** 0.12.0, the reranker: one forward pass of a cross-encoder over a batch of (question, passage) pairs (token type ids included in the input); a backend without it can embed but not rerank */
  runScores?(input: BackendInput): Promise<BackendScores>;
  /** what the runtime calls itself, `onnxruntime-node@1.31.1`: recorded in the vector file (and shown for the reranker) */
  readonly runtime: string;
  close(): Promise<void> | void;
}

/** What a backend needs to be created. The runtime is looked for in `runtimeDir` (a folder whose node_modules holds it), then where the librarian is installed (`runtimeFrom`), then in `cwd`. */
export interface BackendInit { modelFile: string; threads: number; runtimeDir?: string; cwd: string; runtimeFrom?: string }
export type BackendFactory = (init: BackendInit) => Promise<LocalBackend>;

/** A failure of the local embedder with the one line that says how to fix it. `kind` names what is missing, so a report can show it without parsing the message. */
export type LocalProblem = 'runtime' | 'model-dir' | 'model-file' | 'tokenizer' | 'tokenizer-unsupported' | 'load' | 'run' | 'stopped' | 'timeout';
export class LocalEmbedError extends Error {
  constructor(readonly kind: LocalProblem, message: string, readonly fix?: string) { super(message); this.name = 'LocalEmbedError'; }
}
