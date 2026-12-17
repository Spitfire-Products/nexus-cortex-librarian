/** XML helpers for untrusted OOXML parts: DOCTYPE/ENTITY declarations are removed before any parser sees them (OOXML never needs them), entity processing stays OFF, and the five predefined entities plus numeric references are decoded in one non-recursive pass. */
import { XMLParser } from 'fast-xml-parser';
export declare function bytesToText(b: Uint8Array): string;
/** Remove a DOCTYPE declaration (with any internal subset). Returns the text and whether something was removed. */
export declare function stripDoctype(xml: string): {
    xml: string;
    stripped: boolean;
};
/** One pass, no recursion: `&amp;lt;` becomes the text `&lt;`, never `<`. Unknown entities stay literal. */
export declare function decodeEntities(s: string): string;
/** Parser for unordered access (workbook, sheet, shared strings). Values stay strings; entity processing is off (call decodeEntities on text). */
export declare function makeParser(opts?: {
    preserveOrder?: boolean;
}): XMLParser;
/** Parse an untrusted OOXML part. `warn` receives a message when a DOCTYPE was removed. */
export declare function parseXml(xml: string, parser: XMLParser, warn?: (m: string) => void): any;
/** Array-ify a parser value (absent -> [], single -> [x]). */
export declare function arr<T = any>(v: unknown): T[];
/** Text of a parsed element that may be a string, `{ '#text': ... }` or absent. */
export declare function textOf(v: any): string;
