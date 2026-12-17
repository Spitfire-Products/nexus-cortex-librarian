/** Small helpers shared by the Node and the browser entry. Nothing here may import a `node:` module or touch `process` / `Buffer`. */
/** Yield to the event loop so a per-file timeout timer (a macrotask) can fire between units of work; promise-only async work never lets it run. `setImmediate` on Node.js; `setTimeout(0)` where it does not exist (a browser). */
export declare const tick: () => Promise<void>;
/** Last path segment; both `/` and `\` separate segments, trailing separators are ignored. */
export declare function basename(p: string): string;
/** Extension of the last segment including the dot (`.docx`), or '' when there is none (a leading dot alone, as in `.hidden`, is not an extension). */
export declare function extname(p: string): string;
/** Length of a string in UTF-8 bytes (what `Buffer.byteLength(s, 'utf8')` returns; a lone surrogate counts 3 bytes, as it is encoded as U+FFFD). */
export declare function utf8Length(s: string): number;
