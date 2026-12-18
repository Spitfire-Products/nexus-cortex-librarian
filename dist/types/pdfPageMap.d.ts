/** Which page of a PDF copy of a Word file does each passage of that Word file sit on? PURE: strings in, numbers out (no file, no process, no clock).
 *
 *  The passages are the chunks of the Word file as the extraction phase made them (Markdown text: headings, pipe tables, list marks); the pages are the per-page text of the copy a converter made of the same file.
 *  The two texts say the same words in nearly the same order, with noise on both sides: the PDF repeats a header and a footer on every page, breaks a long word with a hyphen at the end of a line, uses ligatures and
 *  typographic quotes, may read table cells in another order (cells of several lines), and the Markdown has marks (`#`, `|`, `---`, list numbers) the PDF does not.
 *
 *  THE ALGORITHM (one paragraph): both texts are normalised (case, ligatures, quotes, dashes, bullets, soft hyphens; hyphenation at a line end is joined on the PDF side) and cut into words; text that repeats at the start or the
 *  end of most pages is removed from the PDF side. The two word lists are then aligned like a patience diff: word groups (4, 3, 2 or 1 words, by the size of the range) that occur exactly once on both sides inside the range are
 *  anchors; the longest increasing chain of anchors fixes a monotone skeleton; the stretches between anchors are aligned again with the same rule, and a stretch with no anchor at all (the same paragraph repeated several times)
 *  is matched greedily in order, a pair of words at a time. Because the chain is monotone, a repeated phrase is always resolved in reading order. A passage then takes the page of its first and its last matched word
 *  (`pageEnd` when they differ). A passage with too few matched words is marked approximate; a passage with none takes the page of its nearest located neighbour and is marked approximate.
 *  Two kinds of passage are not read that way (0.6.2): the Word file's header / footer note (`> Header: ...`, `> Footer: ...`, which the extraction appends after the body) belongs to page 1 of the copy and is exact (`kind: 'header'`); its words are also left out of any other passage they were packed into.
 *  A passage with a TABLE in it is aligned cell by cell: each non-empty cell is looked up in the stretch of the copy between what the passages before and after it matched (a converter may print the cells of a row in another order, or interleave a cell of several lines with its neighbours),
 *  the page is that of the first row with a cell that can place the table and the last page that of the last such row (0.6.6: see `tablePassage`); the repeated header row of a table continued from the passage before is not a cell of its own. It is approximate when the cells of its first (last) row do not agree on one page, when no cell that can place it is found, or when only a merged cell or a spanning title row was;
 *  0.6.7: before such a passage is left approximate, the cells of its first row with content and of its last row are looked up INSIDE the stretch between the neighbours (even a cell of 2 words): found on one page only, they place it exactly (see `tablePassage`). */
export interface PassagePage {
    /** the page of the copy the passage starts on; absent only when no passage of the document could be located at all */ page?: number;
    /** the last page, only when the passage runs onto a later page */ pageEnd?: number;
    /** true = a guess (too few of the passage's own words were found, or none and the neighbour's page was taken) */ approx: boolean;
    /** true = the passage's own words were found in the copy */ located: boolean;
    /** share of the passage's words that were matched, 0 to 1 */ coverage: number;
    /** `header` = the passage is the Word file's header / footer text (no page of the body holds it): it is placed on page 1 of the copy, exactly */ kind?: 'header';
}
export interface PageMapResult {
    passages: PassagePage[];
    /** passages located with confidence */ mapped: number;
    /** passages with a page that is a guess (`approx: true`) */ approx: number;
    /** passages that got no page at all */ none: number;
    /** pages of the copy that were read */ pages: number;
}
/** The text as it is compared: compatibility forms and ligatures folded (NFKC), soft hyphens and zero-width characters gone, typographic quotes and dashes made plain, bullet glyphs made spaces, lower case. */
export declare function normalizeForMatch(s: string): string;
/** A PDF breaks a word with a hyphen at the end of a line; the lines of a page arrive joined by a space (`exam- ple`): the two halves are joined again. A hyphen with no space after it (`state-of-the-art`) is left alone. */
export declare const joinHyphenation: (s: string) => string;
/** The words of a text, normalised (letters and digits; an apostrophe inside a word stays). */
export declare const tokenize: (s: string) => string[];
/** Text that opens or closes most pages (a running header, `Page 3 of 12`) is not content of any passage: it is removed from the PDF side. The page's own number is masked when pages are compared (`page # of #`), so a page number does not hide a footer; any other number counts as itself (0.6.2: the row ids of a table were taken for a header when every number was masked, and rows at the edge of a page were cut).
 *  Needs at least 2 pages; only a repeated group of 2 or more words, or one with a number in it, counts, so a word that happens to start many pages is left alone. */
export declare function stripRepeatedEdges(pages: readonly string[][]): string[][];
/** mw[i] = the position in T of the word W[i], or -1. Monotone: i < i' and both matched imply mw[i] < mw[i']. */
export declare function alignWords(W: readonly string[], T: readonly string[]): Int32Array;
export interface PageMapOptions {
    /** a passage whose matched words are fewer than this share of its words is marked approximate (default 0.5) */ minCoverage?: number;
}
/** The page (and last page) of every passage. `pages[0]` is page 1. `passages` are the texts of the Word file's passages in document order. */
export declare function mapPassagesToPages(pages: readonly string[], passages: readonly string[], opts?: PageMapOptions): PageMapResult;
/** A cell that can place a table by itself: at least 3 words (with letters in them), or a long token. A date, `Yes`, `N/A`, a short name or a form name are not. (A short cell that is an identifier, with a letter and a digit, and that stands on ONE page of the whole copy places a table too: see `tablePassage`.) */
export declare const distinctive: (t: readonly string[]) => boolean;
