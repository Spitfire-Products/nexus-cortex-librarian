// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The page-reading step end to end, with the FAKE rasteriser and the FAKE endpoint (tests/pageread/world.ts): a scanned PDF becomes searchable with (OCR) citations, the store makes a second refresh send nothing, a changed file reads only its own
// pages again, the limits (maxPages per file, maxPagesPerRun per run) leave the rest counted and waiting, a blank page is read once, `[?]` marks are counted, and switching the block off takes the text out again.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_VISION_PROMPT } from '../../src/pageReadConfig.js';
import { pageReadDir, readPageFile } from '../../src/pageReadStore.js';
import { indexPath, readIndexFile, resetCaches, type FileEntry } from '../../src/store.js';
import { makeScanWorld, scanText, typedLine, type ScanWorld } from './world.js';

const worlds: ScanWorld[] = [];
afterEach(async () => { for (const w of worlds.splice(0)) await w.cleanup(); resetCaches(); });
const world = async (...a: Parameters<typeof makeScanWorld>): Promise<ScanWorld> => { const w = await makeScanWorld(...a); worlds.push(w); return w; };
const entryOf = (w: ScanWorld, name: string): FileEntry => readIndexFile(indexPath(w.store, w.id))!.files[w.file(name)]!;
const mirrorOf = (w: ScanWorld, name: string): string => fs.readFileSync(entryOf(w, name).mirror!, 'utf8');

