import type { Chunk } from './chunk.js';
/** The `title:` of a Markdown file's front matter, without its quotes; undefined = none (or one written over several lines). */
export declare function frontMatterTitle(file: string): string | undefined;
/** The first level-1 (`# `) heading of a Markdown file as a reader sees it: not in front matter, a comment or a fenced block. */
export declare function firstMarkdownHeading(file: string): string | undefined;
/** A file's name without its ending and without one trailing hash-like part (an id an export or a copy put there). A name that would be left empty stays. */
export declare function titleFromName(file: string): string;
/** A function from a passage to the title of its document, for one `index` run. `chunks`: the library's passages, for the first heading recorded per file. */
export declare function documentTitles(storeDir: string, corpusId: string, chunks?: readonly Chunk[]): (c: Chunk) => string;
