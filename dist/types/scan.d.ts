import { type ExtractSettings } from './extractFormats.js';
/** A single file larger than this is not indexed (counted as `tooLarge`). Shared with the older walker in store.ts. */
export declare const MAX_FILE_BYTES = 2000000;
/** Without `force`, a directory holding more candidate files or more candidate text than this is refused (the walk stops as soon as it is crossed). */
export declare const MAX_CANDIDATE_FILES = 5000;
export declare const MAX_CANDIDATE_BYTES: number;
/** Safety bounds for the walk itself (without `force`): entries visited and directory depth. */
export declare const MAX_WALK_ENTRIES = 250000;
export declare const MAX_WALK_DEPTH = 40;
/** Directory names never entered (in addition to every directory whose name starts with a dot). Matched case-insensitively. */
export declare const DEFAULT_EXCLUDES: string[];
/** The 0.1.x default file types of a set-up corpus. A corpus entry that carries no `extensions` list keeps reading exactly these (existing corpora keep their lists). */
export declare const LEGACY_SETUP_EXTENSIONS: string[];
/** The default file types of a NEW set-up corpus (0.2.0): the text types plus the extracted ones. `.mdx` is markdown; `.adoc` gets `= Heading` sections in chunk.ts; `.rst` is chunked by paragraph (its underlined headings are not detected). */
export declare const SETUP_DEFAULT_EXTENSIONS: string[];
export declare function isSecretLike(basename: string): boolean;
export interface IgnoreRule {
    neg: boolean;
    dirOnly: boolean;
    anchored: boolean;
    re: RegExp;
}
/** Compile the text of one .gitignore (or info/exclude) into rules, in file order. */
export declare function compileGitignore(text: string): IgnoreRule[];
/** One rule set bound to the directory its file lives in; `rel` is a path relative to that directory, posix separators. */
export interface IgnoreLayer {
    base: string;
    rules: IgnoreRule[];
}
/** Is `abs` ignored? Layers run outermost first; the LAST matching rule wins (a `!` rule re-includes). A parent that is ignored is never entered, so its children never get here. */
export declare function ignoredBy(layers: IgnoreLayer[], abs: string, isDir: boolean): boolean;
/** The top of the git work tree that contains `dir` (a directory holding `.git`, a directory or a worktree/submodule file), or null. */
export declare function gitTopOf(dir: string): string | null;
/** The ignore layers that apply at the top of `root`: `.git/info/exclude` and every .gitignore from the work-tree top down to `root` itself. Empty when `root` is not inside a git work tree. */
export declare function initialIgnoreLayers(root: string): {
    layers: IgnoreLayer[];
    gitTop: string | null;
};
export interface ScanOptions {
    extensions: string[];
    /** Names, relative paths or simple globs (`*`, `?`) of directories/files to skip, on top of the dot-directory rule. */
    exclude?: string[];
    /** Stop and report `overCap` as soon as a cap is crossed (default true). `force` callers pass false. */
    enforceCaps?: boolean;
    /** The corpus's `extract` block: sets the source size limit of extracted types (maxFileMB) and which of them are switched off. */
    extract?: ExtractSettings;
}
/** `tooLarge`: a TEXT file over 2 MB. `sourceTooLarge`: an extracted type (docx, xlsx, pdf, csv) over `extract.maxFileMB` (default 100). */
export interface ScanSkipped {
    ignored: number;
    secretLike: number;
    tooLarge: number;
    symlinks: number;
    unreadable: number;
    sourceTooLarge: number;
}
export interface ScanResult {
    /** Candidate files: absolute paths, sorted by directory then name. */
    files: string[];
    /** Their total size. */
    bytes: number;
    skipped: ScanSkipped;
    /** Files that were passed over only because their TYPE is not one this version reads (extension -> count; "(none)" = no extension). Dot-files are not counted. Legacy .doc / .xls / .ppt and .pptx land here (Word, Excel, PDF and CSV are read since 0.2.0). */
    otherTypes: Record<string, number>;
    /** Files of an extracted type that are candidates (extension -> count): they are read by the extraction phase (`index`), not by the scan. Their source bytes are NOT in `bytes` (the 200 MB cap applies to extracted text, checked while extracting). */
    extractable: Record<string, number>;
    /** Their total source size. */
    extractBytes: number;
    /** Files of an extracted type left out because the corpus switched that format off (`extract.<format>: false`). */
    switchedOff: Record<string, number>;
    /** The walk stopped early because a cap was crossed; the numbers are then lower bounds. */
    overCap?: string;
    /** Whether the root is inside a git work tree whose ignore rules were applied. */
    gitWorkTree: boolean;
}
/** Walk `root` (an absolute, real directory). Never throws; unreadable entries are counted. */
export declare function scanDirectory(root: string, opts: ScanOptions): ScanResult;
