// COPIED from packages/redact/src/guard.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** `guard`: what may pass from a text to a point, and the notice that says what was done. A result holds the safe text, counts and positions; never a matched value. */
import { contentsPages } from './contents.js';
import { actionFor, defaultPolicy, isCodeTier, hostedAllowed, isLocalDestination, stricter, STRICTNESS, type Policy } from './policy.js';
import { after, RULES_VERSION, strongSecret } from './rules.js';
import { scan as releasedScan } from './released-scan.js';
import { AS_RELEASED, scan } from './scan.js';
import { readOpeners, type Clearance, type Cleared, type Opener } from './openers.js';
import { fromDocuments } from './within.js';
import { canDisableRule, isSureCredential, ruleIdOf, ruleNamed } from './catalogue.js';
import { itemDigest, itemId, type Approval, type Item, type Printed } from './items.js';
import { siteSpans } from './site.js';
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

/** The kinds of the short codes (`listed`, the other kind of the second tier, is counted apart). */
const CODE_KINDS: readonly string[] = ['access-code', 'pin'];
/** A masked page number of a proven table of contents is counted under this kind, and only counted: the placeholder is that of the rule that found it (contents.ts). */
const PAGE_KIND = 'contents_page';

export interface RedactionNotice { /** null = the built-in defaults */ policyRevision: number | null; rulesVersion: string; masked: ClassCounts; blocked: number; sentence: string; /** the lead-ins that opened a list (redactText) */ openers?: Opener[]; /** what a named person's clearance lifted (redactText) */ cleared?: Cleared[]; /** only where a policy handed over by the caller cannot be used: why, naming its field */ problem?: string }

const many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
/** The sentence and the machine object; undefined when nothing was masked or withheld. */
export function notice(counts: Counts, policy: Policy = defaultPolicy()): RedactionNotice | undefined {
  if (isQuiet(counts)) return undefined;
  const parts: string[] = []; const kinds = counts.masked.secret ?? {}; const codes = CODE_KINDS.reduce((n, k) => n + (kinds[k] ?? 0), 0); const listed = kinds['listed'] ?? 0; const pages = kinds[PAGE_KIND] ?? 0; const secrets = totalOf(counts.masked, 'secret') - codes - listed - pages;
  if (secrets) parts.push(Object.keys(kinds).filter((k) => !CODE_KINDS.includes(k) && k !== 'listed' && k !== PAGE_KIND).every((k) => k === 'password') ? many(secrets, 'password', 'passwords') : many(secrets, 'secret', 'secrets'));
  // what only stands in a label's reach is no password: it is counted apart, by the line
  if (listed) parts.push(`${many(listed, 'line', 'lines')} listed under a passwords label`);
  if (pages) parts.push(`${many(pages, 'page number', 'page numbers')} of a table of contents`);
  const personal = totalOf(counts.masked, 'personal'); if (personal) parts.push(many(personal, 'personal detail', 'personal details'));
  const sensitive = totalOf(counts.masked, 'sensitive'); if (sensitive) parts.push(many(sensitive, 'sensitive item', 'sensitive items'));
  const clauses: string[] = [];
  // the short codes are shown to a person: the sentence says they were kept from models
  if (codes) clauses.push(`${many(codes, 'access code', 'access codes')} ${codes === 1 ? 'was' : 'were'} masked for models`);
  if (parts.length) clauses.push(`${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]} ${secrets + listed + pages + personal + sensitive === 1 ? 'was' : 'were'} masked`);
  if (counts.blocked) clauses.push(`${many(counts.blocked, 'passage', 'passages')} ${counts.blocked === 1 ? 'was' : 'were'} withheld`);
  const rev = policy.revision === null ? 'built-in policy' : `policy revision ${policy.revision}`;
  // a policy with site rules that could not be used: nothing of it is in force, and the notice says so
  const unused = policy.extended && policy.invalid !== undefined ? ' The redaction policy cannot be used; the built-in rules were applied.' : '';
  return { policyRevision: policy.revision, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, sentence: `${clauses.join(' and ')} (${rev}).${unused}` };
}

