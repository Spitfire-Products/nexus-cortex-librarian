/** The three string helpers the Word picture readers share (docxGroups.ts, docxShapes.ts, docxView.ts, docxTextBoxes.ts): an attribute of a tag text, the outermost ranges of an element, the end of an element. Pure string code. */
/** The value of an attribute of a tag text, written with double or single quotes. */
export declare const attrOf: (tag: string, name: string) => string | undefined;
/** Index just after the close tag that matches the open tag at `open` (same element name, nesting counted); -1 when unbalanced. */
export declare function findClose(s: string, name: string, open: number): number;
/** Outermost ranges of an element name inside a text. */
export declare function rangesOf(s: string, name: string): Array<[number, number]>;
