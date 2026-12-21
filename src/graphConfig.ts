// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The `graph` block of the configuration (top level, and per library over it): turns the optional entity graph on. Nothing in the graph code runs for a library that has no block. Package-level kill switch: LIBRARIAN_NO_GRAPH=1
 *  (the block is then reported as switched off and no graph is built, read or shown; a graph.json already on disk is left alone). The graph is made by RULES only: no model, no network. */
import crypto from 'node:crypto';
import type { CorpusConfig, GraphConfig, GraphPatternConfig, LibrarianConfig } from './config.js';
import { staticProblem } from './graphRegex.js';
import { GRAPH_RULES_VERSION } from './graphTypes.js';

export const DEFAULT_MAX_ENTITIES = 5000;
export const DEFAULT_MAX_MENTIONS = 50;
export const DEFAULT_MAX_RELATIONS = 20_000;
export const MAX_PATTERNS = 40;
const KIND_RE = /^[a-z][a-z0-9_-]{0,30}$/;
/** Kinds the rules themselves make: a configured pattern may not use `topic` (a heading). */
const RESERVED_KINDS = new Set(['topic']);

/** The built-in patterns: standards numbers, document numbers (letters, a hyphen, digits) and labelled part numbers. Linear (no nested repeats), case-sensitive. A pattern with a capture group names the thing by that group. */
export const STD_PREFIXES = 'ISO|IEC|ASTM|ASME|ANSI|DIN|EN|BS|IEEE|NFPA|SAE|API|AWS|OSHA|UL';
export const DEFAULT_PATTERNS: ReadonlyArray<{ kind: string; regex: string }> = [
  { kind: 'standard', regex: `\\b(?:${STD_PREFIXES})(?:/[A-Z]{2,5})?[ \\u00a0-][A-Z]?\\d{1,6}[A-Z]?(?:[-.]\\d{1,4})?(?:[-.]\\d{1,4})?(?::\\d{4})?(?![\\w-])` },
  { kind: 'part', regex: '\\b(?:P/N|PN|P\\.N\\.|Part(?:[ \\u00a0]+(?:No\\.?|Number|#))?)[ \\u00a0]*[:#]?[ \\u00a0]*([A-Z0-9][A-Z0-9-]{3,24}[A-Z0-9])(?![\\w-])' },
  { kind: 'document', regex: `\\b(?!(?:${STD_PREFIXES}|HTTP|UTF|COVID|RFC|ISBN)-)[A-Z]{2,5}-\\d{2,6}(?:-\\d{1,3})?(?![\\w-])` },
];

const GRAPH_KEYS = ['mode', 'patterns', 'kinds', 'maxEntities', 'maxMentions', 'maxRelations', 'defaultPatterns', 'topics'] as const;
const prim = (v: unknown): v is string | number | boolean => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
/** The known keys of a `graph` block. Scalars are kept as they are; `patterns` and `kinds` keep their entries (an entry that is not the right shape stays, so that `doctor` can name it: validation happens in `resolveGraph`). */
export function cleanGraphBlock(raw: unknown): GraphConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>; const out: Record<string, unknown> = {};
  for (const k of GRAPH_KEYS) {
    const v = o[k]; if (v === undefined) continue;
    if (k === 'patterns') { if (Array.isArray(v)) out[k] = v.slice(0, MAX_PATTERNS + 10).map((e) => (e && typeof e === 'object' && !Array.isArray(e) ? Object.fromEntries(Object.entries(e as Record<string, unknown>).filter(([, x]) => prim(x))) : e === null || prim(e) ? e : null)); else out[k] = null; }
    else if (k === 'kinds') { if (Array.isArray(v)) out[k] = v.slice(0, 100).map((e) => (prim(e) ? e : null)); else out[k] = null; }
    else if (prim(v)) out[k] = v;
  }
  return out as GraphConfig;
}
/** `over` laid on `base` key by key (a list is replaced, never joined). */
export function mergeGraphBlocks(base: GraphConfig | undefined, over: GraphConfig | undefined): GraphConfig | undefined { return base || over ? { ...base, ...over } : undefined; }

/** LIBRARIAN_NO_GRAPH=1 (also true, yes, on): no graph is built, read or shown. A package-level variable, not a harness lever. */
export function graphKilled(env: NodeJS.ProcessEnv = process.env): boolean { return ['1', 'true', 'yes', 'on'].includes(String(env['LIBRARIAN_NO_GRAPH'] ?? '').trim().toLowerCase()); }

