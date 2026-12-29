import { type Answer } from './answer.js';
import { type CorpusConfig, type LibrarianConfig } from './config.js';
import type { LocalOpts } from './embed/localEmbedder.js';
import { type Hit } from './retrieve.js';
import { type RerankInfo } from './rerank.js';
import type { RedactionNotice } from './redact/index.js';
import { type Guarding, type Reader, type Viewer } from './redaction.js';
import { type Exclusion } from './exclude.js';
import type { EntityResult, GraphView, RelatedResult } from './graphTypes.js';
import type { MetaFilter } from './metaTypes.js';
/** The libraries whose names, entities and file names may be shown to this reader: a library marked `sensitive` is nothing for an agent (its reader is a hosted model). */
export declare function openToReader(cfg: LibrarianConfig, ids: readonly string[], reader: Reader | undefined): string[];
/** The passages as this reader may see them, numbered again; withheld ones are not in the list (the tally counts them). */
export declare function shownTo(cfg: LibrarianConfig, hits: readonly Hit[], g: Guarding, reader: Reader): Hit[];
export interface ListedCorpus {
    id: string;
    title: string;
    paths: string[];
    builtin?: true; /** only when the configuration has set-up corpora (any `root`): the directory this corpus was made from */
    root?: string; /** only when the configuration has set-up corpora: is it searched by default from the current directory? */
    inScope?: boolean; /** only when the configuration has set-up corpora: true = searched from every directory (added with --everywhere / `scope <id> --everywhere`) */
    everywhere?: boolean;
}
export interface SearchOptions {
    corpus?: string;
    k?: number;
    perFile?: number; /** words only: no semantic leg, no sgrep process (fast, deterministic) */
    lexical?: boolean; /** search every corpus the default rule would reach, whatever the directory */
    all?: boolean; /** the working directory to scope from (default: process.cwd() at call time) */
    cwd?: string; /** (programmatic API) take this many passages per library, at most 60, before `refine` and the cut to `k` (default: k) */
    pool?: number; /** (programmatic API) applied to the merged candidates, best first, BEFORE the cut to `k` (the dedupe by document); returns the ones to keep, in the same order, and may set `alsoIn`. With a reranker that answers (`searchAsync` / `ask`) it is applied to the reranked order (0.13.2) */
    refine?: (hits: Hit[]) => Hit[]; /** only passages of documents whose metadata matches (a library without a `metadata` block has none: it is left out, and `note` says so); the field names are NOT checked here (the faces check them) */
    meta?: MetaFilter; /** (`search`, `searchAsync` and `ask`) who reads the result: the passages are then masked or withheld by the redaction policy for that reader. Absent = the caller is this program and gets the passages as they are (requests to models are guarded either way) */
    reader?: Reader; /** internal: the policy and tally of the operation that called */
    guarding?: Guarding; /** `exclude`: the documents left out of this call, from `Library.exclusion` */
    excluding?: Exclusion | undefined;
}
export interface Better {
    corpus: string;
    title: string;
    rel: string; /** share of the question's rarity mass its words cover there */
    cover: number; /** true = not a BETTER match: the out-of-scope built-in docs match the question about as well as what was searched (named so a user library never hides them) */
    also?: true;
}
export interface Library {
    cfg: LibrarianConfig;
    list(opts?: {
        cwd?: string;
    }): ListedCorpus[];
    search(query: string, opts?: SearchOptions): Hit[]; /** the same search for a caller that can await, with the neural embedding leg when an `embedding` block applies to a library (see retrieve.ts searchAsync); without one the passages are exactly those of `search`. `note` is present only when a block applies and its leg did not fully answer. */
    searchAsync(query: string, opts?: SearchOptions): Promise<{
        hits: Hit[];
        note?: string; /** only when something was masked or withheld */
        redaction?: RedactionNotice; /** only when a top-level `rerank` block is configured: how the reranking went (see rerank.ts); the passages are then in blend order when `order` is `blend` */
        rerank?: RerankInfo;
    }>; /** which libraries a search with these options reads, and which registered ones it does not (scope) */
    plan(opts?: {
        corpus?: string;
        all?: boolean;
        cwd?: string;
    }): SearchPlan; /** when the passages found are weak and a library that was NOT searched here (the built-in docs included) matches the question clearly better: where to ask instead */
    better(query: string, hits: Hit[], plan: SearchPlan, excluding?: Exclusion): Better | null; /** what `exclude` names, for one call with these options: hand it to `searchAsync` / `ask` (as `excluding`), `better`, `pending` and `graph`. Undefined = nothing to leave out */
    exclusion(names: readonly string[] | undefined, opts?: Pick<SearchOptions, 'corpus' | 'all' | 'cwd' | 'reader' | 'guarding'>): Exclusion | undefined; /** the searched libraries that hold document files (docx, xlsx, pdf, csv) with no up-to-date extraction yet: a search never extracts them, `nexus-librarian index` does */
    pending(plan: SearchPlan, excluding?: Exclusion): PendingExtraction[]; /** the small graph and the related documents of passages a search returned (only for a library with a usable `graph` block; null = none of the searched libraries has one: no graph field is shown) */
    graph(hits: Hit[], plan: SearchPlan, viewer?: Viewer, excluding?: Exclusion): GraphView | null; /** one entity of the libraries with a `graph` block, by id or by name (README: "Optional entity graph (rules)"); `only` limits it to these library ids */
    entity(ref: string, only?: readonly string[], viewer?: Viewer): EntityResult; /** the entities and related documents of a document (`<library>:<path>` or the path) or of one passage of it (`...:<line>` or `...:<first>-<last>`) */
    related(target: string, only?: readonly string[], viewer?: Viewer): RelatedResult;
    ask(query: string, opts?: Omit<SearchOptions, 'perFile'>): Promise<{
        answer: Answer;
        hits: Hit[];
        plan: SearchPlan;
        better: Better | null; /** only when something was masked or withheld */
        redaction?: RedactionNotice; /** only when an `embedding` block applies and its leg did not fully answer, or a configured reranker did not answer */
        note?: string; /** only when a top-level `rerank` block is configured */
        rerank?: RerankInfo;
    }>;
}
/** Is `inner` the same directory as `outer` or below it? */
export declare function isInside(outer: string, inner: string): boolean;
export interface Scope {
    corpora: CorpusConfig[]; /** 'directory' = the user's corpora that apply here; 'all' = --all (every registered library, the built-in docs included); 'builtin' = none of the user's corpora applies here (or there are none), so only the built-in docs (when present) */
    reason: 'directory' | 'all' | 'builtin';
}
/** The default-search rule (one place; the CLI, the MCP tools, `list` and `describeScope` all call it).
 *   1. `all`  → EVERY registered library, the built-in docs included (0.1.2; before, the built-in docs were left out whenever the user had a library of their own).
 *   2. else the user corpora whose `root` contains `cwd` (deepest root first) plus every corpus WITHOUT a root (an older hand-written entry is always in scope).
 *   3. if that is empty → only the built-in docs (when present). A project's documents do not answer questions asked from an unrelated directory; `--all` reaches them.
 *  For a configuration with no `root` anywhere, rule 2 is exactly "every user corpus" and rule 3 "the built-in docs when there is no user corpus": identical to the earlier behaviour. */
