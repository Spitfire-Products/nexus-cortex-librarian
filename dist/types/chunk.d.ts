/** Where a passage of an EXTRACTED document sits in the original (design 3.2). `src` = the original file; the chunk's own `file` is then the mirror text file. Only chunks of extracted documents carry one. */
export interface ChunkLoc {
    page?: number;
    pageEnd?: number;
    headingPath?: string[];
    sheet?: string;
    range?: string;
    ocr?: boolean;
    src: string;
}
export interface Chunk {
    id: string;
    file: string;
    heading: string;
    start: number;
    end: number;
    text: string; /** only for an extracted document (docx, xlsx, pdf, csv): page / sheet range / heading path in the original */
    loc?: ChunkLoc;
}
/** `src` set = `raw` is the normalized Markdown of an extracted document: each chunk is stamped with its running location from the page / sheet markers and the marker lines are dropped from its text. */
export interface ChunkOptions {
    src?: string;
}
export declare function chunkText(file: string, raw: string, ext?: string, maxChars?: number, opts?: ChunkOptions): Chunk[];
