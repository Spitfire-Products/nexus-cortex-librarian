// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// What goes wrong while pages are read: a failed page never stops the run, is tried again by the next runs (3 attempts in all), a timeout kills the request, a stopped run keeps what it had, the rasteriser may be missing or fail,
// a refused or invalid block sends nothing, and no key (and no body of a reply) ever reaches a file or a message. FAKE rasteriser and FAKE endpoint (tests/pageread/world.ts).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pageReadDir, readPageFile } from '../../src/pageReadStore.js';
import { refreshCorpus } from '../../src/setup.js';
import { indexPath, readIndexFile, resetCaches } from '../../src/store.js';
import { makeScanWorld, type ScanWorld } from './world.js';

const worlds: ScanWorld[] = [];
afterEach(async () => { for (const w of worlds.splice(0)) await w.cleanup(); resetCaches(); });
const world = async (...a: Parameters<typeof makeScanWorld>): Promise<ScanWorld> => { const w = await makeScanWorld(...a); worlds.push(w); return w; };
const entryOf = (w: ScanWorld, name: string) => readIndexFile(indexPath(w.store, w.id))!.files[w.file(name)]!;
const stored = (w: ScanWorld, name: string, page: number) => readPageFile(pageReadDir(w.store, w.id), entryOf(w, name).hash!)!.pages[String(page)];
const allFiles = (dir: string): string[] => { const out: string[] = []; (function walk(d: string): void { for (const x of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, x.name); if (x.isDirectory()) walk(p); else out.push(p); } })(dir); return out; };

describe('a page that fails', () => {
  it('never stops the run; the other pages are read; the failed one is tried again by each run, 3 attempts in all, then left alone until the endpoint or the file changes (or --force)', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan', 'scan'] }, server: { status: { 'M.pdf:2': 503 } } });
    const r1 = (await w.lib().refresh('scans')).pageRead!; expect(r1).toMatchObject({ sent: 3, read: 2, failed: 1, gaveUp: 0, deferred: 0 }); expect(r1.stopped).toBeUndefined();
    expect(stored(w, 'M.pdf', 2)).toMatchObject({ status: 'failed', attempts: 1, reason: 'the endpoint answered HTTP 503' }); expect(entryOf(w, 'M.pdf')).toMatchObject({ status: 'partial', reason: '1 of 3 pages without a text layer were not read' });
    expect((await w.lib().search('zqscan3x')).hits[0]!.cite).toContain('(OCR)'); expect((await w.lib().search('zqscan2x')).hits.filter((h) => h.text.includes('zqscan2x'))).toHaveLength(0);
    expect((await w.lib().refresh('scans')).pageRead).toMatchObject({ sent: 1, cached: 2, failed: 1 }); expect(stored(w, 'M.pdf', 2)!.attempts).toBe(2);
    expect((await w.lib().refresh('scans')).pageRead).toMatchObject({ sent: 1, failed: 1 }); expect(stored(w, 'M.pdf', 2)!.attempts).toBe(3);
    const n = w.server.requests.length; const r4 = (await w.lib().refresh('scans')).pageRead!; expect(r4).toMatchObject({ sent: 0, gaveUp: 1, cached: 2, failed: 0 }); expect(w.server.requests).toHaveLength(n);
    // the endpoint is well again; --force tries the gave-up page once more
    w.server.set({}); const f = await refreshCorpus('scans', { env: w.env, config: w.cfg, force: true }); expect(f[0]!.pageRead).toMatchObject({ sent: 1, read: 1, gaveUp: 0 }); expect(entryOf(w, 'M.pdf').status).toBe('ok');
    expect((await w.lib().search('zqscan2x')).hits[0]!.cite).toBe('M.pdf, p.2 (OCR)');
  });

  it('a page that failed once and is answered next time is read, and the failure leaves no trace', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] }, server: { status: { 'M.pdf:1': 500 } } });
    expect((await w.lib().refresh('scans')).pageRead).toMatchObject({ read: 1, failed: 1 }); w.server.set({});
    expect((await w.lib().refresh('scans')).pageRead).toMatchObject({ sent: 1, read: 1, failed: 0, cached: 1 }); expect(stored(w, 'M.pdf', 1)).toMatchObject({ status: 'read' }); expect(stored(w, 'M.pdf', 1)!.attempts).toBeUndefined();
  });

  it('a reply that stops at the output limit is not used (a half page must never look like a whole one)', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] }, server: { cut: ['M.pdf:2'] } });
    const r = (await w.lib().refresh('scans')).pageRead!; expect(r).toMatchObject({ read: 1, failed: 1 }); expect(stored(w, 'M.pdf', 2)!.reason).toMatch(/output limit/);
    expect(fs.readFileSync(entryOf(w, 'M.pdf').mirror!, 'utf8')).not.toContain('<!-- p:2 ocr -->');
  });

  it('a request that gets no answer is stopped at timeoutSec; the other pages are read', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] }, server: { hang: ['M.pdf:1'] } });
    const t0 = Date.now(); const r = (await w.lib(w.config(w.vision({ timeoutSec: 1 }))).refresh('scans')).pageRead!; const took = Date.now() - t0;
    expect(r).toMatchObject({ sent: 2, read: 1, failed: 1 }); expect(stored(w, 'M.pdf', 1)).toMatchObject({ status: 'failed', reason: 'no answer within 1 s; the request was stopped' }); expect(took).toBeLessThan(8000);
    expect(stored(w, 'M.pdf', 2)!.status).toBe('read');
  });

  it('three failures in a row stop the run: the pages not tried wait for the next run, nothing is lost', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan', 'scan', 'scan', 'scan', 'scan'] }, server: { status: { '*': 502 } } });
    const r = (await w.lib().refresh('scans')).pageRead!; expect(r).toMatchObject({ sent: 3, failed: 3, deferred: 3 }); expect(r.stopped).toMatch(/stopped after 3 failures in a row/); expect(w.server.requests).toHaveLength(3);
    w.server.set({}); const r2 = (await w.lib().refresh('scans')).pageRead!; expect(r2).toMatchObject({ sent: 6, read: 6, failed: 0 }); expect(entryOf(w, 'M.pdf').status).toBe('ok');
  });

  it('a refused key (HTTP 401) stops the run at once, and says to check apiKeyEnv', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan', 'scan'] }, server: { status: { '*': 401 } } });
    const r = (await w.lib(w.config(w.vision({ apiKeyEnv: 'FAKE_VISION_KEY' }))).refresh('scans')).pageRead!; expect(r).toMatchObject({ sent: 1, failed: 1, deferred: 2 }); expect(r.stopped).toBe('the endpoint refused the request (HTTP 401): check apiKeyEnv'); expect(w.server.requests).toHaveLength(1);
  });

  it('an endpoint that is not there is a failed page, not a crash', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] } }); const dead = w.config(w.vision({ endpoint: 'http://127.0.0.1:9/v1' }));
    const r = (await w.lib(dead).refresh('scans')).pageRead!; expect(r).toMatchObject({ sent: 2, read: 0, failed: 2 }); expect(stored(w, 'M.pdf', 1)!.reason).toMatch(/^the endpoint did not answer \(/);
  });
});

