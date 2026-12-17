import { hasEncryptedPackage, sniffFormat, type SniffedFormat } from './formats.js';
import type { Extractor } from './types.js';
export { hasEncryptedPackage, sniffFormat, type SniffedFormat };
export declare const EXTRACTORS: Extractor[];
export type Resolution = {
    kind: 'extractor';
    extractor: Extractor;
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
export declare function extractorForExtension(ext: string): Extractor | undefined;
/** Pick the extractor for a file. `head` = the first bytes; `full` (optional) = the whole file, used only to tell an encrypted OOXML container from a legacy OLE2 file. Returns null for an unknown extension: the caller keeps the plain-text path. */
export declare function resolveExtractor(file: string, head: Uint8Array, full?: Uint8Array): Resolution | null;
