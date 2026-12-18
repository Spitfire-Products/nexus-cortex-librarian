import type { ResolvedMetadata } from './metaConfig.js';
import type { DocumentMeta, MetaFilter } from './metaTypes.js';
/** The flag `meta.blank_template` (true only for a blank template): `filter.meta.blank_template` is `true` or `false`. */
export declare const BLANK_TEMPLATE = "blank_template";
/** A filter as a caller gave it, checked: only `known` field names (a range only for `dateFields`), every value a text, a non-empty list of texts or a `{ from, to }` range of YYYY-MM-DD dates. Returns a copy. `known` = the fields of the libraries this call may see. */
export declare function validateMetaFilter(raw: unknown, known: readonly string[], where?: string, dateFields?: readonly string[]): MetaFilter;
/** Is `name` a date field in these settings? (A range filter is only for those.) */
export declare function isRangeField(rm: ResolvedMetadata, name: string): boolean;
/** The test of one library: does this stored metadata satisfy the filter? A library that does not read one of the fields can match nothing. */
export declare function compileMetaFilter(filter: MetaFilter, rm: ResolvedMetadata): (m: DocumentMeta | undefined) => boolean;
/** `key=value` flags of the CLI (`--meta revision=B --meta status=effective,in_review --meta effective_date=2025-01-01..2025-06-30`) as a filter: a comma separates alternatives, `from..to` is a range (either end may be empty). Throws an Error with a plain message. */
export declare function parseMetaFlags(flags: readonly string[]): MetaFilter;
