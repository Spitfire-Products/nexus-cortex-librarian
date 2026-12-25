/** Where a passage of an EXTRACTED document sits in the original (design 3.2). `src` = the original file; the chunk's own `file` is then the mirror text file. Only chunks of extracted documents carry one. */
export interface ChunkLoc {
    page?: number;
    pageEnd?: number;
    headingPath?: string[];
    sheet?: string;
    range?: string;
    ocr?: boolean;
    src: string; /** only a Word passage of a library with a `pdfCopy` block, once `index` rendered the file: where `page` / `pageEnd` come from. `pdf-copy` = the pages of the PDF copy of the file; `word` = the page the Word file itself recorded (kept by `pages: "fallback"`) */
    pageSource?: 'pdf-copy' | 'word'; /** only with `pageSource: 'pdf-copy'`: true = the page is a guess (too few of the passage's own words were found in the copy, or none) */
    pageApprox?: boolean; /** only a Word passage that is the file's header / footer text, in a library with a `pdfCopy` block: `header` (its page is page 1 of the PDF copy, exact: no body page holds it) */
    kind?: 'header'; /** only with `ocr`: the vision model that read the page from its picture (reading scanned pages; the passage is cited `(OCR)`) */
    readBy?: string;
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
    src?: string; /** the index build sets it: for a Markdown file (never with `src`) front matter, HTML comments and empty anchors are not passage text; line numbers stay those of the file (mdHygiene.ts) */
    hygiene?: boolean;
}
export declare function stripHtml(src: string): string;
export declare function chunkText(file: string, raw: string, ext?: string, maxChars?: number, opts?: ChunkOptions): Chunk[];
