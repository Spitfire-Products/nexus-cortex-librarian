// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The rules that read one passage (graphRules.ts) and the guards on a user's regular expression (graphRegex.ts), on invented text: each rule has an example that it finds and one it must not; people never become entities;
// a hostile pattern cannot hang a run.
import { describe, expect, it } from 'vitest';
import type { GraphConfig, LibrarianConfig } from '../../src/config.js';
import { resolveGraph, DEFAULT_PATTERNS } from '../../src/graphConfig.js';
import { guardedRunner, staticProblem, PATTERN_STRIKES } from '../../src/graphRegex.js';
import { cleanName, extractChunk, identKey, looksLikePerson, makeMatchers, oneLine, singular, slug, standardName, termKey, ownNumbers } from '../../src/graphRules.js';

const settingsOf = (graph: GraphConfig = {}): ReturnType<typeof must> => must(resolveGraph({ corpora: [], graph } as LibrarianConfig, {}, {}));
function must(r: ReturnType<typeof resolveGraph>) { if (r.kind !== 'on') throw new Error('not on: ' + JSON.stringify(r)); return r.s; }
const read = (text: string, heading = '', graph: GraphConfig = {}) => { const m = makeMatchers(settingsOf(graph)); const timeouts = new Set<number>(); return { ex: extractChunk({ heading, text, start: 1, end: 9 }, 'k', m, timeouts), timeouts }; };
const names = (text: string, heading = '', graph: GraphConfig = {}): string[] => read(text, heading, graph).ex.f.map((f) => `${f.kind}:${f.name}`);

describe('defined terms', () => {
  it('**Term**: definition, and **Term:** definition', () => {
    expect(names('**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.')).toEqual(['term:Pin Gauge']);
    expect(names('- **Lockout Device:** a device that holds an energy isolating device in place.')).toEqual(['term:Lockout Device']);
  });
  it('a bold label with a short value is a field, not a definition; so are the labels of a form', () => {
    expect(names('**Status**: approved for use in the plant by the board.')).toEqual([]);
    expect(names('**Pin Gauge**: n/a')).toEqual([]);
    expect(names('**Revision**: B, issued on the first of March for the press line.')).toEqual([]);
  });
  it('Term (ABBR) when the abbreviation is the initials of the words before it (small words do not count)', () => {
    const f = read('Statistical Process Control (SPC) is used to follow the ram speed, and the Bill of Materials (BOM) lists parts.').ex.f;
    expect(f.map((x) => `${x.name}=${x.aliases?.[0]}`)).toEqual(['Statistical Process Control=SPC', 'Bill of Materials=BOM']);
    expect(names('The main meeting (QZ) was short.')).toEqual([]);
  });
  it('glossary table rows: Term | Definition, and Abbreviation | Meaning', () => {
    const t = '| Term | Definition |\n|---|---|\n| Energy Isolating Device | A mechanical device that physically prevents energy. |\n| Gauge | Measures a thing precisely. |\n';
    expect(names(t)).toEqual(['term:Energy Isolating Device', 'term:Gauge']);
    const a = read('| Abbreviation | Meaning |\n|---|---|\n| FAI | First Article Inspection |\n| NCR | Non-Conformance Report |\n').ex.f;
    expect(a.map((x) => `${x.name}=${x.aliases?.[0]}`)).toEqual(['First Article Inspection=FAI', 'Non-Conformance Report=NCR']);
    expect(names('| Item | Value |\n|---|---|\n| Maximum pressure | 250 bar is the limit here |\n')).toEqual([]);
  });
  it('a table that continues in the next passage (no header row) is read inside a glossary section only', () => {
    const rows = '| Torque Wrench | A tool that applies a set torque to a fastener. |\n';
    expect(names(rows, 'Manual › Glossary')).toEqual(['term:Torque Wrench']); expect(names(rows, 'Manual › Parts')).toEqual([]);
  });
  it('"X means ..." (quoted anywhere, or a capitalised subject at the start of a sentence), not a pronoun', () => {
    expect(names('In this manual "Pin Gauge" means a go / no-go gauge for round holes.')).toEqual(['term:Pin Gauge']);
    expect(names('Calibration means the comparison of an instrument with a standard.')).toEqual(['term:Calibration']);
    expect(names('This means that the press stops. It means nothing else.')).toEqual([]);
  });
  it('Term: definition lines, only inside a glossary section', () => {
    const line = 'Hydraulic Ram: the piston that moves inside the cylinder and applies force.';
    expect(names(line, 'Manual › Glossary')).toEqual(['term:Hydraulic Ram']); expect(names(line, 'Manual › Parts')).toEqual([]);
  });
  it('a contact, author or approval section holds people, never definitions', () => {
    expect(names('**Quality Lead**: the person who answers questions about the gauges and the press.', 'Team › Contacts')).toEqual([]);
  });
});

