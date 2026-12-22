// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Corpora configuration: ~/.cortex/corpora.json (user) < <project>/.cortex/corpora.json (project) < $LIBRARIAN_CONFIG (explicit). Later files win by corpus id.
 *  The package also carries a BUILT-IN corpus, `cortex-docs` (the nexus-cortex user documentation, built into <package>/corpus/cortex-docs by scripts/build-cortex-docs.mjs):
 *  it is present whenever that directory exists, unless a user corpus has the same id (the user's wins) or a config file says `"builtin": false`. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { restrictConfig } from './allow.js';
import { LibrarianError } from './errors.js';
import type { SgrepHint } from './sgrep.js';
import { cleanExtractSettings, type ExtractSettings } from './extractFormats.js';
import { cleanMetadataBlock, mergeMetadataBlocks } from './metaConfig.js';
import { cleanPdfCopyBlock, mergePdfCopyBlocks, type PdfCopyConfig } from './pdfCopyConfig.js';
import { cleanGraphBlock, mergeGraphBlocks } from './graphConfig.js';
import { cleanVisionBlock, mergeVisionBlocks, type VisionConfig } from './pageReadConfig.js';
import type { MetadataConfig } from './metaTypes.js';

export interface CorpusConfig { /** 0.13.3: the one rerank setting a library may say for itself (the rest of a `rerank` block is top level only) */ rerank?: { documentSlots?: number | 'half' }; id: string; /** true = in scope from EVERY directory (a company-wide library such as SOPs); default = only from inside `root` */ everywhere?: boolean; title?: string; paths: string[]; extensions?: string[]; exclude?: string[]; semantic?: boolean | SemanticConfig; /** per-library override of the neural embeddings (merged over the top-level `embedding` block); `false` = not for this library */ embedding?: EmbeddingConfig | false; /** semantic-only hits (no lexical match) must score at least this (default 0.50) */ semanticOnlyMin?: number; /** light stemming (plural / -ing / -ed) on plain words; default off */ stem?: boolean; /** weight of the lexical leg in the fusion for THIS corpus (default 2; situational prose corpora do better at 1) */ lexWeight?: number; /** score multipliers: first matching regex on the file's basename wins (e.g. demote session-resume-*, favour feedback-*) */ weights?: Array<{ match: string; w: number }>; /** a file whose first 1500 chars match is multiplied by w (retired / superseded checkpoints) */ demoteHeader?: { pattern: string; w: number }; /** floor for the semantic leg (sgrep's absolute semantic score; default 0.30 — calibrate per corpus with `nexus-librarian eval`) */ semanticMin?: number; /** keyword coverage floor: matched terms must carry this share of the question's rarity mass (default 0.5; a short-document SOP corpus wants 0.35) */ minMass?: number; /** 0.13.1: how many passages the word leg proposes to the fusion, 1 to 200 (default 12; LIBRARIAN_LEX_DEPTH wins). Over the top-level `wordDepth` */ wordDepth?: number; /** 0.13.1: how many passages of the fused order this library hands on (to the per-document rules, the reranker's window and the result), 1 to 200; a larger `k` of a caller still gets `k`. Unset = as before. Over the top-level `fusedDepth` */ fusedDepth?: number; /** SET UP by `addCorpus` (setup.ts): the absolute directory this corpus was made from. A corpus with a root is searched by default only from inside that directory (and is walked by the safe scanner in scan.ts); a corpus without one (a hand-written entry) behaves exactly as before. */ root?: string; /** ISO timestamp of when `addCorpus` registered it */ addedAt?: string; /** set only on the built-in corpus: `list` marks it, and indexing keys on indexKey (not file mtimes) */ builtin?: boolean; /** content key of the corpus: when it changes the stored index is discarded and rebuilt (the built-in corpus uses its MANIFEST hash — mtimes inside node_modules are not reliable) */ indexKey?: string; /** document extraction (docx, xlsx, pdf, csv): which formats are on and the per-file limits; see extractFormats.ts. Absent = every listed format on, default limits. */ extract?: ExtractSettings; /** true = no document bytes, page images or extracted text may leave the machine (a flag read in 0.2.0; the OCR / vision tiers that would honour it arrive later) */ sensitive?: boolean; /** accepted and ignored in this version (OCR arrives in a later release) */ ocr?: unknown; /** reading the scanned pages of PDF files through a vision model (README: "Reading scanned pages (optional)"), over the top-level `vision` block field by field; `false` = none for this library. Off unless `enabled` is true. */ vision?: VisionConfig | false; /** per-document metadata for THIS library, over the top-level `metadata` block field by field; `false` = none for this library (README: "Document metadata") */ metadata?: MetadataConfig | false; /** PDF copies of the Word files of THIS library (README: "PDF copies of Word files (page citations)"), over the top-level `pdfCopy` block field by field; `false` = none for this library */ pdfCopy?: PdfCopyConfig | false; /** per-library override of the optional entity graph (README: "Optional entity graph (rules)"), over the top-level `graph` block key by key; `false` = no graph for this library */ graph?: GraphConfig | false; }
export interface AnswerConfig { provider?: 'extractive' | 'openai-compatible'; baseUrl?: string; model?: string; apiKeyEnv?: string; maxContextChars?: number;
  /** 0.13.0: how many passages an answer (`ask`) is made from, 1 to 20. Unset = as before: what the caller asked for (`-k` / `k`), else 6. A caller's own `k` always wins */ passages?: number;
  /** 0.13.0: the most characters of EACH passage the answer model is sent, 100 or more. Unset = no cut */ maxPassageChars?: number;
  /** 0.11.1: sent only when set (0.11.0 always sent 0.1, which some current models refuse with HTTP 400); a number from 0 to 2 */ temperature?: number;
  /** 0.11.1: extra fields of the request body, for a model that wants one (`{ "reasoning_effort": "none" }`, `{ "max_completion_tokens": 700 }`): at most 8, names of lower-case letters and `_`, values text, number or true/false; never `model`, `messages`, `stream` or `tools` */ params?: Record<string, string | number | boolean>; }
/** Which semantic leg a search uses when an `embedding` block applies: auto = neural when its vectors match and the endpoint answers in time, else sgrep when the binary exists, else words only; sgrep | embedding = that leg alone; both = the two legs fused. */
export type SemanticEngine = 'auto' | 'sgrep' | 'embedding' | 'both';
/** `sgrepPath`: the sgrep binary to use for this library (in a library's own `semantic` block) or for all of them (top level); tried before `$SGREP` and the usual places, a relative path is taken from the folder of the configuration file, `~/` is the home directory.
 *  `sgrepFrom` is set by the package, never read from a file: whether the path came from the configuration or from `createLibrarian({ sgrepPath })`. */
export interface SemanticConfig { engine?: SemanticEngine; sgrepPath?: string; sgrepFrom?: 'option' | 'config'; }
/** Optional neural embeddings from any OpenAI-compatible `/v1/embeddings` endpoint (a local server or a hosted one). `apiKeyEnv` is the NAME of an environment variable: the key itself is never in a configuration file. Defaults: batch 32, timeoutMs 4000 for a query / 30000 for an indexing batch, quantize 'int8', semanticMin 0.30 (calibrate per model with `nexus-librarian eval`). */
export interface EmbeddingConfig {
  /** `openai-compatible` (default) = an HTTP endpoint; `local` = the embedder that runs inside this process (README: "A built-in embedder (no service)"); `gemini` (0.13.0) = Google's own embedding API, which carries a task type: passages are embedded as RETRIEVAL_DOCUMENT with the document's title, questions as RETRIEVAL_QUERY (README: "Gemini task types") */ provider?: 'openai-compatible' | 'local' | 'gemini'; baseUrl?: string; model?: string; apiKeyEnv?: string; dimensions?: number; queryPrefix?: string; documentPrefix?: string; batch?: number; timeoutMs?: number; quantize?: 'int8' | 'float32'; semanticMin?: number;
  /** provider `local` only: the folder holding the model file and tokenizer.json (required): absolute, or, in a configuration file, relative to that file's folder (0.12.1; `~/` is the home directory) */ modelDir?: string; /** the weights file inside modelDir (default model_optimized.onnx) */ modelFile?: string; /** an absolute folder whose node_modules holds onnxruntime-node */ runtimeDir?: string;
  /** CPU threads of the model run (default 2) */ threads?: number; /** the longest text, in tokens, 8 to 512 (default 512) */ maxTokens?: number; /** `cls` (default) or `mean` */ pooling?: 'cls' | 'mean'; /** a label for the weights, recorded in the vector file */ precision?: string;
  /** 0.13.0, endpoints only: how long ONE `index` run of a library may wait in all for a rate limit (HTTP 429, or 503 with a time to come back) before it stops, in ms (default 600000; 0 = do not wait). What was embedded is kept and a re-run continues */ rateLimitWaitMs?: number;
  /** 0.12.0, any provider: how many passages the neural leg takes as candidates for the fusion, 1 to 200 (default 24). The best `depth` by similarity are candidates; the list a search returns is admitted as in 0.11.1 (a word match, or a neural score at `semanticMin` or above), and the candidates under `semanticMin` are offered to a reranker only */ depth?: number;
  /** 0.12.0, any provider: when the word leg finds nothing for a question and the neural leg answered, the words are searched once more with this share (0 to 1, default 0.2) of the question's rarity mass required instead of the library's own floor (`minMass`, default 0.5); a passage only that pass finds is offered to a reranker, never to the list */ wordsFloor?: number;
}
/** Optional reranking of the fused top passages by a reranker model at a `cohere-compatible` (`POST {baseUrl}/rerank` with `{ model, query, documents, top_n }`) or `tei` (`{ query, texts }`) endpoint. `apiKeyEnv` is the NAME of an environment variable: the key itself is never in a configuration file. `private` (default true): the endpoint host must be this machine or a private network; `false` lets a library that is not `sensitive` use an https endpoint elsewhere. Defaults: topN 24, blend 0.5, maxChars 2000, timeoutMs 6000 (provider `local`: topN 12, timeoutMs 2500). Top level only.
 *  0.13.1: `workers-ai` (`POST {baseUrl}/{model}` with `{ query, contexts: [{ text }] }`; README: "A reranker with the Workers AI request shape"). */
export interface RerankConfig { provider?: 'cohere-compatible' | 'tei' | 'local' | 'workers-ai'; baseUrl?: string; model?: string; apiKeyEnv?: string; topN?: number; blend?: number; maxChars?: number; timeoutMs?: number; private?: boolean;
  /** 0.12.0, provider `local` only (the cross-encoder that runs inside this process; `model` is then required, a name recorded in the reports): the folder holding the weights file and tokenizer.json (required): absolute, or, in a configuration file, relative to that file's folder (0.12.1; `~/` is the home directory) */ modelDir?: string; /** the weights file inside modelDir (default model_int8.onnx) */ modelFile?: string; /** an absolute folder whose node_modules holds onnxruntime-node (else the same lookup as the embedder's) */ runtimeDir?: string;
  /** CPU threads of the model run (default 2) */ threads?: number; /** the longest (question, passage) pair, in tokens, 16 to 512 (default 256); the passage is cut, the question is not */ maxTokens?: number;
  /** 0.13.1, provider `workers-ai`: the account in the default address (needed unless `baseUrl` is given), or */ accountId?: string; /** the NAME of an environment variable that holds it */ accountIdEnv?: string;
  /** 0.13.1, any provider: what `blend` mixes. `rank` (default) = the position in the fused order with the position in the reranker's; `similarity` = the passage's meaning similarity from the neural leg (0 when it has none) with the reranker's score, both as they come */ blendBy?: 'rank' | 'similarity';
  /** 0.13.1, any provider: how many of the first passages of the fused order are always in the result (default 3, never more than half of `k`; 0 = none), 0 to 20 */ keepFused?: number;
  /** 0.13.3, any provider, used only by a search that asks for one result per document (`perDocument` / `dedupe`): how many of the first documents are sure of a passage in the reranker's window (their best one), 0 to `topN`, or `"half"` (half of `topN`, rounded down); default 4, never more than half of `topN`; 0 = the best `topN` passages of the fused order. A library may set its own (`CorpusConfig.rerank`) */ documentSlots?: number | 'half'; }
/** One pattern of the `graph` block: things the text names by a regular expression (a document number, a part number ...). `regex` is JavaScript syntax; with a capture group the first group is the name, else the whole match. `flags`: some of i, m, s, u. Refused patterns are reported by `doctor`; see graphRegex.ts for the guards. */
export interface GraphPatternConfig { kind?: string; regex?: string; flags?: string }
/** Optional entity graph made by RULES from the passages of a library at `index` / `refresh` time (no model, no network). `mode` is `rules` (the only one). `patterns`: your own identifier patterns, added to the built-in ones (standards numbers, document numbers, labelled part numbers); `defaultPatterns: false` leaves the built-in ones out. `kinds`: keep only these kinds of entity. `topics: false`: no heading nodes. `mergeCopies: false`: files that differ only by their extension (`Manual.docx`, `Manual.pdf`) stay two documents (default true: one document, which lists its copies). Caps: `maxEntities` (default 5000) and `maxRelations` (default 20000): entities or relations beyond them are dropped, and that is said (`truncated`); `maxMentions` (default 100) only shortens the list of passages an entity names (its true count stays). */
export interface GraphConfig { mode?: string; patterns?: Array<GraphPatternConfig | null | string | number | boolean>; kinds?: string[]; maxEntities?: number; maxMentions?: number; maxRelations?: number; defaultPatterns?: boolean; topics?: boolean; mergeCopies?: boolean }
export interface LibrarianConfig { corpora: CorpusConfig[]; /** 0.13.1: the word leg's depth for every library that does not say otherwise (see `CorpusConfig.wordDepth`) */ wordDepth?: number; /** 0.13.1: what every library hands on from the fused order, unless it says otherwise (see `CorpusConfig.fusedDepth`) */ fusedDepth?: number; answer?: AnswerConfig; /** only when an `embedding` block is configured */ embedding?: EmbeddingConfig; /** only when a top-level `rerank` block is configured */ rerank?: RerankConfig; /** only when a top-level `graph` block is configured: the optional entity graph for every library that does not say otherwise */ graph?: GraphConfig; /** only when a `semantic` block is configured */ semantic?: SemanticConfig; /** only when a top-level `metadata` block is configured: per-document metadata for every library that does not say otherwise */ metadata?: MetadataConfig; /** only when a top-level `pdfCopy` block is configured: Word files are rendered to a PDF copy and their passages get the page of the copy, for every library that does not say otherwise */ pdfCopy?: PdfCopyConfig; /** only when a top-level `vision` block is configured: the default for every library that does not say otherwise (a library's own block is laid over it field by field) */ vision?: VisionConfig; storeDir?: string; /** false = do not add the built-in cortex-docs corpus */ builtin?: boolean; /** Set ONLY by `restrictConfig` (allow.ts), never read from a file: the caller of this configuration is limited to the libraries listed, `corpora` already holds nothing else, and the default search covers all of them whatever the directory. */ allowedCorpora?: readonly string[]; }

export const DEFAULT_EXTENSIONS = ['.md', '.mdx', '.txt', '.rst', '.html', '.htm'];

function readJson(file: string): Partial<LibrarianConfig> | null {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LibrarianConfig>; } catch { return null; }
}

