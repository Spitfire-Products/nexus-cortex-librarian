// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** WHAT STOOD ABOVE A PASSAGE. The splitter cuts a long section at paragraph breaks (chunk.ts), so a list can be parted from its "Passwords:" line and rows from their table's header. The redaction rules must not judge such
 *  a passage on its own: this reads the passages before it in the same file, back to the nearest heading, and gives the lead-in (while the block it introduces is still open, by the rules' own `endsBlock`), the shape of that
 *  block, whether a label's reach goes on beyond its block, and the table header it was cut from. It works on the stored passages (no re-index: a library indexed by an earlier version is covered), once per passage per process, and only for a passage that does not begin with
 *  a heading or a lead-in of its own. The heading path is in the passage's context already. */
import type { Chunk } from './chunk.js';
import { aboveOf as releasedAboveOf } from './releasedCarry.js';
import { AS_RELEASED, CUT, dataRow, delimitedHeader, endsBlock, headingLabel, keyLabel, leadInLine, leadLabel, setextDepth, type Block, type LabelTier } from './redact/index.js';

/** The symbol under which a hit carries it (a symbol: no output, no JSON and no comparison of the public fields changes). */
export const ABOVE = Symbol.for('nexus-librarian.above');
interface State {
  /** the last lead-in line that names a secret, a code or a personal detail, while its block is open, and that block */ lead?: string; block?: Block;
  /** under a heading that labels: the section, and whether its sure scope has ended */ section?: Block; closed?: boolean;
  /** labels whose sure scope has ended: their reach goes on to the next heading */ reach?: string[];
  /** the header (and separator) rows of the table the last passage ends in */ table?: string;
  /** the header line of the comma, tab or semicolon block it ends in */ delimited?: { line: string; sep: string; columns: number };
}
const states = new WeakMap<Chunk[], Array<State | undefined>>(); const places = new WeakMap<Chunk[], Map<Chunk, number>>();

const SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
/** (under a carried label only what can be a value is taken, as under the line itself) */
const CANON: Record<Exclude<LabelTier, 'personal'>, string> = { sure: 'Passwords:', code: 'Door codes:', weak: 'Certificates:', listed: '**Secrets overview**' };
/** (a label of keys and tokens is carried as one: what stands under it is read by shape, under a password label a named line is masked whole) */
const KEYS = 'API keys:';
const canon = (tier: Exclude<LabelTier, 'personal'>, line: string): string => (tier === 'sure' && keyLabel(line) ? KEYS : CANON[tier]);
const isLabel = (lead: string | undefined): lead is string => lead !== undefined && (lead === KEYS || Object.values(CANON).includes(lead));
const same = (a: Chunk, b: Chunk): boolean => a.file === b.file && a.heading === b.heading && a.loc?.sheet === b.loc?.sheet;
/** Does a heading above this passage label it? */
const headed = (c: Chunk): boolean => (c.loc?.headingPath ?? (c.heading ? c.heading.split(' › ') : [])).some((h) => headingLabel(h) !== undefined);

/** The state after one passage, given the state before it. `following` = the first line of the passage after it (what a group line at the very end introduces). */
function after(before: State, text: string, labelled: boolean, following: string): State {
  let { lead, closed, table, delimited } = before; const reach = new Set(before.reach); let block = before.block && { ...before.block }; let section = before.section && { ...before.section };
  const lines = text.split('\n');
  if (block) endsBlock(block, CUT, () => '');   // (passages are cut at paragraph breaks: a blank line stands between this one and the one before)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/\r$/, ''); const t = line.trim();
    if (!t) { if (block) block.blank = true; continue; }
    const next = (): string => lines.slice(i + 1, i + 6).find((l) => l.trim()) ?? following;
    const paragraph = (): string[] => { let e = i; while (e < lines.length && lines[e]!.trim()) e++; return lines.slice(i, e); };
    const heading = /^(#{1,6})\s/.exec(t);
    if (heading) { lead = undefined; block = undefined; closed = undefined; reach.clear(); table = undefined; delimited = undefined; section = undefined; continue; }
    // a heading underlined with = or - (the splitter does not cut at one): a new section, which may label
    const depth = setextDepth(line, lines[i + 1] ?? '');
    if (depth) { reach.clear(); closed = undefined; section = undefined; const tier = headingLabel(t); lead = tier ? canon(tier, t) : undefined; block = tier ? { level: 0 } : undefined; i++; continue; }
    if (t.startsWith('|')) {
      const follows = lines[i + 1] ?? ''; if (follows.includes('-') && SEPARATOR.test(follows)) { table = `${t}\n${follows.trim()}`; }
    } else table = undefined;
    if (delimited && !dataRow(line, delimited.sep, delimited.columns)) delimited = undefined;
    if (!delimited && !t.startsWith('|')) { const h = delimitedHeader(line); if (h && dataRow(next(), h.sep, h.columns)) delimited = { line: t, ...h }; }
    if (t.startsWith('|') && SEPARATOR.test(t)) continue;
    if (labelled && !closed) { section ??= { level: 6 }; closed = endsBlock(section, line, next) || undefined; }
    if (lead !== undefined && block && endsBlock(block, line, next, paragraph)) { if (isLabel(lead)) reach.add(lead); lead = undefined; block = undefined; }
    if (leadInLine(t)) {
      const tier = leadLabel(t);
      if (tier !== undefined) { if (isLabel(lead)) reach.add(lead); lead = tier === 'personal' ? t : canon(tier, t); block = { level: 0 }; }
    }
  }
  return { ...(lead !== undefined ? { lead, block: block! } : {}), ...(section ? { section } : {}), ...(closed ? { closed } : {}), ...(reach.size ? { reach: [...reach] } : {}), ...(table !== undefined ? { table } : {}), ...(delimited ? { delimited } : {}) };
}

/** A stand-in for a scope that has ended: an entry, then a group line that no item of the passage can continue. */
const ENDED = ['zz zz zz zz zz zz zz zz zz: y', 'qzq:'];

/** A stand-in for the entries already read, so the block keeps its shape across the cut. It holds no value, and nothing found in it is kept. */
function shapeOf(b: Block | undefined): string[] {
  if (!b || b.list === undefined) return [];
  const word = b.named ? b.first || 'x' : 'x';
  return [`${b.list ? '- ' : ''}${word}${b.named ? `${' x'.repeat(Math.max(0, (b.words ?? 2) - 1))}: y` : ''}`, ...(b.blank ? [''] : [])];
}
/** The same for a lead-in's block, where the blank lines count: whether they part the entries from each other, and whether one stands before the passage (not after a group line, which leads on across it). */
function leadShapeOf(b: Block | undefined): string[] {
  if (!b) return [];
  const blank = b.grouped ? [] : [CUT];
  if (!b.seen) return blank;
  const entry = b.list === undefined ? ['x / y'] : shapeOf({ ...b, blank: false });
  return [...(b.spaced && !b.tight ? [''] : []), ...entry, ...blank];
}

/** `chunks`: the library's passages in the order the index holds them (file by file, top to bottom). undefined = nothing above matters. Where 0.14.0 put something else above the passage (releasedCarry.ts), that follows
 *  the mark `AS_RELEASED`, so that what it masked for a model stays masked (the rules' guard.ts). */
export function aboveOf(chunks: Chunk[], chunk: Chunk): string | undefined {
  const now = carriedOf(chunks, chunk); const was = releasedAboveOf(chunks, chunk);
  return now === was ? now : `${now ?? ''}${AS_RELEASED}${was ?? ''}`;
}
function carriedOf(chunks: Chunk[], chunk: Chunk): string | undefined {
  const first = chunk.text.split('\n', 3); const start = (first[0] ?? '').trim();
  const rows = start.startsWith('|') && !SEPARATOR.test(first[1] ?? '');
  if (!rows && /^#{1,6}\s/.test(start)) return undefined;
  let place = places.get(chunks); if (!place) places.set(chunks, (place = new Map(chunks.map((c, i) => [c, i]))));
  const at = place.get(chunk); if (at === undefined || at === 0 || !same(chunks[at - 1]!, chunk)) return undefined;
  let memo = states.get(chunks); if (!memo) states.set(chunks, (memo = []));
  const labelled = headed(chunk);
  let from = at - 1; while (from > 0 && memo[from] === undefined && same(chunks[from - 1]!, chunk)) from--;
  const following = (i: number): string => chunks[i + 1]!.text.split('\n', 1)[0]!;
  let state: State = memo[from] ?? after({}, chunks[from]!.text, labelled, following(from)); memo[from] = state;
  for (let i = from + 1; i < at; i++) memo[i] = state = memo[i] ?? after(state, chunks[i]!.text, labelled, following(i));
  // first the heading's own scope (the rules put its stand-in heading in front), then the labels that only reach this far, then the block that is still open
  const out = labelled ? (state.closed ? [...ENDED] : shapeOf(state.section)) : [];
  for (const label of state.reach ?? []) if (label !== state.lead) out.push(label, ...ENDED);
  if (state.lead !== undefined) out.push(state.lead, ...leadShapeOf(state.block));
  if (rows && state.table) out.push(state.table);
  if (!rows && state.delimited && dataRow(start, state.delimited.sep, state.delimited.columns)) out.push(`\u0001${state.delimited.line}`);
  return out.length ? out.join('\n') : undefined;
}
