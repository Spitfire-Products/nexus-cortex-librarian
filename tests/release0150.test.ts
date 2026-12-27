// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.15.0: the redaction contract for a caller's pages. Items (one per masked place), the rules in force, site rules and switched-off defaults in the policy, approvals by two named people.
// Every name, number and value here is invented and put together from parts.
import { describe, expect, it } from 'vitest';
import { listRedactionRules, redactText, testRedactionRule, type Reader, type RedactionItem } from '../src/index.js';

type Policy = NonNullable<Parameters<typeof listRedactionRules>[0]>;
const j = (...p: string[]): string => p.join('');
const policy = (extra: Partial<Policy> = {}): Policy => ({ schema: 'nexus.redaction-policy/1', revision: 1, ...extra });
const who = { by: 'A. Admin', at: '2026-01-05' };
const GATE = { id: 'gate', title: 'Gate words', labels: ['Gate word'], ...who };
const TERMINAL: Reader = { point: 'terminal' };
const NOT_PEOPLE: Reader[] = [{ point: 'agent' }, { point: 'person' }, { point: 'person', role: 'serve' }];
const page = (text: string, p: Policy = policy()) => redactText(text, { reader: TERMINAL, publish: true, items: true, policy: p });
const apply = (text: string, items: readonly RedactionItem[]): string => {
  let out = ''; let at = 0;
  for (const i of items) { out += text.slice(at, i.start) + `[${i.class.toUpperCase()}:${i.kind}]`; at = i.end; }
  return out + text.slice(at);
};
const CODE = j('48', '15'); const PW = j('Qv', '7#', 'mtR', '2x!'); const MAIL = j('ana.example', '@', 'mail.example.org');
const DOC = `# Line 4\nDoor code: ${CODE}\nPassword: ${PW}\nContact: ${MAIL}\nGate word: bluebird\n`;

describe('items: one for every masked place', () => {
  const documents: Record<string, string> = {
    fields: DOC,
    'a list under an opener': `Panel passwords\n\nalice / ${PW}\nbob / ${PW}k\n`,
    'a table': `| User | Password |\n|---|---|\n| one | ${PW} |\n| two | ${PW}z |\n`,
    'a key block of several lines': `Key below.\n${j('-----BEGIN ', 'PRIVATE KEY-----')}\n${'Ab3dEf6h'.repeat(8)}\n${'Ij9kLm2n'.repeat(8)}\n${j('-----END ', 'PRIVATE KEY-----')}\nDone.\n`,
    'a mask of the earlier reading': `Passwords:\nalice / ${PW}\nbob / ${PW}x\n\nThe rest of this page is about the line.\n\nSpare unit: ${PW}\n`,
    'very many places on one line': `${j('gk', ': ')}12 `.repeat(1) + `${MAIL} `.repeat(300),
  };
  it('applying the items to the original gives the masked text, byte for byte', () => {
    for (const [name, text] of Object.entries(documents)) for (const publish of [true, false]) {
      const r = redactText(text, { reader: TERMINAL, items: true, publish, policy: policy({ site_rules: [GATE] }) });
      expect(apply(text, r.items!), `${name} ${publish}`).toBe(r.text);
      for (const i of r.items!) { expect(i.line).toBe(text.slice(0, i.start).split('\n').length); expect(i.end).toBeGreaterThan(i.start); }
      expect(new Set(r.items!.map((i) => i.id)).size).toBe(r.items!.length);
    }
    expect(page(documents['a mask of the earlier reading']!).items!.map((i) => i.rule.id)).toContain('secret.listed');
  });
  it('places, rules and titles; the printed form holds the short code, the shown form does not', () => {
    const r = page(DOC, policy({ site_rules: [GATE] }));
    expect(r.items!.map((i) => [i.line, DOC.slice(i.start, i.end), i.rule.id, i.rule.origin])).toEqual([
      [2, CODE, 'secret.code', 'default'], [3, PW, 'secret.labelled', 'default'], [4, MAIL, 'personal.email', 'default'], [5, 'bluebird', 'site.gate', 'site']]);
    expect(r.items![3]!.rule.title).toBe('Gate words');
    const shown = redactText(DOC, { reader: TERMINAL, items: true, policy: policy() });
    expect(shown.items!.map((i) => i.rule.id)).toEqual(['secret.labelled']);
    expect(shown.text).toContain(CODE);
  });
  it('an id is not made from the hidden value: another value of the same form, the same items in every field', () => {
    const other = DOC.replace(CODE, j('93', '07')).replace(PW, j('Lm', '4$', 'xyZ', '8q?')).replace(MAIL, j('bob.example', '@', 'mail.example.org')).replace('bluebird', 'redfinch');
    const p = policy({ site_rules: [GATE] });
    expect(page(other, p).items).toEqual(page(DOC, p).items);
    expect(page(DOC, p).items).toEqual(page(DOC, p).items);
  });
  it('a changed visible word, another text or a changed rule set gives other ids', () => {
    const ids = (t: string, p: Policy = policy()) => page(t, p).items!.map((i) => i.id);
    const base = ids(DOC);
    for (const t of [DOC.replace('Door code', 'Gate code'), DOC.replace('Line 4', 'Line 5'), `${DOC}x`]) for (const id of ids(t)) expect(base).not.toContain(id);
    for (const id of ids(DOC, policy({ site_rules: [GATE] }))) expect(base).not.toContain(id);
  });
  it('an item names the lead-in of its line by line and kind, not by the opener id (that one is made from the values)', () => {
    const text = `The panel passwords are\n\nalice / ${PW}\nbob / ${PW}k\n`;
    const r = page(text);
    expect(r.redaction!.openers!.length).toBe(1);
    expect(r.items!.map((i) => i.opener)).toEqual(r.items!.map(() => ({ line: 1, kind: r.redaction!.openers![0]!.kind })));
  });
  it('only a person at a page is given items; every other reader gets the plain result', () => {
    for (const reader of NOT_PEOPLE) for (const extra of [{ items: true }, { publish: true }, { items: true, publish: true }]) {
      expect(redactText(DOC, { reader, ...extra, policy: policy() })).toEqual(redactText(DOC, { reader, policy: policy() }));
    }
    expect(redactText(DOC, { reader: TERMINAL, policy: policy() })).not.toHaveProperty('items');
    expect(redactText('nothing here', { reader: TERMINAL, items: true, policy: policy() }).items).toEqual([]);
  });
  it('a text that is withheld has no items', () => {
    const r = redactText(DOC, { reader: TERMINAL, items: true, policy: policy({ actions: { terminal: { secret: 'block' } } }) });
    expect([r.text, r.items]).toEqual(['', []]);
  });
  it('the printed form is never looser than what the person is shown', () => {
    const p = policy({ actions: { terminal: { personal: 'mask' }, published: { personal: 'allow' } } });
    expect(page(DOC, p).text).not.toContain(MAIL);
  });
});