// ---- guard ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface GuardOptions { policy?: Policy; /** give one to have personal details at a hosted model tokenised, so the answer can be mapped back */ tokens?: TokenMap; now?: number
  /** whoever reads what comes back from a model: what this reader may not be shown is masked for the model too, and gets no way back */ reader?: { point: Point; role?: string }
  /** say which lead-ins opened a list (`openers`), and do not apply what exists only because of a sentence a named person cleared. Only a caller who renders a text asks for this: no route of the librarian does */ openers?: { cleared?: readonly Clearance[] }
  /** the lines that stand directly above the text in its document. READ FOR SCOPE ONLY: never returned, never counted, and the places of the findings are places in the text */ before?: string
  /** say what is masked place by place, and leave in clear what two named people approved. Only at the points `terminal` (a person at a page) and `published`; ignored at every other */ items?: { approved?: readonly Approval[] } }
export interface GuardResult {
  /** the text that may pass */ text: string; action: Action; point: PointName; counts: Counts;
  /** places and rule names, never values */ findings: Finding[];
  /** only for `refuse`: what and why, never a value */ reason?: string;
  restore(answer: string): string;
  openers?: Opener[]; cleared?: Cleared[];
  /** only with `options.items`: one for every place that is masked, in text order; and the places printed by two approvals */ items?: Item[]; printed?: Printed[];
}

/** Which row of the table a call means. `model` (and `hosted` / `local`) are decided by the destination: only an in-process engine or a listed host:port is local. */
export function resolvePoint(policy: Policy, point: Point, destination: Destination | undefined): PointName {
  if (point !== 'model' && point !== 'local' && point !== 'hosted') return point;
  if (point === 'hosted') return 'hosted';
  return isLocalDestination(policy, destination) ? 'local' : 'hosted';
}

const SEVERITY: Record<DataClass, number> = { secret: 3, personal: 2, sensitive: 1 };
/** A LISTED value, one that only stands in a label's reach, which is nothing but personal details is those details ("Contact: <mail>" keeps its own kind): each `secret.listed` finding whose letters and digits all stand inside
 *  personal details is left out. `due` holds only what is acted on HERE: where the personal detail may pass (a listed local model), the listed mask stays, so nothing passes that the listed rule keeps back. */
function dropPersonalListed<X extends { f: Finding }>(text: string, due: X[]): X[] {
  if (!due.some((x) => x.f.rule === 'secret.listed')) return due;
  const spans: Array<[number, number]> = [];   // the personal details, joined where they overlap
  for (const { f } of due.filter((x) => x.f.class === 'personal' && x.f.rule.startsWith('personal.')).sort((a, b) => a.f.start - b.f.start)) {
    const last = spans[spans.length - 1]; if (last && f.start <= last[1]) last[1] = Math.max(last[1], f.end); else spans.push([f.start, f.end]);
  }
  if (!spans.length) return due;
  const ends = spans.map((s) => s[1]); const other = /[\p{L}\p{N}]/u;
  return due.filter(({ f }) => {
    if (f.rule !== 'secret.listed') return true;
    let at = f.start; let i = after(ends, f.start); if (i >= spans.length || spans[i]![0] >= f.end) return true;
    for (; i < spans.length && spans[i]![0] < f.end; i++) { if (other.test(text.slice(at, Math.max(at, spans[i]![0])))) return true; at = spans[i]![1]; }
    return other.test(text.slice(at, Math.max(at, f.end)));
  });
}
/** A finding with what happens to it here. */
interface Acted { f: Finding; a: Action; hidden: boolean; /** it is a page number of a proven table of contents */ page?: true; /** the rule of the earlier reading, where its finding is kept under `secret.listed` */ from?: string }
/** Is a finding wholly inside these (joined where they overlap)? */
function insideOf(spans: readonly Acted[]): (f: Finding) => boolean {
  const joined: Array<[number, number]> = [];
  for (const { f } of [...spans].sort((a, b) => a.f.start - b.f.start)) { const last = joined[joined.length - 1]; if (last && f.start <= last[1]) last[1] = Math.max(last[1], f.end); else joined.push([f.start, f.end]); }
  const ends = joined.map((s) => s[1]);
  return (f) => { const s = joined[after(ends, f.end - 1)]; return !!s && s[0] <= f.start; };
}
/** WHAT 0.14.0 MASKED HERE AND THIS READING LEAVES IN CLEAR (`was` = its findings acted on at this point, `acted` = this reading's). For every point but a person at the command line each such span is added, whatever its
 *  kind: a secret as `secret.listed`, a personal or sensitive one as it was. So the characters masked are those of this reading AND those of 0.14.0: nothing removes one afterwards. At the command line only ONE STRONG
 *  SECRET that 0.14.0 took as labelled is added (no person is shown a strong password that 0.14.0 hid; the rest is what a person gets back in this version). */
