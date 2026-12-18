// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.6.3: the font hint checks what is installed. `install Caladea for Cambria Math` was said even where Caladea was installed (fontconfig has no alias from "Cambria Math" to it): now that is `needsAlias` and the line says an alias is needed.
// A name whose metric-compatible face is NOT installed still gets the install hint. Fake fc-match (the face itself answers with its own name when it is installed).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLibrarian } from '../../src/index.js';
import { formatDoctor } from '../../src/doctor.js';
import { fontReport, formatFontReport, resetFontCache } from '../../src/pdfCopyFonts.js';
import { resetCaches } from '../../src/store.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { installFakeFcMatch } from './fakeSoffice.js';
import { makePdfWorld, marked, type PdfWorld } from './world.js';

const dirs: string[] = []; const worlds: PdfWorld[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); for (const w of worlds.splice(0)) w.cleanup(); resetCaches(); resetSofficeVersions(); resetFontCache(); });
const fc = (map: Record<string, string>): NodeJS.ProcessEnv => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-fontalias-')); dirs.push(d); installFakeFcMatch(d, map); return { PATH: d } as NodeJS.ProcessEnv; };
const docs = [['Cambria Math', 'Calibri'], ['Cambria Math'], ['Calibri']];

describe('the font hint checks what is installed', () => {
  it('Caladea installed, "Cambria Math" not mapped to it: an alias is needed, nothing is to be installed for it; Carlito missing: still "install Carlito for Calibri"', () => {
    const r = fontReport(docs, fc({ 'Cambria Math': 'DejaVu Sans', Caladea: 'Caladea', Calibri: 'DejaVu Sans', Carlito: 'DejaVu Sans' }))!;
    expect(r.needsAlias).toEqual([{ name: 'Cambria Math', documents: 2, resolvedTo: 'DejaVu Sans', equivalent: 'Caladea' }]); expect(r.installable!.map((u) => u.name)).toEqual(['Calibri']); expect(r.unresolved.map((u) => u.name)).toEqual(['Calibri', 'Cambria Math']);
    const t = formatFontReport(r)!; expect(t).toContain('Cambria Math x2: Caladea is installed, but fontconfig has no alias from this name to it: add an alias to the fonts.conf'); expect(t).toContain('install Carlito for Calibri'); expect(t).not.toMatch(/install Caladea/);
  });
  it('Caladea not installed: the install hint, as before', () => {
    const r = fontReport(docs, fc({ 'Cambria Math': 'DejaVu Sans', Calibri: 'Carlito' }))!; expect(r.needsAlias).toBeUndefined(); expect(r.installable).toEqual([{ name: 'Cambria Math', documents: 2, resolvedTo: 'DejaVu Sans', equivalent: 'Caladea' }]);
    expect(formatFontReport(r)).toContain('install Caladea for Cambria Math');
  });
  it('through the API and doctor: refresh() carries needsAlias, doctor says so, and the installed face is not asked for again', async () => {
    const w = makePdfWorld({ docs: { 'A.docx': { paras: [marked('fa', 1), marked('fa', 2), marked('fa', 3), marked('fa', 4)], fonts: ['Cambria Math'] } }, fcMap: { 'Cambria Math': 'DejaVu Sans', Caladea: 'Caladea' } }); worlds.push(w);
    const L = createLibrarian({ env: w.env, cwd: w.tmp, config: w.cfg }); const r = await L.refresh('policies');
    expect(r.pdfCopy!.fonts).toMatchObject({ state: 'unresolved', needsAlias: [{ name: 'Cambria Math', documents: 1, equivalent: 'Caladea' }], installable: [] });
    expect(formatDoctor(await L.doctor('policies'))).toMatch(/Cambria Math x1: Caladea is installed, but fontconfig has no alias from this name to it/);
  });
});
