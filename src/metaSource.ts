// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Where the metadata TEXT comes from, per document: the header and footer parts of a Word file (tables kept as tables), the beginning of its body (the first table and the first lines: the page-1 fallback), the text of page 1 of a PDF (cells split where the columns are), the first lines of a text file,
 *  and the sidecar files. Loaded only by the index phase (it pulls in the zip and PDF readers); a search never loads it. Nothing is executed and nothing leaves the machine; a file that cannot be read gives an empty source, never an error. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bytesToText, decodeEntities, makeParser, parseXml } from './extract/xmlUtil.js';
import { readZipSafe } from './extract/zipGuard.js';
import { isSecretLike } from './scan.js';
import { textToBlocks } from './metaRead.js';
import type { ResolvedMetadata } from './metaConfig.js';
import type { MetaBlock, MetaSourceBlocks } from './metaTypes.js';

const MAX_CELL = 400; const MAX_ROWS = 60; const MAX_BLOCKS = 80; const MAX_LINES = 60; const MAX_BODY_XML = 2 * 1024 * 1024; const PDF_TIMEOUT_MS = 20_000;
const WORD_EXT = new Set(['.docx', '.docm', '.dotx', '.dotm']); const TEXT_EXT = new Set(['.md', '.mdx', '.txt', '.rst', '.adoc', '.html', '.htm']);
const TAB = '\u0001';
const clip = (s: string): string => { const t = s.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim(); return t.length > MAX_CELL ? t.slice(0, MAX_CELL) : t; };

// ---- Word --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const keyOf = (n: any): string => { for (const k in n) if (k !== ':@') return k; return ''; };
const kidsOf = (n: any): any[] => { const k = keyOf(n); return Array.isArray(n[k]) ? n[k] : []; };
const attr = (n: any, name: string): string | undefined => { const v = n?.[':@']?.['@_' + name]; return typeof v === 'string' ? v : undefined; };

/** The text of a paragraph's content. Text-box paragraphs are not part of it: they are put in `boxes` (one entry per paragraph) so a title block drawn as text boxes is still read. */
function paraText(kids: any[], boxes: string[]): string {
  let out = '';
  for (const n of kids) {
    const k = keyOf(n); const ks = kidsOf(n);
    switch (k) {
      case 't': out += decodeEntities(ks.map((x) => (typeof x['#text'] === 'string' ? x['#text'] : '')).join('')); break;
      case 'tab': case 'ptab': out += TAB; break;   // (`ptab`: an absolute-position tab, how a header with a left and a right part is made)   // (a tab stop between two texts is a column of a header written without a table: `blocksOf` splits there)
      case 'br': case 'cr': out += ' '; break;
      case 'sdt': out += ' ' + paraText(ks, boxes) + ' '; break;   // (a content control: two of them side by side are two values, not one word)
      case 'noBreakHyphen': out += '-'; break;
      case 'pPr': case 'rPr': case 'instrText': case 'delText': case 'Fallback': break;
      case 'txbxContent': for (const p of ks) if (keyOf(p) === 'p') { const inner: string[] = []; const t = paraText(kidsOf(p), inner).trim(); if (t) boxes.push(t); boxes.push(...inner); } break;
      case 'AlternateContent': for (const c of ks) if (keyOf(c) === 'Choice') out += paraText(kidsOf(c), boxes); break;
      default: out += paraText(ks, boxes);
    }
  }
  return out;
}

