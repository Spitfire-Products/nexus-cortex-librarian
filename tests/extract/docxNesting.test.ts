// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.8.1: a crafted .docx that nests `mc:AlternateContent` inside both the Choice and the Fallback of another one is refused at once. Its text holds two copies of the level below at every level (2 to the power of the depth), and every picture pass walked each nested element again: depth 10 took 2 s, 14 took 38 s (picture options on). The same file is refused in a fraction of a second.
import { describe, expect, it } from 'vitest';
import { extractBytes } from '../../src/extract/browser.js';
import { MAX_ALTERNATE_CONTENT_DEPTH, alternateContentLimit } from '../../src/extract/docxXml.js';
import { docxFixture, wp } from './helpers.js';

const level = (inner: string): string => '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:txbx><w:txbxContent><w:p>' + inner + '</w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent><w:p>' + inner + '</w:p></w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>';
const nested = (depth: number): string => { let s = '<w:r><w:t>innermost words of the box</w:t></w:r>'; for (let i = 0; i < depth; i++) s = level(s); return '<w:p>' + s + '</w:p>'; };

describe('alternateContentLimit', () => {
  it('says nothing for a part without alternate content, a flat one and one at the limit', () => {
    expect(alternateContentLimit('<w:p/>')).toBeUndefined();
    expect(alternateContentLimit(nested(1))).toBeUndefined();
    expect(alternateContentLimit(nested(MAX_ALTERNATE_CONTENT_DEPTH))).toBeUndefined();
    expect(alternateContentLimit('<mc:AlternateContent/>'.repeat(50) + '<mc:AlternateContent x="1"/>')).toBeUndefined();   // self-closing ones do not nest
  });
  it('names the depth when it is passed (and stops early: the text is not read to its end)', () => {
    expect(alternateContentLimit('<mc:AlternateContent>'.repeat(MAX_ALTERNATE_CONTENT_DEPTH + 1))).toMatch(/nested too deeply to read/);
    expect(alternateContentLimit(nested(MAX_ALTERNATE_CONTENT_DEPTH + 1))).toMatch(/nested too deeply to read/);
  });
});

describe('a Word file whose alternate content is nested through both the Choice and the Fallback', () => {
  it('depth 16 (a text of about 60 MB) is refused in under a second, with the reason, with and without the picture options', async () => {
    const bytes = docxFixture({ body: nested(16) });
    for (const opts of [{}, { images: true, imageDetail: true, maxImages: 40 }]) {
      const t = Date.now(); const r = await extractBytes({ name: 'deep.docx', bytes }, opts);
      expect(Date.now() - t).toBeLessThan(1000);
      expect(r.status).toBe('failed:unsafe'); expect(r.reason).toMatch(/nested too deeply to read/);
      expect(r.markdown ?? '').toBe('');
    }
  }, 20000);

  it('a file at the limit is still read (text once, from the Choice), quickly', async () => {
    const t = Date.now();
    const r = await extractBytes({ name: 'ok.docx', bytes: docxFixture({ body: wp('Lead paragraph') + nested(MAX_ALTERNATE_CONTENT_DEPTH) }) }, { images: true, imageDetail: true });
    expect(Date.now() - t).toBeLessThan(5000);
    expect(r.status).not.toBe('failed:unsafe'); expect(r.markdown).toContain('Lead paragraph');
  }, 20000);

  it('the same depth in a header part is refused too', async () => {
    const r = await extractBytes({ name: 'h.docx', bytes: docxFixture({ body: wp('Body text of the file'), headers: ['x'], extra: { 'word/header1.xml': '<?xml version="1.0" encoding="UTF-8"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' + '<mc:AlternateContent><mc:Choice Requires="wps">'.repeat(12) + '</mc:Choice></mc:AlternateContent>'.repeat(12) + '</w:hdr>' } }) });
    expect(r.status).toBe('failed:unsafe');
  });
});
