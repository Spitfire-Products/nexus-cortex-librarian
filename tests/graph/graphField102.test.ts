// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE SECOND FIELD ROUND on the entity graph (0.10.2), on invented text only. Each section is one refinement, with cases that failed before it and pass after it (the rules of 0.10.1 gave the "before" results quoted in the comments):
//   1. names of terms that are not names (an article, a piece of a sentence, an unbalanced bracket, a bare emphasised word, an imperative; a role, a kind of document or a process family only with a glossary or a strong cue)
//   2. letter-spaced headings with odd gaps or punctuation
//   3. a document that declares its own number in its text is that number (and its file name is "also written")
//   4. plain words for the document counts of the summary, status and doctor
//   5. a heading that is only a document number and a title is no topic: the passages belong to the document
//   6. a mentions list that was cut keeps the true count of documents
//   7. rules version 3, and a regression pin over the package's own fixture corpus.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import type { GraphConfig } from '../../src/config.js';
import { formatDocumentCounts, formatGraphSummary } from '../../src/graphBuild.js';
import { resolveGraph } from '../../src/graphConfig.js';
import { formatEntityResult, formatGraphReport, graphReport } from '../../src/graphReport.js';
import { cleanName, extractChunk, joinSpaced, makeMatchers, termNameProblem, weakNameProblem } from '../../src/graphRules.js';
import { graphDocsPath, graphPath, readGraphFile } from '../../src/graphStore.js';
import { GRAPH_RULES_VERSION, type GraphFile } from '../../src/graphTypes.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { VERSION } from '../../src/version.js';
import { makeGWorld, HOSTILE, type GWorld } from './fixture.js';

let wd: GWorld | undefined; afterEach(() => { wd?.cleanup(); wd = undefined; });
const world = (files: Record<string, string>): GWorld => { wd = makeGWorld({ files, second: false }); return wd; };
const graphOf = (w: GWorld, id = 'handbook'): GraphFile => readGraphFile(graphPath(w.store, id))!;
const ofKind = (g: GraphFile, kind: string): string[] => Object.entries(g.entities).filter(([, e]) => e.kind === kind).map(([id]) => id).sort();
const nameOf = (g: GraphFile, kind: string): string[] => Object.values(g.entities).filter((e) => e.kind === kind).map((e) => e.name).sort();
const settingsOf = (graph: GraphConfig = {}) => { const r = resolveGraph({ corpora: [], graph }, {}, {}); if (r.kind !== 'on') throw new Error('not on'); return r.s; };
/** the defined terms the rules find in one passage under a heading trail */
const terms = (text: string, heading = '', graph: GraphConfig = {}): string[] => extractChunk({ heading, text, start: 1, end: 9 }, 'k', makeMatchers(settingsOf(graph)), new Set()).f.filter((f) => f.def).map((f) => f.name);

// ---- 1. names of terms ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

describe('1a. a name that starts with an article or is a piece of a sentence is not a term', () => {
  it('termNameProblem: the names that are refused, and the real names that stay', () => {
    for (const bad of ['A content block', 'An export feature', 'The press line', 'Changed from Alpha and earlier', 'Replaced by the new form', 'Operator is responsible', 'Terms of', 'this page', 'of the press', 'when used']) expect(termNameProblem(bad), bad).toBeDefined();
    for (const ok of ['Pin Gauge', 'First Article Inspection', 'Non-Conformance Report', 'Energy Isolating Device', 'Statistical Process Control', 'Bill of Materials', 'Class A', 'In-Process Inspection', 'Torque Wrench', 'Check Sheet', 'Release Notes', 'Hydraulic Ram', 'Calibration', 'Running total']) expect(termNameProblem(ok), ok).toBeUndefined();
  });
  it('a bold label, a glossary row and "X means" with such a name give no term (0.10.1 gave all of them)', () => {
    expect(terms('**A content block**: a unit of text that is shown on a page of the site.')).toEqual([]);
    expect(terms('**A content block**: a unit of text that is shown on a page.', 'Manual › Glossary')).toEqual([]);
    expect(terms('**An export feature**: allows a user to save the page as a file.', 'Manual › Terms')).toEqual([]);
    expect(terms('| Term | Definition |\n|---|---|\n| A content block | A unit of text shown on a page. |\n')).toEqual([]);
    expect(terms('**Changed from Alpha and earlier**: the older layout that is used on the page.', 'Manual › Terms')).toEqual([]);
    expect(terms('Changed from Alpha and earlier means the older layout is used on the page.')).toEqual([]);
    expect(terms('Operator is responsible means that the person at the press signs the form.')).toEqual([]);
  });
  it('the real definitions beside them are still found', () => {
    expect(terms('**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.')).toEqual(['Pin Gauge']);
    expect(terms('Calibration means the comparison of an instrument with a standard.')).toEqual(['Calibration']);
    expect(terms('| Term | Definition |\n|---|---|\n| Energy Isolating Device | A mechanical device that prevents the transmission of energy. |\n')).toEqual(['Energy Isolating Device']);
  });
});

