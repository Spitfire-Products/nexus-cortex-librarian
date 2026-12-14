// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Pictures the converter (mammoth) never places, for the picture option only: pictures inside TEXT BOXES, SHAPES FILLED WITH A PICTURE, pictures inside `mc:AlternateContent` whose `Choice` the converter does not read, and VML pictures (`w:pict > v:shape > v:imagedata`). The converter reads, of an `mc:AlternateContent`, only its `Fallback`; of a drawing it reads only a plain `pic:pic` (a text box's `w:txbxContent` and a shape's `a:blipFill` are not visited); and a VML picture comes back as a loose element between the body's paragraphs, which nothing places. Like docxGroups.ts this rewrites the text of word/document.xml (the guarded copy only): each such picture is added ONCE as an ordinary inline drawing right after the element that hosts it (so it sits in the host paragraph, after the pictures that come before it there), and the copies the converter would read (the Fallback's, the VML's) are taken out, so a picture is never returned twice. The kind of a picture travels in a `nxm:KINDS|` prefix of the drawing's description (`t` text box, `s` shape fill), read and removed by the image hook. Text is never touched. Pure string code, no `node:` module (it runs in the browser entry). */
import { attrOf, escAttr, findClose, shapeFill } from './docxGroups.js';

/** The prefix marker a lifted picture's description carries. */
export const MARK_TOKEN = /^nxm:([ts]+)\|/;
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';

interface Pic { rid: string; alt: string; at: number; kinds: string }

/** The relationship ids a `.rels` part declares. */
export function relationshipIds(relsXml: string): Set<string> {
  const ids = new Set<string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) { const id = attrOf(m[0], 'Id'); if (id !== undefined) ids.add(id); }
  return ids;
}

/** Remove every `a:blip r:embed` and `v:imagedata r:id` whose relationship is not declared (the converter fails on the first one). Returns the text and the missing ids. */
export function dropDanglingPictures(xml: string, ok: Set<string>): { xml: string; missing: Set<string> } {
  const missing = new Set<string>();
  if (!/<(a:blip|v:imagedata)(?=[\s/>])/.test(xml)) return { xml, missing };
  let out = ''; let pos = 0; const re = /<(a:blip|v:imagedata)(?=[\s/>])[^>]*>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const rid = attrOf(m[0], m[1] === 'a:blip' ? 'r:embed' : 'r:id');
    if (!rid || ok.has(rid)) continue;
    missing.add(rid);
    const end = m[0].endsWith('/>') ? m.index + m[0].length : findClose(xml, m[1]!, m.index);
    const cut = end > 0 ? end : m.index + m[0].length;
    out += xml.slice(pos, m.index); pos = cut; re.lastIndex = cut;
  }
  return { xml: out + xml.slice(pos), missing };
}

const docPrAlt = (s: string): string => { const t = /<wp:docPr\b[^>]*>/.exec(s)?.[0] ?? ''; return attrOf(t, 'descr')?.trim() ? attrOf(t, 'descr')! : attrOf(t, 'title') ?? ''; };
const partOf = (seg: string, name: string): string => { const i = seg.search(new RegExp(`<${name}(?=[\\s>/])`)); if (i < 0) return ''; const e = findClose(seg, name, i); return e > i ? seg.slice(i, e) : ''; };
/** Outermost ranges of an element name inside a text. */
function rangesOf(s: string, name: string): Array<[number, number]> {
  const out: Array<[number, number]> = []; const re = new RegExp(`<${name}(?=[\\s>/])`, 'g'); let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { const e = findClose(s, name, m.index); if (e < 0) break; out.push([m.index, e]); re.lastIndex = e; }
  return out;
}
/** The pictures of one `w:drawing` that holds a plain `pic:pic` (a picture nested in a drawing's text box included). */
function drawingPics(seg: string, at: number, kinds: string): Pic[] {
  if (!seg.includes('<pic:pic')) return [];
  const alt = docPrAlt(seg); const out: Pic[] = [];
  for (const b of seg.matchAll(/<a:blip\b[^>]*>/g)) { const rid = attrOf(b[0], 'r:embed'); if (rid) out.push({ rid, alt, at, kinds }); }
  return out;
}
const vmlPics = (seg: string, at: number, kinds: string): Pic[] => [...seg.matchAll(/<v:imagedata\b[^>]*>/g)].flatMap((b) => { const rid = attrOf(b[0], 'r:id'); return rid ? [{ rid, alt: attrOf(b[0], 'o:title') ?? '', at, kinds }] : []; });

/** Pictures inside the content of a text box (any of its drawings, AlternateContent copies counted once, VML pictures). */
function picturesIn(c: string, at: number): Pic[] {
  const out: Pic[] = []; const re = /<(mc:AlternateContent|w:drawing|w:pict)(?=[\s/>])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(c))) {
    const end = findClose(c, m[1]!, m.index); if (end < 0) break; const seg = c.slice(m.index, end); re.lastIndex = end;
    if (m[1] === 'w:drawing') out.push(...drawingPics(seg, at, 't'));
    else if (m[1] === 'w:pict') out.push(...vmlPics(seg, at, 't'));
    else { const d = rangesOf(partOf(seg, 'mc:Choice'), 'w:drawing').flatMap(([s, e]) => drawingPics(partOf(seg, 'mc:Choice').slice(s, e), at, 't')); out.push(...(d.length ? d : vmlPics(partOf(seg, 'mc:Fallback'), at, 't'))); }
  }
  return out;
}

