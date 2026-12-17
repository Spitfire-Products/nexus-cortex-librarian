// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
export { loadConfig, configFiles, storeRoot, packageDir, builtinCorpusDir, builtinCorpus, BUILTIN_CORPUS_ID, type CorpusConfig, type AnswerConfig, type LibrarianConfig, type EmbeddingConfig, type SemanticConfig, type SemanticEngine } from './config.js';
export { chunkText, type Chunk } from './chunk.js';
export { Bm25, tokenize } from './bm25.js';
export { buildIndex, buildIndexAsync, listFiles } from './store.js';
export { search, searchAsync, type Hit, type AsyncSearch } from './retrieve.js';
export { answer, extractiveAnswer, type Answer } from './answer.js';
export { openLibrary, formatAnswer, resolveScope, planSearch, describePlan, planJson, isInside, type Library, type ListedCorpus, type SearchOptions, type Scope, type SearchPlan, type PlanEntry } from './library.js';
export { evaluate, evaluateAsync, parseCases, loadCases, type EvalResult } from './eval.js';
export { createLibrarianMCP, type LibrarianMcpOptions } from './mcp.js';
export { libraryStatus, formatStatus, type StatusReport, type LibraryStatus } from './status.js';
export { addCorpus, removeCorpus, refreshCorpus, describeScope, setCorpusScope, scopeNote, formatScopeChange, type ScopeChange, validateRoot, deriveId, registryPath, isReadOnly, formatSetupSummary, formatRefresh, formatScope, SetupError, REFUSED_PATHS, DEFAULT_EXCLUDES, SETUP_DEFAULT_EXTENSIONS, MAX_CANDIDATE_FILES, MAX_CANDIDATE_BYTES, MAX_FILE_BYTES, type AddCorpusOptions, type SetupSummary, type RefreshSummary, type RemoveSummary, type ScopeDescription, type SetupErrorCode } from './setup.js';
export { scanDirectory, compileGitignore, isSecretLike, type ScanResult } from './scan.js';
export { sgrepSearch, sgrepBinary, semanticHealth, resetSemanticHealth, sgrepTimeoutMs, DEFAULT_SGREP_TIMEOUT_MS, type SemanticState, type SemanticOutcome } from './sgrep.js';
export { doctorReport, doctorReportAsync, doctorScope, doctorExitCode, formatDoctor, degradedSentence, PROBE_QUERY, type DoctorReport, type DoctorCorpus, type DoctorFolder, type DoctorOptions, type DoctorLibrary, type DoctorState } from './doctor.js';
export { resolveEmbedding, embeddingKilled, engineOf, embedTexts, embedQuery, l2normalize, EmbedError, DEFAULT_QUERY_TIMEOUT_MS, DEFAULT_INDEX_TIMEOUT_MS, DEFAULT_BATCH, DEFAULT_SEMANTIC_MIN, type EmbeddingSettings, type ResolvedEmbedding } from './embed.js';
export { readVectors, writeVectors, chunkKey, quantizeInt8, vectorCompat, VECTORS_BIN, VECTORS_META, type VectorMeta, type VectorSet } from './vectors.js';
export { embedIndex, neuralHealth, resetNeuralHealth, neuralReport, probeNeural, type NeuralReport, type NeuralState, type NeuralOutcome, type EmbedIndexResult, type EmbedIndexOptions } from './neural.js';
export { levelOf, formatLevel, type Level, type LevelInput } from './level.js';
