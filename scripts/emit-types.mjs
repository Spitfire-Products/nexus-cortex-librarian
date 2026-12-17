#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Emits the TypeScript declarations (.d.ts) of the public API into <outdir>/types (default dist/types). The JavaScript is bundled by esbuild (build.mjs), which does not write types, so this
// runs the TypeScript compiler on the two public entry points, `src/index.ts` (the package) and `src/extract/browser.ts` (`@nexus-cortex/librarian/extract`), with the options of the package's own
// tsconfig.json, and emits declarations only: nothing under src/cli.ts, src/server.ts, src/searchWorker.ts or tests/ is part of the public types. The build fails when the public surface does not type-check.
// LIBRARIAN_OUTDIR (the same variable build.mjs reads) lets a smoke build go elsewhere. It uses the compiler API, not a second tsconfig file, so it works in the monorepo (tsconfig extends the repo base)
// and in the package's own repository (tsconfig inlined) alike.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(path.resolve(pkgDir, process.env.LIBRARIAN_OUTDIR || 'dist'), 'types');
const cfgPath = path.join(pkgDir, 'tsconfig.json');
const fail = (msg) => { console.error(`[types] ${msg}`); process.exit(1); };

const read = ts.readConfigFile(cfgPath, ts.sys.readFile);
if (read.error) fail(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, pkgDir, undefined, cfgPath);
const src = path.join(pkgDir, 'src');
const roots = [path.join(src, 'index.ts'), path.join(src, 'extract', 'browser.ts')];
for (const f of roots) if (!fs.existsSync(f)) fail(`missing entry point ${f}`);

const options = {
  ...parsed.options,
  noEmit: false, declaration: true, emitDeclarationOnly: true, declarationMap: false, sourceMap: false, inlineSources: false,
  incremental: false, composite: false, outDir, rootDir: src,
};
delete options.tsBuildInfoFile;

// a fresh directory every time (a stale .d.ts of a deleted source must not ship); only a directory named "types" is ever removed
if (path.basename(outDir) !== 'types') fail(`refusing to clear ${outDir}`);
fs.rmSync(outDir, { recursive: true, force: true });

const program = ts.createProgram(roots, options);
const errors = ts.getPreEmitDiagnostics(program).filter((d) => d.category === ts.DiagnosticCategory.Error);
if (errors.length) {
  const host = { getCanonicalFileName: (f) => f, getCurrentDirectory: () => pkgDir, getNewLine: () => '\n' };
  fail(`the public API does not type-check:\n${ts.formatDiagnostics(errors.slice(0, 20), host)}`);
}
const result = program.emit();
if (result.emitSkipped) fail('the compiler emitted nothing');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } })(outDir);
if (!files.some((f) => f.endsWith(path.join('types', 'index.d.ts')))) fail('index.d.ts was not written');
if (!files.some((f) => f.endsWith(path.join('extract', 'browser.d.ts')))) fail('extract/browser.d.ts was not written');
console.log(`[types] @nexus-cortex/librarian → ${path.relative(pkgDir, outDir) || outDir} (${files.length} declaration files)`);
