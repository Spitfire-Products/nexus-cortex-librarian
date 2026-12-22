import { type Chunk } from './chunk.js';
import { type CorpusConfig } from './config.js';
/** One file of the index. A TEXT file has only (mtimeMs, size, chunks). A file of an extracted type (docx, xlsx, pdf, csv) is written by the extraction phase (extractPhase.ts, `nexus-librarian index`), never by a search, and also records how
 *  the extraction went: `hash` = SHA-256 of the source bytes, `extractor` = who read it, `status` / `reason` = the outcome (ok, partial, empty, protected, failed:corrupt, ...), `mirror` = the text file sgrep sees, `pages` = PDF pages seen / without a text layer. */
export interface FileEntry {
    mtimeMs: number;
    size: number;
    chunks: Chunk[];
    extractor?: {
        id: string;
        version: string;
    };
    hash?: string;
    status?: string;
    reason?: string;
    mirror?: string;
    pages?: {
        total: number;
        noText: number;
        sparse?: number;
        cut?: number;
    };
    textTruncated?: true; /** only a text file's entry: the rule version of its line ranges (CHUNK_RULE_VERSION) */
    chunkv?: number; /** only a Markdown entry whose passages show a comment, an anchor or a leading `---` because it is code or not front matter: the rules of mdHygiene.ts have been applied to it */
    mdv?: number; /** only a Markdown entry whose file opens with a `---` line: the MD_HYGIENE_VERSION under which its top was last cut or checked */
    fmv?: number; /** only with a `pdfCopy` block: the key of the PDF copy and mapping this entry's chunks were last given their pages from (pdfCopyPhase.ts); an entry without it (or with another one) is mapped again by the next `index` */
    pdfStamp?: string; /** only with an enabled `vision` block, once pages of this PDF that have no text layer were read from their pictures (pageReadPhase.ts): the key of that reading (so it is made again only when it changes), the model, how many of those pages are covered (blank pages included), the pages that hold text, and the status and reason the extraction had given, kept to put back when the reading is switched off */
    pageRead?: {
        stamp: string;
        model: string;
        done: number;
        pages: number[];
        plain: {
            status: string;
            reason?: string;
        };
    }; /** rule version of the page / range stamping of the chunks (chunk.ts); an entry with an older one is re-chunked from the extraction cache by the next `index` run */
    locv?: number;
}
/** Bump when the way a chunk's location (page range, sheet range) is computed changes: 2 = pages without text no longer appear in a passage's page range (0.2.1). */
export declare const LOC_RULE_VERSION = 2;
/** Rule version of the line ranges of a TEXT file's chunks (chunk.ts). 2 (0.8.1): the `end` of every pack after the first in one section is its own last line (0.1 to 0.8.0 stored an `end` too large, and a `start` that missed blank lines). A text entry without this stamp, or with an older one, is re-read and re-chunked by the next build (search or `index`); nothing is deleted and no extracted file is touched. */
export declare const CHUNK_RULE_VERSION = 2;
/** Version 2 (0.2.0) added `extractor` and `hash` to FileEntry. A version 1 index is ignored and rebuilt; it is never an error. */
export declare const INDEX_VERSION = 2;
export interface IndexFile {
    version: 2;
    corpus: string;
    builtAt: number;
    files: Record<string, FileEntry>;
    key?: string;
}
export interface CorpusIndex {
    corpus: CorpusConfig;
    chunks: Chunk[];
    reused: number;
    reparsed: number;
    removed: number;
    /** files of an extracted type in the corpus, and how many of them have no up-to-date extraction yet (a search never extracts: `nexus-librarian index` does) */ extractTotal: number;
    pending: number;
    /** only for a library written by hand that holds a link whose real path leaves the library: the path of each such link inside the library. They are skipped, never indexed (listFilesDetailed) */ skippedLinks?: string[];
}
/** The files of a library and the links it does NOT follow. A library SET UP by `add` (it has a `root`) is walked by the safe scanner: no symlinks at all. A library written by hand (`paths` only) keeps following a link that stays inside its own
 *  folders, but a link whose real path leaves every folder of the library (a file or folder somewhere else on the machine) is skipped and named in `skippedLinks` (the path inside the library, `rel`), as `add` would never have followed it:
 *  the text of a file outside the library is never indexed, so it can never be searched, answered from or opened by any face (CLI, MCP, the programmatic API, HTTP). */
export declare function listFilesDetailed(corpus: CorpusConfig): {
    files: string[];
    skippedLinks: string[];
};
/** The one line that names the links a hand-written library does not follow (the doctor report and `index` print it). */
export declare function formatSkippedLinks(links: readonly string[]): string;
export declare function listFiles(corpus: CorpusConfig): string[];
export declare function indexPath(storeDir: string, corpusId: string): string;
/** `<store>/<corpus-id>/pdfcopy`: the PDF copies of the library's Word files (pdfCopyPhase.ts). It is the librarian's own folder and never part of a library: a file in it is not listed, extracted or indexed (no twin hit for a Word file). */
export declare const pdfCopyDir: (storeDir: string, corpusId: string) => string;
export declare const isUnderDir: (dir: string, f: string) => boolean;
/** Counters the tests (and `eval`) read to prove the caches work; resetCaches() clears them with the caches. */
export declare const perf: {
    indexReads: number;
    indexWrites: number;
    bm25Builds: number;
};
/** Forget the in-memory index of one corpus (the extraction phase rewrote its index file). */
export declare function forgetIndex(storeDir: string, corpusId: string): void;
export declare function resetCaches(): void;
/** The index build as a generator: it yields after every file it had to re-chunk, so an async driver can give the event loop back (an in-process MCP server must not freeze the TUI). The sync buildIndex drives it to the end. */
/** Read the stored index; null when there is none, it is unreadable, or it is not version 2 (a version 1 index from 0.1.x is rebuilt). */
export declare function readIndexFile(file: string): IndexFile | null;
export declare function writeIndexFile(file: string, corpus: CorpusConfig, files: Record<string, FileEntry>): void;
export declare function buildIndex(corpus: CorpusConfig, storeDir: string): CorpusIndex;
/** The same build, giving the event loop back every ~`sliceMs` of work. */
export declare function buildIndexAsync(corpus: CorpusConfig, storeDir: string, sliceMs?: number): Promise<CorpusIndex>;