describe('the rasteriser', () => {
  it('missing: nothing is read and nothing is sent, the report says what to install; pages already read stay in the index', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan', 'text'], 'N.pdf': ['text', 'scan'] }, raster: false });
    const r = (await w.lib().refresh('scans')).pageRead!; expect(r).toMatchObject({ rasteriser: 'absent', sent: 0, read: 0, deferred: 3 }); expect(r.reason).toMatch(/no rasteriser: install poppler-utils/); expect(w.server.requests).toHaveLength(0);
    // with it, the pages are read; take it away again: the text stays and nothing is lost
    const w2 = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] } }); await w2.lib().refresh('scans');
    const nobin = await w2.lib().refresh('scans'); expect(nobin.pageRead).toMatchObject({ sent: 0, cached: 2, rasteriser: 'present' });
    const gone = { ...w2.env, PATH: '' } as NodeJS.ProcessEnv; const { createLibrarian } = await import('../../src/index.js'); const r2 = await createLibrarian({ env: gone, cwd: w2.tmp, config: w2.cfg }).refresh('scans');
    expect(r2.pageRead).toMatchObject({ rasteriser: 'absent', sent: 0, cached: 2 }); expect((await createLibrarian({ env: gone, cwd: w2.tmp, config: w2.cfg }).search('zqscan2x')).hits[0]!.cite).toBe('M.pdf, p.2 (OCR)');
  });

  it('a rasteriser that fails on a page: the page fails (nothing is sent for it), the reason names the page; three in a row stop the run', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan', 'scan', 'scan'] } }); w.raster.mode('fail');
    const r = (await w.lib().refresh('scans')).pageRead!; expect(r).toMatchObject({ sent: 0, read: 0, failed: 3, deferred: 1 }); expect(w.server.requests).toHaveLength(0); expect(stored(w, 'M.pdf', 1)!.reason).toMatch(/^the rasteriser failed on page 1 \(exit 1: Syntax Error/);
    w.raster.mode('ok'); expect((await w.lib().refresh('scans')).pageRead).toMatchObject({ sent: 4, read: 4 });
  });

  it('a rasteriser that writes no picture, or something that is not a PNG, is a failed page', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] } });
    w.raster.mode('nopng'); await w.lib().refresh('scans'); expect(stored(w, 'M.pdf', 1)!.reason).toBe('the rasteriser wrote no picture for page 1');
    w.raster.mode('notpng'); await w.lib().refresh('scans'); expect(stored(w, 'M.pdf', 1)!.reason).toBe('the rasteriser wrote something that is not a PNG picture for page 1'); expect(w.server.requests).toHaveLength(0);
  });

  it('removes the temporary folder it draws into, success or failure (a private TMPDIR is empty afterwards)', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] } }); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-tmpdir-')); const old = process.env['TMPDIR'];
    try { process.env['TMPDIR'] = tmp; await w.lib().refresh('scans'); w.raster.mode('fail'); await w.lib(w.config(w.vision({ model: 'again' }))).refresh('scans'); expect(fs.readdirSync(tmp)).toEqual([]); }
    finally { if (old === undefined) delete process.env['TMPDIR']; else process.env['TMPDIR'] = old; fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});

