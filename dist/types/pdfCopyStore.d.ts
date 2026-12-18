import type { CorpusConfig } from './config.js';
import { pdfCopyDir } from './store.js';
export declare const PDF_COPY_FILE_VERSION = 1;
export { pdfCopyDir };
export declare const pdfCopyJsonPath: (storeDir: string, corpusId: string) => string;
/** One Word file in `pdfcopy.json`. */
export interface PdfCopyEntry {
    /** SHA-256 of the Word file, as the extraction recorded it */ sha: string;
    /** the content key the copy was made for (the file, the converter, its version): a different key means the copy is made again */ key: string;
    /** `ok` = the copy exists and was read; `failed` = the converter or the reading failed (`reason` says how, in one line) */ status: 'ok' | 'failed';
    reason?: string;
    /** the copy, relative to `<store>/<library>/pdfcopy` (ok only) */ pdf?: string;
    /** pages of the copy (ok only) */ pages?: number;
    /** passages located in the copy with confidence */ mapped: number;
    /** passages of the Word file */ passages: number;
    /** the font names the Word file is set in (read when it was rendered; the font report counts them, and what they resolve to is part of `key`) */ fonts?: string[];
    /** which rule `fonts` was read under (pdfCopyFonts.ts FONT_RULE_VERSION): an entry without it, or with another one, has its names read again by the next `index` */ fontsRule?: number;
    /** failed only: how many times in a row the conversion of this file (with this key) has failed; every `index` tries again until it has failed 3 times, then the entry is left alone until the file changes or `index --force` */ attempts?: number;
    /** failed only: ISO time of the last attempt */ lastAttempt?: string;
    /** failed only: true = the reason is certain to be permanent (the Word file is not a readable zip package: found before the converter was started), so it is never tried again */ permanent?: true;
    /** passages whose page is a guess (only when there are some) */ approx?: number;
}
export interface PdfCopyFile {
    version: 1;
    corpus: string;
    builtAt: number;
    converter: 'libreoffice'; /** the converter's version string, when it said one */
    sofficeVersion?: string; /** `pages` setting the mappings were made with */
    pages: 'prefer' | 'fallback';
    entries: Record<string, PdfCopyEntry>;
}
/** The stored entries, or null when there is no usable file (missing, damaged, another version or another library). */
export declare function readPdfCopyFile(file: string, corpusId: string): PdfCopyFile | null;
export declare const writePdfCopyFile: (file: string, data: PdfCopyFile) => void;
/** The path of a file relative to the library's folders, or null when it is outside all of them. */
export declare function relInLibrary(corpus: Pick<CorpusConfig, 'paths' | 'root'>, file: string): string | null;
/** The key of a file in `pdfcopy.json` and the folder-relative name of its copy: the path relative to the library's folder; a file outside every folder gets a hashed name. */
export declare function copyNameFor(corpus: Pick<CorpusConfig, 'paths' | 'root'>, file: string): {
    rel: string;
    pdf: string;
};
/** `<store>/<library>/pdfcopy/<path of the Word file>.pdf`, always inside the copies folder (a name that would leave it gets the hashed form). */
export declare function pdfCopyPathFor(corpus: Pick<CorpusConfig, 'id' | 'paths' | 'root'>, storeDir: string, file: string): string;
export declare function writePrivateBytes(file: string, data: Uint8Array): void;
/** Delete a file inside the copies folder and the folders it leaves empty (never anything outside `dir`). */
export declare function removeCopyFile(dir: string, file: string): void;
/** Delete every file in the copies folder that no entry names (an interrupted run leaves `.tmp` files and a removed entry its copy). */
export declare function sweepCopies(dir: string, keep: ReadonlySet<string>): number;
export declare function pdfCopyView(storeDir: string, corpusId: string): PdfCopyFile | null;
export declare const forgetPdfCopyView: (storeDir: string, corpusId: string) => void;
