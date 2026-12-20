// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** DOCX / DOCM / DOTX / DOTM (Tier 0). The package is read through the zip guard, DOCTYPE declarations are stripped from every XML part, the guarded copy is re-zipped and handed to mammoth (so mammoth never sees an unguarded archive); mammoth's HTML becomes blocks. A second, own pass over word/document.xml adds page hints, header/footer notes and text boxes. A macro project (vbaProject.bin) is never parsed, only counted. */
import { zipSync } from 'fflate';
import mammoth from 'mammoth';
import { htmlToBlocks, IMG_SRC_PREFIX, type HtmlItem } from './htmlBlocks.js';
import { attrOf, docxTestHooks, flattenGroups, GROUP_TOKEN, type GroupRec } from './docxGroups.js';
import { alternateContentLimit } from './docxXml.js';
import { dropDanglingPictures, dropInkFallbackPictures, liftPictures, MARK_TOKEN, relationshipIds } from './docxShapes.js';
import { readTwiceBoxes } from './docxTextBoxes.js';
import { paragraphShapes, parseViewToken, tagPictureViews, VIEW_TOKEN, type PictureView } from './docxView.js';
import { DISPLAYABLE_IMAGE_TYPES, sniffImage } from './imageInfo.js';
import { sha256Hex } from './sha256.js';
import { DEFAULT_MAX_IMAGE_BYTES, DEFAULT_MAX_IMAGES, ExtractError, type Anchor, type Block, type DocImage, type ImageGroup, type ExtractContext, type ExtractedDocument, type Extractor } from './types.js';
import { oneLine, readZipSafe } from './zipGuard.js';
import { bytesToText, decodeEntities, makeParser, parseXml, stripDoctype } from './xmlUtil.js';

export { docxTestHooks };
export const DOCX_EXTENSIONS = ['.docx', '.docm', '.dotx', '.dotm'];

/** What the image hook read for one picture: its bytes and the marks the guarded copy gave it. */
interface Grab { bytes?: Uint8Array; contentType: string; alt?: string; failed?: boolean; group?: { id: number; index: number }; inTextBox?: boolean; shapeFill?: boolean; view?: PictureView }

interface ParaRec { text: string; lr: number; br: number; boxes: string[] }

/** The key (first element name) of an order-preserving parser node. */
function keyOf(n: any): string { for (const k in n) if (k !== ':@') return k; return ''; }

interface Counters { lr: number; br: number }

/** Collect paragraph records in document order from a preserveOrder tree. Page-break counters are shared across the body; text boxes are kept on the paragraph that hosts them. */
function collectParas(nodes: any[], c: Counters, out: ParaRec[], inBox = false): void {
  for (const n of nodes) {
    const k = keyOf(n); const kids: any[] = Array.isArray(n[k]) ? n[k] : [];
    if (k === 'p') { const rec: ParaRec = { text: '', lr: 0, br: 0, boxes: [] }; let seen = false; paraInline(kids, rec, c, () => { if (!seen) { seen = true; rec.lr = c.lr; rec.br = c.br; } }, inBox); if (!seen) { rec.lr = c.lr; rec.br = c.br; } if (rec.text.trim() || rec.boxes.length) out.push(rec); continue; }
    if (k === 'AlternateContent') { for (const ch of kids) if (keyOf(ch) === 'Choice') collectParas(ch[keyOf(ch)] ?? [], c, out, inBox); continue; }
    collectParas(kids, c, out, inBox);
  }
}
function paraInline(nodes: any[], rec: ParaRec, c: Counters, onText: () => void, inBox: boolean): void {
  for (const n of nodes) {
    const k = keyOf(n); const kids: any[] = Array.isArray(n[k]) ? n[k] : []; const attrs = n[':@'] ?? {};
    switch (k) {
      case 't': { const s = decodeEntities(kids.map((x) => (typeof x['#text'] === 'string' ? x['#text'] : '')).join('')); if (s.trim()) onText(); rec.text += s; break; }
      case 'tab': rec.text += ' '; break;
      case 'br': if (attrs['@_type'] === 'page') { if (!inBox) c.br++; } else rec.text += ' '; break;
      case 'lastRenderedPageBreak': if (!inBox) c.lr++; break;
      case 'pageBreakBefore': if (!inBox && attrs['@_val'] !== '0' && attrs['@_val'] !== 'false') c.br++; break;
      case 'Fallback': break;                       // the same text box drawn a second time for old readers
      case 'txbxContent': {
        const boxes: ParaRec[] = []; collectParas(kids, { lr: 0, br: 0 }, boxes, true);
        const t = boxes.map((b) => b.text.trim()).filter(Boolean).join(' '); if (t) rec.boxes.push(t); break;
      }
      case 'AlternateContent': for (const ch of kids) if (keyOf(ch) === 'Choice') paraInline(ch[keyOf(ch)] ?? [], rec, c, onText, inBox); break;
      default: paraInline(kids, rec, c, onText, inBox);   // r, hyperlink, ins, sdt, drawing, pict ...
    }
  }
}

