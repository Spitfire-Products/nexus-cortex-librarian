// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Small helpers shared by the Node and the browser entry. Nothing here may import a `node:` module or touch `process` / `Buffer`. */

/** Yield to the event loop so a per-file timeout timer (a macrotask) can fire between units of work; promise-only async work never lets it run. `setImmediate` on Node.js; `setTimeout(0)` where it does not exist (a browser). */
export const tick = (): Promise<void> => new Promise((resolve) => { if (typeof setImmediate === 'function') setImmediate(resolve); else setTimeout(resolve, 0); });

/** Last path segment; both `/` and `\` separate segments, trailing separators are ignored. */
export function basename(p: string): string {
  let end = p.length; while (end > 0 && (p[end - 1] === '/' || p[end - 1] === '\\')) end--;
  const s = p.slice(0, end); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return s.slice(i + 1);
}

/** Extension of the last segment including the dot (`.docx`), or '' when there is none (a leading dot alone, as in `.hidden`, is not an extension). */
export function extname(p: string): string {
  const b = basename(p); if (b === '..') return '';
  const i = b.lastIndexOf('.');
  return i <= 0 ? '' : b.slice(i);
}

/** Length of a string in UTF-8 bytes (what `Buffer.byteLength(s, 'utf8')` returns; a lone surrogate counts 3 bytes, as it is encoded as U+FFFD). */
export function utf8Length(s: string): number { return new TextEncoder().encode(s).length; }
