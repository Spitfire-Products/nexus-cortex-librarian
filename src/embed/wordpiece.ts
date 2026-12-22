// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** A WordPiece tokenizer for BERT-style embedding models, read from the model folder's own `tokenizer.json` (Hugging Face format): BertNormalizer + BertPreTokenizer + WordPiece + a `[CLS] A [SEP]` template.
 *  No dependency. It matches the reference implementation (the Rust `tokenizers` library, version 0.22) on every sentence tried and on all but a handful of code points added to Unicode after the reference's
 *  tables (they differ only for text that uses those characters). A `tokenizer.json` of another kind (a different normalizer, pre-tokenizer or model) is refused with a sentence, never guessed at.
 *  Rules worth knowing (each was checked against the reference):
 *   - control, format, private-use and surrogate characters are dropped, unassigned ones are kept (they become the unknown token), all white space becomes one space;
 *   - every CJK ideograph is a word of its own; accents are stripped when the text is lower-cased and the file says `strip_accents: null`;
 *   - the text is lower-cased one code point at a time (the reference has no word-final sigma rule; `String#toLowerCase` has one);
 *   - the added tokens of the file (`[CLS]`, `[SEP]`, `[UNK]`, `[PAD]`, `[MASK]`) are matched in the raw text, so the text `[SEP]` is the id of `[SEP]`;
 *   - a text longer than `maxTokens` is cut and keeps the closing `[SEP]` (some libraries drop it). */
import fs from 'node:fs';

const RE_WS = /\p{White_Space}/u;
const RE_PUNCT_UNI = /\p{P}/u;
const RE_CTRL = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/u;
const isAsciiPunct = (c: number): boolean => (c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126);
const isCJK = (c: number): boolean => (c >= 0x4E00 && c <= 0x9FFF) || (c >= 0x3400 && c <= 0x4DBF) || (c >= 0x20000 && c <= 0x2A6DF) || (c >= 0x2A700 && c <= 0x2B73F) || (c >= 0x2B740 && c <= 0x2B81F) || (c >= 0x2B820 && c <= 0x2CEAF) || (c >= 0xF900 && c <= 0xFAFF) || (c >= 0x2F800 && c <= 0x2FA1F);

/** A tokenizer.json that cannot be used (the message says why in one sentence). */
export class TokenizerError extends Error { constructor(message: string) { super(message); this.name = 'TokenizerError'; } }

interface TokenizerJson {
  model?: { type?: string; vocab?: Record<string, number>; unk_token?: string; continuing_subword_prefix?: string; max_input_chars_per_word?: number };
  normalizer?: { type?: string; clean_text?: boolean; handle_chinese_chars?: boolean; strip_accents?: boolean | null; lowercase?: boolean };
  pre_tokenizer?: { type?: string };
  post_processor?: { single?: Array<{ SpecialToken?: { id: string } }>; pair?: Array<{ SpecialToken?: { id: string; type_id?: number }; Sequence?: { id: string; type_id?: number } }>; special_tokens?: Record<string, { ids: number[] }> };
  added_tokens?: Array<{ id: number; content: string; normalized?: boolean }>;
}

/** One (question, passage) pair as the model reads it: `[CLS] question [SEP] passage [SEP]`, the token type ids (0 for the first part and its [SEP], 1 for the rest) beside it. */
export interface PairEncoding { ids: number[]; typeIds: number[]; /** tokens of the question as used (after the cap) and of the passage as used (after the cut) */ questionTokens: number; passageTokens: number; /** the passage was cut to fit */ cut: boolean }
/** A question longer than this many tokens is cut so that the passage always keeps a share of the room. */
export const MAX_QUESTION_TOKENS = 128;
type PairPart = { kind: 'special'; id: number; type: number } | { kind: 'seq'; which: 'A' | 'B'; type: number };

/** What a batch needs to go through the model: three int64 tensors of shape [batch, length] (padded to the longest text of the batch) and the real length of each text. */
export interface TokenBatch { ids: BigInt64Array; mask: BigInt64Array; typeIds: BigInt64Array; batch: number; length: number; lengths: number[] }

export class WordPiece {
  readonly maxTokens: number; readonly clsId: number; readonly sepId: number; readonly padId: number; readonly unkId: number; readonly vocabSize: number;
  private readonly cleanText: boolean; private readonly chinese: boolean; private readonly lower: boolean; private readonly strip: boolean;
  private readonly vocab: Map<string, number>; private readonly prefix: string; private readonly maxWordChars: number;
  private readonly added: Map<string, number>; private readonly addedRe: RegExp | null; private readonly pairTemplate: PairPart[] | null;

