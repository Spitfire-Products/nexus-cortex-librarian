// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The command line with a `pdfCopy` block, through the BUNDLED CLI (as installed), the fake soffice and a registry file: `index` prints the one pdf-copies line and runs the converter once per Word file; the second `index` runs it zero times;
// `refresh`, `status`, `doctor`, `documents --json` and `search --json` carry the new line and fields. A library with no block prints none of it (the byte-identical proof is tests/embedding/embedding.dark.test.ts).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { makePdfWorld, marked, type PdfWorld } from './world.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let cliFile: string; const worlds: PdfWorld[] = [];
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pdfcli-'))); cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
}, 120000);
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); });
function world(block: boolean): PdfWorld {
  const w = makePdfWorld({ docs: { 'Control of Documents.docx': { paras: Array.from({ length: 12 }, (_, i) => marked('a', i)), headings: [0, 4, 8] }, 'Other.docx': { paras: Array.from({ length: 8 }, (_, i) => marked('b', i)) } }, fake: { perPage: 4 }, block: block ? undefined : false }); worlds.push(w);
  fs.mkdirSync(path.join(w.home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(w.home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: w.store, ...(block ? { pdfCopy: { soffice: w.fake.bin } } : {}), corpora: [w.corpus] })); return w;
}
const run = (w: PdfWorld, args: string[]): { status: number | null; out: string; err: string } => { const r = spawnSync(process.execPath, [cliFile, ...args], { cwd: w.tmp, env: w.env, encoding: 'utf8', timeout: 90000 }); return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }; };

describe('the command line with a pdfCopy block', () => {
  it('index renders each Word file once (progress on stderr), prints one pdf-copies line, and the second index runs the converter zero times', () => {
    const w = world(true); const a = run(w, ['index', 'policies']); expect(a.status, a.err).toBe(0);
    expect(a.out).toMatch(/^policies: pdf copies: 2 of 2 Word files rendered \(2 made now, 0 unchanged, 0 failed, 0 absent converter\); \d+ of \d+ passages located$/m); expect(a.err).toMatch(/\[pdf 1\/2\] .*: ok/); expect(w.fake.calls().length).toBe(1); expect(w.fake.files()).toBe(2);   // one converter process for both files
    const b = run(w, ['index', 'policies']); expect(b.out).toMatch(/^policies: pdf copies: 2 of 2 Word files rendered \(0 made now, 2 unchanged, 0 failed, 0 absent converter\)/m); expect(w.fake.calls().length).toBe(1); expect(b.err).not.toMatch(/\[pdf/); expect(w.fake.files()).toBe(2);
  });
  it('search --json carries loc.pageSource, the cite and the open record of the copy; documents --json the copy; status and doctor the count line; refresh the summary', () => {
    const w = world(true); run(w, ['index', 'policies']);
    const s = JSON.parse(run(w, ['search', 'zqa9x', '--json', '--corpus', 'policies']).out) as { hits: Array<{ rel: string; loc: { page: number; pageSource: string }; cite: string; open: { path: string; kind: string; page: number; original: string } }> };
    const h = s.hits[0]!; expect(h.loc.pageSource).toBe('pdf-copy'); expect(h.cite).toBe(`Control of Documents.docx, p.${h.loc.page} (PDF copy)`); expect(h.open).toMatchObject({ kind: 'pdf-copy', page: h.loc.page, path: path.join(w.store, 'policies', 'pdfcopy', 'Control of Documents.docx.pdf'), original: w.file('Control of Documents.docx') });
    const d = JSON.parse(run(w, ['documents', '--corpus', 'policies', '--json']).out) as Array<{ rel: string; pdfCopy: { status: string; pages: number } }>; expect(d.map((x) => [x.rel, x.pdfCopy.status, x.pdfCopy.pages])).toEqual([['Control of Documents.docx', 'ok', 3], ['Other.docx', 'ok', 2]]);
    expect(run(w, ['status']).out).toContain('pdf copies: 2 of 2 Word files rendered (0 failed, 0 absent converter)');
    const doc = run(w, ['doctor', '--corpus', 'policies']); expect(doc.out).toContain('pdf copies: 2 of 2 Word files rendered (0 failed, 0 absent converter)'); expect(doc.out).toContain(`soffice: ${w.fake.bin} (LibreOffice 24.2.0.0 FAKE)`); expect(doc.status).toBe(0);
    const r = run(w, ['refresh', 'policies']); expect(r.out).toMatch(/policies: pdf copies: 2 of 2 Word files rendered \(0 made now, 2 unchanged/); const rj = JSON.parse(run(w, ['refresh', 'policies', '--json']).out) as Array<{ pdfCopy: { rendered: number } }>; expect(rj[0]!.pdfCopy.rendered).toBe(2);
  });
  it('a library with no block: no pdf-copies line anywhere, no file in the store, no converter run', () => {
    const w = world(false); const a = run(w, ['index', 'policies']); expect(a.status, a.err).toBe(0); expect(a.out + a.err).not.toMatch(/pdf cop/i); for (const c of [['status'], ['doctor', '--corpus', 'policies'], ['refresh', 'policies']]) expect(run(w, c).out).not.toMatch(/pdf cop|soffice/i);
    expect(fs.readdirSync(path.join(w.store, 'policies')).filter((n) => /pdfcopy/.test(n))).toEqual([]); expect(w.fake.calls().length).toBe(0);
    const s = JSON.parse(run(w, ['search', 'zqa9x', '--json', '--corpus', 'policies']).out) as { hits: Array<{ loc: Record<string, unknown>; open: Record<string, unknown> }> }; expect(Object.keys(s.hits[0]!.loc)).not.toContain('pageSource'); expect(Object.keys(s.hits[0]!.open)).not.toContain('kind');
  });
});
