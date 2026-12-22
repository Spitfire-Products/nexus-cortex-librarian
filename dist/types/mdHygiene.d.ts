/** What of a Markdown file is not passage text (0.12.3): a leading front matter block (metadata, not prose), HTML comments and empty HTML anchors. The chunker asks for the lines as they should be read, one for one with the
 *  lines of the file (`null` = nothing on that line is shown), so the line range of a passage still points into the file. Code (fenced, indented, inline) is shown as written, and so is whatever these rules cannot read
 *  for certain (a comment that is never closed). Pure functions on strings: no file, no clock (this is also part of the browser build). */
/** Bump when these rules change what a passage holds: a stored Markdown entry that still shows something of the kind is then read again (store.ts). It is not part of a passage's key. */
export declare const MD_HYGIENE_VERSION = 3;
export declare const isMarkdownExt: (ext: string) => boolean;
/** The closing `---` of a front matter block is looked for in this many lines, the opening one included. */
export declare const FRONT_MATTER_MAX_LINES = 100;
/** How many lines at the start of the file are its front matter (0 = none): `---` on the first line, then (after any `#` comment lines, with no blank line) a `key: value` line, only key / comment / blank / list and continuation lines, then `---` or `...`. A page that merely starts with a horizontal rule is not one, and neither is a block with a blank line before its first key.
 *  (0.13.0) Neither is a block whose first key speaks to the reader (`Note:`, `Warning:` ...), nor one with a list at the left edge under a key that already has a value (that is an ordinary list under an ordinary line, and no YAML). */
export declare function frontMatterLines(lines: readonly string[]): number;
/** The lines of a Markdown file as passages read them: the same number of lines, `null` where a line holds nothing to show (a front matter line, a line that was only a comment or an anchor). Every other line is as written, without the comments and anchors it held. */
export declare function markdownLines(lines: readonly string[]): Array<string | null>;
/** (0.13.0) Could a stored entry with these passages hide a block the rules now leave as text? Only a file that opens with a `---` line and whose first passage starts after such a block can (`---`, a key, `---` are three lines). The caller then reads the file. */
export declare const mayHideTopBlock: (chunks: ReadonlyArray<{
    start: number;
}>) => boolean;
export declare const opensWithRuleLine: (firstChars: string) => boolean;
/** Do these passages of one file still show something the rules above may remove? Used to find a stored entry that was cut before them (and to stamp one that keeps such text because it is code). It may say yes too often (the entry is then read once more, with the same result); it is meant never to say no for front matter, a comment or an anchor that a passage shows. */
export declare const showsMarkdownNoise: (chunks: ReadonlyArray<{
    start: number;
    heading: string;
    text: string;
}>) => boolean;
