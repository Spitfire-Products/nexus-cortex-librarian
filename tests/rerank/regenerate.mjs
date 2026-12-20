// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Writes tests/golden/dark-identity-rerank-0.8.1.json from a source tree that has NO rerank code (the 0.8.1 release). Run it ONLY against that tree, never against the current sources:
//   node tests/rerank/regenerate.mjs <package folder of the 0.8.1 sources> <output file>
// The package folder must hold src/ and the tests/ helpers (tests/embedding/darkCapture.ts, tests/api/world.ts) and be able to resolve the package's dependencies (a node_modules beside it or above it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const [pkgArg, outArg] = process.argv.slice(2); if (!pkgArg || !outArg) { console.error('usage: node tests/rerank/regenerate.mjs <package folder> <output file>'); process.exit(2); }
const pkg = path.resolve(pkgArg); const here = path.dirname(fileURLToPath(import.meta.url));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rr-dark-'));
try {
  const target = path.join(pkg, 'tests', 'rerank'); fs.mkdirSync(target, { recursive: true }); fs.copyFileSync(path.join(here, 'darkCaptureRerank.ts'), path.join(target, 'darkCaptureRerank.ts'));
  const bundle = path.join(pkg, 'tests', 'rerank', '.capture.mjs');
  await esbuild.build({ entryPoints: [path.join(target, 'darkCaptureRerank.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', target: 'node20', packages: 'external', logLevel: 'silent' });
  const { captureAll } = await import(pathToFileURL(bundle).href);
  const version = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  const output = await captureAll(pkg, scratch, version);
  fs.writeFileSync(path.resolve(outArg), JSON.stringify({ note: `captured from the ${version} sources, before any rerank code existed (node tests/rerank/regenerate.mjs); ${Object.keys(output).length} outputs`, version, output }, null, 2) + '\n');
  console.log(`wrote ${Object.keys(output).length} outputs from ${version} to ${outArg}`);
} finally { fs.rmSync(scratch, { recursive: true, force: true }); }
