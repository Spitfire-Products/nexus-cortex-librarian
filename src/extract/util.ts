// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Yield to the event loop so a per-file timeout timer (a macrotask) can fire between units of work; promise-only async work never lets it run. */
export const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
