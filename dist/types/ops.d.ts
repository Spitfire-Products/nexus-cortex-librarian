import { type Library } from './library.js';
export type ReadOp = 'search' | 'answer' | 'entity' | 'related';
export interface ReadArgs {
    query: string;
    corpus?: string;
    k?: number;
    all?: boolean;
    cwd?: string;
    lexical?: boolean; /** only `search` / `answer`: documents left out of this call (exclude.ts) */
    exclude?: string[]; /** only `entity`: an entity id (any library the caller can see) or a name (the libraries a search would read) */
    id?: string;
    name?: string; /** only `related`: a document (`<library>:<path>` or the path), optionally followed by `:<line>` or `:<first>-<last>` */
    document?: string;
}
/** corpus_search → `{ searched, notSearched, note?, hits }` (which libraries were read, which registered ones were not and the way in, the hit rows the tool prints);
 *  corpus_answer → the cited answer text, then the same Searched / Not searched lines. */
export declare function runReadOp(lib: Library, op: ReadOp, a: ReadArgs, env?: NodeJS.ProcessEnv): Promise<unknown>;
/** Re-reads the configuration for this call (a corpus added a moment ago is searchable at once) and runs the operation. */
export declare function runConfigured(op: ReadOp, a: ReadArgs, env: NodeJS.ProcessEnv, cwd: string, allowedCorpora?: readonly string[]): Promise<unknown>;
