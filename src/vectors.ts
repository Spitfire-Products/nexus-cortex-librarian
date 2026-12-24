// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The vector store of one library: `<store>/<library>/vectors.bin` + `vectors.meta.json`, a flat file scanned in full (no vector database; the scan is a few milliseconds up to tens of thousands of passages).
 *  A vector is keyed by a CONTENT key, sha1(file, heading, text), never by `Chunk.id` (`file#n` shifts when a heading is inserted above it), so an unchanged passage keeps its vector across edits elsewhere.
 *  vectors.bin: 16-byte header (magic `LBV1`, 1 byte int8 = 1 / float32 = 0, 3 zero bytes, the 8-byte build id that vectors.meta.json repeats) then `count * dim` values in key order: int8 (the L2-normalised
 *  component times 127, rounded) or little-endian float32. vectors.meta.json: { version, model, endpointHost, dim, quantize, count, keys[], prefixes, builtAt, buildId }.
 *  Both files are written atomically (temp file + rename), mode 0600, in a 0700 folder. The built-in embedder adds optional meta fields (provider, runtime, weights and tokenizer hashes, pooling, longest text, precision, and `adoptedFrom` after
 *  `index --verify-adopt`): see VectorMeta. A file pair that does not belong together (an interrupted write, a hand edit) reads as unusable, never as wrong results. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Chunk } from './chunk.js';
import type { CorpusConfig } from './config.js';
import { GEMINI_DOCUMENT_TASK, GEMINI_QUERY_TASK, type EmbeddingSettings } from './embed.js';
import { indexPath } from './store.js';

export const VECTORS_BIN = 'vectors.bin';
export const VECTORS_META = 'vectors.meta.json';
const MAGIC = 'LBV1'; const HEADER = 16;
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** 0.13.0: the task types of an index built with `provider: "gemini"`. */
export interface VectorTask { document: string; query: string }
/** The task types a settings block sends (undefined = none). */
export const taskOf = (s: EmbeddingSettings): VectorTask | undefined => (s.provider === 'gemini' ? { document: GEMINI_DOCUMENT_TASK, query: GEMINI_QUERY_TASK } : undefined);
/** What makes the vectors of the built-in embedder what they are: the runtime, the weights file and the tokenizer (by hash: another conversion of the same model gives different numbers), how the hidden states are pooled, the longest text, and the label of the precision. */
export interface EmbedderIdentity { runtime: string; modelFile: string; modelSha256: string; tokenizerSha256: string; pooling: 'cls' | 'mean'; maxTokens: number; precision?: string }
/** How an index built through an embedding service was taken over by the built-in embedder (`index --verify-adopt`): where the rows came from and what the check found. */
export interface AdoptedFrom { endpointHost: string; at: string; /** passages re-embedded for the check */ checked: number; /** of them, rows that were byte for byte the stored ones */ identical: number; /** the lowest cosine between a re-embedded row and its stored row */ minCosine: number }
/** vectors.meta.json. The fields after `buildId` are optional and only written by the built-in embedder (`provider: "local"`); a file without `provider` was built through an endpoint. Old readers ignore them. */
export interface VectorMeta {
  version: 1; model: string; endpointHost: string; dim: number; quantize: 'int8' | 'float32'; count: number; keys: string[]; prefixes: { query: string; document: string }; builtAt: string; buildId: string;
  /** 0.13.0, only with `provider: "gemini"`: the task types the passages were embedded with and the questions are meant to be embedded with. Absent = no task type was sent */ task?: VectorTask;
  provider?: 'openai-compatible' | 'local' | 'gemini'; runtime?: string; modelFile?: string; modelSha256?: string; tokenizerSha256?: string; pooling?: 'cls' | 'mean'; maxTokens?: number; precision?: string; adoptedFrom?: AdoptedFrom;
}

export const vectorDir = (storeDir: string, corpusId: string): string => path.dirname(indexPath(storeDir, corpusId));

/** sha1 over file, heading and text (separated by a NUL so that moving a character between the fields changes the key). */
export function chunkKey(file: string, heading: string, text: string): string { return crypto.createHash('sha1').update(file).update('\0').update(heading).update('\0').update(text).digest('hex'); }

