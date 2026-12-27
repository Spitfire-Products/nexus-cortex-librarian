// COPIED from packages/redact/src/policy.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** The policy `nexus.redaction-policy/1`: its shape, its strict check, the built-in actions, the rule that a project file may only TIGHTEN, and which destinations are local or allowed.
 *  Pure: reading the files is node.ts. No message made here holds a value of the file: a problem names the field. */
import { RULES_VERSION, type Allow } from './rules.js';
import { canDisableRule, CODE_RULE, DEFAULT_RULE_IDS, isCodeTier, LISTED_RULE } from './catalogue.js';
import { siteRulesProblems, type DisabledDefault, type SiteRule } from './site.js';
import type { Action, DataClass, Destination, Finding, PointName, ScanContext } from './types.js';

export const POLICY_SCHEMA = 'nexus.redaction-policy/1';
export { CODE_RULE, LISTED_RULE, isCodeTier };

type Names = string | string[];
export interface LabelMatch { library?: Names; folder?: Names; heading?: Names; department?: Names; documentClass?: Names; column?: Names; words?: Names; /** `table.column` of a database: kept for the ontology, not applied here */ tableColumn?: Names }
export interface Label { name: string; class: DataClass; match: LabelMatch; /** used when it is stricter than the action of the class */ action?: Action }
export interface Exception { label?: string; class?: DataClass; library?: string; department?: string; point: PointName; action: Action; by: string; at: string; reason: string; expiry?: string }
export type ActionTable = Partial<Record<PointName, Partial<Record<DataClass, Action>>>>;
export interface PolicyFile {
  schema: string; revision: number; rules?: string; actions?: ActionTable; hostedProviders?: string[]; localModels?: string[]; labels?: Label[]; exceptions?: Exception[];
  roles?: Record<string, string[]>; allow?: Allow; pictures?: { libraries?: string[]; documents?: string[] };
  /** rules of the site: they only add masks, for every reader */ site_rules?: SiteRule[];
  /** built-in rules the site switched off: for a person and for a printed text only */ disabled_defaults?: DisabledDefault[];
}

/** The policy in force. */
export interface Policy {
  /** the revision of the user's file; null = the built-in defaults */ revision: number | null;
  /** only when a project file applies */ projectRevision?: number;
  rules: string; actions: ActionTable; /** what a project file asks for: applied only where stricter */ projectActions: ActionTable;
  hostedProviders?: string[]; localModels: string[]; labels: Array<Label & { fromProject?: true }>; exceptions: Exception[]; roles: Record<string, string[]>; allow: Allow; pictures: { libraries?: string[]; documents?: string[] };
  /** set when a policy could not be used: hosted requests are refused; everything else runs on the built-in defaults */ invalid?: string;
  /** entries of the files that were not applied, by field name */ warnings: string[];
  /** only where the policy has them */ siteRules?: SiteRule[]; disabled?: string[];
  /** an invalid policy that used `site_rules` or `disabled_defaults`: the notice says that it was not used */ extended?: true;
}

export const CLASSES: readonly DataClass[] = ['secret', 'personal', 'sensitive'];
export const POINTS: readonly PointName[] = ['ingest', 'index', 'hosted', 'local', 'person', 'published', 'log', 'agent', 'terminal', 'fixture'];
export const STRICTNESS: Record<Action, number> = { allow: 0, tokenise: 1, mask: 2, block: 3, refuse: 4 };
export const stricter = (a: Action, b: Action): Action => (STRICTNESS[b] > STRICTNESS[a] ? b : a);

