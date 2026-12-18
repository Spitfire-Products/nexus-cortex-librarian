/** Fonts a Word file is set in, and the families that print with the same letter widths. A font whose own family is installed counts as resolved too. Compared in lower case, spaces collapsed. */
export declare const METRIC_COMPATIBLE: Readonly<Record<string, readonly string[]>>;
/** Fonts for which NO free face with the same letter widths exists (known, not a guess): a server cannot fix their page numbers by installing anything. Tahoma: Verdana and DejaVu Sans are wider. Fonts that are in neither table are "not known": the report makes no claim about them. Compared in lower case. */
export declare const NO_FREE_EQUIVALENT: readonly string[];
export declare const normFont: (s: string) => string;
/** Version of the rule that decides which font names a Word file "names" (stored in `pdfcopy.json` beside the names): 2 = only fonts the body ACTUALLY USES (1 = also every entry of the font table and of the styles). An entry stored under another version has its names read again by the next `index`. */
export declare const FONT_RULE_VERSION = 2;
/** The font names a Word file is SET IN: the fonts of the runs of its body that have text (see the rule above). The font table and styles nobody uses are not counted. Never throws (an unreadable file has none). */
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
/** One font of the report: how many documents name it and the face fontconfig uses instead. */
export interface FontFinding {
    name: string;
    documents: number;
    resolvedTo?: string;
}
export interface FontReport {
    /** `ok` = every named font has its own family or a metric-compatible face here; `unresolved` = some do not; `unavailable` = `fc-match` is not on the machine, so nothing could be checked */ state: 'ok' | 'unresolved' | 'unavailable';
    /** distinct font names the Word files ask for (fonts only a font table lists are not asked for: see fontNamesOfDocx) */ checked: number;
    /** ALL the names with no metric-compatible face here, with the number of documents that name each (most documents first) and the face fontconfig uses instead; the three lists below split it */ unresolved: FontFinding[];
    /** `unresolved` only: the ones with a known free metric-compatible face (Calibri -> Carlito): installing `equivalent` fixes them */ installable?: Array<FontFinding & {
        equivalent: string;
    }>;
    /** `unresolved` only: the ones whose free metric-compatible face (`equivalent`) IS installed here but fontconfig has no alias from this name to it (`Cambria Math` with Caladea installed): installing nothing helps, an alias in the fonts.conf does */ needsAlias?: Array<FontFinding & {
        equivalent: string;
    }>;
    /** `unresolved` only: the ones for which no free metric-compatible face exists (Tahoma, Segoe UI ...): the page numbers of these documents may differ from Word's whatever fonts the server has */ noFreeEquivalent?: FontFinding[];
    /** `unresolved` only: the ones the report knows nothing about (Aptos, Open Sans ...): they are not available here, and whether a metric-compatible face exists is not known: no claim either way */ notKnown?: FontFinding[];
    /** `unavailable` only */ reason?: string;
}
/** The report from the stored name lists of the documents (one list per document). */
export declare function fontReport(perDocument: ReadonlyArray<readonly string[]>, env: NodeJS.ProcessEnv): FontReport | undefined;
/** The lines `doctor` and the `index` summary print (none when there is nothing to say: no names recorded, or all resolved and `quiet`). Fonts that can be fixed by installing a face say which face; fonts that no free face fixes say so plainly; the rest make no claim. */
export declare function formatFontReportLines(r: FontReport | undefined, o?: {
    quiet?: boolean;
}): string[];
/** The report as text (the lines of `formatFontReportLines` joined); undefined when there is nothing to say. */
export declare function formatFontReport(r: FontReport | undefined, o?: {
    quiet?: boolean;
}): string | undefined;
/** What the fonts of one document resolve to, as a short hash: part of the content key of its copy, so a changed font situation (the fonts were installed) renders it again. Empty when `fc-match` is not available. */
export declare function fontSignature(names: readonly string[], env: NodeJS.ProcessEnv): string;
/** The font names a PDF embeds, from its raw bytes: every `/BaseFont /XXXXXX+Name` entry, the subset prefix removed. */
export declare function pdfFontNames(bytes: Uint8Array): string[];
/** Does one of the embedded font names stand for `asked` (its own family, or a metric-compatible one)? Names are compared without spaces, dashes or style words (`LiberationSans-Bold` = Liberation Sans). */
export declare function embeddedStandsFor(asked: string, embedded: readonly string[]): boolean;
