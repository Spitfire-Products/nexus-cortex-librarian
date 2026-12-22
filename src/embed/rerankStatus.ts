// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What `status`, `doctor` and the level report say about the built-in RERANKER (0.12.0), the way localStatus.ts does for the embedder: which files and which runtime were found, what is loaded, and for each problem ONE line
 *  that says how to fix it. Reading the facts stats two files and one package.json: it loads nothing, hashes nothing and starts no thread (a worker that already runs is only asked what it holds). */
import { coldWaitOf, getLocalReranker, peekLocalReranker, type LocalOpts } from './localEmbedder.js';
import { locateRuntime, modelFacts } from './localFiles.js';
import { localProblem, telemetryState } from './localStatus.js';

/** The settings of the built-in reranker as rerank.ts resolves them. */
export interface LocalRerankSettings { modelDir: string; modelFile: string; runtimeDir?: string; threads: number; maxTokens: number }
export interface LocalRerankFacts {
  provider: 'local'; modelDir: string; modelDirFound: boolean; modelFile: string; modelFileFound: boolean; modelBytes?: number; tokenizerFound: boolean; tokenizerBytes?: number;
  runtime: { found: boolean; path?: string; version?: string; via?: string; looked: string[] }; /** as LocalFacts.runtimeTelemetry */ runtimeTelemetry?: 'off' | 'refused'; runtimeDir?: string; threads: number; maxTokens: number;
  /** what the loaded model has (only when it is loaded in this process: the hashes are never computed just to answer `status`) */ found?: { runtime: string; modelSha256: string; tokenizerSha256: string };
  /** present while the model is loaded in this process */ loaded?: { loadMs: number; hashMs: number; loadedAt: string; thread: 'worker' | 'inline'; rssMb: number };
  /** present while a load was started and has not finished */ loading?: { ms: number };
  /** the first thing missing on this machine, with its one-line fix (absent when nothing is missing) */ problem?: { reason: string; fix: string; kind: string };
}

export function localRerankFacts(l: LocalRerankSettings, o: { cwd?: string; local?: LocalOpts } = {}): LocalRerankFacts {
  const mf = modelFacts(l.modelDir, l.modelFile); const cwd = o.cwd ?? o.local?.cwd ?? process.cwd();
  const rt = locateRuntime({ ...(l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}), cwd, ...(o.local?.runtimeFrom ? { runtimeFrom: o.local.runtimeFrom } : {}) });
  const standIn = !!(o.local?.backend || o.local?.backendModule);
  const rr = peekLocalReranker({ modelDir: l.modelDir, modelFile: l.modelFile, threads: l.threads, ...(l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}) }, { ...o.local, cwd }); const st = rr?.state(); const info = st?.info;
  const facts: LocalRerankFacts = {
    provider: 'local', modelDir: l.modelDir, modelDirFound: mf.dirExists, modelFile: l.modelFile, modelFileFound: mf.model.exists, ...(mf.model.bytes !== undefined ? { modelBytes: mf.model.bytes } : {}), tokenizerFound: mf.tokenizer.exists, ...(mf.tokenizer.bytes !== undefined ? { tokenizerBytes: mf.tokenizer.bytes } : {}),
    runtime: standIn ? { found: true, version: 'stand-in', via: 'a runtime given by the host', looked: [] } : rt.found ? { found: true, path: rt.packageDir, version: rt.version, via: rt.via === 'runtimeDir' ? 'runtimeDir' : rt.via === 'install' ? "the librarian's own install" : 'the current project', looked: rt.looked } : { found: false, looked: rt.looked },
    ...(standIn ? {} : { runtimeTelemetry: telemetryState() }),
    ...(l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}), threads: l.threads, maxTokens: l.maxTokens,
    ...(info && st ? { found: { runtime: info.runtime, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256 }, loaded: { loadMs: info.loadMs, hashMs: info.hashMs, loadedAt: info.loadedAt, thread: st.thread, rssMb: Math.round(process.memoryUsage().rss / 1048576) } } : {}),
    ...(st?.loading ? { loading: { ms: st.loadingMs ?? 0 } } : {}),
  };
  const bad = localProblem(facts, 'rerank'); if (bad) facts.problem = bad;
  return facts;
}

/** Load the model (the one slow step, paid here so `doctor` shows what a first question would wait for) and return the facts with the hashes and the load time. Throws what the reranker throws. */
export async function loadRerankFacts(l: LocalRerankSettings, o: { cwd?: string; local?: LocalOpts; timeoutMs?: number } = {}): Promise<LocalRerankFacts> {
  const rr = getLocalReranker({ modelDir: l.modelDir, modelFile: l.modelFile, threads: l.threads, ...(l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}) }, { ...o.local, cwd: o.cwd ?? o.local?.cwd ?? process.cwd() });
  await rr.prepare({ retry: true, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...coldWaitOf(o.local) }); return localRerankFacts(l, o);
}
