export type RasteriserFound = {
    ok: true;
    path: string;
} | {
    ok: false;
    reason: string;
};
export declare const NO_RASTERISER = "no rasteriser: install poppler-utils (it provides pdftoppm; on Debian or Ubuntu: apt install poppler-utils, on macOS: brew install poppler)";
/** The largest picture sent (bytes of PNG); a page that draws larger is not sent. */
export declare const MAX_PNG_BYTES: number;
export declare function findPdftoppm(env?: NodeJS.ProcessEnv): RasteriserFound;
/** The program's own version line (`pdftoppm version 24.02.0`), asked with `-v` and a short time limit; cached per binary. */
export declare function pdftoppmVersion(bin: string, env?: NodeJS.ProcessEnv): string | undefined;
export declare const resetPdftoppmVersions: () => void;
export declare class RenderError extends Error {
    constructor(message: string);
}
/** Width and height from the header of a PNG, or null when the bytes are not a PNG with a header. */
export declare function pngSize(b: Uint8Array): [number, number] | null;
/** Page `page` (1-based) of the PDF at `pdf` as PNG bytes, drawn at `dpi` (the upper bound). When the picture is larger than `maxPixels` on its longest side (a big sheet: 1875 x 2790 pt is 4255 x 6015 px at 150 dpi, a 10 MB PNG), the page is drawn again with pdftoppm's own
 *  `-scale-to maxPixels`, so the cap lowers the resolution of THAT page only. Throws RenderError (the reason is one line). */
export declare function renderPage(bin: string, pdf: string, page: number, dpi: number, o?: {
    env?: NodeJS.ProcessEnv;
    timeoutSec?: number;
    maxPixels?: number;
}): Promise<Uint8Array>;
/** The pages (ascending) of a PDF that have no text layer at all, and the pages it has. Only the first `maxPages` pages are looked at (the extraction's own page limit). Throws when the PDF cannot be read. */
export declare function pdfNoTextPages(bytes: Uint8Array, o?: {
    maxPages?: number;
    timeoutSec?: number;
}): Promise<{
    total: number;
    noText: number[];
}>;
