import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Library } from './library.js';
export interface LibrarianMcpOptions {
    /** Leave the three configuration tools (corpus_add / corpus_remove / corpus_refresh) out. Default: true when LIBRARIAN_READONLY is 1, checked when the server is created. */
    readOnly?: boolean;
    env?: NodeJS.ProcessEnv;
    /** The worker-thread script that runs corpus_search / corpus_answer off the host's event loop. Default: dist/searchWorker.js next to this module (none in a TypeScript checkout: the tools then run inline). */
    workerFile?: string | null;
    /** Limit this server to the libraries with exactly these ids (allow.ts, the choke point). Every other library DOES NOT EXIST for it: corpus_list does not show it, corpus_search / corpus_answer cannot reach it (naming it, `all: true` and the working directory change nothing, and the result is the one for an id that was never registered), corpus_refresh refreshes only these,
     *  and corpus_add, corpus_remove and corpus_scope are not offered at all (they create or change registry entries, and an id or path check would reveal a library outside the list). With a list the default search covers every library on it, whatever the directory. `[]` allows nothing. Absent = no restriction: the tool list and every output are exactly what they were. */
    allowedCorpora?: readonly string[];
}
/** `lib` is optional: without it every call re-reads the configuration (so a corpus added a moment ago is searchable at once, and the working directory is the one at call time). */
export declare function createLibrarianMCP(lib?: Library, opts?: LibrarianMcpOptions): McpServer;
