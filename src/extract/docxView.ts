// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** How a Word picture is SHOWN, as data, for the option `imageDetail` only: the crop the author applied in Word (`a:srcRect`), the size it is placed at (`wp:extent`), whether it floats (`wp:anchor`) or sits in the text line (`wp:inline`), and the drawn shapes (arrows, lines, outline boxes) in its paragraph that this reader does not carry. The values travel from word/document.xml to the picture hook in a `nxv:` prefix of the picture's description, the channel docxGroups.ts and docxShapes.ts already use (the guarded copy only; the original is never changed; the prefix is read and removed by the hook). Nothing is drawn, cropped or measured here: only attributes are read. Pure string code, no `node:` module (it runs in the browser entry). */
import { altParts, attrOf, findClose, rangesOf } from './docxXml.js';
import { decodeEntities } from './xmlUtil.js';

/** The prefix marker a picture's description carries for the view: `nxv:CROP;PLACED;WRAP;SHAPES;FLAGS|`, each part `-` when unknown. */
export const VIEW_TOKEN = /^nxv:([^|]*)\|/;

export interface Crop { l: number; t: number; r: number; b: number }
export interface PictureView {
  crop?: Crop; placed?: { wMm: number; hMm: number }; wrap?: 'inline' | 'float'; shapes?: number;
  /** `n`: a crop value was negative (padding) and was read as 0; `d`: the crop leaves nothing and was ignored. */
  flags?: string;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * The crop of a picture from the `a:srcRect` of its `blipFill` (values in 1/1000 of a percent: 10000 = 10 %): the fraction of the stored picture cut from each side, 0..1, rounded to 4 places.
 * A negative value is padding (the picture is shown smaller than its frame): it cannot be applied as a crop, so it is read as 0 and flagged `n`. A crop whose two sides leave nothing (l + r >= 1 or t + b >= 1)
 * is ignored and flagged `d`. No `a:srcRect`, or all sides 0, gives no crop.
 */
export function cropOf(blipFill: string): { crop?: Crop; flags: string } {
  const tag = /<a:srcRect\b[^>]*>/.exec(blipFill)?.[0]; if (!tag) return { flags: '' };
  let neg = false; const v = (k: string): number => { const raw = attrOf(tag, k); if (raw === undefined) return 0; const n = Number(raw); if (!Number.isFinite(n)) return 0; if (n < 0) { neg = true; return 0; } return Math.min(1, n / 100000); };
  const c = { l: v('l'), t: v('t'), r: v('r'), b: v('b') };
  const flags = neg ? 'n' : '';
  if (c.l + c.r >= 1 || c.t + c.b >= 1) return { flags: flags + 'd' };
  if (!c.l && !c.t && !c.r && !c.b) return { flags };
  return { crop: { l: round4(c.l), t: round4(c.t), r: round4(c.r), b: round4(c.b) }, flags };
}

/** The size a drawing is placed at, in millimetres (`wp:extent`, EMU: 36,000 to the millimetre), rounded to 0.1. Absent when the extent is missing or not positive. */
export function placedOf(drawing: string): { wMm: number; hMm: number } | undefined {
  const tag = /<wp:extent\b[^>]*>/.exec(drawing)?.[0]; if (!tag) return undefined;
  const cx = Number(attrOf(tag, 'cx')), cy = Number(attrOf(tag, 'cy'));
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || cx <= 0 || cy <= 0) return undefined;
  const w = round1(cx / 36000), h = round1(cy / 36000);
  return w > 0 && h > 0 ? { wMm: w, hMm: h } : undefined;   // a size that rounds to nothing is no size
}
/** `inline` for a picture in the text line (`wp:inline`), `float` for one anchored to the page or paragraph (`wp:anchor`: beside text, behind or in front of it). Absent when the drawing is neither. */
export function wrapOf(drawing: string): 'inline' | 'float' | undefined {
  const a = drawing.search(/<wp:anchor(?=[\s>/])/), i = drawing.search(/<wp:inline(?=[\s>/])/);
  if (a >= 0 && (i < 0 || a < i)) return 'float'; if (i >= 0) return 'inline'; return undefined;
}

/** The `blipFill` text that holds the blip at `at` (`pic:blipFill` or `a:blipFill`), or ''. */
export function blipFillAround(seg: string, at: number): string {
  for (const name of ['pic:blipFill', 'a:blipFill', 'wpg:blipFill']) for (const [s, e] of rangesOf(seg, name)) if (at > s && at < e) return seg.slice(s, e);
  return '';
}

