// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Rewrites tests/contract/golden/v1-field/*.json (the shapes the 0.6.1 round added) from the live API. Run it ONLY for a change that ADDS a key (or a whole shape), and read the diff before you commit it. The files of golden/v1/, v1-meta/ and v1-pdfcopy/ are not touched here.
//   node tests/contract/regenerateField.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const scratch = fs.mkdtempSync(path.join(here, '.tmp-'));   // beside the sources, so the bundle finds the package's dependencies
try {
  const out = path.join(scratch, 'captureField.mjs');
  await esbuild.build({ entryPoints: [path.join(here, 'captureField.ts')], outfile: out, bundle: true, platform: 'node', format: 'esm', target: 'node20', packages: 'external', logLevel: 'silent' });
  const { captureFieldContract, FIELD_SHAPES } = await import(pathToFileURL(out).href);
  const { shapes, worlds } = await captureFieldContract();
  const dir = path.join(here, 'golden', 'v1-field'); fs.mkdirSync(dir, { recursive: true });
  for (const name of FIELD_SHAPES) fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shapes[name], null, 2) + '\n');
  for (const w of worlds) w.cleanup(); console.log(`wrote ${FIELD_SHAPES.length} golden files to ${dir}`);
} finally { fs.rmSync(scratch, { recursive: true, force: true }); }