function keptFromReleased(text: string, at: PointName, acted: readonly Acted[], was: readonly Acted[]): Acted[] {
  if (at === 'terminal') {
    const sure = insideOf(acted.filter((x) => !isCodeTier(x.f.rule)));
    // (a telephone number written unbroken is no strong secret)
    return was.filter(({ f }) => { const v = text.slice(f.start, f.end); return f.rule === 'secret.labelled' && !/\s/.test(v) && !/^\+?[\d().-]+$/.test(v) && strongSecret(v) && !sure(f); }).map((x) => ({ ...x, f: { ...x.f, released: true as const } }));
  }
  const masked = insideOf(acted);
  return was.filter((x) => !masked(x.f)).map((x) => (x.f.class !== 'secret' ? { ...x, f: { ...x.f, released: true as const } }
    // (a sure secret of 0.14.0 keeps having no way back through a token)
    : { a: x.a, hidden: x.hidden || !isCodeTier(x.f.rule), from: x.f.rule, f: { ...x.f, kind: 'listed', rule: 'secret.listed', released: true as const } }));
}
/** The rules that may take a page number for a value. A policy's words, labels and columns are not among them: what a deployment declares stays masked. */
const BY_A_LABEL: readonly string[] = ['secret.labelled', 'secret.listed', 'secret.code'];
/** THE PAGE NUMBERS OF A PROVEN TABLE OF CONTENTS (contents.ts). A person at the command line is shown them: the finding is taken away. Everyone else keeps the mask; it is only marked, to be counted apart. */
function contentsRead(text: string, at: PointName, context: ScanContext, findings: Finding[], acted: Acted[], proven?: ReadonlyMap<number, number>): { findings: Finding[]; acted: Acted[] } {
  // (the list is looked for only where something that may be a page was taken)
  const mayBePage = (f: Finding): boolean => f.class === 'secret' && BY_A_LABEL.includes(f.rule) && f.end - f.start <= 4 && /^\d+$/.test(text.slice(f.start, f.end));
  if (!findings.some(mayBePage)) return { findings, acted };
  // (of a passage, the proof is the whole document's: only it knows what stands above the passage)
  const pages = proven ?? new Map(contentsPages(text, context.headings));
  const isPage = (f: Finding): boolean => mayBePage(f) && pages.get(f.start) === f.end;
  if (at === 'terminal') return { findings: findings.filter((f) => !isPage(f)), acted: acted.filter((x) => !isPage(x.f)) };
  return { findings, acted: acted.map((x) => (isPage(x.f) ? { ...x, page: true as const } : x)) };
}
const placeholderKind = (kind: string): string => kind.replace(/[\[\]\n]/g, ' ');