  constructor(json: unknown, o: { maxTokens?: number } = {}) {
    const j = json as TokenizerJson;
    if (!j || typeof j !== 'object') throw new TokenizerError('tokenizer.json is not a tokenizer description');
    if (j.model?.type !== 'WordPiece') throw new TokenizerError(`tokenizer.json describes a ${j.model?.type ?? 'unknown'} tokenizer; only WordPiece (BERT style) models are supported`);
    if (j.normalizer?.type !== 'BertNormalizer') throw new TokenizerError(`tokenizer.json has a ${j.normalizer?.type ?? 'missing'} normalizer; only BertNormalizer is supported`);
    if (j.pre_tokenizer?.type !== 'BertPreTokenizer') throw new TokenizerError(`tokenizer.json has a ${j.pre_tokenizer?.type ?? 'missing'} pre-tokenizer; only BertPreTokenizer is supported`);
    const n = j.normalizer; const m = j.model; if (!m.vocab || typeof m.vocab !== 'object' || typeof m.unk_token !== 'string') throw new TokenizerError('tokenizer.json has no vocabulary or no unknown token');
    this.cleanText = n.clean_text !== false; this.chinese = n.handle_chinese_chars !== false; this.lower = n.lowercase !== false;
    this.strip = n.strip_accents === null || n.strip_accents === undefined ? this.lower : !!n.strip_accents;   // null = follow the lower-casing, as the reference does
    this.vocab = new Map(Object.entries(m.vocab)); this.vocabSize = this.vocab.size;
    const unk = this.vocab.get(m.unk_token); if (unk === undefined) throw new TokenizerError('the unknown token of tokenizer.json is not in its vocabulary');
    this.unkId = unk; this.prefix = m.continuing_subword_prefix ?? '##'; this.maxWordChars = m.max_input_chars_per_word ?? 100;
    const single = j.post_processor?.single ?? []; const specials = single.filter((s) => s.SpecialToken).map((s) => s.SpecialToken!.id);
    const cls = specials[0]; const sep = specials[specials.length - 1];
    const clsId = cls === undefined ? undefined : j.post_processor?.special_tokens?.[cls]?.ids[0]; const sepId = sep === undefined ? undefined : j.post_processor?.special_tokens?.[sep]?.ids[0];
    if (clsId === undefined || sepId === undefined || specials.length < 2) throw new TokenizerError('tokenizer.json has no [CLS] ... [SEP] template');
    this.pairTemplate = WordPiece.readPairTemplate(j);
    this.clsId = clsId; this.sepId = sepId; this.padId = this.vocab.get('[PAD]') ?? 0;
    this.added = new Map((j.added_tokens ?? []).filter((t) => !t.normalized).map((t) => [t.content, t.id] as [string, number]));   // matched in the RAW text
    this.addedRe = this.added.size ? new RegExp('(' + [...this.added.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')') : null;
    const max = o.maxTokens ?? 512; if (!Number.isInteger(max) || max < 3) throw new TokenizerError('maxTokens must be a whole number of at least 3'); this.maxTokens = max;
  }

  /** The `pair` template of the file (`[CLS] A [SEP] B [SEP]` with the type id of each part), or null when the file has none or one this class does not know (a pair is then refused, never guessed). */
  private static readPairTemplate(j: TokenizerJson): PairPart[] | null {
    const t = j.post_processor?.pair; if (!Array.isArray(t) || t.length < 3) return null; const out: PairPart[] = []; let a = 0, b = 0;
    for (const e of t) {
      if (e.SpecialToken) { const id = j.post_processor?.special_tokens?.[e.SpecialToken.id]?.ids[0]; if (id === undefined) return null; out.push({ kind: 'special', id, type: e.SpecialToken.type_id ?? 0 }); }
      else if (e.Sequence && (e.Sequence.id === 'A' || e.Sequence.id === 'B')) { if (e.Sequence.id === 'A') a++; else b++; out.push({ kind: 'seq', which: e.Sequence.id, type: e.Sequence.type_id ?? 0 }); }
      else return null;
    }
    return a === 1 && b === 1 ? out : null;
  }

  /** Read and check a tokenizer.json file. */
  static fromFile(file: string, o: { maxTokens?: number } = {}): WordPiece {
    let json: unknown; try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new TokenizerError('tokenizer.json is not readable JSON'); }
    return new WordPiece(json, o);
  }

  private normalize(s: string): string {
    let out = '';
    for (const ch of s) {
      const cp = ch.codePointAt(0)!;
      if (this.cleanText) {
        if (cp === 0 || cp === 0xFFFD) continue;
        const isSpaceControl = ch === '\t' || ch === '\n' || ch === '\r';
        if (!isSpaceControl && RE_CTRL.test(ch)) continue;
        if (RE_WS.test(ch)) { out += ' '; continue; }
      }
      out += this.chinese && isCJK(cp) ? ` ${ch} ` : ch;
    }
    if (this.strip) out = out.normalize('NFD').replace(/\p{Mn}/gu, '');
    if (this.lower) { let o2 = ''; for (const ch of out) o2 += ch.toLowerCase(); out = o2; }
    return out;
  }

