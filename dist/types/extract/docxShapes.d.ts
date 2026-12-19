/** The prefix marker a lifted picture's description carries. */
export declare const MARK_TOKEN: RegExp;
/** The relationship ids a `.rels` part declares. */
export declare function relationshipIds(relsXml: string): Set<string>;
/** Remove every `a:blip r:embed`, `v:imagedata r:id` and `v:fill r:id` whose relationship is not declared (the converter fails on the first one). Returns the text and the missing ids. */
export declare function dropDanglingPictures(xml: string, ok: Set<string>): {
    xml: string;
    missing: Set<string>;
};
/** Pen ink (`mc:AlternateContent` whose Choice `Requires` the ink namespace `wpi`): the Fallback holds a PNG of the strokes, which is a mark and not a picture of the document, so its picture is taken out of the converter's copy (it is never returned, in the text body or in a table cell). */
export declare function dropInkFallbackPictures(xml: string): string;
/** Add the pictures the converter does not place (see the file header). `xml` is returned unchanged when there are none. */
export declare function liftPictures(xml: string, detail?: boolean): {
    xml: string;
    lifted: number;
};
