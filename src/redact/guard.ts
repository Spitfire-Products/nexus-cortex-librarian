// COPIED from packages/redact/src/guard.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** `guard`: what may pass from a text to a point, and the notice that says what was done. A result holds the safe text, counts and positions; never a matched value. */
import { actionFor, defaultPolicy, isCodeTier, hostedAllowed, isLocalDestination, STRICTNESS, type Policy } from './policy.js';
import { RULES_VERSION } from './rules.js';
import { scan } from './scan.js';
import type { Action, ClassCounts, Counts, DataClass, Destination, Finding, Point, PointName, ScanContext } from './types.js';

// ---- the token map ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Placeholders this process can map back, `[PERSONAL:phone:A]` or `[SECRET:access-code:A]` (letters, never digits): personal details and the short codes a person may see. A sure secret never gets one. The map lives in memory only: it is not serialised. */
export interface TokenMap { tokenFor(kind: string, value: string, cls?: DataClass): string; restore(text: string): string; readonly size: number; toJSON(): Record<string, never> }
const letters = (n: number): string => { let s = ''; for (let i = n; i >= 0; i = Math.floor(i / 26) - 1) s = String.fromCharCode(65 + (i % 26)) + s; return s; };
export function createTokenMap(): TokenMap {
  const byValue = new Map<string, string>(); const byToken = new Map<string, string>(); const counts = new Map<string, number>();
  return {
    tokenFor(kind, value, cls = 'personal') {
      const key = `${cls}\u0000${kind}\u0000${value}`; const have = byValue.get(key); if (have) return have;
      const n = counts.get(kind) ?? 0; counts.set(kind, n + 1);
      const token = `[${cls.toUpperCase()}:${kind}:${letters(n)}]`; byValue.set(key, token); byToken.set(token, value); return token;
    },
    restore: (text) => text.replace(/\[(?:PERSONAL|SECRET):[^\]\n]{1,80}:[A-Z]+\]/g, (t) => byToken.get(t) ?? t),
    get size() { return byToken.size; },
    toJSON: () => ({}),
  };
}

// ---- counts and the notice --------------------------------------------------------------------------------------------------------------------------------------------------------------------

export const emptyCounts = (): Counts => ({ masked: {}, blocked: 0 });
const bump = (c: ClassCounts, cls: DataClass, kind: string, n: number): void => { const k = (c[cls] ??= {}); k[kind] = (k[kind] ?? 0) + n; };
const totalOf = (c: ClassCounts, cls: DataClass): number => Object.values(c[cls] ?? {}).reduce((a, b) => a + b, 0);
export const isQuiet = (c: Counts): boolean => c.blocked === 0 && totalOf(c.masked, 'secret') + totalOf(c.masked, 'personal') + totalOf(c.masked, 'sensitive') === 0;

/** Counts per SOURCE (a passage, the question): the same passage guarded for the embedder, the reranker and the output is counted once, with the largest count seen. */
export class Tally {
  private readonly sources = new Map<string, Counts>();
  add(source: string, counts: Counts): void {
    if (isQuiet(counts)) return;
    const have = this.sources.get(source) ?? emptyCounts(); this.sources.set(source, have);
    have.blocked = Math.max(have.blocked, counts.blocked);
    for (const [cls, kinds] of Object.entries(counts.masked)) for (const [kind, n] of Object.entries(kinds)) { const k = (have.masked[cls as DataClass] ??= {}); k[kind] = Math.max(k[kind] ?? 0, n); }
  }
  merge(other: Tally): void { for (const [k, v] of other.sources) this.add(k, v); }
  counts(): Counts {
    const out = emptyCounts();
    for (const c of this.sources.values()) { out.blocked += c.blocked; for (const [cls, kinds] of Object.entries(c.masked)) for (const [kind, n] of Object.entries(kinds)) bump(out.masked, cls as DataClass, kind, n); }
    return out;
  }
}

/** The kinds of the second tier of secrets. */
const CODE_KINDS: readonly string[] = ['access-code', 'pin', 'listed'];

export interface RedactionNotice { /** null = the built-in defaults */ policyRevision: number | null; rulesVersion: string; masked: ClassCounts; blocked: number; sentence: string }

const many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
/** The sentence and the machine object; undefined when nothing was masked or withheld. */
export function notice(counts: Counts, policy: Policy = defaultPolicy()): RedactionNotice | undefined {
  if (isQuiet(counts)) return undefined;
  const parts: string[] = []; const kinds = counts.masked.secret ?? {}; const codes = CODE_KINDS.reduce((n, k) => n + (kinds[k] ?? 0), 0); const secrets = totalOf(counts.masked, 'secret') - codes;
  if (secrets) parts.push(Object.keys(kinds).filter((k) => !CODE_KINDS.includes(k)).every((k) => k === 'password') ? many(secrets, 'password', 'passwords') : many(secrets, 'secret', 'secrets'));
  const personal = totalOf(counts.masked, 'personal'); if (personal) parts.push(many(personal, 'personal detail', 'personal details'));
  const sensitive = totalOf(counts.masked, 'sensitive'); if (sensitive) parts.push(many(sensitive, 'sensitive item', 'sensitive items'));
  const clauses: string[] = [];
  // the short codes are shown to a person: the sentence says they were kept from models
  const listed = kinds['listed'] ?? 0;
  if (codes) clauses.push(`${[...(codes - listed ? [many(codes - listed, 'access code', 'access codes')] : []), ...(listed ? [many(listed, 'listed value', 'listed values')] : [])].join(' and ')} ${codes === 1 ? 'was' : 'were'} masked for models`);
  if (parts.length) clauses.push(`${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]} ${secrets + personal + sensitive === 1 ? 'was' : 'were'} masked`);
  if (counts.blocked) clauses.push(`${many(counts.blocked, 'passage', 'passages')} ${counts.blocked === 1 ? 'was' : 'were'} withheld`);
  const rev = policy.revision === null ? 'built-in policy' : `policy revision ${policy.revision}`;
  return { policyRevision: policy.revision, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, sentence: `${clauses.join(' and ')} (${rev}).` };
}

