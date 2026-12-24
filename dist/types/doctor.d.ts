import { type CorpusConfig, type LibrarianConfig } from './config.js';
import { type AnswerLeg, type LevelSummary, type PoolReport } from './levelReport.js';
import { type NeuralReport } from './neural.js';
import type { LocalOpts } from './embed/localEmbedder.js';
import { type RerankReport } from './rerank.js';
import type { GraphReport } from './graphTypes.js';
import { type SemanticState, type SgrepResolution } from './sgrep.js';
import { type ExtractionCoverage } from './coverage.js';
import { type MetaReport } from './metaPhase.js';
import { type PdfCopyReport } from './pdfCopyPhase.js';
import { type VisionReport } from './pageReadPhase.js';
/** A fixed, neutral question: the probe measures whether sgrep answers and how fast, not what it finds. */
export declare const PROBE_QUERY = "overview of the main topics";
export interface DoctorFolder {
    path: string;
    state: SemanticState;
    ms: number;
    hits: number; /** only the extracted-text copy of the library's Word / Excel / PDF / CSV files */
    kind?: 'extracted-text';
}
export interface DoctorCorpus {
    id: string;
    title: string;
    inScope: boolean; /** only for an agent: a library marked sensitive; nothing that would name a path is said about it */
    sensitive?: true;
    /** files in the index and how this call found it */
    files: number;
    chunks: number;
    index: {
        rebuilt: boolean;
        reused: number;
        reparsed: number;
        removed: number;
    };
    /** the corpus asks for the semantic leg (false = `"semantic": false`, off by choice) */
    semantic: boolean;
    /** ok = the semantic leg answered everywhere; off = switched off for this library; degraded = at least one folder fell back to words only */
    status: 'ok' | 'off' | 'degraded';
    /** when degraded: the worst state seen over the folders (timeout, then error, then absent) */
    degraded?: Exclude<SemanticState, 'ok'>;
    folders: DoctorFolder[];
    /** only for a library written by hand that holds a link whose real path leaves the library: each such link (its path inside the library). They are skipped, never indexed (store.ts `listFilesDetailed`) */
    skippedLinks?: string[];
    /** only when the library holds Word / Excel / PDF / CSV files and a folder of it was not probed: that folder and why (those files are searched through the extracted-text copy) */
    notProbed?: Array<{
        path: string;
        reason: string;
    }>;
    /** only when the library holds document files and there is no extracted text to search: `unextracted` = they wait for `nexus-librarian index`; `empty` = they were read and hold no text */
    extractedText?: 'unextracted' | 'empty';
    /** files left out only because of their type (extension -> count) */
    otherTypes?: Record<string, number>;
    /** only when the library holds document files (docx, xlsx, pdf, csv): extracted / failed / protected / skipped / pending per type, and the unindexed pages */
    extraction?: ExtractionCoverage;
    /** only when a `metadata` block applies: how many documents have a header block, have placeholders (template text) or have no block; `outOfDate` when the settings changed since the last `index` */
    metadata?: MetaReport;
    /** only when a `pdfCopy` block applies: the converter (path, version asked with `--version`, or why it is absent) and how many Word files have a PDF copy, failed or wait; the `level` is not affected */
    pdfCopy?: PdfCopyReport;
    /** only when a `vision` block applies: reading scanned pages (state off / configured / ready / unreachable / refused / invalid, the host and whether it is private, the model, the rasteriser, and how many pages have no text layer, are read, and would be sent by the next refresh) */
    vision?: VisionReport;
    /** the level of this library (1 = word matching, plus sgrep when it answers; 2 = the neural embedding leg answers too) and what it is made of: the text of the `level:` line */
    level: 1 | 2;
    levelNote: string;
    /** how answers are made for this library: extractive, or a model at a host (and whether that host is this machine or a private network); a sensitive library never gets a non-private endpoint */ answerLeg: AnswerLeg;
    /** what is not set up for this library (sgrep, an `embedding` block, an answer model), one short phrase each */ notConfigured: string[];
    /** one line on how to reach the next level */ nextLevel: string;
    /** only when an `embedding` block applies (or is switched off): the neural leg (state, model, host, passages embedded, the probe that `doctor` ran) */
    neural?: NeuralReport;
    /** 0.13.1, only when a candidate depth is configured (`wordDepth`, `fusedDepth`, `embedding.depth`): the values in effect */
    pool?: PoolReport;
    /** only when a `graph` block applies: the entity graph (state, entities, relations, documents, when it was made, whether a cap cut it, whether the passages changed since, patterns that were refused) */
    graph?: GraphReport;
    /** only when this library names its OWN sgrep path (a `semantic.sgrepPath` that differs from the top-level one): the binary in use for it and where it was found */
    sgrep?: SgrepResolution;
}
/** One line per REGISTERED library, checked or not. state: ok | absent | timeout | error (the semantic leg's outcome) | off (switched off for the library, by choice) | not-checked (out of scope here, or not the one --corpus named). */
export type DoctorState = SemanticState | 'off' | 'not-checked';
export interface DoctorLibrary {
    id: string;
    title: string;
    inScope: boolean;
    checked: boolean;
    state: DoctorState; /** only when not checked */
    reason?: string;
}
export interface DoctorReport {
    sgrep: {
        binary: string | null;
        timeoutMs: number;
        source?: SgrepResolution['source'];
        configured?: SgrepResolution['configured'];
    };
    probe: string; /** the libraries that were checked (detail) */
    corpora: DoctorCorpus[]; /** every registered library, checked or not */
    libraries: DoctorLibrary[]; /** true when no checked corpus is degraded */
    ok: boolean; /** how this call chose what to check */
    selected: 'corpus' | 'all' | 'scope'; /** the configuration files that exist and were read (corpora.json) */
    configRead: string[]; /** the install as a whole, over the libraries that were checked (the lowest level, how answers are made, what is not configured, the next step); absent when none was checked */
    levelSummary?: LevelSummary; /** only when a top-level `rerank` block is configured: the state of reranking for this install (settings, host, and for `doctor` the probe of the endpoint); a reranker that does not answer never changes `ok` or the exit code: results keep the fused order */
    rerank?: RerankReport;
}
export interface DoctorOptions {
    local?: LocalOpts; /** only this corpus (any corpus id, in scope or not) */
    corpus?: string; /** every corpus, the built-in docs included */
    all?: boolean;
    cwd?: string;
    env?: NodeJS.ProcessEnv; /** look at, and report, only the libraries with exactly these ids (allow.ts, the choke point); the configuration files that were read are then not listed (a project file can sit inside a library that is not visible) */
    allowedCorpora?: readonly string[]; /** the configuration files this call actually read, when the caller knows better than the default (the usual three): the programmatic API passes `[]` for a configuration object and the one file for `configFile` */
    configRead?: string[];
}
/** The corpora doctor looks at: --corpus ID, else --all (every corpus), else the same scope a search from `cwd` would use. */
export declare function doctorScope(cfg: LibrarianConfig, o?: DoctorOptions): CorpusConfig[];
/** The report, synchronously: it never calls an embedding endpoint (an `embedding` block is read from its stored vectors only: state `ready`, not `ok`). `doctorReportAsync` also probes the endpoint. */
export declare function doctorReport(cfg0: LibrarianConfig, o?: DoctorOptions): DoctorReport;
/** `doctorReport` plus one real embedding call (the fixed probe question) per library whose neural leg is ready: the state becomes ok, timeout or error, and the level, status and exit code follow. Without an `embedding` block this is `doctorReport`. */
export declare function doctorReportAsync(cfg0: LibrarianConfig, o?: DoctorOptions & {
    fetchFn?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
}): Promise<DoctorReport>;
/** Exit code of `doctor`: 0 when every leg is ok or off by choice, 1 when a leg is degraded. */
export declare const doctorExitCode: (r: DoctorReport) => number;
/** The plain sentence for a degraded leg: what it means and what to do. */
export declare function degradedSentence(state: Exclude<SemanticState, 'ok'>, timeoutMs: number): string;
export declare function formatDoctor(r: DoctorReport): string;
