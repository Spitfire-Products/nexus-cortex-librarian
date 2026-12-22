// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What `status`, `doctor` and the API's `embeddingStatus()` say about the built-in embedder: the facts (which files and which runtime were found, where it looked, what the stored vectors recorded against what was found, what
 *  is loaded) and, for each problem, ONE line that says how to fix it. Reading the facts stats two files and one package.json: it loads nothing, hashes nothing and starts no thread. */
import type { EmbeddingSettings } from '../embed.js';
import type { VectorMeta } from '../vectors.js';
import { getLocalEmbedder, type LocalOpts } from './localEmbedder.js';
import { locateRuntime, modelFacts, modelProblem, runtimeInstallLine, RUNTIME_PACKAGE, type ModelFacts } from './localFiles.js';
import type { LocalEmbedError } from './localBackend.js';
import { runtimeTelemetryRefusal, RUNTIME_TELEMETRY_FIX } from './runtimeTelemetry.js';

export interface LocalFacts {
  provider: 'local'; modelDir: string; modelDirFound: boolean; modelFile: string; modelFileFound: boolean; modelBytes?: number; tokenizerFound: boolean; tokenizerBytes?: number;
  runtime: { found: boolean; /** where it was found */ path?: string; version?: string; /** which of the three places held it */ via?: string; /** what was examined */ looked: string[] };
  /** 0.12.4: the runtime's own usage telemetry from this thread: `off`, or `refused` = it cannot be switched off from here, so the runtime is not loaded (absent with a runtime given by the host) */ runtimeTelemetry?: 'off' | 'refused';
  /** the configured runtimeDir, if any */ runtimeDir?: string; threads: number; batch: number; maxTokens: number; pooling: 'cls' | 'mean';
  /** what the stored vectors recorded (absent when there are none) */ recorded?: { provider: string; runtime?: string; modelFile?: string; modelSha256?: string; tokenizerSha256?: string; pooling?: string; maxTokens?: number; precision?: string; endpointHost: string };
  /** what the loaded model has (only when it is loaded in this process: the hashes are never computed just to answer `status`) */ found?: { runtime: string; modelSha256: string; tokenizerSha256: string };
  /** present while the model is loaded or loading in this process */ loaded?: { loadMs: number; hashMs: number; loadedAt: string; thread: 'worker' | 'inline'; /** resident memory of the whole process, in MB */ rssMb: number };
  /** present while a load was started and has not finished */ loading?: { ms: number };
}

/** 0.12.4: what the reports say about the runtime's telemetry from this thread (in the main thread this switches it off). */
export const telemetryState = (): 'off' | 'refused' => (runtimeTelemetryRefusal() ? 'refused' : 'off');

/** The facts about the built-in embedder for these settings (and the stored vectors' meta, when there are some). */
export function localFacts(s: EmbeddingSettings, meta: VectorMeta | undefined, o: { cwd?: string; local?: LocalOpts } = {}): LocalFacts {
  const l = s.local!; const mf = modelFacts(l.modelDir, l.modelFile); const cwd = o.cwd ?? o.local?.cwd ?? process.cwd();
  const rt = locateRuntime({ ...(l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}), cwd, ...(o.local?.runtimeFrom ? { runtimeFrom: o.local.runtimeFrom } : {}) });
  const em = getLocalEmbedder(l, { ...o.local, cwd }); const st = em.state(); const info = st.info;
  return {
    provider: 'local', modelDir: l.modelDir, modelDirFound: mf.dirExists, modelFile: l.modelFile, modelFileFound: mf.model.exists, ...(mf.model.bytes !== undefined ? { modelBytes: mf.model.bytes } : {}), tokenizerFound: mf.tokenizer.exists, ...(mf.tokenizer.bytes !== undefined ? { tokenizerBytes: mf.tokenizer.bytes } : {}),
    runtime: o.local?.backend || o.local?.backendModule ? { found: true, version: 'stand-in', via: 'a runtime given by the host', looked: [] } : rt.found ? { found: true, path: rt.packageDir, version: rt.version, via: rt.via === 'runtimeDir' ? 'runtimeDir' : rt.via === 'install' ? "the librarian's own install" : 'the current project', looked: rt.looked } : { found: false, looked: rt.looked },
    ...(o.local?.backend || o.local?.backendModule ? {} : { runtimeTelemetry: telemetryState() }),
    ...(l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}), threads: l.threads, batch: s.batch, maxTokens: l.maxTokens, pooling: l.pooling,
    ...(meta ? { recorded: { provider: meta.provider ?? 'openai-compatible', ...(meta.runtime ? { runtime: meta.runtime } : {}), ...(meta.modelFile ? { modelFile: meta.modelFile } : {}), ...(meta.modelSha256 ? { modelSha256: meta.modelSha256 } : {}), ...(meta.tokenizerSha256 ? { tokenizerSha256: meta.tokenizerSha256 } : {}), ...(meta.pooling ? { pooling: meta.pooling } : {}), ...(meta.maxTokens !== undefined ? { maxTokens: meta.maxTokens } : {}), ...(meta.precision ? { precision: meta.precision } : {}), endpointHost: meta.endpointHost } } : {}),
    ...(info ? { found: { runtime: info.runtime, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256 }, loaded: { loadMs: info.loadMs, hashMs: info.hashMs, loadedAt: info.loadedAt, thread: st.thread, rssMb: Math.round(process.memoryUsage().rss / 1048576) } } : {}),
    ...(st.loading ? { loading: { ms: st.loadingMs ?? 0 } } : {}),
  };
}

/** The fields of the facts of the embedder or the reranker that say what is missing on this machine. */
export type ProblemFacts = Pick<LocalFacts, 'modelDir' | 'modelDirFound' | 'modelFile' | 'modelFileFound' | 'tokenizerFound' | 'runtime' | 'runtimeDir' | 'runtimeTelemetry'>;
/** The first thing missing on this machine (the model folder, a file, the runtime), as one sentence and its one-line fix; null when nothing is missing. `block` names the settings block the fix points at (`embedding`, or `rerank` for the reranker). */
export function localProblem(f: ProblemFacts, block: 'embedding' | 'rerank' = 'embedding'): { reason: string; fix: string; kind: LocalEmbedError['kind'] } | null {
  const mf: ModelFacts = { modelDir: f.modelDir, dirExists: f.modelDirFound, model: { path: `${f.modelDir}/${f.modelFile}`, exists: f.modelFileFound }, tokenizer: { path: `${f.modelDir}/tokenizer.json`, exists: f.tokenizerFound } };
  const bad = modelProblem(mf); if (bad) return { reason: bad.message, fix: bad.fix ?? '', kind: bad.kind };
  if (!f.runtime.found) return { reason: `the ONNX runtime (${RUNTIME_PACKAGE}) was not found; looked in: ${f.runtime.looked.join('; ')}`, fix: `run ${runtimeInstallLine(f.runtimeDir)}${f.runtimeDir ? '' : ` in the folder of your application, or set ${block}.runtimeDir`}`, kind: 'runtime' };
  if (f.runtimeTelemetry === 'refused') { const r = runtimeTelemetryRefusal(); return { reason: r?.message ?? `the ONNX runtime is not loaded: its usage telemetry cannot be switched off from this thread`, fix: RUNTIME_TELEMETRY_FIX, kind: 'runtime' }; }
  return null;
}
