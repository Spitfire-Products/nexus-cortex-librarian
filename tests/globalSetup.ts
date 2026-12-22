// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Runs once in the test runner's MAIN process, before its worker threads start. The optional ONNX runtime sends usage telemetry unless ORT_DISABLE_TELEMETRY=1 is in the environment of the process before it loads, and a
// test runs in a worker thread, which cannot put it there. Set here, the package's own tests never emit any (and the opt-in tests with the real model can load the runtime at all; see src/embed/runtimeTelemetry.ts).
export default function setup(): void { process.env['ORT_DISABLE_TELEMETRY'] = '1'; }
