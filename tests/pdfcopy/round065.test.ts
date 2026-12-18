// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.6.5, mapper side, through the whole pipeline with the fake soffice (every document synthetic; only the structure comes from a field run): B the last passage of a short document, C merged cells under a header that is different on the first page, D a text box printed out of reading order.
// The page of every passage comes from the layout the fake prints (a unit per paragraph or table row), not from the code under test.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createLibrarian } from '../../src/index.js';
import { readIndexFile, indexPath, resetCaches } from '../../src/store.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { resetFontCache } from '../../src/pdfCopyFonts.js';
import { unitSpan } from './approxFixtures.js';
import { mergedTableDocs, shortDocs, textBoxDocs, type RoundDoc } from './roundFixtures.js';
import { makePdfWorld, type PdfWorld } from './world.js';

const worlds: PdfWorld[] = [];
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); resetCaches(); resetSofficeVersions(); resetFontCache(); });
interface Out { total: number; approx: number; wrong: string[]; headers: number }
async function run(docs: RoundDoc[], fake: Record<string, unknown>, perPage: number): Promise<Out> {
  const w = makePdfWorld({ fake: { perPage, footer: true, ...fake } }); worlds.push(w);
  for (const d of docs) fs.writeFileSync(w.file(d.name), d.bytes);
  await createLibrarian({ env: w.env, cwd: w.tmp, config: w.cfg }).refresh('policies');
  const out: Out = { total: 0, approx: 0, wrong: [], headers: 0 };
  for (const d of docs) { let from = 0; for (const c of readIndexFile(indexPath(w.store, 'policies'))!.files[w.file(d.name)]!.chunks) {
    out.total++; if (c.loc!.pageApprox) out.approx++;
    if (c.loc!.kind === 'header') { out.headers++; continue; }
    const sp = unitSpan(c.text.split('\n').filter((l) => !/^>\s*(Header|Footer):/.test(l)).join('\n'), d.units, from); if (!sp) continue; from = sp.last + 1;
    const want = [Math.floor(sp.first / perPage) + 1, Math.floor(sp.last / perPage) + 1];
    if (c.loc!.page !== want[0] || (c.loc!.pageEnd ?? c.loc!.page) !== want[1]) out.wrong.push(`${d.name}: got ${c.loc!.page}-${c.loc!.pageEnd ?? c.loc!.page}, want ${want.join('-')}`);
  } }
  return out;
}
const show = (label: string, o: Out): void => console.log(`[pdfcopy 0.6.5 ${label}] ${o.total} passages, ${o.approx} approximate, ${o.wrong.length} on a wrong page`);

describe('B: the last passage of a short document', () => {
  it('a body fragment with two note lines packed after it is exact on 1 to 3 page copies', async () => {
    const o = await run(shortDocs(), {}, 2); show('B short documents', o); expect(o.wrong).toEqual([]); expect(o.approx).toBe(0);
  });
});
describe('C: merged cells (gridSpan, vMerge, both) under a header table that is different on the first page', () => {
  it('first and last cell are found, the repeated header text is not taken for a cell, every passage is exact', async () => {
    const docs = mergedTableDocs(); const o = await run(docs, { header: docs[0]!.header!, headerFromPage: 2, vMergeMiddle: true }, 6); show('C merged cells', o); expect(o.wrong).toEqual([]); expect(o.approx).toBe(0);
  });
});
describe('D: a text box printed out of reading order', () => {
  it('body passages around and holding a text box are exact', async () => {
    const o = await run(textBoxDocs(), { floatBoxes: true }, 6); show('D text boxes', o); expect(o.wrong).toEqual([]); expect(o.approx).toBe(0);
  });
});