describe('the rules in force', () => {
  const p = policy({
    site_rules: [GATE, { id: 'badge', title: 'Badge numbers', template: 'AA-999', ...who }, { id: 'word', title: 'Project word', values: ['Heron Nine'], class: 'sensitive', ...who }],
    labels: [{ name: 'Recipe', class: 'sensitive', match: { words: 'blend ratio' } }],
  });
  it('every built-in rule, then the site rules and the declared labels', () => {
    const rules = listRedactionRules(p);
    expect(rules.filter((r) => r.origin === 'default').length).toBe(20);
    expect(rules.filter((r) => r.origin === 'site').map((r) => r.id)).toEqual(['site.gate', 'site.badge', 'site.word', 'label:Recipe']);
    for (const r of rules) expect(r.title.length).toBeGreaterThan(3);
  });
  it('every listed rule that is on masks its own example: in the printed form under its own id, and for an agent', () => {
    for (const rule of listRedactionRules(p)) {
      if (rule.example === '') continue;   // (a declared label with neither words nor column, and a site rule of literal values: no example can be shown)
      const agent = redactText(rule.example, { reader: { point: 'agent' }, policy: p });
      expect(agent.text, rule.id).not.toBe(rule.example);
      if (rule.id === 'label:Recipe') continue;   // (a declared `sensitive` label is printed: the policy's own row for a published text)
      expect(page(rule.example, p).items!.map((i) => i.rule.id), rule.id).toContain(rule.id);
    }
  });
  it('a switched-off default is `on: false`, is shown to a person and printed, and stays masked for every other reader', () => {
    for (const rule of listRedactionRules(policy()).filter((r) => r.canDisable)) {
      const off = policy({ disabled_defaults: [{ rule: rule.id, ...who }] });
      expect(listRedactionRules(off).find((r) => r.id === rule.id)!.on).toBe(false);
      expect(page(rule.example, off).items!.map((i) => i.rule.id), rule.id).not.toContain(rule.id);
      for (const reader of NOT_PEOPLE) expect(redactText(rule.example, { reader, policy: off }).text, rule.id).toBe(redactText(rule.example, { reader, policy: policy() }).text);
    }
    expect(page(DOC, policy({ disabled_defaults: [{ rule: 'secret.code', ...who }] })).text).toContain(CODE);
  });
  it('throws for a policy object that cannot be used', () => {
    expect(() => listRedactionRules(policy({ site_rules: [{ id: 'x' } as never] }))).toThrow(/cannot be used/);
  });
});

