// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The PROGRAMMATIC API (contract v1): `createLibrarian()` returns an object with async methods that return plain JSON-shaped data, for a program that embeds the librarian in its own process
 *  (a search server per department, an agent tool, a back-office script) and wants shapes it can rely on. It is a thin layer over the same core as the CLI and the MCP tools (`openLibrary`,
 *  `searchAsync`, `refreshCorpus`, `doctorReportAsync`), so it finds what they find.
 *
 *  THE PROMISE (semver): within the 0.x minor releases the shapes below only GAIN optional fields. Nothing is removed, renamed or given another type; a breaking change raises CONTRACT_VERSION
 *  and is announced in the README. tests/contract/contract.v1.test.ts holds golden JSON of every shape and fails when a key disappears or changes type.
 *
 *  THE ALLOW-LIST (`allowedCorpora`): a Librarian limited to some library ids sees ONLY those libraries; every other one does not exist for it (allow.ts has the mechanism and its limits). */
import fs from 'node:fs';
import path from 'node:path';
import { normalizeAllowList, restrictConfig, unknownCorpusError } from './allow.js';
import { openAt } from './cite.js';
import { pdfCopyDir, pdfCopyPathFor } from './pdfCopyStore.js';
import type { ChunkLoc } from './chunk.js';
import { applySgrepPath, configFiles, loadConfig, loadConfigFile, mergeConfigs, storeRoot, type LibrarianConfig } from './config.js';
import os from 'node:os';
import { doctorReportAsync, type DoctorReport } from './doctor.js';
import { LibrarianError } from './errors.js';
import { isInside, openLibrary, openToReader } from './library.js';
import { guardDocuments, guarding, type Reader, type Viewer } from './redaction.js';
import type { RedactionNotice } from './redact/index.js';
import { poolFor, refineBy } from './perDocument.js';
import { excludeProblem } from './exclude.js';
import { oneHitPerDocument } from './copies.js';
import type { Hit } from './retrieve.js';
import type { RerankInfo } from './rerank.js';
import { answerReads, type Answer } from './answer.js';
import type { EntityResult, GraphEdge, GraphNode, RelatedDoc, RelatedResult } from './graphTypes.js';
import { graphActive } from './graphQuery.js';
import { refreshCorpus, SetupError } from './setup.js';
import { libraryStatus } from './status.js';
import { embedIndex, type EmbedIndexResult, type RateLimitWait } from './neural.js';
import { verifyAdopt, type AdoptResult } from './embed/adopt.js';
import { embeddingStatusOf, type EmbeddingStatus } from './embed/embeddingStatus.js';
import { coldWaitOf, getLocalEmbedder, releaseLocalEmbedders, DEFAULT_LOAD_TIMEOUT_MS, type LocalOpts } from './embed/localEmbedder.js';
import { toEmbedError, resolveEmbedding } from './embed.js';
import { LibraryBusyError, withLibraryLock } from './lock.js';
import { isReadOnly } from './setup.js';
import type { AnswerLeg } from './levelReport.js';
import { copyMeta, listDocuments, metaFieldsOf } from './documents.js';
import { resolveMetadata } from './metaConfig.js';
import { validateMetaFilter } from './metaFilter.js';
import type { DocumentInfo, DocumentMeta, MetaFilter } from './metaTypes.js';

/** The version of the shapes in this file. It changes only when a shape changes in a way that can break a caller (see the promise above). */
export const CONTRACT_VERSION = 1;

