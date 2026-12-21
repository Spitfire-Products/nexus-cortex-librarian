// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The host side of the built-in embedder: ONE engine per model file in this process, behind a queue, in ONE worker thread.
 *
 *  Why a worker, and why one for questions and indexing alike. A model run blocks its thread for the whole call (about 35 ms for a question, 1 to 4 s for a batch of passages, measured on 2 threads), and
 *  creating the session takes about a second (more with a cold disk). On the host's thread that would freeze every request of a web server for those seconds. In a worker the host stays responsive, there
 *  is one copy of the weights in memory (about 500 MB) however many libraries and `createLibrarian` instances use it, and the work is serialised, so a second request never doubles the memory peak.
 *  The queue puts a QUESTION ahead of every queued indexing batch, so a search waits for at most the batch that is running, never for the whole index.
 *  A question that arrives before the model has loaded waits at most COLD_QUERY_WAIT_MS: then the search goes on with words (and sgrep) and says so, the model keeps loading, and the next question finds it ready;
 *  `prepare()` pays the load up front. A failed load is remembered for a minute so that each question does not repeat it.
 *
 *  Without a worker file (a source checkout, or a package whose dist/ lacks dist/embedWorker.js) the same engine runs inline in the calling thread: correct, but it blocks that thread while it runs. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { LocalEmbedError, type BackendFactory } from './localBackend.js';
import { LocalEngine, serve, type EngineInit, type LoadedInfo, type Pooling, type WorkerReply, type WorkerRequest } from './localEngine.js';

/** A question that finds the model not loaded yet waits at most this long. */
export const COLD_QUERY_WAIT_MS = 3000;
/** How long a failed load is remembered (a question does not retry the load before that). */
export const LOAD_FAILURE_MS = 60_000;
/** Default time `prepare()` and the first indexing batch may take to load the model. */
export const DEFAULT_LOAD_TIMEOUT_MS = 60_000;

/** How the embedder is run: tests and hosts only. `backend` (a function, so inline only) replaces the real runtime; `backendModule` does the same inside a worker; `workerFile: null` forces the inline path;
 *  `runtimeFrom` is the file the "where the librarian is installed" lookup starts from. */
export interface LocalOpts { workerFile?: string | null; backend?: BackendFactory; backendModule?: string; runtimeFrom?: string; cwd?: string }
/** What the embedder needs from the settings of a library. */
export interface LocalTarget { modelDir: string; modelFile: string; threads: number; runtimeDir?: string }
export interface JobOptions { priority: 'query' | 'index'; pooling: Pooling; maxTokens: number; batch: number; timeoutMs: number }

/** The dist/embedWorker.js next to this code (this code sits in dist/index.js or a dist/chunk-*.js, the same folder); null in a source checkout. */
export function defaultEmbedWorkerFile(fromUrl: string = import.meta.url): string | null {
  try { const f = path.join(path.dirname(fileURLToPath(fromUrl)), 'embedWorker.js'); return fs.statSync(f).isFile() ? f : null; } catch { return null; }
}

type DistributiveOmit<T, K extends string> = T extends unknown ? Omit<T, K> : never;
export interface Transport { send(req: WorkerRequest): Promise<WorkerReply>; close(): void; readonly thread: 'worker' | 'inline' }

class InlineTransport implements Transport {
  readonly thread = 'inline' as const; private readonly engine: LocalEngine;
  constructor(init: EngineInit, factory?: BackendFactory) { this.engine = new LocalEngine(init, factory); }
  send(req: WorkerRequest): Promise<WorkerReply> { return serve(this.engine, req); }
  close(): void { void this.engine.close().catch(() => undefined); }
}

