// COPIED from packages/redact/src/catalogue.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** THE RULES BY NAME: every built-in rule with a stable id, a title for the person who administers a site, and an invented example it masks. Examples are built from parts: no line of this source looks like a key or an address. */
import type { Policy } from './policy.js';
import type { DataClass, Finding } from './types.js';

/** The rules of the second tier of secrets (rules.ts): a short code under an access label, and a value with a secret's shape that only stands within a label's REACH (not in the block the label introduces). Neither can be told from a
 *  figure or a part number for certain: kept from models, agents and network callers, shown to a person at a terminal, and each granted to a network role only by its own rule name. */
export const CODE_RULE = 'secret.code';
export const LISTED_RULE = 'secret.listed';
export const isCodeTier = (rule: string): boolean => rule === CODE_RULE || rule === LISTED_RULE;
/** A SURE CREDENTIAL: a secret that is not of the code tier. Decided by the tier, so a rule added later is one until it says otherwise. It is never printed by an approval and its rule cannot be switched off. */
export const isSureCredential = (cls: DataClass, rule: string): boolean => cls === 'secret' && !isCodeTier(rule);

export interface RuleInfo { id: string; title: string; kind: string; class: DataClass; origin: 'default' | 'site'; on: boolean; /** may `disabled_defaults` name it? Only a built-in rule that is not sure of a credential (a site rule is taken out of the policy, not switched off) */ canDisable: boolean;
  /** an invented text the rule masks ('' = none can be built for it) */ example: string }

const j = (...parts: string[]): string => parts.join('');
const word = (): string => j('Qv', '7#', 'mt', 'R2', 'x!');
const many = (unit: string, length: number): string => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

interface Default { id: string; title: string; kind: string; class: DataClass; example: () => string }
const DEFAULTS: readonly Default[] = [
  { id: 'secret.key-shape', title: 'Access keys and tokens recognised by their shape', kind: 'token', class: 'secret', example: () => j('gh', 'p_', many('a1B2c3D4', 36)) },
  { id: 'secret.private-key', title: 'Private key blocks', kind: 'private-key', class: 'secret', example: () => j('-----BEGIN ', 'PRIVATE KEY-----\n', many('Ab3dEf6hIj9kLm2n', 64), '\n-----END ', 'PRIVATE KEY-----') },
  { id: 'secret.key-material', title: 'Long runs of key bytes without their frame lines', kind: 'key-material', class: 'secret', example: () => [1, 2, 3, 4].map((n) => many(j('Ab3dEf6hIj', String(n), 'kLm2nPq8Rs'), 64)).join('\n') },
  { id: 'secret.url-password', title: 'A password inside a web or database address', kind: 'password', class: 'secret', example: () => j('postgres', '://', 'svc:', word().replace('#', '-'), '@', 'db.internal.test/app') },
  { id: 'secret.auth-header', title: 'Sign-in headers of a web request', kind: 'token', class: 'secret', example: () => j('Authori', 'zation: ', 'Bear', 'er ', many('Zx9Qw8Er7T', 30)) },
  { id: 'secret.labelled', title: 'A password written after its label', kind: 'password', class: 'secret', example: () => j('Pass', 'word: ', word()) },
  { id: 'secret.listed', title: 'Values listed under a passwords label', kind: 'listed', class: 'secret', example: () => j('Pass', 'words:\nalice / ', word(), '\nbob / ', word(), 'z\n\nThe rest of this page is about the line.\n\nSpare unit: ', word()) },
  { id: 'secret.code', title: 'Door, alarm and PIN codes', kind: 'access-code', class: 'secret', example: () => j('Door ', 'code: ', '48', '15') },
  { id: 'structure.column.secret', title: 'A table column of passwords or safe combinations', kind: 'combination', class: 'secret', example: () => j('| Area | Combi', 'nation |\n|---|---|\n| store | ', '12', '-34', '-56', ' |') },
  { id: 'structure.column.personal', title: 'A table column of personal details (home phone, date of birth and the like)', kind: 'phone', class: 'personal', example: () => j('| Name | Home ', 'phone |\n|---|---|\n| A. Example | ', '555', ' 0142 ', '887', ' |') },
  { id: 'personal.us-ssn', title: 'US social security numbers', kind: 'ssn', class: 'personal', example: () => j('SSN: ', '536', '-', '22', '-', '8714') },
  { id: 'personal.card', title: 'Payment card numbers', kind: 'card', class: 'personal', example: () => j('Card number: ', '4111', ' 1111', ' 1111', ' 1111') },
  { id: 'personal.iban', title: 'Bank account numbers (IBAN)', kind: 'iban', class: 'personal', example: () => j('IBAN: ', 'DE89', ' 3704', ' 0044', ' 0532', ' 0130', ' 00') },
  { id: 'personal.passport', title: 'Passport numbers', kind: 'passport', class: 'personal', example: () => j('Passport number: ', 'X', '48151', '623') },
  { id: 'personal.national-id', title: 'National identity and driving licence numbers', kind: 'national-id', class: 'personal', example: () => j('National ID number: ', 'AB', '48151', '62C') },
  { id: 'personal.email', title: 'Personal e-mail addresses', kind: 'email', class: 'personal', example: () => j('Contact: ', 'ana.example', '@', 'mail.example.org') },
  { id: 'personal.phone', title: 'Private telephone numbers', kind: 'phone', class: 'personal', example: () => j('Mobile: ', '+1 ', '202', ' 555 ', '0143') },
  { id: 'personal.dob', title: 'Dates of birth', kind: 'date-of-birth', class: 'personal', example: () => j('Date of birth: ', '1984', '-03-', '12') },
  { id: 'personal.address', title: 'Home addresses', kind: 'home-address', class: 'personal', example: () => j('Home address: ', '12 ', 'Invented ', 'Street, ', 'Sampletown') },
  { id: 'personal.ip', title: 'Network (IP) addresses', kind: 'ip-address', class: 'personal', example: () => j('IP address: ', '10', '.20', '.30', '.40') },
];