/** The file part of a passage's key: its path relative to the library folder (or to the text copies of extracted documents), so moving the folder does not re-embed everything. */
export function keyFile(corpus: CorpusConfig, storeDir: string, file: string): string {
  const bases: Array<[string, string]> = [[path.join(vectorDir(storeDir, corpus.id), 'mirror'), 'mirror:'], ...(corpus.root ? [corpus.root] : []).concat(corpus.paths).map((r): [string, string] => [r, ''])];
  for (const [base, tag] of bases) { const rel = path.relative(base, file); if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return tag + rel.split(path.sep).join('/'); }
  return file;
}

const keysMemo = new WeakMap<Chunk[], string[]>();
/** The content key of every passage, in order (computed once per index array). */
export function chunkKeys(corpus: CorpusConfig, storeDir: string, chunks: Chunk[]): string[] {
  const got = keysMemo.get(chunks); if (got) return got;
  const keys = chunks.map((c) => chunkKey(keyFile(corpus, storeDir, c.file), c.heading, c.text)); keysMemo.set(chunks, keys); return keys;
}
/** What is sent to the endpoint for a passage: the document prefix, the heading trail, then the text. */
export const embedInput = (c: Chunk, documentPrefix: string): string => documentPrefix + (c.heading ? c.heading + '\n' : '') + c.text;
/** The same passage with its parts apart: what goes to the guard (they are joined afterwards). */
export const embedParts = (c: Chunk, documentPrefix: string): { prefix: string; heading: string; text: string } => ({ prefix: documentPrefix, heading: c.heading, text: c.text });

export interface VectorSet {
  meta: VectorMeta; dim: number; count: number; quantize: 'int8' | 'float32'; rowOf: Map<string, number>;
  /** the dot product of a normalised query with a stored row = its cosine similarity (int8: within about 0.01) */ dot(q: Float32Array, row: number): number;
  /** the stored bytes of a row (carried over unchanged when the vectors are rewritten) */ raw(row: number): Uint8Array;
}
export type VectorRead = { state: 'absent' } | { state: 'corrupt'; reason: string } | { state: 'ok'; set: VectorSet };

const memo = new Map<string, { sig: string; read: VectorRead }>();
export function forgetVectors(storeDir: string, corpusId: string): void { memo.delete(path.join(vectorDir(storeDir, corpusId), VECTORS_META)); }

export function readVectors(storeDir: string, corpusId: string): VectorRead {
  const dir = vectorDir(storeDir, corpusId); const mf = path.join(dir, VECTORS_META); const bf = path.join(dir, VECTORS_BIN);
  let ms: fs.Stats; let bs: fs.Stats;
  try { ms = fs.statSync(mf); } catch { memo.delete(mf); return { state: 'absent' }; }
  try { bs = fs.statSync(bf); } catch { return { state: 'corrupt', reason: 'vectors.meta.json exists but vectors.bin is missing' }; }
  // the 16-byte header (it holds the build id) is part of the signature: a pair rewritten within one timestamp tick, at the same size, by another process still reloads
  const sig = `${ms.mtimeMs}|${ms.ctimeMs}|${ms.size}|${bs.mtimeMs}|${bs.ctimeMs}|${bs.size}|${headerHex(bf)}`; const hit = memo.get(mf); if (hit && hit.sig === sig) return hit.read;
  const read = load(mf, bf); memo.set(mf, { sig, read }); return read;
}

function headerHex(file: string): string {
  try { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(HEADER); const n = fs.readSync(fd, b, 0, HEADER, 0); return b.toString('hex', 0, n); } finally { fs.closeSync(fd); } } catch { return ''; }
}

