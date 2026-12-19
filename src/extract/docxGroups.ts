// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Word drawing groups (`<wpg:wgp>` holding several `<pic:pic>`), for the picture option only. The converter (mammoth) reads only the `pic:pic` that is a direct child of a drawing's `graphicData`, so the pictures of a group are never visited, and for `mc:AlternateContent` it reads only the `mc:Fallback`. This module rewrites the text of word/document.xml (the guarded copy that goes to the converter, never the original) so that each picture of a group becomes an ordinary inline drawing, in order, in the group's own paragraph; the group's place and the picture's box inside it travel in a `nxg:ID:INDEX|` prefix of the drawing's description, which the image hook reads and removes. An `mc:AlternateContent` whose `Choice` holds a group keeps its text (a text box in the `Fallback` is still read) but its `Fallback` pictures are dropped, so each picture is returned once. Pure string code, no `node:` module (it runs in the browser entry). */

export interface GroupBox { x: number; y: number; w: number; h: number }
export interface GroupRec { id: number; count: number; boxes: Array<GroupBox | undefined> }
export interface FlattenResult { xml: string; groups: GroupRec[]; /** Drawing groups that reference embedded pictures but in which no picture element was recognised. */ unread: number; /** The relationship ids of those unread pictures. */ unreadRids: string[] }

/** The prefix marker a flattened picture's description carries. */
export const GROUP_TOKEN = /^nxg:(\d+):(\d+)\|/;

import { altParts, attrOf, findClose, rangesOf } from './docxXml.js';
import { blipFillAround, cropOf, placedOf, viewToken, wrapOf, type Crop, type PictureView } from './docxView.js';
export { altParts, attrOf, findClose, rangesOf };

/** Test-only switches (not exported by the package entries). `plainOnly`: read the pictures the way 0.2.6 did, without the shape reader. `undeclaredNs`: write the pictures the shape reader adds without declaring the DrawingML prefixes (the way 0.2.7 wrote them), to prove the plain-reading guard. */
export const docxTestHooks = { plainOnly: false, undeclaredNs: false };

/** Take out of a text the copies of pictures this reader has itself emitted (`emitted` = their relationship ids): VML pictures and drawings holding a plain picture. A copy whose relationship id was not emitted is left where it is, for the converter to read as it always did. */
export function stripEmitted(s: string, emitted: Set<string>): string {
  let out = s.replace(/<v:imagedata(?=[\s/>])[^>]*?(?:\/>|>\s*<\/v:imagedata>|>)/g, (t) => { const rid = attrOf(t, 'r:id'); return rid !== undefined && emitted.has(rid) ? '' : t; });
  const ds = rangesOf(out, 'w:drawing').filter(([a, b]) => {
    const seg = out.slice(a, b); if (!seg.includes('<pic:pic')) return false;
    const rids = [...seg.matchAll(/<a:blip\b[^>]*>/g)].map((m) => attrOf(m[0], 'r:embed')); return rids.length > 0 && rids.every((r) => r !== undefined && emitted.has(r));
  });
  for (let i = ds.length - 1; i >= 0; i--) out = out.slice(0, ds[i]![0]) + out.slice(ds[i]![1]);
  return out;
}

/** The Fallback of an `mc:AlternateContent` whose Choice has yielded pictures, without any picture element: every VML picture (`v:imagedata`) and every drawing that holds a picture (`pic:pic`), whatever relationship id or bytes it names. The Fallback is the same content again for old readers, so a picture there is a copy of one in the Choice (Word may give the copy a relationship id of its own, or a second file with the same bytes) and is never read for pictures. The words of the Fallback stay. A picture of the Fallback that is NOT a copy (other bytes) is still found by the plain-reading guard in docx.ts, as before. */
export function stripPictureCopies(s: string): string {
  let out = s.replace(/<v:imagedata(?=[\s/>])[^>]*?(?:\/>|>\s*<\/v:imagedata>|>)/g, '');
  const ds = rangesOf(out, 'w:drawing').filter(([a, b]) => out.slice(a, b).includes('<pic:pic'));
  for (let i = ds.length - 1; i >= 0; i--) out = out.slice(0, ds[i]![0]) + out.slice(ds[i]![1]);
  return out;
}

