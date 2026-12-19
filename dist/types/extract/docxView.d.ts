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
/** Drawn shapes in the text of one paragraph that nothing here carries: DrawingML shapes (`wps:wsp`) and connectors (`cxnSp`) that are neither a text box nor a picture fill, and VML shapes (`v:line`, `v:rect`, `v:oval`, `v:roundrect`, `v:polyline`, `v:curve`, `v:arc`, `v:shape`) likewise. A container (a group, a canvas, `v:group`) is not a shape. */
export declare function countDrawnShapes(paragraph: string): number;
/** Per outermost paragraph of a document text: its drawn shapes and whether it holds a picture. */
export declare function paragraphShapes(xml: string): Array<{
    shapes: number;
    pictures: boolean;
}>;
/**
 * The picture drawings of a (rewritten) word/document.xml text that hold a `pic:pic` and no group or shape get their view in the description: a drawing without a `nxv:` token gets one from its own
 * attributes; with `shapes` (the original paragraphs' counts, same order), every picture drawing in a paragraph with drawn shapes also gets their count. Text and everything else are untouched.
 */
export declare function tagPictureViews(xml: string, shapes?: number[]): string;
