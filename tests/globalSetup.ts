// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Runs once in the test runner's MAIN process, before it forks its test processes (which inherit its environment). The optional ONNX runtime sends usage telemetry unless ORT_DISABLE_TELEMETRY=1 is in the environment of the process before it loads, and
// some tests start worker threads, which cannot put it there. Set here, the package's own tests never emit any (and the opt-in tests with the real model can load the runtime at all; see src/embed/runtimeTelemetry.ts).
// And (redaction) NO TEST READS THE USER'S REAL POLICY FILE: the policy is looked for under `CORTEX_HOME` / `HOME`, so the test processes get an empty temporary home, whoever starts the run.
export default function setup(): () => void {
  process.env['ORT_DISABLE_TELEMETRY'] = '1';
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-home-'));
  process.env['HOME'] = home; process.env['USERPROFILE'] = home; delete process.env['CORTEX_HOME']; delete process.env['NEXUS_REDACTION_POLICY'];
  return () => fs.rmSync(home, { recursive: true, force: true });
}
