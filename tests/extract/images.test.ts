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
import { docxTestHooks } from '../../src/extract/docx.js';
import { withHeaderPictures, boxText, copyBox, drawRun, fallbackOnlyAc, inkRun, ownAc, shapeAc, textBoxRect, vmlRun } from './imageFixtures.js';
import { unzipSync, strFromU8 } from 'fflate';
import { paragraphShapes } from '../../src/extract/docxView.js';
import { catalog, digestOf } from './imageCatalog.js';
import { groupWithShapes, shapeAlternate, shapeRun, boxHolding, boxPicPara, boxPicRun, cellOf, groupOfBoxes, vmlFillRun, vmlGroupOfBoxes, docxWithPictures, emfStub, groupAlternateContent, groupPara, jpegOf, picDrawing, picPara, picTable, pdfWithPictures, pngOf, runsPara, shapeFillRun, textBoxPara, vmlPicPara, withWordRoot, wordBox, wp } from './imageFixtures.js';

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

describe('Word drawing groups', () => {
  const stripWs = (r: { images?: Array<{ group?: unknown }> }): unknown[] => (r.images ?? []).map((x) => x.group ?? null);
  it('returns the pictures of a group in order, with the group\'s anchor, id, index, count and box', async () => {
    const bytes = docxWithPictures(wp('Step ZQG1') + groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500] }, { rid: 'rIdImg2', off: [600, 250], ext: [300, 200], alt: 'Detail' }], { alt: 'Main with inset' }) + wp('After ZQG2'), media);
    const r = await extractBytes({ name: 'g.docx', bytes }, { images: true });
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(A), sha(C)]);
    const [m, d] = r.images!; const md = r.markdown!;
    expect(m!.group).toEqual({ id: 1, index: 0, count: 2, box: { x: 0, y: 0, w: 1, h: 1 } });
    expect(d!.group).toEqual({ id: 1, index: 1, count: 2, box: { x: 0.6, y: 0.5, w: 0.3, h: 0.4 } });
    expect(m!.anchor).toEqual({ line: lineOf(md, 'ZQG1'), nextLine: lineOf(md, 'ZQG2'), paragraphIndex: 1 }); expect(d!.anchor).toEqual(m!.anchor);
    expect(m!.alt).toBe('Main with inset'); expect(d!.alt).toBe('Detail');
    expect(r.warnings.join('|')).not.toMatch(/drawing group/);
    const off = await extractBytes({ name: 'g.docx', bytes }); expect(off.markdown).toBe(r.markdown); expect(off).not.toHaveProperty('images');
  });

  it('omits the box when the file has no child offsets or no group space, and counts groups in document order', async () => {
    const bytes = docxWithPictures(groupPara([{ rid: 'rIdImg0' }, { rid: 'rIdImg1', off: [1, 1], ext: [2, 2] }]) + wp('Mid ZQM') + groupPara([{ rid: 'rIdImg2', off: [0, 0], ext: [10, 10] }], { noSpace: true }) + groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [500, 250] }]), media);
    const r = await extractBytes({ name: 'g2.docx', bytes }, { images: true });
    expect(stripWs(r)).toEqual([{ id: 1, index: 0, count: 2 }, { id: 1, index: 1, count: 2, box: { x: 0.001, y: 0.002, w: 0.002, h: 0.004 } }, { id: 2, index: 0, count: 1 }, { id: 3, index: 0, count: 1, box: { x: 0, y: 0, w: 0.5, h: 0.5 } }]);
  });

  it('keeps order and anchors with ordinary inline pictures around a group', async () => {
    const bytes = docxWithPictures(wp('One ZQO1') + picPara('rIdImg1') + wp('Two ZQO2') + groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500] }, { rid: 'rIdImg2', off: [0, 0], ext: [100, 100] }]) + picPara('rIdImg1', { text: 'Three ZQO3' }) + wp('End ZQO4'), media);
    const r = await extractBytes({ name: 'g3.docx', bytes }, { images: true }); const md = r.markdown!;
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(B), sha(A), sha(C), sha(B)]); expect(r.images!.map((x) => x.index)).toEqual([0, 1, 2, 3]);
    expect(stripWs(r).map((g) => (g ? (g as { id: number }).id : null))).toEqual([null, 1, 1, null]);
    expect(r.images!.map((x) => x.anchor)).toEqual([
      { line: lineOf(md, 'ZQO1'), nextLine: lineOf(md, 'ZQO2'), paragraphIndex: 1 },
      { line: lineOf(md, 'ZQO2'), nextLine: lineOf(md, 'ZQO3'), paragraphIndex: 3 }, { line: lineOf(md, 'ZQO2'), nextLine: lineOf(md, 'ZQO3'), paragraphIndex: 3 },
      { line: lineOf(md, 'ZQO3'), nextLine: lineOf(md, 'ZQO4'), paragraphIndex: 4 }]);
    const off = await extractBytes({ name: 'g3.docx', bytes }); expect(off.markdown).toBe(r.markdown);
  });

  it('returns a group written as AlternateContent (Choice + VML Fallback) once, not twice, and keeps text boxes of the Fallback', async () => {
    const pics = [{ rid: 'rIdImg0', off: [0, 0] as [number, number], ext: [1000, 500] as [number, number] }, { rid: 'rIdImg2', off: [500, 0] as [number, number], ext: [500, 250] as [number, number] }];
    const bytes = docxWithPictures(wp('Lead ZQAC1') + groupAlternateContent(pics, { fallbackText: 'Box text ZQBOX' }) + wp('Tail ZQAC2'), media);
    const r = await extractBytes({ name: 'ac.docx', bytes }, { images: true });
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(A), sha(C)]);
    expect(stripWs(r)).toEqual([{ id: 1, index: 0, count: 2, box: { x: 0, y: 0, w: 1, h: 1 } }, { id: 1, index: 1, count: 2, box: { x: 0.5, y: 0, w: 0.5, h: 0.5 } }]);
    expect(r.images![0]!.anchor.line).toBe(lineOf(r.markdown!, 'ZQAC1')); expect(r.images![1]!.anchor).toEqual(r.images![0]!.anchor);
    expect(r.markdown).toContain('ZQBOX');
    const off = await extractBytes({ name: 'ac.docx', bytes }); expect(off.markdown).toBe(r.markdown);
  });

  it('warns when a group\'s pictures cannot be returned (unsupported type), and when only some can', async () => {
    const bytes = docxWithPictures(wp('Text ZQU') + groupPara([{ rid: 'rIdImg0' }, { rid: 'rIdImg1' }]) + groupPara([{ rid: 'rIdImg2' }, { rid: 'rIdImg0' }]), [{ name: 'v.emf', bytes: emfStub() }, { name: 'w.emf', bytes: emfStub() }, media[0]!, media[2]!]);
    // group 1: two EMF; group 2: rIdImg2 = a.png, rIdImg0 = EMF
    const r = await extractBytes({ name: 'gu.docx', bytes }, { images: true });
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(A)]);
    expect(r.images![0]!.group).toEqual({ id: 2, index: 0, count: 2 });
    expect(r.warnings.join('|')).toMatch(/3 image\(s\) of type image\/x-emf not extracted/);
    expect(r.warnings.join('|')).toMatch(/2 picture\(s\) inside a drawing group not extracted/);
  });

  it('reads a group whose pictures use the group namespace element (wpg:pic) and pictures of a group inside the group', async () => {
    const asWpg = (xml: string): string => xml.replace(/<(\/?)pic:(pic|nvPicPr|cNvPr|cNvPicPr|blipFill|spPr)(?=[\s\/>])/g, '<$1wpg:$2').replace(/ xmlns:pic="[^"]*"/g, '');
    const a = await extractBytes({ name: 'g.docx', bytes: docxWithPictures(wp('Step ZQW1') + asWpg(groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [500, 500] }, { rid: 'rIdImg2', off: [500, 250], ext: [400, 250] }])) + wp('After ZQW2'), media) }, { images: true });
    expect(a.images!.map((x) => x.group)).toEqual([{ id: 1, index: 0, count: 2, box: { x: 0, y: 0, w: 0.5, h: 1 } }, { id: 1, index: 1, count: 2, box: { x: 0.5, y: 0.5, w: 0.4, h: 0.5 } }]);
    expect(a.warnings.join('|')).not.toMatch(/drawing group/);
    const nested = groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500] }]).replace('</wpg:wgp>', '<wpg:grpSp><wpg:cNvGrpSpPr/><wpg:grpSpPr/>' + /<pic:pic[\s\S]*?<\/pic:pic>/.exec(groupPara([{ rid: 'rIdImg2', off: [0, 0], ext: [10, 10] }]))![0] + '</wpg:grpSp></wpg:wgp>');
    const b = await extractBytes({ name: 'n.docx', bytes: docxWithPictures(wp('Step ZQN1') + nested, media) }, { images: true });
    expect(b.images!.map((x) => x.group)).toEqual([{ id: 1, index: 0, count: 2, box: { x: 0, y: 0, w: 1, h: 1 } }, { id: 1, index: 1, count: 2 }]);
  });
  it('says so when a group references pictures but none of its elements is one this reader knows', async () => {
    const odd = groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [10, 10] }, { rid: 'rIdImg2', off: [0, 0], ext: [10, 10] }]).replace(/<(\/?)pic:pic(?=[\s\/>])/g, '<$1wps:strange');
    const r = await extractBytes({ name: 'o.docx', bytes: docxWithPictures(wp('Text ZQX') + odd, media) }, { images: true });
    expect(r.images).toEqual([]);
    expect(r.warnings.join('|')).toMatch(/2 picture\(s\) in a drawing group could not be read/);
  });
  it('adds no group field to ordinary pictures', async () => {
    const r = await extractBytes({ name: 'proc.docx', bytes: doc() }, { images: true });
    for (const x of r.images!) expect(x).not.toHaveProperty('group');
  });
});

