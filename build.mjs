// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Bundle @nexus-cortex/librarian. The four document-extraction libraries (mammoth, fflate, fast-xml-parser, unpdf) are `dependencies` and stay EXTERNAL like zod and the MCP SDK: mammoth and unpdf are CommonJS / very large, bundling them would multiply dist/ for nothing, and extract/ is imported lazily so a search worker never loads them. LIBRARIAN_OUTDIR (default dist) lets a smoke build go elsewhere. searchWorker is its own entry so dist/searchWorker.js is a STABLE file name (workerClient.ts starts it by that name; the shared code goes to hashed chunks). embedWorker is the same for the built-in embedder (src/embed/embedWorker.ts -> dist/embedWorker.js, started by embed/localEmbedder.ts; it runs the model off the host's thread). onnxruntime-node is an OPTIONAL peer that the embedder imports by absolute path at run time, never statically: it is listed as external only so a future static import cannot pull it into dist/. zod + the MCP SDK stay EXTERNAL (peers): the server that registers the tools must share one zod instance with them.
import * as esbuild from 'esbuild';
await esbuild.build({
  entryPoints: { index: 'src/index.ts', cli: 'src/cli.ts', server: 'src/server.ts', searchWorker: 'src/searchWorker.ts', embedWorker: 'src/embed/embedWorker.ts' },
  outdir: process.env.LIBRARIAN_OUTDIR || 'dist', bundle: true, platform: 'node', format: 'esm', target: 'node20', splitting: true, sourcemap: true,
  external: ['zod', '@modelcontextprotocol/sdk', 'node:*', 'mammoth', 'fflate', 'fast-xml-parser', 'unpdf', 'onnxruntime-node'], logLevel: 'warning',
});
// The browser document reader (`@nexus-cortex/librarian/extract`, src/extract/browser.ts). A SECOND, self-contained build: platform browser, ESM, splitting on, and the four extraction libraries BUNDLED (a Vite or webpack app then needs no CommonJS interop, no `browser`-field setting and no version matching, and what the tests run in a real browser is exactly what ships). The Node build above keeps them external. Each format's reader sits behind a dynamic import() in browser.ts, so esbuild emits one chunk per format (dist/browser/chunks/): a page that only reads Word files never downloads the PDF code (pdf.js, about 1.4 MB unminified). Not minified and no source maps (the app's own bundler minifies; the maps would triple the package).
await esbuild.build({
  entryPoints: { index: 'src/extract/browser.ts' },
  outdir: (process.env.LIBRARIAN_OUTDIR || 'dist') + '/browser', bundle: true, platform: 'browser', format: 'esm', target: 'es2022', splitting: true, sourcemap: false,
  chunkNames: 'chunks/[name]-[hash]', logLevel: 'warning', legalComments: 'none',
});
console.log('[build] @nexus-cortex/librarian → dist/ (+ dist/browser/ for ./extract)');
