// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The client check script (scripts/check-soffice.mjs) run against the FAKE soffice: PASS with counts and the converter's version, FAIL with a reason and a non-zero exit for a converter that fails, one that lays the document out on another number of pages,
// a path that does not exist, and a wrong option. The script imports the package's own build; the test points it at a bundle of src/index.ts (LIBRARIAN_CHECK_ENTRY).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { installFakeSoffice } from './fakeSoffice.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); const script = path.join(pkg, 'scripts', 'check-soffice.mjs');
let scratch: string; let entry: string;
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-chk-'))); entry = path.join(scratch, 'index.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/index.ts')], outfile: entry, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
}, 120000);
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
const run = (args: string[], tmp?: string): { status: number | null; out: string } => { const r = spawnSync(process.execPath, [script, ...args], { cwd: scratch, env: { ...process.env, LIBRARIAN_CHECK_ENTRY: entry, ...(tmp ? { TMPDIR: tmp } : {}) }, encoding: 'utf8', timeout: 90000 }); return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }; };

describe('scripts/check-soffice.mjs', () => {
  it('PASS: renders the 3-page test document, finds every paragraph on its page, prints the version and the counts, exits 0, leaves no temporary folder behind', () => {
    const fake = installFakeSoffice(path.join(scratch, 'ok'), { perPage: 4, fonts: ['ABCDEF+Carlito', 'GHIJKL+LiberationSans', 'MNOPQR+LiberationSerif'] }); const priv = fs.mkdtempSync(path.join(scratch, 'tmp-'));   // a private TMPDIR: other test files running at the same time make folders in the shared one
    const r = run(['--soffice', fake.bin], priv); expect(r.status, r.out).toBe(0); expect(r.out).toContain('converter: '); expect(r.out).toContain('LibreOffice 24.2.0.0 FAKE'); expect(r.out).toContain('the PDF has 3 pages (expected 3)'); expect(r.out).toMatch(/batch time: \d+\.\d s for 2 files/); expect(r.out).toContain('fontCheck: PASS (embedded: Carlito, LiberationSans, LiberationSerif)'); expect(r.out).not.toContain('WARN'); expect(r.out).toContain('text found on the expected page: 12 of 12 paragraphs'); expect(r.out).toContain('page map: 12 of 12 passages on the right page (0 approximate)'); expect(r.out).toMatch(/^PASS: LibreOffice 24\.2\.0\.0 FAKE renders Word files to PDF here/m);
    expect(fake.calls().length).toBe(1); expect(fake.calls()[0]!.inputs).toBe(2); expect(fs.readdirSync(priv)).toEqual([]);
  });
  it('fontCheck: WARN (exit 0) when the PDF embeds DejaVu for the fonts a Word file names; PASS for the real faces under their own names; FAIL (exit 1) when the font document cannot be rendered', () => {
    const warn = run(['--soffice', installFakeSoffice(path.join(scratch, 'dv'), { perPage: 4, fonts: ['ABCDEF+DejaVuSans'] }).bin]); expect(warn.status, warn.out).toBe(0);
    expect(warn.out).toContain('fontCheck: WARN: asked for Calibri, the PDF embeds DejaVuSans; asked for Arial, the PDF embeds DejaVuSans; asked for Times New Roman, the PDF embeds DejaVuSans: page numbers will differ from Word: install the fonts (README recipe)'); expect(warn.out).toMatch(/^PASS: /m);
    const own = run(['--soffice', installFakeSoffice(path.join(scratch, 'own'), { perPage: 4, fonts: ['ABCDEF+Calibri', 'ABCDEF+ArialMT', 'ABCDEF+TimesNewRomanPSMT'] }).bin]); expect(own.status).toBe(0); expect(own.out).toContain('fontCheck: PASS');
    const none = run(['--soffice', installFakeSoffice(path.join(scratch, 'nf'), { perPage: 4 }).bin]); expect(none.status).toBe(0); expect(none.out).toContain('fontCheck: WARN: asked for Calibri, the PDF embeds Helvetica');
  });
  it('FAIL (exit 1) with the reason: a converter that fails, one that lays the document out on 4 pages, one that writes no file', () => {
    const a = run(['--soffice', installFakeSoffice(path.join(scratch, 'bad1'), { mode: 'exit1' }).bin]); expect(a.status).toBe(1); expect(a.out).toMatch(/^FAIL: the converter exited with code 1/m); expect(a.out).not.toContain('PASS');
    const b = run(['--soffice', installFakeSoffice(path.join(scratch, 'bad2'), { perPage: 3 }).bin]); expect(b.status).toBe(1); expect(b.out).toMatch(/^FAIL: expected 3 pages, the PDF has 4/m);
    const c = run(['--soffice', installFakeSoffice(path.join(scratch, 'bad3'), { mode: 'nofile' }).bin]); expect(c.status).toBe(1); expect(c.out).toMatch(/^FAIL: the converter finished but wrote no PDF/m);
  });
  it('FAIL: no such converter; exit 2: a wrong option, a bad timeout; --help exits 0', () => {
    const a = run(['--soffice', path.join(scratch, 'nowhere', 'soffice')]); expect(a.status).toBe(1); expect(a.out).toMatch(/^FAIL: the soffice path in the configuration does not exist or is not runnable/m);
    expect(run(['--frobnicate']).status).toBe(2); expect(run(['--timeout', '0']).status).toBe(2); expect(run(['--soffice']).status).toBe(2); const h = run(['--help']); expect(h.status).toBe(0); expect(h.out).toContain('usage: node check-soffice.mjs');
  });
  it('is shipped: package.json lists it in files, and the script holds no machine path', () => {
    const p = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')) as { files: string[] }; expect(p.files).toContain('scripts/check-soffice.mjs'); expect(fs.readFileSync(script, 'utf8')).not.toMatch(/\/home\/|\/Users\/|\/root\/|C:\\\\/);
  });
});