describe('a scanned PDF becomes searchable', () => {
  it('reads each page with no text layer once, indexes it under <!-- p:N ocr -->, and cites it (OCR) with the model', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan', 'text', 'scan'] } });
    const r = await w.lib().refresh('scans');
    expect(r.pageRead).toMatchObject({ state: 'on', host: '127.0.0.1', private: true, model: 'fake-ocr', files: 1, pagesNoText: 3, sent: 3, read: 3, cached: 0, failed: 0, gaveUp: 0, skipped: 0, deferred: 0, blank: 0, unsure: 0, rasteriser: 'present' });
    expect(typeof r.pageRead!.seconds).toBe('number');
    // what was sent: one request per page, the page picture as PNG, the model, the default prompt, no key
    expect(w.server.requests.map((q) => q.key)).toEqual(['Manual.pdf:2', 'Manual.pdf:3', 'Manual.pdf:5']); expect(w.raster.pages()).toEqual(['Manual.pdf:2', 'Manual.pdf:3', 'Manual.pdf:5']);
    expect(w.server.requests.every((q) => q.png && q.model === 'fake-ocr' && q.prompt === DEFAULT_VISION_PROMPT && q.authorization === undefined)).toBe(true);
    expect(w.raster.calls()[0]).toEqual(expect.arrayContaining(['-png', '-r', '150', '-f', '2', '-l', '2', '-singlefile']));
    // the text of the file: typed pages as before, read pages under the ocr marker, in page order
    const md = mirrorOf(w, 'Manual.pdf'); const order = [...md.matchAll(/^<!-- p:(\d+)( ocr)? -->$/gm)].map((m) => `${m[1]}${m[2] ? 'o' : ''}`);
    expect(order).toEqual(['1', '2o', '3o', '4', '5o']); expect(md).toContain(scanText('Manual.pdf', 3));
    const e = entryOf(w, 'Manual.pdf'); expect(e.status).toBe('ok'); expect(e.pageRead).toMatchObject({ model: 'fake-ocr', done: 3, pages: [2, 3, 5] }); expect(e.pages).toMatchObject({ total: 5, noText: 3 });
    // searching: the read page is found, cited (OCR) and says who read it; a typed page is not marked
    const L = w.lib(); const hit = (await L.search('zqscan3x')).hits[0]!;
    expect(hit.cite).toBe('Manual.pdf, p.3 (OCR)'); expect(hit.loc).toMatchObject({ page: 3, ocr: true, readBy: 'fake-ocr' }); expect(hit.text).toContain('Scanned text of Manual.pdf page 3');
    expect(L.open(hit)).toMatchObject({ path: w.file('Manual.pdf'), page: 3 });
    const typed = (await L.search('zqtyped4x')).hits[0]!; expect(typed.cite).toBe('Manual.pdf, p.4'); expect(typed.loc!.ocr).toBeUndefined(); expect(typed.loc!.readBy).toBeUndefined();
    expect((await L.search('zqscan5x')).hits[0]!.cite).toBe('Manual.pdf, p.5 (OCR)');
  });

  it('a PDF that is only scans (extraction: empty, no text at all) gets its text, and its status is ok', async () => {
    const w = await world({ pdfs: { 'Only.pdf': ['scan', 'scan'] } });
    const before = await w.lib(w.config(undefined)).refresh('scans'); expect(before).toMatchObject({ chunks: 0, unreadable: 1 });   // (no block: today's behaviour, nothing readable)
    expect(entryOf(w, 'Only.pdf')).toMatchObject({ status: 'empty', chunks: [] }); expect(entryOf(w, 'Only.pdf').mirror).toBeUndefined();
    const r = await w.lib().refresh('scans'); expect(r.pageRead).toMatchObject({ sent: 2, read: 2 }); expect(r.chunks).toBeGreaterThan(0);
    const e = entryOf(w, 'Only.pdf'); expect(e.status).toBe('ok'); expect(e.mirror).toBeTruthy(); expect(fs.readFileSync(e.mirror!, 'utf8').startsWith('<!-- p:1 ocr -->\n')).toBe(true);
    expect((await w.lib().search('zqscan2x')).hits[0]!.cite).toBe('Only.pdf, p.2 (OCR)');
  });

  it('keeps what it read in a private store by the hash of the file (0600, no page picture is stored)', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan'] } }); await w.lib().refresh('scans');
    const e = entryOf(w, 'Manual.pdf'); const pf = readPageFile(pageReadDir(w.store, w.id), e.hash!)!;
    expect(pf).toMatchObject({ version: 1, hash: e.hash, total: 2, noText: [2] }); expect(pf.pages['2']).toMatchObject({ status: 'read', text: scanText('Manual.pdf', 2) });
    const file = path.join(pageReadDir(w.store, w.id), e.hash!.slice(0, 2), e.hash + '.json');
    if (process.platform !== 'win32') { expect(fs.statSync(file).mode & 0o777).toBe(0o600); expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700); }
    const all: string[] = []; (function walk(d: string): void { for (const x of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, x.name); if (x.isDirectory()) walk(p); else all.push(p); } })(pageReadDir(w.store, w.id));
    expect(all).toEqual([file]);
  });
});