const row = (secret: Action, personal: Action, sensitive: Action): Record<DataClass, Action> => ({ secret, personal, sensitive });
export const DEFAULT_ACTIONS: Readonly<Record<PointName, Readonly<Record<DataClass, Action>>>> = {
  ingest: row('allow', 'allow', 'allow'),
  index: row('mask', 'allow', 'allow'),
  hosted: row('mask', 'mask', 'block'),
  local: row('mask', 'allow', 'allow'),
  person: row('mask', 'mask', 'mask'),
  published: row('mask', 'mask', 'allow'),
  log: row('mask', 'mask', 'mask'),
  agent: row('mask', 'mask', 'block'),
  terminal: row('mask', 'allow', 'allow'),
  fixture: row('refuse', 'refuse', 'refuse'),
};

export function defaultPolicy(): Policy { return { revision: null, rules: RULES_VERSION, actions: {}, projectActions: {}, localModels: [], labels: [], exceptions: [], roles: {}, allow: {}, pictures: {}, warnings: [] }; }
/** A policy that could not be used: the defaults, with hosted requests refused. */
export function invalidPolicy(reason: string): Policy { return { ...defaultPolicy(), invalid: reason }; }

// ---- the strict check -----------------------------------------------------------------------------------------------------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 500;
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
const ACTIONS = Object.keys(STRICTNESS);
const HOST_PORT = /^(?:\[[0-9a-fA-F:.]+\]|[A-Za-z0-9][A-Za-z0-9._-]*):\d{1,5}$/;
const DAY = /^\d{4}-\d{2}-\d{2}/;

/** Does a parsed file try to use what 0.15.0 added? */
export const usesExtensions = (doc: unknown): boolean => isObject(doc) && Object.keys(doc).some((k) => /^(?:site|disabled)/i.test(k));

