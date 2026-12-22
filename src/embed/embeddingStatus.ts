// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `embeddingStatus()` of the programmatic API: for one library, what a host needs to manage the neural leg without the command line: the provider and model, whether the runtime and the model files were found (and
 *  where it looked), the hashes the vectors recorded against the ones found, how many vectors there are, whether they need to be rebuilt and why, and (when the model is loaded in this process) the load time
 *  and the resident memory. It reads the stored index and the vector file. It hashes the two model files only when asked (`hash: true`: about a second for a 200 MB model, read as a stream), and never loads the model. */
import type { CorpusConfig, LibrarianConfig } from '../config.js';
import { resolveEmbedding } from '../embed.js';
import { neuralReport, type NeuralReport, type NeuralState } from '../neural.js';
import { indexPath, readIndexFile } from '../store.js';
import { readVectors, vectorCompat } from '../vectors.js';
import type { LocalOpts } from './localEmbedder.js';
import { sha256File } from './localFiles.js';
import { localFacts } from './localStatus.js';

export interface EmbeddingStatus {
  /** the library */ id: string; /** none = no embedding block applies; off / invalid = a block that is not used (see `reason`); the other states are those of `status` and `doctor` */ state: NeuralState;
  provider: 'local' | 'openai-compatible' | 'gemini' | null; model?: string; engine: NeuralReport['engine']; reason?: string; /** the one thing to do about it */ fix?: string;
  /** stored vectors: how many rows, how many passages of the library have one, how many passages there are */ vectors: { rows: number; embedded: number; passages: number };
  /** true when the stored vectors cannot answer for the current settings (or the files found), and why */ needsReindex: boolean; reindexReason?: string;
  /** the built-in embedder only: the files and the runtime found, the hashes recorded and found, the load time and resident memory */ local?: NeuralReport['local'] & { /** the weights and tokenizer hashes were computed for this call */ hashed?: boolean };
}

export async function embeddingStatusOf(cfg: LibrarianConfig, c: CorpusConfig, store: string, env: NodeJS.ProcessEnv, o: { hash?: boolean; local?: LocalOpts } = {}): Promise<EmbeddingStatus> {
  const chunks = Object.values(readIndexFile(indexPath(store, c.id))?.files ?? {}).flatMap((e) => e.chunks);
  const r = resolveEmbedding(cfg, c, env); const rep = neuralReport(cfg, c, store, env, chunks, o.local); const rd = readVectors(store, c.id);
  const rows = rd.state === 'ok' ? rd.set.count : 0;
  const base: EmbeddingStatus = { id: c.id, state: rep.state, provider: r.kind === 'on' ? (r.s.provider ?? 'openai-compatible') : null, ...(rep.model ? { model: rep.model } : {}), engine: rep.engine, ...(rep.reason ? { reason: rep.reason } : {}), ...(rep.fix ? { fix: rep.fix } : {}),
    vectors: { rows, embedded: rep.embedded, passages: rep.total }, needsReindex: rep.state === 'reindex' || (rep.state === 'absent' && rows > 0), ...(rep.state === 'reindex' && rep.reason ? { reindexReason: rep.reason } : {}), ...(rep.local ? { local: rep.local } : {}) };
  if (r.kind !== 'on' || r.s.provider !== 'local' || !o.hash || !rep.local) return base;
  // the hashes of the two files, read as a stream (not the model: nothing is loaded)
  const l = r.s.local!; const mf = `${l.modelDir}/${l.modelFile}`.replace(/\/+/g, '/'); const tf = `${l.modelDir}/tokenizer.json`;
  if (!rep.local.modelFileFound || !rep.local.tokenizerFound) return base;
  const [modelSha256, tokenizerSha256] = [await sha256File(mf), await sha256File(tf)];
  const found = { runtime: rep.local.found?.runtime ?? (rep.local.runtime.found ? `onnxruntime-node@${rep.local.runtime.version}` : ''), modelSha256, tokenizerSha256 };
  const facts = { ...localFacts(r.s, rd.state === 'ok' ? rd.set.meta : undefined, { ...(o.local ? { local: o.local } : {}) }), found, hashed: true };
  const why = rd.state === 'ok' ? vectorCompat(rd.set.meta, r.s, { ...(found.runtime ? { runtime: found.runtime } : {}), modelSha256, tokenizerSha256 }) : null;
  return { ...base, local: facts, ...(why ? { state: 'reindex' as const, reason: why, fix: `run nexus-librarian index ${c.id} --force`, needsReindex: true, reindexReason: why } : {}) };
}