describe('site rules', () => {
  const masked = (text: string, rules: NonNullable<Policy['site_rules']>): string => redactText(text, { reader: TERMINAL, policy: policy({ site_rules: rules }) }).text;
  it('label words: after ":" or "=", to the end of the line or of the table cell; not on the next line and not in running text', () => {
    expect(masked('**Gate word:** blue bird\nnext', [GATE])).toBe('**Gate word:** [SECRET:site]\nnext');
    expect(masked('GATE WORD = bluebird', [GATE])).toBe('GATE WORD = [SECRET:site]');
    expect(masked('| Gate word: bluebird | hall 2 |', [GATE])).toBe('| Gate word: [SECRET:site] | hall 2 |');
    for (const t of ['Gate word:\nbluebird', 'The gate word is bluebird', 'Floodgate word: bluebird', 'Gate words: bluebird']) expect(masked(t, [GATE])).toBe(t);
  });
  it('literal values wherever they stand, and a template that stands alone', () => {
    expect(masked('the heron nine file, HeronNine', [{ id: 'w', title: 't', values: ['Heron Nine'], ...who }])).toBe('the [SECRET:site] file, HeronNine');
    expect(masked('QZ-123, QZ-1234, aQZ-123, qz-999.', [{ id: 'b', title: 't', template: 'AA-999', kind: 'badge', class: 'personal', ...who }])).toBe('[PERSONAL:badge], QZ-1234, aQZ-123, [PERSONAL:badge].');
  });
  it('they only add, for every reader, and no role, exception, clearance or switched-off default takes them away', () => {
    const p = policy({ site_rules: [{ ...GATE, class: 'personal' }], roles: { serve: ['personal', 'secret.code'] }, exceptions: [{ class: 'personal', point: 'terminal', action: 'allow', by: 'a', at: 'b', reason: 'c' }] });
    for (const reader of [...NOT_PEOPLE, TERMINAL]) expect(redactText(DOC, { reader, policy: p }).text).toContain('Gate word: [PERSONAL:site]');
  });
  it('the dry run gives the items a rule would add, or why it is refused', () => {
    const rule = { id: 'b', title: 'Badges', template: 'AA-999', ...who };
    const r = testRedactionRule(rule, `Badge QZ-123\nPassword: ${PW}\n`);
    expect('items' in r && r.items.map((i) => [i.line, i.start, i.end, i.rule.id])).toEqual([[1, 6, 12, 'site.b']]);
    expect(testRedactionRule({ ...rule, template: undefined, regex: '.*' }, 'x')).toHaveProperty('refused');
    expect(testRedactionRule(rule, 'x', { policy: policy({ site_rules: [{ id: 'z' } as never] }) })).toHaveProperty('refused');
  });
  it('a rule over a bound, or a broken one, is not used at all: the built-in rules, and the result says so', () => {
    const bad: unknown[] = [
      [{ id: 'x', title: 't', labels: Array.from({ length: 5000 }, (_, i) => `w${i}`), ...who }],
      [{ id: 'x', title: 't', values: ['q'.repeat(1_000_000)], ...who }],
      [GATE, { id: 'x', title: 't', template: 'A', ...who }],
      [GATE, { ...GATE }],
      [{ ...GATE, by: ' ' }],
      [{ ...GATE, values: ['abc'] }],
      [{ ...GATE, kind: 'listed' }],
    ];
    for (const site_rules of bad) {
      const r = redactText(DOC, { reader: TERMINAL, policy: policy({ site_rules: site_rules as never }) });
      expect(r.text).toBe(redactText(DOC, { reader: TERMINAL, policy: policy() }).text);
      expect(r.redaction!.problem).toMatch(/site_rules/);
      expect(redactText(DOC, { reader: { point: 'agent' }, policy: policy({ site_rules: site_rules as never }) }).text).toBe('');
    }
    expect(redactText(DOC, { reader: TERMINAL, policy: policy({ disabled_defaults: [{ rule: 'secret.code', by: '', at: 'x' }] }) }).redaction!.problem).toMatch(/disabled_defaults\[0\]\.by/);
  });
  it('hostile rules and texts of 100 KB stay under 2 s a call', () => {
    const rep = (u: string): string => u.repeat(Math.ceil(100_000 / u.length)).slice(0, 100_000);
    const rules = [
      { id: 'l', title: 't', labels: Array.from({ length: 99 }, (_, i) => 'a'.repeat(i + 2)), ...who },
      { id: 'v', title: 't', values: Array.from({ length: 98 }, (_, i) => 'a'.repeat(i + 3)), ...who },
      ...Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, title: 't', template: `${'9 '.repeat(15)}9`, ...who })),
    ];
    // (the last shape: every template matches at every other place of the text)
    for (const text of [rep('a'), rep('1 '), rep('aa: x '), rep('aaaaa    ')]) {
      const start = performance.now(); masked(text, rules); expect(performance.now() - start).toBeLessThan(2000);
    }
  });
});