  private preTokenize(s: string): string[] {
    const words: string[] = []; let cur = '';
    for (const ch of s) {
      if (RE_WS.test(ch)) { if (cur) { words.push(cur); cur = ''; } continue; }
      const cp = ch.codePointAt(0)!;
      if (isAsciiPunct(cp) || RE_PUNCT_UNI.test(ch)) { if (cur) { words.push(cur); cur = ''; } words.push(ch); continue; }
      cur += ch;
    }
    if (cur) words.push(cur);
    return words;
  }

  private wordpiece(word: string): number[] {
    const chars = Array.from(word);
    if (chars.length > this.maxWordChars) return [this.unkId];
    const ids: number[] = []; let start = 0;
    while (start < chars.length) {
      let end = chars.length; let found: number | undefined;
      while (start < end) {
        let sub = chars.slice(start, end).join(''); if (start > 0) sub = this.prefix + sub;
        const id = this.vocab.get(sub); if (id !== undefined) { found = id; break; }
        end--;
      }
      if (found === undefined) return [this.unkId];
      ids.push(found); start = end;
    }
    return ids;
  }

  /** The ids of one text: [CLS] ... [SEP], at most `maxTokens` of them (the closing [SEP] is kept when the text is cut). An empty text is [CLS] [SEP]. */
  encode(text: string): number[] { return [this.clsId, ...this.body(text, this.maxTokens - 2), this.sepId]; }

  /** The ids of the text without the special tokens around it, at most `keep` of them. */
  private body(text: string, keep: number): number[] {
    const body: number[] = [];
    const segs = this.addedRe ? String(text).split(this.addedRe) : [String(text)];
    for (const seg of segs) {
      const a = this.added.get(seg); if (a !== undefined) { body.push(a); continue; }
      for (const w of this.preTokenize(this.normalize(seg))) { for (const id of this.wordpiece(w)) body.push(id); if (body.length > keep) break; }
      if (body.length > keep) break;
    }
    if (body.length > keep) body.length = keep;
    return body;
  }

  /** True when the file has a pair template (a cross-encoder reads `[CLS] question [SEP] passage [SEP]`). */
  get hasPair(): boolean { return this.pairTemplate !== null; }

  /** One (question, passage) pair, at most `maxTokens` ids in all. THE QUESTION IS KEPT WHOLE (up to MAX_QUESTION_TOKENS, and never more than leaves one token for the passage); ONLY THE PASSAGE IS CUT to fit, and the closing special token stays. */
  encodePair(question: string, passage: string): PairEncoding {
    const tpl = this.pairTemplate; if (!tpl) throw new TokenizerError('tokenizer.json has no pair template ([CLS] A [SEP] B [SEP]), which a cross-encoder reads');
    const fixed = tpl.filter((p) => p.kind === 'special').length; const room = Math.max(2, this.maxTokens - fixed);   // tokens left for the two texts
    const q = this.body(question, Math.max(1, Math.min(MAX_QUESTION_TOKENS, room - 1))); const full = this.body(passage, room - q.length + 1); const p = full.length > room - q.length ? full.slice(0, room - q.length) : full; const ids: number[] = []; const typeIds: number[] = [];
    for (const part of tpl) {
      if (part.kind === 'special') { ids.push(part.id); typeIds.push(part.type); continue; }
      for (const id of part.which === 'A' ? q : p) { ids.push(id); typeIds.push(part.type); }
    }
    return { ids, typeIds, questionTokens: q.length, passageTokens: p.length, cut: full.length > p.length };
  }

  /** Pad already encoded texts into one batch for the model. `types` (one array per text, as `encodePair` gives them) fills the token type ids; without it they are all 0, as for a single text. */
  pad(encoded: number[][], types?: number[][]): TokenBatch {
    const length = Math.max(...encoded.map((e) => e.length)); const batch = encoded.length;
    const ids = new BigInt64Array(batch * length); const mask = new BigInt64Array(batch * length); const typeIds = new BigInt64Array(batch * length);
    encoded.forEach((e, b) => { for (let i = 0; i < length; i++) { if (i < e.length) { ids[b * length + i] = BigInt(e[i]!); mask[b * length + i] = 1n; if (types) typeIds[b * length + i] = BigInt(types[b]![i] ?? 0); } else ids[b * length + i] = BigInt(this.padId); } });
    return { ids, mask, typeIds, batch, length, lengths: encoded.map((e) => e.length) };
  }

  /** Already encoded pairs padded into one batch (token type ids and all). */
  padPairs(pairs: PairEncoding[]): TokenBatch { return this.pad(pairs.map((p) => p.ids), pairs.map((p) => p.typeIds)); }

  /** A padded batch ready for the model. */
  batch(texts: string[]): TokenBatch { return this.pad(texts.map((t) => this.encode(t))); }
}
