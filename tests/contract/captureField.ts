// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The shapes the 0.6.1 round ADDED to contract v1, as plain JSON with the temporary directory replaced by <TMP>, time stamps by <ISO> and process ids by <PID>: `search` with `perDocument` (hits of one document with the same `docKey`, twins folded into `alsoIn`), `documents()` rows whose
// `meta` carries `blank_template`, `revisionIsDefault`, `patternMiss` and an unlabelled id and title, the filter `blank_template`, the font report of `refresh()` and `doctor()` split into `installable`, `noFreeEquivalent` and `notKnown`, and the error of a library another process is
// indexing. The golden files in golden/v1-field/ were written from this; tests/contract/contract.field.test.ts compares the live output to them, key by key. ADDITIVE: the files of golden/v1/, v1-meta/ and v1-pdfcopy/ are untouched.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, LibrarianError, lockPath } from '../../src/index.js';
import { resetCaches } from '../../src/store.js';
import { resetFontCache } from '../../src/pdfCopyFonts.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { makePerDocWorld, PDQ } from '../api/perDocWorld.js';
import { docxFixture, hdrPart, hdrTable, wp } from '../extract/helpers.js';
import { makeMetaWorld, controlled } from '../meta/metaWorld.js';
import { makePdfWorld, marked } from '../pdfcopy/world.js';

export const FIELD_SHAPES = ['fieldSearchPerDocument', 'fieldDocuments', 'fieldDocumentsBlank', 'fieldFonts', 'fieldLockError'] as const;
export type FieldShapeName = (typeof FIELD_SHAPES)[number];

export async function captureFieldContract(): Promise<{ shapes: Record<FieldShapeName, unknown>; worlds: Array<{ cleanup(): void }> }> {
  resetCaches(); resetSofficeVersions(); resetFontCache(); const worlds: Array<{ cleanup(): void }> = []; const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
  try {
    const pd = makePerDocWorld(); worlds.push(pd); const pl = createLibrarian({ config: pd.cfg, env: pd.env, cwd: pd.tmp });
    const fieldSearchPerDocument = await pl.search(PDQ, { k: 8, dedupe: 'stem', perDocument: 2 }); if (!fieldSearchPerDocument.hits.some((h, i, a) => a.findIndex((x) => x.docKey === h.docKey) !== i)) throw new Error('the fixture must return two hits of one document'); if (!fieldSearchPerDocument.hits.some((h) => h.alsoIn)) throw new Error('the fixture must fold a twin');

    const meta = { fields: { doc_id: { pattern: '[A-Z]{2,5}-\\d{2,6}(?:-\\d+)?', patternMode: 'prefer' as const, unlabelled: 'first-cell' as const }, title: { unlabelled: 'first-cell' as const } } };
    const mw = makeMetaWorld({ metadata: meta }); worlds.push(mw);
    mw.write('sops/Blank Form.docx', controlled([['Process No', '000', 'Issued', 'MM/DAY/YEAR'], ['Revision', 'A', 'Effective Date', 'MM/DD/YYYY']], 'A form nobody has filled in yet ZQBLANK.'));
    mw.write('sops/Odd Id.docx', controlled([['Process No', '12', 'Revision', 'C'], ['Effective Date', '03/04/2025', 'Status', 'Draft']], 'A document whose number does not fit the pattern ZQODD.'));
    mw.write('sops/Layout.docx', docxFixture({ body: wp('Body text of the unlabelled layout ZQLAYOUT.'), headerParts: [hdrPart(hdrTable([['QPP-075-1 Control of Documents Issued by: Example Co Quality', 'Revision', 'B'], ['Status', 'Draft', 'Date', '03/04/2025']]) + '<w:p/>')] }));
    const ml = createLibrarian({ config: mw.cfg, env: mw.env, cwd: mw.tmp }); await ml.refresh('sops');
    const fieldDocuments = await ml.documents('sops', { sort: 'rel' }); const fieldDocumentsBlank = await ml.documents('sops', { filter: { meta: { blank_template: true } }, sort: 'rel' });
    const meta1 = fieldDocuments.find((d) => d.rel === 'Layout.docx')?.meta; if (!meta1 || meta1['doc_id'] !== 'QPP-075-1' || !fieldDocuments.some((d) => d.meta?.patternMiss) || !fieldDocuments.some((d) => d.meta?.revisionIsDefault)) throw new Error('the fixture must show an unlabelled id, a pattern miss and a default revision');

    const fw = makePdfWorld({ docs: { 'A.docx': { paras: ['a', 'b', 'c'].map((t, i) => marked('fa' + t, i, 1)), fonts: ['Calibri Light', 'Tahoma', 'Aptos'] }, 'B.docx': { paras: [0, 1, 2, 3].map((i) => marked('fb', i, 1)), fonts: ['Tahoma', 'Arial Narrow'] } }, fcMap: { 'Arial Narrow': 'DejaVu Sans Condensed' } }); worlds.push(fw);
    const fl = createLibrarian({ config: fw.cfg, env: fw.env, cwd: fw.tmp }); const fr = await fl.refresh('policies'); const fd = await fl.doctor('policies');
    const fieldFonts = { refresh: fr.pdfCopy, doctor: fd.corpora[0]!.pdfCopy }; if (!fr.pdfCopy?.fonts?.installable?.length || !fr.pdfCopy.fonts.noFreeEquivalent?.length || !fr.pdfCopy.fonts.notKnown?.length) throw new Error('the fixture must have a font in each of the three groups');

    const lockFile = lockPath(fw.store, 'policies'); fs.mkdirSync(path.dirname(lockFile), { recursive: true }); fs.writeFileSync(lockFile, JSON.stringify({ pid: holder.pid, started: '2026-01-02T03:04:05.000Z', token: 'holder' }));
    let fieldLockError: unknown; try { await createLibrarian({ config: fw.cfg, env: { ...fw.env, LIBRARIAN_LOCK_WAIT_SEC: '0.2' } as NodeJS.ProcessEnv, cwd: fw.tmp }).refresh('policies'); } catch (e) { if (!(e instanceof LibrarianError)) throw e; fieldLockError = e.toJSON(); } if (!fieldLockError) throw new Error('the refresh must fail while the lock is held');
    fs.rmSync(lockFile, { force: true });
    const tmps = worlds.map((w) => (w as unknown as { tmp: string }).tmp); const shapes = { fieldSearchPerDocument, fieldDocuments, fieldDocumentsBlank, fieldFonts, fieldLockError } as Record<FieldShapeName, unknown>;
    const norm = (x: unknown): unknown => { let t = JSON.stringify(x); for (const d of tmps) t = t.split(d).join('<TMP>'); return JSON.parse(t.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, '<ISO>').replace(/pid \d+/g, 'pid <PID>').replace(/waited [\d.]+ s/g, 'waited <N> s')); };
    return { shapes: Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k, norm(v)])) as Record<FieldShapeName, unknown>, worlds };
  } finally { holder.kill('SIGKILL'); }
}
