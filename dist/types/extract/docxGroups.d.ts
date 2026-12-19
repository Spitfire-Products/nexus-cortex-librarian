/** Word drawing groups (`<wpg:wgp>` holding several `<pic:pic>`), for the picture option only. The converter (mammoth) reads only the `pic:pic` that is a direct child of a drawing's `graphicData`, so the pictures of a group are never visited, and for `mc:AlternateContent` it reads only the `mc:Fallback`. This module rewrites the text of word/document.xml (the guarded copy that goes to the converter, never the original) so that each picture of a group becomes an ordinary inline drawing, in order, in the group's own paragraph; the group's place and the picture's box inside it travel in a `nxg:ID:INDEX|` prefix of the drawing's description, which the image hook reads and removes. An `mc:AlternateContent` whose `Choice` holds a group keeps its text (a text box in the `Fallback` is still read) but its `Fallback` pictures are dropped, so each picture is returned once. Pure string code, no `node:` module (it runs in the browser entry). */
export interface GroupBox {
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface GroupRec {
    id: number;
    count: number;
    boxes: Array<GroupBox | undefined>;
}
export interface FlattenResult {
    xml: string;
    groups: GroupRec[]; /** Drawing groups that reference embedded pictures but in which no picture element was recognised. */
    unread: number; /** The relationship ids of those unread pictures. */
    unreadRids: string[];
}
/** The prefix marker a flattened picture's description carries. */
export declare const GROUP_TOKEN: RegExp;
import { altParts, attrOf, findClose, rangesOf } from './docxXml.js';
export { altParts, attrOf, findClose, rangesOf };
/** Test-only switches (not exported by the package entries). `plainOnly`: read the pictures the way 0.2.6 did, without the shape reader. `undeclaredNs`: write the pictures the shape reader adds without declaring the DrawingML prefixes (the way 0.2.7 wrote them), to prove the plain-reading guard. */
export declare const docxTestHooks: {
    plainOnly: boolean;
    undeclaredNs: boolean;
};
/** Take out of a text the copies of pictures this reader has itself emitted (`emitted` = their relationship ids): VML pictures and drawings holding a plain picture. A copy whose relationship id was not emitted is left where it is, for the converter to read as it always did. */
export declare function stripEmitted(s: string, emitted: Set<string>): string;
/** The Fallback of an `mc:AlternateContent` whose Choice has yielded pictures, without any picture element: every VML picture (`v:imagedata`) and every drawing that holds a picture (`pic:pic`), whatever relationship id or bytes it names. The Fallback is the same content again for old readers, so a picture there is a copy of one in the Choice (Word may give the copy a relationship id of its own, or a second file with the same bytes) and is never read for pictures. The words of the Fallback stay. A picture of the Fallback that is NOT a copy (other bytes) is still found by the plain-reading guard in docx.ts, as before. */
export declare function stripPictureCopies(s: string): string;
export declare const escAttr: (s: string) => string;
/** The namespaces an inline drawing this reader writes needs. Word's document root does NOT declare `a` (nor `pic`): every drawing declares them on itself, and the converter resolves a prefix only where it is declared, so a drawing written without them is read as nothing. */
export declare const DRAWING_NS = "xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
/** A `pic:pic` element text with the picture namespace declared on it (the converter needs the prefix declared; the document root does not declare it). */
export declare function withPicNs(t: string): string;
/** A picture-filled shape (`wps:wsp` whose `wps:spPr` carries `a:blipFill > a:blip r:embed`) as a `pic:pic` the converter reads (its shape properties kept for the box), with the shape's own description. Undefined when the fill is not an embedded picture. */
export declare function shapeFill(wsp: string): {
    pic: string;
    rid: string;
    alt?: string;
    blipFill: string;
} | undefined;
/** Rewrite the groups of a word/document.xml text (see the file header). `xml` is returned unchanged when there is no group with a picture. */
export declare function flattenGroups(xml: string, detail?: boolean): FlattenResult;