describe('the store: a page is never sent twice', () => {
  it('a second refresh sends nothing and draws nothing; the index and the text are unchanged', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan'] } }); await w.lib().refresh('scans');
    const md = mirrorOf(w, 'Manual.pdf'); const chunks = JSON.stringify(entryOf(w, 'Manual.pdf').chunks);
    const again = await w.lib().refresh('scans');
    expect(again.pageRead).toMatchObject({ sent: 0, read: 0, cached: 2, failed: 0 }); expect(w.server.requests).toHaveLength(2); expect(w.raster.calls()).toHaveLength(2);
    expect(mirrorOf(w, 'Manual.pdf')).toBe(md); expect(JSON.stringify(entryOf(w, 'Manual.pdf').chunks)).toBe(chunks);
    const forced = await w.lib().refresh('scans'); expect(forced.pageRead!.sent).toBe(0);
  });

  it('`index --force` (a forced extraction) makes the text again from the store: still no page is sent', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan'] } }); await w.lib().refresh('scans');
    const { refreshCorpus } = await import('../../src/setup.js'); const r = await refreshCorpus('scans', { env: w.env, config: w.cfg, force: true });
    expect(r[0]!.pageRead).toMatchObject({ sent: 0, cached: 1 }); expect(w.server.requests).toHaveLength(1); expect((await w.lib().search('zqscan2x')).hits[0]!.cite).toBe('Manual.pdf, p.2 (OCR)');
  });

  it('another model, another prompt or another dpi reads the pages again; the same settings do not', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['scan', 'text'] } }); await w.lib().refresh('scans'); expect(w.server.requests).toHaveLength(1);
    expect((await w.lib(w.config(w.vision({ model: 'other-ocr' }))).refresh('scans')).pageRead).toMatchObject({ sent: 1, cached: 0 });
    expect((await w.lib(w.config(w.vision({ model: 'other-ocr', prompt: 'Read this page.' }))).refresh('scans')).pageRead).toMatchObject({ sent: 1 });
    expect((await w.lib(w.config(w.vision({ model: 'other-ocr', prompt: 'Read this page.', dpi: 200 }))).refresh('scans')).pageRead).toMatchObject({ sent: 1 });
    expect((await w.lib(w.config(w.vision({ model: 'other-ocr', prompt: 'Read this page.', dpi: 200 }))).refresh('scans')).pageRead).toMatchObject({ sent: 0, cached: 1 });
    expect(w.server.requests.map((q) => q.model)).toEqual(['fake-ocr', 'other-ocr', 'other-ocr', 'other-ocr']); expect(w.server.requests[2]!.prompt).toBe('Read this page.'); expect(w.raster.calls()[3]).toEqual(expect.arrayContaining(['-r', '200']));
    expect(entryOf(w, 'Manual.pdf').pageRead!.model).toBe('other-ocr'); expect((await w.lib().search('zqscan1x')).hits[0]!.loc!.readBy).toBe('other-ocr');
  });

  it('a changed file reads only its own pages again; the other files are not touched', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan'], 'Other.pdf': ['scan', 'text'] } }); await w.lib().refresh('scans'); expect(w.server.requests).toHaveLength(3);
    w.pdf('Manual.pdf', ['scan', 'text', 'text', 'scan']);   // a different file: new hash, pages 1 and 4 have no text layer now
    const r = await w.lib().refresh('scans');
    expect(r.pageRead).toMatchObject({ sent: 2, cached: 1, files: 2 }); expect(w.server.requests.slice(3).map((q) => q.key)).toEqual(['Manual.pdf:1', 'Manual.pdf:4']);
    expect(entryOf(w, 'Manual.pdf').pageRead).toMatchObject({ pages: [1, 4], done: 2 }); expect((await w.lib().search('zqscan2x')).hits.map((h) => h.rel)).not.toContain('Manual.pdf');   // (the old page 2 is a typed page now)
    expect((await w.lib().search('zqscan4x')).hits[0]!.cite).toBe('Manual.pdf, p.4 (OCR)');
    // the stored pages of the old version of the file are swept; the other file keeps its own
    const left = fs.readdirSync(pageReadDir(w.store, w.id)).flatMap((d) => fs.readdirSync(path.join(pageReadDir(w.store, w.id), d))); expect(left).toHaveLength(2);
  });

  it('a file that is removed takes its stored pages with it', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['scan', 'text'], 'Other.pdf': ['scan', 'text'] } }); await w.lib().refresh('scans');
    fs.rmSync(w.file('Other.pdf')); await w.lib().refresh('scans');
    const left = fs.readdirSync(pageReadDir(w.store, w.id)).flatMap((d) => fs.readdirSync(path.join(pageReadDir(w.store, w.id), d))); expect(left).toHaveLength(1);
  });
});