describe('1b. a bracket in a name is whole or gone, never open', () => {
  it('cleanName keeps a balanced bracket inside the name and drops one that is never closed', () => {
    expect(cleanName('Retention period (30 days, renewable)')).toBe('Retention period (30 days, renewable)');   // (0.10.1: "Retention period (30 days, renewable")
    expect(cleanName('Review cycle (from 2025-01-01)')).toBe('Review cycle (from 2025-01-01)');
    expect(cleanName('Retention period (30 days, renew')).toBe('Retention period');
    expect(cleanName('(draft)')).toBe('draft'); expect(cleanName('**(draft) Scope**')).toBe('(draft) Scope'); expect(cleanName('Scope [old')).toBe('Scope'); expect(cleanName('Scope )')).toBe('Scope');
    expect(cleanName('Retention period (' + 'x'.repeat(100) + ')')).toBe('Retention period');   // (cut at 80 characters inside the bracket: the open part goes)
    expect(cleanName('Pin Gauge (go / no-go) set')).toBe('Pin Gauge (go / no-go) set');
  });
  it('a bold label, a glossary line and a heading with a bracket keep it whole', () => {
    expect(terms('**Retention period (30 days, renewable)**: the time a record is kept before it is removed.')).toEqual(['Retention period (30 days, renewable)']);
    expect(terms('**Review cycle (from 2025-01-01)**: the time between two reviews of a document.')).toEqual(['Review cycle (from 2025-01-01)']);
    expect(terms('Retention period (30 days, renewable): the time a record is kept before removal.', 'Manual › Glossary')).toEqual(['Retention period (30 days, renewable)']);
    expect(terms('Mix (ratio 1:2): two parts of the first and one part of the second for the batch.', 'Manual › Glossary')).toEqual([]);   // (cut inside its bracket: not a name)
  });
  it('on a library: the term and the topic carry the whole bracket, and no name of the graph has an unbalanced one', async () => {
    const w = world({ 'a.md': '# Press Manual (draft)\n\n**Retention period (30 days, renewable)**: the time a record is kept before it is removed from the cabinet.\n\n## Scope (old)\n\nThe retention period (30 days, renewable) applies to every record of the press.\n' }); await w.build({}); const g = graphOf(w);
    expect(nameOf(g, 'term')).toEqual(['Retention period (30 days, renewable)']); expect(nameOf(g, 'topic')).toEqual(['Press Manual (draft)', 'Scope (old)']);
    for (const e of Object.values(g.entities)) { expect((e.name.match(/\(/g) ?? []).length, e.name).toBe((e.name.match(/\)/g) ?? []).length); }
    expect(w.lib({}).entity('retention period (30 days, renewable)').entity?.name).toBe('Retention period (30 days, renewable)');
  });
});

describe('1c. an emphasised word alone is not a definition', () => {
  it('a bold label of one word needs a strong cue (means, is a, refers to, stands for, its expansion); a setting value in capitals never counts without one', () => {
    expect(terms('**Host**: the machine that serves the page to the reader.')).toEqual([]);   // (0.10.1: Host)
    expect(terms('**Atlas**: A platform that is used by the second team.')).toEqual([]);
    expect(terms('**Host**: means the machine that serves the page to the reader.')).toEqual(['Host']);
    expect(terms('**PRIVATE**: Only the owner can read the item from here on.', 'Settings › Terms')).toEqual([]);
    expect(terms('**PRIVATE**: means that only the owner can read the item.', 'Settings › Terms')).toEqual(['PRIVATE']);
    expect(terms('**SPC**: Statistical Process Control as used on the press line.')).toEqual(['SPC']);
  });
  it('in a glossary section a statement about a state or a value is not a definition; a defining clause is', () => {
    expect(terms('**Unset**: no value is stored for the key in the file.', 'Settings › Terms')).toEqual([]);
    expect(terms('**Running total**: shown in the footer of each report page.', 'Report › Definitions')).toEqual([]);
    expect(terms('**Running total**: the sum of the rows above it on the page.', 'Report › Definitions')).toEqual(['Running total']);
    expect(terms('**Tier**: level of service for one customer group.', 'Manual › Glossary')).toEqual(['Tier']);
    expect(terms('**Ram**: piston', 'Manual › Glossary')).toEqual([]);
  });
  it('a table whose header says "Name" is a table of settings, not a glossary, unless the next column is a definition', () => {
    expect(terms('| Name | Description |\n|---|---|\n| Host | The server address that is used to connect. |\n')).toEqual([]);   // (0.10.1: Host)
    expect(terms('| Name | Meaning |\n|---|---|\n| Host | The server address that is used to connect. |\n')).toEqual(['Host']);
    expect(terms('| Term | Definition |\n|---|---|\n| UNSET | No value is stored for the key. |\n')).toEqual([]);
  });
  it('a bold label that starts with an imperative verb is refused even with an article after the colon', () => {
    expect(terms('**Deploy note**: A restart is needed after each change to the file.')).toEqual([]);   // (0.10.1: Deploy note)
  });
});

