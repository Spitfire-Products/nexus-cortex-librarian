// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Worker-thread entry (built as its own file, dist/searchWorker.js; started by workerClient.ts). It owns its own module instances, so the index memo and the BM25
 *  caches (store.ts, retrieve.ts) live here and stay warm across calls, and the synchronous work (index load, BM25 build, the sgrep child process) never runs on the
 *  host's event loop. Protocol: request {id, op: 'search'|'answer'|'reset', env, cwd, args} → reply {id, ok: true, result} | {id, ok: false, error}; one {type: 'ready'}
 *  when the module has loaded. The configuration is re-read on every request (env and cwd travel with it), exactly as the inline path does. */
import { isMainThread, parentPort } from 'node:worker_threads';
import { normalizeAllowList } from './allow.js';
import { runConfigured, type ReadArgs, type ReadOp } from './ops.js';
import { resetCaches } from './store.js';

interface Request { id: number; op: ReadOp | 'reset'; env?: Record<string, string>; cwd?: string; args?: ReadArgs; /** the allow-list of THIS request's caller (absent = unrestricted): it travels with every request, the worker keeps none of its own, so servers with different lists can share one worker */ allowedCorpora?: string[]; }

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on('message', (m: Request) => {
    void (async () => {
      try {
        if (m.op === 'reset') { resetCaches(); port.postMessage({ id: m.id, ok: true, result: null }); return; }
        const result = await runConfigured(m.op, m.args!, (m.env ?? {}) as NodeJS.ProcessEnv, m.cwd ?? process.cwd(), normalizeAllowList(m.allowedCorpora));
        port.postMessage({ id: m.id, ok: true, result });
      } catch (e) {
        port.postMessage({ id: m.id, ok: false, error: { name: (e as Error)?.name ?? 'Error', message: (e as Error)?.message ?? String(e) } });
      }
    })();
  });
  port.postMessage({ type: 'ready' });
}
