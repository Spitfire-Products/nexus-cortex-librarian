/** Fonts a Word file is set in, and the families that print with the same letter widths. A font whose own family is installed counts as resolved too. Compared in lower case, spaces collapsed. */
export declare const METRIC_COMPATIBLE: Readonly<Record<string, readonly string[]>>;
export declare const normFont: (s: string) => string;
/** The font names a Word file asks for: the font table, the styles, the runs of the body and the theme's Latin fonts. Never throws (an unreadable file has none). */
export declare function fontNamesOfDocx(bytes: Uint8Array): string[];
export interface FcResult {
    available: boolean; /** the families `fc-match` printed for the name (the face it would use) */
    families: string[];
}
export declare const resetFontCache: () => void;
/** Where `fc-match` is, looked up on the PATH of this environment. */
export declare const fcMatchPath: (env: NodeJS.ProcessEnv) => string | undefined;
/** What fontconfig would print for a font name, asked in `env` (the converter's: its FONTCONFIG_FILE decides). Cached per environment and name. */
export declare function resolveFont(name: string, env: NodeJS.ProcessEnv): FcResult;
/** Is `name` set properly here? Its own family is installed, or the face it resolves to has the same letter widths. */
export declare function isResolved(name: string, families: readonly string[]): boolean;
export interface FontReport {
    /** `ok` = every named font has its own family or a metric-compatible face here; `unresolved` = some do not; `unavailable` = `fc-match` is not on the machine, so nothing could be checked */ state: 'ok' | 'unresolved' | 'unavailable';
    /** distinct font names the Word files ask for */ checked: number;
    /** the names with no metric-compatible face here, with the number of documents that name each (most documents first) and the face fontconfig uses instead */ unresolved: Array<{
        name: string;
        documents: number;
        resolvedTo?: string;
    }>;
    /** `unavailable` only */ reason?: string;
}
/** The report from the stored name lists of the documents (one list per document). */
export declare function fontReport(perDocument: ReadonlyArray<readonly string[]>, env: NodeJS.ProcessEnv): FontReport | undefined;
/** The line `doctor` and the `index` summary print; undefined when there is nothing to say (no names recorded, or all resolved and `quiet`). */
export declare function formatFontReport(r: FontReport | undefined, o?: {
    quiet?: boolean;
}): string | undefined;
/** What the fonts of one document resolve to, as a short hash: part of the content key of its copy, so a changed font situation (the fonts were installed) renders it again. Empty when `fc-match` is not available. */
export declare function fontSignature(names: readonly string[], env: NodeJS.ProcessEnv): string;
/** The font names a PDF embeds, from its raw bytes: every `/BaseFont /XXXXXX+Name` entry, the subset prefix removed. */
export declare function pdfFontNames(bytes: Uint8Array): string[];
/** Does one of the embedded font names stand for `asked` (its own family, or a metric-compatible one)? Names are compared without spaces, dashes or style words (`LiberationSans-Bold` = Liberation Sans). */
export declare function embeddedStandsFor(asked: string, embedded: readonly string[]): boolean;
