import type { ResolvedMetadata } from './metaConfig.js';
import type { MetaBlock, MetaSourceBlocks } from './metaTypes.js';
/** The header and footer parts of a Word file (all of them: first page, even and default alike, identical ones once) and the beginning of its body. */
export declare function readDocxBlocks(bytes: Uint8Array, want: {
    header: boolean;
    page1: boolean;
}): MetaSourceBlocks;
interface PItem {
    str: string;
    x: number;
    y: number;
    w: number;
    size: number;
}
/** Page-1 text items to rows of cells: items on one baseline make a row, and a gap wider than about one character height starts a new cell (a table's columns). Exported for tests. */
export declare function pdfRows(items: PItem[]): string[][];
/** The text of page 1 of a PDF as ONE table of rows of cells. Null when the file is encrypted, has no readable first page or the PDF reader cannot run here (PDF reading needs Node.js 22). */
export declare function readPdfPage1(bytes: Uint8Array): Promise<MetaBlock[] | null>;
/** The first lines of a text file as blocks (a `|` table is a table; HTML is reduced to its text). */
export declare function readTextBlocks(file: string, ext: string): MetaBlock[];
/** Read the header / first-page source of one file. `maxBytes` = the library's per-file size limit (a larger file gives nothing). Never throws. */
export declare function readSource(file: string, rm: ResolvedMetadata, maxBytes: number): Promise<MetaSourceBlocks>;
export interface Sidecar {
    obj?: Record<string, unknown>; /** changes when the data that applies to the file changes ('' = none) */
    sig: string;
}
/** The sidecar data of a library: `<file>.meta.json` next to a document, and one `library.meta.json` at the library's folder mapping relative paths to fields; the file's own sidecar wins field by field. Read lazily, each file once per run. Mistakes are collected in `problems`. */
export declare class SidecarReader {
    private roots;
    readonly problems: string[];
    private libs;
    constructor(roots: string[]);
    private readJson;
    private library;
    /** The sidecar data of one file (an empty result when it has none). */
    for(file: string): Sidecar;
}
export {};
