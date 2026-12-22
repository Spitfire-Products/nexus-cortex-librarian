import type { SgrepHint } from './sgrep.js';
import { type ExtractSettings } from './extractFormats.js';
import { type PdfCopyConfig } from './pdfCopyConfig.js';
import { type VisionConfig } from './pageReadConfig.js';
import type { MetadataConfig } from './metaTypes.js';
export interface CorpusConfig {
    rerank?: {
        documentSlots?: number | 'half';
    };
    id: string; /** true = in scope from EVERY directory (a company-wide library such as SOPs); default = only from inside `root` */
    everywhere?: boolean;
    title?: string;
    paths: string[];
    extensions?: string[];
    exclude?: string[];
    semantic?: boolean | SemanticConfig; /** per-library override of the neural embeddings (merged over the top-level `embedding` block); `false` = not for this library */
    embedding?: EmbeddingConfig | false; /** semantic-only hits (no lexical match) must score at least this (default 0.50) */
    semanticOnlyMin?: number; /** light stemming (plural / -ing / -ed) on plain words; default off */
    stem?: boolean; /** weight of the lexical leg in the fusion for THIS corpus (default 2; situational prose corpora do better at 1) */
    lexWeight?: number; /** score multipliers: first matching regex on the file's basename wins (e.g. demote session-resume-*, favour feedback-*) */
    weights?: Array<{
        match: string;
        w: number;
    }>; /** a file whose first 1500 chars match is multiplied by w (retired / superseded checkpoints) */
    demoteHeader?: {
        pattern: string;
        w: number;
    }; /** floor for the semantic leg (sgrep's absolute semantic score; default 0.30 — calibrate per corpus with `nexus-librarian eval`) */
    semanticMin?: number; /** keyword coverage floor: matched terms must carry this share of the question's rarity mass (default 0.5; a short-document SOP corpus wants 0.35) */
    minMass?: number; /** 0.13.1: how many passages the word leg proposes to the fusion, 1 to 200 (default 12; LIBRARIAN_LEX_DEPTH wins). Over the top-level `wordDepth` */
    wordDepth?: number; /** 0.13.1: how many passages of the fused order this library hands on (to the per-document rules, the reranker's window and the result), 1 to 200; a larger `k` of a caller still gets `k`. Unset = as before. Over the top-level `fusedDepth` */
    fusedDepth?: number; /** SET UP by `addCorpus` (setup.ts): the absolute directory this corpus was made from. A corpus with a root is searched by default only from inside that directory (and is walked by the safe scanner in scan.ts); a corpus without one (a hand-written entry) behaves exactly as before. */
    root?: string; /** ISO timestamp of when `addCorpus` registered it */
    addedAt?: string; /** set only on the built-in corpus: `list` marks it, and indexing keys on indexKey (not file mtimes) */
    builtin?: boolean; /** content key of the corpus: when it changes the stored index is discarded and rebuilt (the built-in corpus uses its MANIFEST hash — mtimes inside node_modules are not reliable) */
    indexKey?: string; /** document extraction (docx, xlsx, pdf, csv): which formats are on and the per-file limits; see extractFormats.ts. Absent = every listed format on, default limits. */
    extract?: ExtractSettings; /** true = no document bytes, page images or extracted text may leave the machine (a flag read in 0.2.0; the OCR / vision tiers that would honour it arrive later) */
    sensitive?: boolean; /** accepted and ignored in this version (OCR arrives in a later release) */
    ocr?: unknown; /** reading the scanned pages of PDF files through a vision model (README: "Reading scanned pages (optional)"), over the top-level `vision` block field by field; `false` = none for this library. Off unless `enabled` is true. */
    vision?: VisionConfig | false; /** per-document metadata for THIS library, over the top-level `metadata` block field by field; `false` = none for this library (README: "Document metadata") */
    metadata?: MetadataConfig | false; /** PDF copies of the Word files of THIS library (README: "PDF copies of Word files (page citations)"), over the top-level `pdfCopy` block field by field; `false` = none for this library */
    pdfCopy?: PdfCopyConfig | false; /** per-library override of the optional entity graph (README: "Optional entity graph (rules)"), over the top-level `graph` block key by key; `false` = no graph for this library */
    graph?: GraphConfig | false;
}
export interface AnswerConfig {
    provider?: 'extractive' | 'openai-compatible';
    baseUrl?: string;
    model?: string;
    apiKeyEnv?: string;
    maxContextChars?: number;
    /** 0.13.0: how many passages an answer (`ask`) is made from, 1 to 20. Unset = as before: what the caller asked for (`-k` / `k`), else 6. A caller's own `k` always wins */ passages?: number;
    /** 0.13.0: the most characters of EACH passage the answer model is sent, 100 or more. Unset = no cut */ maxPassageChars?: number;
    /** 0.11.1: sent only when set (0.11.0 always sent 0.1, which some current models refuse with HTTP 400); a number from 0 to 2 */ temperature?: number;
    /** 0.11.1: extra fields of the request body, for a model that wants one (`{ "reasoning_effort": "none" }`, `{ "max_completion_tokens": 700 }`): at most 8, names of lower-case letters and `_`, values text, number or true/false; never `model`, `messages`, `stream` or `tools` */ params?: Record<string, string | number | boolean>;
}
/** Which semantic leg a search uses when an `embedding` block applies: auto = neural when its vectors match and the endpoint answers in time, else sgrep when the binary exists, else words only; sgrep | embedding = that leg alone; both = the two legs fused. */
export type SemanticEngine = 'auto' | 'sgrep' | 'embedding' | 'both';
/** `sgrepPath`: the sgrep binary to use for this library (in a library's own `semantic` block) or for all of them (top level); tried before `$SGREP` and the usual places, a relative path is taken from the folder of the configuration file, `~/` is the home directory.
 *  `sgrepFrom` is set by the package, never read from a file: whether the path came from the configuration or from `createLibrarian({ sgrepPath })`. */
