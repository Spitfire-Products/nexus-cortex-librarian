// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Bundle @nexus-cortex/librarian. The four document-extraction libraries (mammoth, fflate, fast-xml-parser, unpdf) are `dependencies` and stay EXTERNAL like zod and the MCP SDK: mammoth and unpdf are CommonJS / very large, bundling them would multiply dist/ for nothing, and extract/ is imported lazily so a search worker never loads them. LIBRARIAN_OUTDIR (default dist) lets a smoke build go elsewhere. searchWorker is its own entry so dist/searchWorker.js is a STABLE file name (workerClient.ts starts it by that name; the shared code goes to hashed chunks). zod + the MCP SDK stay EXTERNAL (peers): the server that registers the tools must share one zod instance with them.
import * as esbuild from 'esbuild';
await esbuild.build({
  entryPoints: { index: 'src/index.ts', cli: 'src/cli.ts', server: 'src/server.ts', searchWorker: 'src/searchWorker.ts' },
  outdir: process.env.LIBRARIAN_OUTDIR || 'dist', bundle: true, platform: 'node', format: 'esm', target: 'node20', splitting: true, sourcemap: true,
  external: ['zod', '@modelcontextprotocol/sdk', 'node:*', 'mammoth', 'fflate', 'fast-xml-parser', 'unpdf'], logLevel: 'warning',
});
console.log('[build] @nexus-cortex/librarian → dist/');