describe('1d. imperative labels are refused; roles, kinds of document and process families are WEAK terms', () => {
  it('termNameProblem refuses imperatives whatever the cue; weakNameProblem names the three weak kinds', () => {
    expect(termNameProblem('Check the seals')).toBe('an imperative phrase'); expect(termNameProblem('Verify all')).toBe('an imperative phrase'); expect(termNameProblem('Install the guard')).toBeDefined();
    for (const weak of ['Operator', 'Shift Lead', 'Quality Manager', 'Press Operator', 'Work Instruction', 'Work Instructions', 'Standard Operating Procedure', 'Receiving Process', 'Corrective Action Process', 'Product Family']) { expect(termNameProblem(weak), weak).toBeUndefined(); expect(weakNameProblem(weak), weak).toBeDefined(); }
    for (const strong of ['Boolean Operator', 'Pin Gauge', 'Statistical Process Control', 'Check Sheet', 'Torque Wrench', 'Class A']) expect(weakNameProblem(strong), strong).toBeUndefined();
    expect(weakNameProblem('Shift Lead')).toBe('the name of a role'); expect(weakNameProblem('Work Instruction')).toBe('the name of a kind of document'); expect(weakNameProblem('Receiving Process')).toBe('the name of a process family');
  });
  it('inside a glossary section or a glossary table such a name is a term when it is defined (a strong or an article cue, or a clause)', () => {
    expect(terms('**Operator**: The person who runs the press and records each cycle.', 'Manual › Glossary')).toEqual(['Operator']);
    expect(terms('**Work Instruction**: A document that describes one task step by step.', 'Manual › Glossary')).toEqual(['Work Instruction']);
    expect(terms('| Term | Definition |\n|---|---|\n| Corrective Action Process | The steps taken after a nonconformity is found. |\n')).toEqual(['Corrective Action Process']);
    expect(terms('| Term | Meaning |\n|---|---|\n| Shift Lead | The person who runs one line for the length of a shift. |\n')).toEqual(['Shift Lead']);
  });
  it('outside a glossary it needs a strong cue: a duty, a bare clause or an article is not enough', () => {
    expect(terms('**Shift Lead**: Approves the checklist before the line starts.')).toEqual([]);
    expect(terms('**Work Instruction**: Stored in the document register under each line.')).toEqual([]);
    expect(terms('**Work Instruction**: A document that describes one task step by step.')).toEqual([]);
    expect(terms('**Work Instruction** means a document that describes one task step by step.')).toEqual(['Work Instruction']);
    expect(terms('Corrective Action Process is defined as the steps taken after a nonconformity is found.')).toEqual(['Corrective Action Process']);
    expect(terms('**Shift Lead**: is the person who runs the line during one shift of the plant.')).toEqual(['Shift Lead']);
    expect(terms('Standard Operating Procedure (SOP) is the form in which each task is written down.')).toEqual(['Standard Operating Procedure']);
  });
  it('a technical name that only ends on a role word is a normal name: any definition makes it a term', () => {
    expect(terms('**Boolean Operator**: A word such as AND, OR or NOT that joins two conditions.')).toEqual(['Boolean Operator']);
    expect(terms('**Check the seals**: the seals must be whole before every shift starts.', 'Manual › Glossary')).toEqual([]);
    expect(terms('Statistical Process Control means the use of statistics to watch a process.')).toEqual(['Statistical Process Control']);
    expect(terms('Check Sheet means a form on which counts are marked while the work is done.')).toEqual(['Check Sheet']);
  });
});