/** The guarded package as mammoth's input in BOTH runtimes: mammoth's Node build reads `buffer` (any Uint8Array; a Buffer is not required), its browser build (the `browser` field of its package.json swaps lib/unzip.js for browser/unzip.js) reads only `arrayBuffer`. Each build ignores the key it does not know. */
function mammothInput(zipped: Uint8Array): any {
  const ab = zipped.byteOffset === 0 && zipped.byteLength === zipped.buffer.byteLength ? zipped.buffer : zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength);
  return { buffer: zipped, arrayBuffer: ab };
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Header / footer text from word/header*.xml and footer*.xml (deduplicated). */
function headerFooterNotes(entries: Map<string, Uint8Array>, warn: (m: string) => void): string[] {
  const out: string[] = []; const seen = new Set<string>(); const parser = makeParser({ preserveOrder: true });
  const names = [...entries.keys()].filter((n) => /^word\/(header|footer)\d*\.xml$/i.test(n)).sort();
  for (const n of names) {
    const recs: ParaRec[] = [];
    try { collectParas(parseXml(bytesToText(entries.get(n)!), parser, warn), { lr: 0, br: 0 }, recs, true); } catch { warn(`could not read ${n}`); continue; }
    const t = norm(recs.map((r) => r.text).join(' ')); if (!t || seen.has(t)) continue; seen.add(t);
    out.push((/header/i.test(n) ? 'Header: ' : 'Footer: ') + t);
  }
  return out;
}

function coreMeta(entries: Map<string, Uint8Array>): ExtractedDocument['meta'] {
  const meta: ExtractedDocument['meta'] = { format: 'docx' };
  const raw = entries.get('docProps/core.xml'); if (!raw) return meta;
  const x = stripDoctype(bytesToText(raw)).xml;
  const pick = (tag: string): string | undefined => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(x); const v = m ? norm(decodeEntities(m[1]!)) : ''; return v || undefined; };
  const title = pick('dc:title'), author = pick('dc:creator'), created = pick('dcterms:created');
  if (title) meta.title = title; if (author) meta.author = author; if (created) meta.created = created;
  return meta;
}