export interface SemanticConfig {
    engine?: SemanticEngine;
    sgrepPath?: string;
    sgrepFrom?: 'option' | 'config';
}
/** Optional neural embeddings from any OpenAI-compatible `/v1/embeddings` endpoint (a local server or a hosted one). `apiKeyEnv` is the NAME of an environment variable: the key itself is never in a configuration file. Defaults: batch 32, timeoutMs 4000 for a query / 30000 for an indexing batch, quantize 'int8', semanticMin 0.30 (calibrate per model with `nexus-librarian eval`). */
export interface EmbeddingConfig {
    /** `openai-compatible` (default) = an HTTP endpoint; `local` = the embedder that runs inside this process (README: "A built-in embedder (no service)"); `gemini` (0.13.0) = Google's own embedding API, which carries a task type: passages are embedded as RETRIEVAL_DOCUMENT with the document's title, questions as RETRIEVAL_QUERY (README: "Gemini task types") */ provider?: 'openai-compatible' | 'local' | 'gemini';
    baseUrl?: string;
    model?: string;
    apiKeyEnv?: string;
    dimensions?: number;
    queryPrefix?: string;
    documentPrefix?: string;
    batch?: number;
    timeoutMs?: number;
    quantize?: 'int8' | 'float32';
    semanticMin?: number;
    /** provider `local` only: the folder holding the model file and tokenizer.json (required): absolute, or, in a configuration file, relative to that file's folder (0.12.1; `~/` is the home directory) */ modelDir?: string; /** the weights file inside modelDir (default model_optimized.onnx) */
    modelFile?: string; /** an absolute folder whose node_modules holds onnxruntime-node */
    runtimeDir?: string;
    /** CPU threads of the model run (default 2) */ threads?: number; /** the longest text, in tokens, 8 to 512 (default 512) */
    maxTokens?: number; /** `cls` (default) or `mean` */
    pooling?: 'cls' | 'mean'; /** a label for the weights, recorded in the vector file */
    precision?: string;
    /** 0.13.0, endpoints only: how long ONE `index` run of a library may wait in all for a rate limit (HTTP 429, or 503 with a time to come back) before it stops, in ms (default 600000; 0 = do not wait). What was embedded is kept and a re-run continues */ rateLimitWaitMs?: number;
    /** 0.12.0, any provider: how many passages the neural leg takes as candidates for the fusion, 1 to 200 (default 24). The best `depth` by similarity are candidates; the list a search returns is admitted as in 0.11.1 (a word match, or a neural score at `semanticMin` or above), and the candidates under `semanticMin` are offered to a reranker only */ depth?: number;
    /** 0.12.0, any provider: when the word leg finds nothing for a question and the neural leg answered, the words are searched once more with this share (0 to 1, default 0.2) of the question's rarity mass required instead of the library's own floor (`minMass`, default 0.5); a passage only that pass finds is offered to a reranker, never to the list */ wordsFloor?: number;
}
/** Optional reranking of the fused top passages by a reranker model at a `cohere-compatible` (`POST {baseUrl}/rerank` with `{ model, query, documents, top_n }`) or `tei` (`{ query, texts }`) endpoint. `apiKeyEnv` is the NAME of an environment variable: the key itself is never in a configuration file. `private` (default true): the endpoint host must be this machine or a private network; `false` lets a library that is not `sensitive` use an https endpoint elsewhere. Defaults: topN 24, blend 0.5, maxChars 2000, timeoutMs 6000 (provider `local`: topN 12, timeoutMs 2500). Top level only.
 *  0.13.1: `workers-ai` (`POST {baseUrl}/{model}` with `{ query, contexts: [{ text }] }`; README: "A reranker with the Workers AI request shape"). */
