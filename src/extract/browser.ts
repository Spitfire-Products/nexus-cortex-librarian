// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Browser-safe document reader: `extractBytes({ name, bytes })` returns the same result as the Node `extractFile` (normalized Markdown with the `<!-- p:N -->` / `<!-- sheet:X range:A1:B3 -->` markers, page statuses, warnings), with no disk, no cache and no `node:` module anywhere in its import graph (a test bundles it for a browser and fails on one). Each format's reader (Word, Excel, PDF, CSV) is imported on first use, so a page that only reads Word files never loads the PDF code. A bad file never throws: the result carries a status (`unsupported`, `protected`, `failed:corrupt`, ...) and a one-line reason, exactly as on Node. Published as `@nexus-cortex/librarian/extract`. */
import { chunkText, type Chunk, type ChunkLoc } from '../chunk.js';
import { DEFAULT_EXTRACT_CONFIG, failure, planExtraction, runExtractor, type ExtractResult, type ExtractStatus } from './core.js';
import { EXTRACTOR_VERSIONS } from './formats.js';
import { sha256Hex } from './sha256.js';
import type { ExtractConfig, Extractor } from './types.js';
import { oneLine } from './zipGuard.js';

export { DEFAULT_EXTRACT_CONFIG, truncateText, type ExtractResult, type ExtractStatus } from './core.js';
export { EXTRACTOR_VERSIONS, FORMAT_IDS, sniffFormat, type SniffedFormat } from './formats.js';
export { locForLine, locForRange, NORMALIZE_VERSION, type Loc } from './normalize.js';
export { ExtractError, DEFAULT_MAX_IMAGES, DEFAULT_MAX_IMAGE_BYTES, type Anchor, type ExtractConfig, type ExtractedDocument, type ExtractedImage, type ImageAnchor, type ImageGroup, type ImageView, type PageStatus } from './types.js';
export { sniffImage, type ImageInfo } from './imageInfo.js';
export { chunkText, type Chunk, type ChunkLoc };

/** One loader per extractor id. A dynamic `import()` is the only reference to each format's code, so a bundler emits one chunk per format. */
const LOADERS: Record<string, () => Promise<Extractor>> = {
  'docx-mammoth': async () => (await import('./docx.js')).docxExtractor,
  'xlsx-own': async () => (await import('./xlsx.js')).xlsxExtractor,
  'pdf-pdfjs': async () => (await import('./pdf.js')).pdfExtractor,
  'csv-table': async () => (await import('./csv.js')).csvExtractor,
};

export interface ExtractBytesInput {
  /** The file name (an extension decides the format first, the first bytes confirm it). Only the name is read, never a path. */
  name: string;
  bytes: Uint8Array;
}

/**
 * Read a document held in memory. Same limits and result as `extractFile` (`opts` = the same `ExtractConfig` overrides: maxFileMB, maxPages, maxTextKB, timeoutSec, maxRows, maxGroupChars and the per-format switches).
 * Picture extraction is OPT-IN: `{ images: true, maxImages?, maxImageBytes? }` adds `images` to the result (Word and PDF); without it the result is exactly what it was before. See the README, section Images.
 * An unknown extension (for example .md or .txt) returns status `unsupported`, as on Node: plain text needs no reader, chunk it directly with `chunkText`.
 */
export async function extractBytes(input: ExtractBytesInput, opts: Partial<ExtractConfig> = {}): Promise<ExtractResult> {
  const cfg: ExtractConfig = { ...DEFAULT_EXTRACT_CONFIG, ...opts };
  const file = input.name; const bytes = input.bytes;
  const base: ExtractResult = { status: 'failed:error', file, warnings: [], cached: false };
  const fail = (status: ExtractStatus, reason: string, extra: Partial<ExtractResult> = {}): ExtractResult => failure(base, status, reason, extra);
  if (!(bytes instanceof Uint8Array)) return fail('failed:error', 'the bytes must be a Uint8Array');
  if (bytes.length > cfg.maxFileMB * 1024 * 1024) return fail('sourceTooLarge', `larger than ${cfg.maxFileMB} MB (maxFileMB)`, { size: bytes.length });
  let sha256: string;
  try { sha256 = await sha256Hex(bytes); } catch (e) { return fail('failed:error', 'cannot read the file: ' + oneLine(e)); }
  const known = { sha256, size: bytes.length };

  const plan = planExtraction(file, bytes, cfg);
  if (plan.kind === 'fail') return fail(plan.status, plan.reason, known);
  let x: Extractor;
  try { x = await LOADERS[plan.id]!(); }
  catch (e) { return fail('failed:error', `the reader for this format could not be loaded: ${oneLine(e)}`, { ...known, extractor: { id: plan.id, version: EXTRACTOR_VERSIONS[plan.id] ?? '' } }); }
  return runExtractor(x, plan.notes, file, bytes, sha256, cfg, base, known);
}

/** The passages of an extracted document, cut exactly as the library indexer cuts them: heading-aware chunks with their line range and the page / sheet / range stamped from the markers (`chunk.loc`). `markdown` = `ExtractResult.markdown`; `name` = the original file name (carried as `loc.src`). */
export function passagesFromMarkdown(markdown: string, name: string): Chunk[] {
  return chunkText(name, markdown, '.md', undefined, { src: name });
}