describe('Word pictures in text boxes, picture-filled shapes and VML', () => {
  const warns = (r: { warnings: string[] }): string => r.warnings.join('|');
  const stripWs = (r: { images?: Array<{ group?: unknown }> }): unknown[] => (r.images ?? []).map((x) => x.group ?? null);
  const onOff = async (name: string, bytes: Uint8Array) => { const on = await extractBytes({ name, bytes }, { images: true }); const off = await extractBytes({ name, bytes }); expect(off.markdown).toBe(on.markdown); expect(off).not.toHaveProperty('images'); return on; };

  it('returns a picture inside a text box once (Choice + drawing Fallback), flagged, anchored to the host paragraph, with the text unchanged', async () => {
    const r = await onOff('tb.docx', docxWithPictures(wp('Lead ZQT1') + textBoxPara({ text: 'Box ZQT2', pics: [{ rid: 'rIdImg0', alt: 'In the box' }] }) + wp('Tail ZQT3'), media));
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(A)]);
    expect(r.images![0]).toMatchObject({ inTextBox: true, alt: 'In the box', anchor: { line: lineOf(r.markdown!, 'ZQT1'), nextLine: lineOf(r.markdown!, 'ZQT2') } });
    expect(r.images![0]).not.toHaveProperty('shapeFill'); expect(r.images![0]).not.toHaveProperty('group');
    expect(r.markdown).toContain('Text box: Box ZQT2');
    expect(warns(r)).toMatch(/^2 picture file\(s\) in the package are not in the document body/);   // b and c are unused; a is not counted
  });

  it('returns it once whatever the Fallback holds: VML picture, text only, nothing, or a text box with no Choice', async () => {
    for (const fallback of ['vml', 'text', 'none', 'fallbackOnly'] as const) {
      const r = await onOff('tbf.docx', docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box ZQF', pics: [{ rid: 'rIdImg2' }], fallback }) + wp('Tail'), media));
      expect(r.images!.map((x) => [x.sha256, x.inTextBox]), fallback).toEqual([[sha(C), true]]);
    }
  });

  it('puts a text box picture after the pictures before the text box in its paragraph and before those after it', async () => {
    const run = (rid: string): string => picPara(rid).slice('<w:p>'.length, -'</w:p>'.length);
    const para = textBoxPara({ text: 'Box ZQO', pics: [{ rid: 'rIdImg1' }] }, { lead: '<w:r><w:t xml:space="preserve">Host ZQO1 </w:t></w:r>' + run('rIdImg0'), tail: run('rIdImg2') });
    const r = await onOff('order.docx', docxWithPictures(wp('Before ZQO0') + para + wp('After ZQO2'), media));
    expect(r.images!.map((x) => [x.sha256, x.inTextBox === true])).toEqual([[sha(A), false], [sha(B), true], [sha(C), false]]);
    for (const x of r.images!) expect(x.anchor).toEqual(r.images![0]!.anchor);
    expect(r.images![0]!.anchor.line).toBe(lineOf(r.markdown!, 'ZQO1'));
    expect(warns(r)).not.toMatch(/not in the document body/);
  });

  it('returns two pictures of one text box and a picture of an anchored drawing in the box', async () => {
    const r = await onOff('two.docx', docxWithPictures(wp('Lead ZQ2A') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdImg0' }, { rid: 'rIdImg2', anchor: true }] }) + wp('Tail'), media));
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(A), sha(C)]); expect(r.images!.every((x) => x.inTextBox)).toBe(true);
  });

  it('returns a picture-filled shape as a picture: shapeFill, alt from the drawing, once (with or without AlternateContent)', async () => {
    const host = (run: string): string => `<w:p><w:r><w:t xml:space="preserve">Host ZQS1</w:t></w:r>${run}</w:p>`;
    const a = await onOff('s.docx', docxWithPictures(wp('Lead') + host(shapeFillRun('rIdImg0', { alt: 'Frame picture' })) + wp('Tail'), media));
    expect(a.images!.map((x) => [x.sha256, x.shapeFill, x.alt])).toEqual([[sha(A), true, 'Frame picture']]);
    expect(a.images![0]).not.toHaveProperty('inTextBox'); expect(a.images![0]!.anchor.line).toBe(lineOf(a.markdown!, 'ZQS1'));
    const b = await onOff('sb.docx', docxWithPictures(wp('Lead') + host(shapeFillRun('rIdImg2', { title: 'Titled', bare: true, text: 'Label ZQS2' })) + wp('Tail'), media));
    expect(b.images!.map((x) => [x.sha256, x.shapeFill, x.alt])).toEqual([[sha(C), true, 'Titled']]); expect(b.markdown).toContain('Text box: Label ZQS2');
  });

  it('gives a picture-filled shape inside a drawing group the group fields, and reads a wpg:pic that wraps a pic:pic', async () => {
    const pics = [{ rid: 'rIdImg0', off: [0, 0] as [number, number], ext: [1000, 500] as [number, number] }, { rid: 'rIdImg2', off: [500, 0] as [number, number], ext: [500, 250] as [number, number], shape: true, alt: 'Inset' }];
    const g = await onOff('gs.docx', docxWithPictures(wp('Lead ZQG') + groupPara(pics) + wp('Tail'), media));
    expect(g.images!.map((x) => [x.sha256, x.shapeFill === true, x.alt ?? ''])).toEqual([[sha(A), false, ''], [sha(C), true, 'Inset']]);
    expect(stripWs(g)).toEqual([{ id: 1, index: 0, count: 2, box: { x: 0, y: 0, w: 1, h: 1 } }, { id: 1, index: 1, count: 2, box: { x: 0.5, y: 0, w: 0.5, h: 0.5 } }]);
    expect(warns(g)).not.toMatch(/drawing group/);
    const w = await onOff('gw.docx', docxWithPictures(wp('Lead ZQW') + groupPara([{ ...pics[0]!, wrapped: true }, { ...pics[1]!, shape: false, wrapped: true }]) + wp('Tail'), media));
    expect(w.images!.map((x) => x.sha256)).toEqual([sha(A), sha(C)]);
    expect(stripWs(w)[1]).toEqual({ id: 1, index: 1, count: 2, box: { x: 0.5, y: 0, w: 0.5, h: 0.5 } });
  });

  it('a reference to a part that is not in the file does not fail the file: the other pictures come back, one warning says so', async () => {
    const bytes = docxWithPictures(wp('Lead ZQD') + picPara('rIdImg0') + picPara('rIdMissing') + vmlPicPara('rIdMissing2') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdMissing3' }, { rid: 'rIdImg2' }] }) + wp('Tail'), media);
    const r = await extractBytes({ name: 'd.docx', bytes }, { images: true });
    expect(r.status).toBe('ok'); expect(r.images!.map((x) => x.sha256)).toEqual([sha(A), sha(C)]);
    expect(warns(r)).toMatch(/3 picture reference\(s\) point at a part that is not in the file/);
  });

  it('returns a VML picture (w:pict > v:shape > v:imagedata) once, in its paragraph, with its title as alt text', async () => {
    const r = await onOff('v.docx', docxWithPictures(wp('Lead') + vmlPicPara('rIdImg1', { text: 'Host ZQV1', title: 'Old style' }) + wp('Tail ZQV2'), media));
    expect(r.images!.map((x) => [x.sha256, x.alt])).toEqual([[sha(B), 'Old style']]);
    expect(r.images![0]).not.toHaveProperty('inTextBox'); expect(r.images![0]!.anchor.line).toBe(lineOf(r.markdown!, 'ZQV1'));
  });

  it('returns a plain picture written as AlternateContent (drawing Choice, VML Fallback) once', async () => {
    const ac = `<w:p><w:r><w:t>Host ZQAC</w:t></w:r><w:r><mc:AlternateContent><mc:Choice Requires="wps">${picDrawing('rIdImg2', { anchor: true })}</mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata r:id="rIdImg2"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
    const r = await onOff('ac.docx', docxWithPictures(wp('Lead') + ac + wp('Tail'), media));
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(C)]);
  });

  it('counts the picture files of each case in the general warning only when no body element uses them', async () => {
    // a is used by a text box, c by a shape, b by nothing: only b is "not in the body"
    const bytes = docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdImg0' }] }) + `<w:p>${shapeFillRun('rIdImg2')}</w:p>`, media);
    const r = await extractBytes({ name: 'cnt.docx', bytes }, { images: true });
    expect(r.images).toHaveLength(2); expect(warns(r)).toMatch(/1 picture file\(s\) in the package are not in the document body/);
    // a picture the body uses but this reader does not follow is named by its own warning, not by the general one
    const odd = `<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="x"/><a:graphic><a:graphicData uri="urn:odd"><odd:thing><a:blip r:embed="rIdImg1"/></odd:thing></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    const o = await extractBytes({ name: 'odd.docx', bytes: docxWithPictures(wp('Lead') + odd, media) }, { images: true });
    expect(warns(o)).toMatch(/1 picture\(s\) in the document body are in a place this reader does not follow/);
    expect(warns(o)).toMatch(/^.*2 picture file\(s\) in the package are not in the document body/);
  });

  it('a text box or shape picture of an unsupported type lands in the type warning, not in "not in the document body"', async () => {
    const m = [{ name: 'v.emf', bytes: emfStub() }, { name: 'w.emf', bytes: emfStub() }];
    const r = await extractBytes({ name: 'emf.docx', bytes: docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdImg0' }] }) + `<w:p>${shapeFillRun('rIdImg1')}</w:p>`, m) }, { images: true });
    expect(r.images).toEqual([]); expect(warns(r)).toMatch(/2 image\(s\) of type image\/x-emf not extracted/); expect(warns(r)).not.toMatch(/not in the document body/);
  });

  it('pictures of ordinary documents and text-only boxes get none of the new fields', async () => {
    const r = await extractBytes({ name: 'proc.docx', bytes: doc() }, { images: true });
    for (const x of r.images!) { expect(x).not.toHaveProperty('inTextBox'); expect(x).not.toHaveProperty('shapeFill'); }
    const t = await extractBytes({ name: 'tt.docx', bytes: docxWithPictures(wp('Lead') + textBoxPara({ text: 'Only text ZQTT' }), media) }, { images: true });
    expect(t.images).toEqual([]);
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

/** The pictures (media parts, by hash) the plain conversion returns: the way version 0.2.6 read a file, without the shape reader. */
async function plainShas(name: string, bytes: Uint8Array): Promise<string[]> {
  docxTestHooks.plainOnly = true;
  try { return ((await extractBytes({ name, bytes }, { images: true })).images ?? []).map((x) => x.sha256); } finally { docxTestHooks.plainOnly = false; }
}
const distinct = (a: string[]): string[] => [...new Set(a)];

describe('Word text boxes as Word writes them (a file whose root does not declare the DrawingML prefix)', () => {
  const D = pngOf(16, 16, [10, 200, 10]);
  const m4 = [...media, { name: 'd.png', bytes: D }];
  const warns = (r: { warnings: string[] }): string => r.warnings.join('|');
  const pack = (body: string, root = true): Uint8Array => { const b = docxWithPictures(body, m4); return root ? withWordRoot(b) : b; };
  const run = async (name: string, bytes: Uint8Array) => { const r = await extractBytes({ name, bytes }, { images: true }); const off = await extractBytes({ name, bytes }); expect(off.markdown).toBe(r.markdown); return r; };
  const cases: Array<[string, string, string[]]> = [
    ['a. anchor, drawing Fallback', runsPara(wordBox({ inner: [boxPicRun('rIdImg0')] })), [sha(A)]],
    ['a2. inline, v:rect Fallback', runsPara(wordBox({ inner: [boxPicRun('rIdImg0')], wrap: 'inline', vmlShape: 'v:rect' })), [sha(A)]],
    ['b. Fallback picture is v:imagedata', runsPara(wordBox({ inner: [boxPicRun('rIdImg1')], fallback: 'vml' })), [sha(B)]],
    ['c. nested AlternateContent in the box', runsPara(wordBox({ inner: [boxPicRun('rIdImg2', 'nested')], fallback: 'vml' })), [sha(C)]],
    ['d. the shape\'s own fill and text', runsPara(wordBox({ inner: [], text: 'Fill ZQD', fillRid: 'rIdImg3', fallback: 'text' })), [sha(D)]],
    ['e1. wpg group holding a text box', runsPara(wordBox({ inner: [boxPicRun('rIdImg0')], requires: 'wpg' })), [sha(A)]],
    ['e2. wpc canvas holding a text box', runsPara(wordBox({ inner: [boxPicRun('rIdImg1')], requires: 'wpc' })), [sha(B)]],
    ['f. own namespaces, single quotes, a media used twice', runsPara(wordBox({ inner: [boxPicRun('rIdImg0')], ownNs: true, singleQuotes: true })) + picPara('rIdImg0'), [sha(A), sha(A)]],
    ['g1. two boxes in one paragraph', runsPara(wordBox({ inner: [boxPicRun('rIdImg0')], text: 'One' }), wordBox({ inner: [boxPicRun('rIdImg1')], text: 'Two' })), [sha(A), sha(B)]],
    ['g2. a box in a table cell', cellOf(runsPara(wordBox({ inner: [boxPicRun('rIdImg2')] }))), [sha(C)]],
  ];
  for (const [label, body, want] of cases) {
    it(`${label}: every picture comes back, flagged as in a text box`, async () => {
      const bytes = pack(wp('Lead ZQW') + body + wp('Tail ZQW'));
      const r = await run('w.docx', bytes);
      const boxed = r.images!.filter((x) => x.inTextBox === true || x.shapeFill === true);
      expect(r.images!.map((x) => x.sha256).sort()).toEqual([...want].sort());
      expect(boxed.length).toBeGreaterThan(0);
      // never fewer than the plain reading, whatever the structure
      const plain = await plainShas('w.docx', bytes); expect(distinct(r.images!.map((x) => x.sha256))).toEqual(expect.arrayContaining(distinct(plain)));
      expect(warns(r)).not.toMatch(/read the plain way/);
      if (label.startsWith('d.')) expect(r.images![0]).toMatchObject({ shapeFill: true });
      else if (!label.startsWith('f.')) expect(r.images!.every((x) => x.inTextBox === true)).toBe(true);
    });
  }

  it('a box inside a drawing group keeps the group fields as well as the text box flag', async () => {
    const r = await run('g.docx', pack(wp('Lead') + runsPara(wordBox({ inner: [boxPicRun('rIdImg0')], requires: 'wpg' })) + wp('Tail')));
    expect(r.images).toHaveLength(1); expect(r.images![0]!.inTextBox).toBe(true); expect(r.images![0]!.group).toMatchObject({ count: 1 });
  });

  it('the guard: when the shape reader\'s pictures cannot be read (written as 0.2.7 wrote them, the DrawingML prefix undeclared), the plain reading fills in and a warning says so', async () => {
    const bytes = pack(wp('Lead') + runsPara(wordBox({ inner: [boxPicRun('rIdImg0')] })) + runsPara(wordBox({ inner: [boxPicRun('rIdImg1')], fallback: 'vml' })) + wp('Tail'));
    const plain = await plainShas('guard.docx', bytes); expect(plain.length).toBeGreaterThan(0);
    docxTestHooks.undeclaredNs = true;
    try {
      const r = await run('guard.docx', bytes);
      expect(distinct(r.images!.map((x) => x.sha256))).toEqual(expect.arrayContaining(distinct(plain)));
      expect(r.images!.length).toBeGreaterThan(0); expect(warns(r)).toMatch(/\d+ picture\(s\) were read the plain way because the shape reader missed them/);
    } finally { docxTestHooks.undeclaredNs = false; }
  });

  it('leaves a Fallback copy alone when nothing replaced it (a picture the box does not hold is not removed)', async () => {
    // the Choice box holds picture A; the Fallback holds a drawing with a DIFFERENT picture B that the converter reads and the shape reader never emitted: it must stay
    const fb = `<mc:Fallback>${picDrawing('rIdImg1')}</mc:Fallback>`;
    const body = wordBox({ inner: [boxPicRun('rIdImg0')], fallback: 'none' }).replace('</mc:AlternateContent>', fb + '</mc:AlternateContent>');
    const r = await run('keep.docx', pack(wp('Lead') + runsPara(body) + wp('Tail')));
    expect(r.images!.map((x) => x.sha256).sort()).toEqual([sha(A), sha(B)].sort());
  });

  it('property: for every picture document of these tests the result holds every media part the plain reading returns', async () => {
    const f = (b: string): Uint8Array => docxWithPictures(b, m4);
    const docs: Array<[string, Uint8Array]> = [
      ['ordinary', doc()],
      ['group', docxWithPictures(wp('Lead') + groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500] }, { rid: 'rIdImg2', off: [500, 0], ext: [500, 250] }]) + wp('Tail'), media)],
      ['group ac', docxWithPictures(wp('Lead') + groupAlternateContent([{ rid: 'rIdImg0' }, { rid: 'rIdImg1' }], { fallbackText: 'T' }) + wp('Tail'), media)],
      ['legacy box', docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdImg0' }, { rid: 'rIdImg2' }] }) + wp('Tail'), media)],
      ['legacy box vml', docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdImg1' }], fallback: 'vml' }) + wp('Tail'), media)],
      ['shape', docxWithPictures(wp('Lead') + `<w:p>${shapeFillRun('rIdImg0')}</w:p>` + wp('Tail'), media)],
      ['vml', docxWithPictures(wp('Lead') + vmlPicPara('rIdImg1') + wp('Tail'), media)],
      ['plain ac', docxWithPictures(`<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps">${picDrawing('rIdImg2', { anchor: true })}</mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata r:id="rIdImg2"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`, media)],
      ...cases.flatMap(([l, b]): Array<[string, Uint8Array]> => [[l, f(b)], [l + ' (word root)', withWordRoot(f(b))]]),
    ];
    for (const [label, bytes] of docs) {
      const r = await extractBytes({ name: 'p.docx', bytes }, { images: true });
      const plain = await plainShas('p.docx', bytes);
      expect(distinct(r.images!.map((x) => x.sha256)), label).toEqual(expect.arrayContaining(distinct(plain)));
    }
  });
});

describe('nothing asked: today\'s output, byte for byte', () => {
  // imageCatalog.hashes.json holds the digest of what the reader returned for every fixture of imageCatalog.ts (text only, and with `images: true`) BEFORE `imageDetail` and `dedupeTextBoxes` existed
  const pinned = JSON.parse(fs.readFileSync(new URL('./imageCatalog.hashes.json', import.meta.url), 'utf8')) as Record<string, { text: string; images: string }>;
  it('the catalog is the one that was pinned', () => { expect(catalog().map(([l]) => l)).toEqual(Object.keys(pinned)); });
  for (const [label, name, bytes] of catalog()) {
    it(`${label}: the result without the new options is unchanged`, async () => {
      expect(await digestOf(name, bytes, {})).toBe(pinned[label]!.text);
      expect(await digestOf(name, bytes, { images: true })).toBe(pinned[label]!.images);
    });
  }
});

describe('Pictures inside text boxes: every container Word writes', () => {
  const D = pngOf(16, 16, [10, 200, 10]); const m4 = [...media, { name: 'd.png', bytes: D }];
  const warns = (r: { warnings: string[] }): string => r.warnings.join('|');
  const pack = (body: string, root: boolean): Uint8Array => { const b = docxWithPictures(wp('Lead ZQK') + body + wp('Tail ZQK'), m4); return root ? withWordRoot(b) : b; };
  const hold = (...rids: string[]): string => rids.map(boxPicPara).join('');
  const cases: Array<[string, string, string[], string]> = [
    // label, body, the pictures that must come back (in order), the flags every returned picture carries ('t' text box, 's' picture fill)
    ['a text box (DrawingML Choice + VML Fallback)', runsPara(boxHolding(hold('rIdImg0'))), [sha(A)], 't'],
    ['two paragraphs of one text box', runsPara(boxHolding(hold('rIdImg0', 'rIdImg1'))), [sha(A), sha(B)], 't'],
    ['a text box holding a table of pictures', runsPara(boxHolding(`<w:tbl><w:tblPr/><w:tr><w:tc>${boxPicPara('rIdImg0')}</w:tc><w:tc>${boxPicPara('rIdImg2')}</w:tc></w:tr></w:tbl>`)), [sha(A), sha(C)], 't'],
    ['a text box that holds only the picture (no words)', runsPara(boxHolding(hold('rIdImg2'))), [sha(C)], 't'],
    ['a text box in a content control (w:sdt)', `<w:sdt><w:sdtContent>${runsPara(boxHolding(hold('rIdImg0')))}</w:sdtContent></w:sdt>`, [sha(A)], 't'],
    ['a text box in tracked insertions (w:ins)', `<w:p><w:ins w:id="1" w:author="a">${boxHolding(hold('rIdImg0'))}</w:ins></w:p>`, [sha(A)], 't'],
    ['a text box in a table cell', cellOf(runsPara(boxHolding(hold('rIdImg1')))), [sha(B)], 't'],
    ['a VML group (v:group) of text boxes, the only form', runsPara(vmlGroupOfBoxes(['rIdImg0', 'rIdImg1'])), [sha(A), sha(B)], 't'],
    ['a drawing group (wpg:wgp) of three text boxes, with the VML group as Fallback', runsPara(groupOfBoxes(['rIdImg0', 'rIdImg1', 'rIdImg2'])), [sha(A), sha(B), sha(C)], 't'],
    ['a canvas (wpc:wpc) of three text boxes, with the VML group as Fallback', runsPara(groupOfBoxes(['rIdImg0', 'rIdImg1', 'rIdImg2'], { kind: 'canvas' })), [sha(A), sha(B), sha(C)], 't'],
    ['a VML shape filled with a picture (v:fill type=frame), with a label', `<w:p>${vmlFillRun('rIdImg0', { text: 'Label ZQK1', title: 'Backdrop' })}</w:p>`, [sha(A)], 's'],
    ['a VML rectangle filled with a tiled picture', `<w:p>${vmlFillRun('rIdImg1', { type: 'tile', shape: 'v:rect' })}</w:p>`, [sha(B)], 's'],
  ];
  for (const root of [false, true]) for (const [label, body, want, flag] of cases) {
    it(`${label}${root ? ' (a file whose root does not declare the DrawingML prefix)' : ''}: each picture comes back once, in order, anchored to the host paragraph, text unchanged`, async () => {
      const bytes = pack(body, root);
      const on = await extractBytes({ name: 'k.docx', bytes }, { images: true }); const off = await extractBytes({ name: 'k.docx', bytes });
      expect(off.markdown).toBe(on.markdown); expect(off).not.toHaveProperty('images');
      expect(on.images!.map((x) => x.sha256), label).toEqual(want);
      for (const x of on.images!) { if (flag === 't') expect(x.inTextBox).toBe(true); else expect(x.shapeFill).toBe(true); expect(x.anchor.line).toBeGreaterThan(0); }
      expect(new Set(on.images!.map((x) => `${x.anchor.line}:${x.anchor.nextLine}`)).size).toBe(1);   // they all sit at the paragraph that holds the container
      expect(warns(on)).not.toMatch(/read the plain way/);
      const plain = await plainShas('k.docx', bytes); expect(distinct(on.images!.map((x) => x.sha256))).toEqual(expect.arrayContaining(distinct(plain)));
    });
  }
  it('a group of text boxes that also holds a picture of its own returns all of them with the group fields', async () => {
    const own = `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="5" name="m"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg2"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000" cy="1000"/></a:xfrm></pic:spPr></pic:pic>`;
    const r = await extractBytes({ name: 'g.docx', bytes: pack(runsPara(groupOfBoxes(['rIdImg0', 'rIdImg1'], { extra: own })), true) }, { images: true });
    expect(r.images!.map((x) => [x.sha256, x.inTextBox === true, x.group?.count])).toEqual([[sha(A), true, 3], [sha(B), true, 3], [sha(C), false, 3]]);
  });
  it('a VML fill whose part is not in the file is dropped with the others (one warning), a fill that is not a picture is left alone', async () => {
    const body = `<w:p>${vmlFillRun('rIdNowhere', { text: 'Gone' })}${vmlFillRun('rIdImg0')}${vmlFillRun('rIdImg1', { type: 'solid' })}</w:p>`;
    const r = await extractBytes({ name: 'f.docx', bytes: pack(body, false) }, { images: true });
    expect(r.status).toBe('ok'); expect(r.images!.map((x) => x.sha256)).toEqual([sha(A)]); expect(warns(r)).toMatch(/1 picture reference\(s\) point at a part that is not in the file/);
  });
  it('a text box inside a text box returns its picture once', async () => {
    const inner = boxHolding(hold('rIdImg2'));
    const r = await extractBytes({ name: 'n.docx', bytes: pack(runsPara(boxHolding(`<w:p>${inner}</w:p>`)), false) }, { images: true });
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(C)]);
  });
});

describe('Word pictures as data: crop, placed size, wrap and drawn shapes (option imageDetail)', () => {
  const warns = (r: { warnings: string[] }): string => r.warnings.join('|');
  const detail = (name: string, bytes: Uint8Array) => extractBytes({ name, bytes }, { images: true, imageDetail: true });
  const plain = (name: string, bytes: Uint8Array) => extractBytes({ name, bytes }, { images: true });
  const EX: [number, number] = [3600000, 1800000];   // 100 x 50 mm
  const inlineBody = (o: Parameters<typeof picDrawing>[1]): string => `<w:p><w:r><w:t>Host ZQV</w:t></w:r><w:r>${picDrawing('rIdImg0', o)}</w:r></w:p>`;
  const VIEW_KEYS = ['crop', 'placed', 'wrap', 'drawnShapes'];

  it('crop: the fractions of the stored picture cut from each side (a:srcRect is in 1/1000 of a percent), rounded to 4 places; no crop when there is no srcRect or it is empty', async () => {
    const r = await detail('c.docx', docxWithPictures(wp('Lead') + inlineBody({ srcRect: 'l="10000" t="5000" r="20000"' }) + inlineBody({ srcRect: 'l="33333" b="12345"' }) + inlineBody({}) + inlineBody({ srcRect: '' }) + inlineBody({ srcRect: 'l="0" t="0"' }) + wp('Tail'), media));
    expect(r.images!.map((x) => x.crop ?? null)).toEqual([{ l: 0.1, t: 0.05, r: 0.2, b: 0 }, { l: 0.3333, t: 0, r: 0, b: 0.1235 }, null, null, null]);
    expect(warns(r)).not.toMatch(/crop/);
  });
  it('crop: an anchored picture, a text box picture, a picture-filled shape and the members of a drawing group', async () => {
    const box = textBoxPara({ text: 'Box ZQC', pics: [{ rid: 'rIdImg0', srcRect: 'l="2500" r="2500"' }] });
    const fill = `<w:p>${shapeFillRun('rIdImg1', { bare: true, srcRect: 't="40000"' })}</w:p>`;
    const grp = groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500], srcRect: 'l="10000"' }, { rid: 'rIdImg2', off: [500, 0], ext: [500, 250], srcRect: 'r="25000" b="25000"' }, { rid: 'rIdImg1', off: [0, 0], ext: [100, 100], shape: true, srcRect: 'l="1000"' }]);
    const r = await detail('c2.docx', docxWithPictures(wp('Lead') + `<w:p><w:r>${picDrawing('rIdImg2', { anchor: true, srcRect: 'l="50000"' })}</w:r></w:p>` + box + fill + grp + wp('Tail'), media));
    expect(r.images!.map((x) => [x.inTextBox === true ? 'box' : x.shapeFill === true && !x.group ? 'fill' : x.group ? 'group' : 'plain', x.crop])).toEqual([
      ['plain', { l: 0.5, t: 0, r: 0, b: 0 }], ['box', { l: 0.025, t: 0, r: 0.025, b: 0 }], ['fill', { l: 0, t: 0.4, r: 0, b: 0 }],
      ['group', { l: 0.1, t: 0, r: 0, b: 0 }], ['group', { l: 0, t: 0, r: 0.25, b: 0.25 }], ['group', { l: 0.01, t: 0, r: 0, b: 0 }]]);
  });
  it('crop: a negative value (padding) is read as 0 on that side and warned; a crop that leaves nothing is ignored and warned', async () => {
    const r = await detail('n.docx', docxWithPictures(wp('Lead') + inlineBody({ srcRect: 'l="-10000" t="5000"' }) + inlineBody({ srcRect: 'l="-1000" t="-2000" r="-3000" b="-4000"' }) + inlineBody({ srcRect: 'l="60000" r="50000"' }) + inlineBody({ srcRect: 't="100000"' }) + wp('Tail'), media));
    expect(r.images!.map((x) => x.crop ?? null)).toEqual([{ l: 0, t: 0.05, r: 0, b: 0 }, null, null, null]);
    const lines = r.warnings.filter((w) => /negative crop value/.test(w));   // one line per picture (the second has four negative sides), each naming its picture
    expect(lines).toEqual(['picture 1 (a.png): a negative crop value (padding around the picture in Word) is read as no crop on that side', 'picture 2 (a.png): a negative crop value (padding around the picture in Word) is read as no crop on that side']);
    expect(r.warnings.filter((w) => /leaves nothing/.test(w))).toEqual(['picture 3 (a.png): its crop leaves nothing of the picture, the crop is ignored', 'picture 4 (a.png): its crop leaves nothing of the picture, the crop is ignored']);
  });
  it('placed: the size in millimetres (36,000 EMU to the millimetre), rounded to 0.1; wrap: inline or float; absent when unknown', async () => {
    const r = await detail('p.docx', docxWithPictures(wp('Lead') + inlineBody({ extent: EX }) + inlineBody({ extent: [1000000, 500000], anchor: true }) + inlineBody({ extent: [100, 100] }) + wp('Tail'), media));
    expect(r.images!.map((x) => [x.placed ?? null, x.wrap])).toEqual([[{ wMm: 100, hMm: 50 }, 'inline'], [{ wMm: 27.8, hMm: 13.9 }, 'float'], [null, 'inline']]);   // 100 EMU is no size
    const none = await detail('p2.docx', docxWithPictures(wp('Lead') + vmlPicPara('rIdImg0') + wp('Tail'), media));
    for (const k of VIEW_KEYS) expect(none.images![0]).not.toHaveProperty(k);   // a VML picture has none of them
  });
  it('placed: a picture-filled shape takes its drawing\'s size; a group member its box times the group\'s size; the group\'s wrap', async () => {
    const grp = groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500] }, { rid: 'rIdImg2', off: [500, 0], ext: [500, 250] }, { rid: 'rIdImg1' }], { extent: EX, anchor: true });
    const r = await detail('pg.docx', docxWithPictures(wp('Lead') + `<w:p>${shapeFillRun('rIdImg1', { bare: true })}</w:p>` + grp + wp('Tail'), media));
    expect(r.images!.map((x) => [x.placed ?? null, x.wrap])).toEqual([[{ wMm: 25.4, hMm: 19.1 }, 'float'], [{ wMm: 100, hMm: 50 }, 'float'], [{ wMm: 50, hMm: 25 }, 'float'], [null, 'float']]);
  });
  it('asks for nothing, gets nothing new: the same pictures, text, anchors and ids, and none of the new fields or warnings', async () => {
    const bytes = docxWithPictures(wp('Lead ZQN') + inlineBody({ srcRect: 'l="10000"', extent: EX }) + `<w:p><w:r><w:t>Arrow host</w:t></w:r>${shapeRun('arrow')}</w:p>` + wp('Tail'), media);
    const off = await plain('n.docx', bytes); const on = await detail('n.docx', bytes);
    expect(on.markdown).toBe(off.markdown);
    const strip = (r: typeof on) => r.images!.map((x) => { const { crop: _c, placed: _p, wrap: _w, drawnShapes: _d, ...rest } = x; void _c; void _p; void _w; void _d; return rest; });
    expect(strip(on)).toEqual(strip(off));
    for (const x of off.images!) for (const k of VIEW_KEYS) expect(x).not.toHaveProperty(k);
    expect(warns(off)).not.toMatch(/drawn shape|crop/); expect(on.images![0]!.crop).toEqual({ l: 0.1, t: 0, r: 0, b: 0 });
    const textOnly = await extractBytes({ name: 'n.docx', bytes }, { imageDetail: true });   // imageDetail without images does nothing
    expect(textOnly).not.toHaveProperty('images'); expect(warns(textOnly)).not.toMatch(/drawn shape/);
  });

  it('drawn shapes: an arrow in the paragraph of a picture is counted on the picture and named in a warning (on one of two pictures, never both)', async () => {
    const one = await detail('s1.docx', docxWithPictures(wp('Lead') + `<w:p><w:r><w:t>Gauge ZQS</w:t></w:r><w:r>${picDrawing('rIdImg0', { alt: 'Gauge' })}</w:r>${shapeRun('arrow')}${shapeRun('outline', 2)}</w:p>` + wp('Tail'), media));
    expect(one.images![0]!.drawnShapes).toBe(2);
    expect(warns(one)).toMatch(/picture 1 \(Gauge\): 2 drawn shape\(s\) or ink mark\(s\) \(arrows, lines, outline boxes, pen strokes\) in its paragraph are not carried/);
    const two = await detail('s2.docx', docxWithPictures(wp('Lead') + `<w:p><w:r>${picDrawing('rIdImg0', { alt: 'One' })}</w:r><w:r>${picDrawing('rIdImg2', { alt: 'Two' })}</w:r>${shapeRun('arrow')}</w:p>` + wp('Tail'), media));
    expect(two.images!.map((x) => x.drawnShapes)).toEqual([undefined, 1]);   // the arrow is on the picture nearest before it, never on both
    expect(warns(two).match(/drawn shape\(s\)/g)).toHaveLength(1); expect(warns(two)).toMatch(/picture 2 \(Two\): 1 drawn shape/);
  });
  it('drawn shapes: a drawing group holding a picture, an arrow, an outline box and a label counts the arrow and the box (the label is a text box: its words are text)', async () => {
    const r = await detail('s3.docx', docxWithPictures(wp('Lead ZQG') + groupWithShapes([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500], alt: 'Main' }], ['arrow', 'outline', 'label']) + wp('Tail'), media));
    expect(r.images).toHaveLength(1); expect(r.images![0]!.drawnShapes).toBe(2); expect(r.images![0]!.group).toMatchObject({ count: 1 });
    expect(warns(r)).toMatch(/picture 1 \(Main\): 2 drawn shape\(s\)/); expect(r.markdown).toContain('Gauge A reads 4 bar');
  });
  it('drawn shapes: a shape written as Word writes it (DrawingML in the Choice, VML in the Fallback) is one shape; VML shapes alone count; text boxes and picture fills are not shapes', async () => {
    const hosted = (...runs: string[]): string => `<w:p><w:r>${picDrawing('rIdImg0', { alt: 'Host' })}</w:r>${runs.join('')}</w:p>`;
    const cases: Array<[string, string, number | undefined]> = [
      ['alternate arrow', hosted(shapeAlternate('arrow')), 1], ['alternate outline', hosted(shapeAlternate('outline')), 1],
      ['vml line + vml rect', hosted(shapeRun('vml-line'), shapeRun('vml-rect', 2)), 2],
      ['a text box', hosted(textBoxPara({ text: 'Words' }).replace(/^<w:p>|<\/w:p>$/g, '')), undefined],
      ['a picture-filled shape', hosted(shapeFillRun('rIdImg1')), undefined],
    ];
    for (const [label, body, want] of cases) {
      const r = await detail('s4.docx', docxWithPictures(wp('Lead') + body + wp('Tail'), media));
      expect(r.images!.find((x) => !x.shapeFill)!.drawnShapes, label).toBe(want);
      if (want === undefined) expect(warns(r), label).not.toMatch(/drawn shape/);
    }
  });
  it('drawn shapes: shapes in paragraphs with no picture are counted once for the document', async () => {
    const r = await detail('s5.docx', docxWithPictures(wp('Lead') + `<w:p>${shapeRun('arrow')}${shapeRun('outline', 2)}</w:p>` + picPara('rIdImg0') + `<w:p>${shapeRun('vml-line')}</w:p>` + wp('Tail'), media));
    expect(r.images![0]).not.toHaveProperty('drawnShapes');
    expect(warns(r)).toMatch(/3 drawn shape\(s\) or ink mark\(s\) \(arrows, lines, outline boxes, pen strokes\) in paragraphs with no returned picture are not carried/);
    expect(warns(r)).not.toMatch(/picture 1 \(/);
  });
  it('pictures of ordinary documents carry no view data beyond placed size and wrap, and say nothing about shapes', async () => {
    const r = await detail('o.docx', doc());
    for (const x of r.images!) { expect(x).not.toHaveProperty('crop'); expect(x).not.toHaveProperty('drawnShapes'); expect(x.wrap).toBe('inline'); expect(x.placed).toEqual({ wMm: 25.4, hMm: 19.1 }); }
    expect(warns(r)).not.toMatch(/drawn shape|crop|text box/);
  });
});

