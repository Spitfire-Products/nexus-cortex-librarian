import type { Policy } from './policy.js';
import type { Finding, ScanContext, Within } from './types.js';
/** What the whole documents find inside `text`, at its places: of this reading, of the released one, and the proven page numbers of a table of contents. */
export declare function fromDocuments(within: readonly Within[], text: string, context: ScanContext, policy: Policy): {
    found: Finding[];
    was: Finding[];
    pages: Map<number, number>;
};
