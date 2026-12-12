// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Document extraction layer, shared types (design docs/LIBRARIAN_EXTRACTION_DESIGN.md 3.1). A file goes in, an ordered list of blocks with anchors comes out. */

/** Tier 1 binaries found on PATH, probed once per process (slice 1 never uses them; the field exists so the interface matches the design). */
export type DetectedTools = Record<string, string | undefined>;

export interface ExtractConfig {
  /** Source files larger than this many MB are skipped as `sourceTooLarge`. */
  maxFileMB: number;
  /** PDF: only the first N pages are extracted, the result is `partial`. */
  maxPages: number;
  /** Extracted text per file is cut here (KB) with a marker. */
  maxTextKB: number;
  /** Per-file wall-clock limit. */
  timeoutSec: number;
  /** XLSX / CSV: rows per sheet before the sheet is cut with a warning. */
  maxRows: number;
  /** Normalizer: largest rendered table group (characters) before a table is split by row groups. */
  maxGroupChars: number;
  /** Per-format switches (the design's `extract: { docx, xlsx, pdf }`). Absent means on. */
  docx?: boolean; xlsx?: boolean; pdf?: boolean; csv?: boolean;
}

export type ExtractEvent = { type: 'warn' | 'info'; message: string };

export interface ExtractContext {
  /** Path of the source file (for names in messages only; extractors read `bytes`). */
  file: string;
  size: number;
  sha256: string;
  /** The whole source file (the caller already read it to hash it). */
  bytes: Uint8Array;
  config: ExtractConfig;
  /** Aborted when the per-file timeout fires; extractors check it between units of work and return what they have. */
  signal: AbortSignal;
  tools: DetectedTools;
  log: (e: ExtractEvent) => void;
}

export interface Anchor {
  page?: number; pageEnd?: number;            // PDF page, DOCX page hint
  headingPath?: string[];                     // ['4 Calibration', '4.2 Gauges']
  sheet?: string; range?: string;             // 'Parts', 'A1:F40'
  bbox?: [number, number, number, number]; ocr?: boolean;
}

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; anchor: Anchor }
  | { kind: 'para' | 'note'; text: string; anchor: Anchor }     // note = footnote, header/footer, text box
  | { kind: 'list'; items: string[]; ordered?: boolean; anchor: Anchor }   // nesting is encoded as two leading spaces per level
  | {
    kind: 'table'; markdown: string; html?: string; rows: number; cols: number; anchor: Anchor;
    /** Cell grid (header row first) so the normalizer can split a large table by row groups and compute each group's cell range. */
    grid?: string[][];
    /** false = the grid has no header row (an empty header is rendered). Default true. */
    header?: boolean;
    /** Spreadsheet origin of grid[0][0]: 1-based row, 1-based column. With `rowNums` it gives every row's address. */
    origin?: { row: number; col: number };
    /** Spreadsheet row number of every grid row (rows may be skipped). */
    rowNums?: number[];
  };

/** `empty` = no text at all (a scanned or image-only page: NOT indexed); `sparse` = 1 to 24 characters (indexed; a title page, or a scan that carries only a stamped page number). */
export interface PageStatus { page: number; chars: number; status: 'text' | 'sparse' | 'empty' }

export interface ExtractedDocument {
  meta: { title?: string; author?: string; created?: string; pages?: number; sheets?: string[]; format: string };
  blocks: Block[];                            // reading order
  quality: 'native' | 'ocr' | 'vision' | 'partial' | 'empty';
  confidence?: number;
  warnings: string[]; extractor: { id: string; version: string };
  /** PDF: one entry per page processed (design 3.5: a page under 25 characters is reported `empty`). */
  pageStatus?: PageStatus[];
  /** Why the document is incomplete: first N pages only, row cap, or the per-file timeout fired. */
  truncated?: 'maxPages' | 'maxRows' | 'timeout';
}

export interface Extractor {
  id: string; version: string;                // a version bump invalidates its cache entries
  tier: 0 | 1 | 2 | 3; extensions: string[];
  sniff?(head: Uint8Array): boolean;          // magic bytes
  available(tools: DetectedTools): { ok: boolean; why?: string };
  extract(ctx: ExtractContext): Promise<ExtractedDocument>;
}

/** Per-file, non-fatal failure an extractor raises on purpose. `index.ts` maps `code` to a result status. */
export type ExtractErrorCode = 'corrupt' | 'protected' | 'unsafe' | 'unsupported' | 'timeout';
export class ExtractError extends Error {
  readonly code: ExtractErrorCode;
  constructor(code: ExtractErrorCode, message: string) { super(message); this.name = 'ExtractError'; this.code = code; }
}