const EMBEDDING_KEYS = ['provider', 'baseUrl', 'model', 'apiKeyEnv', 'dimensions', 'queryPrefix', 'documentPrefix', 'batch', 'timeoutMs', 'quantize', 'semanticMin', 'modelDir', 'modelFile', 'runtimeDir', 'threads', 'maxTokens', 'pooling', 'precision', 'depth', 'wordsFloor', 'rateLimitWaitMs'] as const;
/** The known keys of an `embedding` block, primitive values only (a nested object or array is dropped); validation (types, ranges, the URL) happens where the block is used, so a mistake is REPORTED (doctor, search note) rather than silently replaced by a default. */
export function cleanEmbeddingBlock(raw: unknown): EmbeddingConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of EMBEDDING_KEYS) { const v = (raw as Record<string, unknown>)[k]; if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v; }
  return out as EmbeddingConfig;
}

const RERANK_KEYS = ['provider', 'baseUrl', 'model', 'apiKeyEnv', 'topN', 'blend', 'maxChars', 'timeoutMs', 'private', 'modelDir', 'modelFile', 'runtimeDir', 'threads', 'maxTokens', 'accountId', 'accountIdEnv', 'blendBy', 'keepFused', 'documentSlots'] as const;
/** The known keys of a `rerank` block, primitive values only (`documentSlots`: any value, so that null or a list is refused as it is on a library; 0.13.4); validation happens where the block is used (rerank.ts), so a mistake is REPORTED rather than silently replaced by a default. */
export function cleanRerankBlock(raw: unknown): RerankConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of RERANK_KEYS) { const v = (raw as Record<string, unknown>)[k]; if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || (k === 'documentSlots' && v !== undefined)) out[k] = v; }
  return out as RerankConfig;
}