describe('1. on a library of notes: how many terms there were and are', () => {
  // Invented notes: 10 real definitions (among them a role, a kind of document and a process family, each defined in a glossary or with `means`) and 8 labels that are not (articles, fragments, settings, an imperative, a setting value).
  const NOTES = `# Notes

## Terms

**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.
**Datum**: refers to the reference point on a part that all measures start from.
**Torque Wrench**: a tool that applies a set torque to a fastener.
**Retention period (30 days, renewable)**: the time a record is kept before it is removed.
**A content block**: a unit of text that is shown on a page.
**Changed from Alpha and earlier**: the older layout that is used on the page.
**PRIVATE**: Only the owner can read the item from here on.
**Unset**: no value is stored for the key in the file.
**Running total**: shown in the footer of each report page.
**Check the seals**: the seals must be whole before every shift starts.

## Definitions

Work Instruction means a controlled document that lists the steps of one task.
Receiving Process means the steps by which goods are accepted at the dock.
**Operator**: The person who runs the press and records each cycle.
Calibration means the comparison of an instrument with a standard.
Statistical Process Control (SPC) is used to follow the ram speed on the press.
**Hydraulic Ram**: the piston that moves inside the cylinder and applies the force.

## Settings

**Shift Lead**: Approves the checklist before the line starts.
**Deploy note**: A restart is needed after each change to the file.
**Host**: the machine that serves the page to the reader.
`;
  it('10 terms and 25 relations; the 0.10.1 rules made 18 terms and 65 relations from the same page', async () => {
    const w = world({ 'notes.md': NOTES }); await w.build({}); const g = graphOf(w); expect(g.relations).toHaveLength(25);
    expect(nameOf(g, 'term')).toEqual(['Calibration', 'Datum', 'Hydraulic Ram', 'Operator', 'Pin Gauge', 'Receiving Process', 'Retention period (30 days, renewable)', 'Statistical Process Control', 'Torque Wrench', 'Work Instruction']);
  });
});

// ---- 2. letter-spaced headings ----------------------------------------------------------------------------------------------------------------------------------------------------------------------

describe('2. letter-spaced headings: the variants 0.10.1 left alone', () => {
  it('punctuation on the first or last letter stays where it was (0.10.1: "SAFET Y:")', () => {
    expect(joinSpaced('S A F E T Y:')).toBe('SAFETY:'); expect(joinSpaced('S A F E T Y.')).toBe('SAFETY.'); expect(joinSpaced('(S A F E T Y)')).toBe('(SAFETY)'); expect(joinSpaced('"S A F E T Y"')).toBe('"SAFETY"');
    expect(joinSpaced('S A F E T Y   R U L E S:')).toBe('SAFETY RULES:');
  });
  it('mixed single and double spaces between letters: the odd gap inside a word is noise, a gap two wider or a word of three on each side is a boundary (0.10.1: "SA FETY")', () => {
    expect(joinSpaced('S A  F E T Y')).toBe('SAFETY'); expect(joinSpaced('S A F E  T Y')).toBe('SAFETY'); expect(joinSpaced('S  A  F  E  T  Y')).toBe('SAFETY');   // (0.10.1 left the last one as it was)
    expect(joinSpaced('S A F E T Y  R U L E S')).toBe('SAFETY RULES'); expect(joinSpaced('S A F E T Y   R U L E S')).toBe('SAFETY RULES'); expect(joinSpaced('S  A  F  E  T  Y   R  U  L  E  S')).toBe('SAFETY RULES');
    expect(joinSpaced('P A R T  A')).toBe('PART A'); expect(joinSpaced('S A F E T Y   O F   W O R K')).toBe('SAFETY OF WORK');
  });
  it('a trailing number or a normal word after a letter-spaced first word is kept apart', () => {
    expect(joinSpaced('S A F E T Y 4')).toBe('SAFETY 4'); expect(joinSpaced('S A F E T Y   R U L E S  2')).toBe('SAFETY RULES  2'); expect(joinSpaced('S A F E T Y  4.1 Press')).toBe('SAFETY  4.1 Press');
    expect(joinSpaced('S A F E T Y rules and duties')).toBe('SAFETY rules and duties'); expect(joinSpaced('S A F E T Y   Rules and Duties')).toBe('SAFETY   Rules and Duties'); expect(joinSpaced('S A F E T Y   I')).toBe('SAFETY I');
  });
  it('what 0.10.1 joined is joined the same, and what is not letter-spacing is not touched', () => {
    expect(joinSpaced('S A F E T Y')).toBe('SAFETY'); expect(joinSpaced('S A F E T Y   P R O C E D U R E')).toBe('SAFETY PROCEDURE'); expect(joinSpaced('1 S A F E T Y')).toBe('1 SAFETY'); expect(joinSpaced('Form A B C')).toBe('Form ABC');
    expect(joinSpaced('Part A B')).toBe('Part A B'); expect(joinSpaced('A B')).toBe('A B'); expect(joinSpaced('J. R. R.')).toBe('J. R. R.'); expect(joinSpaced('')).toBe('');
  });
  it('on a library: the topic is named by the joined heading, whichever way the letters were spaced', async () => {
    const w = world({ 'm.md': '# Press Manual\n\n## S A F E T Y:\n\nWear eye protection near the press at all times and keep the guards closed.\n\n## S A  F E T Y   R U L E S\n\nThe rules of the press line are listed here in plain words for the reader.\n\n## S  A  F  E  T  Y   4\n\nA third heading with a number after the spaced word and more words after it.\n' }); await w.build({});
    expect(nameOf(graphOf(w), 'topic')).toEqual(['Press Manual', 'SAFETY', 'SAFETY 4', 'SAFETY RULES']);
  });
});

