// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What is stored for the metadata of a library, next to its index (`<store>/<library>/`): `meta.json` = the reading of every document (small: what a search and `documents()` need) and `meta.src.json` = the text each reading was made from (what `index` needs to read a document
 *  again with other settings without opening the file). Both are written by the metadata step of `index` / `refresh` only, mode 0600, and deleted by it when the library has no metadata block. A search only READS `meta.json`. Pure file functions; nothing here parses a document. */
import fs from 'node:fs';
import path from 'node:path';
import { READER_VERSION } from './metaConfig.js';
import { indexPath } from './store.js';
import type { DocumentMeta, MetaSourceBlocks } from './metaTypes.js';

export const META_FILE_VERSION = 1;
export const metaPath = (storeDir: string, corpusId: string): string => path.join(path.dirname(indexPath(storeDir, corpusId)), 'meta.json');
export const metaSrcPath = (storeDir: string, corpusId: string): string => path.join(path.dirname(indexPath(storeDir, corpusId)), 'meta.src.json');

/** One document in `meta.json`. `key` = the content key the reading was made for (the SHA-256 of a Word / PDF file as the extraction recorded it; `mtime:size` for a text file), `sig` = the key plus the settings and the sidecar data it was read with. */
export interface MetaDocEntry { key: string; sig: string; /** a label or a sidecar field was seen (the reading may still hold no value: an empty template) */ found: boolean; meta: DocumentMeta }
export interface MetaFile { version: 1; corpus: string; builtAt: number; /** the signature of the settings the readings were made with */ cfg: string; docs: Record<string, MetaDocEntry>; /** only when a sidecar holds keys that are no declared field: their names (they are not read) */ undeclared?: string[]; /** those of them whose value is a list or an object: they can never be read as fields */ lists?: string[]; listsHoldObjects?: true }
export interface MetaSrcEntry { key: string; src: MetaSourceBlocks }
export interface MetaSrcFile { version: 1; reader: number; corpus: string; docs: Record<string, MetaSrcEntry> }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function readJson(file: string): unknown { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
/** The stored readings, or null when there is no usable file (missing, damaged, another version or another library). */
export function readMetaFile(file: string, corpusId: string): MetaFile | null {
  const j = readJson(file); if (!isObj(j) || j['version'] !== META_FILE_VERSION || j['corpus'] !== corpusId || !isObj(j['docs']) || typeof j['cfg'] !== 'string') return null;
  return j as unknown as MetaFile;
}
export function readSrcFile(file: string, corpusId: string): MetaSrcFile | null {
  const j = readJson(file); if (!isObj(j) || j['version'] !== META_FILE_VERSION || j['corpus'] !== corpusId || j['reader'] !== READER_VERSION || !isObj(j['docs'])) return null;
  return j as unknown as MetaSrcFile;
}
export function writePrivateJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

/** What a search sees of a library's metadata: the reading of each document by the absolute path of the original file. */
export interface MetaView { docs: Map<string, DocumentMeta>; /** the settings signature the readings were made with */ cfg: string }
const views = new Map<string, { sig: string; view: MetaView | null }>();
/** The stored readings of a library for a search: re-read only when `meta.json` changed on disk (another process may have run `index`). Null = nothing stored. */
export function metaView(storeDir: string, corpusId: string): MetaView | null {
  const file = metaPath(storeDir, corpusId); let sig = '-';
  try { const st = fs.statSync(file); sig = `${st.mtimeMs}:${st.size}`; } catch { views.delete(file); return null; }
  const got = views.get(file); if (got && got.sig === sig) return got.view;
  const mf = readMetaFile(file, corpusId); const view: MetaView | null = mf ? { docs: new Map(Object.entries(mf.docs).map(([f, e]) => [f, e.meta] as const)), cfg: mf.cfg } : null;
  views.set(file, { sig, view }); while (views.size > 50) { const o = views.keys().next().value; if (o === undefined) break; views.delete(o); }
  return view;
}
export function forgetMetaView(storeDir: string, corpusId: string): void { views.delete(metaPath(storeDir, corpusId)); }
