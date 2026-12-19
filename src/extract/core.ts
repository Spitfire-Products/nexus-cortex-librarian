// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The part of `extractFile` that does not touch a disk: the result types, the default limits, the per-file gate (unknown type, legacy, encrypted, format switched off) and the run (timeout -> extractor -> normalize -> text cut). `index.ts` (Node: reads the file, hashes it, uses the cache) and `browser.ts` (bytes in, no cache) both call it, so the two entries cannot drift apart. No `node:` imports, no `Buffer`, no `process` here. */
import { NORMALIZE_VERSION, normalize, type BlockLines } from './normalize.js';
import { resolveFormat } from './formats.js';
import { ExtractError, type DocImage, type ExtractConfig, type ExtractedDocument, type ExtractedImage, type Extractor, type ImageAnchor, type PageStatus } from './types.js';
import { extname, utf8Length } from './util.js';
import { oneLine } from './zipGuard.js';

/** After the per-file timeout fires, how long a cooperative extractor may take to hand back the pages it has before the file is given up on. */
export const TIMEOUT_GRACE_MS = 3000;

export const DEFAULT_EXTRACT_CONFIG: ExtractConfig = { maxFileMB: 100, maxPages: 400, maxTextKB: 2000, timeoutSec: 120, maxRows: 50_000, maxGroupChars: 1000 };

export type ExtractStatus = 'ok' | 'partial' | 'empty' | 'protected' | 'failed:corrupt' | 'failed:unsafe' | 'failed:error' | 'unsupported' | 'sourceTooLarge' | 'timeout';

export interface ExtractResult {
  status: ExtractStatus;
  /** One line, no paths: why the status is not `ok`. */
  reason?: string;
  file: string;
  sha256?: string; size?: number;
  extractor?: { id: string; version: string };
  /** Normalized Markdown (present for ok, partial, empty and timeout-with-pages). */
  markdown?: string;
  meta?: ExtractedDocument['meta'];
  quality?: ExtractedDocument['quality'];
  warnings: string[];
  pageStatus?: PageStatus[];
  /** The extracted text was cut at `maxTextKB`. */
  textTruncated?: boolean;
  cached: boolean; cachePath?: string;
  /** Only when the `images` option is on (and the format can hold pictures): the pictures in document order, each with its place in `markdown`. Absent otherwise; an empty list = none found. Never cached. */
  images?: ExtractedImage[];
  /** Only with `images` and `imageDetail` (Word): how many picture files only a header or footer uses (not returned, no warning). Absent when none. */
  headerFooterImages?: number;
}

const lineCountOf = (md: string): number => (md ? md.split('\n').length - (md.endsWith('\n') ? 1 : 0) : 0);

/** Turn the extractor's block-based picture places into line numbers of the final text, and give each picture its stable id and index. Pictures whose place is beyond a cut text are dropped with a warning. */
function placeImages(images: DocImage[], lines: Array<BlockLines | undefined>, markdown: string, warnings: string[]): ExtractedImage[] {
  const total = lineCountOf(markdown); const mdLines = markdown.split('\n');
  const pageLine = new Map<number, number>();
  mdLines.forEach((l, i) => { const m = /^<!-- p:(\d+)(?: ocr)? -->$/.exec(l); if (m && !pageLine.has(Number(m[1]))) pageLine.set(Number(m[1]), i + 1); });
  const seen = new Map<string, number>(); const out: ExtractedImage[] = []; let cut = 0;
  for (const im of images) {
    const pl = im.place; const anchor: ImageAnchor = { line: 0 };
    if (pl.page !== undefined && pl.blockIndex === undefined) {
      const mk = pageLine.get(pl.page); const first = mk !== undefined && mk + 1 <= total ? mk + 1 : 0;   // the first text line of the page follows its marker
      anchor.line = first;
    } else if (pl.blockIndex !== undefined && pl.blockIndex >= 0) {
      const b = lines[pl.blockIndex]; if (!b) { cut++; continue; }
      const at = pl.row !== undefined ? b.rows?.[pl.row] : undefined; anchor.line = at ?? b.last;
      if (pl.nextBlockIndex !== undefined) { const nb = lines[pl.nextBlockIndex]; if (nb && nb.first <= total) anchor.nextLine = nb.first; }
      if (anchor.line > total) { cut++; continue; }
    } else {
      const nb = pl.nextBlockIndex !== undefined ? lines[pl.nextBlockIndex] : lines.find((x) => x !== undefined);
      if (nb && nb.first <= total) anchor.nextLine = nb.first;
    }
    if (pl.paragraphIndex !== undefined) anchor.paragraphIndex = pl.paragraphIndex;
    if (pl.page !== undefined) anchor.page = pl.page;
    if (pl.bbox) anchor.bbox = pl.bbox;
    const n = (seen.get(im.sha256) ?? 0) + 1; seen.set(im.sha256, n);
    const { place: _p, ...rest } = im; void _p;
    out.push({ id: `img-${im.sha256.slice(0, 12)}${n > 1 ? '-' + n : ''}`, index: out.length, ...rest, anchor });
  }
  if (cut) warnings.push(`${cut} image(s) lie beyond the extracted text that was cut (maxTextKB) and are not returned`);
  return out;
}