describe('approvals by two named people', () => {
  const items = page(DOC).items!; const code = items[0]!;
  const printed = (approved: unknown, text = DOC, reader: Reader = TERMINAL) => redactText(text, { reader, items: true, policy: { approved: approved as never, ...policy() } });
  const two = { item: code.id, by_writer: 'W. Writer', by_publisher: 'P. Publisher' };
  it('two names print exactly that item and record them; the other items keep their ids', () => {
    const r = printed([two]);
    expect(r.text).toBe(apply(DOC, items.slice(1)));
    expect(r.items).toEqual(items.slice(1));
    expect(r.approvals).toEqual({ printed: [{ item: code.id, line: 2, start: code.start, end: code.end, by_writer: 'W. Writer', by_publisher: 'P. Publisher' }], notApplied: [] });
  });
  it('`approved` means the text is printed: with no approval the short code is masked', () => {
    expect(printed([]).text).toBe(page(DOC).text);
    expect(printed([]).text).not.toContain(CODE);
  });
  it('fewer than two names, the same name twice, an unknown id or a broken entry: masked, and the result says why', () => {
    for (const [approval, reason] of [
      [{ item: code.id, by_writer: 'W. Writer' }, 'name_missing'], [{ ...two, by_publisher: '  ' }, 'name_missing'], [{ ...two, by_writer: '.' }, 'name_missing'],
      [{ ...two, by_publisher: ' w. writer ' }, 'same_name'], [{ ...two, item: `it-${'0'.repeat(32)}` }, 'unknown_item'], [{ ...two, item: 'x' }, 'unknown_item'], [null, 'malformed'], [{ by_writer: 'a', by_publisher: 'b' }, 'malformed'],
    ] as const) {
      const r = printed([approval]);
      expect(r.text).toBe(page(DOC).text);
      expect([r.approvals!.printed, r.approvals!.notApplied.map((n) => n.reason)]).toEqual([[], [reason]]);
    }
    expect(printed('yes').approvals!.notApplied).toEqual([{ item: '', reason: 'malformed' }]);
  });
  it('void for another text and for the same line after its words changed', () => {
    for (const t of [DOC.replace('Door code', 'Gate code'), DOC.replace('Line 4', 'Line 5'), `x\n${DOC}`]) {
      const r = printed([two], t);
      expect([r.approvals!.printed, r.approvals!.notApplied]).toEqual([[], [{ item: code.id, reason: 'unknown_item' }]]);
      expect(r.text).not.toContain(CODE);
    }
  });
  it('never honoured for a reader that is not a person at a page, or with a policy that cannot be used', () => {
    for (const reader of NOT_PEOPLE) {
      const r = printed([two], DOC, reader);
      expect(r.text).toBe(redactText(DOC, { reader, policy: policy() }).text);
      expect(r).not.toHaveProperty('items');
      expect(r.approvals).toEqual({ printed: [], notApplied: [{ item: code.id, reason: 'not_a_person' }] });
    }
    const broken = redactText(DOC, { reader: TERMINAL, policy: { ...policy({ site_rules: [{ id: 'z' } as never] }), approved: [two] } });
    expect(broken.text).not.toContain(CODE);
    expect(broken.approvals).toEqual({ printed: [], notApplied: [{ item: code.id, reason: 'policy_not_usable' }] });
  });
});

