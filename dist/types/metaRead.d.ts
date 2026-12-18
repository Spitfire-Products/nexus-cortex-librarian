/** The header-block READER: label / value pairs out of table cells and text lines, values normalised (dates to YYYY-MM-DD, a revision to an upper-case token, a status and a class through their maps), template text
 *  (placeholders) recognised and NOT reported as a value. Pure functions on strings: no file, no clock, no network. The sources that produce the text (Word header parts, PDF page 1, sidecar files) are in metaSource.ts. */
import { type ResolvedField, type ResolvedMetadata } from './metaConfig.js';
import type { DateOrder, DocumentMeta, MetaBlock, MetaFieldType } from './metaTypes.js';
/** The first date in `text`: its ISO form, where it starts and how long the text of it is. Numbers only (`03/04/2025`): read in `order` (a date that cannot be read that way but can the other way round, `13/04/2025`, is read the other way); a year first (`2025-03-04`), a compact `20250304` and a written month (`4 Mar 2025`, `March 4, 2025`) are not ambiguous. */
export declare function findDate(text: string, order?: DateOrder): {
    iso: string;
    at: number;
    len: number;
} | null;
/** A date as YYYY-MM-DD, or null when none can be read from `raw`. */
export declare function normalizeDate(raw: string, order?: DateOrder): string | null;
/** The revision of `raw` as an upper-case letter (A, B ... AA) or number token (2, 02, 2.1, A1): `Rev B`, `Revision: b`, `B (03/04/2025)`, `REV. C - released`. Null when it holds no such token (`Draft`, `Original`). */
export declare function normalizeRevision(raw: string): string | null;
export type Accepted = {
    kind: 'ok';
    value: string;
    raw: string; /** `patternMode: 'prefer'`: the text did not match the field's pattern and was kept */
    miss?: true;
} | {
    kind: 'placeholder';
} | {
    kind: 'rejected';
    raw: string;
};
/** Is this whole value template text that nobody filled in? */
export declare function isPlaceholder(value: string, type: MetaFieldType, rm?: ResolvedMetadata): boolean;
/** One candidate text of a field, read into a value: a placeholder is recognised first, then the field's pattern, then the type (date, revision, status / class map, length). Null when the text is empty. A text that does not match the pattern is `rejected` (the default, `require`), or kept and marked `miss` (`patternMode: 'prefer'`). */
export declare function acceptValue(field: ResolvedField, text: string, rm: ResolvedMetadata): Accepted | null;
/** A filter value or a stored value of `field`, brought to the form it is compared in: a date as YYYY-MM-DD, a revision upper case, a status / class through the maps, any other text lower case with its spaces collapsed. Null when it cannot be read. */
export declare function comparable(field: ResolvedField, value: string, rm: ResolvedMetadata): string | null;
/** Plain text as blocks: consecutive lines with a `|` are one table (a leading and trailing pipe and a Markdown separator row are dropped), every other non-empty line is a text line. */
export declare function textToBlocks(text: string): MetaBlock[];
/** What reading one source gave: accepted values (with the text as written), the fields whose only text was a placeholder, the fields whose text could not be read, and whether any label was seen at all. */
export interface SourceRead {
    fields: Map<string, {
        value: string;
        raw: string;
        miss?: true;
    }>;
    placeholders: string[];
    rejected: Map<string, string>;
    found: boolean;
}
/** `Quality ManualEffective 9/1/2026` as `Quality Manual Effective 9/1/2026`: a space where a known label is glued to the text before it. */
export declare function unglue(text: string, rm: ResolvedMetadata): string;
/** An id that looks like one (0.6.6, page 1 of a PDF): a letter, a digit AND a hyphen (`QPP-083-1-F1`), or at least 5 characters with both letters and digits (`SOP0831`). Digits only (`1`, `0831`), a short token (`A1`) and a size (`10x20`) are not. */
export declare function isStructuredId(id: string): boolean;
/** Read blocks (text lines and tables) into fields. Without `rm` the built-in settings are used. */
export declare function readBlocks(blocks0: readonly MetaBlock[], rm?: ResolvedMetadata, o?: {
    implicitRevision?: boolean; /** look for the id anywhere in the first cell and in the cells of the first table (only the header of a Word file: never page 1 of a PDF or the beginning of a body) */
    anywhere?: boolean; /** page 1 of a PDF: only a structured id is looked for, in the first 8 lines */
    pdfPage1?: boolean;
}): SourceRead;
/** What `readHeaderBlock` returns: the values as plain data. `fields` holds only values that are really there (a placeholder is NOT one); `raw` the text as written for a value that reading changed, or for a field whose text could not be read (then it is not in `fields`). `patternMiss` only with `patternMode: 'prefer'`. */
export interface HeaderRead {
    fields: Record<string, string>;
    raw: Record<string, string>;
    placeholders: string[];
    found: boolean;
    patternMiss?: string[];
}
/** THE READER. `input` is the text of a header block (lines; a line with `|` is a table row) or structured blocks (a string is a line, an array a table of rows of cells). Finds `Label: value` and `label | value` pairs (two columns, four columns, a row of labels over a row of values,
 *  merged and multi-line cells), writes the values in their normal form and sets template text aside. `rm` = the settings (default: the built-in labels, placeholders and maps, `mdy` dates). */
export declare function readHeaderBlock(input: string | readonly MetaBlock[], rm?: ResolvedMetadata): HeaderRead;
/** A sidecar object read as a source: the keys that name a field (exact name, case-insensitive), the values as text or number, through the same rules as a header. */
export declare function readSidecar(obj: Record<string, unknown>, rm: ResolvedMetadata): SourceRead;
/** The metadata of one document from its sources, in the order of `rm.sources`: for each field the first source with a value wins; a field whose every text was a placeholder is listed in `placeholders` and not set. `found` = at least one label or sidecar field was seen.
 *  Also: `patternMiss` (a value kept although it did not match its pattern, `patternMode: 'prefer'`), `blank_template` (doc_id and every date field are placeholders or absent, and at least one placeholder was seen) and `revisionIsDefault` (the revision is a template default and the doc_id a placeholder). */
export declare function interpretSources(rm: ResolvedMetadata, parts: {
    sidecar?: Record<string, unknown> | undefined;
    header?: readonly MetaBlock[] | undefined;
    page1?: readonly MetaBlock[] | undefined; /** `page1` is page 1 of a PDF (its text as rows of cells) */
    page1Pdf?: boolean | undefined;
}): {
    meta: DocumentMeta;
    found: boolean;
};
/** Does this stored metadata show that any header block (or sidecar field) was found? */
export declare const metaFound: (m: DocumentMeta) => boolean;