/** Only the settings that change what an extractor produces belong in the cache key (not the timeout). */
export function configSlice(c: ExtractConfig): unknown { return { maxPages: c.maxPages, maxTextKB: c.maxTextKB, maxRows: c.maxRows, maxGroupChars: c.maxGroupChars, normalize: NORMALIZE_VERSION }; }

export function truncateText(md: string, maxTextKB: number): { text: string; cut: boolean } {
  const limit = Math.max(1, maxTextKB) * 1024;
  if (utf8Length(md) <= limit) return { text: md, cut: false };
  let end = Math.min(md.length, limit); while (end > 0 && utf8Length(md.slice(0, end)) > limit) end = Math.floor(end * 0.95);
  const nl = md.lastIndexOf('\n', end); const text = md.slice(0, nl > 0 ? nl : end);
  return { text: text + `\n\n<!-- truncated: extracted text limit of ${maxTextKB} KB reached -->\n`, cut: true };
}

const formatFlag = (id: string, c: ExtractConfig): boolean => (id.startsWith('docx') ? c.docx : id.startsWith('xlsx') ? c.xlsx : id.startsWith('pdf') ? c.pdf : id.startsWith('csv') ? c.csv : true) !== false;

/** A failed result: the base fields, then `extra`, then the status and reason. */
export const failure = (base: ExtractResult, status: ExtractStatus, reason: string, extra: Partial<ExtractResult> = {}): ExtractResult => ({ ...base, ...extra, status, reason });

export type Plan =
  | { kind: 'fail'; status: ExtractStatus; reason: string }
  | { kind: 'run'; id: string; notes: string[] };

/** The per-file gate: which extractor (by id) reads these bytes, or why none does. Nothing is loaded or run. */
export function planExtraction(file: string, bytes: Uint8Array, cfg: ExtractConfig): Plan {
  const res = resolveFormat(file, bytes.subarray(0, 4096), bytes);
  if (!res) return { kind: 'fail', status: 'unsupported', reason: 'unknown file type (no extractor); the plain-text path applies' };
  if (res.kind === 'unsupported') return { kind: 'fail', status: 'unsupported', reason: res.reason };
  if (res.kind === 'protected') return { kind: 'fail', status: 'protected', reason: res.reason };
  if (!formatFlag(res.id, cfg)) return { kind: 'fail', status: 'unsupported', reason: `${extname(file).toLowerCase()} extraction is switched off in the configuration` };
  return { kind: 'run', id: res.id, notes: res.notes };
}