/** Picture mode: the pictures in document order, with bytes, type, size, name, alt text and the place (block, row, paragraph) the body put them. Never throws; what is left out is named in a warning. */
async function collectImages(ctx: ExtractContext, entries: Map<string, Uint8Array>, mediaNames: string[], docXml: Uint8Array, grabbed: Map<number, Grab>, placed: Array<{ n: number; blockIndex: number; row?: number; pidx: number; page?: number }>, bodyCount: number, groups: GroupRec[], unreadRids: string[], warn: (m: string) => void): Promise<{ images: DocImage[]; headerFooterImages?: number }> {
  const detail = ctx.config.imageDetail === true; let headerFooterImages = 0;
  const maxImages = Math.max(0, ctx.config.maxImages ?? DEFAULT_MAX_IMAGES); const maxBytes = Math.max(1, ctx.config.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES);
  // entry names by content hash (mammoth does not say which entry a picture came from)
  const nameBySha = new Map<string, string>(); const mediaShas = new Set<string>();
  for (const n of mediaNames) { const sha = await sha256Hex(entries.get(n)!); mediaShas.add(sha); if (!nameBySha.has(sha)) nameBySha.set(sha, n.replace(/^.*\//, '')); }
  // linked pictures: a blip that points to a file outside the package has no bytes here
  const xml = bytesToText(docXml); let linked = 0;
  for (const m of xml.matchAll(/<a:blip\b[^>]*>/g)) if (/(?<![\w:.-])r:link\s*=/.test(m[0]) && !/(?<![\w:.-])r:embed\s*=/.test(m[0])) linked++;
  if (linked) warn(`${linked} linked (external) image(s) are not stored in the document: no bytes to extract`);
  const out: DocImage[] = []; const unsupported = new Map<string, number>(); let tooBig = 0; let beyond = 0; let unread = 0; const returned = new Set<number>();
  for (const p of placed) {
    const rec = grabbed.get(p.n); if (!rec) continue;
    if (!rec.bytes || !rec.bytes.length) { unread++; continue; }
    const sha = await sha256Hex(rec.bytes);
    const info = sniffImage(rec.bytes); const mediaType = info.mediaType ?? (rec.contentType || 'application/octet-stream');
    if (!DISPLAYABLE_IMAGE_TYPES.has(mediaType)) { unsupported.set(mediaType, (unsupported.get(mediaType) ?? 0) + 1); continue; }
    if (rec.bytes.length > maxBytes) { tooBig++; continue; }
    if (out.length >= maxImages) { beyond++; continue; }
    const nextBlockIndex = p.blockIndex + 1 < bodyCount ? p.blockIndex + 1 : undefined;
    const name = nameBySha.get(sha); const place: DocImage['place'] = { blockIndex: p.blockIndex, paragraphIndex: p.pidx };
    if (p.row !== undefined) place.row = p.row; if (nextBlockIndex !== undefined) place.nextBlockIndex = nextBlockIndex; if (p.page !== undefined) place.page = p.page;
    let group: ImageGroup | undefined;
    if (rec.group) { const g = groups.find((x) => x.id === rec.group!.id); if (g) { const b = g.boxes[rec.group.index]; group = { id: g.id, index: rec.group.index, count: g.count, ...(b ? { box: b } : {}) }; returned.add(g.id); } }
    const v = detail ? rec.view : undefined;
    out.push({ mediaType, bytes: rec.bytes, sha256: sha, ...(info.width ? { width: info.width, height: info.height } : {}), ...(name ? { name } : {}), ...(rec.alt ? { alt: rec.alt } : {}), place, ...(group ? { group } : {}), ...(rec.inTextBox ? { inTextBox: true } : {}), ...(rec.shapeFill ? { shapeFill: true } : {}),
      ...(v?.crop ? { crop: v.crop } : {}), ...(v?.placed ? { placed: v.placed } : {}), ...(v?.wrap ? { wrap: v.wrap } : {}), ...(v?.shapes ? { drawnShapes: v.shapes } : {}) });
    { const label = (rec.alt ?? name ?? 'no name').slice(0, 40);   // one line per picture, whatever number of its sides are negative
      if (v?.flags?.includes('n')) warn(`picture ${out.length} (${label}): a negative crop value (padding around the picture in Word) is read as no crop on that side`);
      if (v?.flags?.includes('d')) warn(`picture ${out.length} (${label}): its crop leaves nothing of the picture, the crop is ignored`); }
    if (v?.shapes) { const label = (rec.alt ?? name ?? 'no name').slice(0, 40); warn(`picture ${out.length} (${label}): ${v.shapes} drawn shape(s) or ink mark(s) (arrows, lines, outline boxes, pen strokes) in its paragraph are not carried`); }
  }
  const lost = groups.filter((g) => !returned.has(g.id)).reduce((a, g) => a + g.count, 0);
  if (lost) warn(`${lost} picture(s) inside a drawing group not extracted`);
  for (const [t, n] of unsupported) warn(`${n} image(s) of type ${t} not extracted (a browser cannot display this type; convert the picture to PNG or JPEG in the document)`);
  if (tooBig) warn(`${tooBig} image(s) larger than ${maxBytes} bytes (maxImageBytes) not extracted`);
  if (beyond) warn(`${beyond} image(s) beyond the limit of ${maxImages} (maxImages) not extracted`);
  if (unread) warn(`${unread} image(s) could not be read from the document`);
  const grabbedShas = new Set<string>(); for (const r of grabbed.values()) if (r.bytes) grabbedShas.add(await sha256Hex(r.bytes));
  // media files the body points at (by relationship id, in any element) against media no body element points at: the first kind that was not placed is named by its own warning, the second keeps the general line
  const shaOfRid = new Map<string, string>();
  const relsRaw = entries.get('word/_rels/document.xml.rels');
  if (relsRaw) for (const m of bytesToText(relsRaw).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attrOf(m[0], 'Id'); const target = attrOf(m[0], 'Target'); if (!id || !target || /\bTargetMode\s*=\s*["']External["']/i.test(m[0])) continue;
    const e = entries.get(target.startsWith('/') ? target.slice(1) : 'word/' + target); if (e && mediaNames.includes(target.startsWith('/') ? target.slice(1) : 'word/' + target)) shaOfRid.set(id, await sha256Hex(e));
  }
  // a picture file that only the fallback of a pen-ink block names (a PNG of the strokes) is a mark of the document, not a picture: it is neither "not followed" nor "not in the body" (the ink count itself is made elsewhere and stays)
  const refsOf = (text: string): Set<string> => { const set = new Set<string>(); for (const m of text.matchAll(/(?<![\w:.-])r:(?:embed|id|link)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { const h = shaOfRid.get((m[1] ?? m[2])!); if (h) set.add(h); } return set; };
  const referenced = refsOf(dropInkFallbackPictures(xml)); const inkOnly = new Set([...refsOf(xml)].filter((h) => !referenced.has(h)));
  const unreadShas = new Set<string>(); for (const id of unreadRids) { const h = shaOfRid.get(id); if (h) unreadShas.add(h); }
  const notFollowed = [...referenced].filter((h) => !grabbedShas.has(h) && !unreadShas.has(h)).length;
  if (notFollowed) warn(`${notFollowed} picture(s) in the document body are in a place this reader does not follow and are not extracted`);
  // a picture file that only a header or footer part uses (a logo in the page header) is not content of the body: it is not a loss and gets no warning; with `imageDetail` it is counted in `headerFooterImages`
  const headerShas = new Set<string>();
  for (const part of [...entries.keys()].filter((n) => /^word\/(header|footer)\d*\.xml$/i.test(n))) {
    const rels = entries.get(`word/_rels/${part.slice(5)}.rels`); if (!rels) continue;
    const partXml = bytesToText(entries.get(part)!); const used = new Set<string>();
    for (const m of partXml.matchAll(/(?<![\w:.-])r:(?:embed|id|link)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) used.add((m[1] ?? m[2])!);
    for (const m of bytesToText(rels).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attrOf(m[0], 'Id'); const target = attrOf(m[0], 'Target'); if (!id || !target || !used.has(id) || /\bTargetMode\s*=\s*["']External["']/i.test(m[0])) continue;
      const path = target.startsWith('/') ? target.slice(1) : 'word/' + target; const e = entries.get(path); if (e && mediaNames.includes(path)) headerShas.add(await sha256Hex(e));
    }
  }
  const onlyHeader = [...mediaShas].filter((h) => !grabbedShas.has(h) && !referenced.has(h) && headerShas.has(h)).length;
  if (detail && onlyHeader) headerFooterImages = onlyHeader;
  const notInBody = [...mediaShas].filter((h) => !grabbedShas.has(h) && !referenced.has(h) && !headerShas.has(h) && !inkOnly.has(h)).length;
  if (notInBody) warn(`${notInBody} picture file(s) in the package are not in the document body (header, footer, text box or unused) and are not extracted`);
  return { images: out, ...(headerFooterImages ? { headerFooterImages } : {}) };
}

export const docxExtractor: Extractor = {
  id: 'docx-mammoth', version: '1', tier: 0, extensions: DOCX_EXTENSIONS,
  sniff: (head) => head[0] === 0x50 && head[1] === 0x4b,
  available: () => ({ ok: true }),
  async extract(ctx: ExtractContext): Promise<ExtractedDocument> {
    const warnings: string[] = []; const warn = (m: string): void => { if (!warnings.includes(m)) warnings.push(m); };
    const entries = readZipSafe(ctx.bytes);
    if (!entries.has('[Content_Types].xml')) throw new ExtractError('corrupt', 'not an OOXML package (no [Content_Types].xml)');
    const docXml = entries.get('word/document.xml');
    if (!docXml) throw new ExtractError('corrupt', 'no word/document.xml (not a Word document)');
    // a crafted file that nests drawings inside drawings (each level written twice) is refused here, before any pass that walks the nested elements again
    for (const [name, data] of entries) if (/^word\/[^/]+\.xml$/i.test(name)) { const why = alternateContentLimit(bytesToText(data)); if (why) throw new ExtractError('unsafe', why); }
    if ([...entries.keys()].some((n) => /vbaProject\.bin$/i.test(n))) warn('macro project (vbaProject.bin) present: read as data only, never parsed or run');
    const wantImages = ctx.config.images === true;
    const mediaNames = [...entries.keys()].filter((n) => /^word\/media\//i.test(n));
    if (mediaNames.length && !wantImages) warn(`${mediaNames.length} embedded image(s) not extracted (no OCR in this release)`);

    // guarded copy for mammoth: DOCTYPE/ENTITY declarations removed from every XML part, re-zipped
    const clean: Record<string, Uint8Array> = {};
    for (const [name, data] of entries) {
      if (/\.(xml|rels)$/i.test(name)) { const s = stripDoctype(bytesToText(data)); if (s.stripped) { warn('a DOCTYPE/ENTITY declaration in an XML part was ignored (entities are never expanded)'); clean[name] = new TextEncoder().encode(s.xml); continue; } }
      clean[name] = data;
    }
    // Text boxes whose words arrive twice (the box and its VML copy): counted when asked for, and read once when `dedupeTextBoxes` is on (the Fallback's words are taken out of the guarded copy; the own pass still reads the Choice)
    if (ctx.config.dedupeTextBoxes === true || (wantImages && ctx.config.imageDetail === true)) {
      const dd = ctx.config.dedupeTextBoxes === true; const cur = clean['word/document.xml'];
      if (cur) {
        const text = bytesToText(cur); const r = readTwiceBoxes(text, dd);
        if (dd && r.twice) { clean['word/document.xml'] = new TextEncoder().encode(r.xml); warn(`${r.twice} text box(es) were read once instead of twice (dedupeTextBoxes): the words of each are in the text once, and the passages after a box start earlier than without the option`); }
        else if (!dd && r.twice) warn(`${r.twice} text box(es) are read twice: the words of each come twice in the text (as a "Text box:" note and as a paragraph); dedupeTextBoxes: true reads each once`);
      }
    }
    // Picture mode: the pictures the converter does not place become ordinary inline pictures in the guarded copy: references to a part that is not in the file are dropped (the converter fails on the first), each picture of a drawing group, of a text box and of a picture-filled shape is added once in its host paragraph, VML pictures likewise
    const detail = wantImages && ctx.config.imageDetail === true;   // option `imageDetail`: crop, placed size, wrap and drawn shapes travel with each picture
    const shapesByPara = detail ? paragraphShapes(bytesToText(docXml)) : [];
    let groups: GroupRec[] = []; let unreadRids: string[] = [];
    const cd = clean['word/document.xml']; let plainDoc: Uint8Array | undefined;   // the guarded document.xml WITHOUT the shape rewrite (only the references that would fail the converter dropped), kept when the rewrite changed the text
    if (wantImages && cd) {
      const before = bytesToText(cd); let x = before;
      const dang = dropDanglingPictures(x, relationshipIds(clean['word/_rels/document.xml.rels'] ? bytesToText(clean['word/_rels/document.xml.rels']!) : '')); x = dropInkFallbackPictures(dang.xml);
      if (dang.missing.size) warn(`${dang.missing.size} picture reference(s) point at a part that is not in the file`);
      const plainXml = x;
      if (!docxTestHooks.plainOnly) {
        const f = flattenGroups(x, detail); x = f.xml; if (f.groups.length) groups = f.groups; unreadRids = f.unreadRids;
        if (f.unread) warn(`${f.unread} picture(s) in a drawing group could not be read (the group's layout is not one this reader knows)`);
        x = liftPictures(x, detail).xml;
        if (x !== plainXml) plainDoc = new TextEncoder().encode(detail ? tagPictureViews(plainXml, shapesByPara.map((q) => q.perPicture)) : plainXml);
      }
      if (detail) x = tagPictureViews(x, shapesByPara.map((q) => q.perPicture));
      if (x !== before) clean['word/document.xml'] = new TextEncoder().encode(x);
    }
    let html = ''; let messages = 0; let firstMessage = '';
    // Picture mode: mammoth calls this once per picture it converts; the picture's bytes are read here and a marker (`nxi:N`) is written as the <img> src, so the picture's place in the HTML (and so in the text) is known. Off: the same empty src as always.
    const grabbed = new Map<number, Grab>(); let seq = 0;
    const convertImage = wantImages
      ? mammoth.images.imgElement(async (image: any) => {
        const n = seq++; const rec: Grab = { contentType: String(image.contentType ?? '') };
        if (typeof image.altText === 'string') {
          let alt: string = image.altText;
          const t = GROUP_TOKEN.exec(alt); if (t) { rec.group = { id: Number(t[1]), index: Number(t[2]) }; alt = alt.slice(t[0].length); }
          const k = MARK_TOKEN.exec(alt); if (k) { if (k[1]!.includes('t')) rec.inTextBox = true; if (k[1]!.includes('s')) rec.shapeFill = true; alt = alt.slice(k[0].length); }
          const vt = VIEW_TOKEN.exec(alt); if (vt) { rec.view = parseViewToken(vt[1]!); alt = alt.slice(vt[0].length); }
          alt = alt.trim(); if (alt) rec.alt = alt;
        }
        try { rec.bytes = new Uint8Array(await image.readAsArrayBuffer()); } catch { rec.failed = true; }
        grabbed.set(n, rec); return { src: IMG_SRC_PREFIX + n };
      })
      : mammoth.images.imgElement(() => Promise.resolve({ src: '' }));
    const convert = async (doc: Record<string, Uint8Array>): Promise<{ html: string; messages: number; first: string }> => {
      try {
        const r = await mammoth.convertToHtml(mammothInput(zipSync(doc, { level: 1 })), { convertImage, ignoreEmptyParagraphs: true });
        return { html: r.value, messages: r.messages.length, first: r.messages[0]?.message ?? '' };
      } catch (e) { throw new ExtractError('corrupt', 'Word document could not be converted: ' + oneLine(e)); }
    };
    { const r = await convert(clean); html = r.html; messages = r.messages; firstMessage = r.first; }
    if (messages) warn(`mammoth reported ${messages} conversion message(s); first: ${oneLine(firstMessage)}`);
    // The guard: when the rewrite changed word/document.xml, the converter also reads the UNREWRITTEN text (what version 0.2.6 did) and no picture it returns may be missing from the result.
    let plainHtml: string | undefined;
    if (plainDoc) { try { plainHtml = (await convert({ ...clean, 'word/document.xml': plainDoc })).html; } catch { plainHtml = undefined; } }

    const items: HtmlItem[] = htmlToBlocks(html, wantImages ? { images: true } : {});

    // own pass over word/document.xml: page hints + text boxes
    const paras: ParaRec[] = []; const counters: Counters = { lr: 0, br: 0 };
    try { collectParas(parseXml(bytesToText(docXml), makeParser({ preserveOrder: true }), warn), counters, paras); } catch (e) { warn('page hints unavailable: ' + oneLine(e)); }
    // Word writes lastRenderedPageBreak at the start of every page it laid out AND a w:br page for a hard break; when the former exist they are the layout, so the latter must not be added again
    const mode: 'lr' | 'br' | null = counters.lr > 0 ? 'lr' : counters.br > 0 ? 'br' : null;
    const pageOf = (p: ParaRec): number | undefined => (mode === 'lr' ? 1 + p.lr : mode === 'br' ? 1 + p.br : undefined);
    if (mode === 'br') warn('page numbers are hints from hard page breaks only (this file carries no layout page marks)');
    if (mode === 'lr') warn('page numbers are hints from the last saved layout (approximate)');

    type Placed = { n: number; blockIndex: number; row?: number; pidx: number; page?: number };
    // the body blocks and the place of every picture, for one reading of the converter's items (the plain reading lays out the same text, so its places are those of the same blocks)
    const lay = (its: HtmlItem[]): { blocks: Block[]; placed: Placed[]; page: number | undefined } => {
      const blocks: Block[] = []; let ptr = 0; let page: number | undefined; let path: string[] = [];
      const placed: Placed[] = [];
      const emitBoxes = (p: ParaRec, at: number | undefined): void => { for (const t of p.boxes) { const anchor: Anchor = { headingPath: [...path] }; if (at !== undefined) anchor.page = at; blocks.push({ kind: 'note', text: 'Text box: ' + norm(t), anchor }); } };
      for (const it of its) {
        if (!it.block) { for (const h of it.imgs ?? []) placed.push({ n: h.n, blockIndex: blocks.length - 1, pidx: h.pidx, ...(page !== undefined ? { page } : {}) }); continue; }   // only pictures: they follow the block before
        let hostBoxes: ParaRec | null = null;
        const k = norm(it.key).slice(0, 40);
        if (k && ptr < paras.length) {
          let j = -1; for (let q = ptr; q < Math.min(paras.length, ptr + 80); q++) if (norm(paras[q]!.text).startsWith(k)) { j = q; break; }
          if (j >= 0) {
            for (let q = ptr; q < j; q++) emitBoxes(paras[q]!, pageOf(paras[q]!) ?? page);
            page = pageOf(paras[j]!) ?? page; hostBoxes = paras[j]!; ptr = j + 1;
          }
        }
        if (page !== undefined) it.block.anchor.page = page;
        if (it.block.anchor.headingPath) path = it.block.anchor.headingPath;
        blocks.push(it.block);
        for (const h of it.imgs ?? []) placed.push({ n: h.n, blockIndex: blocks.length - 1, ...(h.row !== undefined ? { row: h.row } : {}), pidx: h.pidx, ...(page !== undefined ? { page } : {}) });
        if (hostBoxes) emitBoxes(hostBoxes, page);
      }
      for (; ptr < paras.length; ptr++) emitBoxes(paras[ptr]!, pageOf(paras[ptr]!) ?? page);
      return { blocks, placed, page };
    };
    const main = lay(items); const blocks = main.blocks; let placed = main.placed; const page = main.page;
    const bodyCount = blocks.length;
    if (plainHtml !== undefined) {
      const have = new Set<string>(); for (const p of placed) { const b = grabbed.get(p.n)?.bytes; if (b?.length) have.add(await sha256Hex(b)); }
      const extra: Placed[] = []; const seenPlain = new Set<string>();
      for (const p of lay(htmlToBlocks(plainHtml, { images: true })).placed) {
        const b = grabbed.get(p.n)?.bytes; if (!b?.length) continue;
        const h = await sha256Hex(b); if (have.has(h) || seenPlain.has(h)) continue; seenPlain.add(h);
        extra.push({ ...p, blockIndex: Math.min(p.blockIndex, bodyCount - 1) });
      }
      if (extra.length) {
        const keyLess = (a: Placed, b: Placed): boolean => a.blockIndex < b.blockIndex || (a.blockIndex === b.blockIndex && a.pidx < b.pidx);
        const merged = [...placed]; for (const e of extra) { let i = merged.findIndex((m) => keyLess(e, m)); if (i < 0) i = merged.length; merged.splice(i, 0, e); }
        placed = merged;
        warn(`${extra.length} picture(s) were read the plain way because the shape reader missed them`);
      }
    }
    for (const t of headerFooterNotes(entries, warn)) blocks.push({ kind: 'note', text: t, anchor: {} });

    const meta = coreMeta(entries);
    if (mode && page !== undefined) meta.pages = 1 + (mode === 'lr' ? counters.lr : counters.br);
    const out: ExtractedDocument = { meta, blocks, quality: blocks.length ? 'native' : 'empty', warnings, extractor: { id: docxExtractor.id, version: docxExtractor.version } };
    if (wantImages) { const c = await collectImages(ctx, entries, mediaNames, docXml, grabbed, placed, bodyCount, groups, unreadRids, warn); out.images = c.images; if (c.headerFooterImages) out.headerFooterImages = c.headerFooterImages; }
    // every drawn shape and ink mark of the document is on one returned picture or counted here: nothing twice, nothing dropped
    if (detail) { const total = shapesByPara.reduce((a, q) => a + q.shapes, 0); const onPictures = (out.images ?? []).reduce((a, x) => a + (x.drawnShapes ?? 0), 0); const free = total - onPictures; if (free > 0) warn(`${free} drawn shape(s) or ink mark(s) (arrows, lines, outline boxes, pen strokes) in paragraphs with no returned picture are not carried`); }
    return out;
  },
};