describe('identifiers', () => {
  it('standards numbers: ISO / ASTM / EN forms, with a year, a part, a separator', () => {
    expect(names('Built to ISO 12100, tested to EN 693 and ISO-9001:2015, with ASTM E8 test pieces and ISO/IEC 27001, also UL 94.')).toEqual(['standard:ISO 12100', 'standard:EN 693', 'standard:ISO 9001:2015', 'standard:ASTM E8', 'standard:ISO/IEC 27001', 'standard:UL 94']);
  });
  it('document numbers: LETTERS-digits, not standards, not a word with a number', () => {
    expect(names('Follow SOP-114 and WI-0021-2, not ISO-9001 or HTTP-2 or the part of COVID-19.')).toEqual(['document:SOP-114', 'document:WI-0021-2', 'standard:ISO 9001']);
  });
  it('part numbers: only when labelled', () => {
    expect(names('The ram bearing is order P/N 4411-203-A and the kit is Part Number: 7782-110-B; the number 4411-203-A alone is not one.')).toEqual(['part:4411-203-A', 'part:7782-110-B']);
    expect(names('Part of the work is Part 5 of the plan.')).toEqual([]);
  });
  it('a file name inside a Markdown link is a reference, not a document number named in the text', () => {
    const r = read('See [the lockout rules](../procedures/SOP-114-lockout.md) for the steps.').ex; expect(r.f).toEqual([]); expect(r.r).toEqual([{ type: 'link', target: '../procedures/SOP-114-lockout.md', pos: 4 }]);
  });
  it('configured patterns: by kind, the first capture group names the thing, and they win an overlap', () => {
    const g: GraphConfig = { patterns: [{ kind: 'tag', regex: '\\bTAG-(\\d{4})\\b' }, { kind: 'site', regex: '\\bPlant [A-Z]\\b' }] };
    expect(names('Valve TAG-0042 stands in Plant B next to SOP-114.', '', g)).toEqual(['tag:0042', 'site:Plant B', 'document:SOP-114']);
    expect(names('SOP-114', '', { patterns: [{ kind: 'mine', regex: 'SOP-\\d+' }] })).toEqual(['mine:SOP-114']);
  });
});

describe('references', () => {
  it('"see / per / refer to Section 4.2", not "Section 4.2 of <something>"', () => {
    expect(read('Verify it. Per Section 4.1 the devices come first; see also clause 7.3. Refer to Section 5 of SOP-201.').ex.r.map((r) => r.type === 'section' ? r.number : '')).toEqual(['4.1', '7.3']);
  });
  it('links to a web address, a mail address and an anchor are not references', () => {
    expect(read('[a](https://example.org/x.md) [b](mailto:' + 'x' + '@' + 'y.org) [c](#top) [d](other.md#part)').ex.r.map((r) => (r.type === 'link' ? r.target : ''))).toEqual(['other.md#part']);
  });
  it('a document carries its own number when its file name, first heading or first lines say so', () => {
    const m = makeMatchers(settingsOf());
    expect(ownNumbers('procedures/SOP-114-lockout.md', '', '', m)).toEqual(['SOP-114']); expect(ownNumbers('a/lockout.md', 'SOP-115 Lockout', '', m)).toEqual(['SOP-115']);
    expect(ownNumbers('a/lockout.md', 'Lockout', 'Revision B\nDocument No: SOP-116\n', m)).toEqual(['SOP-116']); expect(ownNumbers('a/lockout.md', 'Lockout', 'nothing here', m)).toEqual([]);
  });
});

describe('people are never entities', () => {
  it('looksLikePerson: a given name first, a title in front, a suffix; not a plain term', () => {
    for (const n of ['Maria Gonzalez', 'Thomas Becker', 'Dr. Anna Schmidt', 'Mr James Wilson', 'Robert Chen Jr', 'Olivia Martin']) expect(looksLikePerson(n), n).toBe(true);
    for (const n of ['Pin Gauge', 'Quality Manager', 'First Article Inspection', 'Press 4', 'Maria 2']) expect(looksLikePerson(n), n).toBe(false);
  });
  it('a name in a bold label, a Term (ABBR), a table row or a "means" sentence is dropped', () => {
    expect(names('**Maria Gonzalez**: quality lead for the press line and the gauges.')).toEqual([]);
    expect(names('Olivia Martin (OM) prepared the plan. James Wilson (JW) approved it.')).toEqual([]);
    expect(names('| Term | Definition |\n|---|---|\n| Thomas Becker | maintenance supervisor of the press line |\n')).toEqual([]);
    expect(names('"Robert Chen" means the author of the plan.')).toEqual([]);
    expect(names('Prepared by Anna Schmidt, approved by Thomas Becker and reviewed by Mr. James Wilson.')).toEqual([]);
  });
  it('a name caught by a configured pattern is dropped too', () => { expect(names('Maria Gonzalez called Thomas Becker.', '', { patterns: [{ kind: 'contact', regex: '\\b[A-Z][a-z]+ [A-Z][a-z]+\\b' }] })).toEqual([]); });
});

