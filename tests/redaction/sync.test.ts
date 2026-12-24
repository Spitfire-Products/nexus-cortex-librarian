// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// src/redact is a copy of the redaction module's source (scripts/sync-redact.mjs). Where the origin is there (the monorepo), a change in it that was not copied fails here; in the package's own repository there is no origin.
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const origin = path.join(pkg, '..', 'redact', 'src');
const script = path.join(pkg, 'scripts', 'sync-redact.mjs');
const run = (file: string, args: string[] = []) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', timeout: 30000 });
const made: string[] = [];
afterAll(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
/** A scratch librarian folder that holds the script, with or without an origin beside it. */
function scratch(originFiles?: Record<string, string>): { script: string; copy: string; origin: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-sync-')); made.push(root);
  const s = path.join(root, 'librarian', 'scripts', 'sync-redact.mjs'); fs.mkdirSync(path.dirname(s), { recursive: true }); fs.copyFileSync(script, s);
  const from = path.join(root, 'redact', 'src');
  if (originFiles) { fs.mkdirSync(from, { recursive: true }); for (const [f, text] of Object.entries(originFiles)) fs.writeFileSync(path.join(from, f), text); }
  return { script: s, copy: path.join(root, 'librarian', 'src', 'redact'), origin: from };
}

describe('the copy of the redaction source', () => {
  it.skipIf(!fs.existsSync(origin))('src/redact is what packages/redact/src holds', () => {
    const r = run(script, ['--check']); expect(r.stderr).toBe(''); expect(r.status).toBe(0);
  });
  it('a change in the origin, a changed copy and a file whose origin is gone fail the check and are named; syncing repairs it', () => {
    const w = scratch({ 'a.ts': 'export const a = 1;\n', 'b.ts': 'export const b = 2;\n' });
    expect(run(w.script, ['--check']).status).toBe(1); expect(run(w.script).status).toBe(0); expect(run(w.script, ['--check']).status).toBe(0);
    expect(fs.readFileSync(path.join(w.copy, 'a.ts'), 'utf8')).toBe('// COPIED from packages/redact/src/a.ts by scripts/sync-redact.mjs: do not edit here\nexport const a = 1;\n');
    fs.writeFileSync(path.join(w.origin, 'a.ts'), 'export const a = 3;\n'); fs.appendFileSync(path.join(w.copy, 'b.ts'), '// edited here\n'); fs.writeFileSync(path.join(w.copy, 'c.ts'), '// COPIED from packages/redact/src/c.ts by scripts/sync-redact.mjs: do not edit here\n');
    const r = run(w.script, ['--check']); expect(r.status).toBe(1); expect(r.stderr).toMatch(/ {2}a\.ts\n {2}b\.ts\n {2}c\.ts/);
    expect(run(w.script).status).toBe(0); expect(run(w.script, ['--check']).status).toBe(0); expect(fs.existsSync(path.join(w.copy, 'c.ts'))).toBe(false);
  });
  it('without an origin (the package\'s own repository) both modes say so and exit 0', () => {
    const w = scratch();
    for (const args of [[], ['--check']]) { const r = run(w.script, args); expect(r.status).toBe(0); expect(r.stdout.trim()).toBe('no source package here: src/redact is the source'); }
    expect(fs.existsSync(w.copy)).toBe(false);
  });
});