describe('Pictures Word writes twice under one mc:AlternateContent are returned once', () => {
  const A2 = Uint8Array.from(A);   // the same bytes as A in a second media part (a second relationship)
  const m = [{ name: 'a.png', bytes: A }, { name: 'a2.png', bytes: A2 }, { name: 'b.jpeg', bytes: B }, { name: 'c.png', bytes: C }];   // rIdImg0 = A, rIdImg1 = A again, rIdImg2 = B, rIdImg3 = C
  const CH = { srcRect: 'l="10000" t="20000"', extent: [1800000, 900000] as [number, number] };   // the Choice copy: cropped, 50 x 25 mm
  const FB = { srcRect: 'r="30000"', extent: [360000, 360000] as [number, number] };            // the Fallback copy says something else
  const pack = (body: string, root: boolean, cell: boolean): Uint8Array => { const b = docxWithPictures(wp('Lead ZQD') + (cell ? cellOf(body) : body) + wp('Tail ZQD'), m); return root ? withWordRoot(b) : b; };
  const para = (...runs: string[]): string => `<w:p><w:r><w:t xml:space="preserve">Host ZQD</w:t></w:r>${runs.join('')}</w:p>`;
  const choiceCopy = drawRun('rIdImg0', CH);
  // label, body, the pictures that must come back, whether they are in a text box
  const cases: Array<[string, string, string[], boolean]> = [
    ['the field structure: box, the Choice picture is a drawing, the Fallback copy is ALSO a drawing, two relationships with the same bytes', para(copyBox(boxText(choiceCopy), boxText(drawRun('rIdImg1', FB)))), [sha(A)], true],
    ['box, Fallback copy is a VML picture of the other relationship', para(copyBox(boxText(choiceCopy), boxText(vmlRun('rIdImg1')))), [sha(A)], true],
    ['box, Fallback copy is a VML picture of the same relationship', para(copyBox(boxText(choiceCopy), boxText(vmlRun('rIdImg0')))), [sha(A)], true],
    ['box, each picture is its own AlternateContent in both copies (same relationship)', para(copyBox(boxText(ownAc('rIdImg0', 'rIdImg0', { choice: CH })), boxText(ownAc('rIdImg0', 'rIdImg0', { choice: CH })))), [sha(A)], true],
    ['box, each picture is its own AlternateContent in both copies (other relationship, Fallback drawing)', para(copyBox(boxText(ownAc('rIdImg0', 'rIdImg1', { choice: CH, fallback: 'drawing' })), boxText(ownAc('rIdImg1', 'rIdImg1', { fallback: 'drawing' })))), [sha(A)], true],
    ['box, Choice picture in its own AlternateContent, Fallback a plain VML copy', para(copyBox(boxText(ownAc('rIdImg0', 'rIdImg1', { choice: CH })), boxText(vmlRun('rIdImg1')))), [sha(A)], true],
    ['box with a VML picture beside the text frame in the Fallback', para(copyBox(boxText(choiceCopy), boxText(''), { besideImagedata: 'rIdImg1' })), [sha(A)], true],
    ['box with two pictures, both copied (other relationships)', para(copyBox(boxText(choiceCopy + drawRun('rIdImg2')), boxText(drawRun('rIdImg1') + vmlRun('rIdImg2')))), [sha(A), sha(B)], true],
    ['a box in a drawing group with the VML group as Fallback (other relationship)', para(copyBox(boxText(choiceCopy), boxText(vmlRun('rIdImg1')), { group: true })), [sha(A)], true],
    ['a plain picture written as AlternateContent, Fallback drawing of the other relationship', para(ownAc('rIdImg0', 'rIdImg1', { choice: { ...CH, anchor: true }, fallback: 'drawing' })), [sha(A)], false],
    ['a plain picture written as AlternateContent, Fallback VML picture of the other relationship', para(ownAc('rIdImg0', 'rIdImg1', { choice: CH })), [sha(A)], false],
    ['an anchored picture of the paragraph, and a box whose picture is copied in the Fallback', para(drawRun('rIdImg2', { anchor: true }), copyBox(boxText(choiceCopy), boxText(drawRun('rIdImg1')))), [sha(B), sha(A)], false],
  ];
  it('the words of such a text box still arrive twice by default (a "Text box:" note and a paragraph); dedupeTextBoxes: true reads them once and keeps the picture once', async () => {
    const bytes = pack(para(copyBox(boxText(choiceCopy, 'Words ZQW'), boxText(drawRun('rIdImg1', FB), 'Words ZQW'))), false, false);
    const r = await extractBytes({ name: 'k.docx', bytes }, { images: true });
    expect(r.markdown!.match(/Words ZQW/g)).toHaveLength(2); expect(r.images).toHaveLength(1);
    const d = await extractBytes({ name: 'k.docx', bytes }, { images: true, dedupeTextBoxes: true });
    expect(d.markdown!.match(/Words ZQW/g)).toHaveLength(1); expect(d.images!.map((x) => x.sha256)).toEqual([sha(A)]);
  });
  it('the same picture placed twice by the author is two pictures: one relationship used by two drawings in two paragraphs, and the same inside two text boxes', async () => {
    const r = await extractBytes({ name: 'k.docx', bytes: pack(para(drawRun('rIdImg0')) + para(drawRun('rIdImg0')), false, false) }, { images: true });
    expect(r.images!.map((x) => x.sha256)).toEqual([sha(A), sha(A)]); expect(new Set(r.images!.map((x) => x.id)).size).toBe(2);
    const two = await extractBytes({ name: 'k.docx', bytes: pack(para(copyBox(boxText(choiceCopy), boxText(drawRun('rIdImg1')))) + para(copyBox(boxText(choiceCopy), boxText(drawRun('rIdImg1')))), false, false) }, { images: true });
    expect(two.images!.map((x) => x.sha256)).toEqual([sha(A), sha(A)]); expect(new Set(two.images!.map((x) => x.id)).size).toBe(2);
    const sameRun = await extractBytes({ name: 'k.docx', bytes: pack(para(drawRun('rIdImg0') + drawRun('rIdImg0')), false, false) }, { images: true });
    expect(sameRun.images).toHaveLength(2);
  });
  it('a picture whose only copy is in the Fallback is still returned (the Choice holds none the reader understands)', async () => {
    for (const cell of [false, true]) for (const [label, fb] of [['a box holding a drawing', copyBox(boxText(''), boxText(drawRun('rIdImg2')), { choice: 'text-only' })], ['a drawing', fallbackOnlyAc(picDrawing('rIdImg2'))], ['no Choice at all', copyBox('', boxText(drawRun('rIdImg2')), { choice: 'none' })]] as const) {
      const r = await extractBytes({ name: 'k.docx', bytes: pack(para(fb), false, cell) }, { images: true });
      expect(r.images!.map((x) => x.sha256), `${label} ${cell}`).toEqual([sha(B)]);
    }
    // the Choice is a picture the reader cannot read (a link): the Fallback copy is the only one
    const link = docxWithPictures(wp('Lead') + para(`<w:r><mc:AlternateContent><mc:Choice Requires="wps">${picPara('rIdLink0', { linked: true }).replace(/^<w:p>|<\/w:p>$/g, '')}</mc:Choice><mc:Fallback>${picDrawing('rIdImg2')}</mc:Fallback></mc:AlternateContent></w:r>`), m, ['https://example.test/x.png']);
    expect((await extractBytes({ name: 'k.docx', bytes: link }, { images: true })).images!.map((x) => x.sha256)).toEqual([sha(B)]);
  });
  for (const root of [false, true]) for (const cell of [false, true]) for (const [label, body, want, inBox] of cases) {
    it(`${label}${cell ? ' (in a table cell)' : ''}${root ? ' (word root)' : ''}: each picture once, ids stable, at the host paragraph, view from the Choice`, async () => {
      const bytes = pack(body, root, cell);
      const on = await extractBytes({ name: 'k.docx', bytes }, { images: true, imageDetail: true }); const off = await extractBytes({ name: 'k.docx', bytes });
      const again = await extractBytes({ name: 'k.docx', bytes }, { images: true, imageDetail: true });
      expect(on.images!.map((x) => x.sha256)).toEqual(want);
      expect(on.images!.map((x) => x.id)).toEqual(again.images!.map((x) => x.id)); expect(new Set(on.images!.map((x) => x.id)).size).toBe(want.length);
      expect(on.images!.filter((x) => x.sha256 === sha(A)).every((x) => (inBox ? x.inTextBox === true : true))).toBe(true);
      expect(new Set(on.images!.map((x) => `${x.anchor.line}:${x.anchor.nextLine}`)).size).toBe(1);
      const a = on.images!.find((x) => x.sha256 === sha(A))!;
      expect(a.crop).toEqual({ l: 0.1, t: 0.2, r: 0, b: 0 });   // taken from the Choice copy, not from the Fallback's
      if (/drawing group/.test(label)) expect(a.placed).toBeUndefined(); else expect(a.placed).toEqual({ wMm: 50, hMm: 25 });   // (a picture of a text box in a group has no box in the group: no size)
      expect(on.warnings.join('|')).not.toMatch(/read the plain way/);
      expect(off.markdown).toBe(on.markdown);
    });
  }
});

