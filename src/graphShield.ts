// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** What the entity graph may show to one reader. An entity's id is DERIVED from text (a heading path, a file name, a name), so it can repeat what the name's mask hides: an entity whose name, or whose own passages, hold
 *  something masked or withheld for this reader gets an opaque id (`<library>:entity-<keyed hash>`), its name is masked or `[WITHHELD]`, and no lookup of the opaque id answers with more than that. Nothing stored changes. */
import { createHmac, randomBytes } from 'node:crypto';
import type { Chunk } from './chunk.js';
import type { CorpusConfig } from './config.js';
import { oneLine } from './graphRules.js';
import type { GraphEdge, GraphFile, GraphRelation } from './graphTypes.js';
import { metaView } from './metaStore.js';
import { beside, forReader, maskedSpans, passageContext, type Viewer } from './redaction.js';
import { relTo } from './retrieve.js';
import { indexPath, readIndexFile } from './store.js';
import { chunkKeys } from './vectors.js';
import { aboveOf } from './carry.js';
import { withinOf } from './wholeDocument.js';

/** The form of an opaque id; a stored id has three parts (`<library>:<kind>:<name>`). */
export const OPAQUE_ID = /^(?:[^:]+:)?entity-[0-9a-f]{12}$/;
export const WITHHELD_ENTITY = 'This entity is withheld from this reader: its name holds something that is masked here, so neither its id nor what it names is shown.';
let key: Buffer | undefined;   // made anew in every process: a short code cannot be found from its hash
/** What is masked in a passage, kept for the life of the process: each passage is guarded ONCE for a reader, whatever the number of graphs, lines and names that ask. The map is the policy's own (a changed policy file is
 *  another object, so nothing stale is read), and the key holds the passage's content key, the library and the reader. */
const passageSpans = new WeakMap<object, Map<string, ReturnType<typeof maskedSpans>>>();
const PASSAGES_KEPT = 20_000;
const squash = (s: string): string => s.toLowerCase().replace(/[\s\u00a0_-]+/g, '');

export interface ShieldedGraph { c: CorpusConfig; g: GraphFile; adj: Map<string, GraphRelation[]> }
export interface Shield {
  hidden(id: string): boolean;
  id(id: string): string;
  name(id: string, name: string): string;
  /** An excerpt of source text (an edge's evidence line, a passage's heading) as this reader may see it: guarded as part of the passage it was cut from, never on its own. */
  excerpt(piece: string, passageKey: string | undefined, source: string, heading?: boolean): string;
  edges(edges: GraphEdge[]): GraphEdge[];
}

