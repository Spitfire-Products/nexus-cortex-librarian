// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Reading the graph: the small graph and the related documents of a search result, one entity, and the entities and related documents of a document or a passage. Only libraries that have a usable `graph` block are read, and only the
 *  libraries of the configuration it is given: for a caller limited to an allow-list that configuration already holds nothing else (allow.ts), so no entity, mention, edge or document of another library can be reached from here, by id,
 *  by name or by a path, and a library that is not visible behaves exactly like one that does not exist. Reads one file per library (`graph.json`); no index is built, no network is used. Every name that leaves is cut to one line of
 *  plain text (control characters out), so what a document contains can never break the JSON or a terminal. */
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { resolveGraph } from './graphConfig.js';
import { OPAQUE_ID, shieldOf, WITHHELD_ENTITY, type Shield } from './graphShield.js';
import type { Viewer } from './redaction.js';
import { identKey, oneLine, termKey } from './graphRules.js';
import { loadGraphFile } from './graphStore.js';
import { GRAPH_RULES_VERSION, type EntityResult, type GraphEdge, type GraphEntity, type GraphFile, type GraphNode, type GraphRelation, type GraphView, type RelatedDoc, type RelatedResult } from './graphTypes.js';
import type { Chunk } from './chunk.js';
import type { Hit } from './retrieve.js';
import { buildIndex } from './store.js';
import { chunkKeys } from './vectors.js';
import { graphWithout, type Exclusion } from './exclude.js';

export const VIEW_HIT_NODES = 24; export const VIEW_NEIGHBOURS = 16; export const VIEW_EDGES = 60; export const VIEW_RELATED = 8; export const ENTITY_EDGES = 40; export const ENTITY_PASSAGES = 20; export const ENTITY_DOCUMENTS = 20;
const KIND_PRIORITY: Record<string, number> = { references: 3, related_to: 2, part_of: 1 };

/** The libraries among `corpora` that have a usable graph block (and the graph is not switched off). */
export function graphLibraries(cfg: LibrarianConfig, env: NodeJS.ProcessEnv, corpora: readonly CorpusConfig[] = cfg.corpora): Array<{ c: CorpusConfig; key: string }> {
  const out: Array<{ c: CorpusConfig; key: string }> = [];
  for (const c of corpora) { const r = resolveGraph(cfg, c, env); if (r.kind === 'on') out.push({ c, key: r.s.key }); }
  return out;
}
export const graphActive = (cfg: LibrarianConfig, env: NodeJS.ProcessEnv = process.env): boolean => graphLibraries(cfg, env).length > 0;

// ---- the graph of one library, with the lookups a query needs ------------------------------------------------------------------------------------------------------------------------------

