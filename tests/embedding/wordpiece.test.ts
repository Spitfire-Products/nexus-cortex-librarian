// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The WordPiece tokenizer of the built-in embedder against the ids the reference implementation (Python `tokenizers` 0.22.2) gave for 66 invented sentences and synthetic strings, plus the rules the reference
// teaches (truncation keeps the closing [SEP], accents, CJK, control characters, added tokens) and the refusals. The vocabulary is a subset of the BERT uncased one with the original ids (fixtures/).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TokenizerError, WordPiece } from '../../src/embed/wordpiece.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
const tokFile = path.join(dir, 'wordpiece-tokenizer.subset.json');
const golden = JSON.parse(fs.readFileSync(path.join(dir, 'wordpiece-golden.json'), 'utf8')) as { cases: Array<{ id: string; kind: string; text: string; ids: number[] }> };
const base = JSON.parse(fs.readFileSync(tokFile, 'utf8')) as Record<string, unknown>;
const CLS = 101; const SEP = 102; const UNK = 100;

describe('the golden ids of the reference tokenizer', () => {
  it('the fixture holds the 66 cases and nothing else of interest', () => {
    expect(golden.cases).toHaveLength(66); expect(new Set(golden.cases.map((c) => c.kind))).toEqual(new Set(['sentence', 'query-prefixed', 'nasty']));
    const blob = JSON.stringify(golden) + fs.readFileSync(tokFile, 'utf8'); expect(blob).not.toMatch(/\/home\/|\/Users\/|[a-z0-9._-]+@[a-z0-9-]+\.[a-z]{2,}/i);
  });
  it('every case gives the reference ids (the reference cuts at 512 tokens and keeps the closing [SEP])', () => {
    const tok = WordPiece.fromFile(tokFile); const bad: string[] = [];
    for (const c of golden.cases) if (JSON.stringify(tok.encode(c.text)) !== JSON.stringify(c.ids)) bad.push(c.id);
    expect(bad).toEqual([]);
  });
  it('the one long case (700 words) is cut to 512 ids ending with [SEP]; uncut it has 702 and its first 511 are the same', () => {
    const c = golden.cases.find((x) => x.id === 'n08')!; expect(c.ids).toHaveLength(512); expect(c.ids[511]).toBe(SEP);
    const full = WordPiece.fromFile(tokFile, { maxTokens: 4096 }).encode(c.text); expect(full).toHaveLength(702); expect(full[701]).toBe(SEP);
    expect(full.slice(0, 511)).toEqual(c.ids.slice(0, 511));
  });
});

describe('the rules', () => {
  const tok = WordPiece.fromFile(tokFile, { maxTokens: 4096 });
  const ids = (t: string): number[] => tok.encode(t);
  it('the empty string and blanks are [CLS] [SEP]', () => { expect(ids('')).toEqual([CLS, SEP]); expect(ids('   \t\n')).toEqual([CLS, SEP]); });
  it('accents are stripped and case is folded: Café = cafe, and the precomposed and combining forms agree', () => {
    expect(ids('Café')).toEqual(ids('cafe')); expect(ids('CAFÉ')).toEqual(ids('cafe')); expect(ids('e\u0301')).toEqual(ids('\u00e9')); expect(ids('é')).toEqual(ids('e'));
  });
  it('every CJK ideograph is a word of its own', () => { const a = ids('请按照'); expect(a).toHaveLength(5); expect(a).toEqual([CLS, ...ids('请').slice(1, -1), ...ids('按').slice(1, -1), ...ids('照').slice(1, -1), SEP]); });
  it('control, format and zero-width characters are dropped; white space of any kind is one separator', () => {
    expect(ids('a\u0001b')).toEqual(ids('ab')); expect(ids('a\u200bb')).toEqual(ids('ab')); expect(ids('a\ufeffb')).toEqual(ids('ab')); expect(ids('a\u00a0b')).toEqual(ids('a b')); expect(ids('a\t\n  b')).toEqual(ids('a b'));
  });
  it('punctuation is split off as tokens of its own', () => { expect(ids('a,b')).toEqual([...ids('a').slice(0, -1), ...ids(',').slice(1, -1), ...ids('b').slice(1)]); });
  it('the text of an added token is the token: [SEP] inside a text is id 102', () => { expect(ids('a [SEP] b')).toEqual([CLS, ...ids('a').slice(1, -1), SEP, ...ids('b').slice(1, -1), SEP]); });
  it('a word of more than 100 characters, and a word that cannot be matched, are the unknown token', () => { expect(ids('x'.repeat(101))).toEqual([CLS, UNK, SEP]); expect(ids('\u{1D55F}')).toEqual([CLS, UNK, SEP]); });
  it('a short cut keeps [SEP] at the end and counts [CLS] and [SEP] in the limit', () => {
    const t = WordPiece.fromFile(tokFile, { maxTokens: 6 }); const long = golden.cases.find((c) => c.id === 's01')!;
    const got = t.encode(long.text); expect(got).toHaveLength(6); expect(got[0]).toBe(CLS); expect(got[5]).toBe(SEP); expect(got.slice(1, 5)).toEqual(long.ids.slice(1, 5));
    expect(WordPiece.fromFile(tokFile, { maxTokens: 3 }).encode(long.text)).toHaveLength(3);
  });
  it('a batch is padded to the longest text with the pad id; the mask marks the real tokens and the type ids are zero', () => {
    const b = tok.batch(['a', 'a a a']); expect(b.batch).toBe(2); expect(b.length).toBe(5); expect(b.lengths).toEqual([3, 5]);
    expect(Array.from(b.mask.slice(0, 5))).toEqual([1n, 1n, 1n, 0n, 0n]); expect(Array.from(b.ids.slice(3, 5))).toEqual([0n, 0n]); expect(Array.from(b.typeIds).every((x) => x === 0n)).toBe(true);
    expect(Number(b.ids[0])).toBe(CLS); expect(Number(b.ids[2])).toBe(SEP);
  });
});

describe('what is refused', () => {
  const j = (patch: (x: Record<string, unknown>) => void): unknown => { const c = structuredClone(base); patch(c); return c; };
  it('a tokenizer that is not WordPiece with the BERT normalizer and pre-tokenizer is refused with a sentence', () => {
    expect(() => new WordPiece(j((x) => { (x['model'] as Record<string, unknown>)['type'] = 'BPE'; }))).toThrow(/describes a BPE tokenizer; only WordPiece/);
    expect(() => new WordPiece(j((x) => { (x['normalizer'] as Record<string, unknown>)['type'] = 'NFKC'; }))).toThrow(/NFKC normalizer; only BertNormalizer/);
    expect(() => new WordPiece(j((x) => { x['pre_tokenizer'] = null; }))).toThrow(/missing pre-tokenizer; only BertPreTokenizer/);
    expect(() => new WordPiece(j((x) => { x['post_processor'] = null; }))).toThrow(/no \[CLS\] \.\.\. \[SEP\] template/);
    expect(() => new WordPiece(null)).toThrow(TokenizerError);
  });
  it('a file that is not JSON is refused; a silly length is refused', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-wp-')); const f = path.join(tmp, 'tokenizer.json'); fs.writeFileSync(f, 'not json');
    try { expect(() => WordPiece.fromFile(f)).toThrow(/not readable JSON/); } finally { fs.unlinkSync(f); fs.rmdirSync(tmp); }
    expect(() => new WordPiece(base, { maxTokens: 2 })).toThrow(/at least 3/);
  });
});
