// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A tiny deterministic stand-in for the neural network runtime, through the SAME seam the real one uses (LocalBackend): no ONNX file, no native code. It returns "hidden states" of 16 numbers per token, so the
// real tokenizer, padding, pooling, normalisation, int8 rule, batching, queue and worker run for real around it. A token's state depends on its id only, except position 0 (the [CLS] slot), which is the mean
// of the whole text's token states (a stand-in for attention): so a first-token vector depends on the text, and padding never changes it.
import fs from 'node:fs';
import path from 'node:path';
import type { BackendFactory, BackendInput, BackendOutput, BackendScores, LocalBackend } from '../../src/embed/localBackend.js';

export const FAKE_DIM = 16;
const fnv = (n: number, k: number): number => { let h = 0x811c9dc5 ^ n; h = Math.imul(h ^ k, 0x01000193) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; return h >>> 0; };
export const tokenState = (id: number): number[] => Array.from({ length: FAKE_DIM }, (_, d) => (fnv(id, d) / 0xffffffff) * 2 - 1);

export interface FakeOptions { /** block the thread for this long on every run (a real run does) */ busyMs?: number; runtime?: string; /** throw on the n-th run (1-based) */ failOnRun?: number;
  /** the reranker stand-in: numbers per pair (1 = one logit, 2 = a two-class head, anything else is a model the package refuses) */ scoreWidth?: number; /** the logit of one pair from the ids of the question and of the passage (default: the share of the question's distinct tokens the passage has, spread over -2 to 2) */ score?: (q: number[], p: number[]) => number; /** throw on the n-th scoring run (1-based) */ failOnScoreRun?: number }
export class FakeBackend implements LocalBackend {
  runs: Array<{ batch: number; length: number }> = []; scoreRuns: Array<{ batch: number; length: number; types: number[][] }> = []; closed = false; closes = 0; runtime: string;
  /** the reranker stand-in: [batch, width] logits from the two segments of each pair (token type ids 0 and 1) */
  async runScores(input: BackendInput): Promise<BackendScores> {
    const { batch: B, length: L } = input; const types: number[][] = [];
    this.scoreRuns.push({ batch: B, length: L, types });
    if (this.o.failOnScoreRun && this.scoreRuns.length === this.o.failOnScoreRun) throw new Error('the fake runtime failed on purpose');
    if (this.o.busyMs) { const t = Date.now(); while (Date.now() - t < this.o.busyMs) { /* a real run blocks its thread like this */ } }
    const width = this.o.scoreWidth ?? 1; const data = new Float32Array(B * width);
    for (let b = 0; b < B; b++) {
      const q: number[] = []; const p: number[] = []; const row: number[] = [];
      for (let t = 0; t < L; t++) { if (input.mask[b * L + t] !== 1n) continue; const id = Number(input.ids[b * L + t]); const ty = Number(input.typeIds[b * L + t]); row.push(ty); if (id === 101 || id === 102) continue; (ty === 0 ? q : p).push(id); }
      types.push(row); const qs = new Set(q); const ps = new Set(p); let hit = 0; for (const x of qs) if (ps.has(x)) hit++;
      const v = this.o.score ? this.o.score(q, p) : qs.size ? (hit / qs.size) * 4 - 2 : 0;
      if (width === 1) data[b] = v; else { data[b * width] = -v / 2; data[b * width + 1] = v / 2; for (let k = 2; k < width; k++) data[b * width + k] = 0; }
    }
    return { data, width };
  }
  constructor(private readonly o: FakeOptions = {}) { this.runtime = o.runtime ?? 'fake-runtime@0.0.1'; }
  async run(input: BackendInput): Promise<BackendOutput> {
    this.runs.push({ batch: input.batch, length: input.length });
    if (this.o.failOnRun && this.runs.length === this.o.failOnRun) throw new Error('the fake runtime failed on purpose');
    if (this.o.busyMs) { const t = Date.now(); while (Date.now() - t < this.o.busyMs) { /* a real run blocks its thread like this */ } }
    const { batch: B, length: L } = input; const data = new Float32Array(B * L * FAKE_DIM);
    for (let b = 0; b < B; b++) {
      const mean = new Array<number>(FAKE_DIM).fill(0); let n = 0;
      for (let t = 0; t < L; t++) if (input.mask[b * L + t] === 1n) { const s = tokenState(Number(input.ids[b * L + t])); for (let d = 0; d < FAKE_DIM; d++) mean[d]! += s[d]!; n++; }
      for (let t = 0; t < L; t++) {
        const s = t === 0 ? mean.map((x) => x / Math.max(1, n)) : tokenState(Number(input.ids[b * L + t]));
        for (let d = 0; d < FAKE_DIM; d++) data[(b * L + t) * FAKE_DIM + d] = s[d]!;
      }
    }
    return { data, dim: FAKE_DIM };
  }
  close(): void { this.closed = true; this.closes++; }
}
export const fakeFactory = (o: FakeOptions = {}): BackendFactory & { made: FakeBackend[] } => { const made: FakeBackend[] = []; const f = Object.assign(async () => { const b = new FakeBackend(o); made.push(b); return b as LocalBackend; }, { made }); return f; };