/** Run one extractor over the bytes under the per-file timeout and normalize the result. Never throws for a bad file: the result carries the status and reason. Does not look at a cache. */
export async function runExtractor(x: Extractor, notes: string[], file: string, bytes: Uint8Array, sha256: string, cfg: ExtractConfig, base: ExtractResult, known: Partial<ExtractResult>): Promise<ExtractResult> {
  const fail = (status: ExtractStatus, reason: string, extra: Partial<ExtractResult> = {}): ExtractResult => failure(base, status, reason, extra);
  // Timeout: the first timer aborts the signal (extractors check it between pages / sheets and return what they have); a grace timer then gives up on an extractor that cannot be interrupted (a library call that never yields).
  const ac = new AbortController(); const timers: ReturnType<typeof setTimeout>[] = [];
  const unref = (t: ReturnType<typeof setTimeout>): void => { (t as { unref?: () => void }).unref?.(); };
  const timedOut = new Promise<never>((_, rej) => {
    const t1 = setTimeout(() => { ac.abort(); const t2 = setTimeout(() => rej(new ExtractError('timeout', `exceeded the per-file time limit of ${cfg.timeoutSec}s`)), TIMEOUT_GRACE_MS); unref(t2); timers.push(t2); }, Math.max(0.001, cfg.timeoutSec) * 1000);
    unref(t1); timers.push(t1);
  });
  timedOut.catch(() => undefined);
  const extra: string[] = [...notes];
  let doc: ExtractedDocument;
  try {
    doc = await Promise.race([x.extract({ file, size: bytes.length, sha256, bytes, config: cfg, signal: ac.signal, tools: {}, log: (e) => { if (e.type === 'warn') extra.push(e.message); } }), timedOut]);
  } catch (e) {
    if (e instanceof ExtractError) {
      const map: Record<string, ExtractStatus> = { corrupt: 'failed:corrupt', protected: 'protected', unsafe: 'failed:unsafe', unsupported: 'unsupported', timeout: 'timeout' };
      return fail(map[e.code] ?? 'failed:error', e.message, { ...known, extractor: { id: x.id, version: x.version } });
    }
    return fail('failed:corrupt', `${x.id} could not read the file: ${oneLine(e)}`, { ...known, extractor: { id: x.id, version: x.version } });
  } finally { for (const t of timers) clearTimeout(t); }

  const warnings = [...extra, ...doc.warnings];
  const blockLines: Array<BlockLines | undefined> = [];
  let markdown = normalize(doc, { maxGroupChars: cfg.maxGroupChars, ...(doc.images ? { lines: blockLines } : {}) });
  const cut = truncateText(markdown, cfg.maxTextKB); markdown = cut.text;
  if (cut.cut) warnings.push(`extracted text cut at ${cfg.maxTextKB} KB (maxTextKB)`);
  let status: ExtractStatus = doc.quality === 'empty' || !markdown.trim() ? 'empty' : doc.quality === 'partial' || doc.truncated || cut.cut ? 'partial' : 'ok';
  let reason: string | undefined;
  if (doc.truncated === 'timeout') { status = 'timeout'; reason = `stopped at the per-file time limit of ${cfg.timeoutSec}s; the pages done are kept`; }
  else if (status === 'empty') reason = 'no extractable text';
  else if (status === 'partial') reason = doc.truncated === 'maxPages' ? `first ${cfg.maxPages} pages only (maxPages)` : doc.truncated === 'maxRows' ? `rows cut at ${cfg.maxRows}` : cut.cut ? `text cut at ${cfg.maxTextKB} KB` : 'some pages have no text layer';
  const images = cfg.images === true ? placeImages(doc.images ?? [], blockLines, markdown, warnings) : undefined;   // after the text cut: line numbers are those of the returned text
  return { ...base, ...known, status, ...(reason ? { reason } : {}), extractor: doc.extractor, markdown, meta: doc.meta, quality: doc.quality, warnings, ...(doc.pageStatus ? { pageStatus: doc.pageStatus } : {}), ...(cut.cut ? { textTruncated: true } : {}), ...(images ? { images } : {}), ...(cfg.images === true && doc.headerFooterImages ? { headerFooterImages: doc.headerFooterImages } : {}) };
}
