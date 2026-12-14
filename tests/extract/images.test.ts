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
import { boxPicRun, cellOf, docxWithPictures, emfStub, groupAlternateContent, groupPara, jpegOf, picDrawing, picPara, picTable, pdfWithPictures, pngOf, runsPara, shapeFillRun, textBoxPara, vmlPicPara, withWordRoot, wordBox, wp } from './imageFixtures.js';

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
