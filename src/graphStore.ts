// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Where the graph of one library lives: `<store>/<library>/graph.json` (the graph) and `graph.docs.json` (what the rules found in each document, so a refresh reads only what changed).
 *  Both are written atomically (a temp file of its own name, then rename), mode 0600, in the library's own folder; nothing here touches the network and a graph never leaves the machine. A file that is missing,
 *  unreadable or of another version reads as "no graph" (the next `index` makes it again), never as an error or as wrong data. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ChunkEx } from './graphRules.js';
import { GRAPH_DOCS_FILE, GRAPH_FILE, GRAPH_RULES_VERSION, GRAPH_VERSION, type GraphFile } from './graphTypes.js';
import { indexPath } from './store.js';

export const graphDir = (storeDir: string, corpusId: string): string => path.dirname(indexPath(storeDir, corpusId));
export const graphPath = (storeDir: string, corpusId: string): string => path.join(graphDir(storeDir, corpusId), GRAPH_FILE);
export const graphDocsPath = (storeDir: string, corpusId: string): string => path.join(graphDir(storeDir, corpusId), GRAPH_DOCS_FILE);

/** What the rules found in one document: its signature (a hash of the content keys of its passages), the numbers it carries itself, and the findings of each passage. */
export interface DocEx { rel: string; title: string; ext: string; sig: string; numbers: string[]; /** numbers it seems to carry in another form (a space, lower case): candidates, see weakOwnNumbers */ weak?: string[]; chunks: ChunkEx[] }
export interface DocsCache { version: 1; rulesVersion: number; settingsKey: string; docs: Record<string, DocEx> }

export function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); }
  catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** The stored graph, or null (none, unreadable, another version, or not the shape this code reads). */
export function readGraphFile(file: string): GraphFile | null {
  let j: unknown; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!isObj(j) || j['version'] !== GRAPH_VERSION || !isObj(j['entities']) || !isObj(j['mentions']) || !isObj(j['chunks']) || !Array.isArray(j['relations']) || !Array.isArray(j['documents']) || !isObj(j['counts'])) return null;
  return j as unknown as GraphFile;
}
export function readDocsCache(file: string): DocsCache | null {
  let j: unknown; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!isObj(j) || j['version'] !== 1 || j['rulesVersion'] !== GRAPH_RULES_VERSION || typeof j['settingsKey'] !== 'string' || !isObj(j['docs'])) return null;
  return j as unknown as DocsCache;
}

interface Cached { mtimeMs: number; size: number; graph: GraphFile | null }
const memo = new Map<string, Cached>();
/** The stored graph of a library, read again only when the file changed. */
export function loadGraphFile(storeDir: string, corpusId: string): GraphFile | null {
  const file = graphPath(storeDir, corpusId);
  let st: fs.Stats; try { st = fs.statSync(file); } catch { memo.delete(file); return null; }
  const hit = memo.get(file); if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.graph;
  const graph = readGraphFile(file); memo.set(file, { mtimeMs: st.mtimeMs, size: st.size, graph }); return graph;
}
export function forgetGraph(storeDir: string, corpusId: string): void { memo.delete(graphPath(storeDir, corpusId)); }
export function resetGraphCaches(): void { memo.clear(); }
