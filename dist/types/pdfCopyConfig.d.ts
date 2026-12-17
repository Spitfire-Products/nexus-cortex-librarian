import type { CorpusConfig, LibrarianConfig } from './config.js';
/** Word file types the copy can be made of (the same four the Word extractor reads). */
export declare const PDF_COPY_WORD_EXTENSIONS: readonly [".docx", ".docm", ".dotx", ".dotm"];
export declare const PDF_COPY_DEFAULT_TIMEOUT_SEC = 180;
/** Bump when what a copy IS changes (the way the converter is called): every stored copy is then made again. */
export declare const PDF_COPY_FORMAT_VERSION = 1;
/** Bump when the page mapping changes in a way that can change a page: every stored mapping is then made again (from the stored copy, no conversion). */
export declare const PDF_COPY_MAP_VERSION = 1;
export interface PdfCopyConfig {
    /** the only value is `libreoffice` */ converter?: 'libreoffice';
    /** the converter binary: a path (relative to the configuration file, `~/` = home) or a command name; default: `soffice`, then `libreoffice` on PATH, then the usual install places */ soffice?: string;
    /** per-document time limit in seconds (default 180); a document that takes longer is stopped and recorded as failed */ timeoutSec?: number;
    /** Word file types to render (default `.docx .docm .dotx .dotm`) */ extensions?: string[];
    /** `prefer` (default): a page of the copy wins over a page the Word file itself recorded; `fallback`: the copy is used only for passages without a page */ pages?: 'prefer' | 'fallback';
    /** a fontconfig file (`fonts.conf`): set as FONTCONFIG_FILE for the converter and for the font check, so the metric-compatible fonts (Liberation, Carlito, Caladea) are found where they are installed (a path, relative to the configuration file; `~/` = home) */ fontconfig?: string;
    /** set by the cleaner, never read from a file as such: what was wrong in the block (reported by doctor) */ _problems?: string[];
}
/** A `pdfCopy` value from a configuration file: `false` (off for this library), `true` / `{}` (on, with the defaults), or a block. */
export declare function cleanPdfCopyBlock(raw: unknown, ctx?: {
    file?: string;
    env?: NodeJS.ProcessEnv;
}): PdfCopyConfig | false | undefined;
/** A library's block laid over the top-level one, field by field (the library's own value wins; a top-level `false` means nothing). */
export declare function mergePdfCopyBlocks(base: PdfCopyConfig | false | undefined, over: PdfCopyConfig | false | undefined): PdfCopyConfig | undefined;
export interface ResolvedPdfCopy {
    converter: 'libreoffice';
    soffice?: string;
    fontconfig?: string;
    timeoutSec: number;
    extensions: string[];
    pages: 'prefer' | 'fallback';
    /** mistakes found in the block (empty = clean) */ problems: string[];
}
/** The settings that apply to one library, or null when no `pdfCopy` block does (the built-in docs never have one; `false` on the library turns it off). */
export declare function resolvePdfCopy(cfg: Pick<LibrarianConfig, 'pdfCopy'>, corpus: Pick<CorpusConfig, 'pdfCopy' | 'builtin'>): ResolvedPdfCopy | null;
