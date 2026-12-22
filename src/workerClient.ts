// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Client of the search worker thread (searchWorker.ts). One worker per client, started on the first call, never kept alive by itself (unref'd). A call that cannot be
 *  served by a worker (no worker file, the worker failed to start, it died twice) throws WorkerUnavailableError and the caller runs the same operation inline. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { disableRuntimeTelemetry } from './embed/runtimeTelemetry.js';
import type { ReadArgs, ReadOp } from './ops.js';

export class WorkerUnavailableError extends Error { constructor(m: string) { super(m); this.name = 'WorkerUnavailableError'; } }
export class WorkerTimeoutError extends Error { constructor(m: string) { super(m); this.name = 'WorkerTimeoutError'; } }
class WorkerExitError extends Error { }   // internal: the worker died with a request in flight

export const DEFAULT_TIMEOUT_MS = 30_000;
export const workerDisabled = (env: NodeJS.ProcessEnv): boolean => { const v = String(env.LIBRARIAN_NO_WORKER ?? '').trim().toLowerCase(); return v === '1' || v === 'true'; };
export function workerTimeoutMs(env: NodeJS.ProcessEnv): number { const n = Number(env.LIBRARIAN_WORKER_TIMEOUT_MS); return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS; }

/** The worker file next to this module: dist/searchWorker.js in the built package (this code sits in dist/index.js or a dist/chunk-*.js, the same directory).
 *  Under a TypeScript checkout (src/*.ts, vitest) there is no such file, so the answer is null and everything runs inline; tests pass an explicit file. */
export function defaultWorkerFile(fromUrl: string = import.meta.url): string | null {
  try { const f = path.join(path.dirname(fileURLToPath(fromUrl)), 'searchWorker.js'); return fs.statSync(f).isFile() ? f : null; } catch { return null; }
}

interface Pending { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout; }

export class WorkerClient {
  private worker: Worker | null = null;
  private ready = new WeakSet<Worker>();
  private pending = new Map<number, Pending>();
  private seq = 0; private crashes = 0; private closed = false;
  /** the worker could not be started or keeps dying: every call is unavailable (callers run inline) */
  disabled = false;
  /** how many times a dead worker was replaced (tests, diagnostics) */
  restarts = 0;
  constructor(private readonly file: string | null = defaultWorkerFile()) { if (!file) this.disabled = true; }

  /** TEST HOOK: the live worker thread, if any. */
  get current(): Worker | null { return this.worker; }

  private start(): Worker {
    disableRuntimeTelemetry();   // (0.12.4) a search in this thread may run the built-in model: its environment is the copy made now (embed/runtimeTelemetry.ts)
    const w = new Worker(pathToFileURL(this.file!), { name: 'librarian-search' });
    w.unref();   // an idle worker must never keep a CLI process alive; a pending request keeps it alive through its own (ref'd) timeout timer
    w.on('message', (m: { type?: string; id?: number; ok?: boolean; result?: unknown; error?: { name?: string; message?: string } }) => {
      if (m.type === 'ready') { this.ready.add(w); return; }
      if (typeof m.id !== 'number') return;
      const p = this.pending.get(m.id); if (!p) return;   // (a reply to an invalidate() we did not wait for lands here)
      this.pending.delete(m.id); clearTimeout(p.timer); this.crashes = 0;
      if (m.ok) p.resolve(m.result); else { const e = new Error(m.error?.message ?? 'search worker error'); e.name = m.error?.name ?? 'Error'; p.reject(e); }
    });
    w.on('error', () => { /* the 'exit' event that follows carries the handling */ });
    w.on('exit', () => {
      if (this.worker !== w) return;   // replaced or killed on purpose by us
      this.worker = null;
      if (!this.ready.has(w)) { this.disabled = true; this.failAll(new WorkerUnavailableError('the search worker could not start')); return; }   // old Node / bundling problem: stop trying
      if (++this.crashes >= 2) this.disabled = true;
      this.failAll(new WorkerExitError('the search worker exited'));
    });
    return w;
  }

