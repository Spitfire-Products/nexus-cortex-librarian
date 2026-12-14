// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Picture extraction (opt-in `images`): Word pictures in document order with their place in the text, the type / size / hash facts, the caps and the skipped kinds, the PDF pictures, the header reader, and the rule that nothing changes without the option.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractBytes } from '../../src/extract/browser.js';
import { extractFile } from '../../src/extract/index.js';
import { sniffImage } from '../../src/extract/imageInfo.js';
import { docxWithPictures, emfStub, jpegOf, picPara, picTable, pdfWithPictures, pngOf, wp } from './imageFixtures.js';

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const A = pngOf(40, 30, [200, 30, 30]); const B = jpegOf(64, 48); const C = pngOf(20, 10, [30, 30, 200]);
const media = [{ name: 'a.png', bytes: A }, { name: 'b.jpeg', bytes: B }, { name: 'c.png', bytes: C }];
const body = [
  wp('Intro ZQIMG0'), picPara('rIdImg0', { alt: 'First screen' }),
  wp('Step one ZQIMG1'), picPara('rIdImg1'),
  picPara('rIdImg0', { text: 'Step two ZQIMG2' }),
  picTable('rIdImg2', 'Row ZQIMG3'),
  wp('Closing ZQIMG4'),
].join('');
const doc = (): Uint8Array => docxWithPictures(body, media);
const lineOf = (md: string, token: string): number => md.split('\n').findIndex((l) => l.includes(token)) + 1;

let dir: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-images-')); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('image header reader', () => {
  it('reads type and size from the first bytes, without decoding', () => {
    expect(sniffImage(A)).toEqual({ mediaType: 'image/png', width: 40, height: 30 });
    expect(sniffImage(B)).toEqual({ mediaType: 'image/jpeg', width: 64, height: 48 });
    expect(sniffImage(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 7, 0, 9, 0, 0, 0]))).toEqual({ mediaType: 'image/gif', width: 7, height: 9 });
    const webp = new Uint8Array(30); webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 0); webp.set([99, 0, 0, 49, 0, 0], 24);
    expect(sniffImage(webp)).toEqual({ mediaType: 'image/webp', width: 100, height: 50 });
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="x"></svg>')).mediaType).toBe('image/svg+xml');
    expect(sniffImage(emfStub())).toEqual({});
    expect(sniffImage(new Uint8Array(0))).toEqual({});
  });
});