// ---- the data shapes ------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Where a passage of an extracted document (Word, Excel, PDF, CSV) sits in the original file. */
export interface HitLocation {
  /** the page (PDF: exact; Word: approximate, from the last saved layout, or exact for the PDF copy when `pageSource` is `pdf-copy`); absent when the file records none */ page?: number;
  /** the last page when the passage runs across a page break */ pageEnd?: number;
  /** only a Word passage of a library with a `pdfCopy` block that `refresh` has rendered: where `page` comes from. `pdf-copy` = the page of the PDF copy LibreOffice made of the file (which can differ from the page Word itself shows); `word` = the page the Word file itself recorded (with `pages: 'fallback'`) */ pageSource?: 'pdf-copy' | 'word';
  /** only a Word passage that is the file's header / footer text, with `pageSource: 'pdf-copy'`: `header`. Its page is page 1 of the PDF copy and is exact (no passage of the body holds it) */ kind?: 'header';
  /** only with `pageSource: 'pdf-copy'`: true = the page is a guess (too few of the passage's own words were found in the copy, or none: the page of its neighbour was taken) */ pageApprox?: boolean;
  /** the headings above the passage, outermost first (Word) */ headingPath?: string[];
  /** the sheet name (Excel; CSV: the file name) */ sheet?: string;
  /** the cell range on that sheet, for example `A12:F18` */ range?: string;
  /** true when the text of the passage was read from a picture of a scanned page by a vision model (a library with an enabled `vision` block): the citation says `(OCR)`, and about 5 percent of such words can be wrong */ ocr?: boolean;
  /** only with `ocr`: the name of the model that read the page */ readBy?: string;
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
  /** only `pdf-copy`: `path` is the PDF copy of the Word file (inside the librarian's own store), and `page` is a page of THAT copy */
  kind?: 'pdf-copy';
  /** only with `kind`: absolute path of the Word file the copy was made of (the document of record) */
  original?: string;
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
  /** which search legs found it: `bm25` = the question's words, `semantic` = meaning (sgrep or neural embeddings) */ via: Array<'bm25' | 'semantic'>; /** 0.12.0, only with a reranker that answered: `rerank` marks a passage the search itself would not have returned (a neural score under `semanticMin`, or found only by the second word pass) that the reranker ranked above a passage the search did return. Absent on every other hit. */ admittedBy?: 'rerank';
  /** share, 0 to 1, of the question's rarity mass the passage's own words cover (0 = found by meaning only) */ cover: number;
  /** only a passage of an extracted document: where it sits in the original */ loc?: HitLocation;
  /** the citation to show, ALWAYS present: for a passage of an extracted document `Quality Manual.pdf, p.7`, `Parts.xlsx › Parts!A12:F18`, or `Control of Documents.docx, p.3 (PDF copy)` (the page is a page of the PDF copy of the Word file); for a text passage `Notes.md › Section heading`, or `Notes.md, lines 12-20` when it has no heading */ cite: string;
  /** only with `loc`: where to open the original (the same as `Librarian.open(hit)` without `headingPath`) */ open?: HitOpen;
  /** only with `dedupe: 'stem'`, and only when siblings were folded into this hit: their paths relative to the library's folder (for example `Manual.pdf` for a hit on `Manual.docx`) */ alsoIn?: string[];
  /** only in a `search` result: the PDF copies of this text file that are the same document and are not listed again (same document number, same revision, the same text apart from layout); `allCopies: true` lists them */ copies?: string[];
  /** only when a `metadata` block applies to the library and `refresh` has read the document: its document metadata (doc_id, revision, status ... with the source of each field and the fields that held only placeholder text) */ meta?: DocumentMeta;
  /** only when a top-level `rerank` block is configured and the reranker scored this passage: its own score (the scale is the endpoint's, 0 to 1 or a logit: only the order of the scores means something). `score` stays the fused score, and the hits are in the order `SearchResult.rerank.order` names. */ rerankScore?: number;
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
  /** present only when a configured neural embedding leg did not fully answer, or a configured reranker did not answer: what happened and what answered instead */ note?: string;
  /** present only when a top-level `rerank` block is configured: how the reranking went and the order the hits are in (`blend` = the fused top passages reordered by the reranker blended with the fused order, or, with `blendBy: "similarity"`, with their meaning similarity; `fused` = untouched, with `reason`) */ rerank?: RerankInfo;
  /** present only when document files in the searched libraries are not extracted yet (their text cannot be found until `refresh`) */ notExtracted?: NotExtracted[];
  /** present only when something was masked or withheld by the redaction policy: counts by class and kind and one sentence, never a value */ redaction?: RedactionNotice;
  /** present only when a library that was not read matches the question clearly better: `{ corpus, file }` */ better?: { corpus: string; file: string };
  /** (0.15.1) present only when `exclude` held names that match no file of the libraries searched of which the reader is shown at least one passage */ excludedUnknown?: string[];
  /** present only when a searched library has a `graph` block that is not switched off: the small graph of the things named in the passages (nodes found in a passage have `hit: true`) */ graph?: { nodes: GraphNode[]; edges: GraphEdge[] };
  /** present only with `graph`: the other documents that share the most things with the passages, best first (at most 8) */ related?: RelatedDoc[];
  /** present only with `graph`, and only when a searched library has a block but no usable graph yet (not made, or made by other rules): what to do */ graphNote?: string;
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
  /** the citation to show, always present (see `LibrarianHit.cite`) */
  cite: string;
  /** only with `loc`: where to open the original */
  open?: HitOpen;
}
/** The answer text and how it was made. */
export interface AnswerBody {
  /** the answer, with `[n]` citations */ text: string;
  /** `extractive` = the best sentences of the passages (no model); `model` = written by the configured answer model */ mode: 'extractive' | 'model';
  /** the numbered passages the answer may cite: for a model's answer those it was sent (`hits` holds every passage found) */ sources: AnswerSource[];
  /** present only when something worth saying happened (the answer model was unreachable, a library is marked sensitive) */ note?: string;
}
/** The answer of `answer()`: the same as `nexus-librarian ask --json`, plus `query`. */
export interface AnswerResult {
  /** present only when something was masked or withheld by the redaction policy */
  redaction?: RedactionNotice;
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
  better?: { corpus: string; file: string };
  /** only when a configured neural embedding leg did not fully answer, or a configured reranker did not answer */
  note?: string;
  /** only when a top-level `rerank` block is configured (see `SearchResult.rerank`) */
  rerank?: RerankInfo;
  /** (0.15.1) see `SearchResult.excludedUnknown` */
  excludedUnknown?: string[];
  /** only when a searched library has a `graph` block (see `SearchResult.graph`); the answer is written from the passages alone, the graph is never part of it */
  graph?: { nodes: GraphNode[]; edges: GraphEdge[] };
  /** only with `graph` (see `SearchResult.related`) */ related?: RelatedDoc[];
  /** only with `graph` (see `SearchResult.graphNote`) */ graphNote?: string;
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
  /** how answers are made for this library: `extractive` (no model), or `model` at a host (no URL, no key) with whether that host is this machine or a private network; a sensitive library never gets a non-private endpoint (`why: 'sensitive'`) */
  answerLeg: AnswerLeg;
  /** what is not set up for this library (sgrep, an `embedding` block, an answer model), one short phrase each; empty when everything this package offers is set up */
  notConfigured: string[];
  /** one line on how to reach the next level */
  nextLevel: string;
  /** present (true) only when the library is marked sensitive: passages are never sent to an answer model outside this machine or a private network */
  sensitive?: true;
  /** present only when a `vision` block applies to the library: reading its scanned pages. `on` = enabled and allowed (nothing is asked of the endpoint here: `doctor()` does that), `off` = the block says no, `refused` = the privacy rules refuse the endpoint, `invalid` = the block has mistakes (nothing is sent in the last two). */
  vision?: { state: 'off' | 'on' | 'refused' | 'invalid'; /** the host of the endpoint (no port) and whether it is this machine or a private network */ host?: string; private?: boolean; model?: string; /** why off / refused / invalid */ reason?: string };
  /** present only when a `metadata` block applies to the library: the sources it reads, the fields it fills (a filter may name these) and any mistake found in the block */
  metadata?: { sources: string[]; fields: string[]; problems?: string[] };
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
  /** only `pdf-copy`: `path` is the PDF copy of a Word file and `page` a page of THAT copy */
  kind?: 'pdf-copy';
  /** only with `kind`: the Word file the copy was made of */
  original?: string;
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
  /** present only when a `pdfCopy` block applies to the library: what the PDF-copy step did (`refresh` prints it as `<id>: pdf copies: N of M Word files rendered (...)`) */
  pdfCopy?: RefreshPdfCopy;
  /** present only when a `graph` block applies to the library: what the entity-graph step did (`refresh` prints it as `<id>: entity graph made: N entities, M relations, K documents (...)`) */
  graph?: RefreshGraph;
  /** present only when an enabled, refused or invalid `vision` block applies to the library: what the page-reading step did (`refresh` prints it as `<id>: page reading: N pages without a text layer in M files: ...`) */
  pageRead?: RefreshPageRead;
}
/** What the entity-graph step of a refresh did to one library. */
export interface RefreshGraph {
  /** `built` = made now; `unchanged` = nothing it is made from changed; `invalid` = the block cannot be used (`reason`); `failed` = it could not be made (`reason`) */ state: 'built' | 'unchanged' | 'invalid' | 'failed'; reason?: string;
  entities: number; relations: number; /** the files of the library */ documents: number; /** document numbers that are cited but are not files of the library */ citedNumbers?: number; mentions: number;
  /** documents the rules read in this run, and documents whose earlier findings were kept */ reextracted: number; reused: number;
  /** true when `maxEntities` or `maxRelations` DROPPED something: `dropped` says what */ truncated: boolean; dropped?: { entities?: { kept: number; total: number }; relations?: { kept: number; total: number } };
  /** only when some entities name more passages than `maxMentions`: they list only their first `max` (their true counts are kept); not a truncation */ mentionsCut?: { entities: number; max: number };
  /** patterns that were refused or ran out of time */ problems?: string[];
}
/** What the page-reading step of a refresh did to one library: scanned pages (PDF pages with no text layer) read from their pictures by a vision model. */
export interface RefreshPageRead {
  /** `on` = the step ran; `refused` = the privacy rules refused the endpoint; `invalid` = the block has mistakes (nothing was sent in the last two) */ state: 'on' | 'refused' | 'invalid';
  /** the endpoint host (no port), whether it is this machine or a private network, and the model */ host?: string; private?: boolean; model?: string;
  /** why `refused` / `invalid`, or why the run could not go on (no rasteriser) */ reason?: string;
  /** PDF files with pages that have no text layer, and those pages */ files: number; pagesNoText: number;
  /** pages sent to the endpoint in this run (requests made), the ones the reader accepted (it answered, with a text or an error: 0 with `sent` above 0 = the reader did not answer at all and no page was counted as an attempt), and the ones read */ sent: number; accepted?: number; read: number;
  /** pages read earlier, not sent again */ cached: number;
  /** failed now (tried again by the next refresh, 3 attempts in all) and pages that gave up */ failed: number; gaveUp: number;
  /** left unread because their file has more pages than `maxPages`, and pages that wait for the next run (beyond `maxPagesPerRun`, or the run stopped) */ skipped: number; deferred: number;
  /** of the pages read, those with nothing on them, and those with `[?]` marks (words the reader could not make out) */ blank: number; unsure: number;
  /** PDF files whose pages could not be looked at (an unreadable PDF, or one that changed since it was extracted) */ unreadable: number;
  /** `present` or `absent` (no pdftoppm: install poppler-utils) */ rasteriser: 'present' | 'absent';
  /** why the run stopped early */ stopped?: string;
  /** seconds the step took */ seconds: number;
}
/** What the PDF-copy step of a refresh did to one library. */
export interface RefreshPdfCopy {
  /** Word files of the library */ words: number;
  /** of them with a PDF copy in place */ rendered: number;
  /** rendered in this run (the others needed no converter run) */ converted: number;
  /** already rendered and current */ unchanged: number;
  /** whose conversion failed (a failed file is tried again by every refresh, up to 3 attempts) */ failed: number;
  /** of the failed: the ones that used their 3 attempts, or whose Word file is unreadable: left alone until the file changes or a forced index */ gaveUp: number;
  /** without a copy because the converter is absent (or this runtime cannot read PDF files) */ absent: number;
  /** not rendered yet */ pending: number;
  /** passages located in their copy with confidence / passages of the rendered files / passages with a guessed page */ mapped: number; passages: number; approx: number;
  /** `present` or `absent` (no LibreOffice found) */ converter: 'present' | 'absent';
  /** soffice processes started for the conversions (one per chunk of at most 25 files) */ batches: number;
  /** only when the Word files name fonts and a converter is present: how many distinct fonts, and the ones with no metric-compatible face on this server (with the number of documents that name each), so a person can tell whether the page numbers can differ from Word's. `unresolved` is all of them; `installable` (a known free face exists: `equivalent` names it, install it), `needsAlias` (0.6.3: that face is already installed but fontconfig does not map this name to it: an alias in the fonts.conf fixes it), `noFreeEquivalent` (none exists: Tahoma, Segoe UI ...: no server can fix these page numbers) and `notKnown` (no claim) split it, and are present when `state` is `unresolved` */ fonts?: { state: 'ok' | 'unresolved' | 'unavailable'; checked: number; unresolved: Array<{ name: string; documents: number; resolvedTo?: string }>; installable?: Array<{ name: string; documents: number; resolvedTo?: string; equivalent: string }>; needsAlias?: Array<{ name: string; documents: number; resolvedTo?: string; equivalent: string }>; noFreeEquivalent?: Array<{ name: string; documents: number; resolvedTo?: string }>; notKnown?: Array<{ name: string; documents: number; resolvedTo?: string }>; reason?: string };
  /** mistakes in the `pdfCopy` block */ problems?: string[];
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
  /** how many passages, 1 to 20 (default 6; more than 20 is cut to 20). `answer()` without it takes `answer.passages` of the configuration when that is set (0.13.0) */ k?: number;
  /** search ONE library (an id visible to this Librarian, else `unknown_corpus`) */ corpus?: string;
  /** words only: skip the semantic search (faster, deterministic) */ lexical?: boolean;
  /** without an allow-list: search every registered library whatever the directory (the CLI's `--all`). With one it changes nothing: the allow-list already is the whole scope. */ all?: boolean;
  /** `search` only: a text file and its PDF copy that are one document are listed once, with `copies` on the hit; `true` lists both, as before 0.14.4. */ allCopies?: boolean;
  /** What to do with several passages of one document (or of twin files of one document). `none` (default): nothing, the result is the ranked passages as they are. `document`: keep only the best passage of each original file. `stem`: keep only the best passage of each file-name stem within a library, so `Manual.docx` and `Manual.pdf` count once; the siblings that were folded are named in the kept hit's `alsoIn`. Applied after ranking (with a reranker that answers: after it, to the reranked order; 0.13.2) and before the cut to `k`, over a wider candidate list (up to three times `k`, at most 60 per library; the retrieval itself offers about 20 per library). */ dedupe?: 'none' | 'document' | 'stem';
  /** How many passages of ONE document to keep (a whole number, 1 to 20). With `dedupe` set the default is 1 (the best passage of each document, as before); without `dedupe` and without `perDocument` nothing is limited. `perDocument: 3` keeps up to the 3 best passages of each original file, still best first and in score order across documents. With `dedupe: 'stem'` a document is the file-name stem within a library: `Manual.docx` and `Manual.pdf` count ONCE, the copy of the best passage is the one whose passages are kept (up to `perDocument` of them), the twin is folded away and named in `alsoIn` of each kept hit. Every hit carries `docKey`: hits with the same `corpus` and `docKey` are from one document. The candidate list is widened to `perDocument` times the usual (up to three times `k`, at most 60 per library; the retrieval itself offers about 20 per library, so a small `k` with a large `perDocument` may return fewer passages than asked). */ perDocument?: number;
  /** narrow the search; give `corpus` OR `filter.corpora`, not both. `corpora`: search only these libraries (each must be visible, else `unknown_corpus`); `[]` searches nothing. `meta`: only passages of documents whose metadata matches, for example `{ revision: 'B', status: ['effective', 'in_review'], effective_date: { from: '2025-01-01' } }` (a value is compared after the normalisation the stored value went through; a list means any of them; every field given must match; a library with no `metadata` block cannot match and is named in `note`; a field name that no visible library reads is `invalid_argument`). */ filter?: { corpora?: readonly string[]; meta?: MetaFilter };
  /** (0.15.1) documents to leave out of THIS call, at most 500: each is a path as the results give it (`rel` / `docKey`), or `<library id>:<path>`; a path without an id names that path in every library searched. The call behaves as if those files were not in the library. Twin files (`X.docx` / `X.pdf`) are left out only when each is named. A name matches a file only when the reader is shown at least one passage of it; every other name (no such file, a withheld one, one with no passage) is listed in `excludedUnknown`; it is not an error. */
  exclude?: readonly string[];
}

