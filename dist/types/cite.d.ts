import type { ChunkLoc } from './chunk.js';
/** The citation line of a passage that has a location in an extracted document; `rel` is the file's path inside its library. */
export declare function formatCite(rel: string, loc: ChunkLoc): string;
export interface OpenAt {
    path: string;
    page?: number;
    sheet?: string;
    range?: string;
    hint: string;
}
/** Where to open the original: the file, the page or the sheet and range, and one plain sentence for a person. */
export declare function openAt(loc: ChunkLoc): OpenAt;
