// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `extractFile`: registry -> extractor -> normalize -> cache, with per-file limits and non-fatal per-file failures (design 3.8). It never throws for a bad file: the result carries a `status` and a one-line `reason`. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cacheGet, cacheKey, cachePut } from './cache.js';
import { NORMALIZE_VERSION, normalize } from './normalize.js';
import { resolveExtractor } from './registry.js';
import { ExtractError, type ExtractConfig, type ExtractedDocument, type PageStatus } from './types.js';
import { oneLine } from './zipGuard.js';

export * from './types.js';
export { normalize, locForLine, locForRange, NORMALIZE_VERSION, type Loc } from './normalize.js';
export { resolveExtractor, sniffFormat, EXTRACTORS } from './registry.js';
export { cacheKey, cacheGet, cachePut } from './cache.js';
export { readZipSafe, inspectZip, DEFAULT_ZIP_LIMITS } from './zipGuard.js';

/** After the per-file timeout fires, how long a cooperative extractor may take to hand back the pages it has before the file is given up on. */
const TIMEOUT_GRACE_MS = 3000;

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
}

/** Only the settings that change what an extractor produces belong in the cache key (not the timeout). */
function configSlice(c: ExtractConfig): unknown { return { maxPages: c.maxPages, maxTextKB: c.maxTextKB, maxRows: c.maxRows, maxGroupChars: c.maxGroupChars, normalize: NORMALIZE_VERSION }; }

export function truncateText(md: string, maxTextKB: number): { text: string; cut: boolean } {
  const limit = Math.max(1, maxTextKB) * 1024;
  if (Buffer.byteLength(md, 'utf8') <= limit) return { text: md, cut: false };
  let end = Math.min(md.length, limit); while (end > 0 && Buffer.byteLength(md.slice(0, end), 'utf8') > limit) end = Math.floor(end * 0.95);
  const nl = md.lastIndexOf('\n', end); const text = md.slice(0, nl > 0 ? nl : end);
  return { text: text + `\n\n<!-- truncated: extracted text limit of ${maxTextKB} KB reached -->\n`, cut: true };
}

const formatFlag = (id: string, c: ExtractConfig): boolean => (id.startsWith('docx') ? c.docx : id.startsWith('xlsx') ? c.xlsx : id.startsWith('pdf') ? c.pdf : id.startsWith('csv') ? c.csv : true) !== false;

export async function extractFile(file: string, config: Partial<ExtractConfig> = {}, cacheDir?: string): Promise<ExtractResult> {
  const cfg: ExtractConfig = { ...DEFAULT_EXTRACT_CONFIG, ...config };
  const base: ExtractResult = { status: 'failed:error', file, warnings: [], cached: false };
  const fail = (status: ExtractStatus, reason: string, extra: Partial<ExtractResult> = {}): ExtractResult => ({ ...base, ...extra, status, reason });
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch (e) { return fail('failed:error', 'cannot read the file: ' + oneLine(e)); }
  if (!st.isFile()) return fail('failed:error', 'not a regular file');
  if (st.size > cfg.maxFileMB * 1024 * 1024) return fail('sourceTooLarge', `larger than ${cfg.maxFileMB} MB (maxFileMB)`, { size: st.size });
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(fs.readFileSync(file)); } catch (e) { return fail('failed:error', 'cannot read the file: ' + oneLine(e)); }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const known = { sha256, size: bytes.length };

  const res = resolveExtractor(file, bytes.subarray(0, 4096), bytes);
  if (!res) return fail('unsupported', 'unknown file type (no extractor); the plain-text path applies', known);
  if (res.kind === 'unsupported') return fail('unsupported', res.reason, known);
  if (res.kind === 'protected') return fail('protected', res.reason, known);
  const x = res.extractor;
  if (!formatFlag(x.id, cfg)) return fail('unsupported', `${path.extname(file).toLowerCase()} extraction is switched off in the configuration`, known);

  const key = cacheKey(sha256, x, configSlice(cfg));
  if (cacheDir) {
    const hit = cacheGet<Partial<ExtractResult> & { status: ExtractStatus }>(cacheDir, key);
    if (hit && (hit.meta.status === 'ok' || hit.meta.status === 'partial' || hit.meta.status === 'empty')) {
      return { ...base, ...hit.meta, file, markdown: hit.markdown, cached: true, cachePath: hit.mdPath, warnings: hit.meta.warnings ?? [] };
    }
  }

  // Timeout: the first timer aborts the signal (extractors check it between pages / sheets and return what they have); a grace timer then gives up on an extractor that cannot be interrupted (a library call that never yields).
  const ac = new AbortController(); const timers: NodeJS.Timeout[] = [];
  const timedOut = new Promise<never>((_, rej) => {
    const t1 = setTimeout(() => { ac.abort(); const t2 = setTimeout(() => rej(new ExtractError('timeout', `exceeded the per-file time limit of ${cfg.timeoutSec}s`)), TIMEOUT_GRACE_MS); t2.unref?.(); timers.push(t2); }, Math.max(0.001, cfg.timeoutSec) * 1000);
    t1.unref?.(); timers.push(t1);
  });
  timedOut.catch(() => undefined);
  const extra: string[] = [...res.notes];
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
  let markdown = normalize(doc, { maxGroupChars: cfg.maxGroupChars });
  const cut = truncateText(markdown, cfg.maxTextKB); markdown = cut.text;
  if (cut.cut) warnings.push(`extracted text cut at ${cfg.maxTextKB} KB (maxTextKB)`);
  let status: ExtractStatus = doc.quality === 'empty' || !markdown.trim() ? 'empty' : doc.quality === 'partial' || doc.truncated || cut.cut ? 'partial' : 'ok';
  let reason: string | undefined;
  if (doc.truncated === 'timeout') { status = 'timeout'; reason = `stopped at the per-file time limit of ${cfg.timeoutSec}s; the pages done are kept`; }
  else if (status === 'empty') reason = 'no extractable text';
  else if (status === 'partial') reason = doc.truncated === 'maxPages' ? `first ${cfg.maxPages} pages only (maxPages)` : doc.truncated === 'maxRows' ? `rows cut at ${cfg.maxRows}` : cut.cut ? `text cut at ${cfg.maxTextKB} KB` : 'some pages have no text layer';
  const result: ExtractResult = { ...base, ...known, status, ...(reason ? { reason } : {}), extractor: doc.extractor, markdown, meta: doc.meta, quality: doc.quality, warnings, ...(doc.pageStatus ? { pageStatus: doc.pageStatus } : {}), ...(cut.cut ? { textTruncated: true } : {}) };
  if (cacheDir && status !== 'timeout') {
    try { const { markdown: _m, cached: _c, cachePath: _p, file: _f, ...meta } = result; void _m; void _c; void _p; void _f; result.cachePath = cachePut(cacheDir, key, markdown, { ...meta, source: { name: path.basename(file), sha256, size: bytes.length } }); }
    catch (e) { result.warnings.push('cache write failed: ' + oneLine(e)); }
  }
  return result;
}
