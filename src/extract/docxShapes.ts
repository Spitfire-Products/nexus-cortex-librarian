// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Pictures the converter (mammoth) never places, for the picture option only: pictures inside TEXT BOXES, SHAPES FILLED WITH A PICTURE, pictures inside `mc:AlternateContent` whose `Choice` the converter does not read, and VML pictures (`w:pict > v:shape > v:imagedata`). The converter reads, of an `mc:AlternateContent`, only its `Fallback`; of a drawing it reads only a plain `pic:pic` (a text box's `w:txbxContent` and a shape's `a:blipFill` are not visited); and a VML picture comes back as a loose element between the body's paragraphs, which nothing places. Like docxGroups.ts this rewrites the text of word/document.xml (the guarded copy only): each such picture is added ONCE as an ordinary inline drawing right after the element that hosts it (so it sits in the host paragraph, after the pictures that come before it there), and the copies the converter would read (the Fallback's, the VML's) are taken out, so a picture is never returned twice. The kind of a picture travels in a `nxm:KINDS|` prefix of the drawing's description (`t` text box, `s` shape fill), read and removed by the image hook. Text is never touched. Pure string code, no `node:` module (it runs in the browser entry). */
import { altParts, attrOf, docxTestHooks, DRAWING_NS, escAttr, findClose, rangesOf, shapeFill, stripEmitted, stripPictureCopies } from './docxGroups.js';
import { blipFillAround, cropOf, placedOf, viewOfDrawing, viewToken, wrapOf, type PictureView } from './docxView.js';

/** The prefix marker a lifted picture's description carries. */
export const MARK_TOKEN = /^nxm:([ts]+)\|/;
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';

interface Pic { rid: string; alt: string; at: number; kinds: string; /** The view token (`nxv:...|`) the picture carries with the option `imageDetail`; '' or absent otherwise. */ view?: string }

/** The relationship ids a `.rels` part declares. */
export function relationshipIds(relsXml: string): Set<string> {
  const ids = new Set<string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) { const id = attrOf(m[0], 'Id'); if (id !== undefined) ids.add(id); }
  return ids;
}

/** Remove every `a:blip r:embed`, `v:imagedata r:id` and `v:fill r:id` whose relationship is not declared (the converter fails on the first one). Returns the text and the missing ids. */
export function dropDanglingPictures(xml: string, ok: Set<string>): { xml: string; missing: Set<string> } {
  const missing = new Set<string>();
  if (!/<(a:blip|v:imagedata|v:fill)(?=[\s/>])/.test(xml)) return { xml, missing };
  let out = ''; let pos = 0; const re = /<(a:blip|v:imagedata|v:fill)(?=[\s/>])[^>]*>/g; let m: RegExpExecArray | null;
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
/** The own Choice or Fallback of one `mc:AlternateContent` text ('' when it has none); a nested element's is never taken for it. */
const acPart = (seg: string, name: 'mc:Choice' | 'mc:Fallback'): string => { const r = altParts(seg)[name === 'mc:Choice' ? 'choice' : 'fallback']; return r ? seg.slice(r[0], r[1]) : ''; };
/** The pictures of one `w:drawing` that holds a plain `pic:pic` (a picture nested in a drawing's text box included). */
function drawingPics(seg: string, at: number, kinds: string, detail = false): Pic[] {
  if (!seg.includes('<pic:pic')) return [];
  const alt = docPrAlt(seg); const out: Pic[] = [];
  for (const b of seg.matchAll(/<a:blip\b[^>]*>/g)) {
    const rid = attrOf(b[0], 'r:embed'); if (!rid) continue;
    const p: Pic = { rid, alt, at, kinds };
    if (detail) { const v: PictureView = viewOfDrawing(seg); const c = cropOf(blipFillAround(seg, b.index!)); if (c.crop) v.crop = c.crop; else delete v.crop; if (c.flags) v.flags = c.flags; else delete v.flags; const t = viewToken(v); if (t) p.view = t; }   // each picture of the drawing has its own crop; the drawing has one extent and one wrap
    out.push(p);
  }
  return out;
}
const vmlPics = (seg: string, at: number, kinds: string): Pic[] => [...seg.matchAll(/<v:imagedata\b[^>]*>/g)].flatMap((b) => { const rid = attrOf(b[0], 'r:id'); return rid ? [{ rid, alt: attrOf(b[0], 'o:title') ?? '', at, kinds }] : []; });

/** Pictures inside the content of a text box (any of its drawings, AlternateContent copies counted once, VML pictures). */
function picturesIn(c: string, at: number, detail = false): Pic[] {
  const out: Pic[] = []; const re = /<(mc:AlternateContent|w:drawing|w:pict)(?=[\s/>])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(c))) {
    const end = findClose(c, m[1]!, m.index); if (end < 0) break; const seg = c.slice(m.index, end); re.lastIndex = end;
    if (m[1] === 'w:drawing') out.push(...drawingPics(seg, at, 't', detail));
    else if (m[1] === 'w:pict') out.push(...vmlPics(seg, at, 't'));
    else { const ch = acPart(seg, 'mc:Choice'); const d = rangesOf(ch, 'w:drawing').flatMap(([s, e]) => drawingPics(ch.slice(s, e), at, 't', detail)); out.push(...(d.length ? d : vmlPics(acPart(seg, 'mc:Fallback'), at, 't'))); }
  }
  return out;
}

