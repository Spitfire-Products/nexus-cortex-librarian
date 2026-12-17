/** Turns the semantic HTML mammoth produces (h1-h6, p, ul/ol/li, table, footnote list) into blocks. A tiny tolerant tree builder, not a general HTML parser: the input is machine-generated and is never executed or fetched. */
import type { Block } from './types.js';
/** A picture marker found in the HTML: `n` = the id the Word reader gave it in its `src` (`nxi:N`), `row` = table row / list item inside the block, `pidx` = 0-based index among the top-level body elements. */
export interface ImgHit {
    n: number;
    row?: number;
    pidx: number;
}
/** `src` of the `<img>` the Word reader writes in picture mode; never present otherwise. */
export declare const IMG_SRC_PREFIX = "nxi:";
export interface HtmlItem {
    /** null = an element that holds only pictures (no text): `imgs` belong after the previous block. */
    block: Block | null;
    /** First words of the block, used to find the matching paragraph in word/document.xml. */ key: string;
    /** Picture markers inside the element (picture mode only), in document order. */
    imgs?: ImgHit[];
}
/** Convert mammoth HTML to blocks (anchors carry the running heading path). `opts.images` also reports where the picture markers sit; the blocks and their text are the same either way. */
export declare function htmlToBlocks(html: string, opts?: {
    images?: boolean;
}): HtmlItem[];
