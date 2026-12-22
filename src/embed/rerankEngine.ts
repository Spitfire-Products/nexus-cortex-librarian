// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The engine of the built-in reranker (0.12.0): a BERT-style cross-encoder that reads `[CLS] question [SEP] passage [SEP]` (token type ids 0 / 1) and gives ONE relevance logit per pair. It owns the model folder's tokenizer
 *  and one backend, exactly as the embedder's engine does (localEngine.ts), and runs in the SAME worker thread, behind the same queue, as one more session. The pairs of a call are sorted by length so a batch pads
 *  little, scored in batches (default 8: a larger batch only costs memory), and the scores come back in the order the passages were given. A model with TWO logits per pair (a two-class head) is scored by
 *  the difference `logit[1] - logit[0]`, which orders passages exactly as the probability of "relevant" does; any other width is refused with a sentence. The scores are raw logits: only their order means something
 *  (rerank.ts blends them BY RANK with the fused order, as it does for an endpoint's scores). */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LocalEmbedError, type BackendFactory, type LocalBackend } from './localBackend.js';
import type { EngineInit, LoadedInfo } from './localEngine.js';
import { modelFacts, modelProblem, sha256File, TOKENIZER_FILE } from './localFiles.js';
import { createOrtBackend } from './localRuntime.js';
import { TokenizerError, WordPiece } from './wordpiece.js';

export interface RerankParams { /** the longest (question, passage) pair, in tokens (the passage is cut, the question is not) */ maxTokens: number; /** pairs per model run */ batch: number }

/** One score per passage, in order, through one backend (pure given the backend). */
export async function scorePairs(backend: LocalBackend, tok: WordPiece, query: string, texts: string[], p: RerankParams): Promise<number[]> {
  if (!backend.runScores) throw new LocalEmbedError('run', 'this runtime cannot score pairs');
  const enc = texts.map((t) => tok.encodePair(query, t)); const order = enc.map((_, i) => i).sort((a, b) => enc[a]!.ids.length - enc[b]!.ids.length || a - b);
  const out = new Array<number>(texts.length); const size = Math.max(1, Math.floor(p.batch));
  for (let i = 0; i < order.length; i += size) {
    const idx = order.slice(i, i + size); const b = tok.padPairs(idx.map((k) => enc[k]!)); const r = await backend.runScores(b);
    if (r.data.length !== b.batch * r.width) throw new LocalEmbedError('run', 'the model returned a different number of values than the batch needs');
    if (r.width !== 1 && r.width !== 2) throw new LocalEmbedError('run', `the model gives ${r.width} numbers per pair; a reranker model gives one relevance logit per pair (or two, for a two-class head)`, 'use a cross-encoder exported with one output logit (for example ms-marco-MiniLM-L-12-v2)');
    idx.forEach((k, row) => { const v = r.width === 1 ? r.data[row]! : r.data[row * 2 + 1]! - r.data[row * 2]!; if (!Number.isFinite(v)) throw new LocalEmbedError('run', 'the model returned a score that is not a number'); out[k] = v; });
  }
  return out;
}

export class RerankEngine {
  private backend: LocalBackend | null = null; private loading: Promise<LoadedInfo> | null = null; private info: LoadedInfo | null = null;
  private readonly tokenizers = new Map<number, WordPiece>();
  constructor(private readonly init: EngineInit, private readonly factory?: BackendFactory) {}

  get loaded(): LoadedInfo | null { return this.info; }

  private tokenizer(maxTokens: number): WordPiece {
    let t = this.tokenizers.get(maxTokens); if (t) return t;
    try { t = WordPiece.fromFile(path.join(this.init.modelDir, TOKENIZER_FILE), { maxTokens }); if (!t.hasPair) throw new TokenizerError(`${TOKENIZER_FILE} has no pair template ([CLS] A [SEP] B [SEP]), which a cross-encoder reads`); }
    catch (e) { if (e instanceof TokenizerError) throw new LocalEmbedError('tokenizer-unsupported', e.message, `use a BERT style cross-encoder folder whose ${TOKENIZER_FILE} is a WordPiece tokenizer with a pair template`); throw e; }
    this.tokenizers.set(maxTokens, t); return t;
  }

  /** Check the files, create the session, hash the two files. Safe to call twice (the second call waits for the first). */
  load(): Promise<LoadedInfo> {
    if (this.info) return Promise.resolve(this.info);
    if (!this.loading) {
      this.loading = (async () => {
        const facts = modelFacts(this.init.modelDir, this.init.modelFile); const bad = modelProblem(facts); if (bad) throw bad;
        this.tokenizer(512);   // a tokenizer.json that cannot be used is found now, not at the first pair
        const t0 = Date.now(); const modelFile = facts.model.path;
        const factory = this.factory ?? (this.init.backendModule ? ((await import(pathToFileURL(this.init.backendModule).href)) as { default: BackendFactory }).default : createOrtBackend);
        const backend = await factory({ modelFile, threads: this.init.threads, ...(this.init.runtimeDir ? { runtimeDir: this.init.runtimeDir } : {}), cwd: this.init.cwd, ...(this.init.runtimeFrom ? { runtimeFrom: this.init.runtimeFrom } : {}) });
        if (!backend.runScores) { await backend.close(); throw new LocalEmbedError('load', 'the runtime cannot score pairs'); }
        const loadMs = Date.now() - t0; const h0 = Date.now(); const [modelSha256, tokenizerSha256] = [await sha256File(modelFile), await sha256File(facts.tokenizer.path)];
        this.backend = backend;
        return (this.info = { runtime: backend.runtime, modelFile: this.init.modelFile, modelBytes: facts.model.bytes ?? 0, modelSha256, tokenizerBytes: facts.tokenizer.bytes ?? 0, tokenizerSha256, loadMs, hashMs: Date.now() - h0, loadedAt: new Date().toISOString() });
      })();
      this.loading.catch(() => { this.loading = null; });   // a failed load can be tried again
    }
    return this.loading;
  }

  async score(query: string, texts: string[], p: RerankParams): Promise<number[]> { await this.load(); return scorePairs(this.backend!, this.tokenizer(p.maxTokens), query, texts, p); }

  /** Release the model. A load that is still running is waited for first, so its session is not left behind. */
  async close(): Promise<void> { const l = this.loading; if (l) { try { await l; } catch { /* a failed load has nothing to release */ } } const b = this.backend; this.backend = null; this.info = null; this.loading = null; if (b) await b.close(); }
}

/** The rerank engines of one thread (a worker, or the calling thread for the inline path): one per model file and settings, made when the first request names it. */
export class RerankEngines {
  private readonly engines = new Map<string, RerankEngine>();
  constructor(private readonly factory?: BackendFactory) {}
  for(init: EngineInit): RerankEngine {
    const key = JSON.stringify([init.modelDir, init.modelFile, init.threads, init.runtimeDir ?? '', init.runtimeFrom ?? '', init.backendModule ?? '']); let e = this.engines.get(key);
    if (!e) { e = new RerankEngine(init, this.factory); this.engines.set(key, e); } return e;
  }
  async closeAll(): Promise<void> { const all = [...this.engines.values()]; this.engines.clear(); for (const e of all) await e.close(); }
}