  private failAll(e: Error): void { const all = [...this.pending.values()]; this.pending.clear(); for (const p of all) { clearTimeout(p.timer); p.reject(e); } }
  private kill(e: Error): void { const w = this.worker; this.worker = null; this.failAll(e); if (w) void w.terminate().catch(() => { /* already gone */ }); }

  private once(op: ReadOp, args: ReadArgs, env: NodeJS.ProcessEnv, cwd: string, timeoutMs: number, allowedCorpora?: readonly string[]): Promise<unknown> {
    let w: Worker; try { w = this.worker ?? (this.worker = this.start()); } catch { this.disabled = true; this.worker = null; throw new WorkerUnavailableError('the search worker could not be created'); }
    const id = ++this.seq;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new WorkerTimeoutError(`The library search did not finish within ${Math.round(timeoutMs / 1000)}s (LIBRARIAN_WORKER_TIMEOUT_MS).`));
        this.kill(new WorkerExitError('the search worker was stopped after a timeout'));   // it may be stuck: the next call starts a fresh one; calls queued behind this one are retried there
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const strEnv: Record<string, string> = {}; for (const [k, v] of Object.entries(env)) if (typeof v === 'string') strEnv[k] = v;
      try { w.postMessage({ id, op, env: strEnv, cwd, args, ...(allowedCorpora ? { allowedCorpora: [...allowedCorpora] } : {}) }); } catch (e) { this.pending.delete(id); clearTimeout(timer); reject(e as Error); }
    });
  }

  /** Run a read operation on the worker. A worker that dies mid-request is replaced once and the request retried; failing again, or a worker that cannot start, throws WorkerUnavailableError. */
  async call(op: ReadOp, args: ReadArgs, o: { env: NodeJS.ProcessEnv; cwd: string; timeoutMs?: number; /** limit this call to these libraries (allow.ts); sent with the request, never kept by the worker */ allowedCorpora?: readonly string[] }): Promise<unknown> {
    const timeoutMs = o.timeoutMs ?? workerTimeoutMs(o.env);
    for (let attempt = 0; ; attempt++) {
      if (this.disabled || this.closed) throw new WorkerUnavailableError(this.closed ? 'the search worker was closed' : 'no search worker is available');
      try { return await this.once(op, args, o.env, o.cwd, timeoutMs, o.allowedCorpora); }
      catch (e) {
        if (e instanceof WorkerExitError) { if (attempt === 0) { this.restarts++; continue; } throw new WorkerUnavailableError('the search worker keeps exiting'); }
        throw e;
      }
    }
  }

  /** After a corpus_add / corpus_remove / corpus_refresh: drop the worker's memoised indexes (the main thread's own setup code does the same with resetCaches()). Fire and forget; starts nothing. */
  invalidate(): void { if (this.worker) { try { this.worker.postMessage({ id: ++this.seq, op: 'reset' }); } catch { /* gone */ } } }

  /** Stop the worker; later calls are unavailable. */
  close(): void { this.closed = true; this.kill(new WorkerUnavailableError('the search worker was closed')); }
}

// One shared client per worker file for the whole process: servers created by reconnects must not each leave a thread (and a warm index) behind. Reference-counted.
const shared = new Map<string, { client: WorkerClient; refs: number }>();
export function acquireWorkerClient(file: string | null | undefined = undefined): { client: WorkerClient; release(): void } {
  const f = file === undefined ? defaultWorkerFile() : file; const key = f ?? '';
  let e = shared.get(key); if (!e || e.client['closed']) { e = { client: new WorkerClient(f), refs: 0 }; shared.set(key, e); }
  e.refs++; const entry = e; let done = false;
  return { client: entry.client, release: () => { if (done) return; done = true; if (--entry.refs <= 0) { entry.client.close(); if (shared.get(key) === entry) shared.delete(key); } } };
}
