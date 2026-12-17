/** Pipe-Markdown table renderer shared by the extractors and the normalizer, plus A1 cell-address helpers. */
export declare function escCell(s: string): string;
/** One table row as a pipe line. */
export declare function renderRow(r: string[], cols: number): string;
export declare function separatorRow(cols: number): string;
/** Render a grid as a pipe table. `header` false = the first row is data and an empty header row is written. */
export declare function renderTable(grid: string[][], header?: boolean): string;
/** 1-based column number to letters: 1 -> A, 27 -> AA. */
export declare function colLetters(n: number): string;
/** Letters to 1-based column number: A -> 1. Returns 0 for non-letters. */
export declare function colNumber(letters: string): number;
export declare function a1(row: number, col: number): string;
export declare function parseA1(ref: string): {
    row: number;
    col: number;
} | null;
/** `A1:F40` (or a single `A1`) to a box; null when it does not parse. */
export declare function parseRange(range: string): {
    r1: number;
    c1: number;
    r2: number;
    c2: number;
} | null;
export declare function rangeText(r1: number, c1: number, r2: number, c2: number): string;