export declare function resolveScope(cfg: LibrarianConfig, cwd?: string, all?: boolean): Scope;
/** Document files of a library that a search could not read because `index` has not extracted them yet. */
export interface PendingExtraction {
    corpus: string;
    pending: number;
    total: number;
}
/** One library in a search plan. */
export interface PlanEntry {
    id: string;
    title: string;
    root?: string;
    builtin?: true;
    everywhere?: true;
}
/** What one search reads (`searched`) and which registered libraries it does NOT read because they are out of scope here (`notSearched`; the built-in docs are listed too, marked built-in). */
export interface SearchPlan {
    searched: PlanEntry[];
    notSearched: PlanEntry[];
    reason: Scope['reason'] | 'corpus';
}
/** The scope of ONE search, as data: the same rule `resolveScope` applies, plus the registered libraries it leaves out. */
export declare function planSearch(cfg: LibrarianConfig, opts?: {
    corpus?: string;
    all?: boolean;
    cwd?: string;
}): SearchPlan;
/** The plain lines that say what a search read and what it did not, in the wording of the face that shows them ('cli' = flags, 'tool' = the MCP arguments). Nothing to say about libraries that were not left out: one line. */
export declare function describePlan(plan: SearchPlan, how?: 'cli' | 'tool', better?: Better | null, pending?: PendingExtraction[]): string[];
/** The machine-readable form of a plan, shared by the CLI --json output and the MCP tools: which libraries were read and which registered ones were not (built-in marked). */
export declare function planJson(plan: SearchPlan, hidden?: ReadonlySet<string>): {
    searched: string[];
    notSearched: Array<{
        id: string;
        root?: string;
        builtin?: true;
        sensitive?: true;
    }>;
};
/** `rerankFetch`: the `fetch` the reranker call uses (tests inject a fake; default: the global one). */
export interface OpenLibraryOptions {
    rerankFetch?: typeof fetch; /** how the built-in embedder is run (hosts: where its worker file is; tests: a stand-in runtime) */
    local?: LocalOpts;
}
export declare function openLibrary(cfg?: LibrarianConfig, env?: NodeJS.ProcessEnv, lo?: OpenLibraryOptions): Library;
/** The text of an answer as this reader may see it, and the parts of it that are composed from guarded text (a face that checks the printed whole leaves those alone). The sources' paths are checked on their own, then the
 *  lines are composed from the checked parts. */
export declare function answerForReader(a: Answer, g: Guarding, reader: Reader): {
    text: string;
    parts: string[];
};
export declare function formatAnswer(a: Answer): string;