describe('an approval never prints what the rules are sure is a credential', () => {
  const key = j('gh', 'p_', 'a1B2c3D4'.repeat(5).slice(0, 36));
  const block = j('-----BEGIN ', 'PRIVATE KEY-----\n', 'Ab3dEf6hIj9kLm2n'.repeat(4), '\n-----END ', 'PRIVATE KEY-----');
  const inUrl = j('Zx8', '-qw7', 'Rt');
  const address = j('postgres', '://', 'svc:', inUrl, '@', 'db.internal.test/app');
  const listed = j('Lm4', '$xyZ', '8q');
  const sure: Array<[string, string, string]> = [
    ['a key of a provider', `Deploy with ${key} today.\n`, key],
    ['a private key block', `Key:\n${block}\n`, 'Ab3dEf6hIj9kLm2n'],
    ['a connection string with a password', `Use ${address} here.\n`, inUrl],
    ['a strong secret after a label', `Password: ${PW}\n`, PW],
    ['a password in a table column', `| User | Password |\n|---|---|\n| one | ${PW} |\n`, PW],
  ];
  const stepNeeds = `Door code: ${CODE}\nPasswords:\nalice / ${PW}\nbob / ${PW}k\n\nThe rest of this page is about the line.\n\nSpare unit: ${listed}\n`;
  const approveAll = (text: string, p: Policy = policy()) => redactText(text, { reader: TERMINAL, items: true, policy: { ...p, approved: page(text, p).items!.map((i) => ({ item: i.id, by_writer: 'W. Writer', by_publisher: 'P. Publisher' })) } });
  it.each(sure)('%s: two valid names, still masked, `not_approvable`', (_name, text, secret) => {
    const items = page(text).items!;
    expect(items.length).toBeGreaterThan(0);
    expect(items.map((i) => i.approvable)).toEqual(items.map(() => false));
    const r = approveAll(text);
    expect(r.text).not.toContain(secret);
    expect(r.text).toBe(page(text).text);
    expect(r.approvals).toEqual({ printed: [], notApplied: items.map((i) => ({ item: i.id, reason: 'not_approvable' })) });
  });
  it('a short code and a listed value are what two people can approve', () => {
    const items = page(stepNeeds).items!;
    expect(items.map((i) => [stepNeeds.slice(i.start, i.end), i.rule.id, i.approvable])).toEqual([[CODE, 'secret.code', true], [PW, 'secret.labelled', false], [`${PW}k`, 'secret.labelled', false], [listed, 'secret.listed', true]]);
    const r = approveAll(stepNeeds);
    expect(r.approvals!.printed.map((p) => p.item)).toEqual([items[0]!.id, items[3]!.id]);
    expect(r.approvals!.notApplied).toEqual([items[1]!, items[2]!].map((i) => ({ item: i.id, reason: 'not_approvable' })));
    expect(r.text).toContain(CODE);
    expect(r.text).toContain(listed);
    expect(r.items).toEqual([items[1], items[2]]);
    expect(apply(stepNeeds, r.items!)).toBe(r.text);
  });
  it('personal and sensitive places and a site rule can be approved, unless the place also holds a sure secret', () => {
    const p = policy({ site_rules: [GATE, { id: 'whole', title: 'Whole line', labels: ['Line note'], ...who }] });
    expect(page(DOC, p).items!.map((i) => i.approvable)).toEqual([true, false, true, true]);
    const covered = `Line note: see ${key} and Heron\n`;
    expect(page(covered, p).items!.map((i) => i.approvable)).toEqual([false]);
    expect(approveAll(covered, p).text).not.toContain(key);
  });
});

