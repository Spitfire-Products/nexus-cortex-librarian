import type { DocumentMeta, MetaSourceBlocks } from './metaTypes.js';
export declare const META_FILE_VERSION = 1;
export declare const metaPath: (storeDir: string, corpusId: string) => string;
export declare const metaSrcPath: (storeDir: string, corpusId: string) => string;
/** One document in `meta.json`. `key` = the content key the reading was made for (the SHA-256 of a Word / PDF file as the extraction recorded it; `mtime:size` for a text file), `sig` = the key plus the settings and the sidecar data it was read with. */
export interface MetaDocEntry {
    key: string;
    sig: string; /** a label or a sidecar field was seen (the reading may still hold no value: an empty template) */
    found: boolean;
    meta: DocumentMeta;
}
export interface MetaFile {
    version: 1;
    corpus: string;
    builtAt: number; /** the signature of the settings the readings were made with */
    cfg: string;
    docs: Record<string, MetaDocEntry>; /** only when a sidecar holds keys that are no declared field: their names (they are not read) */
    undeclared?: string[]; /** those of them whose value is a list or an object: they can never be read as fields */
    lists?: string[];
    listsHoldObjects?: true;
}
export interface MetaSrcEntry {
    key: string;
    src: MetaSourceBlocks;
}
export interface MetaSrcFile {
    version: 1;
    reader: number;
    corpus: string;
    docs: Record<string, MetaSrcEntry>;
}
/** The stored readings, or null when there is no usable file (missing, damaged, another version or another library). */
export declare function readMetaFile(file: string, corpusId: string): MetaFile | null;
export declare function readSrcFile(file: string, corpusId: string): MetaSrcFile | null;
export declare function writePrivateJson(file: string, data: unknown): void;
/** What a search sees of a library's metadata: the reading of each document by the absolute path of the original file. */
export interface MetaView {
    docs: Map<string, DocumentMeta>; /** the settings signature the readings were made with */
    cfg: string;
}
/** The stored readings of a library for a search: re-read only when `meta.json` changed on disk (another process may have run `index`). Null = nothing stored. */
export declare function metaView(storeDir: string, corpusId: string): MetaView | null;
export declare function forgetMetaView(storeDir: string, corpusId: string): void;