/** A tokenizer.json for the test words: BERT uncased rules, a vocabulary of exactly these words (a synonym shares the id of its target, so a paraphrase lands on the same vector). */
export function tokenizerJson(words: string[], synonyms: Record<string, string> = {}, pair = true): unknown {
  const vocab: Record<string, number> = { '[PAD]': 0, '[UNK]': 100, '[CLS]': 101, '[SEP]': 102, '[MASK]': 103 }; let next = 1000;
  for (const w of words) if (!(w in vocab)) vocab[w] = next++;
  for (const [s, t] of Object.entries(synonyms)) vocab[s] = vocab[t] ?? (vocab[t] = next++);
  const sp = (c: string, id: number): unknown => ({ id, content: c, single_word: false, lstrip: false, rstrip: false, normalized: false, special: true });
  return { version: '1.0', truncation: null, padding: null, added_tokens: [sp('[PAD]', 0), sp('[UNK]', 100), sp('[CLS]', 101), sp('[SEP]', 102), sp('[MASK]', 103)],
    normalizer: { type: 'BertNormalizer', clean_text: true, handle_chinese_chars: true, strip_accents: null, lowercase: true }, pre_tokenizer: { type: 'BertPreTokenizer' },
    post_processor: { type: 'TemplateProcessing', single: [{ SpecialToken: { id: '[CLS]', type_id: 0 } }, { Sequence: { id: 'A', type_id: 0 } }, { SpecialToken: { id: '[SEP]', type_id: 0 } }], pair: pair ? [{ SpecialToken: { id: '[CLS]', type_id: 0 } }, { Sequence: { id: 'A', type_id: 0 } }, { SpecialToken: { id: '[SEP]', type_id: 0 } }, { Sequence: { id: 'B', type_id: 1 } }, { SpecialToken: { id: '[SEP]', type_id: 1 } }] : [], special_tokens: { '[CLS]': { id: '[CLS]', ids: [101], tokens: ['[CLS]'] }, '[SEP]': { id: '[SEP]', ids: [102], tokens: ['[SEP]'] } } },
    decoder: null, model: { type: 'WordPiece', unk_token: '[UNK]', continuing_subword_prefix: '##', max_input_chars_per_word: 100, vocab } };
}
/** The words of some texts, lower-cased (what the tokenizer will see). */
export const wordsOf = (...texts: string[]): string[] => [...new Set(texts.flatMap((t) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []))];

/** Write a model folder the engine accepts: tokenizer.json and a small dummy weights file (the fake runtime never reads it). Returns the folder. */
export function writeModelDir(dir: string, words: string[], synonyms: Record<string, string> = {}, file = 'model.onnx', weights = 'not a real model: the fake runtime ignores it', pair = true): string {
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'tokenizer.json'), JSON.stringify(tokenizerJson(words, synonyms, pair))); fs.writeFileSync(path.join(dir, file), weights); return dir;
}

/** A stand-in `onnxruntime-node` package under <root>/node_modules: the API surface the adapter uses, deterministic 4-number hidden states; it records its calls in globalThis.__ortStub. */
export function writeOrtStub(root: string, version = '1.31.1', input = ['input_ids', 'attention_mask', 'token_type_ids']): string {
    const d = path.join(root, 'node_modules', 'onnxruntime-node'); fs.mkdirSync(path.join(d, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'onnxruntime-node', version, main: 'dist/index.js' }));
    fs.writeFileSync(path.join(d, 'dist', 'index.js'), `
      class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
      const seen = (globalThis.__ortStub = { created: [], runs: [] });
      module.exports = { Tensor, InferenceSession: { create: async (file, opts) => { seen.created.push({ file, opts });
        return { inputNames: ${JSON.stringify(input)}, outputNames: ['last_hidden_state'], release: async () => { seen.released = true; },
          run: async (feeds) => { seen.runs.push(Object.keys(feeds)); const B = feeds.input_ids.dims[0], L = feeds.input_ids.dims[1], D = 4; const data = new Float32Array(B * L * D);
            for (let b = 0; b < B; b++) for (let k = 0; k < D; k++) { let sum = 0; for (let t = 0; t < L; t++) if (feeds.attention_mask === undefined || feeds.attention_mask.data[b * L + t] === 1n) sum += (Number(feeds.input_ids.data[b * L + t]) * (k + 3)) % 17;
              for (let t = 0; t < L; t++) data[(b * L + t) * D + k] = t === 0 ? sum / 17 + k : (Number(feeds.input_ids.data[b * L + t]) * (k + 3)) % 17 / 17 + k; }
            return { last_hidden_state: { data, dims: [B, L, D] } }; } }; } } };`);
    return d;
}
