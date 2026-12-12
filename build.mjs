// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Bundle @nexus-cortex/librarian. searchWorker is its own entry so dist/searchWorker.js is a STABLE file name (workerClient.ts starts it by that name; the shared code goes to hashed chunks). zod + the MCP SDK stay EXTERNAL (peers): the server that registers the tools must share one zod instance with them.
import * as esbuild from 'esbuild';
await esbuild.build({
  entryPoints: { index: 'src/index.ts', cli: 'src/cli.ts', server: 'src/server.ts', searchWorker: 'src/searchWorker.ts' },
  outdir: 'dist', bundle: true, platform: 'node', format: 'esm', target: 'node20', splitting: true, sourcemap: true,
  external: ['zod', '@modelcontextprotocol/sdk', 'node:*'], logLevel: 'warning',
});
console.log('[build] @nexus-cortex/librarian → dist/');
