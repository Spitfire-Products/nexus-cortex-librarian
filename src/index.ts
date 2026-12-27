// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
export { loadConfig, loadConfigFile, mergeConfigs, applySgrepPath, sgrepHintOf, configFiles, storeRoot, packageDir, builtinCorpusDir, builtinCorpus, BUILTIN_CORPUS_ID, type CorpusConfig, type AnswerConfig, type LibrarianConfig, type EmbeddingConfig, type RerankConfig, type SemanticConfig, type SemanticEngine } from './config.js';
export { chunkText, type Chunk } from './chunk.js';
export { Bm25, tokenize } from './bm25.js';
export { buildIndex, buildIndexAsync, listFiles } from './store.js';
export { search, searchAsync, type Hit, type AsyncSearch } from './retrieve.js';
export { answer, answerReads, extractiveAnswer, isHeaderBlock, type Answer, type AnswerReads } from './answer.js';
export { openLibrary, formatAnswer, resolveScope, type OpenLibraryOptions, planSearch, describePlan, planJson, isInside, type Library, type ListedCorpus, type SearchOptions, type Scope, type SearchPlan, type PlanEntry } from './library.js';
export { evaluate, evaluateAsync, parseCases, loadCases, type EvalResult } from './eval.js';
export { createLibrarianMCP, type LibrarianMcpOptions } from './mcp.js';
export { libraryStatus, formatStatus, type StatusReport, type LibraryStatus } from './status.js';
export { addCorpus, removeCorpus, refreshCorpus, describeScope, setCorpusScope, scopeNote, formatScopeChange, type ScopeChange, validateRoot, deriveId, registryPath, isReadOnly, formatSetupSummary, formatRefresh, formatScope, SetupError, REFUSED_PATHS, DEFAULT_EXCLUDES, SETUP_DEFAULT_EXTENSIONS, MAX_CANDIDATE_FILES, MAX_CANDIDATE_BYTES, MAX_FILE_BYTES, type AddCorpusOptions, type SetupSummary, type RefreshSummary, type RemoveSummary, type ScopeDescription, type SetupErrorCode } from './setup.js';
export { scanDirectory, compileGitignore, isSecretLike, type ScanResult } from './scan.js';
export { sgrepSearch, sgrepBinary, sgrepResolve, formatSgrep, semanticHealth, resetSemanticHealth, sgrepTimeoutMs, DEFAULT_SGREP_TIMEOUT_MS, type SemanticState, type SemanticOutcome, type SgrepHint, type SgrepSource, type SgrepResolution } from './sgrep.js';
export { doctorReport, doctorReportAsync, doctorScope, doctorExitCode, formatDoctor, degradedSentence, PROBE_QUERY, type DoctorReport, type DoctorCorpus, type DoctorFolder, type DoctorOptions, type DoctorLibrary, type DoctorState } from './doctor.js';
export { resolveEmbedding, embeddingKilled, engineOf, embedTexts, embedQuery, l2normalize, EmbedError, DEFAULT_QUERY_TIMEOUT_MS, DEFAULT_INDEX_TIMEOUT_MS, DEFAULT_BATCH, DEFAULT_SEMANTIC_MIN, DEFAULT_NEURAL_DEPTH, DEFAULT_WORDS_FLOOR, DEFAULT_LOCAL_THREADS, DEFAULT_LOCAL_BATCH, DEFAULT_LOCAL_MAX_TOKENS, LOCAL_HOST, GEMINI_BASE_URL, DEFAULT_RATE_LIMIT_WAIT_MS, type LocalSettings, type EmbeddingSettings, type ResolvedEmbedding } from './embed.js';
export { readVectors, writeVectors, chunkKey, quantizeInt8, vectorCompat, rewriteMeta, VECTORS_BIN, VECTORS_META, type EmbedderIdentity, type AdoptedFrom, type VectorMeta, type VectorSet } from './vectors.js';
// The built-in embedder (README: "A built-in embedder (no service)"): the tokenizer, the files and runtime lookup, the embedder with its queue, and `index --verify-adopt`.
export { WordPiece, TokenizerError, MAX_QUESTION_TOKENS, type TokenBatch, type PairEncoding } from './embed/wordpiece.js';
export { locateRuntime, modelFacts, sha256File, runtimeInstallLine, DEFAULT_MODEL_FILE, RUNTIME_PACKAGE, RUNTIME_RANGE, type RuntimeLocation, type ModelFacts } from './embed/localFiles.js';
export { getLocalEmbedder, getLocalReranker, peekLocalReranker, closeLocalEmbedders, LocalEmbedder, LocalReranker, defaultEmbedWorkerFile, COLD_QUERY_WAIT_MS, CLOSE_WAIT_MS, LOAD_WAIT_ENV, coldWaitFromEnv, type LocalOpts, type EmbedderState } from './embed/localEmbedder.js';
export { LocalEmbedError, type LocalBackend, type BackendFactory, type BackendInit, type BackendInput, type BackendOutput, type BackendScores } from './embed/localBackend.js';
export type { LoadedInfo } from './embed/localEngine.js';
export { verifyAdopt, sampleKeys, ADOPT_SAMPLE, type AdoptResult } from './embed/adopt.js';
export { embeddingStatusOf, type EmbeddingStatus } from './embed/embeddingStatus.js';
export type { LocalFacts } from './embed/localStatus.js';
export { localRerankFacts, type LocalRerankFacts, type LocalRerankSettings } from './embed/rerankStatus.js';
export { scorePairs } from './embed/rerankEngine.js';
export { embedIndex, rateLimitLine, neuralHealth, resetNeuralHealth, neuralReport, probeNeural, type NeuralReport, type NeuralState, type NeuralOutcome, type EmbedIndexResult, type EmbedIndexOptions, type RateLimitWait } from './neural.js';
// Optional reranking (README: "Optional reranking"): the settings, the endpoint client, the blend and the window rule.
export { resolveRerank, rerankKilled, rerankHits, rerankScores, parseScores, blendOrder, arrangeWindow, rerankReport, probeRerank, formatRerank, RerankError, DEFAULT_RERANK_TOP_N, DEFAULT_RERANK_DOCUMENT_SLOTS, DEFAULT_RERANK_BLEND, DEFAULT_RERANK_MAX_CHARS, DEFAULT_RERANK_TIMEOUT_MS, DEFAULT_LOCAL_RERANK_MODEL_FILE, DEFAULT_LOCAL_RERANK_THREADS, DEFAULT_LOCAL_RERANK_MAX_TOKENS, DEFAULT_LOCAL_RERANK_TOP_N, DEFAULT_LOCAL_RERANK_TIMEOUT_MS, RERANK_FUSED_KEEP, RERANK_MAX_ADMITTED, RERANK_MIN_LISTED_TO_ADMIT, type RerankSettings, type ResolvedRerank, type RerankInfo, type Reranked, type RerankReport, type RerankState } from './rerank.js';
// Optional entity graph made by rules (README: "Optional entity graph (rules)"): the settings, the rules, the step `index` / `refresh` run, and the readers.
export { resolveGraph, cleanGraphBlock, mergeGraphBlocks, graphKilled, hasGraphBlock, graphBlockOf, DEFAULT_PATTERNS as DEFAULT_GRAPH_PATTERNS, DEFAULT_MAX_ENTITIES, DEFAULT_MAX_MENTIONS, DEFAULT_MAX_RELATIONS, type GraphSettings, type GraphPatternSpec, type ResolvedGraph } from './graphConfig.js';
export type { GraphConfig, GraphPatternConfig } from './config.js';
export { staticProblem as graphPatternProblem, MAX_PATTERN_CHARS as GRAPH_MAX_PATTERN_CHARS, PATTERN_BUDGET_MS as GRAPH_PATTERN_BUDGET_MS } from './graphRegex.js';
export { graphCorpus, mergeGraph, formatGraphSummary, type GraphSummary } from './graphBuild.js';
export { graphReport, formatGraphReport, formatGraphView, formatEntityResult, formatRelatedResult } from './graphReport.js';
export { graphForHits, entityOf, relatedOf, graphActive } from './graphQuery.js';
export { readGraphFile, graphPath, graphDocsPath } from './graphStore.js';
export { GRAPH_VERSION, GRAPH_RULES_VERSION, GRAPH_FILE, GRAPH_DOCS_FILE, type GraphNode, type GraphEdge, type RelatedDoc, type GraphView, type EntityResult, type RelatedResult, type GraphFile, type GraphReport, type GraphEntity, type GraphRelation } from './graphTypes.js';
export { levelOf, formatLevel, type Level, type LevelInput } from './level.js';
export { answerLegOf, levelDetails, summarizeLevels, formatLevelDetails, formatLevelSummary, type AnswerLeg, type LevelDetails, type LevelDetailInput, type LevelSummary, type LevelRow } from './levelReport.js';
// The programmatic API (contract v1) and the allow-list that limits a caller to some libraries (README: "Programmatic API (contract v1)").
export { createLibrarian, CONTRACT_VERSION, type Librarian, type LibrarianOptions, type LibrarianSearchOptions, type DocumentsOptions, type RefreshMetadata, type LibrarianHit, type HitLocation, type HitOpen, type SearchResult, type AnswerResult, type AnswerBody, type AnswerSource, type NotExtracted, type LibraryInfo, type OpenTarget, type RefreshResult, type DoctorResult, type RefreshPageRead, type RefreshPdfCopy, type RefreshGraph, type EmbedResult, type VerifyAdoptResult, type EmbeddingStatusResult, type PrepareResult } from './api.js';
export { LibrarianError, type LibrarianErrorCode } from './errors.js';
export { restrictConfig, normalizeAllowList } from './allow.js';
// Document metadata (README: "Document metadata"): the reader, the settings, the filter and the register of a library.
export { readHeaderBlock, readBlocks, readSidecar, interpretSources, normalizeDate, findDate, normalizeRevision, textToBlocks, isPlaceholder, acceptValue, comparable, metaFound, type HeaderRead, type SourceRead } from './metaRead.js';
export { resolveMetadata, resolveBlocks, defaultMetadata, cleanMetadataBlock, mergeMetadataBlocks, normLabel, metaFieldNames, DEFAULT_FIELDS, DEFAULT_FIELD_NAMES, DEFAULT_SOURCES, DEFAULT_STATUS_MAP, DEFAULT_CLASS_MAP, READER_VERSION, type ResolvedMetadata, type ResolvedField, type FieldDef } from './metaConfig.js';
export { validateMetaFilter, compileMetaFilter, parseMetaFlags } from './metaFilter.js';
export { metaCorpus, formatMetaSummary, metaReport, formatMetaReport, type MetaReport } from './metaPhase.js';
export { listDocuments, sortDocuments, documentsCsv, formatDocuments, compareRevision, type ListDocumentsOptions } from './documents.js';
// PDF copies of Word files (README: "PDF copies of Word files (page citations)"): the settings, the converter, the page mapping and the step `index` / `refresh` run.
export { resolvePdfCopy, cleanPdfCopyBlock, mergePdfCopyBlocks, PDF_COPY_WORD_EXTENSIONS, PDF_COPY_DEFAULT_TIMEOUT_SEC, type PdfCopyConfig, type ResolvedPdfCopy } from './pdfCopyConfig.js';
export { findSoffice, sofficeVersion, convertToPdf, convertMany, converterEnv, installPlaces, BATCH_MAX, type SofficeFound, type ConvertResult } from './pdfCopyConvert.js';
export { fontNamesOfDocx, fontReport, formatFontReport, formatFontReportLines, resolveFont, isResolved, pdfFontNames, embeddedStandsFor, METRIC_COMPATIBLE, NO_FREE_EQUIVALENT, type FontReport, type FontFinding } from './pdfCopyFonts.js';
export { mapPassagesToPages, normalizeForMatch, tokenize as pageWords, type PageMapResult, type PassagePage } from './pdfPageMap.js';
export { readPdfPages, canReadPdf, type CopyPages } from './pdfCopyRead.js';
export { pdfCopyCorpus, formatPdfCopySummary, pdfCopyReport, formatPdfCopyReport, type PdfCopySummary, type PdfCopyReport, type PdfCopyProgress } from './pdfCopyPhase.js';
export { pdfCopyPathFor, pdfCopyDir, pdfCopyView, type PdfCopyEntry, type PdfCopyFile } from './pdfCopyStore.js';
export type { MetadataConfig, MetaFieldConfig, MetaFieldType, MetaSourceName, MetaBlock, MetaSourceBlocks, MetaFilter, MetaFilterValue, DateOrder, DocumentMeta, DocumentInfo, MetaSummary } from './metaTypes.js';
// Reading scanned pages (README: "Reading scanned pages (optional)"): the `vision` settings and their privacy rules, the page reader and the step `index` / `refresh` run.
export { resolveVision, cleanVisionBlock, mergeVisionBlocks, isPrivateHost, pageKeyOf, VISION_DEFAULTS, DEFAULT_VISION_PROMPT, PAGE_READ_FORMAT_VERSION, type VisionConfig, type VisionSettings, type ResolvedVision } from './pageReadConfig.js';
export { pageReadCorpus, pageReadPlan, formatPageReadSummary, formatPageReadPlan, pageReadReport, formatVisionReport, NO_REPLY, mergeOcrPages, stripOcrPages, ocrSection, cleanPageText, type PageReadSummary, type PageReadPlan, type PageReadOptions, type PageReadProgress, type VisionReport } from './pageReadPhase.js';
export { askPage, probeEndpoint, isConnectionLevel, PageReadError, PAGE_MAX_TOKENS, type PageReadErrorKind, type ProbeResult } from './pageReadClient.js';
export { findPdftoppm, pdftoppmVersion, renderPage, pngSize, pdfNoTextPages, NO_RASTERISER, RenderError, type RasteriserFound } from './pageReadRender.js';
export { pageReadDir, readPageFile, PAGE_MAX_ATTEMPTS, type PageEntry, type PageFile } from './pageReadStore.js';
// The index lock (README: "Two processes, one library"): one advisory lock per library store folder, taken by `index`, `refresh` and `add`.
export { acquireLibraryLock, withLibraryLock, lockPath, lockWaitSec, LibraryBusyError, LOCK_FILE, STALE_MS, HEARTBEAT_MS, DEFAULT_LOCK_WAIT_SEC, type LockInfo, type LockOptions, type HeldLock } from './lock.js';
export { refineBy, poolFor, type DedupeMode } from './perDocument.js';
// Secrets and personal details (README: "Redacting a text you render yourself"): the librarian's rules on a text that does not come out of a search.
export { redactText, listRedactionRules, testRedactionRule, type RedactTextOptions, type RedactedText, type Reader } from './redaction.js';
export type { Item as RedactionItem, Approval as RedactionApproval, Approvals as RedactionApprovals } from './redact/items.js';
export type { RuleInfo as RedactionRule } from './redact/catalogue.js';
export type { SiteRule, DisabledDefault } from './redact/site.js';
export type { PolicyFile as RedactionPolicyFile, RedactionNotice } from './redact/index.js';