// ---- 3. a document that declares its own number ------------------------------------------------------------------------------------------------------------------------------------------------------

describe('3. a document that carries its number in its text is one entity with it', () => {
  const BODY = 'Isolate the supply first and then lock it with your own lock and tag before the work starts.\n';
  const CITES = { 'plan.md': '# Plan\n\nThe press is serviced under SOP-114 and the older QX-114 rules, as the plan says.\n' };
  const docs = async (text: string, g: GraphConfig = {}): Promise<Record<string, string[]>> => { const w = world({ ...CITES, 'lockout.md': text + '\n\n' + BODY }); await w.build(g); const e = graphOf(w).entities; w.cleanup(); wd = undefined; return Object.fromEntries(Object.entries(e).filter(([, x]) => x.kind === 'document').map(([id, x]) => [id, x.aliases ?? []])); };
  it('more ways to label the number: Document Ref, Document Code, Procedure No., Doc Control No (0.10.1: two entities, `lockout` and `sop-114`)', async () => {
    for (const label of ['Document Ref: SOP-114', 'Document Code: SOP-114', 'Procedure No.: SOP-114', 'Doc. Control No: SOP-114', 'SOP No: SOP-114', 'Document ID | SOP-114']) {
      const d = await docs(`# Lockout\n\n${label}`); expect(Object.keys(d).sort(), label).toEqual(['handbook:document:plan', 'handbook:document:qx-114', 'handbook:document:sop-114']); expect(d['handbook:document:sop-114'], label).toEqual(['lockout']);
    }
  });
  it('a title written as a plain first line: the number at its start, or at its end after a dash, a colon or a bracket', async () => {
    for (const title of ['SOP-114 Lockout Tagout', 'SOP-114: Lockout Tagout', 'Lockout Tagout - SOP-114', 'Lockout Tagout (SOP-114)']) { const d = await docs(title); expect(Object.keys(d).sort(), title).toEqual(['handbook:document:plan', 'handbook:document:qx-114', 'handbook:document:sop-114']); expect(d['handbook:document:sop-114'], title).toEqual(['lockout']); }
  });
  it('a number of your own pattern (kind document) in the label counts the same', async () => {
    const d = await docs('# Lockout\n\nDoc Code: QX-114', { patterns: [{ kind: 'document', regex: '\\bQX-\\d{3}\\b' }] }); expect(d['handbook:document:qx-114']).toEqual(['lockout']); expect(d).not.toHaveProperty('handbook:document:lockout');
  });
  it('what is not the document\'s own number stays out: a sentence that ends with a number, a number in the middle of a title, a bare "Reference:" line', async () => {
    for (const text of ['The rules say to see SOP-114.', 'Lockout per SOP-114 rules', '# Lockout\n\nReference: SOP-114']) { const d = await docs(text); expect(d, text).toHaveProperty('handbook:document:lockout'); expect(d['handbook:document:sop-114'] ?? [], text).toEqual([]); }
  });
  it('`entity` shows the number as the name and the file name as "also written"; the file path finds it too', async () => {
    const w = world({ ...CITES, 'lockout.md': '# Lockout\n\nProcedure No.: SOP-114\n\n' + BODY }); await w.build({}); const lib = w.lib({}); const r = lib.entity('SOP-114');
    expect(r.entity).toMatchObject({ id: 'handbook:document:sop-114', name: 'SOP-114', aliases: ['lockout'] }); expect(formatEntityResult('SOP-114', r)).toMatch(/also written: lockout/); expect(lib.entity('lockout.md').entity?.id).toBe('handbook:document:sop-114');
  });
});

// ---- 4. plain words for the counts -------------------------------------------------------------------------------------------------------------------------------------------------------------------

