import type { CorpusConfig, LibrarianConfig } from './config.js';
import type { DateOrder, MetadataConfig, MetaFieldType, MetaSourceName } from './metaTypes.js';
/** Bump when the way a document's header / first page is READ (the stored source) or read into fields changes: every stored reading is then made again. */
export declare const READER_VERSION = 1;
/** Bump when the way the stored text is read INTO fields changes (a new default label, a new flag): every stored reading is made again from the stored text (`meta.src.json`), without opening the files. 2 = the `Date` label of forms, `blank_template`, `revisionIsDefault`, `patternMiss`, the unlabelled first cell. */
export declare const INTERPRET_VERSION = 2;
export declare const DEFAULT_SOURCES: readonly MetaSourceName[];
export interface FieldDef {
    name: string;
    type: MetaFieldType;
    labels: readonly string[];
}
/** The built-in fields and their default label texts. Case, `No.` / `No` / `Number` / `#` and a trailing colon do not matter; the field's own name (`effective_date` = `effective date`) is always a label too. */
export declare const DEFAULT_FIELDS: readonly FieldDef[];
export declare const DEFAULT_FIELD_NAMES: readonly string[];
/** Built-in raw text to state / class (compared case-insensitively, spaces and underscores alike). The configuration's maps are laid over these. */
export declare const DEFAULT_STATUS_MAP: Readonly<Record<string, string>>;
export declare const DEFAULT_CLASS_MAP: Readonly<Record<string, string>>;
/** A label as it is compared: lower case, `_` `-` `.` `:` and `#` read as separators, `number` / `num` / `#` as `no`, spaces collapsed. */
export declare function normLabel(s: string): string;
/** A value of a map key: lower case, spaces and underscores collapsed. */
export declare const keyOf: (s: string) => string;
export interface PlaceholderRule {
    source: string;
    test: (value: string, type: MetaFieldType) => boolean;
}
export interface ResolvedField {
    name: string;
    type: MetaFieldType;
    labels: string[];
    pattern?: RegExp;
    patternSource?: string; /** `patternMode: 'prefer'`: a labelled value that does not match the pattern is kept (and flagged) */
    prefer?: true; /** only doc_id and title: the value at the start of the header block (`unlabelled: 'first-cell'`) */
    unlabelled?: 'first-cell';
}
export interface ResolvedMetadata {
    sources: MetaSourceName[];
    dateOrder: DateOrder;
    fields: ResolvedField[];
    byName: Map<string, ResolvedField>;
    /** normalised label to the field it names */ labelToField: Map<string, string>;
    /** finds `Label:` in running text (global, unicode); null when no field has a label */ scan: RegExp | null;
    /** a label at the very start of a text that is followed by something (`Revision B ...`), no colon needed; null when no field has a label */ head: RegExp | null;
    /** every label as a whole word anywhere in a text, a colon or not (where the title of an unlabelled first cell ends); null when no field has a label */ bare: RegExp | null;
    /** the whole label of each field, for a lookup of a text found by `scan` or of a whole cell */ labelRes: Array<{
        field: string;
        re: RegExp;
    }>;
    /** the fields read from the start of the first cell of a header block (only with `unlabelled: 'first-cell'`); null = none */ unlabelled: {
        id?: ResolvedField;
        title?: ResolvedField;
    } | null;
    /** the same settings with `Date` as one more label of effective_date (forms): used only for a document whose header has no label of effective_date at all; undefined when the field has labels of your own (or is off) */ dateFallback?: ResolvedMetadata;
    placeholders: PlaceholderRule[];
    statusMap: Map<string, string>;
    classMap: Map<string, string>;
    /** changes whenever anything that changes how a document is read changes */ sig: string;
    /** mistakes found in the block (an unknown key, a regular expression that does not compile ...); none = clean */ problems: string[];
}
/** A `metadata` value from a configuration file: `false` (off for this library), or a block (`true` and an empty object mean "on, with the defaults"). A mistake is kept in `_problems` and reported by `doctor`; it never throws and never silently becomes a default. */
export declare function cleanMetadataBlock(raw: unknown): MetadataConfig | false | undefined;
/** The metadata settings that apply to a library, or null when none do (no block anywhere, or `metadata: false` on the library). The library's block lays over the top-level one: `sources`, `dateOrder` and `defaultPlaceholders` from the library when it has them;
 *  `placeholders` added; `statusMap` and `classMap` key by key; `fields` field by field, and inside a field `labels`, `pattern` and `type` each from the library when it gives them (`addLabels` of both are added); `fields.<name>: false` removes a field. */
export declare function resolveMetadata(cfg: Pick<LibrarianConfig, 'metadata'>, corpus: Pick<CorpusConfig, 'metadata' | 'builtin'>): ResolvedMetadata | null;
/** The settings of ONE block over the built-in defaults (no library, no top level): what `readHeaderBlock` uses when it is given nothing else. */
export declare function resolveBlocks(top: MetadataConfig | undefined, own: MetadataConfig | undefined): ResolvedMetadata;
/** Two top-level blocks from two configuration files: `over` wins key by key; fields by name; placeholders are added; the maps merge key by key. */
export declare function mergeMetadataBlocks(base: MetadataConfig | undefined, over: MetadataConfig | undefined): MetadataConfig | undefined;
/** The built-in settings, with no configuration at all. */
export declare function defaultMetadata(): ResolvedMetadata;
/** The names of the fields a library's block reads (the filter of a search may name these). */
export declare const metaFieldNames: (rm: ResolvedMetadata) => string[];
