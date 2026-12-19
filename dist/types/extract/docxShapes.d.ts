/** The prefix marker a lifted picture's description carries. */
export declare const MARK_TOKEN: RegExp;
/** The relationship ids a `.rels` part declares. */
export declare function relationshipIds(relsXml: string): Set<string>;
/** Remove every `a:blip r:embed`, `v:imagedata r:id` and `v:fill r:id` whose relationship is not declared (the converter fails on the first one). Returns the text and the missing ids. */
export declare function dropDanglingPictures(xml: string, ok: Set<string>): {
    xml: string;
    missing: Set<string>;
};
/** Add the pictures the converter does not place (see the file header). `xml` is returned unchanged when there are none. */
export declare function liftPictures(xml: string, detail?: boolean): {
    xml: string;
    lifted: number;
};
