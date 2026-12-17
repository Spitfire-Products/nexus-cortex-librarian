/** Which extractor reads a file, decided WITHOUT loading any extractor (so the browser entry can import each format's code only when it is needed): the byte sniff, the legacy / encrypted checks and the extension table. `registry.ts` maps the result to the extractor objects for the Node path; `browser.ts` maps it to a lazy import. A test keeps `FORMAT_IDS` equal to the extractor registry. No `node:` imports here. */
import { type ExtractFormat } from '../extractFormats.js';
export type SniffedFormat = 'ooxml' | 'zip' | 'pdf' | 'ole2' | 'html' | 'unknown';
/** Extractor id per format (the `id` each extractor object carries). */
export declare const FORMAT_IDS: Record<ExtractFormat, string>;
/** The `version` of each extractor, repeated here so the browser entry can report it without loading the extractor. A test keeps it equal to the extractor objects (a bump in an extractor must be made here too). */
export declare const EXTRACTOR_VERSIONS: Record<string, string>;
/** Classify a file from its first bytes. `ooxml` = ZIP whose head names `[Content_Types].xml`; `pdf` = `%PDF-` within the first 1024 bytes (the spec allows junk before it). */
export declare function sniffFormat(head: Uint8Array): SniffedFormat;
/** True when an OLE2 file holds an `EncryptedPackage` stream (an encrypted OOXML document is an OLE2 container around the ZIP). Looks for the UTF-16LE directory name. */
export declare function hasEncryptedPackage(bytes: Uint8Array): boolean;
export type FormatResolution = {
    kind: 'extractor';
    id: string;
    sniffed: SniffedFormat;
    notes: string[];
} | {
    kind: 'unsupported';
    reason: string;
    sniffed: SniffedFormat;
} | {
    kind: 'protected';
    reason: string;
    sniffed: SniffedFormat;
};
/**
 * Pick the extractor id for a file. `head` = the first bytes; `full` (optional) = the whole file, used only to tell an encrypted OOXML container from a legacy OLE2 file.
 * Returns null for an unknown extension: the caller keeps the plain-text path.
 */
export declare function resolveFormat(file: string, head: Uint8Array, full?: Uint8Array): FormatResolution | null;