describe('Drawn shapes and ink marks: each counted once', () => {
  const detail = (name: string, bytes: Uint8Array) => extractBytes({ name, bytes }, { images: true, imageDetail: true });
  const pic = (rid: string, alt: string): string => `<w:r>${picDrawing(rid, { alt })}</w:r>`;
  const arrow = (n = 1): string => shapeRun('arrow', n);
  const doc = (body: string): Uint8Array => docxWithPictures(wp('Lead') + body + wp('Tail'), [...media, { name: 'ink.png', bytes: pngOf(8, 8, [20, 20, 20]) }]);
  const free = (r: { warnings: string[] }): number => Number(/(\d+) drawn shape\(s\) or ink mark\(s\)[^|]*in paragraphs with no returned picture/.exec(r.warnings.join('|'))?.[1] ?? 0);
  const sum = (r: { images?: Array<{ drawnShapes?: number }> }): number => (r.images ?? []).reduce((a, x) => a + (x.drawnShapes ?? 0), 0);
  const total = (bytes: Uint8Array): number => paragraphShapes(strFromU8(unzipSync(bytes)['word/document.xml']!)).reduce((a, q) => a + q.shapes, 0);

  it('two pictures in one paragraph: the arrow goes to the picture nearest before it, the first picture when it comes first, never to two', async () => {
    const after = await detail('a.docx', doc(`<w:p>${pic('rIdImg0', 'One')}${pic('rIdImg2', 'Two')}${arrow()}</w:p>`));
    expect(after.images!.map((x) => x.drawnShapes)).toEqual([undefined, 1]);
    const between = await detail('b.docx', doc(`<w:p>${pic('rIdImg0', 'One')}${arrow()}${pic('rIdImg2', 'Two')}</w:p>`));
    expect(between.images!.map((x) => x.drawnShapes)).toEqual([1, undefined]);
    const before = await detail('c.docx', doc(`<w:p>${arrow()}${pic('rIdImg0', 'One')}${pic('rIdImg2', 'Two')}</w:p>`));
    expect(before.images!.map((x) => x.drawnShapes)).toEqual([1, undefined]);
    const many = await detail('d.docx', doc(`<w:p>${arrow(1)}${pic('rIdImg0', 'One')}${arrow(2)}${shapeRun('outline', 3)}${pic('rIdImg2', 'Two')}${shapeRun('vml-line', 4)}</w:p>`));
    expect(many.images!.map((x) => x.drawnShapes)).toEqual([3, 1]); expect(sum(many)).toBe(4); expect(free(many)).toBe(0);
  });
  it('a shape inside a drawing group goes to that group\'s picture, not to the picture of the paragraph that lies before it', async () => {
    const group = groupWithShapes([{ rid: 'rIdImg2', off: [0, 0], ext: [1000, 500], alt: 'Inset' }], ['arrow', 'outline']).replace(/^<w:p>|<\/w:p>$/g, '');
    const r = await detail('g.docx', doc(`<w:p>${pic('rIdImg0', 'Lead pic')}${group}${arrow(9)}</w:p>`));
    expect(r.images!.map((x) => x.drawnShapes)).toEqual([undefined, 3]);   // the group's two, then the arrow after the group (nearest before: the group's picture)
    expect(sum(r) + free(r)).toBe(3);
  });
  it('invariant: the drawn shapes on pictures plus the free count equal the shapes found, for every Word fixture of the catalog and the shape fixtures', async () => {
    const all: Array<[string, Uint8Array]> = catalog().filter(([, n]) => n.endsWith('.docx')).map(([l, , b]) => [l, b]);
    const bodies: Array<[string, string]> = [
      ['two pictures, arrows around', `<w:p>${arrow(1)}${pic('rIdImg0', 'One')}${arrow(2)}${pic('rIdImg2', 'Two')}${arrow(3)}</w:p>`],
      ['arrows, no picture', `<w:p>${arrow(1)}${shapeRun('vml-rect', 2)}</w:p>`],
      ['alternate shapes beside a picture', `<w:p>${pic('rIdImg0', 'One')}${shapeAc('straightConnector1')}${shapeAc('rect', 2)}${shapeAc('ellipse', 3)}${textBoxRect('Words')}${textBoxRect()}</w:p>`],
      ['a group with shapes and a picture before it', `<w:p>${pic('rIdImg0', 'One')}${groupWithShapes([{ rid: 'rIdImg2', off: [0, 0], ext: [1000, 500] }], ['arrow', 'outline']).replace(/^<w:p>|<\/w:p>$/g, '')}</w:p>`],
      ['ink and a picture', `<w:p>${pic('rIdImg0', 'One')}${inkRun('rIdImg3', 1)}${inkRun('rIdImg3', 2)}</w:p><w:p>${inkRun('rIdImg3', 3)}</w:p>`],
      ['shapes beside a picture that is dropped (a type a browser cannot show)', `<w:p>${pic('rIdImg1', 'Gone')}${arrow(1)}</w:p>`],
    ];
    for (const [l, b] of bodies) all.push([l, l.startsWith('shapes beside a picture that is dropped') ? docxWithPictures(wp('Lead') + b, [media[0]!, { name: 'e.emf', bytes: emfStub() }]) : doc(b)]);
    let withShapes = 0;
    for (const [label, bytes] of all) {
      const r = await detail('i.docx', bytes); const t = total(bytes); if (t) withShapes++;
      expect(sum(r) + free(r), label).toBe(t);
    }
    expect(withShapes).toBeGreaterThanOrEqual(5);
  });
  it('ink: each block is one mark on the picture nearest before it, else free; the PNG of the strokes is not returned (in the body or in a table cell)', async () => {
    const body = `<w:p>${pic('rIdImg0', 'Screen')}${inkRun('rIdImg3', 1)}${inkRun('rIdImg3', 2)}</w:p><w:p><w:r><w:t>Notes</w:t></w:r>${inkRun('rIdImg3', 3)}</w:p>`;
    for (const cell of [false, true]) {
      const r = await detail('k.docx', doc(cell ? cellOf(body) : body));
      expect(r.images!.map((x) => x.sha256), `cell ${cell}`).toEqual([sha(A)]);
      expect(r.images![0]!.drawnShapes).toBe(2); expect(free(r)).toBe(1);
      expect(warns2(r)).toMatch(/picture 1 \(Screen\): 2 drawn shape\(s\) or ink mark\(s\)/);
      expect(warns2(r)).not.toMatch(/read the plain way/);
    }
    const plain = await extractBytes({ name: 'k.docx', bytes: doc(body) }, { images: true }); expect(plain.images!.map((x) => x.sha256)).toEqual([sha(A)]);
  });
  it('a rectangle that is a text box is not a drawn shape (empty or not); a plain rectangle, ellipse or connector is, each once with its VML copy', async () => {
    const r = await detail('t.docx', doc(`<w:p>${pic('rIdImg0', 'Host')}${textBoxRect('Words')}${textBoxRect()}${shapeAc('rect', 1)}${shapeAc('ellipse', 2)}${shapeAc('straightConnector1', 3)}${shapeAc('straightConnector1', 4)}</w:p>`));
    expect(r.images![0]!.drawnShapes).toBe(4); expect(free(r)).toBe(0);
  });
  it('a document of shapes and ink only: all of them are free, once', async () => {
    const r = await detail('f.docx', doc(`<w:p>${shapeAc('rect', 1)}${shapeAc('ellipse', 2)}${inkRun('rIdImg3', 1)}</w:p><w:p>${shapeAc('straightConnector1', 3)}${inkRun('rIdImg3', 4)}</w:p>`));
    expect(r.images).toEqual([]); expect(free(r)).toBe(5);
  });
});
const warns2 = (r: { warnings: string[] }): string => r.warnings.join('|');

