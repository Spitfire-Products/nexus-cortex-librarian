#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// src/redact/ is a COPY of the redaction module's source (packages/redact/src in the monorepo, Apache-2.0), so the librarian is built and tested from its own folder alone.
//   node scripts/sync-redact.mjs           write the copy (and remove copied files whose origin is gone)
//   node scripts/sync-redact.mjs --check   compare; exit 1 with the files that differ
// Where ../redact/src does not exist (the package's own repository) there is nothing to copy from: src/redact is the source, and both modes exit 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(pkgDir, '..', 'redact', 'src');
const to = path.join(pkgDir, 'src', 'redact');
if (!fs.existsSync(from)) { console.log('no source package here: src/redact is the source'); process.exit(0); }

const header = (name) => `// COPIED from packages/redact/src/${name} by scripts/sync-redact.mjs: do not edit here\n`;
const wanted = new Map(fs.readdirSync(from).filter((f) => f.endsWith('.ts')).sort().map((f) => [f, header(f) + fs.readFileSync(path.join(from, f), 'utf8')]));
const present = fs.existsSync(to) ? fs.readdirSync(to).filter((f) => f.endsWith('.ts')) : [];
const read = (f) => fs.readFileSync(path.join(to, f), 'utf8');
const differing = [...[...wanted].filter(([f, text]) => !present.includes(f) || read(f) !== text).map(([f]) => f), ...present.filter((f) => !wanted.has(f))].sort();

if (process.argv.includes('--check')) {
  if (differing.length) { console.error(`src/redact differs from packages/redact/src (run npm run redact:sync):\n${differing.map((f) => `  ${f}`).join('\n')}`); process.exit(1); }
  console.log(`src/redact is the copy of packages/redact/src (${wanted.size} files)`);
} else {
  fs.mkdirSync(to, { recursive: true });
  for (const [f, text] of wanted) fs.writeFileSync(path.join(to, f), text);
  // only a file this script wrote is ever removed
  for (const f of present) if (!wanted.has(f) && read(f).startsWith('// COPIED from packages/redact/src/')) fs.unlinkSync(path.join(to, f));
  console.log(`copied ${wanted.size} files of packages/redact/src to src/redact${differing.length ? ` (changed: ${differing.join(', ')})` : ''}`);
}
