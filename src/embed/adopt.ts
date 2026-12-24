// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `nexus-librarian index <library> --verify-adopt`: keep an index that was built through an embedding SERVICE when the built-in embedder reproduces its rows.
 *
 *  The check is the only thing that decides. A sample of stored passages (up to 20, chosen the same way every time: the stored keys in sorted order, evenly spaced) is embedded again by the built-in embedder
 *  and each new row is compared, byte for byte, with the stored row. When EVERY sampled row is identical, ONLY vectors.meta.json is rewritten (the rows and the build id stay as they are): the vectors now
 *  say the built-in embedder made them, with the hashes of the weights and the tokenizer it used, and `adoptedFrom` keeps the service host and the result of the check. When any row differs, nothing is
 *  changed and the answer says how many rows differed and the lowest cosine; the way forward is `index --force`. This never runs by itself: only when it is asked for. */
import { embedTexts, resolveEmbedding, toEmbedError, type EmbedPassage, type EmbeddingSettings } from '../embed.js';
import { passageContexts } from '../neural.js';
import type { Chunk } from '../chunk.js';
import type { CorpusConfig, LibrarianConfig } from '../config.js';
import { buildIndex } from '../store.js';
import { chunkKeys, embedParts, encodeRow, readVectors, rewriteMeta, type VectorMeta } from '../vectors.js';
import { coldWaitOf, getLocalEmbedder, DEFAULT_LOAD_TIMEOUT_MS, type LocalOpts } from './localEmbedder.js';
import { embedderIdentityOf } from './identity.js';

export const ADOPT_SAMPLE = 20;
export type AdoptState = 'adopted' | 'differs' | 'already' | 'nothing' | 'unusable';
export interface AdoptResult {
  corpus: string; state: AdoptState; /** rows re-embedded for the check */ checked: number; /** of them, byte for byte the stored row */ identical: number; /** the lowest cosine between a re-embedded row and its stored row (null when nothing was compared) */ minCosine: number | null;
  /** stored rows in the file */ rows: number; /** the lines the command prints */ lines: string[]; /** 0 adopted or already built by the built-in embedder; 1 the rows differ; 3 the settings or the files cannot be used */ exitCode: number; ms: number;
}

/** Which keys are checked: the stored keys that are still passages of the library, sorted, `n` of them evenly spaced (all of them when there are not more than `n`). */
export function sampleKeys(keys: string[], n: number = ADOPT_SAMPLE): string[] {
  const sorted = [...new Set(keys)].sort(); if (sorted.length <= n) return sorted;
  return Array.from({ length: n }, (_, i) => sorted[Math.floor((i * sorted.length) / n)]!);
}