/** The configuration files in precedence order (later wins by corpus id). Two locations that resolve to ONE real file (a project folder that is the home folder, a symlink,
 *  $LIBRARIAN_CONFIG pointing at the user file) are listed once, at the LAST position (where the file would have won anyway); a path that does not exist compares by its absolute path. */
export function configFiles(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string[] {
  const home = env.CORTEX_HOME || env.HOME || os.homedir();
  const files = [path.join(home, '.cortex', 'corpora.json'), path.join(cwd, '.cortex', 'corpora.json')];
  if (env.LIBRARIAN_CONFIG) files.push(env.LIBRARIAN_CONFIG);
  const real = (f: string): string => { try { return fs.realpathSync(f); } catch { return path.resolve(f); } };
  return files.filter((f, i) => !files.slice(i + 1).some((g) => real(g) === real(f)));
}

export const BUILTIN_CORPUS_ID = 'cortex-docs';
const PACKAGE_NAME = '@nexus-cortex/librarian';

/** The installed package's directory, found from THIS module's own location (dist/*.js when installed or built, src/*.ts in a checkout) — never from the cwd. */
export function packageDir(fromUrl: string = import.meta.url): string | null {
  let dir = path.dirname(fileURLToPath(fromUrl));
  for (let i = 0; i < 6; i++) {
    try { if ((JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: string }).name === PACKAGE_NAME) return dir; } catch { /* keep walking up */ }
    const up = path.dirname(dir); if (up === dir) break; dir = up;
  }
  return null;
}

