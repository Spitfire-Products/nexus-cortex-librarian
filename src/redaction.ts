// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Where the librarian applies its redaction rules (README: "Secrets, personal and sensitive information"): before a request to a model (answer, embeddings, rerank) and before passages reach a reader
 *  (an agent through MCP, a person at a terminal, a key holder over HTTP). One policy is read per operation; one tally says what was masked or withheld. Nothing here changes a text that holds no finding. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  actionFor, buildPolicy, defaultPolicy, guard, headerClass, invalidPolicy, isQuiet, normalizeHeader, notice, policyProblems, RULES_VERSION, Tally,
  listRules, readApprovals, siteRuleProblem, type RuleInfo, type SiteRule, type Item, type Approval, type Approvals, type Printed, type NotApplied, type NotAppliedReason,
  type DataClass, type Destination, type GuardResult, type Point, type Policy, type PolicyFile, type RedactionNotice, type ScanContext, type TokenMap, type Within, type Clearance, type Cleared, type Opener,
} from './redact/index.js';
import { loadPolicy } from './redact/node.js';
import { resolveMetadata } from './metaConfig.js';
import { isPrivateEndpoint } from './answer.js';
import { formatCite, openAt } from './cite.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import type { Hit } from './retrieve.js';
import { ABOVE } from './carry.js';
import { WHOLE, withinOf, type PassageOf } from './wholeDocument.js';

/** Who reads a result. `agent` = a program that hands it to a hosted model (MCP, or the command line run by an agent); `terminal` = a person's command line (a terminal, a pipe or a script); `person` = a key holder over HTTP, with no more rights than the policy's `role` gives. */
export interface Reader { point: 'agent' | 'terminal' | 'person'; role?: string }

export interface Guarding { policy: Policy; tally: Tally; /** `redactText` only: ask for the lead-ins that opened a list, with a named person's clearance. No route of the librarian sets it */ openers?: { cleared: readonly Clearance[]; found?: Opener[]; lifted?: Cleared[] };
  /** `redactText` only, for a person: ask for the places masked, as a page shows them or as the text is printed. No route of the librarian sets it */ page?: { printed: boolean; approved: readonly Approval[]; items?: Item[]; unmasked?: Printed[] } }
/** One operation's guard and who reads what it returns. */
export interface Viewer { g: Guarding; reader: Reader }

let off = false;
/** FOR TESTS ONLY (the dark control: it shows that the tests can see a planted value). Not part of the package's exports; no environment variable and no file reaches it. */
export function redactionOffForTests(value: boolean): void { off = value; }