/** The problems of a parsed policy file, each naming a field and never a value; an empty list = the file can be used. */
export function policyProblems(doc: unknown): string[] {
  const out: string[] = [];
  if (!isObject(doc)) return ['the file is not a JSON object'];
  const only = (o: Record<string, unknown>, keys: readonly string[], at: string): void => { if (Object.keys(o).some((k) => !keys.includes(k))) out.push(`${at} has a field that is not part of the schema (allowed: ${keys.join(', ')})`); };
  // (the two fields of 0.15.0 are named in the message only where the file tries to use them: an older file is answered word for word as before)
  only(doc, ['$schema', 'schema', 'revision', 'rules', 'actions', 'hostedProviders', 'localModels', 'labels', 'exceptions', 'roles', 'allow', 'pictures', ...(usesExtensions(doc) ? ['site_rules', 'disabled_defaults'] : [])], 'the file');
  if (doc['site_rules'] !== undefined) out.push(...siteRulesProblems(doc['site_rules']));
  const disabled = doc['disabled_defaults'];
  if (disabled !== undefined) {
    if (!Array.isArray(disabled) || disabled.length > 100) out.push('disabled_defaults must be a list of at most 100 entries');
    else disabled.forEach((d, i) => {
      if (!isObject(d)) { out.push(`disabled_defaults[${i}] must be an object`); return; }
      only(d, ['rule', 'by', 'at'], `disabled_defaults[${i}]`);
      if (!DEFAULT_RULE_IDS.includes(d['rule'] as string)) out.push(`disabled_defaults[${i}].rule must be the id of a built-in rule`);
      else if (!canDisableRule(d['rule'] as string)) out.push(`disabled_defaults[${i}].rule names a rule that cannot be switched off (it finds sure passwords and keys)`);
      for (const k of ['by', 'at'] as const) if (!isText(d[k])) out.push(`disabled_defaults[${i}].${k} is required`);
    });
  }
  if (doc['schema'] !== POLICY_SCHEMA) out.push(`schema must be "${POLICY_SCHEMA}"`);
  if (!Number.isInteger(doc['revision']) || (doc['revision'] as number) < 0) out.push('revision must be a whole number');
  if (doc['rules'] !== undefined && doc['rules'] !== RULES_VERSION) out.push(`rules must be "${RULES_VERSION}" (this version knows no other rule set)`);
  const actions = doc['actions'];
  if (actions !== undefined) {
    if (!isObject(actions)) out.push('actions must be an object: point, then class, then action');
    else for (const [point, byClass] of Object.entries(actions)) {
      if (!(POINTS as readonly string[]).includes(point) || !isObject(byClass)) { out.push(`actions has a point that is not one of ${POINTS.join(', ')}`); continue; }
      for (const [cls, a] of Object.entries(byClass)) if (!(CLASSES as readonly string[]).includes(cls) || !ACTIONS.includes(a as string)) out.push(`actions.${point} must map a class (${CLASSES.join(', ')}) to an action (${ACTIONS.join(', ')})`);
    }
  }
  if (doc['hostedProviders'] !== undefined && !isTexts(doc['hostedProviders'])) out.push('hostedProviders must be a list of names');
  if (doc['localModels'] !== undefined && (!isTexts(doc['localModels']) || !(doc['localModels'] as string[]).every((x) => HOST_PORT.test(x)))) out.push('localModels must be a list of host:port');
  const labels = doc['labels'];
  if (labels !== undefined) {
    if (!Array.isArray(labels)) out.push('labels must be a list');
    else labels.forEach((l, i) => {
      if (!isObject(l)) { out.push(`labels[${i}] must be an object`); return; }
      only(l, ['name', 'class', 'match', 'action'], `labels[${i}]`);
      if (!isText(l['name']) || /[\[\]\n]/.test(l['name'] as string)) out.push(`labels[${i}].name must be a short text without brackets`);
      if (!(CLASSES as readonly string[]).includes(l['class'] as string)) out.push(`labels[${i}].class must be one of ${CLASSES.join(', ')}`);
      if (l['action'] !== undefined && !ACTIONS.includes(l['action'] as string)) out.push(`labels[${i}].action must be one of ${ACTIONS.join(', ')}`);
      const m = l['match'];
      if (!isObject(m) || !Object.keys(m).length) { out.push(`labels[${i}].match must name at least one thing to match`); return; }
      only(m, ['library', 'folder', 'heading', 'department', 'documentClass', 'column', 'words', 'tableColumn'], `labels[${i}].match`);
      for (const v of Object.values(m)) if (!(isText(v) || (isTexts(v) && v.length > 0))) { out.push(`labels[${i}].match values must be a text or a list of texts`); break; }
    });
  }
  const exceptions = doc['exceptions'];
  if (exceptions !== undefined) {
    if (!Array.isArray(exceptions)) out.push('exceptions must be a list');
    else exceptions.forEach((e, i) => {
      if (!isObject(e)) { out.push(`exceptions[${i}] must be an object`); return; }
      only(e, ['label', 'class', 'library', 'department', 'point', 'action', 'by', 'at', 'reason', 'expiry'], `exceptions[${i}]`);
      for (const k of ['by', 'at', 'reason'] as const) if (!isText(e[k])) out.push(`exceptions[${i}].${k} is required`);
      for (const k of ['label', 'library', 'department'] as const) if (e[k] !== undefined && !isText(e[k])) out.push(`exceptions[${i}].${k} must be a text`);
      if (e['class'] !== undefined && !(CLASSES as readonly string[]).includes(e['class'] as string)) out.push(`exceptions[${i}].class must be one of ${CLASSES.join(', ')}`);
      if (e['label'] === undefined && e['class'] === undefined) out.push(`exceptions[${i}] needs a label or a class`);
      if (!(POINTS as readonly string[]).includes(e['point'] as string)) out.push(`exceptions[${i}].point must be one of ${POINTS.join(', ')}`);
      if (!ACTIONS.includes(e['action'] as string)) out.push(`exceptions[${i}].action must be one of ${ACTIONS.join(', ')}`);
      if (e['expiry'] !== undefined && (!isText(e['expiry']) || !DAY.test(e['expiry']) || Number.isNaN(Date.parse(e['expiry'])))) out.push(`exceptions[${i}].expiry must be a date, YYYY-MM-DD`);
    });
  }
  const roles = doc['roles'];
  if (roles !== undefined && (!isObject(roles) || !Object.values(roles).every(isTexts))) out.push('roles must map a role to a list of classes or label names');
  const allow = doc['allow'];
  if (allow !== undefined) {
    if (!isObject(allow)) out.push('allow must be an object');
    else { only(allow, ['mailDomains', 'roleMailboxes', 'departmentNumbers', 'phrases'], 'allow'); for (const v of Object.values(allow)) if (!isTexts(v)) { out.push('allow values must be lists of texts'); break; } }
  }
  const pictures = doc['pictures'];
  if (pictures !== undefined) {
    if (!isObject(pictures)) out.push('pictures must be an object');
    else { only(pictures, ['libraries', 'documents'], 'pictures'); for (const v of Object.values(pictures)) if (!isTexts(v)) { out.push('pictures values must be lists of texts'); break; } }
  }
  return [...new Set(out)];
}

