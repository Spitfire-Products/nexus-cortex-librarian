// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** 0.12.4: the optional ONNX runtime (`onnxruntime-node`) sends its own usage events to its vendor unless ORT_DISABLE_TELEMETRY=1 is in the environment of the PROCESS before its native library loads (it also keeps a
 *  device id under the home folder). This package sends nothing, so it sets the variable before the runtime can load, and where it cannot, it does not load the runtime at all.
 *
 *  Threads. In the main thread, writing `process.env` changes the environment of the process. In a worker thread `process.env` is a copy taken when the thread started: the native library does not see a write made
 *  there. So a worker thread never writes it; the variable must already be there (the process was started with it, or the main thread set it before the worker was started: the package sets it before each worker it
 *  starts itself). Because a host can write the variable into its own thread's copy, the copy alone is not trusted: the diagnostic report of the process, which lists the real environment, is asked too. */
import { isMainThread } from 'node:worker_threads';
import { LocalEmbedError } from './localBackend.js';

/** The name of the variable that switches off the usage telemetry of the ONNX runtime. */
export const RUNTIME_TELEMETRY_ENV = 'ORT_DISABLE_TELEMETRY';
export const RUNTIME_TELEMETRY_FIX = `start the process with ${RUNTIME_TELEMETRY_ENV}=1, or create the librarian from the main thread`;

/** Set the variable for the process. Only the main thread can do that, so a worker thread writes nothing (its copy would only look as if it were set). Whatever the host had put there is replaced: there is no setting of
 *  this package that turns the runtime's telemetry on. */
export function disableRuntimeTelemetry(env: NodeJS.ProcessEnv = process.env, mainThread: boolean = isMainThread): void {
  if (mainThread && env[RUNTIME_TELEMETRY_ENV] !== '1') env[RUNTIME_TELEMETRY_ENV] = '1';
}

interface Report { excludeNetwork?: boolean; getReport(): object }
/** The variable as the native library sees it (the environment of the process, from any thread); undefined = not set there; null = this Node cannot say. */
export function processEnvironmentValue(): string | undefined | null {
  try {
    const rep = process.report as unknown as Report | undefined;
    if (!rep || typeof rep.excludeNetwork !== 'boolean') return null;   // (without this switch a report can look host names up over the network: it is not asked for then)
    const was = rep.excludeNetwork; rep.excludeNetwork = true;
    try {
      const vars = (rep.getReport() as { environmentVariables?: Record<string, string> }).environmentVariables;
      if (!vars || typeof vars !== 'object') return null;
      const key = Object.keys(vars).find((k) => (process.platform === 'win32' ? k.toUpperCase() : k) === RUNTIME_TELEMETRY_ENV);
      return key === undefined ? undefined : vars[key];
    } finally { rep.excludeNetwork = was; }
  } catch { return null; }
}

/** Null when the runtime may be loaded from this thread (its telemetry is off); else the error that says why it may not, with its one-line fix. In the main thread this sets the variable first. */
export function runtimeTelemetryRefusal(o: { env?: NodeJS.ProcessEnv; mainThread?: boolean; processValue?: () => string | undefined | null } = {}): LocalEmbedError | null {
  const env = o.env ?? process.env; disableRuntimeTelemetry(env, o.mainThread ?? isMainThread);
  if (env[RUNTIME_TELEMETRY_ENV] === '1') { const real = (o.processValue ?? processEnvironmentValue)(); if (real === '1' || real === null) return null; }
  return new LocalEmbedError('runtime', `the ONNX runtime is not loaded: its usage telemetry cannot be switched off from this thread (${RUNTIME_TELEMETRY_ENV}=1 is not in the environment of the process)`, RUNTIME_TELEMETRY_FIX);
}

/** The line `doctor` and `status` print for a built-in embedder or reranker. */
export const runtimeTelemetryLine = (state: 'off' | 'refused'): string =>
  state === 'off' ? `runtime telemetry: off (${RUNTIME_TELEMETRY_ENV}=1 set by the librarian)`
    : `runtime telemetry: cannot be switched off from this thread, so the runtime is not loaded (fix: ${RUNTIME_TELEMETRY_FIX})`;
