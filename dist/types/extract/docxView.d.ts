/** The prefix marker a picture's description carries for the view: `nxv:CROP;PLACED;WRAP;SHAPES;FLAGS|`, each part `-` when unknown. */
export declare const VIEW_TOKEN: RegExp;
export interface Crop {
    l: number;
    t: number;
    r: number;
    b: number;
}
export interface PictureView {
    crop?: Crop;
    placed?: {
        wMm: number;
        hMm: number;
    };
    wrap?: 'inline' | 'float';
    shapes?: number;
    /** `n`: a crop value was negative (padding) and was read as 0; `d`: the crop leaves nothing and was ignored. */
    flags?: string;
}
/**
 * The crop of a picture from the `a:srcRect` of its `blipFill` (values in 1/1000 of a percent: 10000 = 10 %): the fraction of the stored picture cut from each side, 0..1, rounded to 4 places.
 * A negative value is padding (the picture is shown smaller than its frame): it cannot be applied as a crop, so it is read as 0 and flagged `n`. A crop whose two sides leave nothing (l + r >= 1 or t + b >= 1)
 * is ignored and flagged `d`. No `a:srcRect`, or all sides 0, gives no crop.
 */
export declare function cropOf(blipFill: string): {
    crop?: Crop;
    flags: string;
};
/** The size a drawing is placed at, in millimetres (`wp:extent`, EMU: 36,000 to the millimetre), rounded to 0.1. Absent when the extent is missing or not positive. */
export declare function placedOf(drawing: string): {
    wMm: number;
    hMm: number;
} | undefined;
/** `inline` for a picture in the text line (`wp:inline`), `float` for one anchored to the page or paragraph (`wp:anchor`: beside text, behind or in front of it). Absent when the drawing is neither. */
export declare function wrapOf(drawing: string): 'inline' | 'float' | undefined;
/** The `blipFill` text that holds the blip at `at` (`pic:blipFill` or `a:blipFill`), or ''. */
export declare function blipFillAround(seg: string, at: number): string;
/** The token text of a view (`nxv:...|`), or '' when it holds nothing. */
export declare function viewToken(v: PictureView): string;
/** The view a token carries. */
export declare function parseViewToken(body: string): PictureView;
/** The view of one drawing that holds a plain picture (`wp:inline` / `wp:anchor` around `pic:pic`): the first picture's crop, the drawing's extent and wrap. */
export declare function viewOfDrawing(drawing: string): PictureView;
/** The text of a paragraph without the `mc:Fallback` of every `mc:AlternateContent` that has a `mc:Choice` (the Fallback is the same drawing again for old readers), nested elements included. */
export declare function withoutFallbacks(p: string): string;
/** The number of drawn shapes and ink marks in the text of one paragraph that nothing here carries (see `drawnShapeAt`). */
export declare function countDrawnShapes(paragraph: string): number;
/**
 * Where the drawn shapes and ink marks of one paragraph go, each counted ONCE: the number per picture of the paragraph, in document order. A mark inside a drawing group goes to the first picture of that group; any other mark goes to the picture nearest before it in the paragraph, or to the first picture when it comes before them all. A paragraph with no picture has none to give them to (its marks are free: counted once for the document).
 */
export declare function shapesPerPicture(paragraph: string): {
    shapes: number;
    pictures: number;
    perPicture: number[];
};
/** Per outermost paragraph of a document text: its marks, and where they go (see `shapesPerPicture`). */
export declare function paragraphShapes(xml: string): Array<{
    shapes: number;
    pictures: boolean;
    perPicture: number[];
}>;
/**
 * The picture drawings of a (rewritten) word/document.xml text that hold a `pic:pic` and no group or shape get their view in the description: a drawing without a `nxv:` token gets one from its own
 * attributes; with `shapes` (for each paragraph of the ORIGINAL text, in the same order: the number of drawn shapes and ink marks for each picture of it, see `shapesPerPicture`), a picture drawing also gets the marks the paragraph assigns to it, so that
 * every mark is on one picture only. Text and everything else are untouched.
 */
export declare function tagPictureViews(xml: string, shapes?: number[][]): string;
