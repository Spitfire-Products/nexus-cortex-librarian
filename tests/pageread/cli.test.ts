// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The command line of page reading, with the real CLI bundled and run as a child process (the fake endpoint answers from this process, so the child is not run synchronously): `index` and `refresh` read the pages and print one line,
// `--count-pages` says how many would be sent and sends nothing, a refused or missing block exits 3, `--help` shows the scanned-page lines only when a block is configured, and `search` finds the page cited (OCR).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { resetCaches } from '../../src/store.js';
import { makeScanWorld, type ScanWorld } from './world.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let cliFile: string;
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pagecli-'))); cliFile = path.join(scratch, 'cli.mjs'); const resolved = createRequire(import.meta.url).resolve('unpdf'); fs.symlinkSync(resolved.slice(0, resolved.lastIndexOf(`${path.sep}node_modules${path.sep}`) + '/node_modules'.length), path.join(scratch, 'node_modules'), 'dir');   // (the document libraries stay external, as in the real build: they are found through the node_modules folder that holds them)
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', external: ['zod', '@modelcontextprotocol/sdk', 'node:*', 'mammoth', 'fflate', 'fast-xml-parser', 'unpdf'], banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
const worlds: ScanWorld[] = [];
afterEach(async () => { for (const w of worlds.splice(0)) await w.cleanup(); resetCaches(); });