let kept: Map<string, { stamp: string; policy: Policy }> | undefined;
/** The policy files are read once in a process, on the first need; after that they are only looked at (their time and size), and read again when one of them changed (a server must notice an edit). */
function policyOf(env: NodeJS.ProcessEnv, cwd: string): Policy {
  const home = env.CORTEX_HOME || env.HOME || os.homedir(); const named = env['NEXUS_REDACTION_POLICY']?.trim() || '';
  const key = `${home}\u0000${cwd}\u0000${named}`;
  const stamp = [named ? path.resolve(cwd, named) : path.join(home, '.cortex', 'redaction.policy.json'), path.join(cwd, '.cortex', 'redaction.policy.json')]
    .map((f) => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.ctimeMs}:${s.size}`; } catch (e) { return (e as NodeJS.ErrnoException).code ?? '-'; } }).join('|');
  const have = (kept ??= new Map()).get(key); if (have && have.stamp === stamp) return have.policy;
  const policy = loadPolicy({ home, cwd, env }); if (kept.size >= 50) kept.clear(); kept.set(key, { stamp, policy }); return policy;
}

/** The policy in force (`NEXUS_REDACTION_POLICY`, else `<home>/.cortex/redaction.policy.json`, else built in; the project file of `cwd` may tighten) and an empty tally. The home is the one the index store uses.
 *  The policy is not looked for until something asks for it: a command that prints no library text never touches the file. */
export function guarding(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): Guarding {
  let policy: Policy | undefined;
  return { get policy(): Policy { return off ? defaultPolicy() : (policy ??= policyOf(env, cwd)); }, tally: new Tally() };
}

const run = (g: Guarding, point: Point, destination: Destination | undefined, role: string | undefined, text: string, context: ScanContext, source: string, tokens?: TokenMap, reader?: Reader, before?: string): GuardResult => {
  if (off) return { text, action: 'allow', point: 'local', counts: { masked: {}, blocked: 0 }, findings: [], restore: (a) => a };
  const r = guard(text, g.page?.printed ? 'published' : point, destination, role, context, { ...(g.page ? { items: { approved: g.page.approved } } : {}), policy: g.policy, ...(before ? { before } : {}), ...(tokens ? { tokens } : {}), ...(reader ? { reader: { point: reader.point, ...(reader.role !== undefined ? { role: reader.role } : {}) } } : {}), ...(g.openers ? { openers: { cleared: g.openers.cleared } } : {}) });
  if (g.page && r.items) { g.page.items = r.items; g.page.unmasked = r.printed; }
  if (g.openers) { if (r.openers) g.openers.found = r.openers; if (r.cleared) g.openers.lifted = r.cleared; }
  g.tally.add(source, r.counts);
  return r;
};

/** A text on its way to a model. `refused` = no request may be made at all (the sentence says why); `blocked` = this text may not go.
 *  A library's own `sensitive` flag is the librarian's rule and is what it was: its text may go to this process, this machine or a private network (`isPrivateEndpoint`), never beyond. Whether an endpoint is LISTED in the policy's
 *  `localModels` says only HOW MUCH is masked: an unlisted one is masked like a hosted model (it can be a forwarder), a listed one gets personal details as they are. */
export function forModel(g: Guarding, destination: Destination, text: string, context: ScanContext, source: string, tokens?: TokenMap, reader?: Reader): { text: string; blocked?: true; refused?: string } {
  const { librarySensitive, ...rest } = context;
  const within = destination.inProcess === true || isPrivateEndpoint(destination.url);
  const r = run(g, 'model', destination, undefined, text, librarySensitive && !within ? context : rest, source, tokens, reader);
  if (r.action === 'refuse') return { text: '', refused: r.reason ?? 'the redaction policy refuses this request' };
  if (r.action === 'block') return { text: '', blocked: true };
  return { text: r.text };
}

const cleanStrings = new WeakMap<Policy, Set<string>>();
const cleanOf = (policy: Policy): Set<string> => { let c = cleanStrings.get(policy); if (!c) cleanStrings.set(policy, (c = new Set())); return c; };
const cleanId = (reader: Reader, text: string): string => `${reader.point}\0${reader.role ?? ''}\0${text}`;
/** PASSAGES AS A READER GETS THEM. What is masked in a passage is decided once, on the stored text with its context (`maskPassage`). The result is never read by the rules again: without its context, and with placeholders where
 *  values stood, the rules see another text and would decide something else than what the models were given. */
const passed = new WeakMap<Policy, Set<string>>();
const PASSED_KEPT = 5_000;
export function alreadyMasked(g: Guarding, reader: Reader, text: string): string {
  if (!off) { let kept = passed.get(g.policy); if (!kept) passed.set(g.policy, (kept = new Set())); if (kept.size >= PASSED_KEPT) kept.delete(kept.values().next().value!); kept.add(cleanId(reader, text)); }
  return text;
}
/** A STRING THE LIBRARIAN COMPOSED from parts that have passed the guard (a citation, a "file, page" reference, a hint) is not source text and is not guarded again: read as a line of a document, "Password policy:3-5" would be
 *  a label and its value. Remembered for this reader under the policy in force, so every face that walks a result leaves it as it was composed. */
export function composed(g: Guarding, reader: Reader, text: string): string {
  if (!off) { const clean = cleanOf(g.policy); if (clean.size >= 20_000) clean.clear(); clean.add(cleanId(reader, text)); }
  return text;
}
/** A printed text, line by line, as this reader may see it. `parts` = what stands in it that has passed the guard already (citations, headings, passage lines): it is set aside and not read again; the rest (paths, notes,
 *  names) is checked. */
export function guardPrinted(g: Guarding, reader: Reader, text: string, parts: readonly string[] = []): string {
  const aside = [...new Set(parts)].filter((p) => p.length > 1).sort((a, b) => b.length - a.length);
  return text.split('\n').map((line) => {
    const taken: string[] = []; let shown = line;
    for (const p of aside) if (shown.includes(p)) { shown = shown.split(p).join(`\uE000${taken.length}\uE001`); taken.push(p); }
    const safe = forReader(g, reader, shown) ?? '[WITHHELD]';
    return taken.length ? safe.replace(/\uE000(\d+)\uE001/g, (m, i) => taken[Number(i)] ?? m) : safe;
  }).join('\n');
}
/** A text on its way to a reader; null = it may not be shown to this reader. */
export function forReader(g: Guarding, reader: Reader, text: string, context: ScanContext = {}, source = 'output', before?: string): string | null {
  // the same short string stands many times in one result (kinds, ids, names): one found clean for this reader, with nothing known about it, is not scanned again
  let clean: Set<string> | undefined; let id = '';
  if (!off && !before && !Object.keys(context).length) { clean = cleanOf(g.policy); id = cleanId(reader, text); if (clean.has(id) || passed.get(g.policy)?.has(id)) return text; if (text.length > 200) clean = undefined; }
  const r = run(g, reader.point, undefined, reader.role, text, context, source, undefined, undefined, before);
  if (clean && r.action === 'allow' && !r.findings.length) { if (clean.size >= 20_000) clean.clear(); clean.add(id); }
  return r.action === 'block' || r.action === 'refuse' ? null : r.text;
}

/** Every string of a result (keys and numbers untouched). For what carries no table and no label: paths, titles, notes, entity names. A string that may not be shown becomes `[WITHHELD]`. */
export function redactStrings<T>(value: T, g: Guarding, reader: Reader, source = 'out'): T {
  if (typeof value === 'string') return (forReader(g, reader, value, {}, `${source}:${value.length}`) ?? '[WITHHELD]') as T;
  if (Array.isArray(value)) return value.map((v, i) => redactStrings(v, g, reader, `${source}.${i}`)) as T;
  if (!value || typeof value !== 'object') return value;
  const out: Record<string | symbol, unknown> = { ...(value as Record<string, unknown>) };
  for (const [k, v] of Object.entries(out as Record<string, unknown>)) out[k] = redactStrings(v, g, reader, `${source}.${k}`);
  return out as T;
}

/** What of a text this reader is not shown, with its class: what a name or an id derived from the text must not repeat. Not counted. */
export function maskedSpans(g: Guarding, reader: Reader, text: string, context: ScanContext = {}): Array<{ start: number; end: number; value: string; class: DataClass; kind: string }> {
  if (off || !text) return [];
  const r = guard(text, reader.point, undefined, reader.role, context, { policy: g.policy });
  if (r.action === 'refuse') return [{ start: 0, end: text.length, value: text, class: 'secret', kind: 'withheld' }];
  return r.findings.filter((f) => f.released === true || f.site === true || actionFor(g.policy, reader.point, f, context, reader.role) !== 'allow').map((f) => ({ start: f.start, end: f.end, value: text.slice(f.start, f.end), class: f.class, kind: f.kind }));
}

/** The labels a metadata field is read under, by its name. */
export type FieldLabels = (field: string) => readonly string[];
export function fieldLabels(cfg: LibrarianConfig, corpus: CorpusConfig | undefined): FieldLabels {
  const fields = corpus ? resolveMetadata(cfg, corpus)?.fields : undefined;
  return (name) => fields?.find((f) => f.name === name)?.labels ?? [];
}
/** A metadata field is a DECLARED COLUMN: its name is the header, or else a label it is read under ("wifi", read after "Wifi password"). */
function headerOf(g: Guarding, field: string, labels: FieldLabels): string {
  const names = [field, field.replace(/_/g, ' '), ...labels(field)].map(normalizeHeader);
  const columns = new Set(g.policy.labels.flatMap((l) => (l.match.column === undefined ? [] : [l.match.column].flat())).map(normalizeHeader));
  const declared = names.filter((h) => columns.has(h) || !!headerClass(h));
  return declared.find((h) => headerClass(h)?.rule !== 'secret.code') ?? declared[0] ?? normalizeHeader(field);   // (the strictest of them)
}
/** The metadata of a document as this reader may see it: every value is guarded under its field's header. The names of fields and the sources are left as they are. */
export function guardMeta<T extends object>(meta: T, g: Guarding, reader: Reader, labels: FieldLabels, context: ScanContext, source: string): T {
  const value = (field: string, v: string): string => forReader(g, reader, v, { ...context, column: headerOf(g, field, labels) }, `${source}:meta.${field}`) ?? '[WITHHELD]';
  return Object.fromEntries(Object.entries(meta).map(([k, v]) => [k,
    k === 'provenance' || k === 'placeholders' || k === 'patternMiss' ? v
      : k === 'raw' && v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, string>).map(([f, x]) => [f, value(f, x)]))
        : typeof v === 'string' ? value(k, v) : v])) as T;
}

/** The rows of `documents` as this reader may see them: metadata under its fields' names, then every string. */
export function guardDocuments<T extends { corpus: string; meta?: object }>(rows: readonly T[], cfg: LibrarianConfig, g: Guarding, reader: Reader): T[] {
  if (off) return [...rows];
  const labels = new Map<string, FieldLabels>();
  const of = (id: string): FieldLabels => { let l = labels.get(id); if (!l) labels.set(id, (l = fieldLabels(cfg, cfg.corpora.find((c) => c.id === id)))); return l; };
  return redactStrings(rows.map((r, i) => (r.meta ? { ...r, meta: guardMeta(r.meta, g, reader, of(r.corpus), { library: r.corpus }, `documents.${i}`) } : r)), g, reader, 'documents');
}

/** The policy in force, for `status` and `doctor`: the file (or `built in`), its revision, the rule set, and why it cannot be used when it cannot. */
export interface PolicyInForce { policy: string; revision: number | null; rules: string; projectFile?: string; projectRevision?: number; problem?: string }
export function policyInForce(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): PolicyInForce {
  const home = env.CORTEX_HOME || env.HOME || os.homedir(); const p = loadPolicy({ home, cwd, env });
  const project = path.resolve(cwd, '.cortex', 'redaction.policy.json'); const files = p.files.map((f) => path.resolve(f));
  const user = files.find((f) => f !== project || p.projectRevision === undefined);
  return { policy: user ?? 'built in', revision: p.revision, rules: p.rules, ...(p.projectRevision !== undefined ? { projectFile: project, projectRevision: p.projectRevision } : {}), ...(p.invalid !== undefined ? { problem: p.invalid } : {}) };
}
export const formatPolicyInForce = (p: PolicyInForce): string => (p.problem !== undefined
  ? `redaction policy: NOT USABLE (${p.problem}): nothing is sent to a hosted model or returned to an agent until it is fixed; rule set ${p.rules}`
  : `redaction policy: ${p.policy}${p.revision === null ? '' : `, revision ${p.revision}`}${p.projectFile ? `; tightened by the project file ${p.projectFile}, revision ${p.projectRevision}` : ''}; rule set ${p.rules}`);

/** The libraries whose folders this reader is not told: an agent's reader is a hosted model, and a library marked `sensitive` is named to it and said to be so, no more. Empty for a person. */
export function hiddenLibraries(cfg: LibrarianConfig, reader: Reader): ReadonlySet<string> {
  return new Set(reader.point === 'agent' ? cfg.corpora.filter((c) => c.sensitive === true).map((c) => c.id) : []);
}
/** A printed text without the folders of those libraries, wherever one still stands (a configuration file inside the folder, a note). */
export function withoutFolders(text: string, cfg: LibrarianConfig, hidden: ReadonlySet<string>): string {
  const folders = cfg.corpora.filter((c) => hidden.has(c.id)).flatMap((c) => [c.root, ...c.paths]).filter((x): x is string => typeof x === 'string' && x.length > 3).sort((a, b) => b.length - a.length);
  return folders.reduce((t, f) => t.split(f).join('<sensitive library>'), text);
}

export const sourceKey = (h: Pick<Hit, 'corpus' | 'rel' | 'start'>): string => `${h.corpus}|${h.rel}|${h.start}`;

/** What is known about ONE passage. Every route builds it here, from the same parts: its library (and whether that is marked sensitive), its path, the FULL heading path with every ancestor, its metadata, and what stood above it. */
export function passageContext(p: { library: string; path: string; heading?: string; headingPath?: string[]; department?: string; documentClass?: string; sensitive?: boolean; above?: string; within?: Within[] }): ScanContext {
  const headings = p.headingPath ?? (p.heading ? p.heading.split(' › ') : []);
  return { library: p.library, path: p.path, ...(headings.length ? { headings } : {}), ...(p.department ? { department: p.department } : {}), ...(p.documentClass ? { documentClass: p.documentClass } : {}), ...(p.sensitive === true ? { librarySensitive: true } : {}), ...(p.above !== undefined ? { above: p.above } : {}), ...(p.within !== undefined ? { within: p.within } : {}) };
}

/** What is known about a passage: its library (and whether that library is marked sensitive), its path, headings and metadata. */
export function hitContext(h: Pick<Hit, 'corpus' | 'rel' | 'heading' | 'loc' | 'meta'> & { [ABOVE]?: string; [WHOLE]?: PassageOf }, corpus?: Pick<CorpusConfig, 'sensitive'>): ScanContext {
  const of = h[WHOLE]; const within = off || !of ? undefined : withinOf(of.chunks, of.chunk);
  return passageContext({ library: h.corpus, path: h.rel, heading: h.heading, ...(h.loc?.headingPath ? { headingPath: h.loc.headingPath } : {}), ...(h.meta?.department ? { department: h.meta.department } : {}), ...(h.meta?.class ? { documentClass: h.meta.class } : {}), ...(corpus?.sensitive === true ? { sensitive: true } : {}), ...(h[ABOVE] !== undefined ? { above: h[ABOVE] } : {}), ...(within ? { within } : {}) });
}
/** The context of what stands BESIDE a passage (its heading, citation, title): the labels above the passage are not labels over these. */
export const beside = ({ headings: _h, above: _a, within: _w, ...c }: ScanContext): ScanContext => c;

/** Who a passage goes to: a reader, or a model at a destination. */
export type Who = Reader | { model: Destination };
/** A passage as a route holds it: its heading trail and its text, APART. A route that sends them as one string joins them after the guard, never before (the guard would read the trail as the passage's first line). */
export interface PassageParts { heading?: string; text: string; /** (to a reader) the lines of the document directly above the text: read for scope only, never returned */ before?: string; /** (to a model) who reads what comes back: what they may not see has no way back */ reader?: Reader }
export interface MaskedPassage { heading: string; text: string; /** it may not go there */ blocked?: true; /** no request may be made at all, and why */ refused?: string }
/** WHAT IS MASKED IN A PASSAGE, for a reader or for a model: the ONE function every route calls (index-time embedding, rerank, the answer model, MCP, HTTP, the command line), with the context of `passageContext`. The text is
 *  guarded with everything that stands above it; the heading is guarded as a heading, its own words only, one trail part at a time. */
export function maskPassage(g: Guarding, who: Who, passage: PassageParts, context: ScanContext, source: string, tokens?: TokenMap): MaskedPassage {
  let blocked: true | undefined; let refused: string | undefined;
  const one = (text: string, c: ScanContext, before?: string): string => {
    if ('model' in who) { const r = forModel(g, who.model, text, c, source, tokens, passage.reader); refused ??= r.refused; blocked ||= r.blocked; return r.text; }
    const r = forReader(g, who, text, c, source, before); if (r === null) { blocked = true; return ''; } return r;
  };
  const text = one(passage.text, context, passage.before);
  const heading = passage.heading ? passage.heading.split(' › ').map((part) => one(part, beside(context))).join(' › ') : '';
  return { heading, text, ...(blocked ? { blocked } : {}), ...(refused !== undefined ? { refused } : {}) };
}

export interface RedactTextOptions {
  /** who the text goes to: `agent` (a program that hands it to a hosted model), `terminal` (a person reading), `person` (a key holder over HTTP, with its `role`) */ reader: Reader;
  /** what stands above the text: its heading (or heading path, `A › B`), the name of its file, and `before`, the lines that stand directly above it in its document (any length). `before` is read for scope only: a password label or list in it reaches into the text as in place; it is never returned or counted */ context?: { heading?: string; fileName?: string; before?: string };
  /** a person at a page only (`reader.point` 'terminal'; ignored for every other reader): also return `items`, one for every masked place */ items?: boolean;
  /** a person at a page only (ignored for every other reader): the text as it is PRINTED for publishing: the policy's `published` row, never looser than what the person is shown. Short codes and personal details are masked */ publish?: boolean;
  /** a policy as its file holds it (`nexus.redaction-policy/1`), used INSTEAD of the policy files; unset = the policy the librarian reads. `cleared` (only here: a policy FILE may not hold it) = a named person has looked at
   *  the lead-ins `redaction.openers` reported and says these sentences open no password list. `{ cleared }` alone keeps the policy the librarian reads. `approved` (only here too) = the items two named people approved for printing; it implies `publish`. `{ approved }` alone keeps the policy the librarian reads */ policy?: PolicyFile & { cleared?: readonly Clearance[]; approved?: readonly Approval[] } | { cleared?: readonly Clearance[]; approved?: readonly Approval[] };
}
/** `text` = what this reader may see ('' when it may not see the text at all); `redaction` only when something was masked or withheld. */
export interface RedactedText { text: string; redaction?: RedactionNotice
  /** only with `items: true` for a person: one for every masked place, in text order */ items?: Item[];
  /** only when the caller gave `policy.approved`: what was printed in the clear and by whom, and what was not applied and why */ approvals?: Approvals }
const READERS: readonly string[] = ['agent', 'terminal', 'person'];
/** Why a policy handed over by the caller cannot be used: each problem with the field it is about and what is allowed. A field's VALUE is never quoted, and nothing of the text. */
function policyWhy(policy: unknown, problems: readonly string[]): string {
  const named = problems.slice(0, 3).map((p) => {
    if (p === 'the file is not a JSON object') return 'policy is not an object';
    const extra = /^the file has a field that is not part of the schema \(allowed: (.*)\)$/.exec(p); if (!extra) return `policy.${p}`;
    const allowed = extra[1]!.split(', '); const names = Object.keys(policy as object).filter((k) => !allowed.includes(k) && /^[$A-Za-z_][\w$-]{0,40}$/.test(k)).slice(0, 3);
    return `${names.length ? names.map((k) => `policy.${k}`).join(', ') : 'a field of the policy'} is not part of the schema (allowed: ${extra[1]})`;
  });
  return named.join('; ') + (problems.length > 3 ? `; and ${problems.length - 3} more` : '');
}
/** `policy.cleared` as a list of `{ opener, by }`, or why it is not one. */
function clearancesOf(given: unknown): { cleared: Clearance[]; problem?: string } {
  if (given === undefined) return { cleared: [] };
  if (!Array.isArray(given)) return { cleared: [], problem: 'cleared must be a list of { opener, by }' };
  const out: Clearance[] = [];
  for (const [i, c] of (given as unknown[]).entries()) {
    const o = (c ?? {}) as { opener?: unknown; by?: unknown };
    if (typeof o.opener !== 'string' || !o.opener.trim()) return { cleared: [], problem: `cleared[${i}].opener must be the id of an opener` };
    // (a name a reader can see: at least one letter or digit that is shown)
    if (typeof o.by !== 'string' || !/[\p{L}\p{N}]/u.test(o.by.replace(/\p{Default_Ignorable_Code_Point}/gu, ''))) return { cleared: [], problem: `cleared[${i}].by must be the name of the person who cleared it (at least one letter or digit)` };
    out.push({ opener: o.opener, by: o.by.trim() });
  }
  return { cleared: out };
}
/** THE RULES FOR A TEXT THE CALLER RENDERS ITSELF (a page that shows a document, a check before a text is sent to a hosted model): `maskPassage` on that text, with the same context, reader and notice. The heading
 *  labels what stands under it and is not part of the result; `context.before` is read the same way. Throws for a reader that is none of the three. */
export function redactText(text: string, options: RedactTextOptions): RedactedText {
  const { reader, context } = options;
  let policy = options.policy as PolicyFile | undefined; let given: unknown; let approved: unknown;
  if (policy && typeof policy === 'object' && ('cleared' in policy || 'approved' in policy)) {
    const { cleared: c, approved: a, ...rest } = policy as PolicyFile & { cleared?: unknown; approved?: unknown };
    if ('cleared' in policy) given = c ?? null; if ('approved' in policy) approved = a ?? null;
    policy = Object.keys(rest).length ? (rest as PolicyFile) : undefined;
  }
  const clearances = clearancesOf(given);
  // A PERSON AT A PAGE is the one reader who is given items, the printed form and approvals
  const person = reader?.point === 'terminal'; const approvals = readApprovals(approved);
  if (!READERS.includes(reader?.point)) { const given: unknown = reader?.point; throw new TypeError(`redactText: reader.point: ${typeof given === 'string' && /^[\w-]{1,40}$/.test(given) ? `"${given}"` : 'the value given'} is not one of ${READERS.join(', ')}`); }
  const problems = [...(clearances.problem ? [clearances.problem] : []), ...(policy === undefined ? [] : policyProblems(policy))];
  const g: Guarding = policy === undefined && !problems.length ? guarding() : { policy: problems.length ? invalidPolicy(problems[0]!) : buildPolicy(policy!), tally: new Tally() };
  g.openers = { cleared: problems.length ? [] : clearances.cleared };
  const usable = !problems.length && g.policy.invalid === undefined;
  if (person && (options.items === true || options.publish === true || approved !== undefined)) g.page = { printed: options.publish === true || approved !== undefined, approved: usable ? approvals.usable : [] };
  const m = maskPassage(g, reader, { text, ...(context?.before ? { before: context.before } : {}) }, passageContext({ library: '', path: context?.fileName ?? '', ...(context?.heading ? { heading: context.heading } : {}) }), 'redactText');
  let redaction = noticeOf(g);
  // a text that is withheld, or a policy that cannot be used: no clearance was applied, and the result says so
  const unapplied = clearances.cleared.length && (m.blocked || problems.length) ? (m.blocked ? ('withheld' as const) : ('policy_not_usable' as const)) : undefined;
  const found = m.blocked ? undefined : g.openers.found; const lifted: Cleared[] | undefined = unapplied ? clearances.cleared.map((c) => ({ opener: c.opener, by: c.by, lifted: 0, applied: false, reason: unapplied })) : g.openers.lifted;
  if (found || lifted) {
    const counts = g.tally.counts();
    // one sentence accounts for the listed lines: the notice names it
    const sentences = (found ?? []).filter((o) => o.kind === 'sentence'); const listed = counts.masked.secret?.['listed'] ?? 0;
    const one = sentences.length === 1 && listed > 0 && sentences[0]!.masks >= listed ? sentences[0]! : undefined;
    const said = [redaction?.sentence, one ? `${listed} ${listed === 1 ? 'line was' : 'lines were'} masked because line ${one.line} reads like the start of a password list.` : undefined,
      ...(lifted ?? []).filter((c) => c.lifted).map((c) => `${c.lifted} ${c.lifted === 1 ? 'line is' : 'lines are'} shown because ${c.by} cleared a lead-in.`),
      lifted?.some((c) => c.reason === 'not_reported') ? 'A clearance was not applied because the text changed or is another text.' : undefined,
      lifted?.some((c) => c.reason === 'not_a_sentence') ? 'A clearance was not applied because a label or a heading cannot be cleared.' : undefined,
      unapplied ? 'A clearance was not applied.' : undefined].filter(Boolean).join(' ');
    redaction = { policyRevision: g.policy.revision, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, ...redaction, sentence: said, ...(found ? { openers: found } : {}), ...(lifted ? { cleared: lifted } : {}) };
  }
  if (problems.length) {
    const why = `the redaction policy cannot be used (${policyWhy(policy ?? {}, problems)})`; const counts = g.tally.counts();
    const sentence = m.blocked ? `The text is withheld: ${why}.${unapplied ? ' A clearance was not applied.' : ''}` : `${redaction ? `${redaction.sentence} ` : ''}Note: ${why}; the built-in rules were applied.`;
    redaction = { policyRevision: null, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, ...redaction, sentence, problem: why };
  }
  // a policy FILE that tried to use site rules or switched-off defaults and cannot be used: the result says so, also where nothing was masked
  if (!problems.length && g.policy.extended && g.policy.invalid !== undefined) {
    const why = `the redaction policy cannot be used (${g.policy.invalid})`; const counts = g.tally.counts();
    redaction = { policyRevision: null, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, ...redaction, sentence: redaction?.sentence ?? `Note: ${why}; the built-in rules were applied.`, problem: why };
  }
  const items = person && options.items === true ? (m.blocked ? [] : (g.page?.items ?? [])) : undefined;
  let result: Approvals | undefined;
  if (approved !== undefined) {
    const printed = m.blocked ? [] : (g.page?.unmasked ?? []); const done = new Set(printed.map((p) => p.item));
    const why: NotAppliedReason | undefined = !person ? 'not_a_person' : m.blocked ? 'withheld' : !usable ? 'policy_not_usable' : undefined;
    const sure = new Set((g.page?.items ?? []).filter((i) => !i.approvable).map((i) => i.id));
    const rest: NotApplied[] = approvals.usable.filter((a) => !done.has(a.item)).map((a) => ({ item: a.item, reason: why ?? (sure.has(a.item) ? 'not_approvable' : 'unknown_item') }));
    result = { printed, notApplied: [...approvals.notApplied, ...rest] };
  }
  return { text: m.blocked ? '' : m.text, ...(redaction ? { redaction } : {}), ...(items ? { items } : {}), ...(result ? { approvals: result } : {}) };
}

/** A policy a caller hands to `listRedactionRules` or `testRedactionRule`, built and checked; throws nothing of its values. */
function handed(policy: unknown): { policy: Policy } | { why: string } {
  const problems = policyProblems(policy);
  return problems.length ? { why: policyWhy(policy, problems) } : { policy: buildPolicy(policy as PolicyFile) };
}

/** THE RULES IN FORCE under a policy (a policy file's content; unset = the policy files the librarian reads): every built-in rule with `on`, then the site rules and the declared labels. Each has an invented `example`.
 *  Throws for a policy object that cannot be used. A policy FILE that cannot be used gives the built-in rules (`status` says why). */
export function listRedactionRules(policy?: PolicyFile): RuleInfo[] {
  if (policy === undefined) return listRules(guarding().policy);
  const h = handed(policy); if ('why' in h) throw new TypeError(`listRedactionRules: the redaction policy cannot be used (${h.why})`);
  return listRules(h.policy);
}

/** A DRY RUN of a candidate site rule: the items it would ADD to a text as it is printed, or why the rule is refused. No file is read or written: `policy` unset = the built-in defaults. A rule of the policy with the same id
 *  is replaced by the candidate (a change). */
export function testRedactionRule(rule: unknown, text: string, options: { policy?: PolicyFile } = {}): { items: Item[] } | { refused: string } {
  const problem = siteRuleProblem(rule); if (problem) return { refused: problem };
  const base = options.policy ?? { schema: 'nexus.redaction-policy/1', revision: 0 };
  const before = handed(base); if ('why' in before) return { refused: `the policy cannot be used (${before.why})` };
  const others = (base.site_rules ?? []).filter((r) => r.id !== (rule as SiteRule).id);
  const after = handed({ ...base, site_rules: [...others, rule as SiteRule] }); if ('why' in after) return { refused: after.why };
  const run = (policy: Policy): Item[] => guard(text, 'published', undefined, undefined, {}, { policy, items: {} }).items ?? [];
  const covered = new Uint8Array(text.length); for (const i of run(buildPolicy({ ...base, site_rules: others }))) covered.fill(1, i.start, i.end);
  return { items: run(after.policy).filter((i) => covered.subarray(i.start, i.end).includes(0)) };
}

/** The citation of an extracted document, composed from parts that have passed the guard (the file's path, the heading trail, the sheet): undefined for a passage without one. */
export function guardedCite(g: Guarding, who: Who, h: Pick<Hit, 'rel' | 'loc' | 'cite'>, context: ScanContext, source: string, tokens?: TokenMap): { cite: string; rel: string; loc: NonNullable<Hit['loc']> } | undefined {
  if (h.cite === undefined || !h.loc) return undefined;
  const part = (text: string): string => maskPassage(g, who, { text }, beside(context), source, tokens).text || '[WITHHELD]';
  const rel = part(h.rel); const loc = { ...h.loc, ...(h.loc.headingPath ? { headingPath: h.loc.headingPath.map(part) } : {}), ...(h.loc.sheet !== undefined ? { sheet: part(h.loc.sheet) } : {}) };
  return { cite: formatCite(rel, loc), rel, loc };
}

/** The passage as this reader may see it (text, heading, citation, metadata), or null when it is withheld. `rel` and `file` stay as they are, so the original can still be opened; the faces mask them in what they print. */
export function guardHit(h: Hit, g: Guarding, reader: Reader, corpus?: Pick<CorpusConfig, 'sensitive'>, labels: FieldLabels = () => []): Hit | null {
  if (off) return h;
  const context = hitContext(h, corpus); const source = sourceKey(h);
  const m = maskPassage(g, reader, { heading: h.heading, text: h.text }, context, source); if (m.blocked) return null;
  const cited = guardedCite(g, reader, h, context, source);
  const cite = cited ? composed(g, reader, cited.cite) : h.cite;
  // the heading trail of an extracted document is text of the document too (it goes into hints and `open` records)
  let open = h.open ? redactStrings(h.open, g, reader, source) : undefined;
  if (open && cited) { const hint = openAt(cited.loc).hint; if (openAt(h.loc!).hint === h.open!.hint) open = { ...open, hint: composed(g, reader, hint) }; }
  const kept = <T>(v: T): T => (typeof v === 'string' ? (alreadyMasked(g, reader, v) as T) : v && typeof v === 'object' ? (Object.values(v).forEach(kept), v) : v);
  const meta = h.meta ? guardMeta(h.meta, g, reader, labels, context, source) : undefined;
  // (provenance, placeholders and patternMiss are not guarded by field: the later string pass still reads them)
  if (meta) for (const [k, v] of Object.entries(meta as Record<string, unknown>)) if (k !== 'provenance' && k !== 'placeholders' && k !== 'patternMiss') kept(v);
  return { ...h, text: kept(m.text), heading: h.heading ? kept(m.heading) : h.heading, ...(cite !== undefined ? { cite } : {}), ...(h.loc && cited ? { loc: { ...h.loc, ...(cited.loc.headingPath ? { headingPath: cited.loc.headingPath } : {}) } } : {}), ...(open ? { open } : {}), ...(meta ? { meta } : {}) };
}

/** What was masked or withheld so far, or undefined when nothing was. */
export const noticeOf = (g: Guarding): RedactionNotice | undefined => { const counts = g.tally.counts(); return isQuiet(counts) ? undefined : notice(counts, g.policy); };

/** What the reader is told when every passage found was withheld. */
export const withheldSentence = (g: Guarding): string => (g.policy.invalid !== undefined
  ? `The passages found are withheld: the redaction policy cannot be used (${g.policy.invalid}).`
  : 'The passages found are withheld from this reader (a library marked sensitive, or the redaction policy): an agent does not get them; a person gets them from the nexus-librarian command line.');