/** A table as rows of cells. A cell spanning several columns is followed by empty cells so the columns stay where they are; the continuation of a vertically merged cell is empty; a cell of several paragraphs keeps its line breaks. */
function tableOf(kids: any[]): string[][] {
  const rows: string[][] = [];
  for (const tr of kids) {
    if (keyOf(tr) !== 'tr' || rows.length >= MAX_ROWS) continue; const cells: string[] = [];
    for (const tc of kidsOf(tr)) {
      if (keyOf(tc) !== 'tc') continue; const ks = kidsOf(tc); let span = 1; let cont = false;
      for (const x of ks) if (keyOf(x) === 'tcPr') for (const y of kidsOf(x)) { const k = keyOf(y); if (k === 'gridSpan') span = Math.max(1, Math.min(20, parseInt(attr(y, 'val') ?? '1', 10) || 1)); else if (k === 'vMerge') cont = (attr(y, 'val') ?? 'continue') !== 'restart'; }
      const lines: string[] = []; collect(ks, lines);
      cells.push(cont ? '' : clip(lines.join('\n'))); for (let i = 1; i < span; i++) cells.push('');
    }
    rows.push(cells);
  }
  return rows;
}
/** The text lines of block-level content (paragraphs, text boxes, a nested table as one line per row, content controls). */
function collect(kids: any[], lines: string[]): void {
  for (const n of kids) {
    const k = keyOf(n); const ks = kidsOf(n);
    if (k === 'p') { const boxes: string[] = []; const t = paraText(ks, boxes).split(TAB).join(' ').trim(); if (t) lines.push(t); lines.push(...boxes.map((b) => b.split(TAB).join(' '))); }
    else if (k === 'tbl') { for (const r of tableOf(ks)) { const t = r.filter(Boolean).join(' | '); if (t) lines.push(t); } }
    else if (k === 'sdt') for (const c of ks) if (keyOf(c) === 'sdtContent') collect(kidsOf(c), lines);
  }
}
/** Block-level content as blocks, in order: a line of text per paragraph (and text box), a table per table. `limit` bounds the blocks and the lines taken (the beginning of a body). */
function blocksOf(kids: any[], out: MetaBlock[], limit?: { blocks: number; lines: number }): void {
  for (const n of kids) {
    if (limit && (out.length >= limit.blocks || out.filter((b) => typeof b === 'string').length >= limit.lines)) return;
    const k = keyOf(n); const ks = kidsOf(n);
    if (k === 'p') {
      const boxes: string[] = []; const raw = paraText(ks, boxes);
      const cells = raw.includes(TAB) ? raw.split(TAB).map((x) => clip(x)).filter(Boolean) : [];
      if (cells.length >= 2) out.push([cells]); else { const t = clip(raw.split(TAB).join(' ')); if (t) out.push(t); }   // a line with tab stops is one row of cells: `Process No<tab>QMS-1042<tab>Revision<tab>B`
      for (const b of boxes) { const c = clip(b.split(TAB).join(' ')); if (c) out.push(c); }
    }
    else if (k === 'tbl') { const t = tableOf(ks); if (t.length) out.push(t); }
    else if (k === 'sdt') for (const c of ks) if (keyOf(c) === 'sdtContent') blocksOf(kidsOf(c), out, limit);
  }
}

/** The header and footer parts of a Word file (all of them: first page, even and default alike, identical ones once) and the beginning of its body. */
export function readDocxBlocks(bytes: Uint8Array, want: { header: boolean; page1: boolean }): MetaSourceBlocks {
  const entries = readZipSafe(bytes, { only: (n) => (want.header && /^word\/(?:header|footer)\d*\.xml$/i.test(n)) || (want.page1 && n === 'word/document.xml') });
  const out: MetaSourceBlocks = {}; const parser = makeParser({ preserveOrder: true });
  if (want.header) {
    const names = [...entries.keys()].filter((n) => /^word\/(?:header|footer)\d*\.xml$/i.test(n)).sort((a, b) => (/header/i.test(a) === /header/i.test(b) ? (a < b ? -1 : 1) : /header/i.test(a) ? -1 : 1));
    const blocks: MetaBlock[] = []; const seen = new Set<string>();
    for (const n of names) {
      let root: any[]; try { root = parseXml(bytesToText(entries.get(n)!), parser); } catch { continue; }
      const part: MetaBlock[] = []; for (const r of root) if (keyOf(r) === 'hdr' || keyOf(r) === 'ftr') blocksOf(kidsOf(r), part);
      for (const b of part) { const key = JSON.stringify(b); if (!seen.has(key)) { seen.add(key); blocks.push(b); } }
    }
    out.header = blocks;
  }
  if (want.page1) {
    const doc = entries.get('word/document.xml'); const blocks: MetaBlock[] = [];
    if (doc && doc.length <= MAX_BODY_XML) {
      try { const root = parseXml(bytesToText(doc), parser); for (const r of root) if (keyOf(r) === 'document') for (const b of kidsOf(r)) if (keyOf(b) === 'body') blocksOf(kidsOf(b), blocks, { blocks: MAX_BLOCKS, lines: MAX_LINES }); } catch { /* an unreadable body gives no first page */ }
    }
    out.page1 = blocks;
  }
  return out;
}