export interface RerankConfig {
    provider?: 'cohere-compatible' | 'tei' | 'local' | 'workers-ai';
    baseUrl?: string;
    model?: string;
    apiKeyEnv?: string;
    topN?: number;
    blend?: number;
    maxChars?: number;
    timeoutMs?: number;
    private?: boolean;
    /** 0.12.0, provider `local` only (the cross-encoder that runs inside this process; `model` is then required, a name recorded in the reports): the folder holding the weights file and tokenizer.json (required): absolute, or, in a configuration file, relative to that file's folder (0.12.1; `~/` is the home directory) */ modelDir?: string; /** the weights file inside modelDir (default model_int8.onnx) */
    modelFile?: string; /** an absolute folder whose node_modules holds onnxruntime-node (else the same lookup as the embedder's) */
    runtimeDir?: string;
    /** CPU threads of the model run (default 2) */ threads?: number; /** the longest (question, passage) pair, in tokens, 16 to 512 (default 256); the passage is cut, the question is not */
    maxTokens?: number;
    /** 0.13.1, provider `workers-ai`: the account in the default address (needed unless `baseUrl` is given), or */ accountId?: string; /** the NAME of an environment variable that holds it */
    accountIdEnv?: string;
    /** 0.13.1, any provider: what `blend` mixes. `rank` (default) = the position in the fused order with the position in the reranker's; `similarity` = the passage's meaning similarity from the neural leg (0 when it has none) with the reranker's score, both as they come */ blendBy?: 'rank' | 'similarity';
    /** 0.13.1, any provider: how many of the first passages of the fused order are always in the result (default 3, never more than half of `k`; 0 = none), 0 to 20 */ keepFused?: number;
    /** 0.13.3, any provider, used only by a search that asks for one result per document (`perDocument` / `dedupe`): how many of the first documents are sure of a passage in the reranker's window (their best one), 0 to `topN`, or `"half"` (half of `topN`, rounded down); default 4, never more than half of `topN`; 0 = the best `topN` passages of the fused order. A library may set its own (`CorpusConfig.rerank`) */ documentSlots?: number | 'half';
}
/** One pattern of the `graph` block: things the text names by a regular expression (a document number, a part number ...). `regex` is JavaScript syntax; with a capture group the first group is the name, else the whole match. `flags`: some of i, m, s, u. Refused patterns are reported by `doctor`; see graphRegex.ts for the guards. */
export interface GraphPatternConfig {
    kind?: string;
    regex?: string;
    flags?: string;
}
/** Optional entity graph made by RULES from the passages of a library at `index` / `refresh` time (no model, no network). `mode` is `rules` (the only one). `patterns`: your own identifier patterns, added to the built-in ones (standards numbers, document numbers, labelled part numbers); `defaultPatterns: false` leaves the built-in ones out. `kinds`: keep only these kinds of entity. `topics: false`: no heading nodes. `mergeCopies: false`: files that differ only by their extension (`Manual.docx`, `Manual.pdf`) stay two documents (default true: one document, which lists its copies). Caps: `maxEntities` (default 5000) and `maxRelations` (default 20000): entities or relations beyond them are dropped, and that is said (`truncated`); `maxMentions` (default 100) only shortens the list of passages an entity names (its true count stays). */
export interface GraphConfig {
    mode?: string;
    patterns?: Array<GraphPatternConfig | null | string | number | boolean>;
    kinds?: string[];
    maxEntities?: number;
    maxMentions?: number;
    maxRelations?: number;
    defaultPatterns?: boolean;
    topics?: boolean;
    mergeCopies?: boolean;
}
export interface LibrarianConfig {
    corpora: CorpusConfig[]; /** 0.13.1: the word leg's depth for every library that does not say otherwise (see `CorpusConfig.wordDepth`) */
    wordDepth?: number; /** 0.13.1: what every library hands on from the fused order, unless it says otherwise (see `CorpusConfig.fusedDepth`) */
    fusedDepth?: number;
    answer?: AnswerConfig; /** only when an `embedding` block is configured */
    embedding?: EmbeddingConfig; /** only when a top-level `rerank` block is configured */
    rerank?: RerankConfig; /** only when a top-level `graph` block is configured: the optional entity graph for every library that does not say otherwise */
    graph?: GraphConfig; /** only when a `semantic` block is configured */
    semantic?: SemanticConfig; /** only when a top-level `metadata` block is configured: per-document metadata for every library that does not say otherwise */
    metadata?: MetadataConfig; /** only when a top-level `pdfCopy` block is configured: Word files are rendered to a PDF copy and their passages get the page of the copy, for every library that does not say otherwise */
    pdfCopy?: PdfCopyConfig; /** only when a top-level `vision` block is configured: the default for every library that does not say otherwise (a library's own block is laid over it field by field) */
    vision?: VisionConfig;
    storeDir?: string; /** false = do not add the built-in cortex-docs corpus */
    builtin?: boolean; /** Set ONLY by `restrictConfig` (allow.ts), never read from a file: the caller of this configuration is limited to the libraries listed, `corpora` already holds nothing else, and the default search covers all of them whatever the directory. */
    allowedCorpora?: readonly string[];
}
export declare const DEFAULT_EXTENSIONS: string[];
/** The known keys of an `embedding` block, primitive values only (a nested object or array is dropped); validation (types, ranges, the URL) happens where the block is used, so a mistake is REPORTED (doctor, search note) rather than silently replaced by a default. */
export declare function cleanEmbeddingBlock(raw: unknown): EmbeddingConfig | undefined;
/** The known keys of a `rerank` block, primitive values only (`documentSlots`: any value, so that null or a list is refused as it is on a library; 0.13.4); validation happens where the block is used (rerank.ts), so a mistake is REPORTED rather than silently replaced by a default. */
export declare function cleanRerankBlock(raw: unknown): RerankConfig | undefined;
/** The configuration files in precedence order (later wins by corpus id). Two locations that resolve to ONE real file (a project folder that is the home folder, a symlink,
 *  $LIBRARIAN_CONFIG pointing at the user file) are listed once, at the LAST position (where the file would have won anyway); a path that does not exist compares by its absolute path. */
