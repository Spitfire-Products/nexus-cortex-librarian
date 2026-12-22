// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.0, the pair side of the built-in reranker: the WordPiece tokenizer reads the `pair` template of tokenizer.json (`[CLS] question [SEP] passage [SEP]`, token type ids 0 then 1; the question is kept whole, only
// the passage is cut, the closing [SEP] stays), and the engine scores pairs through the backend seam: one logit per pair in the order given, batches of at most 8, two logits as their difference, any other width refused.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalEmbedError } from '../../src/embed/localBackend.js';
import { RerankEngine, scorePairs } from '../../src/embed/rerankEngine.js';
import { MAX_QUESTION_TOKENS, TokenizerError, WordPiece } from '../../src/embed/wordpiece.js';
import { FakeBackend, fakeFactory, tokenizerJson, wordsOf, writeModelDir } from './fakeLocal.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
const tokFile = path.join(dir, 'wordpiece-tokenizer.subset.json');
const golden = JSON.parse(fs.readFileSync(path.join(dir, 'wordpiece-golden.json'), 'utf8')) as { cases: Array<{ id: string; text: string; ids: number[] }> };
const CLS = 101; const SEP = 102;

describe('encodePair on the subset vocabulary of the reference tokenizer', () => {
  const tok = WordPiece.fromFile(tokFile);
  it('reads the pair template: [CLS] question [SEP] passage [SEP], type ids 0 for the question and its [SEP], 1 for the rest', () => {
    expect(tok.hasPair).toBe(true);
    const e = tok.encodePair('How are the bolts?', 'To 24 Nm.');
    expect(e.ids).toEqual([101, 2129, 2024, 1996, 19947, 1029, 102, 2000, 2484, 13221, 1012, 102]);   // the ids the reference vocabulary gives these words
    expect(e.typeIds).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1]); expect(e).toMatchObject({ questionTokens: 5, passageTokens: 4, cut: false });
  });
  it('every pair of golden sentences is the golden ids of the two texts joined: encode(q) + encode(p) without its [CLS]', () => {
    const cases = golden.cases.filter((c) => c.ids.length > 2 && c.ids.length < 40).slice(0, 12); expect(cases.length).toBeGreaterThan(8);
    for (let i = 0; i + 1 < cases.length; i++) {
      const q = cases[i]!; const p = cases[i + 1]!; const e = tok.encodePair(q.text, p.text);
      expect(e.ids, `${q.id}+${p.id}`).toEqual([...q.ids, ...p.ids.slice(1)]); expect(e.typeIds).toEqual([...q.ids.map(() => 0), ...p.ids.slice(1).map(() => 1)]);
    }
  });
  it('cuts only the passage to fit maxTokens, keeps the question whole and the closing [SEP]', () => {
    const t = WordPiece.fromFile(tokFile, { maxTokens: 12 }); const e = t.encodePair('How are the bolts?', 'to 24 nm . '.repeat(20));
    expect(e.ids).toHaveLength(12); expect(e.ids.slice(0, 7)).toEqual([101, 2129, 2024, 1996, 19947, 1029, 102]); expect(e.ids[11]).toBe(SEP); expect(e.typeIds).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
    expect(e).toMatchObject({ questionTokens: 5, passageTokens: 4, cut: true });
  });
  it('a passage that fits exactly is not marked cut; an empty passage is [CLS] q [SEP] [SEP]', () => {
    const t = WordPiece.fromFile(tokFile, { maxTokens: 12 }); expect(t.encodePair('How are the bolts?', 'to 24 nm .').cut).toBe(false);
    expect(tok.encodePair('How are the bolts?', '').ids).toEqual([101, 2129, 2024, 1996, 19947, 1029, 102, 102]);
  });
  it('a question longer than the cap is cut so the passage keeps room; the cap is never more than leaves one token for the passage', () => {
    const long = 'how '.repeat(300); const e = tok.encodePair(long, 'to 24 nm .'); expect(e.questionTokens).toBe(MAX_QUESTION_TOKENS); expect(e.ids).toHaveLength(Math.min(512, 3 + MAX_QUESTION_TOKENS + 4));
    const t = WordPiece.fromFile(tokFile, { maxTokens: 16 }); const f = t.encodePair(long, 'to 24 nm .'); expect(f.ids).toHaveLength(16); expect(f.passageTokens).toBeGreaterThanOrEqual(1); expect(f.ids[15]).toBe(SEP);
  });
  it('a tokenizer.json without a pair template is refused for a pair with a sentence (single texts still work)', () => {
    const json = JSON.parse(JSON.stringify(tokenizerJson(['fire'], {}, false))); const t = new WordPiece(json);
    expect(t.hasPair).toBe(false); expect(() => t.encodePair('a', 'b')).toThrow(TokenizerError); expect(t.encode('fire')).toEqual([CLS, 1000, SEP]);
  });
  it('padPairs fills the token type ids of each row and pads with zeros', () => {
    const b = tok.padPairs([tok.encodePair('How are the bolts?', 'To 24 Nm.'), tok.encodePair('How?', 'to .')]);
    expect(b.batch).toBe(2); expect(b.length).toBe(12); expect(Array.from(b.typeIds.slice(0, 12), Number)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1]); expect(Array.from(b.typeIds.slice(12, 24), Number)).toEqual([0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0]);
    expect(Array.from(b.mask.slice(12, 24), Number)).toEqual([1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
  });
});