/** <package>/corpus/cortex-docs when the snapshot is present (it has a MANIFEST.json), else null. */
export function builtinCorpusDir(pkgDir: string | null = packageDir()): string | null {
  if (!pkgDir) return null;
  const dir = path.join(pkgDir, 'corpus', BUILTIN_CORPUS_ID);
  try { return fs.statSync(path.join(dir, 'MANIFEST.json')).isFile() ? dir : null; } catch { return null; }
}

/** The built-in corpus definition. indexKey = hash of MANIFEST.json (it lists every file's sha256 and the nexus-cortex version), so a new package version re-indexes. */
export function builtinCorpus(dir: string): CorpusConfig {
  let key = ''; try { key = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'MANIFEST.json'))).digest('hex'); } catch { /* unreadable: no key, mtimes decide */ }
  return { id: BUILTIN_CORPUS_ID, title: 'nexus-cortex documentation', paths: [dir], extensions: ['.md'], builtin: true, ...(key ? { indexKey: key } : {}) };
}

/** `~/x` is the home directory; any other relative path is taken from the folder of the file that names it. */
function pathFromFile(p: string, file: string, env: NodeJS.ProcessEnv): string {
  if (p === '~' || p.startsWith('~/')) return path.join(env.CORTEX_HOME || env.HOME || os.homedir(), p.slice(1));
  return path.resolve(path.dirname(file), p);
}
/** The `modelDir` of an `embedding` or `rerank` block read from a file (0.12.1): a relative path is taken from the folder of that file and `~/x` is the home directory, as for `semantic.sgrepPath`; an absolute path is left as written. Whatever else is there is left for the block's own validation to report. */
function cleanModelDir<T extends { modelDir?: string }>(block: T, file: string, env: NodeJS.ProcessEnv): T {
  const d: unknown = block.modelDir; return typeof d === 'string' && d.trim() && !path.isAbsolute(d) ? { ...block, modelDir: pathFromFile(d.trim(), file, env) } : block;
}
/** A `semantic` block as read from a file: `sgrepPath` made absolute (and dropped when it is not a non-empty string), `sgrepFrom` never trusted. A block without either key is returned as it is. */
function cleanSemantic(sc: unknown, file: string, env: NodeJS.ProcessEnv): unknown {
  if (!sc || typeof sc !== 'object' || Array.isArray(sc)) return sc;
  const o = sc as Record<string, unknown>; if (!('sgrepPath' in o) && !('sgrepFrom' in o)) return sc;
  const { sgrepPath, sgrepFrom: _f, ...rest } = o; void _f;
  return typeof sgrepPath === 'string' && sgrepPath.trim() ? { ...rest, sgrepPath: pathFromFile(sgrepPath.trim(), file, env), sgrepFrom: 'config' } : rest;
}

