/** The three string helpers the Word picture readers share (docxGroups.ts, docxShapes.ts, docxView.ts, docxTextBoxes.ts): an attribute of a tag text, the outermost ranges of an element, the end of an element. Pure string code. */
/** The value of an attribute of a tag text, written with double or single quotes. */
export declare const attrOf: (tag: string, name: string) => string | undefined;
/** Index just after the close tag that matches the open tag at `open` (same element name, nesting counted); -1 when unbalanced. */
export declare function findClose(s: string, name: string, open: number): number;
/** Outermost ranges of an element name inside a text. */
export declare function rangesOf(s: string, name: string): Array<[number, number]>;
/**
 * The own `mc:Choice` (the first one) and `mc:Fallback` of the text of ONE `mc:AlternateContent`, as ranges `[start, end)` in that text. Only its direct children are looked at: an `mc:AlternateContent` inside the Choice (a picture written as its own AlternateContent inside a text box) has a Fallback of its own, and the first `<mc:Fallback` in the text is that one, not the outer element's.
 */
export declare function altParts(seg: string): {
    choice?: [number, number];
    fallback?: [number, number];
};