export function guard(text: string, point: Point, destination: Destination | undefined, role: string | undefined, context: ScanContext = {}, options: GuardOptions = {}): GuardResult {
  const policy = options.policy ?? defaultPolicy(); const at = resolvePoint(policy, point, destination);
  const restore = (answer: string): string => (options.tokens ? options.tokens.restore(answer) : answer);
  const refuse = (reason: string, findings: Finding[] = []): GuardResult => ({ text: '', action: 'refuse', point: at, counts: { masked: {}, blocked: 1 }, findings, reason, restore });
  if (policy.invalid !== undefined && (at === 'hosted' || at === 'agent')) return refuse(`the redaction policy cannot be used (${policy.invalid}), so nothing is sent to a hosted model until it is fixed`);
  if (at === 'hosted' && !hostedAllowed(policy, destination)) return refuse('the redaction policy does not allow requests to this provider');

  const reader = options.reader && { at: resolvePoint(policy, options.reader.point, undefined), role: options.reader.role };
  const judge = (f: Finding): Acted => {
    // (a text printed for publishing is never looser than what a person at a page is shown of it)
    const printed = at === 'published' && !!options.items;
    const a = printed ? stricter(actionFor(policy, at, f, context, role, options.now), actionFor(policy, 'terminal', f, context, role, options.now)) : actionFor(policy, at, f, context, role, options.now); const hidden = !!reader && actionFor(policy, reader.at, f, context, reader.role, options.now) !== 'allow';
    return { f, a: hidden && a === 'allow' ? ('mask' as Action) : a, hidden };
  };
  // BUILT-IN RULES THE SITE SWITCHED OFF: for a person at a page and for a printed text only. A model, an agent and a key holder keep every mask. A rule that is sure of a credential is never among them, whatever the policy object says
  const off = (at === 'terminal' || at === 'published') && policy.disabled?.length ? new Set(policy.disabled.filter(canDisableRule)) : undefined;
  const on = (x: Acted): boolean => !off || !off.has(ruleIdOf(x.f));
  /** Is this a sure credential (catalogue.ts)? No approval prints it */
  const isSure = (f: Finding): boolean => isSureCredential(f.class, f.rule);
  // (what the earlier reading knows by its FORM: not what it took after a label, which this reading may only list)
  const byForm = (rule: string): boolean => isSureCredential('secret', rule) && rule !== 'secret.labelled';
  /** One whole reading of a text: this reading's findings, what 0.14.0 masked beside them, and what a table of contents changes; with `items`, also every place that is a sure credential. */
  const read = (whole: string): { findings: Finding[]; acted: Acted[]; sure: Finding[] } => {
    // the passage's document, read whole: what it finds in the passage's lines stands beside what the passage gives on its own
    // (a person at the command line is given the file's own reading, so their view of a passage is their view of the file; a rebuilt document is read for everyone else)
    const documents = at === 'terminal' ? context.within?.filter((w) => !w.rebuilt) : context.within;
    const around = whole === text && context.column === undefined && documents?.length ? fromDocuments(documents, text, context, policy) : undefined;
    const findings = scan(whole, context, { policy });
    if (around) for (const f of around.found) findings.push(f);   // (one at a time: there can be more than a call takes as arguments)
    const own = dropPersonalListed(whole, findings.map(judge).filter((x) => x.a !== 'allow' && on(x)));
    // THE UNION with 0.14.0's reading, run as 0.14.0 ran it (its own rules, its own carried context), on every text
    const mark = context.above?.indexOf(AS_RELEASED) ?? -1; const { above, ...rest } = context; const old = mark < 0 ? above : above!.slice(mark + 1) || undefined;
    const before = releasedScan(whole, { ...rest, ...(old !== undefined ? { above: old } : {}) }, { policy });
    if (around) for (const f of around.was) before.push(f);
    const was = before.map(judge).filter((x) => x.a !== 'allow' && on(x));
    // (of the earlier reading only what it knows by its form counts: the rest is a listed value)
    const sure: Finding[] = []; if (options.items) { for (const f of findings) if (isSure(f)) sure.push(f); for (const f of before) if (f.class === 'secret' && byForm(f.rule)) sure.push(f); }
    if (around) { const order = (a: Acted, b: Acted): number => a.f.start - b.f.start || b.f.end - a.f.end; own.sort(order); was.sort(order); findings.sort((a, b) => a.start - b.start || b.end - a.end); }
    // (a switched-off `secret.listed` does not take away what the earlier reading knows by its form)
    const added = keptFromReleased(whole, at, own, was).filter((x) => on(x) || (x.from !== undefined && byForm(x.from)));
    const acted = added.length ? [...own, ...added].sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end) : own;
    if (added.length) findings.push(...added.map((x) => x.f));
    return { ...contentsRead(whole, at, context, findings, acted, around?.pages), sure };
  };
  // WHAT STOOD ABOVE (`before`) is read with the text, as in place; then only what lies in the text is kept, at its place in the text
  const inPlace = (before: string, body: string): { findings: Finding[]; acted: Acted[]; sure: Finding[] } => {
    const got = read(before + body); const skip = before.length;
    const cut = (f: Finding): Finding => ({ ...f, start: Math.max(0, f.start - skip), end: f.end - skip });
    return { findings: got.findings.filter((f) => f.end > skip).map(cut), acted: got.acted.filter((x) => x.f.end > skip).map((x) => ({ ...x, f: cut(x.f) })), sure: got.sure.filter((f) => f.end > skip).map(cut) };
  };
  const above = options.before ? (options.before.endsWith('\n') ? options.before : `${options.before}\n`) : undefined;
  const whole = (body: string): { findings: Finding[]; acted: Acted[]; sure: Finding[] } => {
    let { findings, acted, sure } = above === undefined ? read(body) : inPlace(above, body);
    // a reader who is not a person at the command line also loses what the passage read alone would mask, and (where `before` ends in a line break, which may end its last line or be a blank line) what a blank line above gives
    if (above !== undefined && at !== 'terminal') {
      const more = [read(body), ...(options.before!.endsWith('\n') ? [inPlace(`${options.before}\n`, body)] : [])];
      findings = [...findings, ...more.flatMap((m) => m.findings)].sort((a, b) => a.start - b.start || b.end - a.end);
      acted = [...acted, ...more.flatMap((m) => m.acted)].sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end);
      sure = [...sure, ...more.flatMap((m) => m.sure)];
    }
    return { findings, acted, sure };
  };
  let { findings, acted, sure } = whole(text);
  const opened = options.openers ? readOpeners(text, acted, (other) => whole(other).acted, options.openers.cleared, options.before) : undefined;
  if (opened) acted = opened.acted;
  // THE SITE'S OWN RULES, added after everything else is decided: they can add to what is masked and take nothing away (no clearance, role, exception or switched-off default reaches them)
  if (policy.siteRules?.length && at !== 'ingest') {
    const added: Acted[] = siteSpans(text, policy.siteRules, context.column).map((s) => ({ f: { ...s, site: true as const }, a: (at === 'fixture' ? 'refuse' : 'mask') as Action, hidden: true }));
    if (added.length) { for (const x of added) findings.push(x.f); acted = [...acted, ...added].sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end); }
  }
  const said = opened ? { ...(opened.openers.length ? { openers: opened.openers } : {}), ...(opened.cleared.length ? { cleared: opened.cleared } : {}) } : {};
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
  let out = ''; let from = 0; let used: Action = 'allow'; let listedLine = -2;   // (listed values are counted by the LINE: the notice says how many lines)
  const leadOf = (c: (typeof clusters)[number]): Acted => [...c.members].sort((a, b) => SEVERITY[b.f.class] - SEVERITY[a.f.class] || Number(isCodeTier(a.f.rule)) - Number(isCodeTier(b.f.rule)) || (b.f.end - b.f.start) - (a.f.end - a.f.start))[0]!;
  // ITEMS: the id of a place is made from the whole masked text BEFORE any approval, so an approval of one item moves no other id
  const items: Item[] = []; const printed: Printed[] = []; const clear = new Set<number>();
  if (options.items && (at === 'terminal' || at === 'published')) {
    let masked = ''; let last = 0;
    const marks = clusters.map((c) => { const lead = leadOf(c); const kind = placeholderKind(lead.f.kind); masked += text.slice(last, c.start) + `[${lead.f.class.toUpperCase()}:${kind}]`; last = c.end; return { c, lead, kind }; });
    const digest = itemDigest(masked + text.slice(last), marks.map(({ c, lead }) => [c.start, c.end, ruleIdOf(lead.f)]));
    const approved = new Map((options.items.approved ?? []).map((a) => [a.item, a] as const));
    // WHAT MAY BE APPROVED: not a place where any finding of the rules is sure of a credential (a site rule's own mask and a short code are not such). A page number of a proven table of contents is shown to a person anyway
    const credential = new Uint8Array(sure.length ? text.length : 0); for (const f of sure) credential.fill(1, f.start, f.end);
    const approvable = (c: (typeof clusters)[number]): boolean => c.members.every((m) => m.page) || (!c.members.some((m) => !m.page && !m.f.site && isSure(m.f)) && !credential.subarray(c.start, c.end).includes(1));
    let line = 1; let next = text.indexOf('\n');   // (the next line break is kept: a long line with very many places is not searched again for each)
    marks.forEach(({ c, lead, kind }, n) => {
      while (next >= 0 && next < c.start) { line++; next = text.indexOf('\n', next + 1); }
      const rule = ruleIdOf(lead.f); const id = itemId(digest, line, c.start, c.end, rule); const may = approvable(c); const two = may ? approved.get(id) : undefined;
      if (two) { clear.add(n); printed.push({ item: id, line, start: c.start, end: c.end, by_writer: two.by_writer, by_publisher: two.by_publisher }); return; }
      const opener = lead.f.class === 'secret' ? opened?.byLine.get(line - 1) : undefined;
      items.push({ id, line, start: c.start, end: c.end, class: lead.f.class, kind, rule: ruleNamed(policy, rule), approvable: may, ...(opener ? { opener } : {}) });
    });
  }
  for (const [index, c] of clusters.entries()) {
    if (clear.has(index)) continue;
    const lead = leadOf(c);
    const cls = lead.f.class; const kind = placeholderKind(lead.f.kind);
    const counted = c.members.some((m) => m.page && m.f.start === c.start && m.f.end === c.end) ? PAGE_KIND : kind;
    // on the way to a model, what a person may see can be mapped back: personal details and short codes. A sure secret has no way back
    const tokenise = !!options.tokens && (at === 'hosted' || at === 'local') && !c.members.some((m) => m.hidden) && (c.members.every((m) => m.f.class === 'personal') || c.members.every((m) => isCodeTier(m.f.rule)));
    out += text.slice(from, c.start) + (tokenise ? options.tokens!.tokenFor(kind, text.slice(c.start, c.end), cls) : `[${cls.toUpperCase()}:${kind}]`); from = c.end;
    const byLine = counted === 'listed'; const line = byLine ? text.lastIndexOf('\n', c.start) : -2; if (!byLine || line !== listedLine) bump(counts.masked, cls, counted, 1); if (byLine) listedLine = line; used = tokenise ? 'tokenise' : used === 'tokenise' ? used : 'mask';
  }
  return { text: out + text.slice(from), action: used, point: at, counts, findings, restore, ...said, ...(options.items && (at === 'terminal' || at === 'published') ? { items, printed } : {}) };
}