/** The sgrep path a library will use, with who set it (its own block, else the top-level one, else the option: see `applySgrepPath`); undefined when none was named. */
export function sgrepHintOf(c: CorpusConfig): SgrepHint | undefined {
  const sc = c.semantic; if (typeof sc !== 'object' || sc === null || typeof sc.sgrepPath !== 'string' || !sc.sgrepPath) return undefined;
  return { path: sc.sgrepPath, from: sc.sgrepFrom === 'option' ? 'option' : 'config' };
}
/** Put the sgrep path each library will use INTO the library's own `semantic` block, so every function that is handed a library (search, status, doctor) finds it there. Precedence: `explicit` (the `sgrepPath` option) > the library's own
 *  `semantic.sgrepPath` > the top-level `semantic.sgrepPath`. A library with `"semantic": false` is left alone. With no path named anywhere the configuration is returned as it is (the same object). Idempotent. */
export function applySgrepPath(cfg: LibrarianConfig, explicit?: string): LibrarianConfig {
  const top = explicit ?? cfg.semantic?.sgrepPath; const topFrom: 'option' | 'config' = explicit ? 'option' : cfg.semantic?.sgrepFrom === 'option' ? 'option' : 'config';
  if (!top && !cfg.corpora.some((c) => sgrepHintOf(c))) return cfg;
  const corpora = cfg.corpora.map((c): CorpusConfig => {
    if (c.semantic === false) return c;
    const own = typeof c.semantic === 'object' && c.semantic ? c.semantic : {}; const ownHint = sgrepHintOf(c);
    const path = explicit ?? ownHint?.path ?? top; if (!path) return c;
    const from: 'option' | 'config' = explicit ? 'option' : ownHint ? ownHint.from : topFrom;
    return { ...c, semantic: { ...own, sgrepPath: path, sgrepFrom: from } };
  });
  return { ...cfg, corpora, ...(top ? { semantic: { ...cfg.semantic, sgrepPath: top, sgrepFrom: topFrom } } : {}) };
}

