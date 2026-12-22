// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The engine of the built-in embedder: it owns the model folder's tokenizer and ONE backend, and turns texts into vectors: tokenize, pad the texts of a batch to the longest, run the model, take the pooled
 *  vector (the first token for `cls`, the mean over the real tokens for `mean`), then L2 normalisation. The stored int8 rule is not here (vectors.ts applies it to what comes out). Texts are sorted by length
 *  inside a call, so a batch pads little; with a model whose results depend on the batch (a dynamically quantised file) that would matter, with the file this package is documented for it does not.
 *  The engine runs in a worker thread (embedWorker.ts) or, when there is no worker file, inline in the calling thread (localEmbedder.ts). */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { l2normalize } from './vecmath.js';
import { LocalEmbedError, type BackendFactory, type LocalBackend, type LocalProblem } from './localBackend.js';
import { modelFacts, modelProblem, sha256File, TOKENIZER_FILE } from './localFiles.js';
import { createOrtBackend } from './localRuntime.js';
import { RerankEngines, type RerankParams } from './rerankEngine.js';
import { TokenizerError, WordPiece } from './wordpiece.js';

export type Pooling = 'cls' | 'mean';
/** Everything a worker needs to start: plain data, no functions. `backendModule` (tests only) names a module whose default export is a BackendFactory, used instead of the real runtime. */
export interface EngineInit { modelDir: string; modelFile: string; threads: number; runtimeDir?: string; cwd: string; runtimeFrom?: string; backendModule?: string }
/** What a loaded engine knows about itself; the hashes go into the vector file. */
export interface LoadedInfo { runtime: string; modelFile: string; modelBytes: number; modelSha256: string; tokenizerBytes: number; tokenizerSha256: string; /** ms to create the session */ loadMs: number; /** ms to hash the two files */ hashMs: number; loadedAt: string }
export interface EmbedParams { pooling: Pooling; maxTokens: number; batch: number }

/** The pooled, normalised vectors of already tokenized texts through one backend (pure given the backend). */
export async function embedWith(backend: LocalBackend, tok: WordPiece, texts: string[], p: EmbedParams): Promise<Float32Array[]> {
  const enc = texts.map((t) => tok.encode(t)); const order = enc.map((_, i) => i).sort((a, b) => enc[a]!.length - enc[b]!.length || a - b);
  const out = new Array<Float32Array>(texts.length); const size = Math.max(1, Math.floor(p.batch));
  for (let i = 0; i < order.length; i += size) {
    const idx = order.slice(i, i + size); const b = tok.pad(idx.map((k) => enc[k]!)); const r = await backend.run(b); const D = r.dim;
    if (r.data.length !== b.batch * b.length * D) throw new LocalEmbedError('run', 'the model returned a different number of values than the batch needs');
    idx.forEach((k, row) => {
      let v: Float32Array;
      if (p.pooling === 'cls') v = r.data.slice(row * b.length * D, row * b.length * D + D);
      else { v = new Float32Array(D); const n = b.lengths[row]!; for (let t = 0; t < n; t++) { const off = (row * b.length + t) * D; for (let d = 0; d < D; d++) v[d] = v[d]! + r.data[off + d]!; } for (let d = 0; d < D; d++) v[d] = v[d]! / n; }
      out[k] = l2normalize(v);
    });
  }
  return out;
}

export class LocalEngine {
  private backend: LocalBackend | null = null; private loading: Promise<LoadedInfo> | null = null; private info: LoadedInfo | null = null;
  private readonly tokenizers = new Map<number, WordPiece>();
  constructor(private readonly init: EngineInit, private readonly factory?: BackendFactory) {}

  get loaded(): LoadedInfo | null { return this.info; }

  private tokenizer(maxTokens: number): WordPiece {
    let t = this.tokenizers.get(maxTokens); if (t) return t;
    try { t = WordPiece.fromFile(path.join(this.init.modelDir, TOKENIZER_FILE), { maxTokens }); } catch (e) { if (e instanceof TokenizerError) throw new LocalEmbedError('tokenizer-unsupported', e.message, `use a BERT style model folder whose ${TOKENIZER_FILE} is a WordPiece tokenizer`); throw e; }
    this.tokenizers.set(maxTokens, t); return t;
  }