interface Loaded { c: CorpusConfig; g: GraphFile; chunkEnts: Map<string, string[]>; adj: Map<string, GraphRelation[]>; byName: Map<string, string[]>; /** lower-case path inside the library (of a document or of one of its copies) -> document indexes */ byPath: Map<string, number[]>; /** lower-case file name -> document indexes */ byFile: Map<string, number[]>; /** document index -> the entity that is that document */ docEnt: Map<number, string> }
const loadedMemo = new WeakMap<GraphFile, Omit<Loaded, 'c' | 'g'>>();
function prepare(c: CorpusConfig, g: GraphFile): Loaded {
  let m = loadedMemo.get(g);
  if (!m) {
    const chunkEnts = new Map<string, string[]>(); const adj = new Map<string, GraphRelation[]>(); const byName = new Map<string, string[]>();
    for (const [id, keys] of Object.entries(g.mentions)) for (const k of keys) { const l = chunkEnts.get(k); if (l) l.push(id); else chunkEnts.set(k, [id]); }
    for (const r of g.relations) { for (const end of [r.src, r.dst]) { const l = adj.get(end); if (l) l.push(r); else adj.set(end, [r]); } }
    const add = (n: string, id: string): void => { for (const k of new Set([termKey(n), identKey(n).toLowerCase()])) { if (!k) continue; const l = byName.get(k); if (l) { if (!l.includes(id)) l.push(id); } else byName.set(k, [id]); } };
    for (const [id, e] of Object.entries(g.entities)) { add(e.name, id); for (const a of e.aliases ?? []) add(a, id); }
    const byPath = new Map<string, number[]>(); const byFile = new Map<string, number[]>(); const docEnt = new Map<number, string>();
    const put = (mp: Map<string, number[]>, k: string, i: number): void => { const l = mp.get(k); if (l) { if (!l.includes(i)) l.push(i); } else mp.set(k, [i]); };
    g.documents.forEach((d, i) => { for (const rel of [d.rel, ...(d.copies ?? [])]) { const lc = String(rel).toLowerCase(); put(byPath, lc, i); put(byFile, lc.split('/').pop()!, i); } });
    for (const [id, e] of Object.entries(g.entities)) if (typeof e.doc === 'number') docEnt.set(e.doc, id);
    m = { chunkEnts, adj, byName, byPath, byFile, docEnt }; loadedMemo.set(g, m);
  }
  return { c, g, ...m };
}
const text = (s: unknown, max = 160): string => (typeof s === 'string' ? oneLine(s, max) : '');
const nodeOf = (L: Loaded, id: string, hit: boolean): GraphNode | null => { const e = L.g.entities[id]; return e ? { id, kind: text(e.kind, 40), name: text(e.name, 100), mentions: e.n, ...(hit ? { hit: true } : {}) } : null; };
const docOf = (L: Loaded, di: number, shared?: number): RelatedDoc | null => {
  const d = L.g.documents[di]; if (!d) return null;
  return { id: `${L.c.id}:${text(d.rel, 300)}`, title: text(d.title, 120), kind: text(d.ext, 20), drivePath: text(d.rel, 300), ...(shared !== undefined ? { shared } : {}), ...(Array.isArray(d.copies) && d.copies.length ? { copies: d.copies.slice(0, 8).map((x) => text(x, 300)) } : {}) };
};