describe('a rule that finds sure passwords or keys cannot be switched off', () => {
  const SURE = ['secret.key-shape', 'secret.private-key', 'secret.key-material', 'secret.url-password', 'secret.auth-header', 'secret.labelled', 'structure.column.secret'];
  const defaults = listRedactionRules(policy()).filter((r) => r.origin === 'default');
  const off = (...rules: string[]): Policy => policy({ disabled_defaults: rules.map((rule) => ({ rule, ...who })) });
  it('the seven are `canDisable: false`, every other built-in rule `true`, and no site rule or label is', () => {
    expect(defaults.filter((r) => !r.canDisable).map((r) => r.id)).toEqual(SURE);
    expect(defaults.filter((r) => r.canDisable).length).toBe(13);
    const own = listRedactionRules(policy({ site_rules: [GATE], labels: [{ name: 'Recipe', class: 'sensitive', match: { words: 'blend ratio' } }] })).filter((r) => r.origin === 'site');
    expect(own.map((r) => r.canDisable)).toEqual([false, false]);
  });
  it('the policy loader accepts exactly what the listing says can be switched off', () => {
    const rule = { id: 'b', title: 'Badges', template: 'AA-999', ...who };
    for (const d of defaults) {
      const problem = redactText(DOC, { reader: TERMINAL, policy: off(d.id) }).redaction?.problem;
      expect(problem === undefined, d.id).toBe(d.canDisable);
      if (d.canDisable) { expect(() => listRedactionRules(off(d.id))).not.toThrow(); expect(testRedactionRule(rule, DOC, { policy: off(d.id) })).toHaveProperty('items'); continue; }
      expect(problem).toContain('policy.disabled_defaults[0].rule names a rule that cannot be switched off');
      expect(problem).not.toContain(d.id);
      expect(() => listRedactionRules(off(d.id))).toThrow(/cannot be switched off/);
      expect((testRedactionRule(rule, DOC, { policy: off(d.id) }) as { refused: string }).refused).toMatch(/cannot be switched off/);
      // (it fails closed: the built-in rules, and no text for an agent)
      expect(redactText(DOC, { reader: TERMINAL, policy: off(d.id) }).text).toBe(redactText(DOC, { reader: TERMINAL, policy: policy() }).text);
      expect(redactText(DOC, { reader: { point: 'agent' }, policy: off(d.id) }).text).toBe('');
    }
  });
  it('with short codes and telephone numbers switched off, a provider key stays masked for a person and in print', () => {
    const key = j('gh', 'p_', 'a1B2c3D4'.repeat(5).slice(0, 36));
    for (const text of [`Deploy with ${key} today.\n`, `Door code: ${key}\n`, `Mobile: ${key}\n`, `Passwords:\nalice / ${key}\nbob / ${key}\n\nThe rest of this page is about the line.\n\nSpare unit: ${key}\n`]) {
      for (const publish of [false, true]) expect(redactText(text, { reader: TERMINAL, publish, policy: off('secret.code', 'personal.phone', 'secret.listed') }).text).not.toContain(key);
    }
  });
});

describe('0.15.0 after the pre-publish pass: names and examples', () => {
  it('a listing never prints a literal value a site rule hides', () => {
    const hidden = ['blue', 'bird', '-', 'delta'].join('');
    const rules = listRedactionRules({ schema: 'nexus.redaction-policy/1', revision: 1, site_rules: [{ id: 'names', title: 'Project names', values: [hidden], by: 'a. admin', at: '2026-12-26' }] } as never);
    const mine = rules.find((r) => r.id === 'site.names')!;
    expect(mine.example).toBe('');
    expect(JSON.stringify(rules)).not.toContain(hidden);
  });
  it('two names that differ only in spacing, punctuation, case or characters that are neither letters nor digits are one name', () => {
    const text = ['Door ', 'code: ', '48', '15'].join('');
    const first = redactText(text, { reader: { point: 'terminal' }, items: true, publish: true });
    const id = first.items![0]!.id;
    const pairs: Array<[string, string]> = [['Ann W', 'AnnW'], ['Ann W', 'ann-w.'], ['Ann', `Ann${String.fromCharCode(7)}`], ['Ann', `Ann${String.fromCharCode(0x2800)}`], ['J. Smith', 'j smith']];
    for (const [by_writer, by_publisher] of pairs) {
      const r = redactText(text, { reader: { point: 'terminal' }, policy: { approved: [{ item: id, by_writer, by_publisher }] } as never });
      expect(r.approvals!.printed, `${by_writer} / ${by_publisher}`).toEqual([]);
      expect(r.approvals!.notApplied.map((n) => n.reason), `${by_writer} / ${by_publisher}`).toEqual(['same_name']);
      expect(r.text).not.toContain(['48', '15'].join(''));
    }
    const ok = redactText(text, { reader: { point: 'terminal' }, policy: { approved: [{ item: id, by_writer: 'Ann W', by_publisher: 'Ben K' }] } as never });
    expect(ok.approvals!.printed.map((x) => x.item)).toEqual([id]);
  });
});

