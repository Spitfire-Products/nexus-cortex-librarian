// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The fake runtime as a module a WORKER THREAD can load (a function cannot cross the thread boundary): built by the tests with esbuild and named in `backendModule`. FAKE_EMBED_BUSY_MS makes every run block its thread.
import fs from 'node:fs';
import { threadId } from 'node:worker_threads';
import type { BackendFactory } from '../../src/embed/localBackend.js';
import { FakeBackend } from './fakeLocal.js';
// FAKE_EMBED_THREAD_LOG: a file that gets the id of the thread each time a backend (a model session) is created there; FAKE_EMBED_CLOSE_LOG: a file that gets one line each time the backend is closed (so a test can see the worker was asked to release the model); FAKE_EMBED_LOAD_MS: how long creating the backend takes
const factory: BackendFactory = async () => {
  const load = Number(process.env['FAKE_EMBED_LOAD_MS'] ?? 0); if (load) await new Promise((r) => setTimeout(r, load));
  const b = new FakeBackend({ busyMs: Number(process.env['FAKE_EMBED_BUSY_MS'] ?? 0), runtime: 'fake-runtime@0.0.1' }); const log = process.env['FAKE_EMBED_CLOSE_LOG']; const threads = process.env['FAKE_EMBED_THREAD_LOG']; if (threads) fs.appendFileSync(threads, `${threadId}\n`);
  if (log) { const was = b.close.bind(b); b.close = () => { was(); fs.appendFileSync(log, 'closed\n'); }; }
  return b;
};
export default factory;
