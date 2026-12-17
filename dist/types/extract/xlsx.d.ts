/** XLSX / XLSM / XLTX / XLTM (Tier 0): an own reader over fflate (guarded) + fast-xml-parser (entities off). Cached values only; a formula without a cached value is emitted as formula text with a warning. Merged cells expand the top-left value, hidden sheets are indexed but flagged, rows are capped. vbaProject.bin is never parsed. */
import { type Extractor } from './types.js';
export declare const XLSX_EXTENSIONS: string[];
export declare const xlsxExtractor: Extractor;
