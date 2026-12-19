// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Synthetic pictures and picture-bearing documents for the image-extraction tests. Everything is generated here: a flat-colour PNG, a header-only JPEG, a stub EMF, a Word package that places them, a PDF that paints one. Nothing comes from a real document.
import { strFromU8, unzipSync, zipSync, zlibSync } from 'fflate';
import { esc, wp, wtable, docxFixture } from './helpers.js';

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array): number => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Uint8Array): Uint8Array {
  const o = new Uint8Array(12 + data.length); const v = new DataView(o.buffer); v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i); o.set(data, 8); v.setUint32(8 + data.length, crc32(o.subarray(4, 8 + data.length))); return o;
}
/** A flat-colour RGB PNG of the given size (a real, decodable file). */
export function pngOf(width: number, height: number, rgb: [number, number, number]): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = y * (width * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; }
  const ihdr = new Uint8Array(13); const v = new DataView(ihdr.buffer); v.setUint32(0, width); v.setUint32(4, height); ihdr[8] = 8; ihdr[9] = 2;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
/** A JPEG that carries only what a header reader needs (SOI, JFIF, a baseline frame header of the given size, EOI); it is not decodable and does not need to be. `salt` makes two of them differ. */
export function jpegOf(width: number, height: number, salt = 0): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xdb, 0x00, 0x04, salt & 255, 0, 0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
}
/** The first bytes of an EMF file (not displayable in a browser). */
export const emfStub = (): Uint8Array => { const b = new Uint8Array(88); new DataView(b.buffer).setUint32(0, 1, true); b.set([0x20, 0x45, 0x4d, 0x46], 40); return b; };