export const escAttr = (s: string): string => s.replace(/"/g, '&quot;');
/** The namespaces an inline drawing this reader writes needs. Word's document root does NOT declare `a` (nor `pic`): every drawing declares them on itself, and the converter resolves a prefix only where it is declared, so a drawing written without them is read as nothing. */
export const DRAWING_NS = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const num = (v: string | undefined): number | undefined => { if (v === undefined) return undefined; const n = Number(v); return Number.isFinite(n) ? n : undefined; };
const round = (n: number): number => Math.round(n * 1e6) / 1e6;


function box(pic: string, space: { ox: number; oy: number; cx: number; cy: number } | undefined): GroupBox | undefined {
  if (!space) return undefined;
  const sp = /<pic:spPr\b[\s\S]*?<\/pic:spPr>/.exec(pic)?.[0]; if (!sp) return undefined;
  const off = /<a:off\b[^>]*>/.exec(sp)?.[0]; const ext = /<a:ext\b[^>]*>/.exec(sp)?.[0]; if (!off || !ext) return undefined;
  const x = num(attrOf(off, 'x')), y = num(attrOf(off, 'y')), w = num(attrOf(ext, 'cx')), h = num(attrOf(ext, 'cy'));
  if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
  return { x: round((x - space.ox) / space.cx), y: round((y - space.oy) / space.cy), w: round(w / space.cx), h: round(h / space.cy) };
}

const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
/** A `pic:pic` element text with the picture namespace declared on it (the converter needs the prefix declared; the document root does not declare it). */
export function withPicNs(t: string): string { return /^<pic:pic\b[^>]*\bxmlns:pic=/.test(t) ? t : t.replace(/^<pic:pic/, `<pic:pic xmlns:pic="${PIC_NS}"`); }
/** A picture-filled shape (`wps:wsp` whose `wps:spPr` carries `a:blipFill > a:blip r:embed`) as a `pic:pic` the converter reads (its shape properties kept for the box), with the shape's own description. Undefined when the fill is not an embedded picture. */
export function shapeFill(wsp: string): { pic: string; rid: string; alt?: string; blipFill: string } | undefined {
  const so = /<wps:spPr(?=[\s>])(?![^>]*\/>)[^>]*>/.exec(wsp); if (!so) return undefined;
  const se = findClose(wsp, 'wps:spPr', so.index); if (se < 0) return undefined;
  const sp = wsp.slice(so.index, se); const bf = /<a:blipFill(?=[\s>])[\s\S]*?<\/a:blipFill>/.exec(sp)?.[0]; if (!bf) return undefined;
  const rid = attrOf(/<a:blip\b[^>]*>/.exec(bf)?.[0] ?? '', 'r:embed'); if (!rid) return undefined;
  const np = /<wps:cNvPr\b[^>]*>/.exec(wsp)?.[0] ?? ''; const alt = attrOf(np, 'descr')?.trim() ? attrOf(np, 'descr')! : attrOf(np, 'title')?.trim() ? attrOf(np, 'title')! : undefined;
  const spPic = sp.replace(/<(\/?)wps:spPr(?=[\s/>])/g, '<$1pic:spPr').replace(/<a:blipFill[\s\S]*?<\/a:blipFill>/, '');
  return { pic: `<pic:pic xmlns:pic="${PIC_NS}"><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill>${spPic}</pic:pic>`, rid, blipFill: bf, ...(alt ? { alt } : {}) };
}
/** A `wpg:pic` element rewritten as the DrawingML `pic:pic` the converter reads (same children, picture namespace). */
function asPicPic(xml: string, name: string): string {
  if (name === 'pic:pic') return xml;
  const t = xml.replace(/<(\/?)wpg:(pic|nvPicPr|cNvPr|cNvPicPr|blipFill|spPr)(?=[\s/>])/g, '<$1pic:$2');
  return withPicNs(t);
}

/** The view token of one picture of a group (option `imageDetail`): its crop from its own blip fill, the size it is placed at (its box in the group times the group's extent) and the group's wrap. */
function memberView(p: { xml: string; fill?: string }, box: GroupBox | undefined, d: string): string {
  const fill = p.fill ?? (() => { const at = p.xml.search(/<a:blip(?=[\s>/])/); return at >= 0 ? blipFillAround(p.xml, at) : ''; })();
  const c = fill ? cropOf(fill) : { flags: '' } as { crop?: Crop; flags: string };
  const v: PictureView = {}; if (c.crop) v.crop = c.crop; if (c.flags) v.flags = c.flags;
  const g = placedOf(d); if (g && box) v.placed = { wMm: Math.round(box.w * g.wMm * 10) / 10, hMm: Math.round(box.h * g.hMm * 10) / 10 };
  const w = wrapOf(d); if (w) v.wrap = w;
  return viewToken(v);
}

/** One drawing that holds a group -> one inline drawing per picture. Returns undefined when it holds no picture. */
function flattenDrawing(d: string, id: number, detail = false): { drawings: string[]; rec: GroupRec } | undefined {
  const docPr = /<wp:docPr\b[^>]*>/.exec(d)?.[0] ?? '';
  const groupAlt = attrOf(docPr, 'descr')?.trim() ? attrOf(docPr, 'descr')! : attrOf(docPr, 'title') ?? '';
  const grp = /<wpg:grpSpPr\b[\s\S]*?<\/wpg:grpSpPr>/.exec(d)?.[0] ?? '';
  const chOff = /<a:chOff\b[^>]*>/.exec(grp)?.[0]; const chExt = /<a:chExt\b[^>]*>/.exec(grp)?.[0];
  let space: { ox: number; oy: number; cx: number; cy: number } | undefined;
  if (chOff && chExt) { const ox = num(attrOf(chOff, 'x')), oy = num(attrOf(chOff, 'y')), cx = num(attrOf(chExt, 'cx')), cy = num(attrOf(chExt, 'cy')); if (ox !== undefined && oy !== undefined && cx && cy && cx > 0 && cy > 0) space = { ox, oy, cx, cy }; }
  const boxes = rangesOf(d, 'w:txbxContent'); const inBox = (i: number): boolean => boxes.some(([a, b]) => i > a && i < b);   // a picture inside a text box of the group
  const pics: Array<{ xml: string; depth: number; boxXml: string; shape?: boolean; alt?: string; tb?: boolean; fill?: string }> = [];
  // A picture of a group is a DrawingML picture (`pic:pic`); a group written with the group namespace's own picture element (`wpg:pic`) is read the
  // same way. A group inside the group (`wpg:grpSp`) is one level deeper: its pictures are returned, without a box.
  // A shape whose fill is a picture (`wps:wsp` with `a:blipFill` in its shape properties) is one picture too. A `wpg:pic` that WRAPS a `pic:pic` (a hand-built shape) is read through the inner picture.
  const re = /<(\/?)(wpg:wgp|wpg:grpSp|pic:pic|wpg:pic|wps:wsp)(?=[\s/>])[^>]*?(\/?)>/g; let depth = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    if (m[2] === 'wpg:wgp' || m[2] === 'wpg:grpSp') { if (m[1]) depth--; else if (!m[3]) depth++; continue; }
    if (m[1] || m[3]) continue;
    const end = findClose(d, m[2]!, m.index); if (end < 0) break;
    const seg = d.slice(m.index, end);
    if (m[2] === 'wps:wsp') { const sp = shapeFill(seg); if (sp && !inBox(m.index)) pics.push({ xml: sp.pic, depth, boxXml: sp.pic, shape: true, fill: sp.blipFill, ...(sp.alt ? { alt: sp.alt } : {}) }); continue; }   // the shape's own fill; the pictures of its text box are found as the scan goes on inside it
    re.lastIndex = end;
    if (m[2] === 'wpg:pic') {
      const is = /<pic:pic(?=[\s/>])/.exec(seg); const ie = is ? findClose(seg, 'pic:pic', is.index) : -1;
      if (is && ie > 0) {
        const inner = withPicNs(seg.slice(is.index, ie)); const own = /<pic:spPr\b[\s\S]*?<\/pic:spPr>/.exec(inner)?.[0];
        const outerSp = /<wpg:spPr(?=[\s>])(?![^>]*\/>)[^>]*>[\s\S]*?<\/wpg:spPr>/.exec(seg)?.[0];
        const outerAlt = attrOf(/<wpg:cNvPr\b[^>]*>/.exec(seg)?.[0] ?? '', 'descr');
        pics.push({ xml: inner, depth, boxXml: own && /<a:off\b/.test(own) ? inner : outerSp ? outerSp.replace(/wpg:spPr/g, 'pic:spPr') : inner, ...(outerAlt?.trim() ? { alt: outerAlt } : {}) });
        continue;
      }
    }
    const x = asPicPic(seg, m[2]!); pics.push({ xml: x, depth, boxXml: x, ...(inBox(m.index) ? { tb: true } : {}) });
  }
  if (!pics.length) return undefined;
  const rec: GroupRec = { id, count: pics.length, boxes: [] };
  const drawings = pics.map((p, i) => {
    rec.boxes.push(p.depth === 1 && !p.tb ? box(p.boxXml, space) : undefined);   // a picture in a group inside the group has offsets in that inner group's own space: no box
    const own = /<pic:cNvPr\b[^>]*>/.exec(p.xml)?.[0] ?? '';
    const alt = attrOf(own, 'descr')?.trim() ? attrOf(own, 'descr')! : attrOf(own, 'title')?.trim() ? attrOf(own, 'title')! : p.alt ?? groupAlt;
    return `<w:drawing><wp:inline ${DRAWING_NS}><wp:docPr id="0" name="nxg" descr="nxg:${id}:${i}|${p.shape || p.tb ? `nxm:${p.shape ? 's' : ''}${p.tb ? 't' : ''}|` : ''}${detail ? memberView(p, rec.boxes[i], d) : ''}${escAttr(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${p.xml}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  });
  return { drawings, rec };
}

/** Rewrite the groups of a word/document.xml text (see the file header). `xml` is returned unchanged when there is no group with a picture. */
export function flattenGroups(xml: string, detail = false): FlattenResult {
  if (!xml.includes('<wpg:wgp')) return { xml, groups: [], unread: 0, unreadRids: [] };
  const groups: GroupRec[] = []; let out = ''; let pos = 0; let unread = 0; const unreadRids: string[] = [];
  const ridsOf = (seg: string): string[] => [...seg.matchAll(/(?<![\w:.-])r:embed\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((x) => (x[1] ?? x[2])!);
  const embeds = (seg: string): number => (seg.match(/(?<![\w:.-])r:embed\s*=/g) ?? []).length;
  const re = /<(w:drawing|mc:AlternateContent)(?=[\s>])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const name = m[1]!; const end = findClose(xml, name, m.index); if (end < 0) break;
    const seg = xml.slice(m.index, end);
    if (!seg.includes('<wpg:wgp')) { if (name === 'w:drawing') re.lastIndex = end; continue; }   // an AlternateContent without a group may still hold a drawing with one: look inside it
    if (name === 'w:drawing') {
      const f = flattenDrawing(seg, groups.length + 1, detail); re.lastIndex = end;
      if (!f) { unread += embeds(seg); unreadRids.push(...ridsOf(seg)); continue; }
      groups.push(f.rec); out += xml.slice(pos, m.index) + f.drawings.join(''); pos = end; continue;
    }
    // mc:AlternateContent: only when its Choice holds the group
    const parts = altParts(seg); const choice = parts.choice ? seg.slice(parts.choice[0], parts.choice[1]) : '';
    if (!choice.includes('<wpg:wgp')) continue;
    re.lastIndex = end;
    const drawings: string[] = []; const dre = /<w:drawing(?=[\s>])/g; let dm: RegExpExecArray | null;
    while ((dm = dre.exec(choice))) {
      const de = findClose(choice, 'w:drawing', dm.index); if (de < 0) break;
      dre.lastIndex = de; const dseg = choice.slice(dm.index, de);
      if (!dseg.includes('<wpg:wgp')) continue;
      const f = flattenDrawing(dseg, groups.length + 1, detail); if (!f) { unread += embeds(dseg); unreadRids.push(...ridsOf(dseg)); continue; }
      groups.push(f.rec); drawings.push(...f.drawings);
    }
    if (!drawings.length) continue;
    // keep the Fallback's text (a text box is still read); its pictures are the same pictures
    const [fs, fe] = parts.fallback ?? [-1, -1];
    const kept = fs >= 0 && fe > fs ? seg.slice(0, fs) + stripPictureCopies(seg.slice(fs, fe)) + seg.slice(fe) : seg;   // the Choice yielded pictures: the Fallback's pictures are copies of them and go (its text stays)
    out += xml.slice(pos, m.index) + drawings.join('') + kept; pos = end;
  }
  return { xml: out + xml.slice(pos), groups, unread, unreadRids };
}