describe('4. documents of the library and numbers that are only cited', () => {
  const files = { 'a.md': '# A\n\nSee SOP-114 and WI-0021 and also WI-0033 for the rules of the line.\n', 'b.md': '# B\n\nThe plan names SOP-114 once more in a single line of text.\n' };
  it('formatDocumentCounts: the words', () => {
    expect(formatDocumentCounts(42, 43)).toBe('42 documents in the library; 43 other document numbers are cited but are not files here');
    expect(formatDocumentCounts(1, 1)).toBe('1 document in the library; 1 other document number is cited but is not a file here'); expect(formatDocumentCounts(5, 0)).toBe('5 documents in the library'); expect(formatDocumentCounts(5, undefined)).toBe('5 documents in the library');
    expect(formatDocumentCounts(1200, 1500)).toBe('1,200 documents in the library; 1,500 other document numbers are cited but are not files here');
  });
  it('the summary of index / refresh, status and doctor say it in those words; the JSON keeps its names and adds `citedNumbers`', async () => {
    const w = world(files); const s = (await w.build({}))!; expect(s).toMatchObject({ documents: 2, citedNumbers: 3 });
    expect(formatGraphSummary('handbook', s)).toMatch(/^handbook: entity graph made: \d+ entities, \d+ relations; 2 documents in the library; 3 other document numbers are cited but are not files here \(rules v3; 2 read now, 0 unchanged\)/);
    const again = (await w.build({}))!; expect(again.state).toBe('unchanged'); expect(formatGraphSummary('handbook', again)).toMatch(/entity graph up to date: .*2 documents in the library; 3 other document numbers are cited but are not files here/);
    const g = graphOf(w); expect(g.counts).toMatchObject({ entities: expect.any(Number), relations: expect.any(Number), documents: 2, mentions: expect.any(Number), citedNumbers: 3 }); expect(g.documents).toHaveLength(2);
    const cfg = w.cfg({}); const r = graphReport(cfg, cfg.corpora[0]!, w.store, w.env)!; expect(r).toMatchObject({ state: 'built', documents: 2, citedNumbers: 3, entities: g.counts.entities });
    expect(formatGraphReport('handbook', r)[0]).toMatch(/entity graph \(rules\) built: \d+ entities, \d+ relations; 2 documents in the library; 3 other document numbers are cited but are not files here \(rules v3, made /);
    const status = formatStatus(libraryStatus(w.home, { env: w.env, light: true }, cfg)); expect(status).toMatch(/2 documents in the library; 3 other document numbers are cited but are not files here/); expect(status).not.toMatch(/ documents \(rules/);
    expect(JSON.parse(JSON.stringify(libraryStatus(w.home, { env: w.env, light: true }, cfg).libraries[0]!.graph)).citedNumbers).toBe(3);
  });
  it('a graph file of the 0.10.1 rules has no `citedNumbers`: the report counts the document entities that are not files', async () => {
    const w = world(files); await w.build({}); const f = graphPath(w.store, 'handbook'); const g = JSON.parse(fs.readFileSync(f, 'utf8')); delete g.counts.citedNumbers; fs.writeFileSync(f, JSON.stringify(g));
    const cfg = w.cfg({}); expect(graphReport(cfg, cfg.corpora[0]!, w.store, w.env)).toMatchObject({ documents: 2, citedNumbers: 3 });
  });
});

// ---- 5. a heading that is only a number and a title ---------------------------------------------------------------------------------------------------------------------------------------------

describe('5. a heading that is a document number and a title is the document, not a topic', () => {
  const A = '# SOP-114 Lockout Tagout\n\nHow to lock out the press before any service work is done on it.\n\n## Purpose\n\nThe purpose of the procedure is stated here in plain words for the reader.\n\n## 4.1 Preparation\n\nCollect the devices from the cage and check each of them before the work.\n';
  const B = '# Plan\n\nThe plan names SOP-114 and the press in one line of text for the reader.\n';
  it('no topic for the heading; its passages and those under it are mentions of the document; the sections hang on the document (0.10.1: a topic "SOP-114 Lockout Tagout" next to the document)', async () => {
    const w = world({ 'a.md': A, 'b.md': B }); await w.build({}); const g = graphOf(w);
    expect(nameOf(g, 'topic')).toEqual(['4.1 Preparation', 'Plan', 'Purpose']); const doc = g.entities['handbook:document:sop-114']!; expect(doc.n).toBe(4);   // (the 3 passages of a.md and the plan's line; 0.10.1: 2)
    const purpose = Object.entries(g.entities).find(([, e]) => e.name === 'Purpose')![0]; expect(g.relations.some((r) => r.kind === 'part_of' && r.src === purpose && r.dst === 'handbook:document:sop-114')).toBe(true);
    expect(g.relations.some((r) => r.kind === 'references' && g.entities[r.src]?.kind === 'topic' && g.entities[r.dst]?.name === '4.1 Preparation')).toBe(false);
    const lib = w.lib({}); const e = lib.entity('SOP-114'); expect(e.entity?.mentions).toBe(4); expect(e.passages?.length).toBe(4);
  });
  it('a heading with the number only, a space form that the library also writes with a hyphen, and your own pattern are the same', async () => {
    const w = world({ 'a.md': '# SOP-114\n\nHow to lock out the press before any service work is done on it.\n', 'b.md': '# WI 204 Press setup\n\nHow to set up the press with the checklist before the first run of the day.\n', 'c.md': '# Plan\n\nThe plan names WI-204 and PR 31 in one line of text for the reader.\n', 'd.md': '# PR 31: Gauge check\n\nHow to check the gauge before each shift with the go and no-go ends.\n' });
    await w.build({ patterns: [{ kind: 'document', regex: '\\bPR \\d{2}\\b' }] }); expect(nameOf(graphOf(w), 'topic')).toEqual(['Plan']);   // (the space form WI 204 is a document number because c.md writes WI-204)
  });
  it('a heading that merely starts with a standard, a word or a section number stays a topic; so does a number heading when the kinds exclude `document`', async () => {
    const w = world({ 'a.md': '# ISO 9001 overview\n\nThe overview of the quality standard for the plant line in some words.\n\n## Section 4 Notes\n\nNotes on the section of the standard that the plant follows each year.\n' }); await w.build({}); expect(nameOf(graphOf(w), 'topic')).toEqual(['ISO 9001 overview', 'Section 4 Notes']);
    const w2 = makeGWorld({ files: { 'a.md': A }, second: false }); try { await w2.build({ kinds: ['topic', 'term'] }); expect(nameOf(graphOf(w2), 'topic')).toContain('SOP-114 Lockout Tagout'); } finally { w2.cleanup(); }
  });
});

// ---- 6. the true count of documents when the mentions list is cut ----------------------------------------------------------------------------------------------------------------------------------

describe('6. a cut mentions list keeps the true count of documents', () => {
  const many = (n: number): Record<string, string> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`d${String(i).padStart(2, '0')}.md`, `# Note ${i}\n\nThe pin gauge is checked first, in note ${i}, before use.\n\n**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.\n`]));
  it('maxMentions 10, a term named in 20 passages of 20 documents: 20 documents are counted, 10 or fewer are listed, and both say so (0.10.1: "of 9 documents")', async () => {
    const w = world(many(20)); await w.build({ maxMentions: 10 }); const g = graphOf(w); expect(g.entities['handbook:term:pin-gauge']).toMatchObject({ n: 20, nd: 20 }); expect(g.mentions['handbook:term:pin-gauge']).toHaveLength(10);
    const r = w.lib({ maxMentions: 10 }).entity('pin gauge'); expect(r.entity).toMatchObject({ mentions: 20, documentCount: 20 }); expect(r.documents.length).toBeLessThan(20); expect(r.documentsCut).toEqual({ listed: r.documents.length, of: 20 });
    const text = formatEntityResult('pin gauge', r); expect(text).toMatch(/named in 20 passages of 20 documents/); expect(text).toMatch(new RegExp(`documents \\(first ${Math.min(10, r.documents.length)} of 20\\): `)); expect(text).not.toMatch(/20\+/);
  });
  it('nothing cut: no `nd`, no `documentsCut`, the plain list', async () => {
    const w = world(many(4)); await w.build({}); const g = graphOf(w); expect(g.entities['handbook:term:pin-gauge']).not.toHaveProperty('nd'); const r = w.lib({}).entity('pin gauge'); expect(r.entity?.documentCount).toBe(4); expect(r).not.toHaveProperty('documentsCut');
    const text = formatEntityResult('pin gauge', r); expect(text).toMatch(/named in 4 passages of 4 documents/); expect(text).toMatch(/\n {2}documents: /);
  });
  it('the default cap: exactly 20 documents print "20" (0.10.1: "20+"), and 25 documents print 25 with the first 10 listed', async () => {
    const w = world(many(20)); await w.build({}); const t20 = formatEntityResult('pin gauge', w.lib({}).entity('pin gauge')); expect(t20).toMatch(/named in 20 passages of 20 documents/); expect(t20).not.toMatch(/20\+/);
    w.cleanup(); wd = undefined; const w25 = world(many(25)); await w25.build({}); const r = w25.lib({}).entity('pin gauge'); expect(r.documents).toHaveLength(20); expect(r.entity?.documentCount).toBe(25); expect(r.documentsCut).toEqual({ listed: 20, of: 25 });
    const t25 = formatEntityResult('pin gauge', r); expect(t25).toMatch(/named in 25 passages of 25 documents/); expect(t25).toMatch(/documents \(first 10 of 25\): /);
  });
  it('copies of one document are one document in the count', async () => {
    const files: Record<string, string> = { 'a.md': many(1)['d00.md']!, 'a.txt': many(1)['d00.md']!, 'b.md': many(2)['d01.md']! }; const w = world(files); await w.build({}); expect(w.lib({}).entity('pin gauge').entity?.documentCount).toBe(2);
  });
});

