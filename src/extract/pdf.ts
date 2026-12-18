// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Text-layer PDF (Tier 0) with unpdf's serverless pdf.js build: per page `getTextContent`, lines rebuilt from item coordinates, repeated header/footer lines demoted to one `note`, pages under 25 characters reported `empty`. No JavaScript is run (pdf.js scripting is a viewer feature this path never enables, and `isEvalSupported` is off), nothing is fetched (the file is passed as bytes; auto-fetch and range requests are off). A trailer with `/Encrypt` is reported `protected` and never opened. Columns are NOT detected in this release (a two-column page reads in line order across both columns). */
import { extractImages, getDocumentProxy } from 'unpdf';
import { sha256Hex } from './sha256.js';
import { DEFAULT_MAX_IMAGE_BYTES, DEFAULT_MAX_IMAGES, ExtractError, type DocImage, type Anchor, type Block, type ExtractContext, type ExtractedDocument, type Extractor, type PageStatus } from './types.js';
import { tick } from './util.js';
import { oneLine } from './zipGuard.js';

export const PDF_EMPTY_PAGE_CHARS = 25;

interface Item { str: string; x: number; y: number; w: number; size: number }
interface Line { text: string; y: number; size: number }

const latin1 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(b.length, i + 8192))); return s; };
/** `/Encrypt` in the trailer area (the first KB for linearized files, the last 16 KB otherwise). */
export function pdfHasEncrypt(bytes: Uint8Array): boolean {
  const head = latin1(bytes.subarray(0, 4096)); const tail = bytes.length > 4096 ? latin1(bytes.subarray(Math.max(4096, bytes.length - 16384))) : '';
  return /\/Encrypt\b/.test(head) || /\/Encrypt\b/.test(tail);
}

/** Rebuild reading-order lines from positioned text items. */
export function buildLines(items: Item[]): Line[] {
  const real = items.filter((i) => i.str.trim() !== '' || i.w > 0);
  const sorted = [...real].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; size: number; items: Item[] }[] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - it.y) <= Math.max(1.5, 0.4 * Math.max(row.size, it.size))) { row.items.push(it); row.size = Math.max(row.size, it.size); }
    else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  const lines: Line[] = [];
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    let text = ''; let prevEnd = NaN;
    for (const it of r.items) {
      if (text && !text.endsWith(' ') && !it.str.startsWith(' ') && it.x - prevEnd > 0.15 * Math.max(it.size, 1)) text += ' ';
      text += it.str; prevEnd = it.x + it.w;
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (text) lines.push({ text, y: r.y, size: r.size });
  }
  return lines;
}

const keyOfLine = (t: string): string => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

function weightedMedianSize(pages: Line[][]): number {
  const all = pages.flat().map((l) => ({ s: l.size, n: l.text.length })).sort((a, b) => a.s - b.s);
  const total = all.reduce((n, x) => n + x.n, 0); let acc = 0;
  for (const x of all) { acc += x.n; if (acc >= total / 2) return x.s; }
  return 0;
}

/** A picture whose shorter side is below this is an icon, a rule or a bullet, not content: skipped (counted in a warning). */
export const PDF_MIN_IMAGE_SIDE = 24;

/** The pictures painted on one page, as PNG (unpdf decodes them to pixels and encodes the PNG with plain typed-array code and CompressionStream: no canvas). A picture painted twice on the page is returned once. Returns the number of pictures added. */
async function pagePictures(pdf: unknown, pageNo: number, ctx: ExtractContext, out: DocImage[], skip: { small: number; big: number; beyond: number; failed: number }): Promise<number> {
  const maxImages = Math.max(0, ctx.config.maxImages ?? DEFAULT_MAX_IMAGES); const maxBytes = Math.max(1, ctx.config.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES);
  let found: Awaited<ReturnType<typeof extractImages>>;
  try { found = await extractImages(pdf as any, pageNo, { format: 'png' }); } catch { skip.failed++; return 0; }
  let added = 0; const keys = new Set<string>();
  for (const im of found) {
    if (im.key) { if (keys.has(im.key)) continue; keys.add(im.key); }
    if (Math.min(im.width, im.height) < PDF_MIN_IMAGE_SIDE) { skip.small++; continue; }
    if (im.data.length > maxBytes) { skip.big++; continue; }
    if (out.length >= maxImages) { skip.beyond++; continue; }
    const b = im.bounds; const r2 = (v: number): number => Math.round(v * 100) / 100; const bbox: [number, number, number, number] | undefined = b && [b.x, b.y, b.width, b.height].every((v) => Number.isFinite(v)) ? [r2(b.x), r2(b.y), r2(b.x + b.width), r2(b.y + b.height)] : undefined;
    out.push({ mediaType: 'image/png', bytes: im.data, sha256: await sha256Hex(im.data), width: im.width, height: im.height, place: { page: pageNo, ...(bbox ? { bbox } : {}) } });
    added++;
  }
  return added;
}