/** The token text of a view (`nxv:...|`), or '' when it holds nothing. */
export function viewToken(v: PictureView): string {
  const crop = v.crop ? `${v.crop.l},${v.crop.t},${v.crop.r},${v.crop.b}` : '-';
  const placed = v.placed ? `${v.placed.wMm},${v.placed.hMm}` : '-';
  const body = [crop, placed, v.wrap ?? '-', v.shapes ? String(v.shapes) : '-', v.flags || '-'].join(';');
  return body === '-;-;-;-;-' ? '' : `nxv:${body}|`;
}
/** The view a token carries. */
export function parseViewToken(body: string): PictureView {
  const [c, p, w, s, f] = body.split(';'); const v: PictureView = {};
  if (c && c !== '-') { const [l, t, r, b] = c.split(',').map(Number); if ([l, t, r, b].every((x) => Number.isFinite(x))) v.crop = { l: l!, t: t!, r: r!, b: b! }; }
  if (p && p !== '-') { const [w2, h2] = p.split(',').map(Number); if (Number.isFinite(w2) && Number.isFinite(h2)) v.placed = { wMm: w2!, hMm: h2! }; }
  if (w === 'inline' || w === 'float') v.wrap = w;
  if (s && s !== '-' && Number.isFinite(Number(s))) v.shapes = Number(s);
  if (f && f !== '-') v.flags = f;
  return v;
}

/** The view of one drawing that holds a plain picture (`wp:inline` / `wp:anchor` around `pic:pic`): the first picture's crop, the drawing's extent and wrap. */
export function viewOfDrawing(drawing: string): PictureView {
  if (!/<wp:extent(?=[\s/>])/.test(drawing)) return {};   // a drawing this reader wrote itself for a VML picture has no extent (a real one always has): nothing is known about it
  const at = drawing.search(/<a:blip(?=[\s>/])/); const fill = at >= 0 ? blipFillAround(drawing, at) : '';
  const c = fill ? cropOf(fill) : { flags: '' } as { crop?: Crop; flags: string };
  const v: PictureView = {}; if (c.crop) v.crop = c.crop; const p = placedOf(drawing); if (p) v.placed = p; const w = wrapOf(drawing); if (w) v.wrap = w; if (c.flags) v.flags = c.flags;
  return v;
}

// ---------------------------------------------------------------- drawn shapes (arrows, lines, outline boxes) and ink marks
const wordsIn = (s: string): string => [...s.matchAll(/<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => decodeEntities(m[1]!)).join('').trim();
const holdsPicture = (s: string): boolean => /<(a:blip|v:imagedata)\b/.test(s) || /<v:fill\b[^>]*\br:id=/.test(s);
/** A text box (a `wps:txbx` / `v:textbox`, empty or not) is read as text and a picture-filled shape as a picture: neither is a drawn shape that is lost. */
const carried = (seg: string): boolean => /<(wps:txbx|v:textbox)(?=[\s>/])/.test(seg) || rangesOf(seg, 'w:txbxContent').some(([s, e]) => wordsIn(seg.slice(s, e)) || holdsPicture(seg.slice(s, e))) || /<(a:blipFill|v:imagedata)\b/.test(seg) || /<v:fill\b[^>]*\btype\s*=\s*["'](frame|tile)["']/.test(seg);
const INK_URI = /wordprocessingInk|<w14:contentPart\b|<wpi:/;

/** The text of a paragraph without the `mc:Fallback` of every `mc:AlternateContent` that has a `mc:Choice` (the Fallback is the same drawing again for old readers), nested elements included. */
export function withoutFallbacks(p: string): string {
  if (!p.includes('<mc:Fallback')) return p;
  const cuts: Array<[number, number]> = []; const re = /<mc:AlternateContent(?=[\s>/])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(p))) {
    const end = findClose(p, 'mc:AlternateContent', m.index); if (end < 0) break;
    const parts = altParts(p.slice(m.index, end)); if (!parts.choice || !parts.fallback) continue;
    cuts.push([m.index + parts.fallback[0], m.index + parts.fallback[1]]);   // the scan goes on inside: a nested element is looked at too
  }
  if (!cuts.length) return p;
  cuts.sort((a, b) => a[0] - b[0]); let out = ''; let pos = 0;
  for (const [s, e] of cuts) { if (s < pos) { pos = Math.max(pos, e); continue; } out += p.slice(pos, s); pos = e; }
  return out + p.slice(pos);
}

