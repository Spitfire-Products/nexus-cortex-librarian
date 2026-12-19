// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `extractFile`: registry -> extractor -> normalize -> cache, with per-file limits and non-fatal per-file failures (design 3.8). It never throws for a bad file: the result carries a `status` and a one-line `reason`. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cacheGet, cacheKey, cachePut } from './cache.js';
import { DEFAULT_EXTRACT_CONFIG, configSlice, failure, planExtraction, runExtractor, type ExtractResult, type ExtractStatus } from './core.js';
import { EXTRACTORS } from './registry.js';
import type { ExtractConfig } from './types.js';
import { oneLine } from './zipGuard.js';

export * from './types.js';
export { normalize, locForLine, locForRange, NORMALIZE_VERSION, type Loc } from './normalize.js';
export { resolveExtractor, sniffFormat, EXTRACTORS } from './registry.js';
export { cacheKey, cacheGet, cachePut } from './cache.js';
export { readZipSafe, inspectZip, DEFAULT_ZIP_LIMITS } from './zipGuard.js';

export { DEFAULT_EXTRACT_CONFIG, truncateText, type ExtractResult, type ExtractStatus } from './core.js';

export async function extractFile(file: string, config: Partial<ExtractConfig> = {}, cacheDir?: string): Promise<ExtractResult> {
  const cfg: ExtractConfig = { ...DEFAULT_EXTRACT_CONFIG, ...config };
  const base: ExtractResult = { status: 'failed:error', file, warnings: [], cached: false };
  const fail = (status: ExtractStatus, reason: string, extra: Partial<ExtractResult> = {}): ExtractResult => failure(base, status, reason, extra);
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch (e) { return fail('failed:error', 'cannot read the file: ' + oneLine(e)); }
  if (!st.isFile()) return fail('failed:error', 'not a regular file');
  if (st.size > cfg.maxFileMB * 1024 * 1024) return fail('sourceTooLarge', `larger than ${cfg.maxFileMB} MB (maxFileMB)`, { size: st.size });
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(fs.readFileSync(file)); } catch (e) { return fail('failed:error', 'cannot read the file: ' + oneLine(e)); }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const known = { sha256, size: bytes.length };

  const plan = planExtraction(file, bytes, cfg);
  if (plan.kind === 'fail') return fail(plan.status, plan.reason, known);
  const x = EXTRACTORS.find((e) => e.id === plan.id)!;

  const key = cacheKey(sha256, x, configSlice(cfg));
  const useCache = !!cacheDir && cfg.images !== true && cfg.dedupeTextBoxes !== true;   // a result with pictures, or with the text boxes read once, is never read from or written to the text cache (it holds markdown and meta only; the cache key does not name these options)
  if (cacheDir && useCache) {
    const hit = cacheGet<Partial<ExtractResult> & { status: ExtractStatus }>(cacheDir, key);
    if (hit && (hit.meta.status === 'ok' || hit.meta.status === 'partial' || hit.meta.status === 'empty')) {
      return { ...base, ...hit.meta, file, markdown: hit.markdown, cached: true, cachePath: hit.mdPath, warnings: hit.meta.warnings ?? [] };
    }
  }

  const result = await runExtractor(x, plan.notes, file, bytes, sha256, cfg, base, known);
  if (cacheDir && useCache && (result.status === 'ok' || result.status === 'partial' || result.status === 'empty')) {
    try { const { markdown: _m, cached: _c, cachePath: _p, file: _f, ...meta } = result; void _m; void _c; void _p; void _f; result.cachePath = cachePut(cacheDir, key, result.markdown ?? '', { ...meta, source: { name: path.basename(file), sha256, size: bytes.length } }); }
    catch (e) { result.warnings.push('cache write failed: ' + oneLine(e)); }
  }
  return result;
}