describe('Header and footer pictures are not a body problem', () => {
  const D = pngOf(16, 16, [10, 200, 10]); const E = pngOf(12, 12, [200, 200, 10]);
  const m = [...media, { name: 'logo.png', bytes: D }, { name: 'stamp.png', bytes: E }];
  const NOTBODY = /picture file\(s\) in the package are not in the document body/;
  const run = (bytes: Uint8Array, detailOn = false) => extractBytes({ name: 'h.docx', bytes }, { images: true, ...(detailOn ? { imageDetail: true } : {}) });
  it('a picture file only a header uses gives no warning; with imageDetail it is counted in headerFooterImages (absent otherwise)', async () => {
    const bytes = withHeaderPictures(docxWithPictures(body, m), [{ part: 'header1', media: 'logo.png' }]);
    const r = await run(bytes); const d = await run(bytes, true);
    expect(r.warnings.join('|')).toMatch(/1 picture file\(s\) in the package are not in the document body/);   // the stamp, which nothing uses; the header's logo is not counted
    expect(r).not.toHaveProperty('headerFooterImages'); expect(d.headerFooterImages).toBe(1);
    const only = withHeaderPictures(docxWithPictures(body, [...media, { name: 'logo.png', bytes: D }]), [{ part: 'header1', media: 'logo.png' }]);
    const o = await run(only); expect(o.warnings.join('|')).not.toMatch(NOTBODY); expect((await run(only, true)).headerFooterImages).toBe(1);
  });
  it('a footer picture likewise; two parts sharing one picture file count once; a header and a footer with two files count two', async () => {
    const base = docxWithPictures(body, [...media, { name: 'logo.png', bytes: D }, { name: 'stamp.png', bytes: E }]);
    const foot = withHeaderPictures(base, [{ part: 'footer1', media: 'logo.png' }, { part: 'header1', media: 'stamp.png' }, { part: 'header2', media: 'logo.png' }]);
    const r = await run(foot, true); expect(r.warnings.join('|')).not.toMatch(NOTBODY); expect(r.headerFooterImages).toBe(2);
    expect(r.images!.map((x) => x.sha256)).toEqual((await run(base)).images!.map((x) => x.sha256));   // the body's pictures are the same
  });
  it('a picture file nobody uses keeps its warning (also beside a header picture); a part whose picture is declared but not drawn is not a header picture', async () => {
    const orphan = docxWithPictures(body, [...media, { name: 'logo.png', bytes: D }, { name: 'stamp.png', bytes: E }]);
    expect((await run(orphan)).warnings.join('|')).toMatch(/2 picture file\(s\) in the package are not in the document body/);
    const mixed = withHeaderPictures(orphan, [{ part: 'header1', media: 'logo.png' }]);
    const r = await run(mixed, true); expect(r.warnings.join('|')).toMatch(/1 picture file\(s\) in the package are not in the document body/); expect(r.headerFooterImages).toBe(1);
    const declared = withHeaderPictures(orphan, [{ part: 'header1', media: 'logo.png', unused: true }]);
    expect((await run(declared, true)).warnings.join('|')).toMatch(/2 picture file\(s\) in the package are not in the document body/);
  });
  it('a picture the body uses in a place this reader does not follow keeps its own warning', async () => {
    const odd = `<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="x"/><a:graphic><a:graphicData uri="urn:odd"><odd:thing><a:blip r:embed="rIdImg4"/></odd:thing></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    const r = await run(withHeaderPictures(docxWithPictures(wp('Lead') + odd, m), [{ part: 'header1', media: 'stamp.png' }]), true);
    expect(r.warnings.join('|')).toMatch(/1 picture\(s\) in the document body are in a place this reader does not follow/);
  });
  it('the same picture in the header and in the body is returned from the body and is not counted as a header picture', async () => {
    const r = await run(withHeaderPictures(docxWithPictures(body, media), [{ part: 'header1', media: 'a.png' }]), true);
    expect(r.images!.map((x) => x.sha256)).toEqual((await run(docxWithPictures(body, media))).images!.map((x) => x.sha256)); expect(r).not.toHaveProperty('headerFooterImages');
  });
});