interface Run { status: number | null; stdout: string; stderr: string }
const world = async (o: Parameters<typeof makeScanWorld>[0] = {}) => {
  const w = await makeScanWorld({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan', 'scan'] }, ...o }); worlds.push(w);
  const conf = path.join(w.home, '.cortex', 'corpora.json'); fs.mkdirSync(path.dirname(conf), { recursive: true });
  const write = (vision: unknown): void => { fs.writeFileSync(conf, JSON.stringify({ builtin: false, storeDir: w.store, corpora: [{ id: w.id, paths: [w.dir], root: w.dir, everywhere: true, extensions: ['.pdf'], semantic: false, ...(vision !== undefined ? { vision } : {}) }] })); };
  const run = (args: string[]): Promise<Run> => new Promise((resolve) => {
    const c = spawn(process.execPath, [cliFile, ...args], { cwd: w.tmp, env: { ...w.env, NO_COLOR: '1' } as NodeJS.ProcessEnv }); let stdout = ''; let stderr = '';
    c.stdout.on('data', (d: Buffer) => { stdout += d.toString(); }); c.stderr.on('data', (d: Buffer) => { stderr += d.toString(); }); c.on('close', (status) => resolve({ status, stdout, stderr }));
  });
  return { w, write, run };
};

describe('index and refresh read the pages', () => {
  it('index: one line, progress on stderr, the pages are searchable and cited (OCR); a second index sends nothing', async () => {
    const { w, write, run } = await world(); const v = { enabled: true, endpoint: w.server.url, model: 'fake-ocr' };
    write(undefined); expect((await run(['index', 'scans'])).status).toBe(0); write(v);
    const r = await run(['index', 'scans']); expect(r.status).toBe(0);
    expect(r.stdout).toContain('scans: page reading: 3 pages without a text layer in 1 file: 3 read now, 0 already read ('); expect(r.stdout).toMatch(/\(3 sent to 127\.0\.0\.1, [\d.]+ s\)/); expect(r.stdout).toContain('read by a model (fake-ocr): about 5 percent of words can be wrong; check the pages cited (OCR)');
    expect(r.stderr).toContain('[page 1/3] Manual.pdf p.2: read ('); expect(r.stderr).toContain('[page 3/3] Manual.pdf p.4: read ('); expect(w.server.requests).toHaveLength(3);
    const s = await run(['search', 'zqscan3x']); expect(s.status).toBe(0); expect(s.stdout).toContain('[1] Manual.pdf, p.3 (OCR)'); expect(s.stdout).toContain('Scanned text of Manual.pdf page 3');
    const again = await run(['index', 'scans']); expect(again.stdout).toContain('0 read now, 3 already read'); expect(again.stdout).toContain('(0 sent to 127.0.0.1'); expect(again.stdout).not.toContain('read by a model'); expect(w.server.requests).toHaveLength(3);
  });

  it('refresh --json carries the pageRead report; refresh prints the same one line', async () => {
    const { w, write, run } = await world(); write({ enabled: true, endpoint: w.server.url, model: 'fake-ocr', maxPages: 2 }); await run(['index', 'scans']);
    const j = await run(['refresh', 'scans', '--json']); expect(j.status).toBe(0); const data = JSON.parse(j.stdout) as Array<{ pageRead?: Record<string, unknown> }>;
    expect(data[0]!.pageRead).toMatchObject({ state: 'on', host: '127.0.0.1', private: true, model: 'fake-ocr', files: 1, pagesNoText: 3, sent: 0, cached: 2, skipped: 1, rasteriser: 'present' });
    const t = await run(['refresh', 'scans']); expect(t.stdout).toContain('scans: page reading: 3 pages without a text layer in 1 file: 0 read now, 2 already read, 1 over the page limit (0 sent to 127.0.0.1');
  });
});

describe('--count-pages', () => {
  it('index <library> --count-pages: how many pages would be sent, exit 0, nothing sent, nothing drawn, nothing stored', async () => {
    const { w, write, run } = await world(); write(undefined); await run(['index', 'scans']); write({ enabled: true, endpoint: w.server.url, model: 'fake-ocr' });
    const r = await run(['index', 'scans', '--count-pages']); expect(r.status).toBe(0); expect(r.stdout.trim()).toBe('scans: 3 pages would be sent to 127.0.0.1 (model fake-ocr); 3 pages without a text layer in 1 file. Nothing was sent.');
    expect(w.server.requests).toHaveLength(0); expect(w.raster.calls()).toHaveLength(0); expect(fs.existsSync(path.join(w.store, 'scans', 'pageread'))).toBe(false);
    await run(['index', 'scans']); const after = await run(['refresh', 'scans', '--count-pages']); expect(after.stdout.trim()).toBe('scans: 0 pages would be sent to 127.0.0.1 (model fake-ocr); 3 pages without a text layer in 1 file: 3 already read. Nothing was sent.');
    const js = await run(['refresh', 'scans', '--count-pages', '--json']); expect(JSON.parse(js.stdout)[0]).toMatchObject({ state: 'on', wouldSend: 0, cached: 3 });
  });

  it('before the first index: says to index first; with no block, off, refused or invalid: says why, exit 3 for none / refused / invalid', async () => {
    const { w, write, run } = await world(); write({ enabled: true, endpoint: w.server.url, model: 'fake-ocr' });
    const first = await run(['index', 'scans', '--count-pages']); expect(first.stdout).toContain('scans: not indexed yet: run nexus-librarian index scans'); expect(first.status).toBe(0);
    write(undefined); expect((await run(['index', 'scans', '--count-pages'])).stdout).toContain('page reading is not configured for this library'); expect((await run(['index', 'scans', '--count-pages'])).status).toBe(3);
    write({ enabled: false, endpoint: w.server.url, model: 'm' }); const off = await run(['index', 'scans', '--count-pages']); expect(off.stdout).toContain('page reading is off'); expect(off.status).toBe(0);
    write({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' }); const ref = await run(['index', 'scans', '--count-pages']); expect(ref.status).toBe(3); expect(ref.stdout).toContain('page reading REFUSED'); expect(ref.stdout).toContain('ocr.example.com');
    write({ enabled: true, endpoint: w.server.url, model: 'm', nope: 1 }); const bad = await run(['index', 'scans', '--count-pages']); expect(bad.status).toBe(3); expect(bad.stdout).toContain('unknown key "nope" in the vision block');
    expect(w.server.requests).toHaveLength(0);
  });
});

describe('a refused or invalid block, doctor, status and --help', () => {
  it('index with a refused block exits 3, says it, and sends nothing; the rest of the index is built', async () => {
    const { w, write, run } = await world(); write({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' });
    const r = await run(['index', 'scans']); expect(r.status).toBe(3); expect(r.stdout).toContain('scans: page reading REFUSED: "private" is true (the default)'); expect(r.stdout).toContain('Nothing was sent.'); expect(r.stdout).toMatch(/scans: \d+ chunks/); expect(w.server.requests).toHaveLength(0);
    const rf = await run(['refresh', 'scans']); expect(rf.status).toBe(3);
  });

  it('index with a reader that does not answer exits 0 (the index itself succeeded; the pages wait) and says "got no answer"', async () => {
    const { w, write, run } = await world(); write({ enabled: true, endpoint: 'http://127.0.0.1:9/v1', model: 'm' });
    const r = await run(['index', 'scans']); expect(r.status).toBe(0); expect(r.stdout).toMatch(/scans: \d+ chunks/); expect(r.stdout).toContain('(1 request to 127.0.0.1 got no answer,'); expect(r.stdout).toContain('the reader did not answer; no page was counted as an attempt'); expect(r.stdout).not.toContain('tried'); expect(w.server.requests).toHaveLength(0);
  });

  it('status and doctor print the page-reading lines; status never asks the endpoint, doctor asks the model list', async () => {
    const { w, write, run } = await world(); write({ enabled: true, endpoint: w.server.url, model: 'fake-ocr' }); await run(['index', 'scans']);
    const st = await run(['status']); expect(st.stdout).toContain('page reading: on, endpoint 127.0.0.1 (this machine or a private network), model fake-ocr'); expect(st.stdout).toContain('scanned pages: 3 with no text layer in 1 PDF file; 3 read from the page image'); expect(w.server.modelCalls()).toBe(0);
    const sj = JSON.parse((await run(['status', '--json'])).stdout) as { libraries: Array<{ vision?: { state: string; pages: { read: number } } }> }; expect(sj.libraries[0]!.vision).toMatchObject({ state: 'configured', pages: { read: 3 } });
    const dr = await run(['doctor', '--corpus', 'scans']); expect(dr.status).toBe(0); expect(dr.stdout).toMatch(/page reading: ready, 127\.0\.0\.1 \(this machine or a private network\) answered in \d+ ms, model fake-ocr/); expect(w.server.modelCalls()).toBe(1);
    const dj = JSON.parse((await run(['doctor', '--corpus', 'scans', '--json'])).stdout) as { corpora: Array<{ vision?: { state: string } }> }; expect(dj.corpora[0]!.vision!.state).toBe('ready');
  });

  it('--help shows the scanned-page lines only when a vision block is configured (the help of a library with no block is unchanged)', async () => {
    const { w, write, run } = await world(); write(undefined); const plain = await run(['--help']); expect(plain.stdout).not.toContain('count-pages'); expect(plain.stdout).not.toContain('Scanned pages (a "vision" block is configured');
    write({ enabled: true, endpoint: w.server.url, model: 'm' }); const on = await run(['--help']); expect(on.stdout).toContain('Scanned pages (a "vision" block is configured'); expect(on.stdout).toContain('index [id] --count-pages');
  });
});