describe('what is sent: the picture first, and a pixel cap', () => {
  it('the message holds the picture first and the prompt after it; imageFirst: false sends the prompt first, and the pages are read again (the order is part of the key)', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['scan', 'text'] } }); await w.lib().refresh('scans'); expect(w.server.requests.map((q) => q.order)).toEqual(['image_url,text']);
    expect((await w.lib().refresh('scans')).pageRead).toMatchObject({ sent: 0, cached: 1 });
    const t = await w.lib(w.config(w.vision({ imageFirst: false }))).refresh('scans'); expect(t.pageRead).toMatchObject({ sent: 1, cached: 0 }); expect(w.server.requests.map((q) => q.order)).toEqual(['image_url,text', 'text,image_url']);
    expect((await w.lib(w.config(w.vision({ imageFirst: false }))).refresh('scans')).pageRead).toMatchObject({ sent: 0, cached: 1 });
    expect((await w.lib(w.config(w.vision({ imageFirst: true }))).refresh('scans')).pageRead).toMatchObject({ sent: 1 });   // (back to the default: read again, the key is another one)
  });

  it('maxPixels: a big page is drawn again with the rasteriser\'s own -scale-to, so its longest side is the cap; dpi stays the upper bound; a page that fits is drawn once', async () => {
    const w = await world({ pdfs: { 'Big.pdf': ['scan', 'scan'] } }); w.raster.mode('ok', [1875, 2790]);   // 4255 x 6015 px at 150 dpi
    const r = await w.lib().refresh('scans'); expect(r.pageRead).toMatchObject({ sent: 2, read: 2 });
    const calls = w.raster.calls(); expect(calls).toHaveLength(4); expect(calls[0]).toEqual(expect.arrayContaining(['-r', '150'])); expect(calls[0]).not.toContain('-scale-to'); expect(calls[1]).toEqual(expect.arrayContaining(['-scale-to', '4000'])); expect(calls[1]).not.toContain('-r');
    expect(w.server.requests.map((q) => q.size)).toEqual([[2688, 4000], [2688, 4000]]);
    // dpi 72: 1875 x 2790 px fits under the cap: one drawing, at the dpi
    const n = w.raster.calls().length; await w.lib(w.config(w.vision({ dpi: 72 }))).refresh('scans'); expect(w.raster.calls().length).toBe(n + 2); expect(w.server.requests.at(-1)!.size).toEqual([1875, 2790]);
    // a lower cap, and the cap is part of the key: read again
    const again = await w.lib(w.config(w.vision({ maxPixels: 3000 }))).refresh('scans'); expect(again.pageRead).toMatchObject({ sent: 2, cached: 0 }); expect(w.server.requests.at(-1)!.size).toEqual([2016, 3000]); expect(w.raster.calls().at(-1)).toEqual(expect.arrayContaining(['-scale-to', '3000']));
    // an ordinary page is drawn once
    const m = await world({ pdfs: { 'Small.pdf': ['scan'] } }); m.raster.mode('ok', [612, 792]); await m.lib().refresh('scans'); expect(m.raster.calls()).toHaveLength(1); expect(m.server.requests[0]!.size).toEqual([1275, 1650]);
  });
});