/** Options of `documents()`. */
export interface DocumentsOptions {
  /** only the documents whose metadata matches (the same `meta` filter as `search`) */ filter?: { meta?: MetaFilter };
  /** the order: a field name (`'effective_date'`, a metadata field, or `'rel'`, `'size'`, `'mtime'`, `'corpus'`; a leading `-` is descending) or `{ by, dir }`. Rows with no value come last. Default: library, then path. */ sort?: string | { by: string; dir?: 'asc' | 'desc' };
  /** without an allow-list and without a library id: every registered library whatever the directory (as `all` of `search`) */ all?: boolean;
}

/** What `embed()` did for one library (the numbers `nexus-librarian index` prints). */
export interface EmbedResult {
  id: string; /** none = no embedding block applies; off / invalid = a block that is not used; up-to-date = nothing to embed; embedded = vectors were built; failed = it stopped (what was embedded is kept); refused = it needs a decision (an endpoint outside private networks) */ state: EmbedIndexResult['state'];
  /** unique passages (by content) */ total: number; /** vectors carried over unchanged */ reused: number; /** vectors made now */ embedded: number; ms: number; /** the lines the command line prints, the fix included */ lines: string[];
}
/** What `verifyAdopt()` found: see `nexus-librarian index <library> --verify-adopt`. `adopted` = every sampled row was byte for byte the stored row and the vector file now names the built-in embedder; `differs` = nothing was changed, rebuild with `embed(id, { force: true })`. */
export type VerifyAdoptResult = Omit<AdoptResult, 'corpus' | 'exitCode'> & { id: string };
/** `embeddingStatus()`: per library, the state of the neural leg and, for the built-in embedder, the files and runtime found, the hashes, the vectors and what is loaded. */
export type EmbeddingStatusResult = EmbeddingStatus;
/** What `prepare()` loaded. */
export interface PrepareResult { id: string; /** runtime and version, `onnxruntime-node@1.31.1` */ runtime: string; modelFile: string; modelBytes: number; modelSha256: string; tokenizerSha256: string; /** ms to create the model session */ loadMs: number; /** ms to hash the two files */ hashMs: number; /** resident memory of the whole process, in MB */ rssMb: number }