function load(mf: string, bf: string): VectorRead {
  const bad = (reason: string): VectorRead => ({ state: 'corrupt', reason });
  if (!LITTLE_ENDIAN) return bad('stored vectors are little-endian and this machine is not');
  let meta: VectorMeta; try { meta = JSON.parse(fs.readFileSync(mf, 'utf8')) as VectorMeta; } catch { return bad('vectors.meta.json is not readable JSON'); }
  if (!meta || meta.version !== 1 || typeof meta.model !== 'string' || !Number.isInteger(meta.dim) || meta.dim < 1 || (meta.quantize !== 'int8' && meta.quantize !== 'float32') || !Array.isArray(meta.keys) || meta.keys.length !== meta.count || typeof meta.buildId !== 'string' || !meta.prefixes) return bad('vectors.meta.json is not a version 1 vector file');
  let buf: Buffer; try { buf = fs.readFileSync(bf); } catch { return bad('vectors.bin is not readable'); }
  const bytes = meta.quantize === 'int8' ? 1 : 4;
  if (buf.length !== HEADER + meta.count * meta.dim * bytes) return bad('vectors.bin does not have the size vectors.meta.json describes');
  if (buf.toString('latin1', 0, 4) !== MAGIC || buf[4] !== (meta.quantize === 'int8' ? 1 : 0) || buf.subarray(8, 16).toString('hex') !== meta.buildId) return bad('vectors.bin and vectors.meta.json do not belong together (an interrupted write)');
  const ab = new ArrayBuffer(buf.length - HEADER); new Uint8Array(ab).set(buf.subarray(HEADER));
  const dim = meta.dim; const rowOf = new Map<string, number>(); meta.keys.forEach((k, i) => rowOf.set(k, i));
  const i8 = meta.quantize === 'int8' ? new Int8Array(ab) : null; const f32 = meta.quantize === 'float32' ? new Float32Array(ab) : null; const u8 = new Uint8Array(ab);
  const dot = (q: Float32Array, row: number): number => {
    const off = row * dim; let s = 0;
    if (i8) { for (let i = 0; i < dim; i++) s += q[i]! * i8[off + i]!; return s / 127; }
    for (let i = 0; i < dim; i++) s += q[i]! * f32![off + i]!; return s;
  };
  return { state: 'ok', set: { meta, dim, count: meta.count, quantize: meta.quantize, rowOf, dot, raw: (row) => u8.subarray(row * dim * bytes, (row + 1) * dim * bytes) } };
}

/** The component times 127, rounded, as stored (a normalised vector's components are in [-1, 1]). */
export function quantizeInt8(v: Float32Array): Uint8Array { const out = new Int8Array(v.length); for (let i = 0; i < v.length; i++) out[i] = Math.max(-127, Math.min(127, Math.round(v[i]! * 127))); return new Uint8Array(out.buffer); }
export function float32Bytes(v: Float32Array): Uint8Array { const out = new Uint8Array(v.length * 4); const dv = new DataView(out.buffer); for (let i = 0; i < v.length; i++) dv.setFloat32(i * 4, v[i]!, true); return out; }
/** The stored bytes of a new vector in the configured format. */
export const encodeRow = (v: Float32Array, quantize: 'int8' | 'float32'): Uint8Array => (quantize === 'int8' ? quantizeInt8(v) : float32Bytes(v));

export interface VectorRow { key: string; raw: Uint8Array }
export interface VectorInfo { model: string; endpointHost: string; dim: number; quantize: 'int8' | 'float32'; prefixes: { query: string; document: string }; /** 0.13.0: set by `provider: "gemini"` */ task?: VectorTask; /** the built-in embedder's identity (absent for an endpoint) */ embedder?: EmbedderIdentity; adoptedFrom?: AdoptedFrom }

