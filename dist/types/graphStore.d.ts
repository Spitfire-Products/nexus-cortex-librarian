import type { ChunkEx } from './graphRules.js';
import { type GraphFile } from './graphTypes.js';
export declare const graphDir: (storeDir: string, corpusId: string) => string;
export declare const graphPath: (storeDir: string, corpusId: string) => string;
export declare const graphDocsPath: (storeDir: string, corpusId: string) => string;
/** What the rules found in one document: its signature (a hash of the content keys of its passages), the numbers it carries itself, and the findings of each passage. */
export interface DocEx {
    rel: string;
    title: string;
    ext: string;
    sig: string;
    numbers: string[]; /** numbers it seems to carry in another form (a space, lower case): candidates, see weakOwnNumbers */
    weak?: string[];
    chunks: ChunkEx[];
}
export interface DocsCache {
    version: 1;
    rulesVersion: number;
    settingsKey: string;
    docs: Record<string, DocEx>;
}
export declare function writeJsonAtomic(file: string, value: unknown): void;
/** The stored graph, or null (none, unreadable, another version, or not the shape this code reads). */
export declare function readGraphFile(file: string): GraphFile | null;
export declare function readDocsCache(file: string): DocsCache | null;
/** The stored graph of a library, read again only when the file changed. */
export declare function loadGraphFile(storeDir: string, corpusId: string): GraphFile | null;
export declare function forgetGraph(storeDir: string, corpusId: string): void;
export declare function resetGraphCaches(): void;
