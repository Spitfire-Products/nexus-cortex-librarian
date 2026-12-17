import type { ExtractedDocument } from './types.js';
/** Bump when the Markdown layout changes: it is part of the cache key. */
export declare const NORMALIZE_VERSION = "1";
/** Lines (1-based, of the returned text) one block produced. `rows`: the line of every table grid row / list item. */
export interface BlockLines {
    first: number;
    last: number;
    rows?: number[];
}
export interface NormalizeOptions {
    /** A table whose rendered Markdown exceeds this is split by row groups, the header row repeated. */ maxGroupChars?: number;
    /** Filled in (same index as `doc.blocks`) with the lines each block took. Changes nothing in the text. */
    lines?: Array<BlockLines | undefined>;
}
export declare const DEFAULT_GROUP_CHARS = 1000;
export interface Loc {
    page?: number;
    pageEnd?: number;
    headingPath?: string[];
    sheet?: string;
    range?: string;
    ocr?: boolean;
    /** Set only on the Loc of an empty line: it carries the running state but no text. */
    blank?: boolean;
    /** Set only on the Loc of a marker line (`<!-- p:N -->`, `<!-- sheet:... -->`). `locForRange` skips marker lines at the edges of a chunk; consumers ignore the flag. */
    marker?: true;
}
export declare function normalize(doc: Pick<ExtractedDocument, 'blocks'>, opts?: NormalizeOptions): string;
/** Running location of every line (index 0 = line 1) of a normalized Markdown text. Marker lines and the heading line itself already carry the new state. Heading paths follow the chunker's own trail rule, so `headingPath.join(' › ')` equals a chunk's `heading`. */
export declare function locForLine(markdown: string): Loc[];
/**
 * Location of a chunk covering lines `start..end` (1-based, inclusive): the loc at its first content line, `pageEnd` when it runs onto later pages, and for one sheet the bounding box of the ranges it covers.
 * Marker lines at either edge are skipped: a marker at the head is already part of the state of the first content line, and a marker at the tail belongs to whatever follows (the chunker ends a section just before the next heading, after that heading's marker).
 */
export declare function locForRange(locs: Loc[], start: number, end: number): Loc;
