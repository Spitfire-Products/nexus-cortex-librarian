// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The programmatic API gains OPTIONAL fields only (contract version 1): `refresh().pageRead`, `list()[].vision`, `doctor().corpora[].vision`, `hit.loc.readBy`. A library without a vision block returns exactly the keys it returned before.
// The type checks are compile-time (`npm run typecheck` covers this file); `npm run verify:types` checks the same fields in a consumer project with the built declarations.
import { afterEach, describe, expect, it } from 'vitest';
import { CONTRACT_VERSION, type DoctorResult, type HitLocation, type LibraryInfo, type RefreshPageRead, type RefreshResult, type VisionReport } from '../../src/index.js';
import { resetCaches } from '../../src/store.js';
import { makeScanWorld, type ScanWorld } from './world.js';

const worlds: ScanWorld[] = [];
afterEach(async () => { for (const w of worlds.splice(0)) await w.cleanup(); resetCaches(); });
const world = async (o: Parameters<typeof makeScanWorld>[0] = {}): Promise<ScanWorld> => { const w = await makeScanWorld({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan'] }, ...o }); worlds.push(w); return w; };

describe('contract version 1 gains optional fields only', () => {
  it('the version is still 1', () => { expect(CONTRACT_VERSION).toBe(1); });

  it('refresh() carries pageRead only for a library with an enabled (or refused, or invalid) block; its keys are fixed', async () => {
    const w = await world(); const off = await w.lib(w.config(undefined)).refresh(w.id); expect(Object.keys(off).sort()).toEqual(['chunks', 'extracted', 'files', 'id', 'ms', 'unchanged', 'unreadable']);
    const r: RefreshResult = await w.lib().refresh(w.id); const pr: RefreshPageRead = r.pageRead!;
    expect(Object.keys(pr).sort()).toEqual(['accepted', 'blank', 'cached', 'deferred', 'failed', 'files', 'gaveUp', 'host', 'model', 'pagesNoText', 'private', 'rasteriser', 'read', 'seconds', 'sent', 'skipped', 'state', 'unreadable', 'unsure'].sort());
    expect(Object.keys(r).sort()).toEqual([...Object.keys(off), 'pageRead'].sort()); expect(JSON.parse(JSON.stringify(r)).pageRead.state).toBe('on');
    const refused = await w.lib(w.config({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' })).refresh(w.id); expect(refused.pageRead).toMatchObject({ state: 'refused', sent: 0, host: 'ocr.example.com', private: false }); expect(refused.pageRead!.reason).toContain('ocr.example.com');
  });

  it('a hit on a read page carries loc.ocr and loc.readBy; a hit on a typed page carries neither', async () => {
    const w = await world(); await w.lib().refresh(w.id); const L = w.lib();
    const read = (await L.search('zqscan2x')).hits[0]!; const loc: HitLocation = read.loc!; expect(loc).toMatchObject({ page: 2, ocr: true, readBy: 'fake-ocr' }); expect(Object.keys(loc).sort()).toEqual(['ocr', 'page', 'pageEnd', 'readBy', 'src'].filter((k) => k in loc).sort());
    const typed = (await L.search('zqtyped1x')).hits[0]!; expect('ocr' in typed.loc!).toBe(false); expect('readBy' in typed.loc!).toBe(false);
    const a = await L.answer('zqscan2x'); expect(a.sources[0]!.cite).toContain('(OCR)'); expect(a.sources[0]!.loc).toMatchObject({ ocr: true, readBy: 'fake-ocr' });
  });

  it('list() and doctor() carry the vision state; with no block neither carries the key', async () => {
    const w = await world(); const L = w.lib(); const info: LibraryInfo = (await L.list())[0]!; expect(info.vision).toEqual({ state: 'on', host: '127.0.0.1', private: true, model: 'fake-ocr' });
    const d: DoctorResult = await L.doctor(); const v: VisionReport = d.corpora[0]!.vision!; expect(v.state).toBe('ready'); expect(v.pages.noText).toBe(0);   // (nothing is indexed yet: the pages are found when the PDFs are extracted)
    const none = w.lib(w.config(undefined)); expect('vision' in (await none.list())[0]!).toBe(false); expect('vision' in (await none.doctor()).corpora[0]!).toBe(false);
  });
});