export declare function configFiles(env?: NodeJS.ProcessEnv, cwd?: string): string[];
export declare const BUILTIN_CORPUS_ID = "cortex-docs";
/** The installed package's directory, found from THIS module's own location (dist/*.js when installed or built, src/*.ts in a checkout) — never from the cwd. */
export declare function packageDir(fromUrl?: string): string | null;
/** <package>/corpus/cortex-docs when the snapshot is present (it has a MANIFEST.json), else null. */
export declare function builtinCorpusDir(pkgDir?: string | null): string | null;
/** The built-in corpus definition. indexKey = hash of MANIFEST.json (it lists every file's sha256 and the nexus-cortex version), so a new package version re-indexes. */
export declare function builtinCorpus(dir: string): CorpusConfig;
/** The sgrep path a library will use, with who set it (its own block, else the top-level one, else the option: see `applySgrepPath`); undefined when none was named. */
export declare function sgrepHintOf(c: CorpusConfig): SgrepHint | undefined;
/** Put the sgrep path each library will use INTO the library's own `semantic` block, so every function that is handed a library (search, status, doctor) finds it there. Precedence: `explicit` (the `sgrepPath` option) > the library's own
 *  `semantic.sgrepPath` > the top-level `semantic.sgrepPath`. A library with `"semantic": false` is left alone. With no path named anywhere the configuration is returned as it is (the same object). Idempotent. */