export const DEFAULT_RULE_IDS: readonly string[] = DEFAULTS.map((d) => d.id);
/** Is this the id of a built-in rule that `disabled_defaults` may name? */
export const canDisableRule = (id: string): boolean => DEFAULTS.some((d) => d.id === id && !isSureCredential(d.class, d.id));

/** The public id of the rule behind a finding. */
export function ruleIdOf(f: Pick<Finding, 'rule' | 'class' | 'label'>): string {
  if (f.label !== undefined) return `label:${f.label}`;
  return f.rule === 'structure.column' ? `structure.column.${f.class === 'secret' ? 'secret' : 'personal'}` : f.rule;
}

/** A rule's id, title and origin. `label:<name>` is a label the policy declares, `site.<id>` a site rule. */
export function ruleNamed(policy: Policy, id: string): { id: string; title: string; origin: 'default' | 'site' } {
  const d = DEFAULTS.find((x) => x.id === id); if (d) return { id, title: d.title, origin: 'default' };
  const site = id.startsWith('site.') ? policy.siteRules?.find((r) => `site.${r.id}` === id) : undefined;
  return { id, title: site?.title ?? (id.startsWith('label:') ? `Declared in this site's policy: ${id.slice(6)}` : id), origin: 'site' };
}

/** An example a template takes: its own literals, with digits and letters where it asks for them. */
const fromTemplate = (t: string): string => t.replace(/[9AX]/g, (c) => (c === 'A' ? 'K' : '7'));

/** THE RULES IN FORCE under a policy: every built-in rule (`on: false` when the site switched it off: for a person and for printing only), then the site rules and the policy's declared labels. */
export function listRules(policy: Policy): RuleInfo[] {
  const off = new Set(policy.disabled ?? []);
  const out: RuleInfo[] = DEFAULTS.map((d) => ({ id: d.id, title: d.title, kind: d.kind, class: d.class, origin: 'default', on: !(off.has(d.id) && canDisableRule(d.id)), canDisable: canDisableRule(d.id), example: d.example() }));
  for (const r of policy.siteRules ?? []) {
    const example = r.labels?.length ? `${r.labels[0]}: ${j('blue', '-', '42')}` : r.values?.length ? '' : fromTemplate(r.template ?? '');   // (a rule of literal values has none: its values are what it hides, and a listing must not print one)
    out.push({ id: `site.${r.id}`, title: r.title, kind: r.kind ?? 'site', class: r.class ?? 'secret', origin: 'site', on: true, canDisable: false, example });
  }
  for (const l of policy.labels) {
    const words = l.match.words === undefined ? [] : [l.match.words].flat(); const columns = l.match.column === undefined ? [] : [l.match.column].flat();
    const example = words.length ? words[0]! : columns.length ? `| Item | ${columns[0]} |\n|---|---|\n| one | ${j('blue', '-', '42')} |` : '';
    out.push({ id: `label:${l.name}`, title: `Declared in this site's policy: ${l.name}`, kind: l.name, class: l.class, origin: 'site', on: true, canDisable: false, example });
  }
  return out;
}