/** The document(s) of a library that a path names, as the library shows it: the path inside the library (any case; a copy's path too), the absolute path of the file (inside one of the library's folders), or a bare file name (one document: found; several: all of them, to be listed). Pure lookups in the stored graph; no file is read. */
function documentsNamed(L: Loaded, q: string): number[] {
  const clean = q.trim().replace(/\\/g, '/'); if (!clean) return [];
  const tries: string[] = [path.posix.normalize(clean.replace(/^\.\//, ''))];
  if (path.posix.isAbsolute(clean)) for (const root of L.c.paths) { const r = path.posix.normalize(String(root).replace(/\\/g, '/')).replace(/\/+$/, ''); if (r && clean.toLowerCase().startsWith(r.toLowerCase() + '/')) tries.push(clean.slice(r.length + 1)); }
  for (const t of tries) { const hit = L.byPath.get(t.toLowerCase()); if (hit?.length) return hit; }
  if (!clean.includes('/')) return L.byFile.get(clean.toLowerCase()) ?? [];
  return [];
}
/** EVERY excerpt of source text the graph shows leaves through here (and the heading of a mention below): with a reader, the line is guarded as part of the passage it was cut from (graphShield.ts `excerpt`). */
const edgeOf = (r: GraphRelation, s?: Shield): GraphEdge => ({ src: r.src, dst: r.dst, kind: text(r.kind, 30), weight: r.weight, ...(r.evidence ? { evidence: text(s ? s.excerpt(r.evidence, r.chunkKey, `graph:evidence:${r.id}`) : r.evidence, 160) } : {}) });
/** A view with the ids, names and evidence this reader may not see taken out (graphShield.ts). */
const shielded = (v: GraphView, s: Shield): GraphView => ({ ...v, graph: { nodes: v.graph.nodes.map((n) => ({ ...n, id: s.id(n.id), name: s.name(n.id, n.name) })), edges: s.edges(v.graph.edges) } });
const edgeRank = (a: GraphRelation, b: GraphRelation): number => (KIND_PRIORITY[b.kind] ?? 0) - (KIND_PRIORITY[a.kind] ?? 0) || b.weight - a.weight || (a.id < b.id ? -1 : 1);

/** Why a library's graph is not (fully) usable, or undefined when it is current. */
function stateNote(c: CorpusConfig, g: GraphFile | null, settingsKey: string): string | undefined {
  if (!g) return `${c.id} has no entity graph yet: run nexus-librarian index ${c.id}.`;
  if (g.rulesVersion !== GRAPH_RULES_VERSION || g.settingsKey !== settingsKey) return `the entity graph of ${c.id} was made with other rules or settings: run nexus-librarian index ${c.id} to make it again.`;
  return undefined;
}

/** The nodes, edges and related documents for a set of passages (`keys`, content keys) of one library; `selfDocs` are never listed as related. */
function viewFor(L: Loaded, keys: ReadonlySet<string>, selfDocs: ReadonlySet<number>, s?: Shield): GraphView {
  const hitIds = new Map<string, number>();
  for (const k of keys) for (const id of L.chunkEnts.get(k) ?? []) hitIds.set(id, (hitIds.get(id) ?? 0) + 1);
  const ranked = [...hitIds.keys()].filter((id) => L.g.entities[id]).sort((a, b) => { const ea = L.g.entities[a]!; const eb = L.g.entities[b]!; return Number(ea.kind === 'topic') - Number(eb.kind === 'topic') || (hitIds.get(b)! - hitIds.get(a)!) || eb.n - ea.n || (a < b ? -1 : 1); }).slice(0, VIEW_HIT_NODES);
  const nodeIds = new Set(ranked); const hit = new Set(ranked);
  const cand: GraphRelation[] = []; const seen = new Set<string>();
  for (const id of ranked) for (const r of L.adj.get(id) ?? []) if (!seen.has(r.id)) { seen.add(r.id); cand.push(r); }
  cand.sort(edgeRank); const edges: GraphRelation[] = []; let extra = 0;
  for (const r of cand) {
    if (edges.length >= VIEW_EDGES) break;
    const need = [r.src, r.dst].filter((x) => !nodeIds.has(x) && L.g.entities[x]); if (need.length && extra + need.length > VIEW_NEIGHBOURS) continue;
    if (![r.src, r.dst].every((x) => L.g.entities[x])) continue;
    for (const x of need) { nodeIds.add(x); extra++; } edges.push(r);
  }
  const nodes = [...nodeIds].map((id) => nodeOf(L, id, hit.has(id))).filter((n): n is GraphNode => !!n);
  // related documents: the other documents that mention the same things (headings do not count), most in common first
  const shared = new Map<number, Set<string>>();
  for (const id of ranked) {
    const e = L.g.entities[id]!; if (e.kind === 'topic') continue;
    for (const k of L.g.mentions[id] ?? []) { const di = L.g.chunks[k]?.[0]; if (di !== undefined && !selfDocs.has(di)) (shared.get(di) ?? shared.set(di, new Set()).get(di)!).add(id); }
    if (e.doc !== undefined && !selfDocs.has(e.doc)) (shared.get(e.doc) ?? shared.set(e.doc, new Set()).get(e.doc)!).add(id);   // (a document the passages name by its number)
  }
  const related = [...shared.entries()].map(([di, s]) => ({ di, n: s.size })).sort((a, b) => b.n - a.n || (L.g.documents[a.di]!.rel < L.g.documents[b.di]!.rel ? -1 : 1)).slice(0, VIEW_RELATED).map((x) => docOf(L, x.di, x.n)).filter((d): d is RelatedDoc => !!d);
  return { graph: { nodes, edges: edges.map((r) => edgeOf(r, s)) }, related };
}

/** `${file}|${start}|${end}` -> content key, for the passages of a library (computed once per list of passages). */
const lookupMemo = new WeakMap<Chunk[], Map<string, string>>();
function keyLookup(c: CorpusConfig, store: string, chunks: Chunk[]): Map<string, string> {
  let m = lookupMemo.get(chunks); if (m) return m;
  const keys = chunkKeys(c, store, chunks); m = new Map(); chunks.forEach((ch, i) => m!.set(`${ch.loc?.src ?? ch.file}|${ch.start}|${ch.end}`, keys[i]!)); lookupMemo.set(chunks, m); return m;
}

/** The graph and related documents for the passages a search returned. null = no searched library has a usable `graph` block (the result carries no graph fields at all). A searched library with a block but no usable graph adds a `note`. */
export function graphForHits(cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, hits: readonly Hit[], searched: readonly string[], viewer?: Viewer, excluding?: Exclusion): GraphView | null {
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => searched.includes(c.id))); if (!libs.length) return null;
  const nodes: GraphNode[] = []; const edges: GraphEdge[] = []; const related: RelatedDoc[] = []; const notes: string[] = [];
  for (const { c, key } of libs) {
    let g = loadGraphFile(store, c.id); const n = stateNote(c, g, key); if (n) notes.push(n); if (!g) continue;
    const mine = hits.filter((h) => h.corpus === c.id); if (!mine.length) continue;
    let idx; try { idx = buildIndex(c, store); } catch { continue; }
    g = graphWithout(g, c, store, idx.chunks, excluding?.dropped(c));
    const lookup = keyLookup(c, store, idx.chunks); const keys = new Set<string>(); const L = prepare(c, g); const selfDocs = new Set<number>();
    for (const h of mine) { const k = lookup.get(`${h.file}|${h.start}|${h.end}`); if (k) keys.add(k); const di = g.documents.findIndex((d) => d.rel === h.rel || (Array.isArray(d.copies) && d.copies.includes(h.rel))); if (di >= 0) selfDocs.add(di); }
    const s = viewer ? shieldOf(L, store, viewer, idx.chunks) : undefined; const seen = viewFor(L, keys, selfDocs, s); const v = s ? shielded(seen, s) : seen; nodes.push(...v.graph.nodes); edges.push(...v.graph.edges); related.push(...v.related);
  }
  const keepNodes = nodes.sort((a, b) => Number(!!b.hit) - Number(!!a.hit) || (b.mentions ?? 0) - (a.mentions ?? 0)).slice(0, VIEW_HIT_NODES + VIEW_NEIGHBOURS); const ids = new Set(keepNodes.map((x) => x.id));
  return { graph: { nodes: keepNodes, edges: edges.filter((e) => ids.has(e.src) && ids.has(e.dst)).slice(0, VIEW_EDGES) }, related: related.sort((a, b) => (b.shared ?? 0) - (a.shared ?? 0) || (a.id < b.id ? -1 : 1)).slice(0, VIEW_RELATED), ...(notes.length ? { note: notes.join(' ') } : {}) };
}

// ---- one entity -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const libOfId = (libs: ReadonlyArray<{ c: CorpusConfig }>, ref: string): CorpusConfig | undefined => libs.map((l) => l.c).filter((c) => ref.startsWith(c.id + ':')).sort((a, b) => b.id.length - a.id.length)[0];

/** One entity of the libraries in `libs`, by id (`<library>:<kind>:<name>`) or by name (a name, an alias, an abbreviation). Several candidates: `matches`, no `entity`. Nothing found (or an id of a library not in `libs`): the empty result. */
export function entityOf(cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, ref: string, only?: readonly string[], viewer?: Viewer): EntityResult {
  const none: EntityResult = { nodes: [], edges: [], documents: [] }; const q = String(ref ?? '').trim(); if (!q || q.length > 300) return none;
  if (OPAQUE_ID.test(q)) return { ...none, withheld: true, note: WITHHELD_ENTITY };
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => !only || only.includes(c.id)));
  const loaded: Array<{ L: Loaded; key: string }> = []; const notes: string[] = [];
  for (const { c, key } of libs) { const g = loadGraphFile(store, c.id); const n = stateNote(c, g, key); if (n) notes.push(n); if (g) loaded.push({ L: prepare(c, g), key }); }
  const pick = (L: Loaded, id: string): { L: Loaded; id: string } | undefined => (Object.prototype.hasOwnProperty.call(L.g.entities, id) ? { L, id } : undefined);
  let found: Array<{ L: Loaded; id: string }> = [];
  const lib = libOfId(libs, q);
  if (lib) { const L = loaded.find((x) => x.L.c.id === lib.id)?.L; const p = L && pick(L, q); if (p) found = [p]; }
  if (!found.length) { const k1 = termKey(q); const k2 = identKey(q).toLowerCase(); for (const { L } of loaded) { const ids = new Set([...(L.byName.get(k1) ?? []), ...(L.byName.get(k2) ?? [])]); for (const id of [...ids].sort()) found.push({ L, id }); } }
  if (!found.length) {   // a path as the library shows it (a document of the library): its own entity
    for (const { L } of loaded) { for (const i of documentsNamed(L, lib && L.c.id === lib.id ? q.slice(lib.id.length + 1) : q)) { const id = L.docEnt.get(i); if (id && !found.some((f) => f.id === id)) found.push({ L, id }); } }
    if (!found.length && lib) for (const { L } of loaded) for (const i of documentsNamed(L, q)) { const id = L.docEnt.get(i); if (id && !found.some((f) => f.id === id)) found.push({ L, id }); }
  }
  const note = notes.length ? notes.join(' ') : undefined;
  if (!found.length) return { ...none, ...(note ? { note } : {}) };
  const shields = new Map<Loaded, Shield>(); const shield = (L: Loaded): Shield | undefined => { if (!viewer) return undefined; let s = shields.get(L); if (!s) shields.set(L, (s = shieldOf(L, store, viewer))); return s; };
  if (found.length > 1) return { ...none, matches: found.slice(0, 10).map((f) => { const e = f.L.g.entities[f.id]!; const s = shield(f.L); return { id: s ? s.id(f.id) : f.id, kind: text(e.kind, 40), name: text(s ? s.name(f.id, e.name) : e.name, 100) }; }), ...(note ? { note } : {}) };
  const { L, id } = found[0]!; const e = L.g.entities[id]!; const self0: GraphEntity = e;
  const rels = [...(L.adj.get(id) ?? [])].sort(edgeRank).slice(0, ENTITY_EDGES); const nbr = new Set<string>();
  for (const r of rels) for (const x of [r.src, r.dst]) if (x !== id) nbr.add(x);
  const nodes = [...nbr].map((x) => nodeOf(L, x, false)).filter((n): n is GraphNode => !!n);
  const perDoc = new Map<number, number>(); const passages: NonNullable<EntityResult['passages']> = []; const passageKeys: string[] = [];
  for (const k of L.g.mentions[id] ?? []) { const info = L.g.chunks[k]; if (!info) continue; perDoc.set(info[0], (perDoc.get(info[0]) ?? 0) + 1); if (passages.length < ENTITY_PASSAGES) { const d = docOf(L, info[0]); if (d) passages.push({ documentId: d.id, heading: text(info[3], 200), lines: `${info[1]}-${info[2]}` }); passageKeys.push(k); } }
  const documentCount = self0.nd ?? perDoc.size;
  const documents = [...perDoc.entries()].sort((a, b) => b[1] - a[1] || (L.g.documents[a[0]]!.rel < L.g.documents[b[0]]!.rel ? -1 : 1)).slice(0, ENTITY_DOCUMENTS).map(([di, n]) => docOf(L, di, n)).filter((d): d is RelatedDoc => !!d);
  const s = shield(L); const hide = !!s && s.hidden(id);
  if (s) passages.forEach((p, i) => { if (p.heading) p.heading = text(s.excerpt(p.heading, passageKeys[i], `graph:heading:${passageKeys[i]}`, true), 200); });
  return { entity: { id: s ? s.id(id) : id, kind: text(self0.kind, 40), name: text(s ? s.name(id, self0.name) : self0.name, 100), mentions: self0.n, ...(self0.aliases?.length && !hide ? { aliases: self0.aliases.map((a) => text(a, 100)) } : {}), library: L.c.id, documentCount }, nodes: s ? nodes.map((n) => ({ ...n, id: s.id(n.id), name: s.name(n.id, n.name) })) : nodes, edges: s ? s.edges(rels.map((r) => edgeOf(r, s))) : rels.map((r) => edgeOf(r)), documents, ...(documents.length < documentCount ? { documentsCut: { listed: documents.length, of: documentCount } } : {}), ...(passages.length ? { passages } : {}), ...(note ? { note } : {}) };
}

