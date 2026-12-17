import { type LibrarianConfig } from './config.js';
import { type DoctorReport } from './doctor.js';
import type { DocumentInfo, DocumentMeta, MetaFilter } from './metaTypes.js';
/** The version of the shapes in this file. It changes only when a shape changes in a way that can break a caller (see the promise above). */
export declare const CONTRACT_VERSION = 1;
/** Where a passage of an extracted document (Word, Excel, PDF, CSV) sits in the original file. */
export interface HitLocation {
    /** the page (PDF: exact; Word: approximate, from the last saved layout); absent when the file records none */ page?: number;
    /** the last page when the passage runs across a page break */ pageEnd?: number;
    /** the headings above the passage, outermost first (Word) */ headingPath?: string[];
    /** the sheet name (Excel; CSV: the file name) */ sheet?: string;
    /** the cell range on that sheet, for example `A12:F18` */ range?: string;
    /** true when the text came from character recognition (not available in this version) */ ocr?: boolean;
    /** absolute path of the original file */ src: string;
}
/** Where to open the original: the file, the page or the sheet and range, and one plain sentence for a person. */
export interface HitOpen {
    /** absolute path of the original file */
    path: string;
    /** the page to open, when the passage has one */
    page?: number;
    /** the sheet to open (Excel; CSV: the file name) */
    sheet?: string;
    /** the cell range to select on that sheet, for example `A12:F18` */
    range?: string;
    /** one sentence for a person, for example `Open Manual.pdf at page 7.` */
    hint: string;
}
/** One passage found in a library. */
export interface LibrarianHit {
    /** 1-based rank in the result */ n: number;
    /** id of the library the passage is in */ corpus: string;
    /** absolute path of the file the passage is in: the original document, never its extracted text copy */ file: string;
    /** the path of `file` relative to the library's folder (`file` is absolute) */ rel: string;
    /** the section heading trail above the passage, `A › B › C`; an empty string when the file has none there */ heading: string;
    /** first line of the passage (of `file`; for an extracted document, of its extracted text) */ start: number;
    /** last line of the passage */ end: number;
    /** the passage text, at most about 1200 characters */ text: string;
    /** fused ranking score (higher is better, rounded to 5 decimals); comparable within one result, not across questions or libraries of different sizes */ score: number;
    /** a stable key of the DOCUMENT the passage is in: the path of the original file relative to the library's folder (never the path of an extracted text copy). Two hits with the same `corpus` and `docKey` are from one document: use it to dedupe. */ docKey: string;
    /** which search legs found it: `bm25` = the question's words, `semantic` = meaning (sgrep or neural embeddings) */ via: Array<'bm25' | 'semantic'>;
    /** share, 0 to 1, of the question's rarity mass the passage's own words cover (0 = found by meaning only) */ cover: number;
    /** only a passage of an extracted document: where it sits in the original */ loc?: HitLocation;
    /** only with `loc`: the citation to show, for example `Quality Manual.pdf, p.7` or `Parts.xlsx › Parts!A12:F18` */ cite?: string;
    /** only with `loc`: where to open the original (the same as `Librarian.open(hit)` without `headingPath`) */ open?: HitOpen;
    /** only with `dedupe: 'stem'`, and only when siblings were folded into this hit: their paths relative to the library's folder (for example `Manual.pdf` for a hit on `Manual.docx`) */ alsoIn?: string[];
    /** only when a `metadata` block applies to the library and `refresh` has read the document: its document metadata (doc_id, revision, status ... with the source of each field and the fields that held only placeholder text) */ meta?: DocumentMeta;
}
/** Document files of a library that are not extracted yet: a search never extracts them, `refresh` does. */
export interface NotExtracted {
    /** id of the library */
    corpus: string;
    /** document files waiting for `refresh()` */
    pending: number;
    /** document files in the library */
    total: number;
}
/** The answer of `search()`. */
export interface SearchResult {
    /** the question as given */ query: string;
    /** the passages, best first, at most 20 */ hits: LibrarianHit[];
    /** ids of the libraries that were read */ searched: string[];
    /** ids of the libraries visible to this Librarian that were left out because they are out of scope from the working directory (the same list as `notSearched` in `search --json`, ids only). Always empty with an allow-list, and when `corpus` / `filter` name the libraries. Never names a library the allow-list hides. */ notSearched: string[];
    /** present only when a configured neural embedding leg did not fully answer: what happened and what answered instead */ note?: string;
    /** present only when document files in the searched libraries are not extracted yet (their text cannot be found until `refresh`) */ notExtracted?: NotExtracted[];
    /** present only when a library that was not read matches the question clearly better: `{ corpus, file }` */ better?: {
        corpus: string;
        file: string;
    };
}
/** One source of an answer: a numbered passage, the `[n]` in the answer text. */
export interface AnswerSource {
    /** the number the answer cites as `[n]` */
    n: number;
    /** path of the file relative to the library's folder */
    rel: string;
    /** the section heading trail above the passage */
    heading: string;
    /** first line of the passage (of the extracted text for a Word / Excel / PDF / CSV file) */
    start: number;
    /** last line of the passage */
    end: number;
    /** only for a Word / Excel / PDF / CSV passage: where it sits in the original */
    loc?: HitLocation;
    /** only with `loc`: the citation to show */
    cite?: string;
    /** only with `loc`: where to open the original */
    open?: HitOpen;
}
/** The answer text and how it was made. */
export interface AnswerBody {
    /** the answer, with `[n]` citations */ text: string;
    /** `extractive` = the best sentences of the passages (no model); `model` = written by the configured answer model */ mode: 'extractive' | 'model';
    /** the numbered passages the answer may cite */ sources: AnswerSource[];
    /** present only when something worth saying happened (the answer model was unreachable, a library is marked sensitive) */ note?: string;
}
/** The answer of `answer()`: the same as `nexus-librarian ask --json`, plus `query`. */
export interface AnswerResult {
    /** the question as given */
    query: string;
    /** the answer text and how it was made */
    answer: AnswerBody;
    /** the same list as `answer.sources` */
    sources: AnswerSource[];
    /** the passages the answer was made from */
    hits: LibrarianHit[];
    /** ids of the libraries that were read */
    searched: string[];
    /** ids of the visible libraries left out because they are out of scope here (as in `SearchResult`) */
    notSearched: string[];
    /** only when document files in the searched libraries are not extracted yet */
    notExtracted?: NotExtracted[];
    /** only when a library that was not read matches the question clearly better */
    better?: {
        corpus: string;
        file: string;
    };
    /** only when a configured neural embedding leg did not fully answer */
    note?: string;
}
/** One library, as `list()` shows it. */
export interface LibraryInfo {
    /** the library id: what `corpus` and `allowedCorpora` name */
    id: string;
    /** the title it was given (the id when it has none) */
    title: string;
    /** the folders it reads */
    paths: string[];
    /** the folder it was set up from (absent for a hand-written entry and for the built-in docs) */
    root?: string;
    /** true for the built-in nexus-cortex documentation */
    builtin?: true;
    /** searched by a question that names no library: always true with an allow-list (the list is the scope); without one, the directory rule of the CLI applies */
    inScope: boolean;
    /** searched from every directory */
    everywhere: boolean;
    /** files in the stored index; null = not indexed yet (it is built on the first search) */
    files: number | null;
    /** passages in the stored index; null = not indexed yet */
    chunks: number | null;
    /** ISO time the stored index was last written; null = not indexed yet */
    lastIndexed: string | null;
    /** 1 = word matching (plus sgrep when it is installed), 2 = the neural embedding leg is ready too; nothing is run to find out (`doctor` runs the probes) */
    level: 1 | 2;
    /** the text behind `level`, for example `word matching + sgrep installed` */
    levelNote: string;
    /** present (true) only when the library is marked sensitive: passages are never sent to an answer model outside this machine or a private network */
    sensitive?: true;
    /** present only when a `metadata` block applies to the library: the sources it reads, the fields it fills (a filter may name these) and any mistake found in the block */
    metadata?: {
        sources: string[];
        fields: string[];
        problems?: string[];
    };
}
/** Where to open the original of a hit. */
export interface OpenTarget {
    /** absolute path of the original file */
    path: string;
    /** the page to open, when the passage has one */
    page?: number;
    /** the sheet to open */
    sheet?: string;
    /** the cell range to select on that sheet */
    range?: string;
    /** the headings above the passage, outermost first (Word, and text files with headings) */
    headingPath?: string[];
    /** one sentence for a person */
    hint: string;
}
/** What `refresh()` did to one library. */
export interface RefreshResult {
    /** the library id */ id: string;
    /** files in the index after the refresh (text and document files) */ files: number;
    /** document files (Word, Excel, PDF, CSV) read in this run */ extracted: number;
    /** files that were already up to date and not read again */ unchanged: number;
    /** passages that can be found now */ chunks: number;
    /** document files that yielded no text (failed, password-protected, unsupported, skipped, or empty), plus files that could not be read */ unreadable: number;
    /** milliseconds the refresh took */ ms: number;
    /** present only when a `metadata` block applies to the library: what the metadata step did (`refresh` prints it as `<id>: metadata read for N of M documents (P with placeholders, Q without a block)`) */
    metadata?: RefreshMetadata;
}
/** What the metadata step of a refresh did to one library. */
export interface RefreshMetadata {
    /** documents in the library */ documents: number;
    /** documents with a header block (or sidecar data): N of `documents` */ read: number;
    /** documents where template text stood in for a value */ withPlaceholders: number;
    /** documents with no header block */ withoutBlock: number;
    /** documents whose stored reading was current: nothing was read for them */ unchanged: number;
    /** documents whose file was opened in this run */ opened: number;
    /** mistakes in the metadata block or in a sidecar file */ problems?: string[];
}
/** What `doctor()` returns: the JSON of `nexus-librarian doctor --json`, limited to the libraries visible to this Librarian (with an allow-list `configRead` is an empty list). */
export type DoctorResult = DoctorReport;
/** Options of `search()` and `answer()`. Keys the API does not know are ignored; none of them can reach a library outside the allow-list. */
export interface LibrarianSearchOptions {
    /** how many passages, 1 to 20 (default 6; more than 20 is cut to 20) */ k?: number;
    /** search ONE library (an id visible to this Librarian, else `unknown_corpus`) */ corpus?: string;
    /** words only: skip the semantic search (faster, deterministic) */ lexical?: boolean;
    /** without an allow-list: search every registered library whatever the directory (the CLI's `--all`). With one it changes nothing: the allow-list already is the whole scope. */ all?: boolean;
    /** What to do with several passages of one document (or of twin files of one document). `none` (default): nothing, the result is the ranked passages as they are. `document`: keep only the best passage of each original file. `stem`: keep only the best passage of each file-name stem within a library, so `Manual.docx` and `Manual.pdf` count once; the siblings that were folded are named in the kept hit's `alsoIn`. Applied after ranking and before the cut to `k`, over a wider candidate list (up to three times `k`, at most 60 per library; the retrieval itself offers about 20 per library). */ dedupe?: 'none' | 'document' | 'stem';
    /** narrow the search; give `corpus` OR `filter.corpora`, not both. `corpora`: search only these libraries (each must be visible, else `unknown_corpus`); `[]` searches nothing. `meta`: only passages of documents whose metadata matches, for example `{ revision: 'B', status: ['effective', 'in_review'], effective_date: { from: '2025-01-01' } }` (a value is compared after the normalisation the stored value went through; a list means any of them; every field given must match; a library with no `metadata` block cannot match and is named in `note`; a field name that no visible library reads is `invalid_argument`). */ filter?: {
        corpora?: readonly string[];
        meta?: MetaFilter;
    };
}
/** Options of `documents()`. */
export interface DocumentsOptions {
    /** only the documents whose metadata matches (the same `meta` filter as `search`) */ filter?: {
        meta?: MetaFilter;
    };
    /** the order: a field name (`'effective_date'`, a metadata field, or `'rel'`, `'size'`, `'mtime'`, `'corpus'`; a leading `-` is descending) or `{ by, dir }`. Rows with no value come last. Default: library, then path. */ sort?: string | {
        by: string;
        dir?: 'asc' | 'desc';
    };
    /** without an allow-list and without a library id: every registered library whatever the directory (as `all` of `search`) */ all?: boolean;
}
/** The options of `createLibrarian()`. */
export interface LibrarianOptions {
    /** The library ids this Librarian may see (exact equality: no patterns, no prefixes, no case folding). Every other library does not exist for it: it cannot be named, listed, searched, answered from,
     *  refreshed or detected. An empty array allows NOTHING. An id that names no registered library is accepted and matches nothing (the process may start before its library exists). Absent = no restriction. */
    allowedCorpora?: readonly string[];
    /** Use this configuration object instead of reading the configuration files. By default (see `isolated`) it is used ALONE: the global registry (`~/.cortex/corpora.json`), a project file, `$LIBRARIAN_CONFIG` and the built-in `cortex-docs` are not consulted. */
    config?: LibrarianConfig | undefined;
    /** Use this configuration FILE (same format as `corpora.json`; a relative path is taken from `cwd`) instead of the usual files. It is read again on every call, so a library added to it later becomes visible; a file that cannot be read is a `failed` error. Give `config` or `configFile`, not both. */
    configFile?: string;
    /** `true` (the default whenever `config` or `configFile` is given): the configuration given is ALL there is; nothing is merged in from the global registry or a project file, and the built-in `cortex-docs` is there only if the configuration lists it. `false`: the old merged view, the given configuration laid on top of the usual files. With neither `config` nor `configFile` the usual files are read, merged, exactly as the CLI reads them (`isolated: true` is then an error). */
    isolated?: boolean;
    /** The sgrep binary to use for semantic search: tried before the configuration's `semantic.sgrepPath`, `$SGREP`, `~/.cortex/bin`, `~/.local/bin` and `/usr/local/bin` (the first that exists and is executable wins). For a self-contained serving directory. `doctor()` says which one was used. */
    sgrepPath?: string;
    /** The environment (default `process.env`): `HOME` / `CORTEX_HOME`, `LIBRARIAN_*`, the API key variable an answer or embedding block names. */
    env?: NodeJS.ProcessEnv;
    /** The working directory the configuration is read from, and the directory the default scope is judged from when there is no allow-list (default: `process.cwd()` at the time of each call). */
    cwd?: string;
}
/** The Librarian. Every method returns plain data or throws a `LibrarianError`. */
export interface Librarian {
    /** The libraries visible to this Librarian, with their state. Reads each library's stored index header: call it when you need it, not per request. */
    list(): Promise<LibraryInfo[]>;
    /** Passages that cover `query`. Uses the same search as the CLI and the MCP tools, plus the neural embedding leg when one is configured. Default scope: every library on the allow-list; without a list, the CLI's directory rule (see `all`). */
    search(query: string, opts?: LibrarianSearchOptions): Promise<SearchResult>;
    /** A cited answer to `query` (extractive unless an answer model is configured). Same options and scope as `search`. */
    answer(query: string, opts?: LibrarianSearchOptions): Promise<AnswerResult>;
    /** Where to open the original of a hit from `search()`. A pure function of the hit: reads no document. Refuses a hit of a library this Librarian cannot see (`unknown_corpus`) and a hit whose file is not inside that library (`invalid_argument`). */
    open(hit: LibrarianHit): OpenTarget;
    /** Re-read one library: extracts new and changed document files, re-indexes changed text files. It only reads documents and writes the librarian's own index. No change events: it returns when done. */
    refresh(id: string): Promise<RefreshResult>;
    /** Is semantic search answering? `doctor()` = every visible library in scope; `doctor(id)` = one. */
    doctor(id?: string): Promise<DoctorResult>;
    /** The register of a library: one row per ORIGINAL document (a Word, PDF, Excel, CSV or text file) with its path, size, change time and, when a `metadata` block applies, its metadata. `documents(id)` = one library; without an id the libraries a search would read (every library on the allow-list; without one, the CLI's directory rule). Reads the stored index and the stored metadata, opens no document. */
    documents(corpusId?: string, opts?: DocumentsOptions): Promise<DocumentInfo[]>;
}
/** Create a Librarian. See `LibrarianOptions`. Nothing is read or indexed until a method is called. Instances are independent: each keeps its own copy of its allow-list, and instances with different lists in one process cannot see each other's libraries. */
export declare function createLibrarian(opts?: LibrarianOptions): Librarian;