export interface GraphPatternSpec { kind: string; source: string; flags: string; builtin: boolean }
export interface GraphSettings {
  mode: 'rules'; patterns: GraphPatternSpec[]; kinds?: string[]; maxEntities: number; maxMentions: number; maxRelations: number; topics: boolean; defaults: boolean;
  /** configured (not built-in) patterns that are in use */ custom: number;
  /** configured patterns that were refused, with the reason (the graph is made with the others) */ problems: string[];
  /** a key of these settings and of the rules version: a change makes the stored graph out of date */ key: string;
}
/** none = no `graph` block applies to this library; off = a block exists but is not used (`killed` = the package kill switch); invalid = the block cannot be used (reason); on = the graph is made and shown. */
export type ResolvedGraph = { kind: 'none' } | { kind: 'off'; reason: string; killed?: true } | { kind: 'invalid'; reason: string } | { kind: 'on'; s: GraphSettings };

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
/** The block that applies to one library: the library's own over the top-level one; `false` on the library = none. Undefined when none applies. */
export function graphBlockOf(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'graph'>): GraphConfig | undefined {
  if (c.graph === false) return undefined;
  return mergeGraphBlocks(cfg.graph, typeof c.graph === 'object' ? c.graph : undefined);
}
/** Is a `graph` block configured for at least one of these libraries (whether or not it is switched off)? */
export const hasGraphBlock = (cfg: LibrarianConfig, corpora: readonly CorpusConfig[] = cfg.corpora): boolean => corpora.some((c) => graphBlockOf(cfg, c) !== undefined);

export function resolveGraph(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'graph'>, env: NodeJS.ProcessEnv = process.env): ResolvedGraph {
  const b = graphBlockOf(cfg, c);
  if (!b) return { kind: 'none' };
  if (graphKilled(env)) return { kind: 'off', reason: 'switched off with LIBRARIAN_NO_GRAPH=1', killed: true };
  const bad = (reason: string): ResolvedGraph => ({ kind: 'invalid', reason });
  if (b.mode !== undefined && b.mode !== 'rules') return bad('mode must be "rules" (the only mode this version has: the graph is made by rules, with no model)');
  if (b.maxEntities !== undefined && !isInt(b.maxEntities, 10, 100_000)) return bad('maxEntities must be a whole number between 10 and 100000');
  if (b.maxMentions !== undefined && !isInt(b.maxMentions, 1, 1000)) return bad('maxMentions must be a whole number between 1 and 1000');
  if (b.maxRelations !== undefined && !isInt(b.maxRelations, 10, 200_000)) return bad('maxRelations must be a whole number between 10 and 200000');
  if (b.defaultPatterns !== undefined && typeof b.defaultPatterns !== 'boolean') return bad('defaultPatterns must be true or false');
  if (b.topics !== undefined && typeof b.topics !== 'boolean') return bad('topics must be true or false');
  if (b.patterns !== undefined && !Array.isArray(b.patterns)) return bad('patterns must be a list of { "kind", "regex" } entries');
  if (b.kinds !== undefined && (!Array.isArray(b.kinds) || b.kinds.some((k) => typeof k !== 'string' || !KIND_RE.test(k)))) return bad('kinds must be a list of kind names (lower case letters, digits, - and _)');
  if ((b.patterns?.length ?? 0) > MAX_PATTERNS) return bad(`patterns may hold at most ${MAX_PATTERNS} entries`);
  const defaults = b.defaultPatterns !== false; const problems: string[] = []; const specs: GraphPatternSpec[] = [];
  (b.patterns ?? []).forEach((p: GraphPatternConfig | null | string | number | boolean, i: number) => {
    const at = `pattern ${i + 1}`;
    if (!p || typeof p !== 'object') { problems.push(`${at}: must be an object with a "kind" and a "regex"`); return; }
    if (typeof p.kind !== 'string' || !KIND_RE.test(p.kind)) { problems.push(`${at}: kind must be a name of lower case letters, digits, - and _ (at most 31 characters)`); return; }
    if (RESERVED_KINDS.has(p.kind)) { problems.push(`${at}: the kind "${p.kind}" is made by the rules from headings; pick another name`); return; }
    if (typeof p.regex !== 'string') { problems.push(`${at}: regex must be a text`); return; }
    const flags = p.flags === undefined ? '' : p.flags; if (typeof flags !== 'string') { problems.push(`${at}: flags must be a text`); return; }
    const why = staticProblem(p.regex, flags); if (why) { problems.push(`${at} (${p.kind}): ${why}`); return; }
    specs.push({ kind: p.kind, source: p.regex, flags, builtin: false });
  });
  const patterns: GraphPatternSpec[] = [...specs, ...(defaults ? DEFAULT_PATTERNS.map((d): GraphPatternSpec => ({ kind: d.kind, source: d.regex, flags: '', builtin: true })) : [])];
  const kinds = b.kinds ? [...new Set(b.kinds)].sort() : undefined;
  const maxEntities = b.maxEntities ?? DEFAULT_MAX_ENTITIES; const maxMentions = b.maxMentions ?? DEFAULT_MAX_MENTIONS; const maxRelations = b.maxRelations ?? DEFAULT_MAX_RELATIONS; const topics = b.topics !== false;
  const key = crypto.createHash('sha1').update(JSON.stringify({ r: GRAPH_RULES_VERSION, p: patterns.map((x) => [x.kind, x.source, x.flags]), kinds: kinds ?? null, maxEntities, maxMentions, maxRelations, topics })).digest('hex');
  return { kind: 'on', s: { mode: 'rules', patterns, ...(kinds ? { kinds } : {}), maxEntities, maxMentions, maxRelations, topics, defaults, custom: specs.length, problems, key } };
}
