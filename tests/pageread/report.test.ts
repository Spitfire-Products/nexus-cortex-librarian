// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// What `status`, `doctor`, `list()` and `--count-pages` say about page reading: vision off / on / ready / not reachable / refused / invalid, the host and whether it is private, the model, the rasteriser, the pages with no text layer, the pages read,
// and how many pages a refresh would send. Nothing is sent by any of them: `status` asks nothing, `doctor` asks the model list (a GET), counting opens the PDFs and sends nothing.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { doctorReportAsync, formatDoctor, doctorExitCode } from '../../src/doctor.js';
import { pageReadDir } from '../../src/pageReadStore.js';
import { formatPageReadPlan, pageReadPlan } from '../../src/pageReadPhase.js';
import { resetCaches } from '../../src/store.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { makeScanWorld, type ScanWorld } from './world.js';

const worlds: ScanWorld[] = [];
afterEach(async () => { for (const w of worlds.splice(0)) await w.cleanup(); resetCaches(); });
/** A world whose library is already indexed (with no vision block, so no page was read): the pages are waiting. */
const world = async (o: Parameters<typeof makeScanWorld>[0] = {}): Promise<ScanWorld> => { const w = await makeScanWorld({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan', 'scan'] }, ...o }); worlds.push(w); await w.lib(w.config(undefined)).refresh(w.id); return w; };
const status = (w: ScanWorld, cfg = w.cfg) => libraryStatus(w.tmp, { env: w.env }, cfg).libraries[0]!;
const statusText = (w: ScanWorld, cfg = w.cfg): string => formatStatus(libraryStatus(w.tmp, { env: w.env }, cfg));
const doctor = async (w: ScanWorld, cfg = w.cfg) => doctorReportAsync(cfg, { env: w.env, cwd: w.tmp, corpus: w.id });

describe('status: nothing is asked of the endpoint', () => {
  it('on: the host and whether it is private, the model, the rasteriser, the pages with no text layer and how many a refresh would send', async () => {
    const w = await world(); const v = status(w).vision!;
    expect(v).toMatchObject({ state: 'configured', host: '127.0.0.1', private: true, model: 'fake-ocr', sensitive: false, limits: { maxPages: 40, maxPagesPerRun: 200, dpi: 150, timeoutSec: 90, concurrency: 1 }, pages: { files: 1, noText: 3, read: 0, failed: 0, gaveUp: 0, overLimit: 0, wouldSend: 3, deferred: 0 } });
    expect(v.rasteriser).toMatchObject({ state: 'present', path: w.raster.bin });
    const t = statusText(w); expect(t).toContain('    scanned pages: 3 with no text layer in 1 PDF file; 0 read from the page image\n');
    expect(t).toContain('    page reading: on, endpoint 127.0.0.1 (this machine or a private network), model fake-ocr; the endpoint is not asked here (nexus-librarian doctor)\n'); expect(t).toContain(`    rasteriser: pdftoppm ${w.raster.bin}\n`);
    expect(t).toContain('    a refresh would send 3 pages (at most 200 per run and 40 per file): run nexus-librarian index scans'); expect(w.server.modelCalls()).toBe(0); expect(w.server.requests).toHaveLength(0);
    expect(t).toContain('unindexed pages: 3 (no text layer; a scanned page is read only when a "vision" block is on');
  });

  it('the limits are in the numbers: maxPages leaves pages over the limit, maxPagesPerRun leaves pages waiting', async () => {
    const w = await world(); let v = status(w, w.config(w.vision({ maxPages: 2 }))).vision!; expect(v.pages).toMatchObject({ wouldSend: 2, overLimit: 1, deferred: 0 });
    expect(statusText(w, w.config(w.vision({ maxPages: 2 })))).toContain('scanned pages: 3 with no text layer in 1 PDF file; 0 read from the page image, 1 over the page limit');
    v = status(w, w.config(w.vision({ maxPagesPerRun: 2 }))).vision!; expect(v.pages).toMatchObject({ wouldSend: 2, deferred: 1 }); expect(statusText(w, w.config(w.vision({ maxPagesPerRun: 2 })))).toContain('a refresh would send 2 pages (at most 2 per run and 40 per file); 1 more wait for the next run: run nexus-librarian index scans');
  });

  it('after the pages are read: they are counted as read, nothing more would be sent, and the coverage line says so', async () => {
    const w = await world(); await w.lib().refresh(w.id); resetCaches(); const t = statusText(w);
    expect(status(w).vision!.pages).toMatchObject({ noText: 3, read: 3, wouldSend: 0 }); expect(t).toContain('scanned pages: 3 with no text layer in 1 PDF file; 3 read from the page image\n'); expect(t).toContain('a refresh would send 0 pages (at most 200 per run and 40 per file)\n');
    expect(t).toContain('pages read from the page image: 3 (read by a model: about 5 percent of words can be wrong; check the passages cited (OCR))'); expect(t).not.toContain('unindexed pages');
    expect(libraryStatus(w.tmp, { env: w.env }, w.cfg).libraries[0]!.extraction!.formats[0]).toMatchObject({ ext: '.pdf', pagesNoText: 0, pagesRead: 3 });
  });

  it('a failed page and a page that gave up are counted apart', async () => {
    const w = await world({ server: { status: { 'Manual.pdf:3': 500 } } }); for (let i = 0; i < 2; i++) await w.lib().refresh(w.id);
    expect(status(w).vision!.pages).toMatchObject({ read: 2, failed: 1, gaveUp: 0, wouldSend: 1 }); expect(statusText(w)).toContain('2 read from the page image, 1 failed (tried again by the next run)');
    await w.lib().refresh(w.id); expect(status(w).vision!.pages).toMatchObject({ read: 2, failed: 0, gaveUp: 1, wouldSend: 0 }); expect(statusText(w)).toContain('1 gave up after 3 attempts');
  });

  it('off, refused, invalid, no rasteriser, and no block (no vision lines at all)', async () => {
    const w = await world({ raster: false });
    expect(statusText(w)).toContain('rasteriser: no rasteriser: install poppler-utils (it provides pdftoppm');
    expect(statusText(w, w.config(w.vision({ enabled: false })))).toContain('    page reading: off (vision.enabled is not true); nothing is read or sent\n'); expect(status(w, w.config(false)).vision).toMatchObject({ state: 'off', reason: 'switched off for this library ("vision": false)' });
    const refused = statusText(w, w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' })); expect(refused).toContain('    page reading: REFUSED: "private" is true (the default)'); expect(refused).toContain('ocr.example.com is not one'); expect(refused).toContain('; nothing is sent\n');
    expect(status(w, w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' })).vision).toMatchObject({ state: 'refused', host: 'ocr.example.com', private: false });
    const invalid = statusText(w, w.config({ ...w.vision(), bogus: 1 } as never)); expect(invalid).toContain('    page reading: the vision settings are invalid (unknown key "bogus" in the vision block); nothing is sent\n');
    expect(status(w, w.config(undefined)).vision).toBeUndefined(); expect(statusText(w, w.config(undefined))).not.toContain('page reading');
    expect(statusText(w, w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm', private: false }))).toContain('page reading: on, endpoint ocr.example.com (a PUBLIC host: page images are sent there), model m');
    expect(status(w, w.config(w.vision({ sensitive: true }))).vision).toMatchObject({ state: 'configured', sensitive: true });
  });

  it('the built-in docs and a library with no PDF show nothing wrong: counts of zero, one line for the block', async () => {
    const w = await makeScanWorld({ pdfs: {} }); worlds.push(w); await w.lib(w.config(undefined)).refresh(w.id);
    expect(status(w).vision).toMatchObject({ state: 'configured', pages: { files: 0, noText: 0, read: 0, wouldSend: 0 } }); expect(statusText(w)).not.toContain('scanned pages:'); expect(statusText(w)).toContain('a refresh would send 0 pages');
  });
});

describe('doctor: the model list is asked, no page is sent', () => {
  it('ready: the endpoint answered; the report, the text and the JSON', async () => {
    const w = await world(); const r = await doctor(w); const v = r.corpora[0]!.vision!;
    expect(v).toMatchObject({ state: 'ready', host: '127.0.0.1', private: true, model: 'fake-ocr', probe: { ok: true } }); expect(typeof v.probe!.ms).toBe('number'); expect(v.rasteriser).toMatchObject({ state: 'present', version: 'pdftoppm version 0.0.0 FAKE' });
    const t = formatDoctor(r); expect(t).toMatch(/  page reading: ready, 127\.0\.0\.1 \(this machine or a private network\) answered in \d+ ms, model fake-ocr\n/); expect(t).toContain(`  rasteriser: pdftoppm ${w.raster.bin} (pdftoppm version 0.0.0 FAKE)\n`);
    expect(t).toContain('  scanned pages: 3 with no text layer in 1 PDF file; 0 read from the page image\n'); expect(t).toContain('  a refresh would send 3 pages (at most 200 per run and 40 per file): run nexus-librarian index scans');
    expect(w.server.modelCalls()).toBe(1); expect(w.server.requests).toHaveLength(0); expect(w.raster.calls()).toHaveLength(0); expect(r.ok).toBe(true); expect(doctorExitCode(r)).toBe(0);
    expect(JSON.parse(JSON.stringify(r)).corpora[0].vision.state).toBe('ready');
  });

  it('not reachable: said plainly, the pages wait, and the exit code is not changed (it is about search)', async () => {
    const w = await world(); const r = await doctor(w, w.config(w.vision({ endpoint: 'http://127.0.0.1:9/v1' }))); const v = r.corpora[0]!.vision!;
    expect(v).toMatchObject({ state: 'unreachable', host: '127.0.0.1', probe: { ok: false } }); expect(v.probe!.message).toMatch(/^did not answer \(/);
    expect(formatDoctor(r)).toMatch(/  page reading: NOT REACHABLE: 127\.0\.0\.1 \(this machine or a private network\): did not answer \(.*\); pages wait, nothing is sent until it answers \(model fake-ocr\)\n/); expect(r.ok).toBe(true);
  });

  it('a server error or a refused key on the model list is not reachable; a server with no model list (404) is ready', async () => {
    const w = await world(); w.server.set({ modelsStatus: 503 }); expect((await doctor(w)).corpora[0]!.vision).toMatchObject({ state: 'unreachable', probe: { message: 'the server answered HTTP 503' } });
    w.server.set({ modelsStatus: 401 }); expect((await doctor(w)).corpora[0]!.vision).toMatchObject({ state: 'unreachable', probe: { message: 'the server refused the key (HTTP 401): check apiKeyEnv' } });
    w.server.set({ modelsStatus: 404 }); expect((await doctor(w)).corpora[0]!.vision).toMatchObject({ state: 'ready', probe: { ok: true, message: 'answered (it has no model list)' } });
  });

  it('off, refused and invalid are said without asking anything; no block, no vision section', async () => {
    const w = await world(); const calls = (): number => w.server.modelCalls();
    for (const [cfg, state, text] of [[w.config(w.vision({ enabled: false })), 'off', '  page reading: off ('], [w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' }), 'refused', '  page reading: REFUSED: '], [w.config({ ...w.vision(), typo: 1 } as never), 'invalid', '  page reading: the vision settings are invalid (']] as const) {
      const r = await doctor(w, cfg); expect(r.corpora[0]!.vision!.state).toBe(state); expect(formatDoctor(r)).toContain(text);
    }
    expect(calls()).toBe(0); const none = await doctor(w, w.config(undefined)); expect(none.corpora[0]!.vision).toBeUndefined(); expect(formatDoctor(none)).not.toContain('page reading');
  });

  it('the facade: doctor() carries the same, list() says on / off / refused, and refresh() returns the report', async () => {
    const w = await world(); const L = w.lib(); const d = await L.doctor(w.id); expect(d.corpora[0]!.vision).toMatchObject({ state: 'ready', host: '127.0.0.1' });
    expect((await L.list())[0]!.vision).toEqual({ state: 'on', host: '127.0.0.1', private: true, model: 'fake-ocr' }); expect((await w.lib(w.config(w.vision({ enabled: false }))).list())[0]!.vision).toMatchObject({ state: 'off' });
    expect((await w.lib(w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' })).list())[0]!.vision).toMatchObject({ state: 'refused', host: 'ocr.example.com', private: false }); expect((await w.lib(w.config(undefined)).list())[0]!.vision).toBeUndefined();
    expect(w.server.modelCalls()).toBe(1);   // (only doctor() asked)
  });
});

describe('--count-pages: how many pages would be sent', () => {
  it('counts exactly, opens the PDFs, sends nothing and writes nothing', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan', 'scan'], 'Other.pdf': ['scan', 'scan'] } }); await w.lib(w.config(undefined)).refresh(w.id);
    const p = await pageReadPlan(w.cfg.corpora[0]!, w.cfg, w.store, { env: w.env });
    expect(p).toMatchObject({ state: 'on', corpus: 'scans', host: '127.0.0.1', model: 'fake-ocr', private: true, files: 2, pagesNoText: 5, cached: 0, gaveUp: 0, skipped: 0, wouldSend: 5, deferred: 0, maxPages: 40, maxPagesPerRun: 200, rasteriser: 'present', unreadable: 0 });
    expect(formatPageReadPlan(p)).toBe('scans: 5 pages would be sent to 127.0.0.1 (model fake-ocr); 5 pages without a text layer in 2 files. Nothing was sent.');
    expect(w.server.requests).toHaveLength(0); expect(w.raster.calls()).toHaveLength(0); expect(fs.existsSync(pageReadDir(w.store, w.id))).toBe(false);
  });

  it('with the limits, and after some pages are read: the pages already read are not counted again', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['scan', 'scan', 'scan', 'scan', 'scan'] } });
    const lim = w.config(w.vision({ maxPages: 4, maxPagesPerRun: 3 })); const p = await pageReadPlan(lim.corpora[0]!, lim, w.store, { env: w.env });
    expect(p).toMatchObject({ pagesNoText: 5, skipped: 1, wouldSend: 3, deferred: 1 }); expect(formatPageReadPlan(p)).toBe('scans: 3 pages would be sent to 127.0.0.1 (model fake-ocr); 5 pages without a text layer in 1 file: 1 over the limit of 4 per file, 1 wait for the next run (at most 3 per run). Nothing was sent.');
    await w.lib(lim).refresh(w.id); const after = await pageReadPlan(lim.corpora[0]!, lim, w.store, { env: w.env }); expect(after).toMatchObject({ cached: 3, skipped: 1, wouldSend: 1, deferred: 0 }); expect(formatPageReadPlan(after)).toContain('1 pages would be sent');
    const sent = w.server.requests.length; await pageReadPlan(lim.corpora[0]!, lim, w.store, { env: w.env }); expect(w.server.requests).toHaveLength(sent);
  });

  it('says why nothing would be sent: no block, off, refused, invalid; and when there is no rasteriser', async () => {
    const w = await world(); const plan = (c: Parameters<typeof w.config>[0]) => { const cfg = w.config(c); return pageReadPlan(cfg.corpora[0]!, cfg, w.store, { env: w.env }); };
    expect(formatPageReadPlan(await plan(undefined))).toBe('scans: page reading is not configured for this library (no "vision" block): 0 pages would be sent');
    expect(formatPageReadPlan(await plan(w.vision({ enabled: false })))).toBe('scans: page reading is off (vision.enabled is not true): 0 pages would be sent');
    expect(formatPageReadPlan(await plan({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' }))).toMatch(/^scans: page reading REFUSED: "private" is true.*ocr\.example\.com is not one.*: 0 pages would be sent$/);
    expect(formatPageReadPlan(await plan({ ...w.vision(), bogus: 1 } as never))).toBe('scans: page reading: the vision settings are invalid (unknown key "bogus" in the vision block): 0 pages would be sent');
    const p = await pageReadPlan(w.cfg.corpora[0]!, w.cfg, w.store, { env: { ...w.env, PATH: '' } }); expect(p.rasteriser).toBe('absent'); expect(formatPageReadPlan(p)).toContain('no rasteriser: install poppler-utils');
  });
});