class WorkerTransport implements Transport {
  readonly thread = 'worker' as const; private worker: Worker | null = null; private readonly pending = new Map<number, (r: WorkerReply) => void>();
  constructor(private readonly file: string, private readonly init: EngineInit, private readonly onExit: () => void) {}
  private start(): Worker {
    const w = new Worker(pathToFileURL(this.file), { name: 'librarian-embed' }); w.unref();   // an idle worker never keeps a process alive; a waiting request does, through its own timer
    w.on('message', (m: WorkerReply | { type: 'ready' }) => { if ('type' in m) return; const done = this.pending.get(m.id); if (done) { this.pending.delete(m.id); done(m); } });
    w.on('error', () => { /* the 'exit' event that follows carries the handling */ });
    w.on('exit', () => { if (this.worker !== w) return; this.worker = null; const all = [...this.pending]; this.pending.clear(); for (const [id, done] of all) done({ id, ok: false, error: { kind: 'stopped', message: 'the embedding worker stopped unexpectedly', fix: 'look at the last lines the process printed; if the machine is short of memory, free some and ask again' } }); this.onExit(); });
    w.postMessage({ type: 'init', init: this.init }); return w;
  }
  send(req: WorkerRequest): Promise<WorkerReply> {
    return new Promise((resolve) => {
      let w: Worker; try { w = this.worker ?? (this.worker = this.start()); } catch (e) { resolve({ id: req.id, ok: false, error: { kind: 'load', message: `the embedding worker could not start: ${String((e as Error)?.message ?? e).slice(0, 120)}` } }); return; }
      this.pending.set(req.id, resolve); try { w.postMessage(req); } catch (e) { this.pending.delete(req.id); resolve({ id: req.id, ok: false, error: { kind: 'run', message: `the embedding request could not be sent: ${String((e as Error)?.message ?? e).slice(0, 120)}` } }); }
    });
  }
  close(): void { const w = this.worker; this.worker = null; if (w) void w.terminate().catch(() => undefined); const all = [...this.pending]; this.pending.clear(); for (const [id, done] of all) done({ id, ok: false, error: { kind: 'stopped', message: 'the embedder was closed' } }); }
}

interface Job { req: WorkerRequest; priority: 'query' | 'index'; resolve(v: WorkerReply & { ok: true }): void; reject(e: LocalEmbedError): void; timer: NodeJS.Timeout; state: 'queued' | 'sent' | 'abandoned' }
/** An environment problem is remembered for a minute; a failure of one request (a run, a timeout) is not. */
const REMEMBERED: ReadonlySet<string> = new Set(['runtime', 'model-dir', 'model-file', 'tokenizer', 'tokenizer-unsupported', 'load']);

export interface EmbedderState { loaded: boolean; loading: boolean; thread: 'worker' | 'inline'; info: LoadedInfo | null; /** ms since the load began, while it is running */ loadingMs?: number; failure?: { kind: string; message: string; fix?: string; at: string } }

export class LocalEmbedder {
  private transport: Transport | null = null; private queue: Job[] = []; private current: Job | null = null; private seq = 0; private closed = false;
  private info: LoadedInfo | null = null; private failure: { error: LocalEmbedError; at: number } | null = null; private loadStart: number | null = null; private threadKind: 'worker' | 'inline';
  constructor(readonly init: EngineInit, private readonly make: (onExit: () => void) => Transport, thread: 'worker' | 'inline') { this.threadKind = thread; }

  get loadedInfo(): LoadedInfo | null { return this.info; }
  state(): EmbedderState {
    const f = this.failure;
    return { loaded: !!this.info, loading: this.loadStart !== null && !this.info, thread: this.threadKind, info: this.info, ...(this.loadStart !== null && !this.info ? { loadingMs: Date.now() - this.loadStart } : {}), ...(f ? { failure: { kind: f.error.kind, message: f.error.message, ...(f.error.fix ? { fix: f.error.fix } : {}), at: new Date(f.at).toISOString() } } : {}) };
  }

  private enqueue(req: DistributiveOmit<WorkerRequest, 'id'>, priority: 'query' | 'index', timeoutMs: number, what: 'load' | 'question' | 'batch'): Promise<WorkerReply & { ok: true }> {
    if (this.closed) return Promise.reject(new LocalEmbedError('stopped', 'the embedder was closed'));
    return new Promise((resolve, reject) => {
      const id = ++this.seq; const warm = !!this.info;
      const wait = what === 'question' && !warm ? Math.min(timeoutMs, COLD_QUERY_WAIT_MS) : timeoutMs;
      const job: Job = { req: { ...req, id } as WorkerRequest, priority, resolve, reject, state: 'queued', timer: setTimeout(() => {
        if (job.state === 'queued') this.queue = this.queue.filter((j) => j !== job); else job.state = 'abandoned';
        const loading = !this.info && this.loadStart !== null;
        reject(new LocalEmbedError('timeout', loading ? `the embedding model is still loading (${Math.round((Date.now() - this.loadStart!) / 100) / 10} s so far); it keeps loading and the next question will find it ready` : `the local embedder did not answer within ${Math.round(wait / 100) / 10} s`));
      }, wait) };
      // a question goes ahead of every queued indexing job (and behind the other questions); an indexing job goes to the back
      if (priority === 'query') { const at = this.queue.findIndex((j) => j.priority === 'index'); if (at < 0) this.queue.push(job); else this.queue.splice(at, 0, job); } else this.queue.push(job);
      this.pump();
    });
  }