// ---- putting the files together ---------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The policy in force from the user's (or the named) file and a project file, both already checked. The project file only tightens: its labels are added, its actions count only where stricter, its provider list only narrows,
 *  and its `localModels`, `exceptions`, `roles`, `allow` and `pictures` are not applied. A secret can never be loosened by either file. */
export function buildPolicy(user?: PolicyFile, project?: PolicyFile): Policy {
  const p = defaultPolicy(); const warnings = p.warnings;
  if (user) {
    p.revision = user.revision;
    if (user.actions) p.actions = user.actions;
    if (user.hostedProviders) p.hostedProviders = [...user.hostedProviders];
    p.localModels = [...(user.localModels ?? [])]; p.labels = [...(user.labels ?? [])]; p.exceptions = [...(user.exceptions ?? [])];
    p.roles = user.roles ?? {}; p.allow = user.allow ?? {}; p.pictures = user.pictures ?? {};
    if (user.site_rules?.length) p.siteRules = [...user.site_rules];
    if (user.disabled_defaults?.length) p.disabled = [...new Set(user.disabled_defaults.map((d) => d.rule))];
    for (const [point, byClass] of Object.entries(p.actions)) { const a = byClass?.secret; if (a !== undefined && STRICTNESS[a] < STRICTNESS[DEFAULT_ACTIONS[point as PointName].secret]) warnings.push(`actions.${point}.secret is not applied: a secret can only be treated more strictly`); }
    if (p.exceptions.some((e) => e.class === 'secret')) warnings.push('an exception for the class secret is not applied: no exception can send a secret anywhere');
  }
  if (project) {
    p.projectRevision = project.revision; p.projectActions = project.actions ?? {};
    if (project.hostedProviders) p.hostedProviders = p.hostedProviders ? p.hostedProviders.filter((x) => project.hostedProviders!.includes(x)) : [...project.hostedProviders];
    p.labels = [...p.labels, ...(project.labels ?? []).map((l) => ({ ...l, fromProject: true as const }))];
    if (project.site_rules?.length) p.siteRules = [...(p.siteRules ?? []), ...project.site_rules];
    for (const k of ['localModels', 'exceptions', 'roles', 'allow', 'pictures', 'disabled_defaults'] as const) { const v = project[k]; if (v !== undefined && (Array.isArray(v) ? v.length : Object.keys(v).length)) warnings.push(`the project file's ${k} is not applied: a project file may only tighten`); }
  }
  return p;
}

// ---- where a request may go -------------------------------------------------------------------------------------------------------------------------------------------------------------------

