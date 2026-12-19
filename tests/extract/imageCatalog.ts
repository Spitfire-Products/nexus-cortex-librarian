// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A catalog of in-memory Word and PDF fixtures built from the helpers of the extraction tests (invented content only), and a stable digest of what the reader returns for each. The digests recorded in imageCatalog.hashes.json were taken BEFORE the options `imageDetail` and `dedupeTextBoxes` existed; a test pins them, so a caller that asks for neither gets today's output, byte for byte.
import { createHash } from 'node:crypto';
import { extractBytes } from '../../src/extract/browser.js';
import type { ExtractConfig } from '../../src/extract/types.js';
import { boxPicRun, cellOf, docxWithPictures, emfStub, groupAlternateContent, groupPara, jpegOf, picDrawing, picPara, picTable, pdfWithPictures, pngOf, runsPara, shapeFillRun, textBoxPara, vmlPicPara, withWordRoot, wordBox, wp, wtable } from './imageFixtures.js';
import { docxFixture, textBoxPara as plainTextBox } from './helpers.js';

const A = pngOf(40, 30, [200, 30, 30]); const B = jpegOf(64, 48); const C = pngOf(20, 10, [30, 30, 200]); const D = pngOf(16, 16, [10, 200, 10]);
const media = [{ name: 'a.png', bytes: A }, { name: 'b.jpeg', bytes: B }, { name: 'c.png', bytes: C }];
const m4 = [...media, { name: 'd.png', bytes: D }];
const ord = [wp('Intro ZQIMG0'), picPara('rIdImg0', { alt: 'First screen' }), wp('Step one ZQIMG1'), picPara('rIdImg1'), picPara('rIdImg0', { text: 'Step two ZQIMG2' }), picTable('rIdImg2', 'Row ZQIMG3'), wp('Closing ZQIMG4')].join('');
const pics2 = [{ rid: 'rIdImg0', off: [0, 0] as [number, number], ext: [1000, 500] as [number, number] }, { rid: 'rIdImg2', off: [500, 0] as [number, number], ext: [500, 250] as [number, number] }];
const box = (inner: string[], o: Partial<Parameters<typeof wordBox>[0]> = {}): string => runsPara(wordBox({ inner, ...o }));