describe('names are text', () => {
  it('cleanName: control and bidirectional characters out, markup characters at the ends out, 80 characters at most', () => {
    expect(cleanName('  **Bad\u202eTerm\u001b[0m**  ')).toBe('Bad Term');   // (the `[` of the escape sequence is never closed: it goes with what follows it, 0.10.2)
     expect(cleanName('x'.repeat(200))).toHaveLength(80); expect(cleanName('\u0007\u0000')).toBe('');
  });
  it('oneLine: one line, no control characters, cut with an ellipsis', () => { expect(oneLine('a\nb\u001b[31mc\u2028d')).toBe('a b [31mc d'); expect(oneLine('x'.repeat(300), 20)).toHaveLength(20); });
  it('keys: case, plural s and spacing merge; identifiers merge by capitals and hyphens', () => {
    expect(termKey('Pin Gauges')).toBe(termKey('pin   gauge')); expect(termKey('Batteries')).toBe('battery'); expect(termKey('Gases')).toBe('gas'); expect(singular('process')).toBe('process'); expect(singular('analysis')).toBe('analysis');
    expect(identKey('iso 9001:2015')).toBe(identKey('ISO-9001:2015')); expect(standardName('ISO-9001:2015')).toBe('ISO 9001:2015'); expect(standardName('ASTM A36')).toBe('ASTM A36');
  });
  it('slug: Latin letters and digits only; a long name ends in a hash so long names never share an id; nothing Latin = empty', () => {
    expect(slug('Pin Gauge / No.1')).toBe('pin-gauge-no-1'); const a = slug('x '.repeat(60) + 'a'); const b = slug('x '.repeat(60) + 'b'); expect(a).not.toBe(b); expect(a.length).toBeLessThanOrEqual(80); expect(slug('漢字')).toBe('');
  });
});

describe('the guards on a configured pattern', () => {
  const refused: Array<[string, string, string]> = [
    ['nested repeat', '(a+)+$', 'repeated group'], ['alternative in a repeat', '(a|aa)*b', 'repeated group'], ['version-like nested repeat', '(?:\\d+\\.)+\\d+', 'repeated group'], ['back-reference', '(a)\\1', 'back-references'],
    ['empty text matches', 'a*', 'empty text'], ['not a regular expression', '([a-z', 'unbalanced'], ['too long', 'a'.repeat(401), 'longer than'], ['empty', '', 'empty'],
  ];
  for (const [label, rx, why] of refused) it(`refuses: ${label}`, () => { expect(staticProblem(rx)).toContain(why); });
  it('refuses unknown or repeated flags', () => { expect(staticProblem('a', 'g')).toContain('flags'); expect(staticProblem('a', 'ii')).toContain('flags'); expect(staticProblem('a', 'iu')).toBeNull(); });
  it('accepts what is linear, and every built-in pattern passes the same check', () => {
    expect(staticProblem('\\bTAG-(\\d{4})\\b')).toBeNull(); expect(staticProblem('[A-Z]{2,5}-\\d{2,6}(?:-\\d{1,3})?')).toBeNull(); expect(staticProblem('\\p{Lu}{2}\\d+', 'u')).toBeNull();
    for (const d of DEFAULT_PATTERNS) expect(staticProblem(d.regex), d.kind).toBeNull();
  });
  it('a pattern the static check cannot judge is cut off by the time limit: bounded time, the passage is skipped, three strikes switch it off', () => {
    const rx = '(?:a?){34}a{34}'; expect(staticProblem(rx)).toBeNull();
    const run = guardedRunner(rx, '', 30); const text = 'a'.repeat(33) + '!' + 'a'.repeat(40); const t0 = Date.now(); const out: unknown[] = [];
    for (let i = 0; i < PATTERN_STRIKES + 2; i++) out.push(run.run(text));
    expect(Date.now() - t0).toBeLessThan(4000); expect(out.slice(0, PATTERN_STRIKES)).toEqual(Array(PATTERN_STRIKES).fill('timeout')); expect(run.off()).toBe(true); expect(run.strikes()).toBe(PATTERN_STRIKES);
  });
  it('the guarded runner finds what a normal pattern finds, with the first capture group', () => {
    const run = guardedRunner('\\bTAG-(\\d{4})\\b', ''); expect(run.run('see TAG-0042 and TAG-0043')).toEqual([{ index: 4, text: 'TAG-0042', group: '0042' }, { index: 17, text: 'TAG-0043', group: '0043' }]);
  });
  it('the settings report what was refused and keep what is fine (never a crash)', () => {
    const s = settingsOf({ patterns: [{ kind: 'bad', regex: '(a+)+' }, { kind: 'ok', regex: 'OK-\\d+' }, { kind: 'Topic', regex: 'x' }, { kind: 'topic', regex: 'x' }, { kind: 'z', regex: 5 as unknown as string }, null as never, { kind: 'f', regex: 'a', flags: 'x' }] });
    expect(s.custom).toBe(1); expect(s.problems.map((p) => p.split(':')[0])).toEqual(['pattern 1 (bad)', 'pattern 3', 'pattern 4', 'pattern 5', 'pattern 6', 'pattern 7 (f)']);
    expect(s.patterns.filter((p) => !p.builtin).map((p) => p.kind)).toEqual(['ok']);
  });
});
