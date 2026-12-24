import { type LibrarianConfig } from './config.js';
import { type Scope } from './library.js';
import { type ExtractPhaseSummary, type ExtractProgress } from './extractPhase.js';
import { type PdfCopyProgress, type PdfCopySummary } from './pdfCopyPhase.js';
import { type PageReadProgress, type PageReadSummary } from './pageReadPhase.js';
import { type GraphSummary } from './graphBuild.js';
import type { MetaSummary } from './metaTypes.js';
import { type LockOptions } from './lock.js';
import { DEFAULT_EXCLUDES, LEGACY_SETUP_EXTENSIONS, MAX_CANDIDATE_BYTES, MAX_CANDIDATE_FILES, MAX_FILE_BYTES, SETUP_DEFAULT_EXTENSIONS, type ScanSkipped } from './scan.js';
export { DEFAULT_EXCLUDES, LEGACY_SETUP_EXTENSIONS, MAX_CANDIDATE_BYTES, MAX_CANDIDATE_FILES, MAX_FILE_BYTES, SETUP_DEFAULT_EXTENSIONS };
export type SetupErrorCode = 'bad-path' | 'refused-path' | 'bad-argument' | 'id-in-use' | 'already-added' | 'too-large' | 'corrupt-registry' | 'read-only' | 'not-found' | 'builtin' | 'write-failed' | /** another process is indexing the library (the index lock, lock.ts): nothing was changed */ 'busy';
/** Every failure of this module is one of these: a code to branch on and a message that is ready to show a person. */
export declare class SetupError extends Error {
    readonly code: SetupErrorCode;
    constructor(code: SetupErrorCode, message: string);
}
/** `LIBRARIAN_READONLY=1` (or `true`): the package refuses to change anything — used for sub-agents and headless runs. */
export declare function isReadOnly(env?: NodeJS.ProcessEnv): boolean;
/** What is refused, and why. The list the CLI/README quote; `validateRoot` enforces exactly this. */
export declare const REFUSED_PATHS: ReadonlyArray<{
    what: string;
    why: string;
}>;
/** Resolve and validate a directory a person or an agent wants to index. Returns its absolute REAL path (symlinks resolved) or throws a SetupError. */
export declare function validateRoot(input: unknown, opts?: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
}): string;
/** kebab-case from a directory name, 1..40 chars; `docs` when nothing usable is left. */
export declare function kebab(name: string): string;
/** A stable id from the directory name, unique against `taken` (compared case-insensitively) by suffixing -2, -3, …. The built-in id is never handed out. */
export declare function deriveId(root: string, taken: Iterable<string>): string;
export declare function normalizeExtensions(input: unknown): string[];
export declare function normalizeExcludes(input: unknown): string[];
export type RegistryScope = 'global' | 'project';
/** Where a corpus is registered: the GLOBAL file (~/.cortex/corpora.json, honouring CORTEX_HOME) or, with scope 'project', <root>/.cortex/corpora.json. */
export declare function registryPath(scope: RegistryScope, root: string, env?: NodeJS.ProcessEnv): string;
export interface SetupSummary {
    id: string;
    title: string;
    root: string;
    scope: RegistryScope;
    registry: string;
    dryRun: boolean;
    files: number;
    chunks: number;
    bytes: number;
    ms: number;
    /** registered as searched from every directory (`--everywhere`) */ everywhere: boolean;
    skipped: ScanSkipped;
    /** files left out only because of their type (extension -> count) */ otherTypes: Record<string, number>;
    /** document files (docx, xlsx, pdf, csv) found, by extension: they are read by the extraction phase, not counted in `chunks` of a dry run */ extractable: Record<string, number>;
    /** a real add: how the extraction of those went */ extraction?: ExtractPhaseSummary;
    /** a real add, only when a `graph` block applies: the entity-graph step */ graph?: GraphSummary;
    /** a real add, only when a top-level `metadata` block applies: the metadata step */ metadata?: MetaSummary;
    /** a real add, only when a top-level `pdfCopy` block applies: the PDF-copy step (Word files rendered to PDF, their passages given the page of the copy) */ pdfCopy?: PdfCopySummary;
    /** only when this library is NOT searched from the directory `add` ran in: what a question there still searches */ fromHere?: {
        cwd: string;
        searches: string[];
    };
    extensions: string[];
    exclude: string[];
    gitWorkTree: boolean;
    /** Dry run only: the directory is over a cap; the numbers are lower bounds and a real add needs `force`. */
    overCap?: string;
}
export interface RefreshSummary {
    graph?: GraphSummary;
    extraction?: ExtractPhaseSummary; /** only when a `metadata` block applies to the library */
    metadata?: MetaSummary; /** only when a `pdfCopy` block applies to the library */
    pdfCopy?: PdfCopySummary; /** only when an enabled, refused or invalid `vision` block applies to the library: the page-reading step */
    pageRead?: PageReadSummary;
    id: string;
    root?: string;
    files: number;
    chunks: number;
    reparsed: number;
    reused: number;
    removed: number;
    ms: number;
    skipped?: ScanSkipped;
    otherTypes?: Record<string, number>;
    error?: string;
}
export interface RemoveSummary {
    id: string;
    removedFrom: string[];
    indexDeleted: boolean;
}
interface Common {
    cwd?: string;
    env?: NodeJS.ProcessEnv; /** tests/embedders: the built-in snapshot to assume (null = none) */
    builtinDir?: string | null; /** use this configuration instead of reading the configuration files (embedders that build theirs in code) */
    config?: LibrarianConfig; /** limit the call to the libraries with exactly these ids (allow.ts, the choke point): any other library does not exist for it; add / remove / scope are refused, refresh and scope description see only these */
    allowedCorpora?: readonly string[];
}
export interface AddCorpusOptions extends Common {
    path: string;
    id?: string;
    title?: string;
    extensions?: string[] | string;
    exclude?: string[] | string;
    /** where to register it: 'global' (default, ~/.cortex/corpora.json) or 'project' (<root>/.cortex/corpora.json, read when you work from that directory) */
    scope?: RegistryScope;
    /** In scope from every directory, not only from inside this folder (a company-wide library such as SOPs). Default false. */
    everywhere?: boolean;
    /** Preview only: validate, scan and count; write nothing (no registry, no index, no directory). */
    dryRun?: boolean;
    /** Allow a directory over the caps (5,000 files / 200 MB of text). */
    force?: boolean;
    /** A real add extracts the document files (docx, xlsx, pdf, csv) first: called after each file. */
    onProgress?: (p: ExtractProgress) => void;
    /** called after each Word file the PDF-copy step looked at (only with a `pdfCopy` block) */
    onPdfCopyProgress?: (p: PdfCopyProgress) => void;
}
export declare function addCorpus(o: AddCorpusOptions): Promise<SetupSummary>;
export interface RemoveCorpusOptions extends Common {
    deleteIndex?: boolean;
}
/** Unregister a corpus (from every registry file that lists it). Never touches the documents; with `deleteIndex` also deletes the librarian's own index for it. The built-in docs cannot be removed. */
export declare function removeCorpus(id: string, o?: RemoveCorpusOptions): Promise<RemoveSummary>;
export interface RefreshCorpusOptions extends Common {
    force?: boolean; /** called after each page the page-reading step tried (only with an enabled `vision` block) */
    onPageReadProgress?: (p: PageReadProgress) => void; /** called after each Word file the PDF-copy step looked at (only with a `pdfCopy` block) */
    onPdfCopyProgress?: (p: PdfCopyProgress) => void; /** called once when another process holds the library's index lock and this call starts to wait for it */
    onLockWait?: LockOptions['onWait'];
}
/** Incrementally re-index one corpus (or every corpus when no id is given): only files whose size/mtime changed are re-read. A library another process is indexing is waited for (the index lock; `LIBRARIAN_LOCK_WAIT_SEC`, default 120 s): the second run then finds everything it would do already done. */
export declare function refreshCorpus(id?: string, o?: RefreshCorpusOptions): Promise<RefreshSummary[]>;
export interface ScopeDescription {
    cwd: string;
    reason: Scope['reason'];
    corpora: Array<{
        id: string;
        title: string;
        root?: string;
        builtin?: true;
        everywhere?: true;
        inScope: boolean; /** only for an agent: a library marked sensitive, whose folder is not told */
        sensitive?: true;
    }>;
    message: string;
}
/** What a question asked from `cwd` (no --corpus, no --all) would search. Read-only: allowed even under LIBRARIAN_READONLY. */
export declare function describeScope(cwd?: string, o?: Common): ScopeDescription;
export interface ScopeChange {
    id: string;
    everywhere: boolean;
    changed: boolean;
    root?: string;
    registry: string[];
    message: string;
}
/** Make an EXISTING library searched from every directory (`everywhere` true) or only from inside its own folder (false) — without removing and re-adding it. The rest of the entry is kept as it was. */
export declare function setCorpusScope(id: string, everywhere: boolean, o?: Common): Promise<ScopeChange>;
export declare function formatSetupSummary(s: SetupSummary): string;
/** "not indexed (file types this version does not read): 191 .docx, 85 .pdf …" — empty when there is nothing to say. */
export declare function formatOtherTypes(t: Record<string, number> | undefined, readTypes?: readonly string[]): string;
/** The two plain lines every add ends with: where this library will be searched from, and the exact ways to reach it from elsewhere. */
export declare function scopeNote(s: Pick<SetupSummary, 'id' | 'root' | 'scope' | 'everywhere' | 'dryRun' | 'fromHere'>): [string, string];
export declare function formatRefresh(r: RefreshSummary): string;
export declare function formatScope(d: ScopeDescription): string;
export declare function formatScopeChange(r: ScopeChange): string;
