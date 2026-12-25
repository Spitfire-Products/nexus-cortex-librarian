/** `scan`: the pattern rules, the declared columns and the policy's labels over one text. It returns places and rule names, never values. */
import { type Policy } from './policy.js';
import type { Finding, ScanContext } from './types.js';
export interface ScanOptions {
    policy?: Policy;
}
/** `context.above` of a passage cut from a file holds this mark, then what 0.14.0 put above the same passage, when the two differ (guard.ts reads that one as 0.14.0 did). */
export declare const AS_RELEASED = "\u0003";
/** Every finding in a text, by position. A placeholder a mask left behind is never found again. */
export declare function scan(text: string, context?: ScanContext, options?: ScanOptions): Finding[];