/** The options of `createLibrarian()`. */
export interface LibrarianOptions {
  /** Who reads what `search()` and `answer()` return. With it the passages are masked or withheld by the redaction policy for that reader (`person` = a key holder over HTTP, `agent` = a hosted model). Without it the passages are returned as they are: the caller is a program of this install. Requests to models are guarded either way. */
  reader?: Reader;
  /** Advanced, for `"provider": "local"` (the built-in embedder): `workerFile` = where `embedWorker.js` is when the package's dist folder is not beside the running code (a bundled host); `runtimeFrom` = the file the "where the librarian is installed" lookup of onnxruntime-node starts from. The defaults are right for an installed package. */
  localEmbedder?: LocalOpts;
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
  /** Build or refresh the neural vectors of one library (what `nexus-librarian index <id>` does after reading the documents): embeds the passages that have no vector yet and reuses the others; `force` embeds everything again. Call `refresh(id)` first when documents changed. Needs an `embedding` block; with none the state is `none`. An interrupted or failed run keeps what it embedded. One indexer per library at a time (the index lock); a busy library is a `failed` error. A `sensitive` library is never sent to an endpoint outside private networks; an endpoint outside them is `refused` here (use `nexus-librarian index --yes`). */
  embed(id: string, opts?: { force?: boolean; onProgress?: (p: { done: number; total: number; ms: number }) => void; /** 0.13.0: called before each wait for a rate limit of the endpoint */ onWait?: (w: RateLimitWait) => void }): Promise<EmbedResult>;
  /** For `"provider": "local"`: keep an index that was built through an embedding service when the built-in embedder reproduces it. A sample of up to 20 stored passages is embedded again and compared with the stored rows byte for byte; when all are identical ONLY the meta file is rewritten (`adopted`), otherwise nothing changes (`differs`, `unusable`). Never automatic. */
  verifyAdopt(id: string): Promise<VerifyAdoptResult>;
  /** The neural leg of each visible library (or of one): provider, model, the files and runtime found and where it looked, the hashes recorded against the ones found, the number of vectors, whether they need to be rebuilt and why, and the load time and resident memory when the model is loaded. Loads nothing; with `hash: true` it reads the two model files once to compare their hashes. */
  embeddingStatus(id?: string, opts?: { hash?: boolean }): Promise<EmbeddingStatusResult[]>;
  /** For `"provider": "local"`: load the model now (a server calls this at start-up) instead of on the first question. Resolves when it is ready; a missing runtime or file is a `failed` error whose message says what to do. */
  prepare(id: string): Promise<PrepareResult>;
  /** The register of a library: one row per ORIGINAL document (a Word, PDF, Excel, CSV or text file) with its path, size, change time and, when a `metadata` block applies, its metadata. `documents(id)` = one library; without an id the libraries a search would read (every library on the allow-list; without one, the CLI's directory rule). Reads the stored index and the stored metadata, opens no document. */
  documents(corpusId?: string, opts?: DocumentsOptions): Promise<DocumentInfo[]>;
  /** One thing the entity graph knows, by id (`<library>:<kind>:<name>`, as in a search result's `graph.nodes`) or by name (a name, an alias, an abbreviation): what it is connected to, the documents and passages that name it. Only when a `graph` block is configured and the graph is made (`refresh`); otherwise the empty result with a `note`. `corpus` limits the lookup to one visible library (an id that is not visible is `unknown_corpus`). A library outside the allow-list has no entity here. */
  entity(ref: string, opts?: { corpus?: string }): Promise<EntityResult>;
  /** The things the graph finds in a document (`<library>:<path inside the library>` or the path) or one passage of it (`...:<line>` or `...:<first>-<last>`) and the other documents that share them. Same conditions as `entity`. */
  related(target: string, opts?: { corpus?: string }): Promise<RelatedResult>;
  /** Let go of what this Librarian started: for `"provider": "local"` the built-in embedder (its worker thread and the model in memory), unless another open Librarian of this process uses the same model file (the embedder is shared per model file;
   *  the LAST one to close releases it). A script should `await librarian.close()` before it ends; a host that never calls it keeps a live server as before. Safe to call twice; the Librarian still works afterwards (a later search starts the model again). Nothing to release without a built-in embedder. */
  close(): Promise<void>;
}

// ---- helpers ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const invalid = (message: string): LibrarianError => new LibrarianError('invalid_argument', message);

/** Any failure becomes a LibrarianError: the typed ones pass, the setup errors map to a code, anything else is `failed` with its message. */
function toLibrarianError(e: unknown): LibrarianError {
  if (e instanceof LibrarianError) return e;
  if (e instanceof SetupError) {
    return new LibrarianError(e.code === 'read-only' ? 'read_only' : 'failed', e.message);   // (the only setup operation the API exposes is a refresh: a folder that is gone, an index that cannot be written ... are `failed`)
  }
  return new LibrarianError('failed', `Failed: ${(e as Error)?.message ?? String(e)}`);
}
async function guard<T>(fn: () => T | Promise<T>): Promise<T> { try { return await fn(); } catch (e) { throw toLibrarianError(e); } }
function guardSync<T>(fn: () => T): T { try { return fn(); } catch (e) { throw toLibrarianError(e); } }

const MAX_QUERY = 2000;
function checkQuery(q: unknown): string {
  if (typeof q !== 'string') throw invalid('query must be a string.');
  if (!q.trim()) throw invalid('query must not be empty.');
  if (q.length > MAX_QUERY) throw invalid(`query must be at most ${MAX_QUERY} characters.`);
  return q;
}
interface Parsed { k?: number; corpus?: string; lexical: boolean; all: boolean; corpora?: string[]; dedupe: 'none' | 'document' | 'stem'; perDocument?: number; meta?: unknown; allCopies?: true; exclude?: string[] }
function parseOptions(o: unknown): Parsed {
  if (o === undefined) return { lexical: false, all: false, dedupe: 'none' };
  if (typeof o !== 'object' || o === null || Array.isArray(o)) throw invalid('options must be an object.');
  const r = o as Record<string, unknown>; const out: Parsed = { lexical: false, all: false, dedupe: 'none' };
  if (r['k'] !== undefined) { if (typeof r['k'] !== 'number' || !Number.isInteger(r['k']) || r['k'] < 1) throw invalid('k must be a whole number of at least 1.'); out.k = Math.min(r['k'], 20); }
  if (r['corpus'] !== undefined) { if (typeof r['corpus'] !== 'string' || r['corpus'] === '') throw invalid('corpus must be a library id (a non-empty string).'); out.corpus = r['corpus']; }
  if (r['lexical'] !== undefined) { if (typeof r['lexical'] !== 'boolean') throw invalid('lexical must be true or false.'); out.lexical = r['lexical']; }
  if (r['all'] !== undefined) { if (typeof r['all'] !== 'boolean') throw invalid('all must be true or false.'); out.all = r['all']; }
  if (r['dedupe'] !== undefined) { if (r['dedupe'] !== 'none' && r['dedupe'] !== 'document' && r['dedupe'] !== 'stem') throw invalid("dedupe must be 'none', 'document' or 'stem'."); out.dedupe = r['dedupe']; }
  if (r['allCopies'] !== undefined) { if (typeof r['allCopies'] !== 'boolean') throw invalid('allCopies must be true or false.'); if (r['allCopies']) out.allCopies = true; }
  if (r['perDocument'] !== undefined) { if (typeof r['perDocument'] !== 'number' || !Number.isInteger(r['perDocument']) || r['perDocument'] < 1) throw invalid('perDocument must be a whole number of at least 1.'); out.perDocument = Math.min(r['perDocument'], 20); }
  if (r['filter'] !== undefined) {
    const f = r['filter']; if (typeof f !== 'object' || f === null || Array.isArray(f)) throw invalid('filter must be an object.');
    const c = (f as Record<string, unknown>)['corpora'];
    if (c !== undefined) { if (!Array.isArray(c) || c.some((x) => typeof x !== 'string')) throw invalid('filter.corpora must be an array of library ids.'); out.corpora = [...(c as string[])]; }
    const m = (f as Record<string, unknown>)['meta']; if (m !== undefined) out.meta = m;   // (checked against the libraries' fields in `search`, which knows them)
  }
  if (r['exclude'] !== undefined) { const why = excludeProblem(r['exclude']); if (why) throw invalid(why); out.exclude = [...(r['exclude'] as string[])]; }
  if (out.corpus !== undefined && out.corpora !== undefined) throw invalid('give corpus or filter.corpora, not both.');
  return out;
}

