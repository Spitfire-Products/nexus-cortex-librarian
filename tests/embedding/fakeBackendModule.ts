// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The fake runtime as a module a WORKER THREAD can load (a function cannot cross the thread boundary): built by the tests with esbuild and named in `backendModule`. FAKE_EMBED_BUSY_MS makes every run block its thread.
import type { BackendFactory } from '../../src/embed/localBackend.js';
import { FakeBackend } from './fakeLocal.js';
const factory: BackendFactory = async () => new FakeBackend({ busyMs: Number(process.env['FAKE_EMBED_BUSY_MS'] ?? 0), runtime: 'fake-runtime@0.0.1' });
export default factory;
