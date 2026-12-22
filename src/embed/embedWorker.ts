// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Worker-thread entry of the built-in embedder (built as its own file, dist/embedWorker.js; started by localEmbedder.ts). The model run blocks its thread for the whole call, so it never runs on the host's event loop.
 *  Protocol (localEngine.ts `serve`): the first message is {type: 'init', init}; then requests {id, op: 'load' | 'embed' | 'close' | 'rerank-load' | 'rerank', ...} each get one reply {id, ok, result, info} or {id, ok: false, error: {kind, message, fix?}};
 *  `info` is what the engine knows about itself once loaded (the hashes, the load time), so the host never asks twice. One {type: 'ready'} when the module has loaded. The host sends one request at a time (a `close` may follow a request that is still running; the worker answers in arrival order). */
import { isMainThread, parentPort } from 'node:worker_threads';
import { LocalEngine, serve, type EngineInit, type WorkerRequest } from './localEngine.js';
import { RerankEngines } from './rerankEngine.js';

if (!isMainThread && parentPort) {
  const port = parentPort; let engine: LocalEngine | null = null; const rerankers = new RerankEngines(); let chain: Promise<void> = Promise.resolve();   // requests are answered one after the other, in the order they arrive: a 'close' never overtakes a run
  port.on('message', (m: { type: 'init'; init: EngineInit } | WorkerRequest) => {
    if ('type' in m) { engine = new LocalEngine(m.init); return; }
    if (!engine) { port.postMessage({ id: m.id, ok: false, error: { kind: 'load', message: 'the embedding worker was not given its settings' } }); return; }
    const e = engine; chain = chain.then(async () => { port.postMessage(await serve(e, m, rerankers)); });
  });
  port.postMessage({ type: 'ready' });
}
