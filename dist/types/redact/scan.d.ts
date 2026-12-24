/** `scan`: the pattern rules, the declared columns and the policy's labels over one text. It returns places and rule names, never values. */
import { type Policy } from './policy.js';
import type { Finding, ScanContext } from './types.js';
export interface ScanOptions {
    policy?: Policy;
}
/** Every finding in a text, by position. A placeholder a mask left behind is never found again. */
export declare function scan(text: string, context?: ScanContext, options?: ScanOptions): Finding[];
