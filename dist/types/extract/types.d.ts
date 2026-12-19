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
    /** PDF: do not take lines that repeat at the top or foot of most pages out of the text as one header / footer note (the PDF copies of Word files read the pages this way: a table whose rows look alike would lose its edge rows). Default off; not part of the cache key because no file in a library is read with it. */
    keepRepeatedLines?: boolean;
    /** Per-format switches (the design's `extract: { docx, xlsx, pdf }`). Absent means on. */
    docx?: boolean;
    xlsx?: boolean;
    pdf?: boolean;
    csv?: boolean;
    /** OPT-IN picture extraction (Word, PDF): the result gains `images`. Absent or false = nothing changes. */
    images?: boolean;
    /** With `images`: at most this many pictures are returned, the rest are skipped with a warning. Default 100. */
    maxImages?: number;
    /** With `images`: a picture larger than this many bytes is skipped with a warning. Default 8 MiB. */
    maxImageBytes?: number;
    /** Word: read each text box ONCE. Word writes a text box twice (a DrawingML box and a VML copy) and, by default, its words are in the text twice (a "Text box:" note and a paragraph). With this on, the copy is left out of the text, a warning says how many boxes it was done for, and the passages after a box move up by the lines the copy took. Default off: today's text, byte for byte (so a document already read keeps its passages). Not part of the text cache key: a result with it on is not cached. */
    dedupeTextBoxes?: boolean;
    /** With `images`: also return, for each Word picture, the crop (`crop`), the size it is placed at (`placed`), whether it floats (`wrap`) and the drawn shapes (arrows, lines, boxes) around it (`drawnShapes`); also say in the warnings how many text boxes are read twice and how many drawn shapes are not carried. Default off: the pictures carry none of these fields and the warnings are today's. */
    imageDetail?: boolean;
}
export declare const DEFAULT_MAX_IMAGES = 100;
export declare const DEFAULT_MAX_IMAGE_BYTES: number;
export type ExtractEvent = {
    type: 'warn' | 'info';
    message: string;
};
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
    page?: number;
    pageEnd?: number;
    headingPath?: string[];
    sheet?: string;
    range?: string;
    bbox?: [number, number, number, number];
    ocr?: boolean;
}
export type Block = {
    kind: 'heading';
    level: 1 | 2 | 3 | 4 | 5 | 6;
    text: string;
    anchor: Anchor;
} | {
    kind: 'para' | 'note';
    text: string;
    anchor: Anchor;
} | {
    kind: 'list';
    items: string[];
    ordered?: boolean;
    anchor: Anchor;
} | {
    kind: 'table';
    markdown: string;
    html?: string;
    rows: number;
    cols: number;
    anchor: Anchor;
    /** Cell grid (header row first) so the normalizer can split a large table by row groups and compute each group's cell range. */
    grid?: string[][];
    /** false = the grid has no header row (an empty header is rendered). Default true. */
    header?: boolean;
    /** Spreadsheet origin of grid[0][0]: 1-based row, 1-based column. With `rowNums` it gives every row's address. */
    origin?: {
        row: number;
        col: number;
    };
    /** Spreadsheet row number of every grid row (rows may be skipped). */
    rowNums?: number[];
};
/** Where an extractor found a picture, in its own terms (block indices into `ExtractedDocument.blocks`); the run turns it into the line numbers of the final text (`ImageAnchor`). */
export interface ImagePlace {
    /** The block the picture belongs to (the paragraph, heading, list or table that holds it); for a paragraph that holds only the picture, the block before it. -1 or absent = nothing precedes it. */
    blockIndex?: number;
    /** Table row (grid index, 0 = header row) or list item index inside `blockIndex`. */
    row?: number;
    /** The block after `blockIndex`, when it is body text. */
    nextBlockIndex?: number;
    paragraphIndex?: number;
    /** Word: page hint of the block; PDF: the 1-based page. */
    page?: number;
    /** PDF: the box the picture covers on the page, [x0, y0, x1, y1] in PDF user space (points, origin bottom left). */
    bbox?: [number, number, number, number];
}
/** Word: a picture that sits inside a drawing group (several pictures drawn as one object, typically a small detail picture laid over a main one). */
export interface ImageGroup {
    /** The group's running number in the document, 1-based, in document order. */
    id: number;
    /** The picture's 0-based position inside the group, in the group's own order (the first is usually the main picture). Counted over every picture the group declares, so a gap means a picture of the group was not returned (see `warnings`). */
    index: number;
    /** How many pictures the group declares. */
    count: number;
    /** Where the picture sits inside the group's box, as fractions 0..1 of the group's width and height (`x`, `y` = top left corner, `w`, `h` = size), from the group's child offsets and extents. Absent when the file does not carry them, or for a picture in a group nested inside the group. */
    box?: {
        x: number;
        y: number;
        w: number;
        h: number;
    };
}
/** Only with `imageDetail`. How a Word picture is shown, as data (nothing is cut or resized in the bytes). */
export interface ImageView {
    /** The crop the author applied in Word (`a:srcRect`): the fraction of the STORED picture cut from each side, 0..1, rounded to 4 places. Absent when the picture is not cropped. A negative value in the file (padding) is read as 0 on that side and a warning says so; a crop that leaves nothing is ignored (also warned). */
    crop?: {
        l: number;
        t: number;
        r: number;
        b: number;
    };
    /** The size the picture is placed at in the document (`wp:extent`), in millimetres, rounded to 0.1. For a picture of a drawing group: its box in the group times the group's size. Absent when unknown. */
    placed?: {
        wMm: number;
        hMm: number;
    };
    /** `inline` = in the text line, `float` = anchored (beside the text, behind or in front of it). Absent when the picture is neither (a VML picture, a picture-filled VML shape). */
    wrap?: 'inline' | 'float';
    /** Drawn shapes (arrows, lines, outline boxes: not text boxes, not picture fills) in the same paragraph as this picture. They are NOT carried; their number is here and in the warnings. Absent when none. */
    drawnShapes?: number;
}
export interface DocImage extends ImageView {
    mediaType: string;
    bytes: Uint8Array;
    sha256: string;
    width?: number;
    height?: number;
    name?: string;
    alt?: string;
    place: ImagePlace;
    group?: ImageGroup;
    inTextBox?: boolean;
    shapeFill?: boolean;
}
/** Where a picture sits in `ExtractResult.markdown`. All line numbers are 1-based lines of that exact text (the numbering passage locators use). */
export interface ImageAnchor {
    /** Word: the last text line of the paragraph / heading / list item / table row that holds the picture; for a paragraph with only the picture, the last line of the text before it. 0 = no text before it. PDF: the first text line of the picture's page (0 = the page has no text). */
    line: number;
    /** Word: the first line of the next block of text (the text the picture comes before). Absent when none follows. */
    nextLine?: number;
    /** Word: 0-based index of the picture's paragraph among the top-level body elements (paragraph, heading, list, table), counting a paragraph that holds only the picture. */
    paragraphIndex?: number;
    /** PDF: 1-based page. Word: page hint when the file carries layout page marks. */
    page?: number;
    /** PDF: [x0, y0, x1, y1] the picture covers on the page, in PDF points with the origin at the bottom left. */
    bbox?: [number, number, number, number];
}
/** One picture of a document, in document order. */
export interface ExtractedImage extends ImageView {
    /** Stable: `img-` + the first 12 hex digits of `sha256`; a picture used again gets `-2`, `-3` ... in order. */
    id: string;
    /** 0-based position in the returned list (document order). */
    index: number;
    mediaType: string;
    bytes: Uint8Array;
    sha256: string;
    width?: number;
    height?: number;
    /** The entry's file name inside the document, without directories (Word). */
    name?: string;
    /** The alternative text / description the document carries for the picture. */
    alt?: string;
    anchor: ImageAnchor;
    /** Word: set when the picture is one of the pictures of a drawing group. Pictures of one group are consecutive in the list and share the same `anchor`. */
    group?: ImageGroup;
    /** Word: set when the picture sits inside a text box. It is returned once, anchored to the paragraph that hosts the text box (the same anchor as a picture placed in that paragraph), in document order after the pictures that precede the text box there. */
    inTextBox?: boolean;
    /** Word: set when the picture is the fill of a shape (a rectangle, an oval, a frame filled with a picture) rather than a picture element; `alt` is the drawing's description. In a drawing group it also carries `group`. */
    shapeFill?: boolean;
}
/** `empty` = no text at all (a scanned or image-only page: NOT indexed); `sparse` = 1 to 24 characters (indexed; a title page, or a scan that carries only a stamped page number). */
export interface PageStatus {
    page: number;
    chars: number;
    status: 'text' | 'sparse' | 'empty';
}
export interface ExtractedDocument {
    meta: {
        title?: string;
        author?: string;
        created?: string;
        pages?: number;
        sheets?: string[];
        format: string;
    };
    blocks: Block[];
    quality: 'native' | 'ocr' | 'vision' | 'partial' | 'empty';
    confidence?: number;
    warnings: string[];
    extractor: {
        id: string;
        version: string;
    };
    /** PDF: one entry per page processed (design 3.5: a page under 25 characters is reported `empty`). */
    pageStatus?: PageStatus[];
    /** Why the document is incomplete: first N pages only, row cap, or the per-file timeout fired. */
    truncated?: 'maxPages' | 'maxRows' | 'timeout';
    /** Only with `config.images`: the pictures in document order, placed by block. */
    images?: DocImage[];
    /** Only with `config.images` and `config.imageDetail`: the number of picture files in the package that only a header or footer uses (a logo in the page header). They are not returned and give no warning; absent when there is none. */
    headerFooterImages?: number;
}
export interface Extractor {
    id: string;
    version: string;
    tier: 0 | 1 | 2 | 3;
    extensions: string[];
    sniff?(head: Uint8Array): boolean;
    available(tools: DetectedTools): {
        ok: boolean;
        why?: string;
    };
    extract(ctx: ExtractContext): Promise<ExtractedDocument>;
}
/** Per-file, non-fatal failure an extractor raises on purpose. `index.ts` maps `code` to a result status. */
export type ExtractErrorCode = 'corrupt' | 'protected' | 'unsafe' | 'unsupported' | 'timeout';
export declare class ExtractError extends Error {
    readonly code: ExtractErrorCode;
    constructor(code: ExtractErrorCode, message: string);
}