export function catalog(): Array<[string, string, Uint8Array]> {
  const out: Array<[string, string, Uint8Array]> = [];
  const add = (label: string, bytes: Uint8Array, name = 'f.docx'): void => { out.push([label, name, bytes]); };
  add('ordinary', docxWithPictures(ord, media));
  add('group', docxWithPictures(wp('Step ZQG1') + groupPara([{ rid: 'rIdImg0', off: [0, 0], ext: [1000, 500] }, { rid: 'rIdImg2', off: [600, 250], ext: [300, 200], alt: 'Detail' }], { alt: 'Main with inset' }) + wp('After ZQG2'), media));
  add('group no space', docxWithPictures(groupPara([{ rid: 'rIdImg0' }, { rid: 'rIdImg1', off: [1, 1], ext: [2, 2] }]) + wp('Mid ZQM') + groupPara([{ rid: 'rIdImg2', off: [0, 0], ext: [10, 10] }], { noSpace: true }), media));
  add('group ac', docxWithPictures(wp('Lead ZQAC1') + groupAlternateContent(pics2, { fallbackText: 'Box text ZQBOX' }) + wp('Tail ZQAC2'), media));
  add('group emf', docxWithPictures(wp('Text ZQU') + groupPara([{ rid: 'rIdImg0' }, { rid: 'rIdImg1' }]) + groupPara([{ rid: 'rIdImg2' }, { rid: 'rIdImg0' }]), [{ name: 'v.emf', bytes: emfStub() }, { name: 'w.emf', bytes: emfStub() }, media[0]!, media[2]!]));
  add('group shape fill', docxWithPictures(wp('Lead ZQG') + groupPara([pics2[0]!, { ...pics2[1]!, shape: true, alt: 'Inset' }]) + wp('Tail'), media));
  add('group wrapped', docxWithPictures(wp('Lead ZQW') + groupPara([{ ...pics2[0]!, wrapped: true }, { ...pics2[1]!, wrapped: true }]) + wp('Tail'), media));
  add('text box', docxWithPictures(wp('Lead ZQT1') + textBoxPara({ text: 'Box ZQT2', pics: [{ rid: 'rIdImg0', alt: 'In the box' }] }) + wp('Tail ZQT3'), media));
  for (const fallback of ['vml', 'text', 'none', 'fallbackOnly'] as const) add(`text box fallback ${fallback}`, docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box ZQF', pics: [{ rid: 'rIdImg2' }], fallback }) + wp('Tail'), media));
  add('text box words only', docxWithPictures(wp('Lead') + textBoxPara({ text: 'Only text ZQTT' }), media));
  add('text box two pictures', docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdImg0' }, { rid: 'rIdImg2', anchor: true }] }) + wp('Tail'), media));
  add('shape fill', docxWithPictures(wp('Lead') + `<w:p><w:r><w:t xml:space="preserve">Host ZQS1</w:t></w:r>${shapeFillRun('rIdImg0', { alt: 'Frame picture' })}</w:p>` + wp('Tail'), media));
  add('shape fill bare', docxWithPictures(wp('Lead') + `<w:p>${shapeFillRun('rIdImg2', { title: 'Titled', bare: true, text: 'Label ZQS2' })}</w:p>` + wp('Tail'), media));
  add('vml', docxWithPictures(wp('Lead') + vmlPicPara('rIdImg1', { text: 'Host ZQV1', title: 'Old style' }) + wp('Tail ZQV2'), media));
  add('plain ac', docxWithPictures(`<w:p><w:r><w:t>Host ZQAC</w:t></w:r><w:r><mc:AlternateContent><mc:Choice Requires="wps">${picDrawing('rIdImg2', { anchor: true })}</mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata r:id="rIdImg2"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`, media));
  add('missing part', docxWithPictures(wp('Lead ZQD') + picPara('rIdImg0') + picPara('rIdMissing') + vmlPicPara('rIdMissing2') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdMissing3' }, { rid: 'rIdImg2' }] }) + wp('Tail'), media));
  add('linked', docxWithPictures(wp('Lead') + picPara('rIdLink0', { linked: true }), media, ['https://example.test/x.png']));
  add('emf in box', docxWithPictures(wp('Lead') + textBoxPara({ text: 'Box', pics: [{ rid: 'rIdImg0' }] }) + `<w:p>${shapeFillRun('rIdImg1')}</w:p>`, [{ name: 'v.emf', bytes: emfStub() }, { name: 'w.emf', bytes: emfStub() }]));
  const cases: Array<[string, string]> = [
    ['box a anchor', box([boxPicRun('rIdImg0')])], ['box a2 inline v:rect', box([boxPicRun('rIdImg0')], { wrap: 'inline', vmlShape: 'v:rect' })], ['box b vml', box([boxPicRun('rIdImg1')], { fallback: 'vml' })],
    ['box c nested', box([boxPicRun('rIdImg2', 'nested')], { fallback: 'vml' })], ['box d fill', box([], { text: 'Fill ZQD', fillRid: 'rIdImg3', fallback: 'text' })],
    ['box e1 wpg', box([boxPicRun('rIdImg0')], { requires: 'wpg' })], ['box e2 wpc', box([boxPicRun('rIdImg1')], { requires: 'wpc' })],
    ['box f own ns', box([boxPicRun('rIdImg0')], { ownNs: true, singleQuotes: true }) + picPara('rIdImg0')],
    ['box g1 two', runsPara(wordBox({ inner: [boxPicRun('rIdImg0')], text: 'One' }), wordBox({ inner: [boxPicRun('rIdImg1')], text: 'Two' }))], ['box g2 cell', cellOf(box([boxPicRun('rIdImg2')]))],
  ];
  for (const [l, b] of cases) { add(l, docxWithPictures(wp('Lead ZQW') + b + wp('Tail ZQW'), m4)); add(l + ' (word root)', withWordRoot(docxWithPictures(wp('Lead ZQW') + b + wp('Tail ZQW'), m4))); }
  // text only
  add('text: headings lists table', docxFixture({ body: [wp('Quality Manual', { style: 'Heading1' }), wp('Intro ZQDOCXINTRO1'), wp('First step ZQ3', { num: { id: 1 } }), wp('Second step', { num: { id: 1 } }), wtable([['Part', 'Qty'], ['Bolt', '12']]), wp('Records', { style: 'Heading2' })].join(''), core: { title: 'Manual', creator: 'Nobody' } }));
  add('text: header footer', docxFixture({ body: wp('Body ZQ'), headers: ['Doc header ZQ'], footers: ['Doc footer ZQ'] }));
  add('text: box words', docxFixture({ body: wp('Safety', { style: 'Heading1' }) + wp('Plain ZQ') + plainTextBox('Boxed warning ZQDOCXBOX2') + wp('After ZQ') }));
  add('text: page marks', docxFixture({ body: wp('One', { lr: true }) + wp('Two', { lr: true }) }));
  add('pdf', pdfWithPictures('Page text ZQPDF', [{ w: 40, h: 30, rgb: [10, 200, 10], y: 400 }, { w: 8, h: 8, rgb: [0, 0, 0], y: 300 }]), 'p.pdf');
  return out;
}

const mapBytes = (_k: string, v: unknown): unknown => {
  if (v instanceof Uint8Array) return `bytes:${createHash('sha256').update(v).digest('hex')}`;
  return v;
};
/** The digest of what the reader returns for these bytes and options: everything except the whole-file hash and size (a zip written by the fixture builders carries its writing time). */
export async function digestOf(name: string, bytes: Uint8Array, opts: Partial<ExtractConfig>): Promise<string> {
  const r = await extractBytes({ name, bytes }, opts);
  const { sha256: _s, size: _z, ...rest } = r; void _s; void _z;
  return createHash('sha256').update(JSON.stringify(rest, mapBytes)).digest('hex').slice(0, 24);
}