export const pdfExtractor: Extractor = {
  id: 'pdf-pdfjs', version: '2', tier: 0, extensions: ['.pdf'],
  sniff: (head) => latin1(head.subarray(0, 1024)).includes('%PDF-'),
  available: () => ({ ok: true }),
  async extract(ctx: ExtractContext): Promise<ExtractedDocument> {
    const warnings: string[] = []; const warn = (m: string): void => { if (!warnings.includes(m)) warnings.push(m); };
    if (pdfHasEncrypt(ctx.bytes)) throw new ExtractError('protected', 'encrypted PDF (/Encrypt in the trailer); never opened');
    let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
    const wantImages = ctx.config.images === true;
    try {
      // Picture mode: no OffscreenCanvas and no ImageDecoder, so pdf.js hands every picture out as pixels (not as a browser bitmap) in the browser as well as in Node.
      pdf = await getDocumentProxy(ctx.bytes.slice(), { isEvalSupported: false, disableAutoFetch: true, disableStream: true, disableRange: true, verbosity: 0, ...(wantImages ? { isOffscreenCanvasSupported: false, isImageDecoderSupported: false } : {}) } as any);
    } catch (e) {
      const name = String((e as Error)?.name ?? '');
      if (name === 'PasswordException') throw new ExtractError('protected', 'password-protected PDF; never opened');
      // The PDF library needs globals that Node.js 20 does not have (`Iterator`): that is the runtime, not the file. Reported as unsupported so the file is not called corrupt and is retried after a Node upgrade.
      if (/could not be resolved|Iterator is not defined/.test(String((e as Error)?.message ?? e))) {
        const nodeVersion = typeof process !== 'undefined' && process?.versions?.node ? process.version : '';
        throw new ExtractError('unsupported', nodeVersion
          ? `PDF reading needs Node.js 22 or newer (this is ${nodeVersion}); Word, Excel and text files are read on Node.js 20`
          : 'PDF reading needs a browser that has the global Iterator (Chrome 122, Edge 122, Firefox 131, Safari 18.4 or newer); Word, Excel and text files do not need it');
      }
      throw new ExtractError('corrupt', 'PDF could not be read: ' + oneLine(e));
    }
    try {
      const total = pdf.numPages; const limit = Math.min(total, Math.max(1, ctx.config.maxPages));
      let truncated: ExtractedDocument['truncated'];
      if (limit < total) { truncated = 'maxPages'; warn(`only the first ${limit} of ${total} pages were extracted (maxPages)`); }
      const pageLines: Line[][] = []; const status: PageStatus[] = [];
      const docImages: DocImage[] = []; const imgSkip = { small: 0, big: 0, beyond: 0, failed: 0 };
      for (let p = 1; p <= limit; p++) {
        await tick();
        if (ctx.signal.aborted) { truncated = 'timeout'; warn(`stopped at the per-file time limit after ${p - 1} of ${limit} pages`); break; }
        let lines: Line[] = [];
        try {
          const page = await pdf.getPage(p); const tc = await page.getTextContent();
          const items: Item[] = [];
          for (const it of tc.items as any[]) {
            if (typeof it.str !== 'string') continue;
            const t: number[] = it.transform ?? [1, 0, 0, 1, 0, 0];
            items.push({ str: it.str, x: t[4] ?? 0, y: t[5] ?? 0, w: Number(it.width) || 0, size: Math.hypot(t[2] ?? 0, t[3] ?? 0) || Number(it.height) || 10 });
          }
          lines = buildLines(items);
          page.cleanup();
        } catch (e) { warn(`page ${p} could not be read: ${oneLine(e)}`); }
        pageLines.push(lines);
        if (wantImages && !ctx.signal.aborted) await pagePictures(pdf, p, ctx, docImages, imgSkip);
        const chars = lines.reduce((n, l) => n + l.text.replace(/\s/g, '').length, 0);
        status.push({ page: p, chars, status: chars === 0 ? 'empty' : chars < PDF_EMPTY_PAGE_CHARS ? 'sparse' : 'text' });
      }

      // repeated header / footer lines: the first or last two lines of a page that recur (digits ignored) on more than half the pages
      const done = pageLines.length; const demote = new Set<string>(); const firstSeen = new Map<string, { text: string; first: number; last: number }>();
      if (done >= 2 && ctx.config.keepRepeatedLines !== true) {
        const counts = new Map<string, number>();
        pageLines.forEach((ls, i) => {
          const edge = new Set<string>();
          for (const l of [...ls.slice(0, 2), ...ls.slice(-2)]) { const k = keyOfLine(l.text); if (k.length >= 3) edge.add(k); }
          for (const k of edge) { counts.set(k, (counts.get(k) ?? 0) + 1); const f = firstSeen.get(k); if (!f) firstSeen.set(k, { text: ls.find((l) => keyOfLine(l.text) === k)!.text, first: i + 1, last: i + 1 }); else f.last = i + 1; }
        });
        for (const [k, n] of counts) if (n > done / 2) demote.add(k);
      }

      const median = weightedMedianSize(pageLines); const blocks: Block[] = []; const trail: string[] = [];
      const path = (): string[] => trail.filter(Boolean);
      pageLines.forEach((ls, i) => {
        const page = i + 1; const body = ls.filter((l, idx) => !(demote.size && (idx < 2 || idx >= ls.length - 2) && demote.has(keyOfLine(l.text))));
        let cur: string[] = []; let prev: Line | null = null;
        const flush = (): void => { if (cur.length) { const anchor: Anchor = { page, headingPath: path() }; blocks.push({ kind: 'para', text: cur.join(' '), anchor }); cur = []; } };
        for (const l of body) {
          const ratio = median > 0 ? l.size / median : 1;
          if (ratio >= 1.25 && l.text.length <= 120 && l.text.length >= 2) {
            flush(); const level = ratio >= 1.8 ? 1 : ratio >= 1.5 ? 2 : 3;
            trail.length = level - 1; trail[level - 1] = l.text;
            blocks.push({ kind: 'heading', level, text: l.text, anchor: { page, headingPath: path() } }); prev = null; continue;
          }
          if (prev && (prev.y - l.y > 1.6 * Math.max(prev.size, l.size) || Math.abs(prev.size - l.size) > 0.2 * prev.size)) flush();
          cur.push(l.text); prev = l;
        }
        flush();
      });
      for (const [k, f] of firstSeen) if (demote.has(k)) { const anchor: Anchor = { page: f.first }; if (f.last !== f.first) anchor.pageEnd = f.last; blocks.push({ kind: 'note', text: 'Header/footer: ' + f.text, anchor }); }

      const empties = status.filter((s) => s.status === 'empty').length;
      if (empties) warn(`${empties} of ${done} page(s) have no usable text layer (scanned or image-only; OCR is not part of this release): ${status.filter((s) => s.status === 'empty').slice(0, 20).map((s) => s.page).join(', ')}${empties > 20 ? ', ...' : ''}`);
      const sparse = status.filter((s) => s.status === 'sparse');
      if (sparse.length) warn(`${sparse.length} of ${done} page(s) have very little text (under ${PDF_EMPTY_PAGE_CHARS} characters; it is indexed; a scanned page that carries only a page number looks like this): ${sparse.slice(0, 20).map((s) => s.page).join(', ')}${sparse.length > 20 ? ', ...' : ''}`);
      if (wantImages) {
        if (imgSkip.small) warn(`${imgSkip.small} picture(s) smaller than ${PDF_MIN_IMAGE_SIDE} px on a side (icons, rules, bullets) not extracted`);
        if (imgSkip.big) warn(`${imgSkip.big} picture(s) larger than ${ctx.config.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES} bytes (maxImageBytes) as PNG not extracted`);
        if (imgSkip.beyond) warn(`${imgSkip.beyond} picture(s) beyond the limit of ${ctx.config.maxImages ?? DEFAULT_MAX_IMAGES} (maxImages) not extracted`);
        if (imgSkip.failed) warn(`${imgSkip.failed} page(s) could not be read for pictures`);
      }
      const meta: ExtractedDocument['meta'] = { format: 'pdf', pages: total };
      try {
        const md: any = await pdf.getMetadata(); const info = md?.info ?? {};
        if (typeof info.Title === 'string' && info.Title.trim()) meta.title = info.Title.trim();
        if (typeof info.Author === 'string' && info.Author.trim()) meta.author = info.Author.trim();
        if (typeof info.CreationDate === 'string' && info.CreationDate.trim()) meta.created = info.CreationDate.trim();
      } catch { /* metadata is optional */ }
      const quality: ExtractedDocument['quality'] = done > 0 && empties === done ? 'empty' : empties || truncated ? 'partial' : 'native';
      const out: ExtractedDocument = { meta, blocks, quality, warnings, extractor: { id: pdfExtractor.id, version: pdfExtractor.version }, pageStatus: status };
      if (truncated) out.truncated = truncated;
      if (wantImages) out.images = docImages;
      return out;
    } finally { try { await (pdf as any).destroy?.(); } catch { /* ignore */ } }
  },
};
