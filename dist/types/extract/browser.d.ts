/** Browser-safe document reader: `extractBytes({ name, bytes })` returns the same result as the Node `extractFile` (normalized Markdown with the `<!-- p:N -->` / `<!-- sheet:X range:A1:B3 -->` markers, page statuses, warnings), with no disk, no cache and no `node:` module anywhere in its import graph (a test bundles it for a browser and fails on one). Each format's reader (Word, Excel, PDF, CSV) is imported on first use, so a page that only reads Word files never loads the PDF code. A bad file never throws: the result carries a status (`unsupported`, `protected`, `failed:corrupt`, ...) and a one-line reason, exactly as on Node. Published as `@nexus-cortex/librarian/extract`. */
import { chunkText, type Chunk, type ChunkLoc } from '../chunk.js';
import { type ExtractResult } from './core.js';
import type { ExtractConfig } from './types.js';
export { DEFAULT_EXTRACT_CONFIG, truncateText, type ExtractResult, type ExtractStatus } from './core.js';
export { EXTRACTOR_VERSIONS, FORMAT_IDS, sniffFormat, type SniffedFormat } from './formats.js';
export { locForLine, locForRange, NORMALIZE_VERSION, type Loc } from './normalize.js';
export { ExtractError, DEFAULT_MAX_IMAGES, DEFAULT_MAX_IMAGE_BYTES, type Anchor, type ExtractConfig, type ExtractedDocument, type ExtractedImage, type ImageAnchor, type ImageGroup, type ImageView, type PageStatus } from './types.js';
export { sniffImage, type ImageInfo } from './imageInfo.js';
export { chunkText, type Chunk, type ChunkLoc };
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
export declare function extractBytes(input: ExtractBytesInput, opts?: Partial<ExtractConfig>): Promise<ExtractResult>;
/** The passages of an extracted document, cut exactly as the library indexer cuts them: heading-aware chunks with their line range and the page / sheet / range stamped from the markers (`chunk.loc`). `markdown` = `ExtractResult.markdown`; `name` = the original file name (carried as `loc.src`). */
export declare function passagesFromMarkdown(markdown: string, name: string): Chunk[];
