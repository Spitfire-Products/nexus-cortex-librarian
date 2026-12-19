// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What is stored for the pages read from pictures, next to the index (`<store>/<library>/pageread/`): one small JSON file per PDF, named by the SHA-256 of the file (`<aa>/<sha256>.json`), written by the page-reading step of `index` / `refresh` only
 *  (mode 0600, folders 0700, every file written whole and renamed into place, so a run that is stopped keeps every page it had read). A file holds the pages of that PDF that have no text layer, and for each page tried: the key it was read under (the model,
 *  the prompt, the resolution), its text, or why it failed and how many times it has been tried. A page already read under the current key is never sent again; a changed file is another hash, so only ITS pages are read again.
 *  Pure file functions; nothing here draws a page or talks to a server. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { indexPath } from './store.js';

export const PAGE_READ_FILE_VERSION = 1;
/** A failed page is tried again by every run until it has failed this many times (a reader failure is often transient: a server that was busy or restarting). */
export const PAGE_MAX_ATTEMPTS = 3;
export const pageReadDir = (storeDir: string, corpusId: string): string => path.join(path.dirname(indexPath(storeDir, corpusId)), 'pageread');

/** One page tried. `read` with no text = the reader found nothing on the page (a blank page): it is never sent again either. */
export interface PageEntry {
  /** the key (model, prompt, resolution, format) the page was read under */ key: string;
  status: 'read' | 'failed';
  /** the text the reader returned, as received (trimmed); `read` only */ text?: string;
  /** failed: why, in one line (never holds a key or a server's reply body) */ reason?: string;
  /** failed: how many times in a row this page failed under this key */ attempts?: number;
  /** ISO time of the last try */ at: string;
  /** milliseconds the last try took */ ms?: number;
  /** read: how many `[?]` marks (words the reader could not make out) the text holds */ unsure?: number;
}
export interface PageFile {
  version: 1; /** SHA-256 of the PDF */ hash: string; /** pages the PDF has */ total: number;
  /** the pages that have no text layer, ascending (found once per file: the PDF is not opened again for it) */ noText: number[];
  pages: Record<string, PageEntry>;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const HASH = /^[0-9a-f]{64}$/;
export const pageFilePath = (dir: string, hash: string): string | null => (HASH.test(hash) ? path.join(dir, hash.slice(0, 2), hash + '.json') : null);

/** The stored pages of one PDF, or null when there is no usable file (missing, damaged, another version or another file). */
export function readPageFile(dir: string, hash: string): PageFile | null {
  const f = pageFilePath(dir, hash); if (!f) return null;
  let j: unknown; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
  if (!isObj(j) || j['version'] !== PAGE_READ_FILE_VERSION || j['hash'] !== hash || !isObj(j['pages']) || !Array.isArray(j['noText']) || typeof j['total'] !== 'number') return null;
  return j as unknown as PageFile;
}
export function writePageFile(dir: string, pf: PageFile): void {
  const f = pageFilePath(dir, pf.hash); if (!f) throw new Error('not a file hash');
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  const tmp = `${f}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(pf), { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, f); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}
/** Delete the stored pages of every file whose hash is not in `keep` (a changed or removed PDF), and any leftover `.tmp` file. Only ever inside `dir`. Returns how many files went. */
export function sweepPageFiles(dir: string, keep: ReadonlySet<string>): number {
  let n = 0;
  const walk = (d: string): void => {
    let names: fs.Dirent[]; try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); try { fs.rmdirSync(p); } catch { /* not empty */ } }
      else if (e.isFile()) { const m = /^([0-9a-f]{64})\.json$/.exec(e.name); if (m && keep.has(m[1]!)) continue; try { fs.unlinkSync(p); n++; } catch { /* gone */ } }
    }
  };
  walk(dir); return n;
}
/** The pages of a file that are read under `key`, by page number. */
export const readPagesOf = (pf: PageFile | null, key: string): Map<number, PageEntry> => {
  const out = new Map<number, PageEntry>(); if (!pf) return out;
  for (const [k, e] of Object.entries(pf.pages)) { const n = Number(k); if (Number.isInteger(n) && n >= 1 && isObj(e) && e.key === key && e.status === 'read') out.set(n, e); }
  return out;
};
/** The pages of a file whose last tries failed under `key` (with their attempts), by page number. */
export const failedPagesOf = (pf: PageFile | null, key: string): Map<number, PageEntry> => {
  const out = new Map<number, PageEntry>(); if (!pf) return out;
  for (const [k, e] of Object.entries(pf.pages)) { const n = Number(k); if (Number.isInteger(n) && n >= 1 && isObj(e) && e.key === key && e.status === 'failed') out.set(n, e); }
  return out;
};