// ---- PDF ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

interface PItem { str: string; x: number; y: number; w: number; size: number }
/** Page-1 text items to rows of cells: items on one baseline make a row, and a gap wider than about one character height starts a new cell (a table's columns). Exported for tests. */
export function pdfRows(items: PItem[]): string[][] {
  // (pdf.js writes the space between two text objects as an item of its own whose width is the gap: the gap is measured between the words, so those items are left out)
  const real = items.filter((i) => i.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Array<{ y: number; size: number; items: PItem[] }> = [];
  for (const it of real) { const row = rows[rows.length - 1]; if (row && Math.abs(row.y - it.y) <= Math.max(1.5, 0.4 * Math.max(row.size, it.size))) { row.items.push(it); row.size = Math.max(row.size, it.size); } else rows.push({ y: it.y, size: it.size, items: [it] }); }
  const out: string[][] = [];
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x); const cells: string[] = []; let cur = ''; let prevEnd = NaN;
    for (const it of r.items) {
      const gap = it.x - prevEnd;
      if (cur.trim() && Number.isFinite(gap) && gap > Math.max(8, 1.0 * Math.max(it.size, 1))) { cells.push(clip(cur)); cur = ''; }
      else if (cur && !cur.endsWith(' ') && !it.str.startsWith(' ') && Number.isFinite(gap) && gap > 0.15 * Math.max(it.size, 1)) cur += ' ';
      cur += it.str; prevEnd = it.x + it.w;
    }
    if (cur.trim()) cells.push(clip(cur)); if (cells.length) out.push(cells);
    if (out.length >= 150) break;
  }
  return out;
}

/** The text of page 1 of a PDF as ONE table of rows of cells. Null when the file is encrypted, has no readable first page or the PDF reader cannot run here (PDF reading needs Node.js 22). */
export async function readPdfPage1(bytes: Uint8Array): Promise<MetaBlock[] | null> {
  const { pdfHasEncrypt } = await import('./extract/pdf.js'); if (pdfHasEncrypt(bytes)) return null;
  const { getDocumentProxy } = await import('unpdf'); let timer: ReturnType<typeof setTimeout> | undefined;
  const work = (async (): Promise<MetaBlock[] | null> => {
    const pdf = await getDocumentProxy(bytes.slice(), { isEvalSupported: false, disableAutoFetch: true, disableStream: true, disableRange: true, verbosity: 0 } as never);
    try {
      const page = await pdf.getPage(1); const tc = await page.getTextContent(); const items: PItem[] = [];
      for (const it of tc.items as any[]) { if (typeof it.str !== 'string') continue; const t: number[] = it.transform ?? [1, 0, 0, 1, 0, 0]; items.push({ str: it.str, x: t[4] ?? 0, y: t[5] ?? 0, w: Number(it.width) || 0, size: Math.hypot(t[2] ?? 0, t[3] ?? 0) || Number(it.height) || 10 }); }
      page.cleanup(); const rows = pdfRows(items); return rows.length ? [rows] : [];
    } finally { try { await (pdf as any).destroy?.(); } catch { /* ignore */ } }
  })();
  const limit = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), PDF_TIMEOUT_MS); (timer as { unref?: () => void }).unref?.(); });
  try { return await Promise.race([work.catch(() => null), limit]); } finally { if (timer) clearTimeout(timer); }
}

