/** Per-document METADATA: the types (README: "Document metadata"). Pure types, no code: every other metadata file imports from here. Metadata is OPT-IN: nothing in this family of files runs for a
 *  library that has no `metadata` block, and every output of the package stays what it was. */
/** Where a value came from. `sidecar` = a `<file>.meta.json` or the library's `library.meta.json`; `header` = the header and footer parts of a Word file; `page1` = the first page (PDF text, the first table and lines of a Word body, the first lines of a text file). */
export type MetaSourceName = 'sidecar' | 'header' | 'page1';
export type MetaFieldType = 'string' | 'date' | 'revision';
/** How a date written with numbers only (`03/04/2025`) is read: `mdy` month first (the default), `dmy` day first, `ymd` year first. A date that cannot be read that way but can the other way (`13/04/2025`) is read the other way. */
export type DateOrder = 'mdy' | 'dmy' | 'ymd';
/** One field of the `metadata.fields` block of a configuration. */
export interface MetaFieldConfig {
    /** the label texts that precede the value (case-insensitive; `No.`, `No`, `Number`, `#` count alike). REPLACES the default labels of a field of the same name (and the field's own name, `effective date`, which is a label only while you give none). */
    labels?: string[];
    /** more label texts, added to the default (or given) ones */
    addLabels?: string[];
    /** a regular expression (source text) the value must match; with a capture group 1 that group is the value, else the whole match. A value that does not match is not used. Not anchored unless you anchor it. */
    pattern?: string;
    /** `string` (default), `date` (read and written as YYYY-MM-DD) or `revision` (an upper-case letter or number token). The fields effective_date, revised_date and issued_date are `date`, revision is `revision`. */
    type?: MetaFieldType;
    /** what to do with a LABELLED value that does not match `pattern`. `require` (the default): the value is not used (its text is kept in `raw`). `prefer`: the value is KEPT and the field is listed in `meta.patternMiss`; the pattern still picks the value out of a longer text when it matches. For a pattern that may be too narrow. */
    patternMode?: 'require' | 'prefer';
    /** only `doc_id` and `title`: a value with no label of its own at the START of the header block. `first-cell`: the first cell (or first line) of the block reads `<ID> <title text> ...`; `doc_id` takes the id from the start of that text with its `pattern` (capture group 1, else the match; the pattern must match at the start and must not be anchored at the end),
     *  `title` takes the text after the id up to the first known label (`Issued by:`, `Effective`, `Revision B` ...). A labelled value of the field wins. The provenance is the source the block came from; `raw` is the first line as written. */
    unlabelled?: 'first-cell';
}
/** The `metadata` block: at the top level of a configuration (every library) or inside a library (its own, field by field over the top-level one; `false` there switches metadata off for that library). */
export interface MetadataConfig {
    /** the order the sources are asked in; the first that gives a value for a field wins (default `['sidecar', 'header', 'page1']`) */
    sources?: MetaSourceName[];
    /** the fields: the built-in ones (doc_id, title, class, department, revision, effective_date, revised_date, issued_date, issued_by, approved, owner, replaces, status) with their default labels, and any of your own. `false` switches a field off. */
    fields?: Record<string, MetaFieldConfig | false>;
    /** texts that mean "not filled in", ADDED to the built-in ones: a plain text is compared with the whole value (case-insensitive); `/regex/flags` is a regular expression */
    placeholders?: string[];
    /** false = do not use the built-in placeholders (000, MM/DAY/YEAR, TBD, N/A, XXX, {{x}}, [x], "Click or tap here to enter text") */
    defaultPlaceholders?: boolean;
    /** raw status text (case-insensitive) to the state it means (`draft`, `in_review`, `effective`, `superseded`), over the built-in map */
    statusMap?: Record<string, string>;
    /** raw class text (case-insensitive) to the class it means, over the built-in map */
    classMap?: Record<string, string>;
    dateOrder?: DateOrder;
    /** set by the package when it cleaned a block (mistakes it found: never read from a file) */
    _problems?: string[];
}
/** The metadata of one document, as hits and `documents()` carry it. The fields of the built-in set are listed; a field of your own is one more string key. */
export interface DocumentMeta {
    /** the process / document number */ doc_id?: string;
    title?: string;
    /** QMS, SOP, work instruction, form, guide ... as the class map writes it */ class?: string;
    department?: string;
    /** an upper-case letter or a number token */ revision?: string;
    /** YYYY-MM-DD */ effective_date?: string;
    /** YYYY-MM-DD */ revised_date?: string;
    /** YYYY-MM-DD */ issued_date?: string;
    issued_by?: string;
    /** the approval as written, for example `2025-03-04 - J. Smith` */ approved?: string;
    owner?: string;
    replaces?: string;
    /** draft, in_review, effective, superseded (or the raw text when the status map has no entry for it) */ status?: string;
    /** which source gave each field */ provenance: Record<string, MetaSourceName>;
    /** the fields whose only value was template text (000, MM/DAY/YEAR ...): they are NOT set */ placeholders: string[];
    /** the text as written, for a field whose value was changed by reading it (a date, a revision, a mapped status) and for a field whose text could not be read (then the field itself is absent) */ raw?: Record<string, string>;
    /** only with `patternMode: 'prefer'`: the fields whose value did NOT match their pattern and was kept all the same */ patternMiss?: string[];
    /** only when true: the document is a blank template: its doc_id and every date field are placeholders or absent, and at least one placeholder was seen */ blank_template?: true;
    /** only when true: the only revision value is a template default (0, 00, 1, 01, A) while the doc_id is a placeholder: the revision is not a real one */ revisionIsDefault?: true;
    [field: string]: string | string[] | Record<string, string> | boolean | undefined;
}
/** The first page of a document as the metadata reader sees it: a string is one line of text, an array is a table (rows of cells; a cell may hold several lines separated by a line break). */
export type MetaBlock = string | string[][];
/** What is read from a document once (its content decides when it is read again). */
export interface MetaSourceBlocks {
    header?: MetaBlock[];
    page1?: MetaBlock[];
}
/** `filter.meta` of a search and of `documents()`: a field name to the value it must have (a list = any of them; `{ from, to }` = a range of dates, either end optional; `blank_template: true | false` = only blank templates / none). All fields given must match. */
export type MetaFilterValue = string | readonly string[] | {
    from?: string;
    to?: string;
} | boolean;
export type MetaFilter = Record<string, MetaFilterValue>;
/** One document of a library, as `documents()` lists it. */
export interface DocumentInfo {
    /** id of the library */ corpus: string;
    /** absolute path of the original file */ file: string;
    /** the path of `file` relative to the library's folder */ rel: string;
    /** the same as `rel`: a stable key of the document (what the `docKey` of a hit is) */ docKey: string;
    /** size in bytes when the index was built */ size: number;
    /** ISO time the file was last changed, when the index was built */ mtime: string;
    /** only for a Word / Excel / PDF / CSV file: how its extraction went (`ok`, `partial`, `empty`, `protected`, `failed:corrupt`, ... or `pending` = not extracted yet) */ extraction?: string;
    /** only when a metadata block applies and the document has been read by `refresh` / `index` */ meta?: DocumentMeta;
    /** only a Word file of a library with a `pdfCopy` block: its PDF copy. `ok`: `path` (absolute path of the copy) and `pages`; `failed`: `reason`; `pending`: not rendered yet (run `refresh`, or no LibreOffice was found) */ pdfCopy?: {
        status: 'ok' | 'failed' | 'pending';
        path?: string;
        pages?: number;
        reason?: string;
    };
}
/** What the metadata step of `index` / `refresh` did to one library (printed as `<id>: metadata read for N of M documents (P with placeholders, Q without a block)`). */
export interface MetaSummary {
    /** the library id */ corpus: string;
    /** documents in the library (text and document files) */ documents: number;
    /** documents with at least one field, placeholder or unreadable value from a source */ read: number;
    /** documents where a placeholder (template text) stood in for a value */ withPlaceholders: number;
    /** documents with no header block at all */ withoutBlock: number;
    /** documents whose stored reading was current: nothing was read for them */ unchanged: number;
    /** documents whose file was opened in this run to read its header or first page */ opened: number;
    /** mistakes in the configuration or in a sidecar file, one sentence each */ problems?: string[];
    ms: number;
}