// copies with only the contract's keys: nothing the core adds later leaks into the JSON by accident, and the caller can never reach the core's cached objects through a result
const copyLoc = (l: ChunkLoc): HitLocation => ({ ...(l.page !== undefined ? { page: l.page } : {}), ...(l.pageEnd !== undefined ? { pageEnd: l.pageEnd } : {}), ...(l.headingPath ? { headingPath: [...l.headingPath] } : {}), ...(l.sheet !== undefined ? { sheet: l.sheet } : {}), ...(l.range !== undefined ? { range: l.range } : {}), ...(l.ocr ? { ocr: true } : {}), ...(l.ocr && l.readBy ? { readBy: l.readBy } : {}), ...(l.pageSource ? { pageSource: l.pageSource } : {}), ...(l.pageApprox ? { pageApprox: true } : {}), ...(l.kind ? { kind: l.kind } : {}), src: l.src });
const copyOpen = (o: NonNullable<Hit['open']>): HitOpen => ({ path: o.path, ...(o.page !== undefined ? { page: o.page } : {}), ...(o.sheet !== undefined ? { sheet: o.sheet } : {}), ...(o.range !== undefined ? { range: o.range } : {}), hint: o.hint, ...(o.kind ? { kind: o.kind } : {}), ...(o.original !== undefined ? { original: o.original } : {}) });
/** The citation of a passage that has no location in an extracted document (a text file): its heading trail when it has one, else its lines. Never empty. */
const textCite = (rel: string, heading: string, start: number, end: number): string => (heading ? `${rel} › ${heading}` : `${rel}, lines ${start}-${end}`);
const toHit = (h: Hit): LibrarianHit => ({ n: h.n, corpus: h.corpus, file: h.file, rel: h.rel, heading: h.heading, start: h.start, end: h.end, text: h.text, score: h.score, docKey: h.rel, via: [...h.via], cover: h.cover, ...(h.admittedBy ? { admittedBy: h.admittedBy } : {}), ...(h.loc ? { loc: copyLoc(h.loc) } : {}), cite: h.cite ?? textCite(h.rel, h.heading, h.start, h.end), ...(h.open ? { open: copyOpen(h.open) } : {}), ...(h.alsoIn?.length ? { alsoIn: [...h.alsoIn] } : {}), ...(h.copies?.length ? { copies: [...h.copies] } : {}), ...(h.meta ? { meta: copyMeta(h.meta) } : {}), ...(h.rerankScore !== undefined ? { rerankScore: h.rerankScore } : {}) });

const toSource = (s: Answer['sources'][number]): AnswerSource => ({ n: s.n, rel: s.rel, heading: s.heading, start: s.start, end: s.end, ...(s.loc ? { loc: copyLoc(s.loc) } : {}), cite: s.cite ?? textCite(s.rel, s.heading, s.start, s.end), ...(s.open ? { open: copyOpen(s.open) } : {}) });
const toNotExtracted = (p: Array<{ corpus: string; pending: number; total: number }>): { notExtracted?: NotExtracted[] } => (p.length ? { notExtracted: p.map((x) => ({ corpus: x.corpus, pending: x.pending, total: x.total })) } : {});

/** The Word file a copy inside the library's folder of copies was made of: the copy's path without that folder and without `.pdf`, under one of the library's folders; undefined when no such file exists. */
function originalOfCopy(lib: { root?: string; paths: readonly string[] }, copies: string, real: string): string | undefined {
  const rel = path.relative(copies, real).replace(/\.pdf$/i, ''); if (!rel || rel.split(path.sep)[0] === '_external') return undefined;
  for (const r of [...(lib.root ? [lib.root] : []), ...lib.paths]) { const c = path.join(r, rel); try { if (fs.statSync(c).isFile()) return c; } catch { /* not there */ } }
  return undefined;
}

/** The real path when it can be resolved, else the lexical one. */
const canon = (p: string): string => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

