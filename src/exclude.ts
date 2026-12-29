// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `exclude` (0.15.1): documents a caller leaves out of ONE search or answer. A document is named as the results name it: its path inside the library (`rel` / `docKey`), or `<library id>:<path>` (the form of `related`); a bare
 *  path names that path in every library the call reads. The passages of a named document are taken out of the list the search works on BEFORE anything is ranked, so the call behaves as if the file were not there.
 *  A name is KNOWN only if the reader of this call is shown at least one passage of that file (`maskPassage`, the rule that decides every hit). Every other name (no such file, a file withheld from this reader, a file with no
 *  passage: a scan, an unreadable or empty file, one not read yet) is treated alike, as a name that matches nothing: not left out, listed in `unknown`. So nothing about the result tells that such a file exists. The listing of
 *  `documents()` is no such rule: it masks values and withholds no row. */
import path from 'node:path';
import { ABOVE, aboveOf } from './carry.js';
import { storeRoot, type CorpusConfig, type LibrarianConfig } from './config.js';
import { isExtractExt } from './extractFormats.js';
import type { Chunk } from './chunk.js';
import type { GraphFile, GraphRelation } from './graphTypes.js';
import { resolveMetadata } from './metaConfig.js';
import { metaView } from './metaStore.js';
import { pdfCopyDir } from './pdfCopyStore.js';
import { hiddenLibraries, hitContext, maskPassage, type Guarding, type Reader } from './redaction.js';
import { Tally } from './redact/index.js';
import { buildIndex, indexPath, listFiles, readIndexFile } from './store.js';
import { chunkKeys } from './vectors.js';
import { WHOLE } from './wholeDocument.js';

export const MAX_EXCLUDE = 500;
/** Why a value cannot be used as `exclude`, or undefined. (Absent and an empty list are fine: nothing is left out.) */
export function excludeProblem(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || x === '')) return 'exclude must be an array of document paths (non-empty strings).';
  return v.length > MAX_EXCLUDE ? `exclude may hold at most ${MAX_EXCLUDE} names.` : undefined;
}
/** The one line a text result says about names that matched nothing. */
export const unknownLine = (unknown: readonly string[]): string => `Excluded names that match no file: ${unknown.join(', ')}.`;

export interface Exclusion {
  /** the files of this library left out of the call (absolute paths of the ORIGINAL files) */ dropped(corpus: CorpusConfig): ReadonlySet<string>;
  /** the names that matched no file of the libraries searched that the reader is shown a passage of, each once, in the order given */ unknown: string[];
}

const origOf = (c: Chunk): string => c.loc?.src ?? c.file;
const relIn = (roots: readonly string[], f: string): string => { for (const r of roots) { const x = path.relative(r, f); if (!x.startsWith('..')) return x; } return f; };   // (as `relTo` of retrieve.ts)

/** The exclusion of one call. `searched` = the libraries the call reads (what `unknown` is judged against); `reader` = who gets the result (absent = the calling program, which is shown everything). */
export function resolveExclusion(cfg: LibrarianConfig, env: NodeJS.ProcessEnv, names: readonly string[] | undefined, searched: readonly CorpusConfig[], reader: Reader | undefined, g: Guarding): Exclusion | undefined {
  if (!names?.length) return undefined;
  const store = storeRoot(cfg, env); const wanted = new Set(names); const found = new Set<string>(); const memo = new Map<string, ReadonlySet<string>>();
  /** the files of which the reader is shown at least one passage (no reader = the calling program, which is shown every passage there is) */
  const shownOf = (c: CorpusConfig, files: readonly string[]): string[] => {
    if (reader && hiddenLibraries(cfg, reader).has(c.id)) return [];
    const chunks = buildIndex(c, store).chunks; const mine = new Map<string, Chunk[]>(files.map((f) => [f, []]));
    for (const ch of chunks) mine.get(origOf(ch))?.push(ch);
    if (!reader) return files.filter((f) => mine.get(f)!.length > 0);
    const docs = resolveMetadata(cfg, c) ? metaView(store, c.id)?.docs : undefined; const probe: Guarding = { get policy() { return g.policy; }, tally: new Tally() };
    return files.filter((f) => {
      const all = mine.get(f)!; const rel = relIn(c.paths, f); const meta = docs?.get(f);
      return all.some((ch) => {
        const above = aboveOf(chunks, ch);
        const context = hitContext({ corpus: c.id, rel, heading: ch.heading, ...(ch.loc ? { loc: ch.loc } : {}), ...(meta ? { meta } : {}), ...(above === undefined ? {} : { [ABOVE]: above }), [WHOLE]: { chunks, chunk: ch } }, c);
        return !maskPassage(probe, reader, { heading: ch.heading, text: ch.text }, context, `exclude:${rel}:${ch.start}`).blocked;
      });
    });
  };
  const dropped = (c: CorpusConfig): ReadonlySet<string> => {
    let got = memo.get(c.id); if (got) return got;
    const copies = pdfCopyDir(store, c.id) + path.sep; const hit = new Map<string, string[]>();
    for (const f of listFiles(c)) {
      if (f.startsWith(copies)) continue;
      const rel = relIn(c.paths, f); const as = [rel, `${c.id}:${rel}`].filter((n) => wanted.has(n)); if (as.length) hit.set(f, as);
    }
    got = new Set(hit.size ? shownOf(c, [...hit.keys()]) : []); memo.set(c.id, got);
    return got;
  };
  for (const c of searched) for (const f of dropped(c)) { const rel = relIn(c.paths, f); found.add(rel); found.add(`${c.id}:${rel}`); }
  return { dropped, unknown: [...wanted].filter((n) => !found.has(n)) };
}

