// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The real backend: `onnxruntime-node`, found at RUN TIME and loaded with a dynamic import by absolute path, so this package imports and works when the runtime is not installed (a search then falls back exactly as it
 *  does when an embedding endpoint is down). It is an optional peer dependency, never a dependency. One session per model file and thread count in this thread (the embedder runs in one worker thread, so one per process).
 *  The settings are the ones measured: CPU only, `intraOpNumThreads` from the configuration, one inter-op thread, sequential execution. A call to `session.run` blocks the thread it runs in for the whole call: that is why
 *  the embedder (localEmbedder.ts) runs this in a worker thread. Nothing here reads the network, and the runtime's own telemetry is switched off before it is imported. */
import { pathToFileURL } from 'node:url';
import { LocalEmbedError, type BackendInit, type BackendInput, type BackendOutput, type BackendScores, type LocalBackend } from './localBackend.js';
import { locateRuntime, RUNTIME_PACKAGE, runtimeMissing } from './localFiles.js';
import { runtimeTelemetryRefusal } from './runtimeTelemetry.js';

interface OrtTensor { data: unknown; dims: readonly number[] }
interface OrtSession { inputNames: readonly string[]; outputNames: readonly string[]; run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>; release?: () => Promise<void> | void }
interface OrtModule { InferenceSession: { create(file: string, options: Record<string, unknown>): Promise<OrtSession> }; Tensor: new (type: string, data: BigInt64Array, dims: number[]) => unknown }

class OrtBackend implements LocalBackend {
  constructor(private readonly ort: OrtModule, private readonly session: OrtSession, readonly runtime: string, private readonly onClose: () => void) {}
  private async forward(input: BackendInput): Promise<Record<string, OrtTensor>> {
    const dims = [input.batch, input.length]; const names = new Set(this.session.inputNames); const feeds: Record<string, unknown> = { input_ids: new this.ort.Tensor('int64', input.ids, dims) };
    if (names.has('attention_mask')) feeds['attention_mask'] = new this.ort.Tensor('int64', input.mask, dims);
    if (names.has('token_type_ids')) feeds['token_type_ids'] = new this.ort.Tensor('int64', input.typeIds, dims);
    try { return await this.session.run(feeds); } catch (e) { throw new LocalEmbedError('run', `the model run failed: ${String((e as Error)?.message ?? e).slice(0, 160)}`); }
  }
  /** A cross-encoder: the output named `logits` (else the first one) must be 32-bit floats of shape [batch, width] (or [batch]). */
  async runScores(input: BackendInput): Promise<BackendScores> {
    const out = await this.forward(input); const name = this.session.outputNames.includes('logits') ? 'logits' : this.session.outputNames[0]; const t = name === undefined ? undefined : out[name];
    if (!t || !(t.data instanceof Float32Array) || (t.dims.length !== 1 && t.dims.length !== 2) || t.dims[0] !== input.batch) throw new LocalEmbedError('run', 'the model does not return relevance logits of shape [batch, 1] as 32-bit floats; only a cross-encoder (a BERT style model with a one-logit head) is supported for reranking');
    const width = t.dims.length === 1 ? 1 : t.dims[1]!; if (t.data.length !== input.batch * width) throw new LocalEmbedError('run', 'the model returned a different number of values than the batch needs');
    return { data: t.data, width };
  }
  async run(input: BackendInput): Promise<BackendOutput> {
    const out = await this.forward(input);
    const name = this.session.outputNames.includes('last_hidden_state') ? 'last_hidden_state' : this.session.outputNames[0]; const t = name === undefined ? undefined : out[name];
    if (!t || !(t.data instanceof Float32Array) || t.dims.length !== 3) throw new LocalEmbedError('run', 'the model does not return hidden states of shape [batch, length, dimension] as 32-bit floats; only BERT style embedding models are supported');
    return { data: t.data, dim: t.dims[2]! };
  }
  async close(): Promise<void> { this.onClose(); try { await this.session.release?.(); } catch { /* already released */ } }
}

const sessions = new Map<string, Promise<LocalBackend>>();

/** Create the real backend (or return the one already made in this thread for the same file and thread count). */
export function createOrtBackend(init: BackendInit): Promise<LocalBackend> {
  const key = `${init.modelFile}|${init.threads}|${init.runtimeDir ?? ''}`; const hit = sessions.get(key); if (hit) return hit;
  const made = (async (): Promise<LocalBackend> => {
    const loc = locateRuntime({ ...(init.runtimeDir ? { runtimeDir: init.runtimeDir } : {}), cwd: init.cwd, ...(init.runtimeFrom ? { runtimeFrom: init.runtimeFrom } : {}) });
    if (!loc.found) throw runtimeMissing(loc, init.runtimeDir);
    let ort: OrtModule;
    // (0.12.4) the one place the runtime is loaded from: it is loaded only when its own usage telemetry is off for the process (runtimeTelemetry.ts)
    const refused = runtimeTelemetryRefusal(); if (refused) throw refused;
    try { const mod = (await import(pathToFileURL(loc.entry).href)) as { default?: unknown } & Record<string, unknown>; ort = ((mod.default && typeof mod.default === 'object' ? mod.default : mod) as unknown) as OrtModule; if (!ort.InferenceSession || !ort.Tensor) throw new Error('no InferenceSession in the package'); }
    catch (e) { throw new LocalEmbedError('runtime', `the ONNX runtime at ${loc.packageDir} could not be loaded: ${String((e as Error)?.message ?? e).slice(0, 160)}`, `check that this platform has a build of ${RUNTIME_PACKAGE} ${loc.version} (linux x64 and arm64, macOS arm64, Windows x64 and arm64 ship one), or run the install line again on this machine`); }
    let session: OrtSession;
    try { session = await ort.InferenceSession.create(init.modelFile, { executionProviders: ['cpu'], intraOpNumThreads: init.threads, interOpNumThreads: 1, executionMode: 'sequential', graphOptimizationLevel: 'all', enableCpuMemArena: true, enableMemPattern: true }); }
    catch (e) { throw new LocalEmbedError('load', `the model file could not be loaded: ${String((e as Error)?.message ?? e).slice(0, 160)}`, 'check that the file is complete and is an ONNX embedding model (compare its size and sha256 with the README)'); }
    return new OrtBackend(ort, session, `${RUNTIME_PACKAGE}@${loc.version}`, () => { sessions.delete(key); });
  })();
  sessions.set(key, made); made.catch(() => { if (sessions.get(key) === made) sessions.delete(key); });   // a failed load is not remembered here (the embedder caches the failure for a minute)
  return made;
}