const PIC_NS = 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
/** A paragraph that holds one inline picture (relationship `rid`), optionally with text before it and an alt text. */
export function picPara(rid: string, o: { alt?: string; text?: string; linked?: boolean } = {}): string {
  const blip = o.linked ? `<a:blip r:link="${rid}"/>` : `<a:blip r:embed="${rid}"/>`;
  return `<w:p>${o.text ? `<w:r><w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>` : ''}<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="685800"/><wp:docPr id="1" name="Picture"${o.alt ? ` descr="${esc(o.alt)}"` : ''}/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic ${PIC_NS}><pic:blipFill>${blip}</pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}
const WPG_NS = 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
export interface GroupPic { rid: string; /** attributes of an `a:srcRect` in the picture's blip fill (`l="10000" t="0"`) */ srcRect?: string; off?: [number, number]; ext?: [number, number]; alt?: string; /** a picture-filled shape (`wps:wsp` with a blip fill) instead of a `pic:pic` */ shape?: boolean; /** a `wpg:pic` element that wraps the `pic:pic` (a hand-built shape) */ wrapped?: boolean }
/** The drawing of a Word drawing group (`wpg:wgp`) in a 1000 x 500 child space: every picture is a `pic:pic` with its own offset and extent (omit `off` / `ext` for a picture without them; `noSpace` leaves the group without chOff / chExt). */
export function groupDrawing(pics: GroupPic[], o: { noSpace?: boolean; alt?: string; /** the placed size in EMU (default 1000 x 500) */ extent?: [number, number]; anchor?: boolean } = {}): string {
  const xfrm = (p: GroupPic): string => (p.off && p.ext ? `<a:xfrm><a:off x="${p.off[0]}" y="${p.off[1]}"/><a:ext cx="${p.ext[0]}" cy="${p.ext[1]}"/></a:xfrm>` : '');
  const body = pics.map((p, i) => p.shape
    ? `<wps:wsp><wps:cNvPr id="${70 + i}" name="s${i}"${p.alt ? ` descr="${esc(p.alt)}"` : ''}/><wps:cNvSpPr/><wps:spPr>${xfrm(p)}<a:prstGeom prst="rect"/><a:blipFill><a:blip r:embed="${p.rid}"/>${p.srcRect ? `<a:srcRect ${p.srcRect}/>` : ''}<a:stretch/></a:blipFill></wps:spPr><wps:bodyPr/></wps:wsp>`
    : p.wrapped
      ? `<wpg:pic><wpg:cNvPr id="${60 + i}" name="w${i}"/><wpg:spPr>${xfrm(p)}</wpg:spPr><pic:pic ${PIC_NS}><pic:nvPicPr><pic:cNvPr id="${50 + i}" name="inner${i}"${p.alt ? ` descr="${esc(p.alt)}"` : ''}/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${p.rid}"/>${p.srcRect ? `<a:srcRect ${p.srcRect}/>` : ''}</pic:blipFill><pic:spPr/></pic:pic></wpg:pic>`
      : `<pic:pic ${PIC_NS}><pic:nvPicPr><pic:cNvPr id="${50 + i}" name="g${i}"${p.alt ? ` descr="${esc(p.alt)}"` : ''}/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${p.rid}"/>${p.srcRect ? `<a:srcRect ${p.srcRect}/>` : ''}</pic:blipFill><pic:spPr>${p.off && p.ext ? `<a:xfrm><a:off x="${p.off[0]}" y="${p.off[1]}"/><a:ext cx="${p.ext[0]}" cy="${p.ext[1]}"/></a:xfrm>` : ''}</pic:spPr></pic:pic>`).join('');
  const space = o.noSpace ? '' : '<a:chOff x="0" y="0"/><a:chExt cx="1000" cy="500"/>';
  const k = o.anchor ? 'anchor' : 'inline'; const [ecx, ecy] = o.extent ?? [1000, 500];
  return `<w:drawing><wp:${k}><wp:extent cx="${ecx}" cy="${ecy}"/><wp:docPr id="9" name="Group"${o.alt ? ` descr="${esc(o.alt)}"` : ''}/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp ${WPG_NS}><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="500"/>${space}</a:xfrm></wpg:grpSpPr>${body}</wpg:wgp></a:graphicData></a:graphic></wp:${k}></w:drawing>`;
}
/** A paragraph holding a drawing group, optionally with text before it. */
export function groupPara(pics: GroupPic[], o: { text?: string; noSpace?: boolean; alt?: string; extent?: [number, number]; anchor?: boolean } = {}): string {
  return `<w:p>${o.text ? `<w:r><w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>` : ''}<w:r>${groupDrawing(pics, o)}</w:r></w:p>`;
}
/** The shape a file saved by Word writes: `mc:AlternateContent` with the group in the `Choice` and the same pictures as VML (`v:group` / `v:imagedata`, the same relationship ids) in the `Fallback`; `fallbackText` puts a text box with that text in the Fallback. */
export function groupAlternateContent(pics: GroupPic[], o: { text?: string; fallbackText?: string } = {}): string {
  const vml = pics.map((p) => `<v:shape type="#_x0000_t75"><v:imagedata r:id="${p.rid}"/></v:shape>`).join('');
  const tb = o.fallbackText ? `<v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>${esc(o.fallbackText)}</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape>` : '';
  return `<w:p>${o.text ? `<w:r><w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>` : ''}<w:r><mc:AlternateContent><mc:Choice Requires="wpg">${groupDrawing(pics)}</mc:Choice><mc:Fallback><w:pict><v:group id="g1" style="width:100pt;height:50pt">${vml}${tb}</v:group></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
}
/** A drawing with one plain picture, inline or anchored (the form a Word file writes for a picture inside a text box). */
export function picDrawing(rid: string, o: { alt?: string; anchor?: boolean; /** attributes of an `a:srcRect` in the blip fill */ srcRect?: string; /** the placed size in EMU (default 914400 x 685800) */ extent?: [number, number] } = {}): string {
  const k = o.anchor ? 'anchor' : 'inline'; const [ecx, ecy] = o.extent ?? [914400, 685800];
  return `<w:drawing><wp:${k}><wp:extent cx="${ecx}" cy="${ecy}"/><wp:docPr id="31" name="Picture"${o.alt ? ` descr="${esc(o.alt)}"` : ''}/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic ${PIC_NS}><pic:blipFill><a:blip r:embed="${rid}"/>${o.srcRect ? `<a:srcRect ${o.srcRect}/>` : ''}</pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:${k}></w:drawing>`;
}
/** A VML picture: `w:pict > v:shape > v:imagedata r:id` (what a file saved by an older Word, or a Fallback, holds). */
export const vmlPicture = (rid: string, title?: string): string => `<w:pict><v:shape type="#_x0000_t75" style="width:72pt;height:54pt"><v:imagedata r:id="${rid}"${title ? ` o:title="${esc(title)}"` : ''}/></v:shape></w:pict>`;
/** A paragraph that holds only a VML picture, optionally with text before it. */
export const vmlPicPara = (rid: string, o: { text?: string; title?: string } = {}): string => `<w:p>${o.text ? `<w:r><w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>` : ''}<w:r>${vmlPicture(rid, o.title)}</w:r></w:p>`;

export interface BoxPic { rid: string; alt?: string; anchor?: boolean; srcRect?: string; extent?: [number, number] }
/** The run Word writes for a text box: `mc:AlternateContent` with a `Choice` holding `wps:wsp > wps:txbx > w:txbxContent` and a VML copy (`w:pict > v:shape > v:textbox > w:txbxContent`) in the `Fallback`. The box holds a paragraph with `text` and the given pictures (each a `w:drawing`). `fallback`: `same` = the Fallback copies the box content with its drawings (default), `vml` = the Fallback's pictures are `v:imagedata`, `text` = the Fallback has the text only, `none` = no Fallback, `fallbackOnly` = only the VML text box (no Choice). */
export function textBoxRun(o: { text: string; pics?: BoxPic[]; fallback?: 'same' | 'vml' | 'text' | 'none' | 'fallbackOnly' }): string {
  const pics = o.pics ?? []; const fb = o.fallback ?? 'same';
  const para = (mk: (p: BoxPic) => string): string => `<w:p><w:r><w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>${pics.map((p) => `<w:r>${mk(p)}</w:r>`).join('')}</w:p>`;
  const choiceBody = para((p) => picDrawing(p.rid, p));
  const choice = `<mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:extent cx="1828800" cy="914400"/><wp:docPr id="20" name="Text Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent>${choiceBody}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>`;
  const fbBody = fb === 'text' ? para(() => '') .replace(/<w:r><\/w:r>/g, '') : fb === 'vml' ? para((p) => vmlPicture(p.rid)) : choiceBody;
  const fallback = fb === 'none' ? '' : `<mc:Fallback><w:pict><v:shape type="#_x0000_t202" style="width:144pt;height:72pt"><v:textbox><w:txbxContent>${fbBody}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback>`;
  if (fb === 'fallbackOnly') return `<w:r><w:pict><v:shape type="#_x0000_t202"><v:textbox><w:txbxContent>${choiceBody}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
  return `<w:r><mc:AlternateContent>${choice}${fallback}</mc:AlternateContent></w:r>`;
}
/** A paragraph with `lead` run xml (pictures, text), then a text box, then `tail` run xml. */
export function textBoxPara(box: Parameters<typeof textBoxRun>[0], o: { lead?: string; tail?: string } = {}): string {
  return `<w:p>${o.lead ?? ''}${textBoxRun(box)}${o.tail ?? ''}</w:p>`;
}
/** The run Word writes for a shape whose fill is a picture: `mc:AlternateContent` with a `Choice` holding `wps:wsp` whose `wps:spPr` carries `a:blipFill > a:blip r:embed`, and a VML rectangle in the `Fallback`. `bare` = the drawing without AlternateContent. */
export function shapeFillRun(rid: string, o: { alt?: string; title?: string; bare?: boolean; text?: string; srcRect?: string } = {}): string {
  const attrs = (o.alt ? ` descr="${esc(o.alt)}"` : '') + (o.title ? ` title="${esc(o.title)}"` : '');
  const tx = o.text ? `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${esc(o.text)}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` : '';
  const drawing = `<w:drawing><wp:anchor><wp:extent cx="914400" cy="685800"/><wp:docPr id="21" name="Rectangle"${attrs}/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="685800"/></a:xfrm><a:prstGeom prst="rect"/><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${rid}"/>${o.srcRect ? `<a:srcRect ${o.srcRect}/>` : '<a:srcRect/>'}<a:stretch><a:fillRect/></a:stretch></a:blipFill></wps:spPr>${tx}<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing>`;
  if (o.bare) return `<w:r>${drawing}</w:r>`;
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${drawing}</mc:Choice><mc:Fallback><w:pict><v:rect style="width:72pt;height:54pt"><v:fill type="frame" r:id="${rid}"/></v:rect></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
}
/** A table whose second row holds a text cell and a cell with a picture. */
export function picTable(rid: string, rowText: string): string {
  return `<w:tbl><w:tblPr/><w:tr><w:tc><w:p><w:r><w:t>Step</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Screen</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>${esc(rowText)}</w:t></w:r></w:p></w:tc><w:tc>${picPara(rid)}</w:tc></w:tr></w:tbl>`;
}
export { wp, wtable };

