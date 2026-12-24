import { type LibrarianConfig } from './config.js';
import { type AnswerLeg, type LevelSummary, type PoolReport } from './levelReport.js';
import { type NeuralReport } from './neural.js';
import { type RerankReport } from './rerank.js';
import type { GraphReport } from './graphTypes.js';
import { type SgrepResolution } from './sgrep.js';
import { type ExtractionCoverage } from './coverage.js';
import { type PdfCopyReport } from './pdfCopyPhase.js';
import { type VisionReport } from './pageReadPhase.js';
export interface LibraryStatus {
    id: string;
    title: string; /** the folder it was made from (absent for a hand-written entry) */
    root?: string;
    builtin?: true; /** only for an agent: a library marked sensitive; its folder, and everything that would name a path, is left out */
    sensitive?: true;
    /** searched by a question asked from the working directory (no --corpus, no --all) */ inScope: boolean;
    /** searched from every directory: added with --everywhere, or a hand-written entry with no folder */ everywhere: boolean;
    /** files and passages in the stored index; null = not indexed yet (it is built on the first search) */ files: number | null;
    passages: number | null;
    /** ISO time the stored index was last rewritten; null = not indexed yet */ lastIndexed: string | null;
    /** files in its folder left out only because of their type (extension -> count); absent for the built-in docs and hand-written entries */ otherTypes?: Record<string, number>;
    /** only when the library holds document files (docx, xlsx, pdf, csv): per type how many were extracted, failed, protected, skipped or are still waiting for `index`, and the pages without a text layer */ extraction?: ExtractionCoverage;
    /** 1 = word matching, plus sgrep when it is installed; 2 = the neural embedding leg is ready too. Nothing is run to find out (`doctor` runs the probes); levelNote is the text of the `level:` line */ level: 1 | 2;
    levelNote: string;
    /** how answers are made for this library: extractive, or a model at a host (and whether that host is this machine or a private network); a sensitive library never gets a non-private endpoint */ answerLeg: AnswerLeg;
    /** what is not set up for this library (sgrep, an `embedding` block, an answer model), one short phrase each */ notConfigured: string[];
    /** one line on how to reach the next level */ nextLevel: string;
    /** only when an `embedding` block applies (or is switched off) */ neural?: NeuralReport;
    /** 0.13.1, only when a candidate depth is configured (`wordDepth`, `fusedDepth`, `embedding.depth`): the values in effect */ pool?: PoolReport;
    /** only when a `metadata` block applies and not zero: files a search finds whose metadata is not read yet (a search never reads it): run `nexus-librarian index <id>` */ metadataUnread?: number;
    /** only when a `pdfCopy` block applies: how many Word files have a PDF copy (nothing is run; `doctor` asks the converter for its version) */ pdfCopy?: PdfCopyReport;
    /** only when a `vision` block applies: reading scanned pages: off / on (not asked here) / refused / invalid, the host and whether it is private, the model, and the pages without a text layer, read, and that the next refresh would send (nothing is run; `doctor` asks the endpoint) */ vision?: VisionReport;
    /** only when NO `graph` block applies and a `graph.json` is on disk from an earlier configuration: its path (it is not used) */ graphLeftover?: string;
    /** only when a `graph` block applies: the entity graph (built / absent / stale / off / invalid, how many entities, relations and documents, when, whether a cap cut it; nothing is made here: `index` makes it) */ graph?: GraphReport;
    /** only when the library names an sgrep path (`semantic.sgrepPath`, or the `sgrepPath` option of `createLibrarian`): the binary in use, where it was found, and whether the path named was usable */ sgrep?: SgrepResolution;
}
export interface StatusReport {
    cwd: string;
    registered: number;
    searchedHere: number;
    libraries: LibraryStatus[]; /** the install as a whole (the lowest level, how answers are made, what is not configured, the next step); absent when no library is registered */
    levelSummary?: LevelSummary; /** only when a top-level `rerank` block is configured: its settings, host and whether the host is private (nothing is probed here; `doctor` asks the endpoint) */
    rerank?: RerankReport;
}
export interface StatusOptions {
    env?: NodeJS.ProcessEnv;
    builtinDir?: string | null; /** report only the libraries with exactly these ids (allow.ts, the choke point); the others are not in the report, not counted and not named */
    allowedCorpora?: readonly string[]; /** skip the two folder walks (file types left out, extraction coverage): `otherTypes` and `extraction` are then absent. Used by the programmatic `list()`; the default is the full report of `nexus-librarian status`. */
    light?: boolean;
}
export declare function libraryStatus(cwd?: string, o?: StatusOptions, cfg?: LibrarianConfig): StatusReport;
export declare function formatStatus(r: StatusReport): string;