describe('the limits', () => {
  it('maxPages: at most that many pages of one file are read; the rest are counted, never sent, and read when the limit is raised', async () => {
    const w = await world({ pdfs: { 'Book.pdf': ['scan', 'scan', 'scan', 'scan', 'scan'] } }); const cfg2 = w.config(w.vision({ maxPages: 2 }));
    const r = await w.lib(cfg2).refresh('scans'); expect(r.pageRead).toMatchObject({ pagesNoText: 5, sent: 2, read: 2, skipped: 3 }); expect(w.server.requests.map((q) => q.key)).toEqual(['Book.pdf:1', 'Book.pdf:2']);
    expect(entryOf(w, 'Book.pdf')).toMatchObject({ status: 'partial', reason: '3 of 5 pages without a text layer were not read' }); expect((await w.lib(cfg2).search('zqscan4x')).hits).toHaveLength(0);
    const r2 = await w.lib(w.config(w.vision({ maxPages: 4 }))).refresh('scans'); expect(r2.pageRead).toMatchObject({ sent: 2, cached: 2, skipped: 1 }); expect(w.server.requests).toHaveLength(4);
    const r3 = await w.lib(w.config(w.vision({ maxPages: 40 }))).refresh('scans'); expect(r3.pageRead).toMatchObject({ sent: 1, cached: 4, skipped: 0 }); expect(entryOf(w, 'Book.pdf').status).toBe('ok');
  });

  it('maxPagesPerRun: a run sends at most that many pages over all files; the rest wait for the next run and are counted', async () => {
    const w = await world({ pdfs: { 'A.pdf': ['scan', 'scan', 'scan'], 'B.pdf': ['scan', 'scan'] } }); const cfg2 = w.config(w.vision({ maxPagesPerRun: 4 }));
    const r = await w.lib(cfg2).refresh('scans'); expect(r.pageRead).toMatchObject({ files: 2, pagesNoText: 5, sent: 4, read: 4, deferred: 1 }); expect(w.server.requests.map((q) => q.key)).toEqual(['A.pdf:1', 'A.pdf:2', 'A.pdf:3', 'B.pdf:1']);
    const r2 = await w.lib(cfg2).refresh('scans'); expect(r2.pageRead).toMatchObject({ sent: 1, cached: 4, deferred: 0 }); expect(w.server.requests.at(-1)!.key).toBe('B.pdf:2'); expect(entryOf(w, 'B.pdf').status).toBe('ok');
  });

  it('concurrency 3 sends the same pages, the first one alone', async () => {
    const w = await world({ pdfs: { 'A.pdf': ['scan', 'scan', 'scan', 'scan', 'scan', 'scan'] }, server: { delayMs: 30 } });
    const r = await w.lib(w.config(w.vision({ concurrency: 3 }))).refresh('scans'); expect(r.pageRead).toMatchObject({ sent: 6, read: 6 });
    const t = w.server.requests.map((q) => q.at); expect(t[1]! - t[0]!).toBeGreaterThanOrEqual(25);   // (page 1 is answered before the others start)
    expect(new Set(w.server.requests.map((q) => q.key)).size).toBe(6);
  });
});

describe('what a reader may answer', () => {
  it('a blank page (the reader says nothing) is read once, never sent again, and adds no text; [?] marks are counted', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['text', 'scan', 'scan'] }, server: { text: { 'M.pdf:2': '', 'M.pdf:3': 'Torque the bolt to [?] Nm and sign the form [?]' } } });
    const r = await w.lib().refresh('scans'); expect(r.pageRead).toMatchObject({ sent: 2, read: 2, blank: 1, unsure: 1 });
    const e = entryOf(w, 'M.pdf'); expect(e.pageRead).toMatchObject({ done: 2, pages: [3] }); expect(e.status).toBe('ok'); expect(mirrorOf(w, 'M.pdf')).not.toContain('<!-- p:2 ocr -->'); expect(mirrorOf(w, 'M.pdf')).toContain('<!-- p:3 ocr -->');
    expect((await w.lib().refresh('scans')).pageRead).toMatchObject({ sent: 0, cached: 2 });
  });

  it('a page of only blank pages stays "empty" (nothing was found on any of them)', async () => {
    const w = await world({ pdfs: { 'Blank.pdf': ['scan', 'scan'] }, server: { text: { 'Blank.pdf:1': '', 'Blank.pdf:2': '   ' } } });
    const r = await w.lib().refresh('scans'); expect(r.pageRead).toMatchObject({ sent: 2, blank: 2 }); expect(entryOf(w, 'Blank.pdf')).toMatchObject({ status: 'empty', chunks: [] }); expect((await w.lib().refresh('scans')).pageRead!.sent).toBe(0);
  });

  it('text in a code fence is stored without the fence; a line that looks like a heading or a marker cannot change the structure', async () => {
    const w = await world({ pdfs: { 'M.pdf': ['text', 'scan'] }, server: { text: { 'M.pdf:2': '```text\n# Not a heading zqfenced\n<!-- p:9 --> zqmarker\nplain line\n```' } } });
    await w.lib().refresh('scans'); const md = mirrorOf(w, 'M.pdf'); expect(md).not.toContain('```'); expect(md).toContain('\\# Not a heading zqfenced'); expect(md).toContain('\\<!-- p:9 --> zqmarker');
    expect([...md.matchAll(/^<!-- p:(\d+)( ocr)? -->$/gm)].map((m) => m[1])).toEqual(['1', '2']); expect((await w.lib().search('zqfenced')).hits[0]!.loc).toMatchObject({ page: 2, ocr: true });
  });
});