/** The places (offsets in the text without Fallbacks) of the drawn shapes in one paragraph that nothing here carries: DrawingML shapes (`wps:wsp`) and connectors (`cxnSp`) that are neither a text box nor a picture fill, VML shapes (`v:line`, `v:rect`, `v:oval`, `v:roundrect`, `v:polyline`, `v:curve`, `v:arc`, `v:shape`) likewise, and pen-ink blocks (one mark each: the ink strokes are in a part this reader does not read, and the Fallback holds only a picture of them). A container (a group, a canvas, `v:group`) is not a shape. */
function drawnShapeAt(p: string): number[] {
  const at: number[] = [];
  if (p.includes('<wps:wsp')) for (const [s, e] of rangesOf(p, 'wps:wsp')) if (!carried(p.slice(s, e))) at.push(s);
  for (const m of p.matchAll(/<[a-z]+:cxnSp(?=[\s>/])/g)) at.push(m.index!);
  const vml = /<v:(line|polyline|oval|rect|roundrect|curve|arc|shape)(?=[\s>/])/g; let m: RegExpExecArray | null;
  while ((m = vml.exec(p))) {
    const end = findClose(p, `v:${m[1]}`, m.index); const seg = end > 0 ? p.slice(m.index, end) : p.slice(m.index, m.index + 200);
    if (m[1] === 'shape' && /\btype\s*=\s*["']#_x0000_t75["']/.test(seg)) continue;   // the picture-frame shape type: a picture, not a drawing
    if (!carried(seg) && !holdsPicture(seg)) at.push(m.index);
    if (end > 0) vml.lastIndex = m.index + 1;   // shapes inside a shape (none in practice) are not skipped
  }
  // pen ink: an AlternateContent whose Choice `Requires` the ink namespace, or a drawing that is an ink graphic
  const inkBlocks: Array<[number, number]> = [];
  for (const [s, e] of rangesOf(p, 'mc:AlternateContent')) { const c = altParts(p.slice(s, e)).choice; const open = c ? /^<mc:Choice[^>]*>/.exec(p.slice(s + c[0], e))?.[0] ?? '' : ''; if (/\bRequires\s*=\s*["'][^"']*\bwpi\b/.test(open)) { at.push(s); inkBlocks.push([s, e]); } }
  for (const [s, e] of rangesOf(p, 'w:drawing')) if (INK_URI.test(p.slice(s, e)) && !inkBlocks.some(([a, b]) => s > a && s < b)) at.push(s);
  return at.sort((a, b) => a - b);
}
/** The number of drawn shapes and ink marks in the text of one paragraph that nothing here carries (see `drawnShapeAt`). */
export function countDrawnShapes(paragraph: string): number { return drawnShapeAt(withoutFallbacks(paragraph)).length; }

/** The offsets of the pictures of a paragraph text (without Fallbacks) in document order: a DrawingML picture (`a:blip`), a VML picture (`v:imagedata`) and a VML picture fill (`v:fill` with `r:id`, type frame or tile). */
function pictureAt(p: string): number[] {
  const at: number[] = [];
  for (const m of p.matchAll(/<(a:blip|v:imagedata)(?=[\s/>])/g)) at.push(m.index!);
  for (const m of p.matchAll(/<v:fill\b[^>]*>/g)) if (/\br:id=/.test(m[0]) && /\btype\s*=\s*["'](frame|tile)["']/.test(m[0])) at.push(m.index!);
  return at.sort((a, b) => a - b);
}
/**
 * Where the drawn shapes and ink marks of one paragraph go, each counted ONCE: the number per picture of the paragraph, in document order. A mark inside a drawing group goes to the first picture of that group; any other mark goes to the picture nearest before it in the paragraph, or to the first picture when it comes before them all. A paragraph with no picture has none to give them to (its marks are free: counted once for the document).
 */
export function shapesPerPicture(paragraph: string): { shapes: number; pictures: number; perPicture: number[] } {
  const p = withoutFallbacks(paragraph); const marks = drawnShapeAt(p); const pics = pictureAt(p);
  const per = pics.map(() => 0);
  if (pics.length) {
    const groups = rangesOf(p, 'wpg:wgp');
    for (const q of marks) {
      const g = groups.find(([s, e]) => q > s && q < e);
      let i = -1;
      if (g) i = pics.findIndex((x) => x > g[0] && x < g[1]);   // the group's own picture
      if (i < 0) { for (let k = 0; k < pics.length && pics[k]! < q; k++) i = k; if (i < 0) i = 0; }
      per[i]!++;
    }
  }
  return { shapes: marks.length, pictures: pics.length, perPicture: per };
}
/** Per outermost paragraph of a document text: its marks, and where they go (see `shapesPerPicture`). */
export function paragraphShapes(xml: string): Array<{ shapes: number; pictures: boolean; perPicture: number[] }> {
  return rangesOf(xml, 'w:p').map(([s, e]) => { const r = shapesPerPicture(xml.slice(s, e)); return { shapes: r.shapes, pictures: r.pictures > 0, perPicture: r.perPicture }; });
}

// ---------------------------------------------------------------- the final pass: a token on every picture drawing
const PIC_DRAWING = /<w:drawing(?=[\s>])/g;
/** Set the shapes part of a token body. */
const withShapes = (body: string, n: number): string => { const parts = body.split(';'); while (parts.length < 5) parts.push('-'); parts[3] = String(n); return parts.join(';'); };

/**
 * The picture drawings of a (rewritten) word/document.xml text that hold a `pic:pic` and no group or shape get their view in the description: a drawing without a `nxv:` token gets one from its own
 * attributes; with `shapes` (for each paragraph of the ORIGINAL text, in the same order: the number of drawn shapes and ink marks for each picture of it, see `shapesPerPicture`), a picture drawing also gets the marks the paragraph assigns to it, so that
 * every mark is on one picture only. Text and everything else are untouched.
 */
export function tagPictureViews(xml: string, shapes?: number[][]): string {
  const paras = rangesOf(xml, 'w:p'); if (shapes && shapes.length !== paras.length) shapes = undefined;   // the paragraphs are not the ones counted: say nothing about shapes
  const parOf = (at: number): number => paras.findIndex(([s, e]) => at >= s && at < e);
  // the picture drawings of every paragraph, in order, so that the n-th one takes the n-th share of the paragraph
  const seen = new Map<number, number>(); const drawingsIn = new Map<number, number>();
  if (shapes) { let q: RegExpExecArray | null; const c = /<w:drawing(?=[\s>])/g; while ((q = c.exec(xml))) { const e = findClose(xml, 'w:drawing', q.index); if (e < 0) break; const sg = xml.slice(q.index, e); if (sg.includes('<pic:pic') && !sg.includes('<wpg:wgp') && !sg.includes('<wps:wsp')) { const k = parOf(q.index); drawingsIn.set(k, (drawingsIn.get(k) ?? 0) + 1); } c.lastIndex = e; } }
  let out = ''; let pos = 0; let m: RegExpExecArray | null; PIC_DRAWING.lastIndex = 0;
  while ((m = PIC_DRAWING.exec(xml))) {
    const end = findClose(xml, 'w:drawing', m.index); if (end < 0) break;
    const seg = xml.slice(m.index, end);
    if (!seg.includes('<pic:pic') || seg.includes('<wpg:wgp') || seg.includes('<wps:wsp')) continue;   // a host (group, shape): its pictures are separate drawings with their own tokens
    const par = shapes ? parOf(m.index) : -1; let n = 0;
    if (par >= 0) {
      const share = shapes![par]!; const idx = seen.get(par) ?? 0; seen.set(par, idx + 1);
      n = share.length === drawingsIn.get(par) ? share[idx] ?? 0 : idx === 0 ? share.reduce((a, b) => a + b, 0) : 0;   // the pictures are not the ones counted: the first one takes them all (never two)
    }
    const dp = /<wp:docPr\b[^>]*>/.exec(seg); if (!dp) continue;
    const descr = attrOf(dp[0], 'descr'); const title = attrOf(dp[0], 'title');
    // an existing token sits after the group and mark tokens
    const lead = /^((?:nxg:\d+:\d+\|)?(?:nxm:[ts]+\|)?)(nxv:[^|]*\|)?/.exec(descr ?? '')!;
    let tokenBody: string;
    if (lead[2]) tokenBody = lead[2].slice(4, -1); else { const tok = viewToken(viewOfDrawing(seg)); tokenBody = tok ? tok.slice(4, -1) : '-;-;-;-;-'; }
    if (n > 0) tokenBody = withShapes(tokenBody, n);
    if (tokenBody === '-;-;-;-;-' || (lead[2] && n === 0)) continue;
    const after = (descr ?? '').slice(lead[0].length); const rest = lead[2] ? after : after.trim() ? after : title ?? '';
    const newDescr = `${lead[1]!}nxv:${tokenBody}|${rest}`;
    const tag = descr !== undefined ? dp[0].replace(/(?<![\w:.-])descr\s*=\s*(?:"[^"]*"|'[^']*')/, () => `descr="${newDescr}"`) : dp[0].replace(/\/?>$/, (e) => ` descr="${newDescr}"${e}`);
    out += xml.slice(pos, m.index) + seg.replace(dp[0], () => tag); pos = end; PIC_DRAWING.lastIndex = end;
  }
  return pos ? out + xml.slice(pos) : xml;
}