  private pump(): void {
    if (this.current || this.closed) return; const job = this.queue.shift(); if (!job) return;
    this.current = job; job.state = 'sent';
    const tr = this.transport ??= this.make(() => { this.transport = null; this.info = null; this.loadStart = null; });
    if (!this.info && this.loadStart === null) this.loadStart = Date.now();
    void tr.send(job.req).then((r) => {
      this.current = null; clearTimeout(job.timer);
      if (r.ok && r.info) { this.info = r.info; this.failure = null; }
      if (!r.ok) {
        if (!this.info) this.loadStart = null;
        const le = new LocalEmbedError(r.error.kind, r.error.message, r.error.fix);
        if (REMEMBERED.has(le.kind)) this.failure = { error: le, at: Date.now() };
        if (job.state !== 'abandoned') job.reject(le);
      } else if (job.state !== 'abandoned') job.resolve(r);
      this.pump();
    });
  }

  private remembered(): LocalEmbedError | null { const f = this.failure; return f && Date.now() - f.at < LOAD_FAILURE_MS ? f.error : null; }

  /** Load the model now (a host calls this at start-up). `retry` forgets a remembered failure first. Resolves with what the engine knows about itself. */
  async prepare(o: { timeoutMs?: number; retry?: boolean } = {}): Promise<LoadedInfo> {
    if (o.retry) this.failure = null; if (this.info) return this.info; const bad = this.remembered(); if (bad) throw bad;
    const r = await this.enqueue({ op: 'load' }, 'query', o.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS, 'load'); return r.result as LoadedInfo;
  }

  /** One vector per text, in order, normalised (not yet stored as int8). A question (`priority: 'query'`) goes ahead of queued indexing batches. */
  async embed(texts: string[], o: JobOptions): Promise<Float32Array[]> {
    const bad = this.remembered(); if (bad && !this.info) throw bad;
    const first = !this.info && o.priority === 'index';   // the first indexing batch pays for the load
    const r = await this.enqueue({ op: 'embed', texts, pooling: o.pooling, maxTokens: o.maxTokens, batch: o.batch }, o.priority, first ? Math.max(o.timeoutMs, DEFAULT_LOAD_TIMEOUT_MS) : o.timeoutMs, o.priority === 'query' ? 'question' : 'batch');
    return r.result as Float32Array[];
  }

  /** Stop the worker and free the model; the next call starts it again. */
  async close(): Promise<void> {
    this.closed = true; for (const j of this.queue.splice(0)) { clearTimeout(j.timer); j.reject(new LocalEmbedError('stopped', 'the embedder was closed')); }
    this.transport?.close(); this.transport = null; this.info = null; this.loadStart = null;
  }
}

// ---- one embedder per model file in this process ----------------------------------------------------------------------------------------------------------------------------------------------

const registry = new Map<string, LocalEmbedder>(); const byFactory = new WeakMap<BackendFactory, Map<string, LocalEmbedder>>();

/** The embedder for a model file (the same one for every library and every `createLibrarian` instance of this process that names it; the folder the runtime lookup starts from is the first caller's). */
export function getLocalEmbedder(t: LocalTarget, o: LocalOpts = {}): LocalEmbedder {
  const init: EngineInit = { modelDir: t.modelDir, modelFile: t.modelFile, threads: t.threads, ...(t.runtimeDir ? { runtimeDir: t.runtimeDir } : {}), cwd: o.cwd ?? process.cwd(), ...(o.runtimeFrom ? { runtimeFrom: o.runtimeFrom } : {}), ...(o.backendModule ? { backendModule: o.backendModule } : {}) };
  const key = JSON.stringify([init.modelDir, init.modelFile, init.threads, init.runtimeDir ?? '', init.runtimeFrom ?? '', init.backendModule ?? '', o.workerFile === undefined ? '' : String(o.workerFile)]);
  const store = o.backend ? (byFactory.get(o.backend) ?? byFactory.set(o.backend, new Map()).get(o.backend)!) : registry;
  const hit = store.get(key); if (hit) return hit;
  const file = o.backend ? null : o.workerFile === undefined ? defaultEmbedWorkerFile() : o.workerFile;
  let em: LocalEmbedder;
  const make = (onExit: () => void): Transport => (file ? new WorkerTransport(file, init, onExit) : new InlineTransport(init, o.backend));
  em = new LocalEmbedder(init, make, file ? 'worker' : 'inline'); store.set(key, em);
  return em;
}

/** Stop every embedder this process started (tests and hosts that shut down; an idle worker never keeps a process alive by itself). */
export async function closeLocalEmbedders(): Promise<void> { const all = [...registry.values()]; registry.clear(); await Promise.all(all.map((e) => e.close())); }