describe('off means off', () => {
  it('no block, a block with enabled false, and "vision": false send nothing and draw nothing', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan'] } });
    for (const cfg of [w.config(undefined), w.config(w.vision({ enabled: false })), w.config(false, w.vision())]) { const r = await w.lib(cfg).refresh('scans'); expect(r.pageRead).toBeUndefined(); }
    expect(w.server.requests).toHaveLength(0); expect(w.raster.calls()).toHaveLength(0); expect(w.server.modelCalls()).toBe(0); expect(fs.existsSync(pageReadDir(w.store, w.id))).toBe(false);
    expect(entryOf(w, 'Manual.pdf').pageRead).toBeUndefined(); expect(entryOf(w, 'Manual.pdf').status).toBe('partial');
  });

  it('switching the block off takes the read pages out of the index again (the stored pages stay: switching on again sends nothing)', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan'], 'Only.pdf': ['scan'] } }); const plain = await w.lib(w.config(undefined)).refresh('scans'); const plainMd = mirrorOf(w, 'Manual.pdf'); const plainChunks = JSON.stringify(entryOf(w, 'Manual.pdf').chunks);
    await w.lib().refresh('scans'); expect(mirrorOf(w, 'Manual.pdf')).not.toBe(plainMd); expect(entryOf(w, 'Only.pdf').status).toBe('ok');
    const off = await w.lib(w.config(w.vision({ enabled: false }))).refresh('scans'); expect(off.pageRead).toBeUndefined(); expect(off.chunks).toBe(plain.chunks);
    expect(mirrorOf(w, 'Manual.pdf')).toBe(plainMd); expect(JSON.stringify(entryOf(w, 'Manual.pdf').chunks)).toBe(plainChunks); expect(entryOf(w, 'Manual.pdf')).toMatchObject({ status: 'partial', reason: 'some pages have no text layer' }); expect(entryOf(w, 'Manual.pdf').pageRead).toBeUndefined();
    expect(entryOf(w, 'Only.pdf')).toMatchObject({ status: 'empty', chunks: [] }); expect(entryOf(w, 'Only.pdf').mirror).toBeUndefined(); expect((await w.lib().search('zqscan2x')).hits).toHaveLength(0);
    const sent = w.server.requests.length; const on = await w.lib().refresh('scans'); expect(on.pageRead).toMatchObject({ sent: 0, cached: 3 }); expect(w.server.requests).toHaveLength(sent); expect((await w.lib().search('zqscan2x')).hits[0]!.cite).toBe('Manual.pdf, p.2 (OCR)');
  });

  it('a library with vision off keeps the text the extraction made, byte for byte (the same as a library with no block at all)', async () => {
    const w = await world({ pdfs: { 'Manual.pdf': ['text', 'scan', 'text', 'text', 'scan'] } });
    await w.lib(w.config(undefined)).refresh('scans'); const a = { md: mirrorOf(w, 'Manual.pdf'), e: JSON.stringify(entryOf(w, 'Manual.pdf')) };
    fs.rmSync(w.store, { recursive: true, force: true }); resetCaches(); await w.lib(w.config(w.vision({ enabled: false }))).refresh('scans');
    const e2 = entryOf(w, 'Manual.pdf'); expect(mirrorOf(w, 'Manual.pdf')).toBe(a.md); expect(JSON.stringify(e2)).toBe(a.e);
    expect(a.md).toBe(['<!-- p:1 -->', typedLine(1, 'Manual.pdf'), '', '<!-- p:3 -->', typedLine(3, 'Manual.pdf'), '', '<!-- p:4 -->', typedLine(4, 'Manual.pdf'), ''].join('\n'));
  });
});