// ---- the factory --------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Create a Librarian. See `LibrarianOptions`. Nothing is read or indexed until a method is called. Instances are independent: each keeps its own copy of its allow-list, and instances with different lists in one process cannot see each other's libraries. */
export function createLibrarian(opts: LibrarianOptions = {}): Librarian {
  if (typeof opts !== 'object' || opts === null) throw invalid('options must be an object.');
  const allowed = normalizeAllowList(opts.allowedCorpora);   // a frozen copy, taken now
  const explicit = opts.config; const env = opts.env ?? process.env; const cwd = opts.cwd;
  const here = (): string => cwd ?? process.cwd();
  const home = (): string => env.CORTEX_HOME || env.HOME || os.homedir();
  const given = (p: unknown, what: string): string => { if (typeof p !== 'string' || !p.trim()) throw invalid(`${what} must be a non-empty path.`); const t = p.trim(); return t === '~' || t.startsWith('~/') ? path.join(home(), t.slice(1)) : path.resolve(here(), t); };
  if (explicit !== undefined && opts.configFile !== undefined) throw invalid('give config or configFile, not both.');
  if (explicit !== undefined && (typeof explicit !== 'object' || explicit === null || !Array.isArray(explicit.corpora))) throw invalid('config must be a configuration object with a corpora array.');
  if (opts.isolated !== undefined && typeof opts.isolated !== 'boolean') throw invalid('isolated must be true or false.');
  const hasSource = explicit !== undefined || opts.configFile !== undefined;
  if (opts.isolated === true && !hasSource) throw invalid('isolated needs a config or a configFile to be isolated to.');
  const isolated = opts.isolated ?? hasSource;
  /** the options of openLibrary: how the built-in embedder is run */
  /** this instance names itself as an owner of the embedder it uses, so `close()` can release it when no other instance still uses the same model file */
  const owner = {}; const localOpts: LocalOpts = { ...(opts.localEmbedder ?? {}), owner };
  const lo = (): { local?: LocalOpts } => ({ local: localOpts });
  const sgrepPath = opts.sgrepPath === undefined ? undefined : given(opts.sgrepPath, 'sgrepPath');
  const fileOf = (): string | undefined => (opts.configFile === undefined ? undefined : given(opts.configFile, 'configFile'));
  /** The configuration before the allow-list: a given object or file, alone (isolated) or laid on the usual files; or the usual files, as the CLI reads them. Read again on every call except for an object. */
  const base = (): LibrarianConfig => {
    let cfg: LibrarianConfig;
    if (!hasSource) cfg = loadConfig(env, here());
    else { const supplied = explicit ?? loadConfigFile(fileOf()!, env); cfg = isolated ? supplied : mergeConfigs(loadConfig(env, here()), supplied); }
    return applySgrepPath(cfg, sgrepPath);
  };
  /** The configuration files this call reads, for doctor(): a given object reads none, and an isolated Librarian reads only its own file. */
  const filesRead = (): string[] | undefined => {
    if (!hasSource) return undefined; const f = fileOf(); const own = f && fs.existsSync(f) ? [f] : [];
    return isolated ? own : [...configFiles(env, here()).filter((x) => { try { return fs.statSync(x).isFile(); } catch { return false; } }), ...own];
  };
  /** The configuration this caller may see, at this moment (THE choke point: allow.ts). */
  const current = (): LibrarianConfig => restrictConfig(base(), allowed);
  /** Who the graph is shown to, when a reader was named: its ids are derived from text (graphShield.ts). */
  const viewer = (): Viewer | undefined => (opts.reader ? { g: guarding(env, here()), reader: opts.reader } : undefined);
  /** The options for the engine: scope, k, and (with `dedupe`) a wider candidate list and the dedupe step. */
  const engine = (p: Parsed, scope: { all?: boolean; cwd?: string }, meta?: MetaFilter) => { const refine = refineBy(p.dedupe, p.perDocument); return { ...scope, ...(p.k ? { k: p.k } : {}), ...(p.lexical ? { lexical: true } : {}), ...(meta ? { meta } : {}), ...(refine ? { pool: poolFor(p.k ?? 6, p.perDocument), refine } : {}), ...(opts.reader ? { reader: opts.reader } : {}) }; };

  /** The libraries one call reads: everything visible by default (see the scope rule of the options), or the ones named by `corpus` / `filter.corpora`. A name that is not visible is `unknown_corpus`, denied or never registered alike. */
  const target = (cfg: LibrarianConfig, p: Parsed): LibrarianConfig => {
    const names = p.corpus !== undefined ? [p.corpus] : p.corpora;
    if (!names) return cfg;
    const visible = new Set(cfg.corpora.map((c) => c.id));
    for (const n of names) if (!visible.has(n)) throw unknownCorpusError(n, cfg);
    return restrictConfig(cfg, names);
  };
  const scopeOf = (p: Parsed): { all?: boolean; cwd?: string } => ({ ...(p.all ? { all: true } : {}), ...(cwd ? { cwd } : {}) });
  /** The metadata filter of a call, checked against the fields of the libraries that call reads (a name no visible library reads is `invalid_argument`; a custom field of a library this caller cannot see is unknown to it). */
  const metaOf = (cfg: LibrarianConfig, ids: readonly string[], p: Parsed): MetaFilter | undefined => {
    if (p.meta === undefined) return undefined; const f = metaFieldsOf(cfg, cfg.corpora.filter((c) => ids.includes(c.id)));
    return validateMetaFilter(p.meta, f.names, 'filter.meta', f.dates);
  };

  return {
    list: () => guard(() => {
      const cfg = current();
      const st = new Map(libraryStatus(here(), { env, light: true }, cfg).libraries.map((l) => [l.id, l]));
      return cfg.corpora.map((c): LibraryInfo => {
        const s = st.get(c.id)!; const rm = resolveMetadata(cfg, c);
        return { id: c.id, title: c.title ?? c.id, paths: [...c.paths], ...(c.root ? { root: c.root } : {}), ...(c.builtin ? { builtin: true as const } : {}), inScope: s.inScope, everywhere: s.everywhere, files: s.files, chunks: s.passages, lastIndexed: s.lastIndexed, level: s.level, levelNote: s.levelNote, answerLeg: s.answerLeg, notConfigured: [...s.notConfigured], nextLevel: s.nextLevel, ...(c.sensitive === true ? { sensitive: true as const } : {}), ...(s.vision ? { vision: { state: s.vision.state === 'configured' || s.vision.state === 'ready' || s.vision.state === 'unreachable' ? 'on' as const : s.vision.state, ...(s.vision.host ? { host: s.vision.host } : {}), ...(s.vision.private !== undefined ? { private: s.vision.private } : {}), ...(s.vision.model ? { model: s.vision.model } : {}), ...(s.vision.reason ? { reason: s.vision.reason } : {}) } } : {}), ...(rm ? { metadata: { sources: [...rm.sources], fields: rm.fields.map((f) => f.name), ...(rm.problems.length ? { problems: [...rm.problems] } : {}) } } : {}) };
      });
    }),

    search: (query, o) => guard(async () => {
      const q = checkQuery(query); const p = parseOptions(o); const cfg = current(); const scoped = target(cfg, p);
      const lib = openLibrary(scoped, env, lo()); const scope = scopeOf(p); const plan = lib.plan(scope); const meta = metaOf(scoped, plan.searched.map((e) => e.id), p);
      const excluding = lib.exclusion(p.exclude, { ...scope, ...(opts.reader ? { reader: opts.reader } : {}) });
      const found = await lib.searchAsync(q, { ...engine(p, scope, meta), excluding });
      let better = p.lexical ? null : lib.better(q, found.hits, plan, excluding); const searched = plan.searched.map((e) => e.id); const open = openToReader(scoped, searched, opts.reader);
      if (better && !openToReader(scoped, [better.corpus], opts.reader).length) better = null;
      const gv = lib.graph(found.hits, { ...plan, searched: plan.searched.filter((e) => open.includes(e.id)) }, viewer(), excluding);   // (null without a usable `graph` block: no graph field at all)
      return { query, hits: (p.allCopies ? found.hits : oneHitPerDocument(found.hits, scoped, env)).map(toHit), searched, notSearched: plan.notSearched.map((e) => e.id), ...(found.note ? { note: found.note } : {}), ...(found.rerank ? { rerank: { ...found.rerank } } : {}), ...(found.redaction ? { redaction: found.redaction } : {}), ...toNotExtracted(lib.pending(plan, excluding)), ...(better ? { better: { corpus: better.corpus, file: better.rel } } : {}), ...(excluding?.unknown.length ? { excludedUnknown: [...excluding.unknown] } : {}), ...(gv ? { graph: gv.graph, related: gv.related, ...(gv.note ? { graphNote: gv.note } : {}) } : {}) };
    }),

    answer: (query, o) => guard(async () => {
      const q = checkQuery(query); const p = parseOptions(o); const cfg = current(); const scoped = target(cfg, p);
      const lib = openLibrary(scoped, env, lo()); const scope = scopeOf(p); const meta = metaOf(scoped, lib.plan(scope).searched.map((e) => e.id), p);
      const reads = answerReads(scoped.answer); if (p.k === undefined && reads.passagesSet) p.k = reads.passages;   // (before `engine`: a dedupe widens its candidate list by the number of passages kept)
      const excluding = lib.exclusion(p.exclude, { ...scope, ...(opts.reader ? { reader: opts.reader } : {}) });
      const r = await lib.ask(q, { ...engine(p, scope, meta), excluding }); const open = openToReader(scoped, r.plan.searched.map((e) => e.id), opts.reader); const gv = lib.graph(r.hits, { ...r.plan, searched: r.plan.searched.filter((e) => open.includes(e.id)) }, viewer(), excluding);
      const searched = r.plan.searched.map((e) => e.id); const sources = r.answer.sources.map(toSource);
      return { query, answer: { text: r.answer.text, mode: r.answer.mode, sources: r.answer.sources.map(toSource), ...(r.answer.note ? { note: r.answer.note } : {}) }, sources, hits: r.hits.map(toHit), searched, notSearched: r.plan.notSearched.map((e) => e.id), ...toNotExtracted(lib.pending(r.plan, excluding)), ...(r.better ? { better: { corpus: r.better.corpus, file: r.better.rel } } : {}), ...(excluding?.unknown.length ? { excludedUnknown: [...excluding.unknown] } : {}), ...(r.note ? { note: r.note } : {}), ...(r.rerank ? { rerank: { ...r.rerank } } : {}), ...(r.redaction ? { redaction: r.redaction } : {}), ...(gv ? { graph: gv.graph, related: gv.related, ...(gv.note ? { graphNote: gv.note } : {}) } : {}) };
    }),

    open: (hit) => guardSync((): OpenTarget => {
      if (typeof hit !== 'object' || hit === null) throw invalid('open() needs a hit returned by search().');
      const h = hit as unknown as Record<string, unknown>;
      if (typeof h['corpus'] !== 'string' || typeof h['file'] !== 'string') throw invalid('open() needs a hit returned by search() (it has no corpus or file).');
      const rawLoc = h['loc']; if (rawLoc !== undefined && (typeof rawLoc !== 'object' || rawLoc === null || typeof (rawLoc as Record<string, unknown>)['src'] !== 'string')) throw invalid('the hit has a loc without a src.');
      const cfg = current(); const lib = cfg.corpora.find((c) => c.id === h['corpus']);
      if (!lib) throw unknownCorpusError(h['corpus'], cfg);   // outside the allow-list or never registered: the same error
      // the hit is caller-supplied data: it must point INSIDE the library it names (a forged hit must not make a path of another library "openable")
      const src = rawLoc ? String((rawLoc as Record<string, unknown>)['src']) : h['file'];
      // the library's folders, and the library's OWN folder of PDF copies in the librarian's store (a hit that names a copy is that library's; another library's copy is not inside either)
      const store = storeRoot(cfg, env); const copies = canon(pdfCopyDir(store, lib.id));
      const roots = [...(lib.root ? [lib.root] : []), ...lib.paths].map(canon); const real = canon(src);
      const inCopies = real !== copies && isInside(copies, real);
      if (!inCopies && !roots.some((r) => isInside(r, real))) throw invalid(`That hit does not belong to library "${lib.id}".`);
      if (rawLoc) {
        const l = rawLoc as Record<string, unknown>; const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined); const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined);
        const loc: ChunkLoc = { src, ...(num(l['page']) !== undefined ? { page: num(l['page'])! } : {}), ...(num(l['pageEnd']) !== undefined ? { pageEnd: num(l['pageEnd'])! } : {}), ...(Array.isArray(l['headingPath']) ? { headingPath: (l['headingPath'] as unknown[]).filter((x): x is string => typeof x === 'string') } : {}), ...(str(l['sheet']) !== undefined ? { sheet: str(l['sheet'])! } : {}), ...(str(l['range']) !== undefined ? { range: str(l['range'])! } : {}), ...(l['pageSource'] === 'pdf-copy' || l['pageSource'] === 'word' ? { pageSource: l['pageSource'] } : {}), ...(l['pageApprox'] === true ? { pageApprox: true } : {}) };
        if (loc.pageSource === 'pdf-copy' && loc.page !== undefined) {
          // the copy of a Word file is a function of the file and the library: the path is derived here, never taken from the hit (a forged `open.path` is not read at all)
          const copy = inCopies ? src : pdfCopyPathFor(lib, store, src); const { original: _o, ...bare } = openAt(loc, copy); void _o;
          const original = inCopies ? originalOfCopy(lib, copies, real) : src;
          return { ...copyOpen({ ...bare, ...(original !== undefined ? { original } : {}) }), ...(loc.headingPath?.length ? { headingPath: [...loc.headingPath] } : {}) };
        }
        const o = openAt(loc);
        return { ...copyOpen(o), ...(loc.headingPath?.length ? { headingPath: [...loc.headingPath] } : {}) };
      }
      // a text passage has no location record: the file, and its heading trail when it has one
      const heading = typeof h['heading'] === 'string' ? h['heading'] : ''; const trail = heading ? heading.split(' › ').filter(Boolean) : []; const name = path.basename(src);
      const lines = typeof h['start'] === 'number' && typeof h['end'] === 'number' ? ` (lines ${h['start']}-${h['end']})` : '';
      return { path: src, ...(trail.length ? { headingPath: trail } : {}), hint: `Open ${name}${trail.length ? ` and find the heading "${trail[trail.length - 1]}"` : ''}${lines}.` };
    }),

    refresh: (id) => guard(async () => {
      if (typeof id !== 'string' || id === '') throw invalid('refresh() needs a library id (a non-empty string).');
      const cfg = current(); if (!cfg.corpora.some((c) => c.id === id)) throw unknownCorpusError(id, cfg);
      let rs: Awaited<ReturnType<typeof refreshCorpus>>; try { rs = await refreshCorpus(id, { env, config: base(), ...(allowed ? { allowedCorpora: allowed } : {}) }); }
      catch (e) { if (e instanceof SetupError && e.code === 'not-found') throw unknownCorpusError(id, current()); throw e; }   // (removed between the check and the call)
      const r = rs.find((x) => x.id === id) ?? rs[0]; if (!r) throw unknownCorpusError(id, current());
      const ex = r.extraction; const extracted = ex?.processed ?? 0;
      const noText = Object.entries(ex?.byStatus ?? {}).filter(([s]) => s !== 'ok' && s !== 'partial').reduce((n, [, v]) => n + v, 0);
      const m = r.metadata; const pc = r.pdfCopy; const pr = r.pageRead; const gx = r.graph;
      return { id: r.id, files: r.files, extracted, unchanged: Math.max(0, r.reused - extracted), chunks: r.chunks, unreadable: noText + (r.skipped?.unreadable ?? 0), ms: r.ms, ...(gx ? { graph: { state: gx.state, ...(gx.reason ? { reason: gx.reason } : {}), entities: gx.entities, relations: gx.relations, documents: gx.documents, ...(gx.citedNumbers !== undefined ? { citedNumbers: gx.citedNumbers } : {}), mentions: gx.mentions, reextracted: gx.reextracted, reused: gx.reused, truncated: gx.truncated, ...(gx.dropped ? { dropped: structuredClone(gx.dropped) } : {}), ...(gx.mentionsCut ? { mentionsCut: { ...gx.mentionsCut } } : {}), ...(gx.problems?.length ? { problems: [...gx.problems] } : {}) } } : {}), ...(m ? { metadata: { documents: m.documents, read: m.read, withPlaceholders: m.withPlaceholders, withoutBlock: m.withoutBlock, unchanged: m.unchanged, opened: m.opened, ...(m.problems?.length ? { problems: [...m.problems] } : {}) } } : {}), ...(pc ? { pdfCopy: { words: pc.words, rendered: pc.rendered, converted: pc.converted, unchanged: pc.unchanged, failed: pc.failed, gaveUp: pc.gaveUp, absent: pc.absent, pending: pc.pending, mapped: pc.mapped, passages: pc.passages, approx: pc.approx, converter: pc.converter.state, batches: pc.batches, ...(pc.fonts ? { fonts: { state: pc.fonts.state, checked: pc.fonts.checked, unresolved: pc.fonts.unresolved.map((u) => ({ ...u })), ...(pc.fonts.installable ? { installable: pc.fonts.installable.map((u) => ({ ...u })) } : {}), ...(pc.fonts.needsAlias ? { needsAlias: pc.fonts.needsAlias.map((u) => ({ ...u })) } : {}), ...(pc.fonts.noFreeEquivalent ? { noFreeEquivalent: pc.fonts.noFreeEquivalent.map((u) => ({ ...u })) } : {}), ...(pc.fonts.notKnown ? { notKnown: pc.fonts.notKnown.map((u) => ({ ...u })) } : {}), ...(pc.fonts.reason ? { reason: pc.fonts.reason } : {}) } } : {}), ...(pc.problems?.length ? { problems: [...pc.problems] } : {}) } } : {}), ...(pr ? { pageRead: { state: pr.state, ...(pr.host ? { host: pr.host } : {}), ...(pr.private !== undefined ? { private: pr.private } : {}), ...(pr.model ? { model: pr.model } : {}), ...(pr.reason ? { reason: pr.reason } : {}), files: pr.files, pagesNoText: pr.pagesNoText, sent: pr.sent, accepted: pr.accepted, read: pr.read, cached: pr.cached, failed: pr.failed, gaveUp: pr.gaveUp, skipped: pr.skipped, deferred: pr.deferred, blank: pr.blank, unsure: pr.unsure, unreadable: pr.unreadable, rasteriser: pr.rasteriser, ...(pr.stopped ? { stopped: pr.stopped } : {}), seconds: pr.seconds } } : {}) };
    }),

    doctor: (id) => guard(async () => {
      if (id !== undefined && (typeof id !== 'string' || id === '')) throw invalid('doctor() takes a library id (a non-empty string) or nothing.');
      const cfg = current(); if (id !== undefined && !cfg.corpora.some((c) => c.id === id)) throw unknownCorpusError(id, cfg);
      const read = filesRead();
      return doctorReportAsync(cfg, { env, ...(cwd ? { cwd } : {}), ...(id !== undefined ? { corpus: id } : {}), ...(read ? { configRead: read } : {}), local: localOpts });
    }),

    embed: (id, o) => guard(async () => {
      if (typeof id !== 'string' || id === '') throw invalid('embed() needs a library id (a non-empty string).');
      if (o !== undefined && (typeof o !== 'object' || o === null || Array.isArray(o))) throw invalid('options must be an object.');
      if (o?.force !== undefined && typeof o.force !== 'boolean') throw invalid('force must be true or false.');
      if (isReadOnly(env)) throw new LibrarianError('read_only', 'The librarian is read-only here (LIBRARIAN_READONLY is set), so it will not build vectors.');
      const cfg = current(); const c = cfg.corpora.find((x) => x.id === id); if (!c) throw unknownCorpusError(id, cfg);
      const store = storeRoot(cfg, env);
      try {
        const r = await withLibraryLock(store, id, () => embedIndex(c, cfg, store, env, { ...(o?.force ? { force: true } : {}), ...(o?.onProgress ? { onProgress: o.onProgress } : {}), ...(o?.onWait ? { onWait: o.onWait } : {}), local: localOpts }), { env });
        return { id: r.corpus, state: r.state, total: r.total, reused: r.reused, embedded: r.embedded, ms: r.ms, lines: [...r.lines] };
      } catch (e) { if (e instanceof LibraryBusyError) throw new LibrarianError('failed', e.message); throw e; }
    }),

    verifyAdopt: (id) => guard(async () => {
      if (typeof id !== 'string' || id === '') throw invalid('verifyAdopt() needs a library id (a non-empty string).');
      if (isReadOnly(env)) throw new LibrarianError('read_only', 'The librarian is read-only here (LIBRARIAN_READONLY is set), so it will not change the vector file.');
      const cfg = current(); const c = cfg.corpora.find((x) => x.id === id); if (!c) throw unknownCorpusError(id, cfg);
      const store = storeRoot(cfg, env);
      try {
        const { corpus, exitCode: _x, ...r } = await withLibraryLock(store, id, () => verifyAdopt(c, cfg, store, env, { local: localOpts }), { env }); void _x;
        return { id: corpus, ...r, lines: [...r.lines] };
      } catch (e) { if (e instanceof LibraryBusyError) throw new LibrarianError('failed', e.message); throw e; }
    }),

    embeddingStatus: (id, o) => guard(async () => {
      if (id !== undefined && (typeof id !== 'string' || id === '')) throw invalid('embeddingStatus() takes a library id (a non-empty string) or nothing.');
      if (o !== undefined && (typeof o !== 'object' || o === null || Array.isArray(o))) throw invalid('options must be an object.');
      const cfg = current(); if (id !== undefined && !cfg.corpora.some((x) => x.id === id)) throw unknownCorpusError(id, cfg);
      const store = storeRoot(cfg, env); const out: EmbeddingStatusResult[] = [];
      for (const c of cfg.corpora.filter((x) => id === undefined || x.id === id)) out.push(await embeddingStatusOf(cfg, c, store, env, { ...(o?.hash ? { hash: true } : {}), local: localOpts }));
      return out;
    }),

    prepare: (id) => guard(async () => {
      if (typeof id !== 'string' || id === '') throw invalid('prepare() needs a library id (a non-empty string).');
      const cfg = current(); const c = cfg.corpora.find((x) => x.id === id); if (!c) throw unknownCorpusError(id, cfg);
      const r = resolveEmbedding(cfg, c, env);
      if (r.kind !== 'on' || r.s.provider !== 'local') throw invalid(`library "${id}" does not use the built-in embedder ("provider": "local"), so there is no model to load.`);
      try { const info = await getLocalEmbedder(r.s.local!, localOpts).prepare({ retry: true, timeoutMs: DEFAULT_LOAD_TIMEOUT_MS, ...coldWaitOf(localOpts) }); return { id, runtime: info.runtime, modelFile: info.modelFile, modelBytes: info.modelBytes, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256, loadMs: info.loadMs, hashMs: info.hashMs, rssMb: Math.round(process.memoryUsage().rss / 1048576) }; }
      catch (e) { const ee = toEmbedError(e); throw new LibrarianError('failed', `${ee.message}${ee.fix ? `. Fix: ${ee.fix}` : ''}`); }
    }),

    entity: (ref, o) => guard(() => {
      if (typeof ref !== 'string' || !ref.trim()) throw invalid('entity() needs an entity id or a name (a non-empty string).');
      if (o !== undefined && (typeof o !== 'object' || o === null || Array.isArray(o))) throw invalid('options must be an object.');
      const corpus = (o as { corpus?: unknown } | undefined)?.corpus; if (corpus !== undefined && (typeof corpus !== 'string' || corpus === '')) throw invalid('corpus must be a library id (a non-empty string).');
      const cfg = current(); if (corpus !== undefined && !cfg.corpora.some((c) => c.id === corpus)) throw unknownCorpusError(corpus, cfg);   // outside the allow-list or never registered: the same error
      const lib = openLibrary(cfg, env); if (!graphActive(cfg, env)) return { nodes: [], edges: [], documents: [], note: 'No entity graph is configured: add a "graph" block to the configuration and run refresh.' };
      return lib.entity(ref.trim(), corpus !== undefined ? [corpus] : undefined, viewer());
    }),

    related: (target, o) => guard(() => {
      if (typeof target !== 'string' || !target.trim()) throw invalid('related() needs a document (a path, or <library>:<path>), optionally followed by :<line> or :<first>-<last>.');
      if (o !== undefined && (typeof o !== 'object' || o === null || Array.isArray(o))) throw invalid('options must be an object.');
      const corpus = (o as { corpus?: unknown } | undefined)?.corpus; if (corpus !== undefined && (typeof corpus !== 'string' || corpus === '')) throw invalid('corpus must be a library id (a non-empty string).');
      const cfg = current(); if (corpus !== undefined && !cfg.corpora.some((c) => c.id === corpus)) throw unknownCorpusError(corpus, cfg);
      const lib = openLibrary(cfg, env); if (!graphActive(cfg, env)) return { found: false, graph: { nodes: [], edges: [] }, related: [], note: 'No entity graph is configured: add a "graph" block to the configuration and run refresh.' };
      return lib.related(target.trim(), corpus !== undefined ? [corpus] : undefined, viewer());
    }),

    close: () => guard(() => releaseLocalEmbedders(owner)),

    documents: (corpusId, o) => guard(() => {
      if (corpusId !== undefined && (typeof corpusId !== 'string' || corpusId === '')) throw invalid('documents() takes a library id (a non-empty string) or nothing.');
      if (o !== undefined && (typeof o !== 'object' || o === null || Array.isArray(o))) throw invalid('options must be an object.');
      const opt = (o ?? {}) as Record<string, unknown>; if (opt['all'] !== undefined && typeof opt['all'] !== 'boolean') throw invalid('all must be true or false.');
      const cfg = current(); if (corpusId !== undefined && !cfg.corpora.some((c) => c.id === corpusId)) throw unknownCorpusError(corpusId, cfg);   // outside the allow-list or never registered: the same error
      const lib = openLibrary(cfg, env); const plan = lib.plan({ ...(corpusId !== undefined ? { corpus: corpusId } : {}), ...(opt['all'] === true ? { all: true } : {}), ...(cwd ? { cwd } : {}) });
      const libs = cfg.corpora.filter((c) => plan.searched.some((e) => e.id === c.id)); const f = metaFieldsOf(cfg, libs);
      let filter: { meta?: MetaFilter } | undefined;
      if (opt['filter'] !== undefined) {
        const fr = opt['filter']; if (typeof fr !== 'object' || fr === null || Array.isArray(fr)) throw invalid('filter must be an object.');
        if ((fr as Record<string, unknown>)['meta'] !== undefined) filter = { meta: validateMetaFilter((fr as Record<string, unknown>)['meta'], f.names, 'filter.meta', f.dates) };
      }
      const sort = opt['sort']; if (sort !== undefined && typeof sort !== 'string' && (typeof sort !== 'object' || sort === null || Array.isArray(sort))) throw invalid('sort must be a field name or { by, dir }.');
      const rows = listDocuments(cfg, libs, env, { ...(filter ? { filter } : {}), ...(sort !== undefined ? { sort: sort as string | { by: string; dir?: 'asc' | 'desc' } } : {}) });
      return opts.reader ? guardDocuments(rows, cfg, guarding(env, here()), opts.reader) : rows;
    }),
  };
}