/** Write the whole store: vectors.bin first, vectors.meta.json (the commit marker) second, each through a temp file and a rename. */
export function writeVectors(storeDir: string, corpusId: string, rows: VectorRow[], info: VectorInfo): VectorMeta {
  const dir = vectorDir(storeDir, corpusId); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const bytes = info.quantize === 'int8' ? 1 : 4; const rowBytes = info.dim * bytes; const buildId = crypto.randomBytes(8).toString('hex');
  const buf = Buffer.alloc(HEADER + rows.length * rowBytes); buf.write(MAGIC, 0, 'latin1'); buf[4] = info.quantize === 'int8' ? 1 : 0; Buffer.from(buildId, 'hex').copy(buf, 8);
  rows.forEach((r, i) => { if (r.raw.length !== rowBytes) throw new Error('vector row has the wrong length'); buf.set(r.raw, HEADER + i * rowBytes); });
  const e = info.embedder;
  const meta: VectorMeta = { version: 1, model: info.model, endpointHost: info.endpointHost, dim: info.dim, quantize: info.quantize, count: rows.length, keys: rows.map((r) => r.key), prefixes: info.prefixes, builtAt: new Date().toISOString(), buildId,
    ...(info.task ? { provider: 'gemini' as const, task: info.task } : {}),
    ...(e ? { provider: 'local' as const, runtime: e.runtime, modelFile: e.modelFile, modelSha256: e.modelSha256, tokenizerSha256: e.tokenizerSha256, pooling: e.pooling, maxTokens: e.maxTokens, ...(e.precision ? { precision: e.precision } : {}) } : {}), ...(info.adoptedFrom ? { adoptedFrom: info.adoptedFrom } : {}) };
  putFile(dir, VECTORS_BIN, buf); putFile(dir, VECTORS_META, JSON.stringify(meta)); forgetVectors(storeDir, corpusId);
  return meta;
}
function putFile(dir: string, name: string, data: Buffer | string): void {
  const file = path.join(dir, name); const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, data, { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

/** Rewrite ONLY vectors.meta.json: the rows (vectors.bin, and the build id both files carry) are untouched. Used to hand an index to another embedder that was shown to reproduce its rows (`index --verify-adopt`). Returns the new meta, or null when there is no readable pair. */
export function rewriteMeta(storeDir: string, corpusId: string, change: (m: VectorMeta) => VectorMeta): VectorMeta | null {
  const rd = readVectors(storeDir, corpusId); if (rd.state !== 'ok') return null;
  const next = change({ ...rd.set.meta }); if (next.buildId !== rd.set.meta.buildId || next.count !== rd.set.meta.count || next.dim !== rd.set.meta.dim || next.quantize !== rd.set.meta.quantize || next.keys.length !== rd.set.meta.keys.length) throw new Error('the meta rewrite may not change the rows');
  putFile(vectorDir(storeDir, corpusId), VECTORS_META, JSON.stringify(next)); forgetVectors(storeDir, corpusId);
  return next;
}

/** What the built-in embedder found on this machine, to compare with what the vectors recorded (the hashes are only known after the files were read). */
export interface FoundIdentity { runtime?: string; modelSha256?: string; tokenizerSha256?: string }
const name = (runtime: string): string => runtime.split('@')[0] ?? runtime;
const short = (h: string): string => h.slice(0, 12);
/** What differs between the embedder that made these vectors and the one the settings name (null = nothing recorded differs). Only what BOTH sides know is compared. */
export function localIdentityMismatch(meta: Pick<VectorMeta, 'pooling' | 'maxTokens' | 'precision' | 'modelSha256' | 'tokenizerSha256' | 'runtime'>, s: EmbeddingSettings, found?: FoundIdentity): string | null {
  const l = s.local; if (!l) return null;
  if (meta.pooling !== undefined && meta.pooling !== l.pooling) return `pooling changed (${meta.pooling} -> ${l.pooling})`;
  if (meta.maxTokens !== undefined && meta.maxTokens !== l.maxTokens) return `the longest text changed (${meta.maxTokens} -> ${l.maxTokens} tokens)`;
  if (meta.precision !== undefined && l.precision !== undefined && meta.precision !== l.precision) return `the precision label changed (${meta.precision} -> ${l.precision})`;
  if (found?.modelSha256 && meta.modelSha256 && found.modelSha256 !== meta.modelSha256) return `the model file changed (sha256 ${short(meta.modelSha256)} -> ${short(found.modelSha256)})`;
  if (found?.tokenizerSha256 && meta.tokenizerSha256 && found.tokenizerSha256 !== meta.tokenizerSha256) return `the tokenizer file changed (sha256 ${short(meta.tokenizerSha256)} -> ${short(found.tokenizerSha256)})`;
  if (found?.runtime && meta.runtime && name(found.runtime) !== name(meta.runtime)) return `the runtime changed (${name(meta.runtime)} -> ${name(found.runtime)})`;
  return null;
}
const providerOf = (m: VectorMeta): 'openai-compatible' | 'local' | 'gemini' => m.provider ?? 'openai-compatible';
const settingsProvider = (s: EmbeddingSettings): 'openai-compatible' | 'local' | 'gemini' => s.provider ?? 'openai-compatible';
/** Why the way the passages were embedded and the way questions would be embedded now do not match (null = they do). */
export function taskMismatch(meta: Pick<VectorMeta, 'task'>, s: EmbeddingSettings): string | null {
  const was = meta.task?.document; const now = taskOf(s);
  if (was === now?.document) return null;
  if (now) return `the passages were embedded ${was ? `as ${was}` : 'without a task type'} and provider "gemini" embeds questions as ${now.query}: the two do not match`;
  return `the passages were embedded as ${was} (provider "gemini") and these settings embed questions without a task type: the two do not match`;
}

/** Why stored vectors cannot answer for these settings (null = they can). Model, dimension and document prefix change what a vector means; the host is part of it so that a configuration file cannot redirect questions to another server until `index` has been run for it.
 *  With the built-in embedder the vectors must also have been made by it (never rows of another embedder, even of the same model name) and, where both sides recorded them, with the same pooling, text length and
 *  precision label; `found` (the hashes of the files the embedder loaded) adds the weights, the tokenizer and the runtime. */
export function vectorCompat(meta: VectorMeta, s: EmbeddingSettings, found?: FoundIdentity): string | null {
  if (meta.model !== s.model) return `the model changed (${meta.model} -> ${s.model})`;
  if (s.dimensions && meta.dim !== s.dimensions) return `the dimension changed (${meta.dim} -> ${s.dimensions})`;
  if ((meta.prefixes?.document ?? '') !== s.documentPrefix) return 'the document prefix changed';
  const was = providerOf(meta); const now = settingsProvider(s);
  if (now === 'local' && was !== 'local') return `these vectors were built through an embedding service (${meta.endpointHost}), not by the built-in embedder`;
  if (now !== 'local' && was === 'local') return 'these vectors were built by the built-in embedder, and the settings now name an endpoint';
  if (now === 'local') { const m = localIdentityMismatch(meta, s, found); if (m) return m; }
  else { const m = taskMismatch(meta, s); if (m) return m; }
  if (meta.endpointHost !== s.host) return `the endpoint changed (${meta.endpointHost} -> ${s.host})`;
  return null;
}
/** Can `index` carry these vectors over? Same as vectorCompat without the host (running `index` is what confirms a new host) and with the same storage format; never across embedders (a service and the built-in one, or two different weights files). */
export function vectorReusable(meta: VectorMeta, s: EmbeddingSettings, found?: FoundIdentity): boolean {
  return meta.model === s.model && (!s.dimensions || meta.dim === s.dimensions) && (meta.prefixes?.document ?? '') === s.documentPrefix && meta.quantize === s.quantize && meta.task?.document === taskOf(s)?.document
    && providerOf(meta) === settingsProvider(s) && (settingsProvider(s) !== 'local' || localIdentityMismatch(meta, s, found) === null);
}

export interface Alignment { /** vector row of each passage, -1 = none yet */ rows: Int32Array; embedded: number; total: number }
const alignMemo = new WeakMap<Chunk[], WeakMap<VectorSet, Alignment>>();
/** Which passages of the current index have a stored vector (computed once per index array and vector file). */
export function alignChunks(set: VectorSet, corpus: CorpusConfig, storeDir: string, chunks: Chunk[]): Alignment {
  const per = alignMemo.get(chunks) ?? alignMemo.set(chunks, new WeakMap()).get(chunks)!; const got = per.get(set); if (got) return got;
  const keys = chunkKeys(corpus, storeDir, chunks); const rows = new Int32Array(chunks.length); let embedded = 0;
  for (let i = 0; i < keys.length; i++) { const r = set.rowOf.get(keys[i]!); rows[i] = r === undefined ? -1 : r; if (r !== undefined) embedded++; }
  const al = { rows, embedded, total: chunks.length }; per.set(set, al); return al;
}

/** The `k` best passages by cosine similarity, best first, each at least `min`. Ties keep index order. */
export function topK(set: VectorSet, q: Float32Array, al: Alignment, k: number, min: number, allow?: (index: number) => boolean): Array<{ index: number; score: number }> {
  const best: Array<{ index: number; score: number }> = [];
  for (let i = 0; i < al.rows.length; i++) {
    const r = al.rows[i]!; if (r < 0) continue;
    if (allow && !allow(i)) continue;
    const score = set.dot(q, r); if (score < min) continue;
    if (best.length >= k && score <= best[best.length - 1]!.score) continue;
    let j = best.length; while (j > 0 && best[j - 1]!.score < score) j--; best.splice(j, 0, { index: i, score }); if (best.length > k) best.pop();
  }
  return best;
}
