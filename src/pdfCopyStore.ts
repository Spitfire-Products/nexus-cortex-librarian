// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What is stored for the PDF copies of a library, next to its index (`<store>/<library>/`): `pdfcopy/<path of the Word file>.pdf` (the copy; the relative path is kept and `.pdf` is appended after the original extension, as the mirror does with `.md`)
 *  and `pdfcopy.json` (one entry per Word file: its content key, the copy, its page count, how many passages were located). Both are written by the PDF-copy step of `index` / `refresh` only (mode 0600), and deleted by it when the library has no `pdfCopy` block.
 *  Pure file functions; nothing here runs a converter or reads a PDF. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CorpusConfig } from './config.js';
import { writePrivateJson } from './metaStore.js';
import { indexPath, isUnderDir, pdfCopyDir } from './store.js';

export const PDF_COPY_FILE_VERSION = 1;
export { pdfCopyDir };
export const pdfCopyJsonPath = (storeDir: string, corpusId: string): string => path.join(path.dirname(indexPath(storeDir, corpusId)), 'pdfcopy.json');

/** One Word file in `pdfcopy.json`. */
export interface PdfCopyEntry {
  /** SHA-256 of the Word file, as the extraction recorded it */ sha: string;
  /** the content key the copy was made for (the file, the converter, its version): a different key means the copy is made again */ key: string;
  /** `ok` = the copy exists and was read; `failed` = the converter or the reading failed (`reason` says how, in one line) */ status: 'ok' | 'failed'; reason?: string;
  /** the copy, relative to `<store>/<library>/pdfcopy` (ok only) */ pdf?: string;
  /** pages of the copy (ok only) */ pages?: number;
  /** passages located in the copy with confidence */ mapped: number;
  /** passages of the Word file */ passages: number;
  /** the font names the Word file is set in (read when it was rendered; the font report counts them, and what they resolve to is part of `key`) */ fonts?: string[];
  /** which rule `fonts` was read under (pdfCopyFonts.ts FONT_RULE_VERSION): an entry without it, or with another one, has its names read again by the next `index` */ fontsRule?: number;
  /** failed only: how many times in a row the conversion of this file (with this key) has failed; every `index` tries again until it has failed 3 times, then the entry is left alone until the file changes or `index --force` */ attempts?: number;
  /** failed only: ISO time of the last attempt */ lastAttempt?: string;
  /** failed only: true = the reason is certain to be permanent (the Word file is not a readable zip package: found before the converter was started), so it is never tried again */ permanent?: true;
  /** passages whose page is a guess (only when there are some) */ approx?: number;
}
export interface PdfCopyFile { version: 1; corpus: string; builtAt: number; converter: 'libreoffice'; /** the converter's version string, when it said one */ sofficeVersion?: string; /** `pages` setting the mappings were made with */ pages: 'prefer' | 'fallback'; entries: Record<string, PdfCopyEntry> }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** The stored entries, or null when there is no usable file (missing, damaged, another version or another library). */
export function readPdfCopyFile(file: string, corpusId: string): PdfCopyFile | null {
  let j: unknown; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!isObj(j) || j['version'] !== PDF_COPY_FILE_VERSION || j['corpus'] !== corpusId || !isObj(j['entries'])) return null;
  return j as unknown as PdfCopyFile;
}
export const writePdfCopyFile = (file: string, data: PdfCopyFile): void => writePrivateJson(file, data);

/** The path of a file relative to the library's folders, or null when it is outside all of them. */
export function relInLibrary(corpus: Pick<CorpusConfig, 'paths' | 'root'>, file: string): string | null {
  for (const r of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) { const x = path.relative(r, file); if (x && !x.startsWith('..') && !path.isAbsolute(x)) return x; }
  return null;
}
/** The key of a file in `pdfcopy.json` and the folder-relative name of its copy: the path relative to the library's folder; a file outside every folder gets a hashed name. */
export function copyNameFor(corpus: Pick<CorpusConfig, 'paths' | 'root'>, file: string): { rel: string; pdf: string } {
  const rel = relInLibrary(corpus, file);
  if (rel) return { rel, pdf: rel + '.pdf' };
  const h = createHash('sha256').update(file).digest('hex').slice(0, 12); return { rel: file, pdf: path.join('_external', `${h}-${path.basename(file)}.pdf`) };
}
/** `<store>/<library>/pdfcopy/<path of the Word file>.pdf`, always inside the copies folder (a name that would leave it gets the hashed form). */
export function pdfCopyPathFor(corpus: Pick<CorpusConfig, 'id' | 'paths' | 'root'>, storeDir: string, file: string): string {
  const dir = pdfCopyDir(storeDir, corpus.id); const out = path.join(dir, copyNameFor(corpus, file).pdf);
  if (isUnderDir(dir, out) && out !== dir) return out;
  return path.join(dir, '_external', createHash('sha256').update(file).digest('hex').slice(0, 12) + '-' + path.basename(file) + '.pdf');
}

export function writePrivateBytes(file: string, data: Uint8Array): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, data, { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

/** Delete a file inside the copies folder and the folders it leaves empty (never anything outside `dir`). */
export function removeCopyFile(dir: string, file: string): void {
  if (!isUnderDir(dir, file) || file === dir) return;
  try { fs.unlinkSync(file); } catch { return; }
  for (let d = path.dirname(file); isUnderDir(dir, d) && d !== dir; d = path.dirname(d)) { try { fs.rmdirSync(d); } catch { break; } }
}
/** Delete every file in the copies folder that no entry names (an interrupted run leaves `.tmp` files and a removed entry its copy). */
export function sweepCopies(dir: string, keep: ReadonlySet<string>): number {
  let n = 0;
  const walk = (d: string): void => {
    let names: fs.Dirent[]; try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names) { const p = path.join(d, e.name); if (e.isDirectory()) { walk(p); try { fs.rmdirSync(p); } catch { /* not empty */ } } else if (e.isFile() && !keep.has(path.relative(dir, p))) { try { fs.unlinkSync(p); n++; } catch { /* gone */ } } }
  };
  walk(dir); return n;
}

/** What `documents()` and a search see: the entries of a library by the Word file's relative path, re-read only when `pdfcopy.json` changed on disk. */
const views = new Map<string, { sig: string; file: PdfCopyFile | null }>();
export function pdfCopyView(storeDir: string, corpusId: string): PdfCopyFile | null {
  const f = pdfCopyJsonPath(storeDir, corpusId); let sig = '-';
  try { const st = fs.statSync(f); sig = `${st.mtimeMs}:${st.size}`; } catch { views.delete(f); return null; }
  const got = views.get(f); if (got && got.sig === sig) return got.file;
  const file = readPdfCopyFile(f, corpusId); views.set(f, { sig, file }); while (views.size > 50) { const o = views.keys().next().value; if (o === undefined) break; views.delete(o); }
  return file;
}
export const forgetPdfCopyView = (storeDir: string, corpusId: string): void => { views.delete(pdfCopyJsonPath(storeDir, corpusId)); };
