// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What `status` and `doctor` say about the graph of a library, only for a library that has a `graph` block (the report of one without it is exactly what it was). Nothing is built here: the stored `graph.json` is read,
 *  and `doctor` also compares it with the passages the library holds now (it indexes anyway), to say that `index` is due. */
import type { Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { citedNumbersOf, docSignature, formatDocumentCounts, formatMentionsCut, groupByDocument, inputKeyOf } from './graphBuild.js';
import { resolveGraph } from './graphConfig.js';
import { graphPath, loadGraphFile } from './graphStore.js';
import fs from 'node:fs';
import { oneLine } from './graphRules.js';
import { GRAPH_RULES_VERSION, type EntityResult, type GraphEdge, type GraphReport, type GraphView, type RelatedDoc, type RelatedResult } from './graphTypes.js';

const n = (x: number): string => x.toLocaleString('en-US');

/** undefined = no `graph` block applies to the library. `chunks` (doctor): the library's passages now, to see whether the graph is out of date. */
export function graphReport(cfg: LibrarianConfig, c: CorpusConfig, store: string, env: NodeJS.ProcessEnv = process.env, chunks?: Chunk[]): GraphReport | undefined {
  const r = resolveGraph(cfg, c, env);
  if (r.kind === 'none') return undefined;
  if (r.kind === 'off') return { state: 'off', mode: 'rules', reason: r.reason, patterns: 0 };
  if (r.kind === 'invalid') return { state: 'invalid', mode: 'rules', reason: r.reason, patterns: 0 };
  const s = r.s; const g = loadGraphFile(store, c.id); const base = { mode: 'rules' as const, patterns: s.custom, ...(s.problems.length ? { problems: s.problems } : {}) };
  if (!g) return { state: 'absent', ...base, reason: `no graph made yet: run nexus-librarian index ${c.id}` };
  const stale = g.rulesVersion !== GRAPH_RULES_VERSION || g.settingsKey !== s.key;
  const probs = [...(base.problems ?? []), ...(g.problems ?? []).filter((p) => !(base.problems ?? []).includes(p))];
  let outOfDate: boolean | undefined;
  if (chunks && !stale) { try { const docs = groupByDocument(c, store, chunks).map((d) => ({ rel: d.rel, sig: docSignature(d.chunks) })); outOfDate = inputKeyOf(s.key, docs) !== g.inputKey; } catch { /* unreadable: no statement */ } }
  return {
    state: stale ? 'stale' : 'built', ...base, ...(stale ? { reason: g.rulesVersion !== GRAPH_RULES_VERSION ? 'made by other rules: run index to make it again' : 'made with other settings: run index to make it again' } : {}),
    entities: g.counts.entities, relations: g.counts.relations, documents: g.counts.documents, citedNumbers: citedNumbersOf(g), mentions: g.counts.mentions, builtAt: new Date(g.builtAt).toISOString(), rulesVersion: g.rulesVersion, truncated: g.truncated, ...(g.dropped ? { dropped: g.dropped } : {}), ...(g.mentionsCut ? { mentionsCut: g.mentionsCut } : {}),
    ...(outOfDate !== undefined ? { outOfDate } : {}), ...(probs.length ? { problems: probs } : {}),
  };
}

/** The path of a `graph.json` that is on disk for a library to which NO `graph` block applies any more (the block was removed): it is not used, and `status` says so. undefined for a library with a block, and for one with no such file (then nothing is said and nothing is read). */
export function leftoverGraph(cfg: LibrarianConfig, c: CorpusConfig, store: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (resolveGraph(cfg, c, env).kind !== 'none') return undefined;
  const file = graphPath(store, c.id); try { return fs.statSync(file).isFile() ? file : undefined; } catch { return undefined; }
}
export const formatLeftoverGraph = (file: string): string => `a graph from an earlier configuration is on disk and is not used; delete ${file} or configure a graph block`;

/** The lines `status` and `doctor` print for one library's graph. */
export function formatGraphReport(id: string, g: GraphReport, indent = ''): string[] {
  const head = `${indent}entity graph (rules)`;
  if (g.state === 'off') return [`${head} off: ${g.reason ?? 'not used'}`];
  if (g.state === 'invalid') return [`${head} invalid: ${g.reason ?? 'the block cannot be used'}. No graph is made or shown until it is fixed.`];
  const lines: string[] = [];
  if (g.state === 'absent') lines.push(`${head} absent: ${g.reason ?? `run nexus-librarian index ${id}`}`);
  else {
    const cut = g.truncated ? `; TRUNCATED${g.dropped?.entities ? ` (entities ${n(g.dropped.entities.kept)} of ${n(g.dropped.entities.total)})` : ''}${g.dropped?.relations ? ` (relations ${n(g.dropped.relations.kept)} of ${n(g.dropped.relations.total)})` : ''}` : '; not truncated';
    lines.push(`${head} ${g.state}: ${n(g.entities ?? 0)} entities, ${n(g.relations ?? 0)} relations; ${formatDocumentCounts(g.documents ?? 0, g.citedNumbers)} (rules v${g.rulesVersion}, made ${g.builtAt}${cut})${g.state === 'stale' ? `; ${g.reason}` : ''}${g.outOfDate ? `; the passages changed since: run nexus-librarian index ${id}` : ''}`);
  }
  if (g.mentionsCut) lines.push(`${indent}  ${formatMentionsCut(g.mentionsCut)}`);
  for (const p of g.problems ?? []) lines.push(`${indent}  graph pattern: ${p}`);
  return lines;
}

/** The two lines (plus a note) a text result shows under its passages: the things named in them and the documents that share them. */
export function formatGraphView(v: GraphView, indent = ''): string[] {
  const hit = v.graph.nodes.filter((x) => x.hit && x.kind !== 'topic').slice(0, 10);
  const lines = [`${indent}Entities in these passages: ${hit.length ? hit.map((x) => `${oneLine(x.kind, 30)} ${oneLine(x.name, 60)}`).join('; ') : '(none)'}.`];
  if (v.related.length) lines.push(`${indent}Related documents: ${v.related.map((d) => `${oneLine(d.drivePath ?? d.title, 80)}${d.shared ? ` (${d.shared} in common)` : ''}`).join('; ')}.`);
  if (v.note) lines.push(`${indent}${oneLine(v.note, 300)}`);
  return lines;
}

/** The edges of one entity grouped by the neighbour at their other end: a neighbour joined by an edge in each direction (or by several kinds of edge) is ONE item with its kinds and the total weight. */
function neighbours(self: string, edges: readonly GraphEdge[]): Array<{ id: string; kinds: string[]; total: number }> {
  const by = new Map<string, { id: string; kinds: string[]; total: number }>();
  for (const x of edges) { const id = x.src === self ? x.dst : x.src; const b = by.get(id) ?? { id, kinds: [], total: 0 }; by.set(id, b); if (!b.kinds.includes(x.kind)) b.kinds.push(x.kind); b.total += x.weight && x.weight > 0 ? x.weight : 1; }
  return [...by.values()];
}
/** A document as a line of text: its path, and the copies merged into it. */
const docLabel = (d: RelatedDoc, max = 100): string => `${oneLine(d.drivePath ?? d.title, max)}${d.copies?.length ? ` (also ${d.copies.slice(0, 3).map((c) => oneLine(c, 60)).join(', ')})` : ''}`;
/** `nexus-librarian entity` as text. */
export function formatEntityResult(ref: string, r: EntityResult): string {
  const q = oneLine(ref, 100);
  if (r.matches?.length) return [`Several things match "${q}": give the id of one.`, ...r.matches.map((m) => `  ${oneLine(m.kind, 30)}  ${oneLine(m.name, 100)}  (${oneLine(m.id, 200)})`), ...(r.note ? [oneLine(r.note, 300)] : [])].join('\n');
  const e = r.entity;
  if (r.withheld) return oneLine(r.note ?? '', 300);
  if (!e) return [`No entity "${q}" in the libraries searched.`, ...(r.note ? [oneLine(r.note, 300)] : [])].join('\n');
  const nameOf = new Map(r.nodes.map((x) => [x.id, `${oneLine(x.kind, 30)} ${oneLine(x.name, 80)}`]));
  const lines = [`${oneLine(e.kind, 30)}  ${oneLine(e.name, 100)}  (${oneLine(e.id, 200)})`];
  if (e.aliases?.length) lines.push(`  also written: ${e.aliases.map((a) => oneLine(a, 80)).join(', ')}`);
  const total = e.documentCount ?? r.documents.length;
  lines.push(`  named in ${e.mentions ?? 0} ${e.mentions === 1 ? 'passage' : 'passages'}${total ? ` of ${n(total)} ${total === 1 ? 'document' : 'documents'}` : ''}`);
  if (r.edges.length) lines.push(`  connected to: ${neighbours(e.id, r.edges).slice(0, 12).map((x) => `${nameOf.get(x.id) ?? '?'} (${x.kinds.length === 1 ? `${oneLine(x.kinds[0]!, 30)}${x.total > 1 ? `, ${x.total}` : ''}` : `${x.kinds.map((k) => oneLine(k, 30)).join(', ')}; ${x.total} in all`})`).join('; ')}`);
  if (r.documents.length) { const shown = Math.min(10, r.documents.length); lines.push(`  documents${shown < total ? ` (first ${shown} of ${n(total)})` : ''}: ${r.documents.slice(0, shown).map((d) => `${docLabel(d)}${d.shared ? ` (${d.shared})` : ''}`).join('; ')}`); }
  for (const p of (r.passages ?? []).slice(0, 8)) lines.push(`  passage: ${oneLine(p.documentId, 160)}${p.heading ? ` › ${oneLine(p.heading, 100)}` : ''}  (lines ${oneLine(p.lines, 20)})`);
  if (r.note) lines.push(oneLine(r.note, 300));
  return lines.join('\n');
}
/** `nexus-librarian related` as text. */
export function formatRelatedResult(ref: string, r: RelatedResult): string {
  const q = oneLine(ref, 100);
  if (r.matches?.length) return [`Several documents match "${q}": give the path of one.`, ...r.matches.map((m) => `  ${oneLine(m.id, 200)}`), ...(r.note ? [oneLine(r.note, 300)] : [])].join('\n');
  if (!r.found) return [`No document or passage "${q}" in a graph of the libraries searched.`, ...(r.note ? [oneLine(r.note, 300)] : [])].join('\n');
  const t = r.target!; const lines = [`Related to ${oneLine(t.documentId, 200)}${t.passage ? `, lines ${oneLine(t.passage, 20)}` : ''}`];
  lines.push(...formatGraphView({ graph: r.graph, related: r.related, ...(r.note ? { note: r.note } : {}) }, '  '));
  return lines.join('\n');
}