export declare function applySgrepPath(cfg: LibrarianConfig, explicit?: string): LibrarianConfig;
/** builtinDir: undefined = the installed package's snapshot (default); null = none (tests, embedders that want only their own corpora). allowedCorpora: when given, the configuration returned holds ONLY the libraries with exactly these ids (see allow.ts: the choke point); `[]` holds none; undefined = no restriction (the result is exactly what it was before this parameter existed). */
export declare function loadConfig(env?: NodeJS.ProcessEnv, cwd?: string, builtinDir?: string | null | undefined, allowedCorpora?: readonly string[] | undefined): LibrarianConfig;
/** ONE configuration file and nothing else: the global registry (`~/.cortex/corpora.json`), a project file and `$LIBRARIAN_CONFIG` are NOT read and the built-in `cortex-docs` is not added (list it in the file to have it). The same file format and
 *  rules as `loadConfig`. A file that is missing, is not valid JSON or is not an object is an error (`failed`): a caller that names a file means it. */
export declare function loadConfigFile(file: string, env?: NodeJS.ProcessEnv, allowedCorpora?: readonly string[] | undefined): LibrarianConfig;
/** `over` laid on top of `base`, the way a later configuration file is laid on an earlier one: libraries by id (`over` wins), the top-level blocks key by key, `storeDir` and `builtin` from `over` when it has them. */
export declare function mergeConfigs(base: LibrarianConfig, over: LibrarianConfig): LibrarianConfig;
/** The word leg's depth when nothing says otherwise. */
export declare const DEFAULT_WORD_DEPTH = 12;
/** The most `wordDepth` and `fusedDepth` may be (as `embedding.depth`). */
export declare const MAX_POOL_DEPTH = 200;
/** `corpus` with the top-level `wordDepth` / `fusedDepth` filled in where it has none of its own. With neither key at the top level it is `corpus` itself. */
export declare function withPool(cfg: Pick<LibrarianConfig, 'wordDepth' | 'fusedDepth'>, corpus: CorpusConfig): CorpusConfig;
/** The one place that reads the two depths of a library: a value that cannot be used is named in `problems` and counts as unset. */
export declare function poolSettings(c: Pick<CorpusConfig, 'wordDepth' | 'fusedDepth'>): {
    wordDepth?: number;
    fusedDepth?: number;
    problems: string[];
};
export declare function storeRoot(cfg: LibrarianConfig, env?: NodeJS.ProcessEnv): string;