/** A Word package with the given body and picture files (`word/media/<name>`; relationship ids `rIdImg<i>` in order). The package is the standard fixture with the picture parts, relationships and content types added. */
export function docxWithPictures(body: string, media: Array<{ name: string; bytes: Uint8Array }>, links: string[] = []): Uint8Array {
  const base = unzipSync(docxFixture({ body }));
  const ext = (n: string): string => n.slice(n.lastIndexOf('.') + 1).toLowerCase();
  const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', emf: 'image/x-emf' };
  const exts = [...new Set(media.map((m) => ext(m.name)))];
  base['[Content_Types].xml'] = new TextEncoder().encode(strFromU8(base['[Content_Types].xml']!).replace('<Override', exts.map((e) => `<Default Extension="${e}" ContentType="${types[e]}"/>`).join('') + '<Override'));
  const rels = media.map((m, i) => `<Relationship Id="rIdImg${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join('')
    + links.map((l, i) => `<Relationship Id="rIdLink${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${l}" TargetMode="External"/>`).join('');
  base['word/_rels/document.xml.rels'] = new TextEncoder().encode(strFromU8(base['word/_rels/document.xml.rels']!).replace('</Relationships>', rels + '</Relationships>'));
  for (const m of media) base[`word/media/${m.name}`] = m.bytes as Uint8Array<ArrayBuffer>;
  return zipSync(base, { level: 1 });
}

/** A PDF with one page of text that also paints each given picture (raw RGB, ASCII-hex coded so the file stays text). `images[i]` is painted at `y`. */
export function pdfWithPictures(text: string, images: Array<{ w: number; h: number; rgb: [number, number, number]; y: number }>): Uint8Array {
  const objs: string[] = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'; objs[2] = '<< /Type /Pages /Kids [4 0 R] /Count 1 >>'; objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  const xobjs = images.map((_, i) => `/Im${i} ${6 + i} 0 R`).join(' ');
  objs[4] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << ${xobjs} >> >> /Contents 5 0 R >>`;
  const content = `BT /F1 12 Tf 72 740 Td (${text}) Tj ET\n` + images.map((im, i) => `q ${im.w * 2} 0 0 ${im.h * 2} 72 ${im.y} cm /Im${i} Do Q`).join('\n');
  objs[5] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  images.forEach((im, i) => {
    const hex = (im.rgb.map((v) => v.toString(16).padStart(2, '0')).join('')).repeat(im.w * im.h) + '>';
    objs[6 + i] = `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ${hex.length} >>\nstream\n${hex}\nendstream`;
  });
  let out = '%PDF-1.4\n'; const offs: number[] = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
/** Turn a package into the form Word itself writes: the root element of word/document.xml does NOT declare the DrawingML prefix `a` (nor `pic`); every `<a:graphic>` declares it on itself (and every `<pic:pic>` declares `pic`). Tests that only use a root which declares `a` hide every bug that depends on an undeclared prefix. */
export function withWordRoot(docx: Uint8Array): Uint8Array {
  const z = unzipSync(docx); let x = strFromU8(z['word/document.xml']!);
  x = x.replace(/(<w:document\b[^>]*?)\s+xmlns:a="[^"]*"/, '$1').replace(/<a:graphic(?=[\s>])/g, `<a:graphic xmlns:a="${A_NS}"`);
  z['word/document.xml'] = new TextEncoder().encode(x);
  return zipSync(z, { level: 1 });
}

// ---------------------------------------------------------------- text boxes as Word writes them (cases a-g of the 0.2.8 regression)
const NS = { wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape', wpg: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup', wpc: 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas', pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture' };
/** The inner picture of a text box, as a run: a plain drawing (`drawing`), a VML picture (`vml`), or a NESTED AlternateContent (Choice `w:drawing`, Fallback `w:pict`). */
export function boxPicRun(rid: string, form: 'drawing' | 'vml' | 'nested' | 'anchor' = 'drawing'): string {
  const d = (): string => picDrawing(rid, { anchor: form === 'anchor' });
  if (form === 'vml') return `<w:r>${vmlPicture(rid)}</w:r>`;
  if (form === 'nested') return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${d()}</mc:Choice><mc:Fallback>${vmlPicture(rid)}</mc:Fallback></mc:AlternateContent></w:r>`;
  return `<w:r>${d()}</w:r>`;
}
export interface WordBox {
  /** pictures held by the box content (paragraph with text, then these runs) */ inner: string[];
  text?: string;
  /** `wp:anchor` (default) or `wp:inline` around the shape */ wrap?: 'anchor' | 'inline';
  /** what the Fallback's VML text box holds: the same runs (`same`), the runs with VML pictures (`vml`), text only, nothing (no Fallback), or the shape is a `v:rect` */ fallback?: 'same' | 'vml' | 'text' | 'none';
  vmlShape?: 'v:shape' | 'v:rect';
  /** `Requires` of the Choice (default wps) */ requires?: string;
  /** the shape's own picture fill (`wps:spPr > a:blipFill`) */ fillRid?: string;
  /** declare the shape namespaces on the elements themselves, put `Requires` after other attributes, and write attributes with single quotes */ ownNs?: boolean; singleQuotes?: boolean;
}
/** The run Word writes for a text box that holds pictures (see WordBox). */
export function wordBox(o: WordBox): string {
  const wrap = o.wrap ?? 'anchor'; const fb = o.fallback ?? 'same'; const req = o.requires ?? 'wps';
  const para = (runs: string[]): string => `<w:p><w:r><w:t xml:space="preserve">${esc(o.text ?? 'Box')}</w:t></w:r>${runs.join('')}</w:p>`;
  const fill = o.fillRid ? `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${o.fillRid}"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>` : '';
  const wsp = `<wps:wsp${o.ownNs ? ` xmlns:wps="${NS.wps}"` : ''}><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/>${fill}</wps:spPr><wps:txbx><w:txbxContent>${para(o.inner)}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`;
  const gd = `<w:drawing><wp:${wrap}><wp:extent cx="1828800" cy="914400"/><wp:docPr id="20" name="Text Box"/><a:graphic><a:graphicData uri="${NS.wps}">${wsp}</a:graphicData></a:graphic></wp:${wrap}></w:drawing>`;
  const inner = o.requires === 'wpg' || o.requires === 'wpc' ? gd.replace(`uri="${NS.wps}"`, `uri="${o.requires === 'wpg' ? NS.wpg : NS.wpc}"`).replace('<wps:wsp', `<${o.requires}:${o.requires === 'wpg' ? 'wgp' : 'wpc'} xmlns:${o.requires}="${o.requires === 'wpg' ? NS.wpg : NS.wpc}"><wps:wsp`).replace('</wps:wsp>', `</wps:wsp></${o.requires}:${o.requires === 'wpg' ? 'wgp' : 'wpc'}>`) : gd;
  const vmlRuns = fb === 'vml' ? o.inner.map((r) => r.replace(/<w:drawing>[\s\S]*?<\/w:drawing>/g, (dr) => { const rid = /r:embed=["']([^"']*)["']/.exec(dr)?.[1] ?? ''; return vmlPicture(rid); })) : fb === 'text' ? [] : o.inner;
  const shape = o.vmlShape ?? 'v:shape';
  const fallback = fb === 'none' ? '' : `<mc:Fallback><w:pict><${shape} style="width:144pt;height:72pt"><v:textbox><w:txbxContent>${para(vmlRuns)}</w:txbxContent></v:textbox></${shape}></w:pict></mc:Fallback>`;
  const choice = o.ownNs ? `<mc:Choice xmlns:wps="${NS.wps}" Requires="${req}">` : `<mc:Choice Requires="${req}">`;
  let x = `<w:r><mc:AlternateContent>${choice}${inner}</mc:Choice>${fallback}</mc:AlternateContent></w:r>`;
  if (o.singleQuotes) x = x.replace(/="([^"]*)"/g, "='$1'");
  return x;
}
/** A paragraph that holds the given runs. */
export const runsPara = (...runs: string[]): string => `<w:p>${runs.join('')}</w:p>`;
/** A table with one row whose cell holds the given paragraph. */
export const cellOf = (para: string): string => `<w:tbl><w:tblPr/><w:tr><w:tc>${para}</w:tc><w:tc><w:p><w:r><w:t>next</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;

// ---------------------------------------------------------------- containers of text boxes (pictures inside text boxes, the shapes Word writes around them)
const WPS_URI = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';
/** A text box as Word writes it (`mc:AlternateContent`: DrawingML `wps:wsp` with `wps:txbx` in the Choice, the same content in a VML `v:textbox` in the Fallback) around the given `w:txbxContent` paragraphs. */
export function boxHolding(content: string): string {
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:extent cx="1828800" cy="914400"/><wp:docPr id="20" name="Text Box"/><a:graphic><a:graphicData uri="${WPS_URI}"><wps:wsp xmlns:wps="${WPS_URI}"><wps:cNvSpPr txBox="1"/><wps:spPr/><wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape type="#_x0000_t202"><v:textbox><w:txbxContent>${content}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
}
/** A paragraph of a text box that holds one plain picture drawing. */
export const boxPicPara = (rid: string): string => `<w:p><w:r>${picDrawing(rid)}</w:r></w:p>`;
const boxShape = (content: string, n: number): string => `<wps:wsp xmlns:wps="${WPS_URI}"><wps:cNvPr id="${n}" name="b${n}"/><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="${n * 100}" y="0"/><a:ext cx="100" cy="100"/></a:xfrm></wps:spPr><wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`;
const vmlBoxGroup = (rids: string[]): string => `<w:pict><v:group style="width:300pt">${rids.map((r) => `<v:shape type="#_x0000_t202"><v:textbox><w:txbxContent>${boxPicPara(r)}</w:txbxContent></v:textbox></v:shape>`).join('')}</v:group></w:pict>`;
/** A VML group (`v:group`) of text boxes, one picture in each, written as the only form (an older file). */
export const vmlGroupOfBoxes = (rids: string[]): string => `<w:r>${vmlBoxGroup(rids)}</w:r>`;
/** A DrawingML drawing group (`wpg:wgp`, or a canvas `wpc:wpc` with `kind: 'canvas'`) of text boxes, one picture in each, with the VML group as the Fallback; `extra` is more group content (a picture of the group itself). */
export function groupOfBoxes(rids: string[], o: { kind?: 'group' | 'canvas'; extra?: string } = {}): string {
  const canvas = o.kind === 'canvas';
  const kids = rids.map((r, i) => boxShape(boxPicPara(r), i + 1)).join('') + (o.extra ?? '');
  const inner = canvas
    ? `<wpc:wpc xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"><wpc:bg/><wpc:whole/>${kids}</wpc:wpc>`
    : `<wpg:wgp ${WPG_NS}><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000" cy="1000"/><a:chOff x="0" y="0"/><a:chExt cx="3000" cy="1000"/></a:xfrm></wpg:grpSpPr>${kids}</wpg:wgp>`;
  const uri = canvas ? 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas' : 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup';
  return `<w:r><mc:AlternateContent><mc:Choice Requires="${canvas ? 'wpc' : 'wpg'}"><w:drawing><wp:anchor><wp:extent cx="3000" cy="1000"/><wp:docPr id="30" name="Shapes"/><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback>${vmlBoxGroup(rids)}</mc:Fallback></mc:AlternateContent></w:r>`;
}
/** A VML shape filled with a picture (`v:fill type="frame"` or `tile` with `r:id`), optionally with a text box and a title, in a `w:pict` (no AlternateContent). */
export function vmlFillRun(rid: string, o: { type?: 'frame' | 'tile' | 'solid'; text?: string; title?: string; shape?: 'v:roundrect' | 'v:rect' | 'v:shape' } = {}): string {
  const shape = o.shape ?? 'v:roundrect';
  return `<w:r><w:pict><${shape} style="width:100pt;height:50pt"><v:fill type="${o.type ?? 'frame'}" r:id="${rid}"${o.title ? ` o:title="${esc(o.title)}"` : ''}/>${o.text ? `<v:textbox><w:txbxContent><w:p><w:r><w:t>${esc(o.text)}</w:t></w:r></w:p></w:txbxContent></v:textbox>` : ''}</${shape}></w:pict></w:r>`;
}