/** Take out of a text every picture the converter would read there (VML pictures; drawings holding a plain picture). */
function stripPictures(s: string): string {
  let out = s.replace(/<v:imagedata(?=[\s/>])[^>]*?(?:\/>|>\s*<\/v:imagedata>|>)/g, '');
  const ds = rangesOf(out, 'w:drawing').filter(([a, b]) => out.slice(a, b).includes('<pic:pic'));
  for (let i = ds.length - 1; i >= 0; i--) out = out.slice(0, ds[i]![0]) + out.slice(ds[i]![1]);
  return out;
}

const inline = (p: Pic): string => `<w:drawing><wp:inline><wp:docPr id="0" name="nxm" descr="${p.kinds ? `nxm:${p.kinds}|` : ''}${escAttr(p.alt)}"/><a:graphic><a:graphicData uri="${PIC_NS}"><pic:pic xmlns:pic="${PIC_NS}"><pic:blipFill><a:blip r:embed="${p.rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;

/** The pictures a host element carries that the converter does not place, and the host text with the copies the converter would read taken out; undefined when there is nothing to lift. */
function liftHost(seg: string, kind: string): { pics: Pic[]; text: string } | undefined {
  if (kind === 'w:pict') {
    const boxes = rangesOf(seg, 'w:txbxContent'); const pics: Pic[] = [];
    for (const b of seg.matchAll(/<v:imagedata\b[^>]*>/g)) { const rid = attrOf(b[0], 'r:id'); if (rid) pics.push({ rid, alt: attrOf(b[0], 'o:title') ?? '', at: b.index!, kinds: boxes.some(([s, e]) => b.index! > s && b.index! < e) ? 't' : '' }); }
    for (const d of rangesOf(seg, 'w:drawing')) if (boxes.some(([s, e]) => d[0] > s && d[0] < e)) pics.push(...drawingPics(seg.slice(d[0], d[1]), d[0], 't'));
    return pics.length ? { pics: pics.sort((a, b) => a.at - b.at), text: stripPictures(seg) } : undefined;
  }
  let src = seg; let isAc = false;
  if (kind === 'mc:AlternateContent') {
    isAc = true; src = partOf(seg, 'mc:Choice');
    if (!src) { const fb = partOf(seg, 'mc:Fallback'); if (seg.includes('<mc:Choice') || !fb.includes('<w:txbxContent')) return undefined; const r = liftHost(fb, 'w:pict'); return r && { pics: r.pics, text: seg.replace(fb, () => r.text) }; }
  }
  const boxes = rangesOf(src, 'w:txbxContent'); const inBox = (i: number): boolean => boxes.some(([s, e]) => i > s && i < e);
  const pics: Pic[] = [];
  for (const [s, e] of rangesOf(src, 'wps:wsp')) {
    if (inBox(s)) continue;
    const f = shapeFill(src.slice(s, e)); if (f) pics.push({ rid: f.rid, alt: docPrAlt(src) || f.alt || '', at: s, kinds: 's' });
  }
  for (const [s, e] of boxes) pics.push(...picturesIn(src.slice(s, e), s));
  if (isAc && !pics.length) for (const [s, e] of rangesOf(src, 'w:drawing')) if (!inBox(s)) pics.push(...drawingPics(src.slice(s, e), s, ''));   // an AlternateContent that holds a plain picture: only its Fallback's VML copy is read, and that comes back unplaced
  if (!pics.length) return undefined;
  pics.sort((a, b) => a.at - b.at);
  if (!isAc) return { pics, text: seg };
  const fs = seg.indexOf('<mc:Fallback'); const fe = fs >= 0 ? findClose(seg, 'mc:Fallback', fs) : -1;
  return { pics, text: fe > fs && fs >= 0 ? seg.slice(0, fs) + stripPictures(seg.slice(fs, fe)) + seg.slice(fe) : seg };
}

/** Add the pictures the converter does not place (see the file header). `xml` is returned unchanged when there are none. */
export function liftPictures(xml: string): { xml: string; lifted: number } {
  if (!/<(w:txbxContent|wps:wsp|v:imagedata|mc:AlternateContent)/.test(xml)) return { xml, lifted: 0 };
  let out = ''; let pos = 0; let lifted = 0; const re = /<(mc:AlternateContent|w:drawing|w:pict)(?=[\s/>])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const end = findClose(xml, m[1]!, m.index); if (end < 0) break;
    const seg = xml.slice(m.index, end); re.lastIndex = end;
    if (seg.includes('<wpg:wgp')) continue;   // a drawing group: docxGroups.ts has read its pictures
    const r = liftHost(seg, m[1]!); if (!r) continue;
    out += xml.slice(pos, m.index) + r.text + r.pics.map(inline).join(''); pos = end; lifted += r.pics.length;
  }
  return lifted ? { xml: out + xml.slice(pos), lifted } : { xml, lifted: 0 };
}