interface Merged { corpora: Map<string, CorpusConfig>; answer?: AnswerConfig; embedding?: EmbeddingConfig; rerank?: RerankConfig; graph?: GraphConfig; semantic?: SemanticConfig; metadata?: MetadataConfig; pdfCopy?: PdfCopyConfig; vision?: VisionConfig; storeDir?: string; builtin?: boolean; wordDepth?: number; fusedDepth?: number }
/** The configuration files, in order, merged: later files win by corpus id, the top-level blocks merge key by key. */
function mergeFiles(files: string[], env: NodeJS.ProcessEnv): Merged {
  const byId = new Map<string, CorpusConfig>(); let answer: AnswerConfig | undefined; let embedding: EmbeddingConfig | undefined; let rerank: RerankConfig | undefined; let graph: GraphConfig | undefined; let semantic: SemanticConfig | undefined; let metadata: MetadataConfig | undefined; let pdfCopy: PdfCopyConfig | undefined; let vision: VisionConfig | undefined; let storeDir: string | undefined; let builtin: boolean | undefined; let wordDepth: number | undefined; let fusedDepth: number | undefined;
  for (const f of files) {
    const c = readJson(f); if (!c) continue;
    for (const corpus of c.corpora ?? []) {
      if (!corpus || typeof corpus.id !== 'string' || !Array.isArray(corpus.paths)) continue;
      // a library SET UP by `add` (it has a root) is made of the user's own prose (SOPs, notes): word-form folding and the 0.35 coverage floor find "signs" for "sign off" and short-document answers that the strict defaults
      // missed (field report 2026-12-11: 'first article sign off' -> No matches). Applied when the entry does not say otherwise; hand-written entries and the built-in docs keep their old defaults. Measured on the package eval set: no change (hit@6 16/16, 0/8 negatives fire).
      const prose = typeof corpus.root === 'string' && corpus.root ? { ...(corpus.stem === undefined ? { stem: true } : {}), ...(corpus.minMass === undefined ? { minMass: 0.35 } : {}) } : {};
      const extract = cleanExtractSettings((corpus as { extract?: unknown }).extract); const { extract: _x, sensitive: _s, embedding: _e, metadata: _m, pdfCopy: _p, vision: _v, graph: _g, ...rest } = corpus; void _x; void _s; void _e; void _m; void _p; void _v; void _g;
      const corpusMeta = cleanMetadataBlock((corpus as { metadata?: unknown }).metadata);
      const corpusPdf = cleanPdfCopyBlock((corpus as { pdfCopy?: unknown }).pdfCopy, { file: f, env });
      const corpusVision = cleanVisionBlock((corpus as { vision?: unknown }).vision);
      const corpusGraph = (corpus as { graph?: unknown }).graph === false ? false as const : cleanGraphBlock((corpus as { graph?: unknown }).graph);
      const corpusEmbedding = (corpus as { embedding?: unknown }).embedding === false ? false as const : cleanEmbeddingBlock((corpus as { embedding?: unknown }).embedding);
      const corpusEmbeddingAt = corpusEmbedding ? cleanModelDir(corpusEmbedding, f, env) : corpusEmbedding;
      const sem = cleanSemantic(corpus.semantic, f, env);
      byId.set(corpus.id, { ...prose, ...rest, ...(sem !== corpus.semantic ? { semantic: sem as CorpusConfig['semantic'] } : {}), ...(extract ? { extract } : {}), ...(corpusEmbeddingAt !== undefined ? { embedding: corpusEmbeddingAt } : {}), ...(corpusMeta !== undefined ? { metadata: corpusMeta } : {}), ...(corpusPdf !== undefined ? { pdfCopy: corpusPdf } : {}), ...(corpusVision !== undefined ? { vision: corpusVision } : {}), ...(corpusGraph !== undefined ? { graph: corpusGraph } : {}), ...(corpus.sensitive === true ? { sensitive: true } : {}), paths: corpus.paths.map((p) => path.resolve(path.dirname(f), p)), ...(typeof corpus.root === 'string' && corpus.root ? { root: path.resolve(path.dirname(f), corpus.root) } : {}) });
    }
    if (c.answer) answer = { ...answer, ...c.answer };
    { const e = cleanEmbeddingBlock((c as { embedding?: unknown }).embedding); if (e) embedding = { ...embedding, ...cleanModelDir(e, f, env) }; }
    { const r = cleanRerankBlock((c as { rerank?: unknown }).rerank); if (r) rerank = { ...rerank, ...cleanModelDir(r, f, env) }; }
    { const g = cleanGraphBlock((c as { graph?: unknown }).graph); if (g) graph = mergeGraphBlocks(graph, g); }
    { const sc = cleanSemantic((c as { semantic?: unknown }).semantic, f, env); if (sc && typeof sc === 'object' && !Array.isArray(sc)) semantic = { ...semantic, ...(sc as SemanticConfig) }; }
    { const m = cleanMetadataBlock((c as { metadata?: unknown }).metadata); if (m && typeof m === 'object') metadata = mergeMetadataBlocks(metadata, m); }   // (a top-level `false` means nothing: a library says it for itself)
    { const pc = cleanPdfCopyBlock((c as { pdfCopy?: unknown }).pdfCopy, { file: f, env }); if (pc && typeof pc === 'object') pdfCopy = mergePdfCopyBlocks(pdfCopy, pc); }   // (a top-level `false` means nothing: a library says it for itself)
    { const v = cleanVisionBlock((c as { vision?: unknown }).vision); if (v && typeof v === 'object') vision = mergeVisionBlocks(vision, v); }   // (a top-level `false` means nothing: a library says it for itself)
    if (c.storeDir) storeDir = c.storeDir;
    if (typeof c.builtin === 'boolean') builtin = c.builtin;
    if (c.wordDepth !== undefined) wordDepth = c.wordDepth;   // (kept as written: a value that cannot be used is named by doctor and status)
    if (c.fusedDepth !== undefined) fusedDepth = c.fusedDepth;
  }
  return { corpora: byId, ...(answer ? { answer } : {}), ...(embedding ? { embedding } : {}), ...(rerank ? { rerank } : {}), ...(graph ? { graph } : {}), ...(semantic ? { semantic } : {}), ...(metadata ? { metadata } : {}), ...(pdfCopy ? { pdfCopy } : {}), ...(vision ? { vision } : {}), ...(storeDir ? { storeDir } : {}), ...(builtin !== undefined ? { builtin } : {}), ...(wordDepth !== undefined ? { wordDepth } : {}), ...(fusedDepth !== undefined ? { fusedDepth } : {}) };
}
const assemble = (m: Merged, corpora: CorpusConfig[]): LibrarianConfig => ({ corpora, ...(m.answer ? { answer: m.answer } : {}), ...(m.embedding ? { embedding: m.embedding } : {}), ...(m.rerank ? { rerank: m.rerank } : {}), ...(m.graph ? { graph: m.graph } : {}), ...(m.semantic ? { semantic: m.semantic } : {}), ...(m.metadata ? { metadata: m.metadata } : {}), ...(m.pdfCopy ? { pdfCopy: m.pdfCopy } : {}), ...(m.vision ? { vision: m.vision } : {}), ...(m.storeDir ? { storeDir: m.storeDir } : {}), ...(m.builtin !== undefined ? { builtin: m.builtin } : {}), ...(m.wordDepth !== undefined ? { wordDepth: m.wordDepth } : {}), ...(m.fusedDepth !== undefined ? { fusedDepth: m.fusedDepth } : {}) });