// ---------------------------------------------------------------- drawn shapes (arrows, lines, outline boxes): what `imageDetail` counts and does not carry
export type DrawnShape = 'arrow' | 'outline' | 'vml-line' | 'vml-rect';
/** An anchored drawing that is only a shape: an arrow (a connector line with an arrowhead) or an outline rectangle, as DrawingML (`wps:wsp`), or VML (`v:line`, `v:rect`) with no AlternateContent. No text, no picture. */
export function shapeRun(kind: DrawnShape, n = 1): string {
  if (kind === 'vml-line') return `<w:r><w:pict><v:line id="l${n}" from="0,0" to="100,50" style="position:absolute"/></w:pict></w:r>`;
  if (kind === 'vml-rect') return `<w:r><w:pict><v:rect id="r${n}" style="width:60pt;height:30pt" filled="f"/></w:pict></w:r>`;
  const geom = kind === 'arrow' ? '<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="19050"><a:tailEnd type="triangle"/></a:ln>' : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"/>';
  return `<w:r><w:drawing><wp:anchor><wp:extent cx="400000" cy="200000"/><wp:docPr id="${60 + n}" name="Shape ${n}"/><a:graphic><a:graphicData uri="${WPS_URI}"><wps:wsp xmlns:wps="${WPS_URI}"><wps:${kind === 'arrow' ? 'cNvCnPr' : 'cNvSpPr'}/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="400000" cy="200000"/></a:xfrm>${geom}</wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
}
/** The same shape written as Word does: the DrawingML shape in the Choice and a VML copy in the Fallback (one shape, not two). */
export const shapeAlternate = (kind: 'arrow' | 'outline', n = 1): string => `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${shapeRun(kind, n).replace(/^<w:r>|<\/w:r>$/g, '')}</mc:Choice><mc:Fallback><w:pict><v:${kind === 'arrow' ? 'line' : 'rect'} style="position:absolute"/></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
/** A drawing group's content with drawn shapes added to it (an arrow, an outline box, a label text box): `groupPara` with shape elements put in before the end of the group. */
export function groupWithShapes(pics: GroupPic[], shapes: Array<'arrow' | 'outline' | 'label'>, o: { text?: string; alt?: string } = {}): string {
  const xml = shapes.map((k, i) => k === 'label'
    ? `<wps:wsp xmlns:wps="${WPS_URI}"><wps:cNvPr id="${90 + i}" name="label"/><wps:cNvSpPr txBox="1"/><wps:spPr><a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>Gauge A reads 4 bar</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`
    : shapeRun(k, i + 1).replace(/^<w:r><w:drawing>[\s\S]*?<wps:wsp/, '<wps:wsp').replace(/<\/wps:wsp>[\s\S]*$/, '</wps:wsp>')).join('');
  return groupPara(pics, o).replace('</wpg:wgp>', xml + '</wpg:wgp>');
}

// ---------------------------------------------------------------- pictures that Word writes twice (the Choice and a copy in the Fallback)
const WPG_URI = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup';
/** A run that holds one picture drawing (`picDrawing`). */
export const drawRun = (rid: string, o: Parameters<typeof picDrawing>[1] = {}): string => `<w:r>${picDrawing(rid, o)}</w:r>`;
/** A run that holds one VML picture. */
export const vmlRun = (rid: string): string => `<w:r>${vmlPicture(rid)}</w:r>`;
/** A picture written as its own `mc:AlternateContent`: the drawing in the Choice (relationship `choiceRid`), a VML picture in the Fallback (`fallbackRid`, or a drawing with `fallback: 'drawing'`). */
export function ownAc(choiceRid: string, fallbackRid: string, o: { fallback?: 'vml' | 'drawing'; choice?: Parameters<typeof picDrawing>[1] } = {}): string {
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${picDrawing(choiceRid, o.choice ?? {})}</mc:Choice><mc:Fallback>${o.fallback === 'drawing' ? picDrawing(fallbackRid) : vmlPicture(fallbackRid)}</mc:Fallback></mc:AlternateContent></w:r>`;
}
/** A paragraph inside a text box: words, then the given runs. */
export const boxText = (runs: string, text = 'Box text'): string => `<w:p><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r>${runs}</w:p>`;
const wspBox = (content: string): string => `<wps:wsp xmlns:wps="${WPS_URI}"><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`;
const choiceDrawing = (inner: string, uri = WPS_URI): string => `<w:drawing><wp:anchor><wp:extent cx="1828800" cy="914400"/><wp:docPr id="20" name="Text Box"/><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></wp:anchor></w:drawing>`;
const vmlBox = (content: string, o: { besideImagedata?: string } = {}): string => `<w:pict><v:shape type="#_x0000_t202" style="width:144pt;height:72pt">${o.besideImagedata ? `<v:imagedata r:id="${o.besideImagedata}"/>` : ''}<v:textbox><w:txbxContent>${content}</w:txbxContent></v:textbox></v:shape></w:pict>`;
/** A text box as Word writes it, with a DIFFERENT content in each branch: `choiceContent` in the DrawingML box of the Choice, `fallbackContent` in the VML box of the Fallback (`besideImagedata`: a VML picture placed beside the text frame in the Fallback). `choice: 'none'` writes no Choice (the box is the Fallback only); `group: true` puts the DrawingML box in a drawing group and the VML box in a `v:group`. */
export function copyBox(choiceContent: string, fallbackContent: string, o: { group?: boolean; choice?: 'text-only' | 'none'; besideImagedata?: string } = {}): string {
  const box = wspBox(choiceContent);
  const inner = o.group ? `<wpg:wgp xmlns:wpg="${WPG_URI}"><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000" cy="1000"/><a:chOff x="0" y="0"/><a:chExt cx="3000" cy="1000"/></a:xfrm></wpg:grpSpPr>${box}</wpg:wgp>` : box;
  const choice = o.choice === 'none' ? '' : `<mc:Choice Requires="${o.group ? 'wpg' : 'wps'}">${choiceDrawing(o.choice === 'text-only' ? wspBox(boxText('')) : inner, o.group ? WPG_URI : WPS_URI)}</mc:Choice>`;
  const fb = o.group ? `<w:pict><v:group style="width:300pt"><v:shape type="#_x0000_t202"><v:textbox><w:txbxContent>${fallbackContent}</w:txbxContent></v:textbox></v:shape></v:group></w:pict>` : vmlBox(fallbackContent, o);
  return `<w:r><mc:AlternateContent>${choice}<mc:Fallback>${fb}</mc:Fallback></mc:AlternateContent></w:r>`;
}
/** A plain picture written as `mc:AlternateContent` whose Choice is a shape with no picture and no words (an arrow) and whose Fallback holds `fallbackXml`: the only copy of a picture is in the Fallback. */
export const fallbackOnlyAc = (fallbackXml: string): string => `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:extent cx="400000" cy="200000"/><wp:docPr id="40" name="Shape"/><a:graphic><a:graphicData uri="${WPS_URI}"><wps:wsp xmlns:wps="${WPS_URI}"><wps:cNvSpPr/><wps:spPr><a:prstGeom prst="rect"/></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback>${fallbackXml}</mc:Fallback></mc:AlternateContent></w:r>`;

// ---------------------------------------------------------------- drawn shapes and pen ink: shapes written as Word writes them (DrawingML in the Choice, a VML copy in the Fallback)
/** A drawn shape as `mc:AlternateContent`: a `wps:wsp` with the given preset geometry in the Choice (a connector when `geom` is `straightConnector1`), the VML shape `vml` in the Fallback. No text, no picture. */
export function shapeAc(geom: 'straightConnector1' | 'rect' | 'ellipse', n = 1): string {
  const vml = geom === 'straightConnector1' ? `<v:line id="l${n}" from="0,0" to="100,50"/>` : geom === 'ellipse' ? `<v:oval id="o${n}" style="width:40pt;height:20pt"/>` : `<v:rect id="r${n}" style="width:40pt;height:20pt" filled="f"/>`;
  const nv = geom === 'straightConnector1' ? '<wps:cNvCnPr/>' : '<wps:cNvSpPr/>';
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:extent cx="400000" cy="200000"/><wp:docPr id="${80 + n}" name="Shape ${n}"/><a:graphic><a:graphicData uri="${WPS_URI}"><wps:wsp xmlns:wps="${WPS_URI}">${nv}<wps:spPr><a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom><a:ln w="12700"/></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict>${vml}</w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
}
/** A rectangle that is a text box (`wps:txbx`, with or without words), written as Word writes it, with the VML text box as Fallback. */
export const textBoxRect = (words = ''): string => boxHolding(`<w:p>${words ? `<w:r><w:t>${esc(words)}</w:t></w:r>` : ''}</w:p>`);
/** A pen-ink block: `mc:AlternateContent` whose Choice `Requires="wpi"` holds the ink drawing (the strokes are in a part of the package) and whose Fallback holds a VML picture (a PNG of the strokes, relationship `rid`). */
export const inkRun = (rid: string, n = 1): string => `<w:r><mc:AlternateContent><mc:Choice Requires="wpi"><w:drawing><wp:anchor><wp:extent cx="500000" cy="300000"/><wp:docPr id="${120 + n}" name="Ink ${n}"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingInk"><w14:contentPart xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" bwMode="auto" r:id="rIdInk${n}"/></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape type="#_x0000_t75" style="width:40pt;height:24pt"><v:imagedata r:id="${rid}"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;

// ---------------------------------------------------------------- header and footer pictures
/** Add header / footer parts that each hold one picture (relationship `rid` in the part's own rels, pointing at `word/media/<media>`, which the package must already hold) to a package. A part named `header1` is a `w:hdr`, `footer1` a `w:ftr`. */
export function withHeaderPictures(docx: Uint8Array, parts: Array<{ part: string; media: string; rid?: string; unused?: boolean }>): Uint8Array {
  const z = unzipSync(docx);
  for (const p of parts) {
    const rid = p.rid ?? 'rIdHf1'; const tag = p.part.startsWith('footer') ? 'ftr' : 'hdr';
    z[`word/${p.part}.xml`] = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?><w:${tag} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:p><w:r><w:t>Page</w:t></w:r>${p.unused ? '' : `<w:r>${picDrawing(rid)}</w:r>`}</w:p></w:${tag}>`);
    z[`word/_rels/${p.part}.xml.rels`] = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${p.media}"/></Relationships>`);
  }
  return zipSync(z, { level: 1 });
}
