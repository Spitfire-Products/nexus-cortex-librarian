import type { Chunk } from './chunk.js';
/** The `title:` of a Markdown file's front matter, without its quotes; undefined = none (or one written over several lines). */
export declare function frontMatterTitle(file: string): string | undefined;
/** A function from a passage to the title of its document, for one `index` run. */
export declare function documentTitles(storeDir: string, corpusId: string): (c: Chunk) => string;