/** builtinDir: undefined = the installed package's snapshot (default); null = none (tests, embedders that want only their own corpora). allowedCorpora: when given, the configuration returned holds ONLY the libraries with exactly these ids (see allow.ts: the choke point); `[]` holds none; undefined = no restriction (the result is exactly what it was before this parameter existed). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd(), builtinDir: string | null | undefined = undefined, allowedCorpora: readonly string[] | undefined = undefined): LibrarianConfig {
  const m = mergeFiles(configFiles(env, cwd), env);
  const dir = m.builtin === false ? null : builtinDir === undefined ? builtinCorpusDir() : builtinDir;
  const corpora = [...m.corpora.values()];
  if (dir && !m.corpora.has(BUILTIN_CORPUS_ID)) corpora.push(builtinCorpus(dir));
  return restrictConfig(applySgrepPath(assemble(m, corpora)), allowedCorpora);
}

/** ONE configuration file and nothing else: the global registry (`~/.cortex/corpora.json`), a project file and `$LIBRARIAN_CONFIG` are NOT read and the built-in `cortex-docs` is not added (list it in the file to have it). The same file format and
 *  rules as `loadConfig`. A file that is missing, is not valid JSON or is not an object is an error (`failed`): a caller that names a file means it. */
export function loadConfigFile(file: string, env: NodeJS.ProcessEnv = process.env, allowedCorpora: readonly string[] | undefined = undefined): LibrarianConfig {
  let doc: unknown;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { throw new LibrarianError('failed', `Cannot read the configuration file ${file} (${(e as NodeJS.ErrnoException).code === 'ENOENT' ? 'not found' : e instanceof SyntaxError ? 'not valid JSON' : (e as NodeJS.ErrnoException).code ?? 'unreadable'}).`); }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new LibrarianError('failed', `Cannot read the configuration file ${file} (not a JSON object).`);
  const m = mergeFiles([file], env);
  return restrictConfig(applySgrepPath(assemble(m, [...m.corpora.values()])), allowedCorpora);
}