  /** Check the files, create the session, hash the two files. Safe to call twice (the second call waits for the first). */
  load(): Promise<LoadedInfo> {
    if (this.info) return Promise.resolve(this.info);
    if (!this.loading) {
      this.loading = (async () => {
        const facts = modelFacts(this.init.modelDir, this.init.modelFile); const bad = modelProblem(facts); if (bad) throw bad;
        this.tokenizer(512);   // a tokenizer.json that cannot be used is found now, not at the first text
        const t0 = Date.now(); const modelFile = facts.model.path;
        const factory = this.factory ?? (this.init.backendModule ? ((await import(pathToFileURL(this.init.backendModule).href)) as { default: BackendFactory }).default : createOrtBackend);
        const backend = await factory({ modelFile, threads: this.init.threads, ...(this.init.runtimeDir ? { runtimeDir: this.init.runtimeDir } : {}), cwd: this.init.cwd, ...(this.init.runtimeFrom ? { runtimeFrom: this.init.runtimeFrom } : {}) });
        const loadMs = Date.now() - t0; const h0 = Date.now(); const [modelSha256, tokenizerSha256] = [await sha256File(modelFile), await sha256File(facts.tokenizer.path)];
        this.backend = backend;
        return (this.info = { runtime: backend.runtime, modelFile: this.init.modelFile, modelBytes: facts.model.bytes ?? 0, modelSha256, tokenizerBytes: facts.tokenizer.bytes ?? 0, tokenizerSha256, loadMs, hashMs: Date.now() - h0, loadedAt: new Date().toISOString() });
      })();
      this.loading.catch(() => { this.loading = null; });   // a failed load can be tried again
    }
    return this.loading;
  }

  async embed(texts: string[], p: EmbedParams): Promise<Float32Array[]> {
    await this.load(); return embedWith(this.backend!, this.tokenizer(p.maxTokens), texts, p);
  }

  /** Release the model. A load that is still running is waited for first, so its session is not left behind. */
  async close(): Promise<void> { const l = this.loading; if (l) { try { await l; } catch { /* a failed load has nothing to release */ } } const b = this.backend; this.backend = null; this.info = null; this.loading = null; if (b) await b.close(); }
}

// ---- the protocol shared by the worker thread and the inline path ---------------------------------------------------------------------------------------------------------------------------------

export type WorkerRequest = { id: number; op: 'load' } | ({ id: number; op: 'embed'; texts: string[] } & EmbedParams) | { id: number; op: 'close' }
  /** 0.12.0, the reranker (one more session in the same worker; `target` names its model folder and settings): load it, or score the passages against the question */
  | { id: number; op: 'rerank-load'; target: EngineInit } | ({ id: number; op: 'rerank'; target: EngineInit; query: string; texts: string[] } & RerankParams);
/** True for the two requests that belong to the reranker (its loaded state is kept apart from the embedder's). */
export const isRerankRequest = (r: WorkerRequest): r is Extract<WorkerRequest, { op: 'rerank-load' | 'rerank' }> => r.op === 'rerank-load' || r.op === 'rerank';
export type WorkerReply = { id: number; ok: true; result: unknown; info: LoadedInfo | null } | { id: number; ok: false; error: { kind: LocalProblem; message: string; fix?: string } };

/** Answer one request with an engine: the same code runs in the worker thread and inline. Never throws: a failure is a reply. */
export async function serve(engine: LocalEngine, m: WorkerRequest, rerankers: RerankEngines = new RerankEngines()): Promise<WorkerReply> {
  try {
    if (m.op === 'close') { await engine.close(); await rerankers.closeAll(); return { id: m.id, ok: true, result: null, info: null }; }
    if (m.op === 'rerank-load') { const info = await rerankers.for(m.target).load(); return { id: m.id, ok: true, result: info, info }; }
    if (m.op === 'rerank') { const re = rerankers.for(m.target); const scores = await re.score(m.query, m.texts, { maxTokens: m.maxTokens, batch: m.batch }); return { id: m.id, ok: true, result: scores, info: re.loaded }; }
    if (m.op === 'load') { const info = await engine.load(); return { id: m.id, ok: true, result: info, info }; }
    const vectors = await engine.embed(m.texts, { pooling: m.pooling, maxTokens: m.maxTokens, batch: m.batch });
    return { id: m.id, ok: true, result: vectors, info: engine.loaded };
  } catch (e) {
    const le = e instanceof LocalEmbedError ? e : new LocalEmbedError('run', String((e as Error)?.message ?? e).slice(0, 200));
    return { id: m.id, ok: false, error: { kind: le.kind, message: le.message, ...(le.fix ? { fix: le.fix } : {}) } };
  }
}
