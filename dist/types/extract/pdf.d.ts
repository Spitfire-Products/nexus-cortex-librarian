import { type Extractor } from './types.js';
export declare const PDF_EMPTY_PAGE_CHARS = 25;
interface Item {
    str: string;
    x: number;
    y: number;
    w: number;
    size: number;
}
interface Line {
    text: string;
    y: number;
    size: number;
}
/** `/Encrypt` in the trailer area (the first KB for linearized files, the last 16 KB otherwise). */
export declare function pdfHasEncrypt(bytes: Uint8Array): boolean;
/** Rebuild reading-order lines from positioned text items. */
export declare function buildLines(items: Item[]): Line[];
/** A picture whose shorter side is below this is an icon, a rule or a bullet, not content: skipped (counted in a warning). */
export declare const PDF_MIN_IMAGE_SIDE = 24;
export declare const pdfExtractor: Extractor;
export {};