// ---- 7. rules version 3, the version, and the pin over the fixture corpus ------------------------------------------------------------------------------------------------------------------------------

describe('7. rules version 3 and the version of the package', () => {
  it('the rules are version 3 (unchanged since 0.10.2) and the package says 0.11.0', () => { expect(GRAPH_RULES_VERSION).toBe(3); expect(VERSION).toBe('0.11.0'); });
  it('a graph.json and a graph.docs.json of the 0.10.1 rules (version 2) are out of date and are made again from every document', async () => {
    const w = world({ 'a.md': '# SOP-114 A\n\nDocument No: SOP-114\n\n## Purpose\n\nThe plant follows ISO 9001:2015 in every line of its work.\n\n**Host**: the machine that serves the page to the reader.\n' }); await w.build({});
    const f = graphPath(w.store, 'handbook'); const g = JSON.parse(fs.readFileSync(f, 'utf8')); g.rulesVersion = 2; g.entities['handbook:term:host'] = { kind: 'term', name: 'Host', n: 1 }; fs.writeFileSync(f, JSON.stringify(g));
    const dp = graphDocsPath(w.store, 'handbook'); const d = JSON.parse(fs.readFileSync(dp, 'utf8')); d.rulesVersion = 2; fs.writeFileSync(dp, JSON.stringify(d));
    const cfg = w.cfg({}); expect(graphReport(cfg, cfg.corpora[0]!, w.store, w.env)).toMatchObject({ state: 'stale', reason: expect.stringMatching(/other rules/) }); expect(w.lib({}).entity('handbook:term:host').note).toMatch(/other rules or settings/);
    const s = (await w.build({}))!; expect(s).toMatchObject({ state: 'built', reextracted: 1, reused: 0 }); expect(graphOf(w).rulesVersion).toBe(3); expect(graphOf(w).entities).not.toHaveProperty('handbook:term:host'); expect(graphReport(cfg, cfg.corpora[0]!, w.store, w.env)).toMatchObject({ state: 'built', rulesVersion: 3 });
  });
});

