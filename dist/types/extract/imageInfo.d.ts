/** Picture type and pixel size from the first bytes of an image file: plain typed-array code, no decoding, no `node:` module (it runs in the browser entry). PNG, JPEG, GIF, WebP, BMP and SVG are recognised; the size is read from the header for all but SVG. */
export interface ImageInfo {
    mediaType?: string;
    width?: number;
    height?: number;
}
/** Media types a browser shows in an <img>: the only ones the extractors return as pictures. */
export declare const DISPLAYABLE_IMAGE_TYPES: ReadonlySet<string>;
export declare function sniffImage(b: Uint8Array): ImageInfo;
