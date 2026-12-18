#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A spreadsheet of document data (saved as CSV) as the sidecar of a library:  node csv-to-sidecar.mjs sheet.csv [library.meta.json]
// The first column is the path of the document relative to the library's folder; every other column is named after a metadata field (doc_id, revision, effective_date, status ...).
// Empty cells are left out; the values go through the librarian's usual rules when it reads the file (dates, revisions, placeholders). Put the result at the root of the library's folder, then run `nexus-librarian index <id>`.
import fs from 'node:fs';
const [inFile, outFile = 'library.meta.json'] = process.argv.slice(2); if (!inFile) { console.error('usage: node csv-to-sidecar.mjs sheet.csv [library.meta.json]'); process.exit(2); }
const text = fs.readFileSync(inFile, 'utf8').replace(/^\uFEFF/, ''), rows = []; let row = [], cell = '', quoted = false;
for (let i = 0; i < text.length; i++) {
  const c = text[i];
  if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
  else if (c === '"') quoted = true;
  else if (c === ',') { row.push(cell); cell = ''; }
  else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
  else cell += c;
}
if (cell || row.length) rows.push([...row, cell]);
const [head, ...body] = rows.filter((r) => r.some((x) => x.trim())), out = {};
for (const r of body) { const e = {}; head.slice(1).forEach((h, k) => { if (h.trim() && (r[k + 1] ?? '').trim()) e[h.trim()] = r[k + 1].trim(); }); if (r[0].trim()) out[r[0].trim().replace(/\\/g, '/')] = e; }
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n'); console.log(`${Object.keys(out).length} documents -> ${outFile}`);