/** `over` laid on top of `base`, the way a later configuration file is laid on an earlier one: libraries by id (`over` wins), the top-level blocks key by key, `storeDir` and `builtin` from `over` when it has them. */
export function mergeConfigs(base: LibrarianConfig, over: LibrarianConfig): LibrarianConfig {
  const byId = new Map(base.corpora.map((c) => [c.id, c] as const)); for (const c of over.corpora) byId.set(c.id, c);
  const answer = base.answer || over.answer ? { ...base.answer, ...over.answer } : undefined; const embedding = base.embedding || over.embedding ? { ...base.embedding, ...over.embedding } : undefined; const semantic = base.semantic || over.semantic ? { ...base.semantic, ...over.semantic } : undefined; const rerank = base.rerank || over.rerank ? { ...base.rerank, ...over.rerank } : undefined; const graph = mergeGraphBlocks(base.graph, over.graph);
  const metadata = mergeMetadataBlocks(base.metadata, over.metadata); const pdfCopy = mergePdfCopyBlocks(base.pdfCopy, over.pdfCopy); const vision = mergeVisionBlocks(base.vision, over.vision); const storeDir = over.storeDir ?? base.storeDir; const builtin = over.builtin ?? base.builtin; const wordDepth = over.wordDepth ?? base.wordDepth; const fusedDepth = over.fusedDepth ?? base.fusedDepth;
  return { corpora: [...byId.values()], ...(answer ? { answer } : {}), ...(embedding ? { embedding } : {}), ...(rerank ? { rerank } : {}), ...(graph ? { graph } : {}), ...(semantic ? { semantic } : {}), ...(metadata ? { metadata } : {}), ...(pdfCopy ? { pdfCopy } : {}), ...(vision ? { vision } : {}), ...(storeDir ? { storeDir } : {}), ...(builtin !== undefined ? { builtin } : {}), ...(wordDepth !== undefined ? { wordDepth } : {}), ...(fusedDepth !== undefined ? { fusedDepth } : {}) };
}

// ---- the candidate pool (0.13.1) -----------------------------------------------------------------------------------------------------------------------------------------------------------

/** The word leg's depth when nothing says otherwise. */
export const DEFAULT_WORD_DEPTH = 12;
/** The most `wordDepth` and `fusedDepth` may be (as `embedding.depth`). */
export const MAX_POOL_DEPTH = 200;

/** `corpus` with the top-level `wordDepth` / `fusedDepth` filled in where it has none of its own. With neither key at the top level it is `corpus` itself. */
export function withPool(cfg: Pick<LibrarianConfig, 'wordDepth' | 'fusedDepth'>, corpus: CorpusConfig): CorpusConfig {
  const w = corpus.wordDepth === undefined ? cfg.wordDepth : undefined; const f = corpus.fusedDepth === undefined ? cfg.fusedDepth : undefined;
  return w === undefined && f === undefined ? corpus : { ...corpus, ...(w !== undefined ? { wordDepth: w } : {}), ...(f !== undefined ? { fusedDepth: f } : {}) };
}

/** The one place that reads the two depths of a library: a value that cannot be used is named in `problems` and counts as unset. */
export function poolSettings(c: Pick<CorpusConfig, 'wordDepth' | 'fusedDepth'>): { wordDepth?: number; fusedDepth?: number; problems: string[] } {
  const out: { wordDepth?: number; fusedDepth?: number; problems: string[] } = { problems: [] };
  for (const key of ['wordDepth', 'fusedDepth'] as const) {
    const v = c[key] as unknown; if (v === undefined) continue;
    if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_POOL_DEPTH) out[key] = v; else out.problems.push(`"${key}" must be a whole number from 1 to ${MAX_POOL_DEPTH}`);
  }
  return out;
}

export function storeRoot(cfg: LibrarianConfig, env: NodeJS.ProcessEnv = process.env): string {
  return cfg.storeDir ?? path.join(env.CORTEX_HOME || env.HOME || os.homedir(), '.cortex', 'librarian');
}