const inline = (p: Pic): string => `<w:drawing><wp:inline${docxTestHooks.undeclaredNs ? '' : ' ' + DRAWING_NS}><wp:docPr id="0" name="nxm" descr="${p.kinds ? `nxm:${p.kinds}|` : ''}${p.view ?? ''}${escAttr(p.alt)}"/><a:graphic><a:graphicData uri="${PIC_NS}"><pic:pic xmlns:pic="${PIC_NS}"><pic:blipFill><a:blip r:embed="${p.rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;

/** The pictures a host element carries that the converter does not place, and the host text with the copies the converter would read taken out; undefined when there is nothing to lift. */
function liftHost(seg: string, kind: string, detail = false): { pics: Pic[]; text: string } | undefined {
  if (kind === 'w:pict') {
    const boxes = rangesOf(seg, 'w:txbxContent'); const pics: Pic[] = [];
    for (const b of seg.matchAll(/<v:imagedata\b[^>]*>/g)) { const rid = attrOf(b[0], 'r:id'); if (rid) pics.push({ rid, alt: attrOf(b[0], 'o:title') ?? '', at: b.index!, kinds: boxes.some(([s, e]) => b.index! > s && b.index! < e) ? 't' : '' }); }
    for (const d of rangesOf(seg, 'w:drawing')) if (boxes.some(([s, e]) => d[0] > s && d[0] < e)) pics.push(...drawingPics(seg.slice(d[0], d[1]), d[0], 't', detail));
    // a VML shape (a text box, a rectangle) filled with a picture: `v:fill type="frame"` (or `tile`) with `r:id`. The converter reads `v:imagedata` only, so the picture is added like a DrawingML picture fill (`shapeFill`)
    for (const f of seg.matchAll(/<v:fill\b[^>]*>/g)) {
      const rid = attrOf(f[0], 'r:id'); const type = attrOf(f[0], 'type');
      if (!rid || (type !== 'frame' && type !== 'tile') || pics.some((x) => x.rid === rid)) continue;
      const title = attrOf(f[0], 'o:title')?.trim();
      pics.push({ rid, alt: title ?? '', at: f.index!, kinds: boxes.some(([s, e]) => f.index! > s && f.index! < e) ? 'ts' : 's' });
    }
    return pics.length ? { pics: pics.sort((a, b) => a.at - b.at), text: stripEmitted(seg, new Set(pics.map((p) => p.rid))) } : undefined;
  }
  let src = seg; let isAc = false;
  if (kind === 'mc:AlternateContent') {
    isAc = true; src = acPart(seg, 'mc:Choice');
    if (!src) { const fb = acPart(seg, 'mc:Fallback'); if (seg.includes('<mc:Choice') || !fb.includes('<w:txbxContent')) return undefined; const r = liftHost(fb, 'w:pict', detail); return r && { pics: r.pics, text: seg.replace(fb, () => r.text) }; }
  }
  const boxes = rangesOf(src, 'w:txbxContent'); const inBox = (i: number): boolean => boxes.some(([s, e]) => i > s && i < e);
  const pics: Pic[] = [];
  for (const [s, e] of rangesOf(src, 'wps:wsp')) {
    if (inBox(s)) continue;
    const f = shapeFill(src.slice(s, e));
    if (f) {
      const p: Pic = { rid: f.rid, alt: docPrAlt(src) || f.alt || '', at: s, kinds: 's' };
      if (detail) { const c = cropOf(f.blipFill); const v: PictureView = {}; if (c.crop) v.crop = c.crop; if (c.flags) v.flags = c.flags; const pl = placedOf(src); if (pl) v.placed = pl; const w = wrapOf(src); if (w) v.wrap = w; const t = viewToken(v); if (t) p.view = t; }
      pics.push(p);
    }
  }
  for (const [s, e] of boxes) pics.push(...picturesIn(src.slice(s, e), s, detail));
  if (isAc && !pics.length) for (const [s, e] of rangesOf(src, 'w:drawing')) if (!inBox(s)) pics.push(...drawingPics(src.slice(s, e), s, '', detail));   // an AlternateContent that holds a plain picture: only its Fallback's VML copy is read, and that comes back unplaced
  if (!pics.length) return undefined;
  pics.sort((a, b) => a.at - b.at);
  if (!isAc) return { pics, text: seg };
  const [fs, fe] = altParts(seg).fallback ?? [-1, -1];   // the element's OWN Fallback (not the Fallback of a picture that is itself an AlternateContent inside its Choice)
  return { pics, text: fe > fs && fs >= 0 ? seg.slice(0, fs) + stripPictureCopies(seg.slice(fs, fe)) + seg.slice(fe) : seg };   // the Choice yielded pictures: every picture of the Fallback is a copy and goes
}

/** Pen ink (`mc:AlternateContent` whose Choice `Requires` the ink namespace `wpi`): the Fallback holds a PNG of the strokes, which is a mark and not a picture of the document, so its picture is taken out of the converter's copy (it is never returned, in the text body or in a table cell). */
export function dropInkFallbackPictures(xml: string): string {
  if (!/Requires\s*=\s*["'][^"']*\bwpi\b/.test(xml)) return xml;
  let out = ''; let pos = 0; const re = /<mc:AlternateContent(?=[\s>/])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const end = findClose(xml, 'mc:AlternateContent', m.index); if (end < 0) break;
    const seg = xml.slice(m.index, end); const parts = altParts(seg); if (!parts.choice || !parts.fallback) continue;
    if (!/\bRequires\s*=\s*["'][^"']*\bwpi\b/.test(/^<mc:Choice[^>]*>/.exec(seg.slice(parts.choice[0]))?.[0] ?? '')) continue;
    out += xml.slice(pos, m.index) + seg.slice(0, parts.fallback[0]) + stripPictureCopies(seg.slice(...parts.fallback)) + seg.slice(parts.fallback[1]); pos = end; re.lastIndex = end;
  }
  return pos ? out + xml.slice(pos) : xml;
}

/** Add the pictures the converter does not place (see the file header). `xml` is returned unchanged when there are none. */
export function liftPictures(xml: string, detail = false): { xml: string; lifted: number } {
  if (!/<(w:txbxContent|wps:wsp|v:imagedata|v:fill|mc:AlternateContent)/.test(xml)) return { xml, lifted: 0 };
  let out = ''; let pos = 0; let lifted = 0; const re = /<(mc:AlternateContent|w:drawing|w:pict)(?=[\s/>])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const end = findClose(xml, m[1]!, m.index); if (end < 0) break;
    const seg = xml.slice(m.index, end); re.lastIndex = end;
    if (seg.includes('<wpg:wgp')) continue;   // a drawing group: docxGroups.ts has read its pictures
    const r = liftHost(seg, m[1]!, detail); if (!r) continue;
    out += xml.slice(pos, m.index) + r.text + r.pics.map(inline).join(''); pos = end; lifted += r.pics.length;
  }
  return lifted ? { xml: out + xml.slice(pos), lifted } : { xml, lifted: 0 };
}