describe('a block that is refused or invalid sends nothing', () => {
  it('the privacy rules: a public host with "private" left at its default is refused, naming the host; nothing is drawn or sent', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] } });
    const r = (await w.lib(w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' })).refresh('scans')).pageRead!;
    expect(r).toMatchObject({ state: 'refused', host: 'ocr.example.com', private: false, sent: 0 }); expect(r.reason).toContain('ocr.example.com'); expect(r.reason).toMatch(/"private" is true/); expect(w.raster.calls()).toHaveLength(0); expect(w.server.requests).toHaveLength(0);
    expect(fs.existsSync(pageReadDir(w.store, w.id))).toBe(false);
  });

  it('a sensitive library refuses a public host even with "private": false', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan'] }, sensitive: true });
    const r = (await w.lib(w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm', private: false })).refresh('scans')).pageRead!; expect(r).toMatchObject({ state: 'refused', host: 'ocr.example.com' }); expect(r.reason).toMatch(/this library is sensitive/); expect(r.reason).toContain('ocr.example.com');
    const own = (await w.lib(w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm', private: false, sensitive: true }, undefined)).refresh('scans')).pageRead!; expect(own.state).toBe('refused');
  });

  it('an invalid block (a typo in a key) sends nothing, even though the endpoint is fine', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan'] } });
    const r = (await w.lib(w.config({ ...w.vision(), sensitve: true } as never)).refresh('scans')).pageRead!; expect(r).toMatchObject({ state: 'invalid', sent: 0 }); expect(r.reason).toBe('unknown key "sensitve" in the vision block'); expect(w.server.requests).toHaveLength(0); expect(w.raster.calls()).toHaveLength(0);
  });

  it('a refused block does not take away the pages an earlier run read', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'text'] } }); await w.lib().refresh('scans');
    await w.lib(w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' })).refresh('scans'); expect((await w.lib().search('zqscan1x')).hits[0]!.cite).toBe('M.pdf, p.1 (OCR)');
  });
});

describe('keys and replies', () => {
  it('the key comes from the environment variable the block names, goes out as a bearer header, and is in no file the step writes and no message it returns', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'scan'] }, server: { status: { 'M.pdf:2': 500 } } }); const cfg = w.config(w.vision({ apiKeyEnv: 'FAKE_VISION_KEY' }));
    const r = await w.lib(cfg).refresh('scans'); expect(w.server.requests.map((q) => q.authorization)).toEqual(['Bearer test-secret-key-12345', 'Bearer test-secret-key-12345']);
    expect(JSON.stringify(r)).not.toContain('test-secret-key'); for (const f of allFiles(w.tmp).filter((x) => !x.endsWith('.pdf') && !x.includes(`${path.sep}tools${path.sep}`))) expect(fs.readFileSync(f, 'latin1'), f).not.toContain('test-secret-key');
    w.server.set({ status: { '*': 401 } }); const bad = await w.lib(w.config(w.vision({ apiKeyEnv: 'FAKE_VISION_KEY', model: 'x' }))).refresh('scans'); expect(JSON.stringify(bad)).not.toContain('test-secret-key');
  });

  it('the body of an error reply is never kept or shown', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan'] }, server: { status: { '*': 500 } } }); const r = await w.lib().refresh('scans');
    expect(JSON.stringify(r)).not.toContain('must never be shown'); for (const f of allFiles(w.store)) expect(fs.readFileSync(f, 'utf8'), f).not.toContain('must never be shown');
  });

  it('a redirect is not followed (a page must not be carried to another host)', async () => {
    const http = await import('node:http'); const hits: string[] = [];
    const other = http.createServer((req, res) => { hits.push(req.url ?? ''); res.writeHead(200); res.end('{}'); }); await new Promise<void>((r) => other.listen(0, '127.0.0.1', r));
    const target = `http://127.0.0.1:${(other.address() as import('node:net').AddressInfo).port}/stolen`;
    const redir = http.createServer((_q, res) => { res.writeHead(307, { location: target }); res.end(); }); await new Promise<void>((r) => redir.listen(0, '127.0.0.1', r));
    try {
      const w = await world({ pdfs: { 'M.pdf': ['scan'] } }); const url = `http://127.0.0.1:${(redir.address() as import('node:net').AddressInfo).port}/v1`;
      const r = (await w.lib(w.config(w.vision({ endpoint: url }))).refresh('scans')).pageRead!; expect(r).toMatchObject({ sent: 1, failed: 1 }); expect(hits).toEqual([]);
    } finally { redir.close(); other.close(); }
  });
});
