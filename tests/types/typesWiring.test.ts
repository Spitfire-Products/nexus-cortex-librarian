// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The TypeScript declarations ship: package.json points `types` and the `exports` conditions at them, the build writes them, and `npm pack --dry-run --json` lists them. The full proof (a scratch consumer project that installs the tarball
// and compiles under `strict`) is `npm run verify:types`; it needs the network for the registry and a minute, so it is a script, not a unit test. The checks that need a built dist/ are skipped when there is none.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as { types: string; main: string; files: string[]; scripts: Record<string, string>; exports: Record<string, string | Record<string, string>> };
const built = fs.existsSync(path.join(pkgDir, 'dist', 'types', 'index.d.ts'));

describe('declarations are wired', () => {
  it('types and the exports conditions point at dist/types, types first, and the JavaScript entry points are unchanged', () => {
    expect(pkg.types).toBe('./dist/types/index.d.ts'); expect(pkg.main).toBe('./dist/index.js');
    expect(pkg.exports['.']).toEqual({ types: './dist/types/index.d.ts', default: './dist/index.js' }); expect(Object.keys(pkg.exports['.'] as object)[0]).toBe('types');
    expect(pkg.exports['./extract']).toEqual({ types: './dist/types/extract/browser.d.ts', default: './dist/browser/index.js' }); expect(Object.keys(pkg.exports['./extract'] as object)[0]).toBe('types');
    expect(pkg.exports['./package.json']).toBe('./package.json'); expect(pkg.files).toContain('dist');
  });
  it('the build emits them after the bundle, and a script proves them with a consumer', () => {
    expect(pkg.scripts['build']).toMatch(/node build\.mjs && node scripts\/emit-types\.mjs$/); expect(pkg.scripts['build:types']).toBe('node scripts/emit-types.mjs'); expect(pkg.scripts['verify:types']).toBe('node scripts/verify-types.mjs');
    for (const f of ['scripts/emit-types.mjs', 'scripts/verify-types.mjs']) expect(fs.existsSync(path.join(pkgDir, f)), f).toBe(true);
  });
  it.skipIf(!built)('the emitted declarations carry the facade, the error type and the contract constant; no test and no machine path is in them', () => {
    const read = (f: string): string => fs.readFileSync(path.join(pkgDir, 'dist', 'types', f), 'utf8');
    expect(read('index.d.ts')).toMatch(/createLibrarian/); expect(read('api.d.ts')).toMatch(/export declare function createLibrarian\(opts\?: LibrarianOptions\): Librarian;/); expect(read('api.d.ts')).toContain('export declare const CONTRACT_VERSION = 1;');
    expect(read('errors.d.ts')).toMatch(/'unknown_corpus' \| 'invalid_argument' \| 'read_only' \| 'failed'/); expect(fs.existsSync(path.join(pkgDir, 'dist', 'types', 'extract', 'browser.d.ts'))).toBe(true);
    const all: string[] = []; (function walk(d: string) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else all.push(p); } })(path.join(pkgDir, 'dist', 'types'));
    expect(all.some((f) => /\.test\.|[\\/]tests[\\/]/.test(f))).toBe(false); expect(all.filter((f) => !f.endsWith('.d.ts'))).toEqual([]);
    for (const f of all) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/\/home\/|\/Users\//);
  });
  it.skipIf(!built)('`npm pack --dry-run --json` lists the declaration files the fields point at (and no tests)', () => {
    const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: pkgDir, encoding: 'utf8', timeout: 60000 }); expect(r.status, r.stderr).toBe(0);
    const files = (JSON.parse(r.stdout) as Array<{ files: Array<{ path: string }> }>)[0]!.files.map((f) => f.path);
    for (const f of ['dist/types/index.d.ts', 'dist/types/api.d.ts', 'dist/types/errors.d.ts', 'dist/types/allow.d.ts', 'dist/types/extract/browser.d.ts', 'dist/index.js', 'dist/browser/index.js']) expect(files, f).toContain(f);
    expect(files.filter((f) => f.endsWith('.d.ts')).length).toBeGreaterThan(30); expect(files.some((f) => /(^|\/)tests?\//.test(f))).toBe(false);
  });
});
