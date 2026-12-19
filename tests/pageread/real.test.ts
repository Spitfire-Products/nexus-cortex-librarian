// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The REAL rasteriser (pdftoppm from poppler-utils) when one is on the PATH of the machine that runs the tests: the page that is sent is a real PNG of the right size, drawn from the PDF. Skipped when there is none (the fake one in tests/pageread/world.ts
// stands in everywhere else). The fake endpoint answers fixed text: no model is involved.
import { afterEach, describe, expect, it } from 'vitest';
import { findPdftoppm } from '../../src/pageReadRender.js';
import { resetCaches } from '../../src/store.js';
import { makeScanWorld, type ScanWorld } from './world.js';

const worlds: ScanWorld[] = [];
afterEach(async () => { for (const w of worlds.splice(0)) await w.cleanup(); resetCaches(); });
const real = findPdftoppm(process.env).ok;

describe.skipIf(!real)('with the real pdftoppm', () => {
  it('draws a page of a PDF to a PNG of the size the dpi asks for, sends it, and indexes the answer under the ocr marker', async () => {
    const w = await makeScanWorld({ raster: false, systemPath: true, pdfs: { 'Real.pdf': ['text', 'scan', 'text'] } }); worlds.push(w);
    const r = await w.lib().refresh(w.id); expect(r.pageRead).toMatchObject({ state: 'on', sent: 1, read: 1, rasteriser: 'present' });
    const q = w.server.requests[0]!; expect(q).toMatchObject({ key: 'real', png: true }); expect(q.size).toEqual([1275, 1650]); expect(q.imageBytes).toBeGreaterThan(200);   // (a 612 x 792 pt page at 150 dpi)
    expect((await w.lib().search('zqreal')).hits[0]!.cite).toContain('(OCR)');
    const low = await w.lib(w.config(w.vision({ dpi: 72 }))).refresh(w.id); expect(low.pageRead).toMatchObject({ sent: 1 }); expect(w.server.requests[1]!.size).toEqual([612, 792]);
  });

  it('maxPixels with the real rasteriser: dpi 600 on a 612 x 792 pt page would be 5100 x 6600 px; the cap draws it again at 4000 on the longest side', async () => {
    const w = await makeScanWorld({ raster: false, systemPath: true, pdfs: { 'Real.pdf': ['scan'] } }); worlds.push(w);
    await w.lib(w.config(w.vision({ dpi: 600 }))).refresh(w.id); expect(w.server.requests[0]!.size).toEqual([3091, 4000]);
    await w.lib(w.config(w.vision({ dpi: 600, maxPixels: 7000 }))).refresh(w.id); expect(w.server.requests[1]!.size).toEqual([5100, 6600]);   // (a cap above the size changes nothing)
  });
});