const WORDS = wordsOf('how often is the pin gauge calibrated every twelve months', 'fire drill route', 'payroll overtime approval');
const tk = (): WordPiece => new WordPiece(tokenizerJson(WORDS), { maxTokens: 64 });
describe('scorePairs through a stand-in backend', () => {
  const Q = 'how often is the pin gauge calibrated';
  const texts = ['payroll overtime approval', 'the pin gauge is calibrated every twelve months', 'fire drill route', 'how often is the pin gauge calibrated every twelve months'];
  it('gives one logit per passage, in the order the passages were given, and a passage that shares more of the question scores higher', async () => {
    const b = new FakeBackend(); const s = await scorePairs(b, tk(), Q, texts, { maxTokens: 64, batch: 8 });
    expect(s).toHaveLength(4); expect(s[3]!).toBeGreaterThan(s[1]!); expect(s[1]!).toBeGreaterThan(s[0]!); expect(s[0]!).toBe(s[2]!); expect(s.every(Number.isFinite)).toBe(true);
    const again = await scorePairs(new FakeBackend(), tk(), Q, [...texts].reverse(), { maxTokens: 64, batch: 8 }); expect(again).toEqual([...s].reverse());
  });
  it('runs batches of at most `batch` pairs, the shortest first (they pad little), and feeds the type ids of every row', async () => {
    const b = new FakeBackend(); const many = Array.from({ length: 20 }, (_, i) => (i % 2 ? 'fire drill route '.repeat(1 + (i % 5)) : 'the pin gauge calibrated'));
    await scorePairs(b, tk(), Q, many, { maxTokens: 64, batch: 8 }); expect(b.scoreRuns.map((r) => r.batch)).toEqual([8, 8, 4]); expect(b.scoreRuns[0]!.length).toBeLessThanOrEqual(b.scoreRuns[2]!.length);
    for (const run of b.scoreRuns) for (const row of run.types) { const firstOne = row.indexOf(1); expect(firstOne).toBeGreaterThan(1); expect(row.slice(0, firstOne).every((x) => x === 0)).toBe(true); expect(row.slice(firstOne).every((x) => x === 1)).toBe(true); }
  });
  it('a model with TWO logits per pair is scored by their difference (the order of the probability of "relevant")', async () => {
    const one = await scorePairs(new FakeBackend(), tk(), Q, texts, { maxTokens: 64, batch: 8 }); const two = await scorePairs(new FakeBackend({ scoreWidth: 2 }), tk(), Q, texts, { maxTokens: 64, batch: 8 });
    two.forEach((v, i) => expect(v).toBeCloseTo(one[i]!, 5));
  });
  it('any other width is refused with a sentence, a backend without runScores too, and a score that is not a number', async () => {
    await expect(scorePairs(new FakeBackend({ scoreWidth: 3 }), tk(), Q, texts, { maxTokens: 64, batch: 8 })).rejects.toThrow(/gives 3 numbers per pair/);
    const noScores = new FakeBackend(); (noScores as { runScores?: unknown }).runScores = undefined; await expect(scorePairs(noScores, tk(), Q, texts, { maxTokens: 64, batch: 8 })).rejects.toBeInstanceOf(LocalEmbedError);
    await expect(scorePairs(new FakeBackend({ score: () => Number.NaN }), tk(), Q, texts, { maxTokens: 64, batch: 8 })).rejects.toThrow(/not a number/);
    expect(await scorePairs(new FakeBackend(), tk(), Q, [], { maxTokens: 64, batch: 8 })).toEqual([]);
  });
});

describe('the rerank engine', () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rpair-')); let n = 0;
  const init = (pair = true) => ({ modelDir: writeModelDir(path.join(scratch, `m${++n}`), WORDS, {}, 'model.onnx', undefined, pair), modelFile: 'model.onnx', threads: 1, cwd: scratch });
  it('loads once (a session, the hashes of the two files), scores, and releases the session on close', async () => {
    const f = fakeFactory(); const e = new RerankEngine(init(), f); const info = await e.load(); expect(await e.load()).toBe(info); expect(f.made).toHaveLength(1);
    expect(info).toMatchObject({ runtime: 'fake-runtime@0.0.1', modelFile: 'model.onnx' }); expect(info.modelSha256).toMatch(/^[0-9a-f]{64}$/);
    const s = await e.score('how often is the pin gauge calibrated', ['the pin gauge is calibrated', 'fire drill route'], { maxTokens: 64, batch: 8 }); expect(s[0]!).toBeGreaterThan(s[1]!);
    await e.close(); expect(f.made[0]!.closes).toBe(1); expect(e.loaded).toBeNull();
  });
  it('a tokenizer.json without a pair template is a refusal at load, with the fix', async () => {
    const e = new RerankEngine(init(false), fakeFactory()); await expect(e.load()).rejects.toMatchObject({ kind: 'tokenizer-unsupported', fix: expect.stringMatching(/pair template/) });
  });
  it('a missing weights file or tokenizer is reported with what to copy', async () => {
    const i = init(); fs.rmSync(path.join(i.modelDir, 'model.onnx')); await expect(new RerankEngine(i, fakeFactory()).load()).rejects.toMatchObject({ kind: 'model-file', fix: expect.stringContaining('copy model.onnx') });
  });
});