/** `known`: the library's passages when the caller has built them (else they are read from the stored index). */
export function shieldOf(L: ShieldedGraph, store: string, viewer: Viewer, known?: Chunk[]): Shield {
  const { g: guarding, reader } = viewer; /** 0 = shown; 1 = its own name may not be shown; 2 = only its id may not (a heading above it is in it) */ const memo = new Map<string, 0 | 1 | 2>(); const values = new Map<string, string[]>();
  let passages: Map<string, Chunk> | undefined; let inOrder: Chunk[] = [];
  const all = (): Map<string, Chunk> => {
    if (!passages) {
      const chunks = known ?? Object.values(readIndexFile(indexPath(store, L.c.id))?.files ?? {}).flatMap((e) => e.chunks ?? []);
      inOrder = chunks; const keys = chunkKeys(L.c, store, chunks); passages = new Map(chunks.map((c, i) => [keys[i]!, c]));
    }
    return passages;
  };
  let meta: ReturnType<typeof metaView> | undefined;
  /** what is known about a passage: what `hitContext` knows of one that a search returns */
  const contexts = new Map<Chunk, ReturnType<typeof contextOf>>();
  const context = (p?: Chunk) => { if (!p) return { library: L.c.id }; let c = contexts.get(p); if (!c) contexts.set(p, (c = contextOf(p))); return c; };
  const contextOf = (p: Chunk) => {
    const file = p.loc?.src ?? p.file; const m = (meta === undefined ? (meta = metaView(store, L.c.id)) : meta)?.docs.get(file);
    all(); const above = aboveOf(inOrder, p); const within = withinOf(inOrder, p);
    return passageContext({ library: L.c.id, path: relTo(L.c.paths, file), heading: p.heading, ...(p.loc?.headingPath ? { headingPath: p.loc.headingPath } : {}), ...(m?.department ? { department: m.department } : {}), ...(m?.class ? { documentClass: m.class } : {}), ...(above !== undefined ? { above } : {}), ...(within ? { within } : {}) });
  };
  type Spans = ReturnType<typeof maskedSpans>;
  let keyOfPassage: Map<Chunk, string> | undefined;
  /** what is masked for this reader in one passage, found with the whole passage in view (its table's header row, its lead-in, its headings); `head` = in its heading */
  const spansOf = (p: Chunk, head = false): Spans => {
    keyOfPassage ??= new Map([...all()].map(([k, c]) => [c, k]));
    let mine = passageSpans.get(guarding.policy); if (!mine) passageSpans.set(guarding.policy, (mine = new Map()));
    const c = context(p); const id = JSON.stringify([keyOfPassage.get(p), head, reader.point, reader.role ?? '', c]);
    let v = mine.get(id); if (!v) { if (mine.size >= PASSAGES_KEPT) mine.clear(); mine.set(id, (v = maskedSpans(guarding, reader, head ? p.heading : p.text, head ? beside(c) : c))); }
    return v;
  };
  const valuesOf = (k: string): string[] => {
    let v = values.get(k); if (v) return v;
    const p = all().get(k);
    v = p ? [...spansOf(p, true), ...spansOf(p)].map((x) => squash(x.value)).filter((x) => x.length >= 3) : [];
    values.set(k, v); return v;
  };
  /** The lines of a passage that an excerpt was cut from (the graph keeps a line cut to 140 characters, white space folded). */
  const linesIn = (p: Chunk, piece: string): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let at = 0; at <= p.text.length;) {
      const nl = p.text.indexOf('\n', at); const end = nl < 0 ? p.text.length : nl;
      if (oneLine(p.text.slice(at, end), 140) === piece) out.push([at, end]);
      at = end + 1;
    }
    return out;
  };
  /** Text [from, to) of a passage with its masked spans replaced, and any other place in it where one of the passage's masked values stands. */
  const masked = (text: string, from: number, to: number, spans: Spans): { text: string; used: Spans } => {
    const used: Spans = []; let out = ''; let at = from;
    for (const x of [...spans].sort((a, b) => a.start - b.start || b.end - a.end)) {
      if (x.end <= at || x.start >= to) continue;
      if (x.start >= at) { out += text.slice(at, x.start) + `[${x.class.toUpperCase()}:${x.kind}]`; used.push(x); }
      at = Math.min(x.end, to);
    }
    out += text.slice(at, to);
    for (const x of spans) if (x.value.length >= 3 && out.includes(x.value)) { out = out.split(x.value).join(`[${x.class.toUpperCase()}:${x.kind}]`); used.push(x); }
    return { text: out, used };
  };
  const excerpt = (piece: string, passageKey: string | undefined, source: string, inHeading = false): string => {
    let p = passageKey === undefined ? undefined : all().get(passageKey); let lines = p && !inHeading ? linesIn(p, piece) : [];
    if (!inHeading && !lines.length) for (const q of all().values()) { const found = linesIn(q, piece); if (found.length) { p = q; lines = found; break; } }
    // the stored passages no longer hold it (a graph older than its documents): nothing says what the line stood under, so nobody gets it, a person neither
    if (!p || (!inHeading && !lines.length)) return '[WITHHELD]';
    const spans = spansOf(p); if (spans.some((x) => x.kind === 'withheld')) return '[WITHHELD]';
    let best: { text: string; used: Spans } | undefined;
    if (inHeading) {
      const own = masked(piece, 0, piece.length, [...maskedSpans(guarding, reader, piece, beside(context(p))), ...spans.map((x) => ({ ...x, start: -1, end: -1 }))]);
      best = own.used.length ? own : undefined;
    } else for (const [a, b] of lines) { const m = masked(p.text, a, b, spans); if (m.used.length && (!best || m.used.length > best.used.length)) best = m; }
    if (!best) return piece;
    const counts: Record<string, Record<string, number>> = {}; for (const x of best.used) { const k = (counts[x.class] ??= {}); k[x.kind] = (k[x.kind] ?? 0) + 1; }
    guarding.tally.add(source, { masked: counts, blocked: 0 });
    return oneLine(best.text, 160);
  };
  const hidden = (id: string, depth = 0): 0 | 1 | 2 => {
    const known = memo.get(id); if (known !== undefined) return known;
    memo.set(id, 0);   // (a cycle ends here)
    const e = L.g.entities[id]; if (!e) return 0;
    const names = [e.name, ...(e.aliases ?? [])];
    let h: 0 | 1 | 2 = names.some((n) => maskedSpans(guarding, reader, n, context()).length > 0) ? 1 : 0;
    if (!h) {
      const mine = names.map(squash).filter((n) => n.length >= 3);
      outer: for (const k of L.g.mentions[id] ?? []) for (const v of valuesOf(k)) {
        if (mine.some((n) => n.includes(v) || (n.length >= 5 && v.includes(n) && (/\d/.test(n) || n.length * 2 >= v.length)))) { h = 1; break outer; }
      }
    }
    // a heading's id holds the headings above it
    if (!h && e.kind === 'topic' && depth < 12 && (L.adj.get(id) ?? []).some((r) => r.kind === 'part_of' && r.src === id && hidden(r.dst, depth + 1) > 0)) h = 2;
    memo.set(id, h); return h;
  };
  const opaque = (id: string): string => `${L.c.id}:entity-${createHmac('sha256', (key ??= randomBytes(32))).update(id).digest('hex').slice(0, 12)}`;
  return {
    hidden: (id) => hidden(id) > 0,
    excerpt,
    id: (id) => (hidden(id) ? opaque(id) : id),
    name: (id, name) => {
      if (hidden(id) !== 1) return name;
      const shown = forReader(guarding, reader, name, context(), `graph:${id}`);
      if (shown !== null && shown !== name) return shown;
      guarding.tally.add(`graph:${id}`, { masked: { secret: { 'entity-name': 1 } }, blocked: 0 });
      return '[WITHHELD]';
    },
    edges: (edges) => edges.map((x) => {
      const a = hidden(x.src) > 0; const b = hidden(x.dst) > 0; if (!a && !b) return x;
      const { evidence: _e, ...rest } = x; void _e;
      return { ...rest, src: a ? opaque(x.src) : x.src, dst: b ? opaque(x.dst) : x.dst };
    }),
  };
}
