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
export interface GroupPic { rid: string; off?: [number, number]; ext?: [number, number]; alt?: string }
/** The drawing of a Word drawing group (`wpg:wgp`) in a 1000 x 500 child space: every picture is a `pic:pic` with its own offset and extent (omit `off` / `ext` for a picture without them; `noSpace` leaves the group without chOff / chExt). */
export function groupDrawing(pics: GroupPic[], o: { noSpace?: boolean; alt?: string } = {}): string {
  const body = pics.map((p, i) => `<pic:pic ${PIC_NS}><pic:nvPicPr><pic:cNvPr id="${50 + i}" name="g${i}"${p.alt ? ` descr="${esc(p.alt)}"` : ''}/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${p.rid}"/></pic:blipFill><pic:spPr>${p.off && p.ext ? `<a:xfrm><a:off x="${p.off[0]}" y="${p.off[1]}"/><a:ext cx="${p.ext[0]}" cy="${p.ext[1]}"/></a:xfrm>` : ''}</pic:spPr></pic:pic>`).join('');
  const space = o.noSpace ? '' : '<a:chOff x="0" y="0"/><a:chExt cx="1000" cy="500"/>';
  return `<w:drawing><wp:inline><wp:extent cx="1000" cy="500"/><wp:docPr id="9" name="Group"${o.alt ? ` descr="${esc(o.alt)}"` : ''}/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp ${WPG_NS}><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="500"/>${space}</a:xfrm></wpg:grpSpPr>${body}</wpg:wgp></a:graphicData></a:graphic></wp:inline></w:drawing>`;
}
/** A paragraph holding a drawing group, optionally with text before it. */
export function groupPara(pics: GroupPic[], o: { text?: string; noSpace?: boolean; alt?: string } = {}): string {
  return `<w:p>${o.text ? `<w:r><w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>` : ''}<w:r>${groupDrawing(pics, o)}</w:r></w:p>`;
}
/** The shape a file saved by Word writes: `mc:AlternateContent` with the group in the `Choice` and the same pictures as VML (`v:group` / `v:imagedata`, the same relationship ids) in the `Fallback`; `fallbackText` puts a text box with that text in the Fallback. */
export function groupAlternateContent(pics: GroupPic[], o: { text?: string; fallbackText?: string } = {}): string {
  const vml = pics.map((p) => `<v:shape type="#_x0000_t75"><v:imagedata r:id="${p.rid}"/></v:shape>`).join('');
  const tb = o.fallbackText ? `<v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>${esc(o.fallbackText)}</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape>` : '';
  return `<w:p>${o.text ? `<w:r><w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>` : ''}<w:r><mc:AlternateContent><mc:Choice Requires="wpg">${groupDrawing(pics)}</mc:Choice><mc:Fallback><w:pict><v:group id="g1" style="width:100pt;height:50pt">${vml}${tb}</v:group></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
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