// ---- guard ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface GuardOptions { policy?: Policy; /** give one to have personal details at a hosted model tokenised, so the answer can be mapped back */ tokens?: TokenMap; now?: number
  /** whoever reads what comes back from a model: what this reader may not be shown is masked for the model too, and gets no way back */ reader?: { point: Point; role?: string } }
export interface GuardResult {
  /** the text that may pass */ text: string; action: Action; point: PointName; counts: Counts;
  /** places and rule names, never values */ findings: Finding[];
  /** only for `refuse`: what and why, never a value */ reason?: string;
  restore(answer: string): string;
}

/** Which row of the table a call means. `model` (and `hosted` / `local`) are decided by the destination: only an in-process engine or a listed host:port is local. */
export function resolvePoint(policy: Policy, point: Point, destination: Destination | undefined): PointName {
  if (point !== 'model' && point !== 'local' && point !== 'hosted') return point;
  if (point === 'hosted') return 'hosted';
  return isLocalDestination(policy, destination) ? 'local' : 'hosted';
}

const SEVERITY: Record<DataClass, number> = { secret: 3, personal: 2, sensitive: 1 };
const placeholderKind = (kind: string): string => kind.replace(/[\[\]\n]/g, ' ');

export function guard(text: string, point: Point, destination: Destination | undefined, role: string | undefined, context: ScanContext = {}, options: GuardOptions = {}): GuardResult {
  const policy = options.policy ?? defaultPolicy(); const at = resolvePoint(policy, point, destination);
  const restore = (answer: string): string => (options.tokens ? options.tokens.restore(answer) : answer);
  const refuse = (reason: string, findings: Finding[] = []): GuardResult => ({ text: '', action: 'refuse', point: at, counts: { masked: {}, blocked: 1 }, findings, reason, restore });
  if (policy.invalid !== undefined && (at === 'hosted' || at === 'agent')) return refuse(`the redaction policy cannot be used (${policy.invalid}), so nothing is sent to a hosted model until it is fixed`);
  if (at === 'hosted' && !hostedAllowed(policy, destination)) return refuse('the redaction policy does not allow requests to this provider');

  const findings = scan(text, context, { policy });
  const reader = options.reader && { at: resolvePoint(policy, options.reader.point, undefined), role: options.reader.role };
  const acted = findings.map((f) => {
    const a = actionFor(policy, at, f, context, role, options.now); const hidden = !!reader && actionFor(policy, reader.at, f, context, reader.role, options.now) !== 'allow';
    return { f, a: hidden && a === 'allow' ? ('mask' as Action) : a, hidden };
  }).filter((x) => x.a !== 'allow');
  const counts = emptyCounts();
  const hard = acted.filter((x) => x.a === 'block' || x.a === 'refuse').sort((a, b) => STRICTNESS[b.a] - STRICTNESS[a.a] || SEVERITY[b.f.class] - SEVERITY[a.f.class])[0];
  if (hard?.a === 'refuse') return refuse(`a ${hard.f.class} item (rule ${hard.f.rule}) may not pass here`, findings);
  if (hard) return { text: `[BLOCKED:${hard.f.class}]`, action: 'block', point: at, counts: { masked: {}, blocked: 1 }, findings, restore };

  // overlapping findings become one mask: the union of their places, the most severe class, the longest finding of that class for the name
  const clusters: Array<{ start: number; end: number; members: typeof acted }> = [];
  for (const x of acted) {
    const last = clusters[clusters.length - 1];
    if (last && x.f.start < last.end) { last.end = Math.max(last.end, x.f.end); last.members.push(x); } else clusters.push({ start: x.f.start, end: x.f.end, members: [x] });
  }
  let out = ''; let from = 0; let used: Action = 'allow';
  for (const c of clusters) {
    const lead = [...c.members].sort((a, b) => SEVERITY[b.f.class] - SEVERITY[a.f.class] || Number(isCodeTier(a.f.rule)) - Number(isCodeTier(b.f.rule)) || (b.f.end - b.f.start) - (a.f.end - a.f.start))[0]!;
    const cls = lead.f.class; const kind = placeholderKind(lead.f.kind);
    // on the way to a model, what a person may see can be mapped back: personal details and short codes. A sure secret has no way back
    const tokenise = !!options.tokens && (at === 'hosted' || at === 'local') && !c.members.some((m) => m.hidden) && (c.members.every((m) => m.f.class === 'personal') || c.members.every((m) => isCodeTier(m.f.rule)));
    out += text.slice(from, c.start) + (tokenise ? options.tokens!.tokenFor(kind, text.slice(c.start, c.end), cls) : `[${cls.toUpperCase()}:${kind}]`); from = c.end;
    bump(counts.masked, cls, kind, 1); used = tokenise ? 'tokenise' : used === 'tokenise' ? used : 'mask';
  }
  return { text: out + text.slice(from), action: used, point: at, counts, findings, restore };
}