// ---- text files -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The first lines of a text file as blocks (a `|` table is a table; HTML is reduced to its text). */
export function readTextBlocks(file: string, ext: string): MetaBlock[] {
  let fd: number | undefined; let text = '';
  try { fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(64 * 1024); const n = fs.readSync(fd, buf, 0, buf.length, 0); text = buf.toString('utf8', 0, n); } catch { return []; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ } }
  if (ext === '.html' || ext === '.htm') text = text.replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, ' ').replace(/<\/t[dh]>/gi, ' | ').replace(/<\/(?:p|div|tr|li|br|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const lines = text.split(/\r?\n/).slice(0, 120).map((l) => (l.length > MAX_CELL ? l.slice(0, MAX_CELL) : l));
  return textToBlocks(lines.join('\n')).slice(0, MAX_BLOCKS);
}

// ---- one document ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Read the header / first-page source of one file. `maxBytes` = the library's per-file size limit (a larger file gives nothing). Never throws. */
export async function readSource(file: string, rm: ResolvedMetadata, maxBytes: number): Promise<MetaSourceBlocks> {
  const want = { header: rm.sources.includes('header'), page1: rm.sources.includes('page1') }; if (!want.header && !want.page1) return {};
  const ext = path.extname(file).toLowerCase();
  try {
    if (WORD_EXT.has(ext)) { const st = fs.statSync(file); if (st.size > maxBytes) return {}; return readDocxBlocks(new Uint8Array(fs.readFileSync(file)), want); }
    if (ext === '.pdf') { if (!want.page1) return {}; const st = fs.statSync(file); if (st.size > maxBytes) return {}; const b = await readPdfPage1(new Uint8Array(fs.readFileSync(file))); return b ? { page1: b } : {}; }
    if (TEXT_EXT.has(ext)) return want.page1 ? { page1: readTextBlocks(file, ext) } : {};
  } catch { /* an unreadable file has no header to read */ }
  return {};
}

// ---- sidecar files -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface Sidecar { obj?: Record<string, unknown>; /** changes when the data that applies to the file changes ('' = none) */ sig: string }
const MAX_SIDECAR = 1024 * 1024;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const slash = (p: string): string => p.split(path.sep).join('/');

/** The sidecar data of a library: `<file>.meta.json` next to a document, and one `library.meta.json` at the library's folder mapping relative paths to fields; the file's own sidecar wins field by field. Read lazily, each file once per run. Mistakes are collected in `problems`. */
export class SidecarReader {
  readonly problems: string[] = []; private libs = new Map<string, Record<string, unknown> | null>();
  constructor(private roots: string[]) {}
  private readJson(file: string, label: string): unknown | undefined {
    let st: fs.Stats; try { st = fs.lstatSync(file); } catch { return undefined; }
    if (!st.isFile() || isSecretLike(path.basename(file))) { if (st.isSymbolicLink()) this.problems.push(`${label}: a symbolic link is never followed`); return undefined; }
    if (st.size > MAX_SIDECAR) { this.problems.push(`${label}: larger than 1 MB, not read`); return undefined; }
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.problems.push(`${label}: not valid JSON, not used`); return undefined; }
  }
  private library(root: string): Record<string, unknown> | null {
    if (this.libs.has(root)) return this.libs.get(root)!;
    const j = this.readJson(path.join(root, 'library.meta.json'), 'library.meta.json'); let m: Record<string, unknown> | null = null;
    if (j !== undefined) { if (isObj(j)) m = j; else this.problems.push('library.meta.json: must be an object that maps relative paths to fields, not used'); }
    this.libs.set(root, m); return m;
  }
  /** The sidecar data of one file (an empty result when it has none). */
  for(file: string): Sidecar {
    let obj: Record<string, unknown> | undefined;
    for (const root of this.roots) {
      const rel = path.relative(root, file); if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const lib = this.library(root); const own = lib?.[slash(rel)]; if (isObj(own)) { obj = { ...own }; break; }
      if (own !== undefined) this.problems.push(`library.meta.json: the entry for ${slash(rel).slice(0, 80)} must be an object (ignored)`);
    }
    const j = this.readJson(file + '.meta.json', `${path.basename(file)}.meta.json`);
    if (j !== undefined) { if (isObj(j)) obj = { ...obj, ...j }; else this.problems.push(`${path.basename(file)}.meta.json: must be an object (ignored)`); }
    if (!obj) return { sig: '' };
    for (const k of Object.keys(obj)) if (k.startsWith('$') || k.startsWith('_')) delete obj[k];
    return { obj, sig: createHash('sha1').update(JSON.stringify(Object.keys(obj).sort().map((k) => [k, obj![k]]))).digest('hex').slice(0, 16) };
  }
}