// ---- related to a document or a passage -------------------------------------------------------------------------------------------------------------------------------------------

/** What `related` was given: a document (`<library>:<path inside the library>`, or the path alone), optionally followed by `:<line>` or `:<first>-<last>` to name one passage. */
export function relatedOf(cfg: LibrarianConfig, store: string, env: NodeJS.ProcessEnv, target: string, only?: readonly string[], viewer?: Viewer): RelatedResult {
  const none: RelatedResult = { found: false, graph: { nodes: [], edges: [] }, related: [] }; const q = String(target ?? '').trim(); if (!q || q.length > 600) return none;
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => !only || only.includes(c.id)));
  const loaded: Array<{ L: Loaded; key: string }> = []; const notes: string[] = [];
  for (const { c, key } of libs) { const g = loadGraphFile(store, c.id); const n = stateNote(c, g, key); if (n) notes.push(n); if (g) loaded.push({ L: prepare(c, g), key }); }
  const note = notes.length ? notes.join(' ') : undefined;
  const attempts: Array<{ lib?: CorpusConfig; rest: string; lines?: [number, number] }> = [];
  const lib = libOfId(libs, q); const lineRx = /^(.*):(\d+)(?:-(\d+))?$/;
  for (const base of [{ lib, rest: lib ? q.slice(lib.id.length + 1) : q }, ...(lib ? [{ lib: undefined, rest: q }] : [])]) {
    const m = lineRx.exec(base.rest); if (m) attempts.push({ ...(base.lib ? { lib: base.lib } : {}), rest: m[1]!, lines: [Number(m[2]), Number(m[3] ?? m[2])] }); attempts.push({ ...(base.lib ? { lib: base.lib } : {}), rest: base.rest });
  }
  const many: Array<{ id: string; drivePath: string }> = [];
  for (const a of attempts) {
    for (const { L } of loaded) {
      if (a.lib && L.c.id !== a.lib.id) continue;
      const hits = documentsNamed(L, a.rest);
      if (hits.length > 1) { for (const i of hits) { const d = docOf(L, i); if (d && !many.some((x) => x.id === d.id)) many.push({ id: d.id, drivePath: d.drivePath ?? d.id }); } continue; }
      const at = hits[0]; if (at === undefined) continue;
      const keys = new Set<string>(); for (const [k, info] of Object.entries(L.g.chunks)) if (info[0] === at && (!a.lines || (info[1] <= a.lines[1] && info[2] >= a.lines[0]))) keys.add(k);
      const s = viewer ? shieldOf(L, store, viewer) : undefined; const seen = viewFor(L, keys, new Set([at]), s); const v = s ? shielded(seen, s) : seen; const d = docOf(L, at)!;
      return { found: true, target: { library: L.c.id, documentId: d.id, ...(a.lines ? { passage: `${a.lines[0]}-${a.lines[1]}` } : {}) }, graph: v.graph, related: v.related, ...(note ? { note } : {}) };
    }
  }
  if (many.length) return { ...none, matches: many.sort((x, y) => (x.id < y.id ? -1 : 1)).slice(0, 10), ...(note ? { note } : {}) };
  return { ...none, ...(note ? { note } : {}) };
}