describe('7. regression pin: the package\'s own fixture corpus keeps every entity that is right', () => {
  // The two libraries of fixture.ts (the manual set and the second library) and the hostile notes, built by the rules of 0.10.1 and by these. 0.10.1: handbook 43 entities, 51 relations; vault 7, 10. Now: 41 / 49 and 5 / 8.
  // Gone, each with its reason: the topic of a heading that is a document number and a title (SOP-114 Lockout Tagout, SOP-201 Press Maintenance, SOP-900 Secret Process, SOP-901 Companion): their sections now hang on the document;
  // the topics below them get a shorter id (the heading is no longer in their path). Renamed: the term `Bad Term [0m` is `Bad Term` (an open bracket is dropped), the term `img src=x onerror=alert(1` is `img src=x onerror=alert(1)` (the bracket is whole).
  const KEEP_HANDBOOK = [
    'document:glossary', 'document:press-manual', 'document:sop-114', 'document:sop-201', 'document:team', 'document:wi-0021', 'document:hostile',
    'part:4411-203-a', 'part:7782-110-b', 'standard:astm-e8', 'standard:en-693', 'standard:iso-12100', 'standard:iso-45001', 'standard:iso-9001',
    'term:energy-isolating-device', 'term:first-article-inspection', 'term:hydraulic-ram', 'term:lockout-device', 'term:non-conformance-report', 'term:pin-gauge', 'term:statistical-process-control',
  ];
  it('every document, part, standard and term of the manual set is still there, with its mentions; nothing new but the renamed hostile terms and the shorter topic ids', async () => {
    wd = makeGWorld({ extraFirst: { 'notes/hostile.md': HOSTILE } }); await wd.build({}); await wd.build({}, 'vault'); const g = graphOf(wd); const ids = Object.keys(g.entities).map((x) => x.split(':').slice(1).join(':'));
    for (const k of KEEP_HANDBOOK) expect(ids, k).toContain(k);
    expect(g.counts).toMatchObject({ entities: 41, relations: 49, documents: 6, citedNumbers: 1 }); expect(nameOf(g, 'term')).toEqual(['Bad Term', 'Energy Isolating Device', 'First Article Inspection', 'Hydraulic Ram', 'Lockout Device', 'Non-Conformance Report', 'Pin Gauge', 'Statistical Process Control', 'img src=x onerror=alert(1)']);
    expect(g.entities['handbook:term:pin-gauge']!.n).toBe(4); expect(g.entities['handbook:term:first-article-inspection']).toMatchObject({ aliases: ['FAI'], n: 2 });
    expect(Object.values(g.entities).some((e) => e.kind === 'topic' && /^SOP-(?:114|201) /.test(e.name))).toBe(false);
    const v = graphOf(wd, 'vault'); expect(v.counts).toMatchObject({ entities: 5, relations: 8, documents: 2, citedNumbers: 0 }); expect(nameOf(v, 'term')).toEqual(['Quokka Coupling']); expect(nameOf(v, 'topic')).toEqual(['Zebra Glossary']);
  });
});
