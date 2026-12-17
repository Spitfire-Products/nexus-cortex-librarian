import type { ChunkLoc } from './chunk.js';
/** The citation line of a passage that has a location in an extracted document; `rel` is the file's path inside its library.
 *  A Word passage whose page comes from the PDF copy of the file says so (`Control of Documents.docx, p.3 (PDF copy)`): that page is the page of the copy LibreOffice made, which can differ from the page Word itself shows. */
export declare function formatCite(rel: string, loc: ChunkLoc): string;
export interface OpenAt {
    path: string;
    page?: number;
    sheet?: string;
    range?: string;
    hint: string; /** only `pdf-copy`: `path` is the PDF copy of the Word file, `page` a page of THAT copy */
    kind?: 'pdf-copy'; /** only with `kind`: the Word file the copy was made of (the document of record) */
    original?: string;
}
/** Where to open the original: the file, the page or the sheet and range, and one plain sentence for a person. */
export declare function openAt(loc: ChunkLoc, copy?: string): OpenAt;