function hostPort(url: string): { host: string; port: string } | null {
  try { const u = new URL(url); return { host: u.hostname.toLowerCase().replace(/^\[|\]$/g, ''), port: u.port || (u.protocol === 'https:' ? '443' : '80') }; } catch { return null; }
}
/** In this process, or host:port listed in `localModels` (exactly as written: `localhost` and `127.0.0.1` are two entries). Nothing else is local. */
export function isLocalDestination(policy: Policy, destination: Destination | undefined): boolean {
  if (!destination) return false; if (destination.inProcess === true) return true;
  const d = destination.url ? hostPort(destination.url) : null; if (!d) return false;
  return policy.localModels.some((entry) => { const i = entry.lastIndexOf(':'); return i > 0 && entry.slice(0, i).toLowerCase().replace(/^\[|\]$/g, '') === d.host && entry.slice(i + 1) === d.port; });
}

const PROVIDER_HOSTS: Record<string, (h: string) => boolean> = {
  anthropic: (h) => h === 'api.anthropic.com',
  openai: (h) => h === 'api.openai.com',
  google: (h) => h === 'generativelanguage.googleapis.com' || h === 'aiplatform.googleapis.com' || h.endsWith('-aiplatform.googleapis.com'),
};
/** `hostedProviders` unset = any hosted provider; set = only those (a provider name or a host name). */
export function hostedAllowed(policy: Policy, destination: Destination | undefined): boolean {
  if (!policy.hostedProviders) return true;
  const d = destination?.url ? hostPort(destination.url) : null; if (!d) return false;
  return policy.hostedProviders.some((p) => { const known = PROVIDER_HOSTS[p.toLowerCase()]; return known ? known(d.host) : p.toLowerCase() === d.host; });
}

// ---- the action of one finding ---------------------------------------------------------------------------------------------------------------------------------------------------------------

const same = (a: string | undefined, b: string | undefined): boolean => a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();

/** What happens to one finding at one point. */
export function actionFor(policy: Policy, point: PointName, finding: Pick<Finding, 'class' | 'rule' | 'label' | 'fromProject'>, context: ScanContext = {}, role?: string, now: number = Date.now()): Action {
  const cls = finding.class;
  // the library's own flag is about hosted models and nothing else; no setting and no exception moves it
  if (finding.rule === 'library.sensitive') return point === 'hosted' || point === 'agent' ? 'block' : point === 'log' ? 'mask' : point === 'fixture' ? 'refuse' : 'allow';
  // the second tier may as well be a figure ("alarm code 414"): a person at a terminal is shown it; a model, an agent, a network caller (`person`, unless a role grants it below), a published text and a log are not
  const base = isCodeTier(finding.rule) && point === 'terminal' ? 'allow' : DEFAULT_ACTIONS[point][cls]; const set = policy.actions[point]?.[cls];
  let action: Action = set === undefined ? base : cls === 'secret' ? stricter(base, set) : set;
  const label = finding.label === undefined ? undefined : policy.labels.find((l) => l.name === finding.label && l.class === cls && !!l.fromProject === !!finding.fromProject);
  if (label?.action) action = stricter(action, label.action);
  // the only secrets a role can be granted: the second tier, each by the name of its rule (`"roles": { "serve": ["secret.code", "secret.listed"] }`); never a sure secret
  if (isCodeTier(finding.rule) && point === 'person' && role !== undefined && policy.roles[role]?.includes(finding.rule)) action = 'allow';
  if (cls !== 'secret') {
    const seen = role === undefined ? undefined : policy.roles[role];
    if (seen && point === 'person' && (seen.includes(cls) || (finding.label !== undefined && seen.includes(finding.label)))) action = 'allow';
    if (!finding.fromProject) for (const e of policy.exceptions) {
      if (e.point !== point || e.class === 'secret') continue;
      if (e.label !== undefined && e.label !== finding.label) continue;
      if (e.class !== undefined && e.class !== cls) continue;
      if (e.library !== undefined && !same(e.library, context.library)) continue;
      if (e.department !== undefined && !same(e.department, context.department)) continue;
      if (e.expiry !== undefined && Date.parse(e.expiry) + 86_400_000 <= now) continue;
      action = e.action;
    }
  }
  const floor = policy.projectActions[point]?.[cls];
  return floor === undefined ? action : stricter(action, floor);
}
