// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Rewrites tests/contract/golden/v1-meta/*.json (the document-metadata shapes) from the live API. Run it ONLY for a change that ADDS a key (or a whole shape), and read the diff before you commit it. The ten golden files of
// golden/v1/ are written by regenerate.mjs and are not touched here.
//   node tests/contract/regenerateMeta.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const scratch = fs.mkdtempSync(path.join(here, '.tmp-'));   // beside the sources, so the bundle finds the package's dependencies
try {
  const out = path.join(scratch, 'captureMeta.mjs');
  await esbuild.build({ entryPoints: [path.join(here, 'captureMeta.ts')], outfile: out, bundle: true, platform: 'node', format: 'esm', target: 'node20', packages: 'external', logLevel: 'silent' });
  const { captureMetaContract, META_SHAPES } = await import(pathToFileURL(out).href);
  const { shapes, world } = await captureMetaContract();
  const dir = path.join(here, 'golden', 'v1-meta'); fs.mkdirSync(dir, { recursive: true });
  for (const name of META_SHAPES) fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shapes[name], null, 2) + '\n');
  world.cleanup(); console.log(`wrote ${META_SHAPES.length} golden files to ${dir}`);
} finally { fs.rmSync(scratch, { recursive: true, force: true }); }
