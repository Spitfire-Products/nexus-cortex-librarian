// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** DOCX / DOCM / DOTX / DOTM (Tier 0). The package is read through the zip guard, DOCTYPE declarations are stripped from every XML part, the guarded copy is re-zipped and handed to mammoth (so mammoth never sees an unguarded archive); mammoth's HTML becomes blocks. A second, own pass over word/document.xml adds page hints, header/footer notes and text boxes. A macro project (vbaProject.bin) is never parsed, only counted. */
import { zipSync } from 'fflate';
import mammoth from 'mammoth';
import { htmlToBlocks, type HtmlItem } from './htmlBlocks.js';
import { ExtractError, type Anchor, type Block, type ExtractContext, type ExtractedDocument, type Extractor } from './types.js';
import { oneLine, readZipSafe } from './zipGuard.js';
import { bytesToText, decodeEntities, makeParser, parseXml, stripDoctype } from './xmlUtil.js';

export const DOCX_EXTENSIONS = ['.docx', '.docm', '.dotx', '.dotm'];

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
    if ([...entries.keys()].some((n) => /vbaProject\.bin$/i.test(n))) warn('macro project (vbaProject.bin) present: read as data only, never parsed or run');
    const images = [...entries.keys()].filter((n) => /^word\/media\//i.test(n)).length;
    if (images) warn(`${images} embedded image(s) not extracted (no OCR in this release)`);

    // guarded copy for mammoth: DOCTYPE/ENTITY declarations removed from every XML part, re-zipped
    const clean: Record<string, Uint8Array> = {};
    for (const [name, data] of entries) {
      if (/\.(xml|rels)$/i.test(name)) { const s = stripDoctype(bytesToText(data)); if (s.stripped) { warn('a DOCTYPE/ENTITY declaration in an XML part was ignored (entities are never expanded)'); clean[name] = new TextEncoder().encode(s.xml); continue; } }
      clean[name] = data;
    }
    let html = ''; let messages = 0; let firstMessage = '';
    try {
      const r = await mammoth.convertToHtml(mammothInput(zipSync(clean, { level: 1 })), { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })), ignoreEmptyParagraphs: true });
      html = r.value; messages = r.messages.length; firstMessage = r.messages[0]?.message ?? '';
    } catch (e) { throw new ExtractError('corrupt', 'Word document could not be converted: ' + oneLine(e)); }
    if (messages) warn(`mammoth reported ${messages} conversion message(s); first: ${oneLine(firstMessage)}`);

    const items: HtmlItem[] = htmlToBlocks(html);

    // own pass over word/document.xml: page hints + text boxes
    const paras: ParaRec[] = []; const counters: Counters = { lr: 0, br: 0 };
    try { collectParas(parseXml(bytesToText(docXml), makeParser({ preserveOrder: true }), warn), counters, paras); } catch (e) { warn('page hints unavailable: ' + oneLine(e)); }
    // Word writes lastRenderedPageBreak at the start of every page it laid out AND a w:br page for a hard break; when the former exist they are the layout, so the latter must not be added again
    const mode: 'lr' | 'br' | null = counters.lr > 0 ? 'lr' : counters.br > 0 ? 'br' : null;
    const pageOf = (p: ParaRec): number | undefined => (mode === 'lr' ? 1 + p.lr : mode === 'br' ? 1 + p.br : undefined);
    if (mode === 'br') warn('page numbers are hints from hard page breaks only (this file carries no layout page marks)');
    if (mode === 'lr') warn('page numbers are hints from the last saved layout (approximate)');

    const blocks: Block[] = []; let ptr = 0; let page: number | undefined; let path: string[] = [];
    const emitBoxes = (p: ParaRec, at: number | undefined): void => { for (const t of p.boxes) { const anchor: Anchor = { headingPath: [...path] }; if (at !== undefined) anchor.page = at; blocks.push({ kind: 'note', text: 'Text box: ' + norm(t), anchor }); } };
    for (const it of items) {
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
      if (hostBoxes) emitBoxes(hostBoxes, page);
    }
    for (; ptr < paras.length; ptr++) emitBoxes(paras[ptr]!, pageOf(paras[ptr]!) ?? page);
    for (const t of headerFooterNotes(entries, warn)) blocks.push({ kind: 'note', text: t, anchor: {} });

    const meta = coreMeta(entries);
    if (mode && page !== undefined) meta.pages = 1 + (mode === 'lr' ? counters.lr : counters.br);
    return { meta, blocks, quality: blocks.length ? 'native' : 'empty', warnings, extractor: { id: docxExtractor.id, version: docxExtractor.version } };
  },
};
