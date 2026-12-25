export { headerClass, normalizeHeader, type HeaderClass } from './released-rules.js';
export interface Cell {
    header: string;
    start: number;
    end: number;
}
/** A line that continues a delimited block: as many fields, short ones, with a digit or a symbol among them (a new header line has names only; a sentence ends with a full stop). */
export declare function dataRow(line: string, sep: string, columns: number): boolean;
/** A line that names the columns of a delimited block with a column the built-in headers declare: what a passage cut from the block is read under. */
export declare function delimitedHeader(line: string): {
    sep: string;
    columns: number;
} | undefined;
/** Every cell of the text that stands under a header `wanted` says it cares about. Pipe tables (with a separator row) and CSV / TSV / semicolon blocks whose first line holds such a header. */
export declare function declaredCells(text: string, wanted: (header: string) => boolean): Cell[];
/** A vertical key / value table: `| Home address | ... |` rows where the FIRST cell is a declared header. */
export declare function declaredRows(text: string, wanted: (header: string) => boolean): Cell[];