describe('Word pictures', () => {
  it('returns every picture in document order with type, size, hash, name, alt text and anchor', async () => {
    const r = await extractBytes({ name: 'proc.docx', bytes: doc() }, { images: true });
    expect(r.status).toBe('ok');
    const im = r.images!; const md = r.markdown!;
    expect(im.map((x) => x.index)).toEqual([0, 1, 2, 3]);
    expect(im.map((x) => x.mediaType)).toEqual(['image/png', 'image/jpeg', 'image/png', 'image/png']);
    expect(im.map((x) => x.sha256)).toEqual([sha(A), sha(B), sha(A), sha(C)]);
    for (const x of im) expect(sha(x.bytes)).toBe(x.sha256);
    expect(im.map((x) => [x.width, x.height])).toEqual([[40, 30], [64, 48], [40, 30], [20, 10]]);
    expect(im.map((x) => x.name)).toEqual(['a.png', 'b.jpeg', 'a.png', 'c.png']);
    expect(im[0]!.alt).toBe('First screen'); expect(im[1]!.alt).toBeUndefined();
    // the same picture twice: two entries, the same hash, ids that stay unique and stable
    expect(im[0]!.id).toBe(`img-${sha(A).slice(0, 12)}`); expect(im[2]!.id).toBe(`img-${sha(A).slice(0, 12)}-2`); expect(new Set(im.map((x) => x.id)).size).toBe(4);
    // anchors: the last text line before (or of) the picture; nextLine = the text it comes before
    const L = { intro: lineOf(md, 'ZQIMG0'), one: lineOf(md, 'ZQIMG1'), two: lineOf(md, 'ZQIMG2'), row: lineOf(md, 'ZQIMG3'), close: lineOf(md, 'ZQIMG4') };
    expect(im[0]!.anchor).toEqual({ line: L.intro, nextLine: L.one, paragraphIndex: 1 });
    expect(im[1]!.anchor).toEqual({ line: L.one, nextLine: L.two, paragraphIndex: 3 });
    expect(im[2]!.anchor).toEqual({ line: L.two, nextLine: lineOf(md, '| Step'), paragraphIndex: 4 });   // a paragraph with text AND a picture: that paragraph's line
    expect(im[3]!.anchor).toEqual({ line: L.row, nextLine: L.close, paragraphIndex: 5 });                // inside a table: the table row's own line
    expect(md.split('\n')[L.row - 1]).toContain('Row ZQIMG3');
    expect(r.warnings.join('|')).not.toMatch(/not extracted \(no OCR/);
  });

  it('gives the same text with the option on and off, and nothing new without it', async () => {
    const bytes = doc();
    const off = await extractBytes({ name: 'proc.docx', bytes }); const off2 = await extractBytes({ name: 'proc.docx', bytes }, { images: false }); const on = await extractBytes({ name: 'proc.docx', bytes }, { images: true });
    expect(on.markdown).toBe(off.markdown); expect(on.meta).toEqual(off.meta); expect(on.status).toBe(off.status); expect(on.pageStatus).toEqual(off.pageStatus);
    expect(off).not.toHaveProperty('images'); expect(off2).toEqual(off);
    expect(off.warnings.join('|')).toMatch(/3 embedded image\(s\) not extracted \(no OCR in this release\)/);
    expect(on.markdown).not.toMatch(/nxi:/);
  });

  it('places a picture inside a list item on that item\'s line', async () => {
    const li = (t: string, pic = false): string => (pic ? picPara('rIdImg0', { text: t }) : wp(t)).replace('<w:p>', '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>');
    const r = await extractBytes({ name: 'li.docx', bytes: docxWithPictures(wp('Lead ZQLEAD') + li('Item one ZQLI1') + li('Item two ZQLI2', true) + li('Item three ZQLI3') + wp('After ZQAFTER'), [media[0]!]) }, { images: true });
    expect(r.images).toHaveLength(1); const md = r.markdown!;
    expect(md.split('\n')[lineOf(md, 'ZQLI2') - 1]).toMatch(/^2\. Item two/);
    expect(r.images![0]!.anchor).toMatchObject({ line: lineOf(md, 'ZQLI2'), nextLine: lineOf(md, 'ZQAFTER'), paragraphIndex: 1 });
  });

  it('puts a picture at the start of the document on line 0 with the first text as nextLine', async () => {
    const r = await extractBytes({ name: 'p.docx', bytes: docxWithPictures(picPara('rIdImg0') + wp('Only text ZQSTART'), [media[0]!]) }, { images: true });
    expect(r.images).toHaveLength(1); expect(r.images![0]!.anchor).toEqual({ line: 0, nextLine: lineOf(r.markdown!, 'ZQSTART'), paragraphIndex: 0 });
  });

  it('skips pictures beyond maxImages and over maxImageBytes with a warning, never throws', async () => {
    const r = await extractBytes({ name: 'proc.docx', bytes: doc() }, { images: true, maxImages: 2 });
    expect(r.images!.map((x) => x.index)).toEqual([0, 1]); expect(r.warnings.join('|')).toMatch(/2 image\(s\) beyond the limit of 2 \(maxImages\)/);
    const limit = Math.max(B.length, C.length); expect(A.length).toBeGreaterThan(limit);
    const big = await extractBytes({ name: 'proc.docx', bytes: doc() }, { images: true, maxImageBytes: limit });
    expect(big.images!.map((x) => x.sha256)).toEqual([sha(B), sha(C)]); expect(big.warnings.join('|')).toMatch(/2 image\(s\) larger than \d+ bytes \(maxImageBytes\)/);
    const zero = await extractBytes({ name: 'proc.docx', bytes: doc() }, { images: true, maxImages: 0 });
    expect(zero.images).toEqual([]); expect(zero.status).toBe('ok');
  });

  it('skips a picture type a browser cannot show (EMF) and names the type and count', async () => {
    const r = await extractBytes({ name: 'e.docx', bytes: docxWithPictures(wp('Before ZQEMF') + picPara('rIdImg0') + picPara('rIdImg1') + wp('After'), [{ name: 'v.emf', bytes: emfStub() }, media[0]!]) }, { images: true });
    expect(r.images!.map((x) => x.mediaType)).toEqual(['image/png']);
    expect(r.warnings.join('|')).toMatch(/1 image\(s\) of type image\/x-emf not extracted/);
  });

  it('reports a linked (external) picture and returns no bytes for it', async () => {
    const r = await extractBytes({ name: 'l.docx', bytes: docxWithPictures(wp('Text ZQLINK') + picPara('rIdLink0', { linked: true }), [], ['file:///not/here.png']) }, { images: true });
    expect(r.images).toEqual([]); expect(r.warnings.join('|')).toMatch(/1 linked \(external\) image\(s\) are not stored in the document/);
  });

  it('counts a picture file that the body never uses', async () => {
    const r = await extractBytes({ name: 'u.docx', bytes: docxWithPictures(wp('Text') + picPara('rIdImg0'), media) }, { images: true });
    expect(r.images).toHaveLength(1); expect(r.warnings.join('|')).toMatch(/2 picture file\(s\) in the package are not in the document body/);
  });

  it('drops pictures that lie beyond text cut at maxTextKB, with a warning', async () => {
    const long = Array.from({ length: 400 }, (_, i) => wp(`Paragraph number ${i} with some filler words to take space ZQL${i}`)).join('');
    const r = await extractBytes({ name: 'c.docx', bytes: docxWithPictures(wp('Head ZQHEAD') + picPara('rIdImg0') + long + picPara('rIdImg1'), media) }, { images: true, maxTextKB: 4 });
    expect(r.textTruncated).toBe(true); expect(r.images!.map((x) => x.sha256)).toEqual([sha(A)]); expect(r.warnings.join('|')).toMatch(/1 image\(s\) lie beyond the extracted text that was cut/);
  });

  it('node and browser entries agree, pictures included, and the node result is never cached', async () => {
    const bytes = doc(); const f = path.join(dir, 'proc.docx'); fs.writeFileSync(f, bytes);
    const node = await extractFile(f, { images: true }, path.join(dir, 'cache')); const web = await extractBytes({ name: 'proc.docx', bytes }, { images: true });
    expect({ ...node, file: 'proc.docx' }).toEqual(web); expect(node.cached).toBe(false);
    const again = await extractFile(f, { images: true }, path.join(dir, 'cache')); expect(again.cached).toBe(false); expect(again.images).toHaveLength(4);
    const plain = await extractFile(f, {}, path.join(dir, 'cache')); expect(plain).not.toHaveProperty('images');
  });

  it('other formats: no pictures field change for csv, an empty list for a Word file without pictures', async () => {
    const csv = await extractBytes({ name: 't.csv', bytes: new TextEncoder().encode('a,b\n1,2\n') }, { images: true });
    expect(csv.images).toEqual([]);
    const plain = await extractBytes({ name: 'n.docx', bytes: docxWithPictures(wp('No pictures here'), []) }, { images: true });
    expect(plain.images).toEqual([]);
  });
});

describe('PDF pictures', () => {
  it('extracts a picture painted on a page as PNG, with its page, first text line and box', async () => {
    const pdf = pdfWithPictures('Page text ZQPDF', [{ w: 40, h: 30, rgb: [10, 200, 10], y: 400 }, { w: 8, h: 8, rgb: [0, 0, 0], y: 300 }]);
    const r = await extractBytes({ name: 'p.pdf', bytes: pdf }, { images: true });
    if (r.status === 'unsupported') return;   // Node 20: the PDF library needs Node 22 (reported, not a failure of the image option)
    expect(r.images).toHaveLength(1);
    const im = r.images![0]!;
    expect(im.mediaType).toBe('image/png'); expect(sniffImage(im.bytes)).toEqual({ mediaType: 'image/png', width: 40, height: 30 }); expect([im.width, im.height]).toEqual([40, 30]);
    expect(im.sha256).toBe(sha(im.bytes)); expect(im.index).toBe(0);
    expect(im.anchor.page).toBe(1); expect(im.anchor.line).toBe(lineOf(r.markdown!, 'ZQPDF'));
    expect(im.anchor.bbox).toEqual([72, 400, 152, 460]);
    expect(r.warnings.join('|')).toMatch(/1 picture\(s\) smaller than 24 px on a side/);
    const off = await extractBytes({ name: 'p.pdf', bytes: pdf }); expect(off.markdown).toBe(r.markdown); expect(off).not.toHaveProperty('images');
  });

  it('applies the caps and keeps the text unchanged', async () => {
    const pdf = pdfWithPictures('Caps ZQCAP', [{ w: 30, h: 30, rgb: [1, 2, 3], y: 500 }, { w: 40, h: 40, rgb: [4, 5, 6], y: 300 }]);
    const r = await extractBytes({ name: 'q.pdf', bytes: pdf }, { images: true, maxImages: 1 });
    if (r.status === 'unsupported') return;
    expect(r.images).toHaveLength(1); expect(r.warnings.join('|')).toMatch(/1 picture\(s\) beyond the limit of 1 \(maxImages\)/);
    const none = await extractBytes({ name: 'q.pdf', bytes: pdf }, { images: true, maxImageBytes: 10 });
    expect(none.images).toEqual([]); expect(none.warnings.join('|')).toMatch(/2 picture\(s\) larger than 10 bytes/);
  });
});