/** The cosine of two stored rows of the same format. */
export function rowCosine(a: Uint8Array, b: Uint8Array, quantize: 'int8' | 'float32'): number {
  let dot = 0; let na = 0; let nb = 0;
  if (quantize === 'int8') { const x = new Int8Array(a.buffer, a.byteOffset, a.length); const y = new Int8Array(b.buffer, b.byteOffset, b.length); for (let i = 0; i < x.length; i++) { dot += x[i]! * y[i]!; na += x[i]! * x[i]!; nb += y[i]! * y[i]!; } }
  else { const x = new DataView(a.buffer, a.byteOffset, a.length); const y = new DataView(b.buffer, b.byteOffset, b.length); for (let i = 0; i < a.length / 4; i++) { const p = x.getFloat32(i * 4, true); const q = y.getFloat32(i * 4, true); dot += p * q; na += p * p; nb += q * q; } }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export async function verifyAdopt(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, o: { sample?: number; local?: LocalOpts } = {}): Promise<AdoptResult> {
  const t0 = Date.now(); const id = corpus.id;
  const res = (r: Pick<AdoptResult, 'state' | 'lines'> & Partial<AdoptResult>): AdoptResult => ({ corpus: id, checked: 0, identical: 0, minCosine: null, rows: 0, exitCode: r.state === 'adopted' || r.state === 'already' ? 0 : r.state === 'differs' ? 1 : 3, ms: Date.now() - t0, ...r });
  const r = resolveEmbedding(cfg, corpus, env);
  if (r.kind === 'none') return res({ state: 'unusable', lines: [`${id}: no embedding block applies to this library, so there is nothing to adopt.`] });
  if (r.kind === 'off') return res({ state: 'unusable', lines: [`${id}: neural embeddings are off (${r.reason}), so there is nothing to adopt.`] });
  if (r.kind === 'invalid') return res({ state: 'unusable', lines: [`${id}: the embedding settings cannot be used: ${r.reason}.`] });
  const s: EmbeddingSettings = r.s;
  if (s.provider !== 'local') return res({ state: 'unusable', lines: [`${id}: --verify-adopt hands an index to the built-in embedder; the settings of this library name an endpoint (set "provider": "local" first).`] });
  const rd = readVectors(store, id);
  if (rd.state === 'absent') return res({ state: 'unusable', lines: [`${id}: no vectors are built yet, so there is nothing to adopt. Run nexus-librarian index ${id}.`] });
  if (rd.state === 'corrupt') return res({ state: 'unusable', lines: [`${id}: the stored vectors cannot be read (${rd.reason}). Run nexus-librarian index ${id} --force.`] });
  const set = rd.set; const meta: VectorMeta = set.meta; const rows = meta.count;
  const rebuild = `Nothing was changed. Rebuild with nexus-librarian index ${id} --force.`;
  if ((meta.provider ?? 'openai-compatible') === 'local') {
    const info = getLocalEmbedder(s.local!, o.local).loadedInfo;
    return res({ state: 'already', rows, lines: [`${id}: the stored vectors were already built by the built-in embedder${meta.adoptedFrom ? ` (adopted from ${meta.adoptedFrom.endpointHost} on ${meta.adoptedFrom.at.slice(0, 10)})` : ''}.${info ? '' : ' Nothing was checked now.'}`] });
  }
  if (meta.task) return res({ state: 'unusable', rows, lines: [`${id}: the stored vectors were built with Gemini task types (provider "gemini"), which the built-in embedder cannot reproduce. ${rebuild}`] });
  if (meta.model !== s.model) return res({ state: 'unusable', rows, lines: [`${id}: the stored vectors name the model ${meta.model} and the settings name ${s.model}. ${rebuild}`] });
  if ((meta.prefixes?.document ?? '') !== s.documentPrefix) return res({ state: 'unusable', rows, lines: [`${id}: the document prefix differs from the one the stored vectors were built with. ${rebuild}`] });
  if (meta.quantize !== s.quantize) return res({ state: 'unusable', rows, lines: [`${id}: the stored rows are ${meta.quantize} and the settings say ${s.quantize}. ${rebuild}`] });
  if (s.dimensions && meta.dim !== s.dimensions) return res({ state: 'unusable', rows, lines: [`${id}: the stored rows have ${meta.dim} numbers and the settings say ${s.dimensions}. ${rebuild}`] });

  const idx = buildIndex(corpus, store); const keys = chunkKeys(corpus, store, idx.chunks); const text = new Map<string, EmbedPassage>();
  idx.chunks.forEach((c: Chunk, i: number) => { if (!text.has(keys[i]!)) text.set(keys[i]!, embedParts(c, s.documentPrefix)); });
  // (the same parts and the same context as `index`, so a passage is masked the same way and its row can be the same)
  const contexts = passageContexts(corpus, store, idx.chunks, keys);
  const sample = sampleKeys([...text.keys()].filter((k) => set.rowOf.has(k)), o.sample ?? ADOPT_SAMPLE);
  if (!sample.length) return res({ state: 'nothing', rows, lines: [`${id}: no stored row belongs to a passage that is in the library now, so there is nothing to compare. Run nexus-librarian index ${id}.`] });

  const em = getLocalEmbedder(s.local!, o.local); let info; try { info = await em.prepare({ retry: true, timeoutMs: DEFAULT_LOAD_TIMEOUT_MS, ...coldWaitOf(o.local) }); } catch (e) { const ee = toEmbedError(e); return res({ state: 'unusable', rows, exitCode: 1, lines: [`${id}: the built-in embedder could not load: ${ee.message}.`, ...(ee.fix ? [`  Fix: ${ee.fix}.`] : []), 'Nothing was changed.'] }); }
  let identical = 0; let minCos = 1; let wrongDim = 0;
  try {
    for (let i = 0; i < sample.length; i += s.batch) {
      const part = sample.slice(i, i + s.batch); const vecs = await embedTexts(s, part.map((k) => text.get(k)!), { env, contexts: part.map((k) => contexts.get(k)), timeoutMs: s.indexTimeoutMs, priority: 'index', ...(o.local ? { local: o.local } : {}) });
      part.forEach((k, j) => {
        const v = vecs[j]!; if (v.length !== meta.dim) { wrongDim++; minCos = 0; return; }
        const fresh = encodeRow(v, meta.quantize); const stored = set.raw(set.rowOf.get(k)!);
        if (fresh.length === stored.length && fresh.every((b, n) => b === stored[n])) identical++;
        minCos = Math.min(minCos, rowCosine(fresh, stored, meta.quantize));
      });
    }
  } catch (e) { const ee = toEmbedError(e); return res({ state: 'unusable', rows, exitCode: 1, lines: [`${id}: the check stopped: ${ee.message}. Nothing was changed.`] }); }
  const cos = Math.round(minCos * 1e6) / 1e6;
  if (identical !== sample.length || wrongDim) {
    return res({ state: 'differs', rows, checked: sample.length, identical, minCosine: cos, lines: [`${id}: ${identical} of ${sample.length} sampled rows are identical to the stored rows; the lowest cosine is ${cos}${wrongDim ? ` and ${wrongDim} rows have another length` : ''}. The built-in embedder does not reproduce this index (another weights file, or another tokenizer, gives other numbers). ${rebuild}`] });
  }
  const at = new Date().toISOString(); const ident = embedderIdentityOf(s, info);
  rewriteMeta(store, id, (m) => ({ ...m, endpointHost: s.host, provider: 'local', runtime: ident.runtime, modelFile: ident.modelFile, modelSha256: ident.modelSha256, tokenizerSha256: ident.tokenizerSha256, pooling: ident.pooling, maxTokens: ident.maxTokens, ...(ident.precision ? { precision: ident.precision } : {}), prefixes: { query: s.queryPrefix, document: m.prefixes.document },
    adoptedFrom: { endpointHost: m.endpointHost, at, checked: sample.length, identical, minCosine: cos } }));
  return res({ state: 'adopted', rows, checked: sample.length, identical, minCosine: cos, lines: [`${id}: adopted ${rows.toLocaleString('en-US')} stored rows: all ${sample.length} sampled rows are identical to the ones the service made (lowest cosine ${cos}). Only vectors.meta.json was rewritten; the vectors are as they were. Questions are now embedded inside this process.`] });
}
