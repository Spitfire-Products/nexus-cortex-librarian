// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.8.1: the fallback picture of a pen-ink block (a PNG of the strokes, in the `mc:Fallback`) is a mark of the document, not a picture: it is not returned, and it is not counted as a picture "not followed" or as a picture file outside the body. The ink count stays as it is.
import { describe, expect, it } from 'vitest';
import { extractBytes } from '../../src/extract/browser.js';
import { wp } from './helpers.js';
import { docxWithPictures, inkRun, picDrawing, pngOf } from './imageFixtures.js';

const REAL = pngOf(16, 12, [200, 30, 30]); const INK = pngOf(8, 8, [20, 20, 20]);
const media = [{ name: 'real.png', bytes: REAL }, { name: 'ink.png', bytes: INK }];   // rIdImg0 = the picture, rIdImg1 = the strokes' PNG
const pic = (): string => `<w:p><w:r>${picDrawing('rIdImg0', { alt: 'The screen' })}</w:r></w:p>`;
const run = (bytes: Uint8Array, imageDetail = true) => extractBytes({ name: 'ink.docx', bytes }, { images: true, ...(imageDetail ? { imageDetail: true } : {}) });
const warns = (r: { warnings: string[] }): string => r.warnings.join(' | ');

describe('ink marks carry fallback images that are not pictures', () => {
  it('one real picture and two ink blocks with fallback images: pictures = 1, ink = 2, pictures not followed = 0', async () => {
    const bytes = docxWithPictures(wp('Lead') + `<w:p><w:r>${picDrawing('rIdImg0', { alt: 'The screen' })}</w:r>${inkRun('rIdImg1', 1)}${inkRun('rIdImg1', 2)}</w:p>` + wp('Tail'), media);
    const r = await run(bytes);
    expect(r.images!.length).toBe(1); expect(r.images![0]!.alt).toBe('The screen');
    expect(r.images![0]!.drawnShapes).toBe(2);   // the two ink marks, counted once, as before
    expect(warns(r)).toMatch(/picture 1 \(The screen\): 2 drawn shape\(s\) or ink mark\(s\)/);
    expect(warns(r)).not.toMatch(/not follow/); expect(warns(r)).not.toMatch(/not in the document body/);
    const plain = await run(bytes, false);
    expect(plain.images!.length).toBe(1); expect(warns(plain)).not.toMatch(/not follow/); expect(warns(plain)).not.toMatch(/not in the document body/);
  });

  it('nine ink blocks with fallback images and no picture at all: no picture, nothing "not followed"', async () => {
    const inks = Array.from({ length: 9 }, (_, i) => inkRun('rIdImg0', i + 1)).join('');
    const r = await run(docxWithPictures(wp('Lead') + `<w:p>${inks}</w:p>` + wp('Tail'), [{ name: 'ink.png', bytes: INK }]));
    expect(r.images).toEqual([]);
    expect(warns(r)).toMatch(/9 drawn shape\(s\) or ink mark\(s\)/);   // the ink count itself stays
    expect(warns(r)).not.toMatch(/not follow/); expect(warns(r)).not.toMatch(/not in the document body/);
  });

  it('the same file as the strokes of a picture that IS used in the body: still a picture, still counted', async () => {
    // the real picture file is also the fallback of an ink block: removing the ink copy must not hide the body picture
    const r = await run(docxWithPictures(wp('Lead') + `<w:p><w:r>${picDrawing('rIdImg0', { alt: 'Shared' })}</w:r>${inkRun('rIdImg0', 1)}</w:p>`, media));
    expect(r.images!.length).toBe(1);
    expect(warns(r)).not.toMatch(/not follow/);
  });

  it('a picture file that nothing uses is still reported (the ink rule does not hide real unused files)', async () => {
    const r = await run(docxWithPictures(wp('Lead') + pic() + wp('Tail'), media));   // the ink PNG is in the package, no ink block uses it
    expect(warns(r)).toMatch(/1 picture file\(s\) in the package are not in the document body/);
  });
});
