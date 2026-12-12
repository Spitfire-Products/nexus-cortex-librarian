// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Which file types go through the extraction layer, and the per-corpus `extract` settings with their defaults (design 3.8). Pure data and tiny helpers on purpose: the scanner, the index builder and the
 *  search path import THIS file, never src/extract/ (which loads mammoth / unpdf), so a search worker starts as light as before. A test keeps these lists equal to the extractor registry. */
import type { ExtractConfig } from './extract/types.js';

export type ExtractFormat = 'docx' | 'xlsx' | 'pdf' | 'csv';
/** Extensions an extractor reads. */
export const EXTRACT_EXTENSIONS: readonly string[] = ['.docx', '.docm', '.dotx', '.dotm', '.xlsx', '.xlsm', '.xltx', '.xltm', '.pdf', '.csv', '.tsv'];
/** Extensions the extraction phase only REPORTS (status `unsupported` with the reason), so a corpus that lists them never reads binary bytes as text. */
export const REPORT_ONLY_EXTENSIONS: readonly string[] = ['.doc', '.xls', '.ppt', '.pptx'];

export function formatOfExt(ext: string): ExtractFormat | null {
  const e = ext.toLowerCase();
  if (['.docx', '.docm', '.dotx', '.dotm'].includes(e)) return 'docx';
  if (['.xlsx', '.xlsm', '.xltx', '.xltm'].includes(e)) return 'xlsx';
  if (e === '.pdf') return 'pdf';
  if (e === '.csv' || e === '.tsv') return 'csv';
  return null;
}
/** True for every type that must never be read as UTF-8 text by the indexer (extracted, or reported as unsupported). */
export function isExtractExt(ext: string): boolean { const e = ext.toLowerCase(); return EXTRACT_EXTENSIONS.includes(e) || REPORT_ONLY_EXTENSIONS.includes(e); }

/** The `extract` block of a corpus in corpora.json. Unknown keys are ignored; `ocr` and `vision` blocks are accepted and ignored in this version. */
export interface ExtractSettings { docx?: boolean; xlsx?: boolean; pdf?: boolean; csv?: boolean; maxFileMB?: number; maxPages?: number; maxTextKB?: number; timeoutSec?: number; concurrency?: number; }

export const DEFAULT_EXTRACT_SETTINGS = { maxFileMB: 100, maxPages: 400, maxTextKB: 2000, timeoutSec: 120, concurrency: 2 } as const;

const posNum = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
/** Keep only the known keys with usable values (a bad value falls back to the default, never throws). */
export function cleanExtractSettings(raw: unknown): ExtractSettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>; const out: ExtractSettings = {};
  for (const f of ['docx', 'xlsx', 'pdf', 'csv'] as const) if (typeof r[f] === 'boolean') out[f] = r[f] as boolean;
  for (const n of ['maxFileMB', 'maxPages', 'maxTextKB', 'timeoutSec', 'concurrency'] as const) { const v = posNum(r[n]); if (v !== undefined) out[n] = v; }
  return out;
}

/** The effective extraction config of a corpus: its `extract` block over the defaults. */
export function resolveExtractConfig(corpus: { extract?: ExtractSettings }): ExtractConfig & { concurrency: number } {
  const s = corpus.extract ?? {};
  return {
    maxFileMB: s.maxFileMB ?? DEFAULT_EXTRACT_SETTINGS.maxFileMB, maxPages: s.maxPages ?? DEFAULT_EXTRACT_SETTINGS.maxPages, maxTextKB: s.maxTextKB ?? DEFAULT_EXTRACT_SETTINGS.maxTextKB,
    timeoutSec: s.timeoutSec ?? DEFAULT_EXTRACT_SETTINGS.timeoutSec, maxRows: 50_000, maxGroupChars: 1000, concurrency: s.concurrency ?? DEFAULT_EXTRACT_SETTINGS.concurrency,
    ...(s.docx !== undefined ? { docx: s.docx } : {}), ...(s.xlsx !== undefined ? { xlsx: s.xlsx } : {}), ...(s.pdf !== undefined ? { pdf: s.pdf } : {}), ...(s.csv !== undefined ? { csv: s.csv } : {}),
  };
}

/** Is extraction of this file's type switched off for the corpus (`extract.<format>: false`)? */
export function formatSwitchedOff(ext: string, corpus: { extract?: ExtractSettings }): boolean {
  const f = formatOfExt(ext); return f !== null && corpus.extract?.[f] === false;
}