const kept = new WeakMap<Chunk[], Map<string, Chunk[]>>();
/** The passages without those of the files left out. The same list in = the same list out (the BM25 and vector memos are keyed by the list); nothing to leave out = `chunks` itself. */
export function without(chunks: Chunk[], drop: ReadonlySet<string> | undefined): Chunk[] {
  if (!drop?.size) return chunks;
  const key = [...drop].sort().join('\0'); const per = kept.get(chunks) ?? kept.set(chunks, new Map()).get(chunks)!; const got = per.get(key); if (got) return got;
  const rest = chunks.filter((c) => !drop.has(origOf(c))); const out = rest.length === chunks.length ? chunks : rest;
  if (per.size >= 8) per.delete(per.keys().next().value!);
  per.set(key, out); return out;
}
/** Every file a semantic engine could answer with for the files left out: the originals and the text copies their passages were cut from. */
export const goneFiles = (chunks: readonly Chunk[], drop: ReadonlySet<string> | undefined): ReadonlySet<string> =>
  new Set(drop?.size ? [...drop, ...chunks.filter((c) => drop.has(origOf(c))).map((c) => c.file)] : []);

/** How many document files waiting for `refresh` there are once the files left out are not counted. */
export function pendingWithout(cfg: LibrarianConfig, env: NodeJS.ProcessEnv, corpus: CorpusConfig, counts: { pending: number; total: number }, drop: ReadonlySet<string> | undefined, isCurrent: (file: string, entry: { mtimeMs: number; size: number }) => boolean): { pending: number; total: number } {
  if (!drop?.size || !counts.total) return counts;
  const entries = readIndexFile(indexPath(storeRoot(cfg, env), corpus.id))?.files ?? {}; let { pending, total } = counts;
  for (const f of drop) { if (!isExtractExt(path.extname(f))) continue; total--; const e = entries[f]; if (!e || !isCurrent(f, e)) pending--; }
  return { pending, total };
}

/** The graph of a library as if the files left out had not been read: their mentions, passages, relations and documents are gone. A document with copies keeps the copies that were not named. */
export function graphWithout(g: GraphFile, corpus: CorpusConfig, store: string, chunks: Chunk[], drop: ReadonlySet<string> | undefined): GraphFile {
  if (!drop?.size) return g;
  const rels = new Set([...drop].map((f) => relIn(corpus.paths, f))); const keys = chunkKeys(corpus, store, chunks);
  const gone = new Set(chunks.flatMap((c, i) => (drop.has(origOf(c)) ? [keys[i]!] : []))); chunks.forEach((c, i) => { if (!drop.has(origOf(c))) gone.delete(keys[i]!); });
  const goneDocs = new Set<number>();
  const documents = g.documents.map((d, i) => {
    const all = [d.rel, ...(d.copies ?? [])]; const left = all.filter((r) => !rels.has(r));
    if (left.length === all.length) return d;
    const [first, ...others] = left; if (first === undefined) { goneDocs.add(i); return { rel: '', title: '', ext: '' }; }
    const { copies: _c, ...rest } = d; void _c; return { ...rest, rel: first, ext: path.extname(first).slice(1).toLowerCase(), ...(others.length ? { copies: others } : {}) };
  });
  const entities: GraphFile['entities'] = {}; const mentions: GraphFile['mentions'] = {};
  for (const [id, e] of Object.entries(g.entities)) {
    const before = g.mentions[id] ?? []; const left = before.filter((k) => !gone.has(k)); const own = e.doc !== undefined && !goneDocs.has(e.doc);
    if (!left.length && !own && (before.length || e.doc !== undefined)) continue;
    const { doc: _d, ...rest } = e; void _d; entities[id] = { ...rest, n: Math.max(left.length, e.n - (before.length - left.length)), ...(own ? { doc: e.doc! } : {}) };
    if (left.length) mentions[id] = left;
  }
  const relations: GraphRelation[] = g.relations.flatMap((r) => {
    if (!entities[r.src] || !entities[r.dst]) return [];
    // (the weight counts passages: those left out that named both ends no longer count)
    const to = new Set(g.mentions[r.dst] ?? []); const lost = r.kind === 'part_of' ? 0 : (g.mentions[r.src] ?? []).filter((k) => to.has(k) && gone.has(k)).length;
    const now = lost ? { ...r, weight: Math.max(1, r.weight - lost) } : r;
    if (!r.chunkKey || !gone.has(r.chunkKey)) return [now];
    const other = new Set(mentions[r.dst] ?? []); if (!(mentions[r.src] ?? []).some((k) => other.has(k))) return [];   // (said only in a passage that is left out)
    const { chunkKey: _k, evidence: _e, ...rest } = now; void _k; void _e; return [rest];
  });
  return { ...g, documents, entities, mentions, chunks: Object.fromEntries(Object.entries(g.chunks).filter(([k]) => !gone.has(k))), relations };
}
