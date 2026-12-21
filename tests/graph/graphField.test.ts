// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE FIRST FIELD ROUND on the entity graph (0.10.1), on invented documents: a mentions cut is not a truncation; a bold label is a defined term only when it is a definition; copies of one document are one document; a standard with
// and without its year is one entity; a document is one entity with its own number; numbers written with a space (safe only when the library also writes them with a hyphen); topics (running header and footer lines out,
// letter-spaced headings joined, the heading is the name); `related` and `entity` take a path as the library shows it; the kill switch hides the help section, `entity` text merges the two directions of a neighbour, `status`
// names a graph file left behind. Twin copies are Markdown / text files with the same name and another extension (a Word file and its PDF cannot be built cheaply here: the rule keys on the path without the extension).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { GraphConfig } from '../../src/config.js';
import { doctorReport } from '../../src/doctor.js';
import { formatGraphSummary, mergeGraph } from '../../src/graphBuild.js';
import { DEFAULT_MAX_MENTIONS, resolveGraph } from '../../src/graphConfig.js';
import { formatEntityResult, formatGraphReport, formatRelatedResult, graphReport, leftoverGraph } from '../../src/graphReport.js';
import { extractChunk, isInstruction, isRunningLine, joinSpaced, makeMatchers, readsAsDefinition, weakOwnNumbers } from '../../src/graphRules.js';
import { graphDocsPath, graphPath, readGraphFile, type DocEx } from '../../src/graphStore.js';
import { GRAPH_RULES_VERSION, type GraphFile } from '../../src/graphTypes.js';
import { graphHelp, HELP } from '../../src/help.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { makeGWorld, w as put, type GWorld } from './fixture.js';

let wd: GWorld | undefined; afterEach(() => { wd?.cleanup(); wd = undefined; });
const world = (files: Record<string, string>): GWorld => { wd = makeGWorld({ files, second: false }); return wd; };
const graphOf = (w: GWorld, id = 'handbook'): GraphFile => readGraphFile(graphPath(w.store, id))!;
const ofKind = (g: GraphFile, kind: string): string[] => Object.entries(g.entities).filter(([, e]) => e.kind === kind).map(([id]) => id).sort();
const nameOf = (g: GraphFile, kind: string): string[] => Object.values(g.entities).filter((e) => e.kind === kind).map((e) => e.name).sort();
const refCount = (g: GraphFile): number => g.relations.filter((r) => r.kind === 'references').reduce((a, r) => a + r.weight, 0);
const settingsOf = (graph: GraphConfig = {}) => { const r = resolveGraph({ corpora: [], graph }, {}, {}); if (r.kind !== 'on') throw new Error('not on'); return r.s; };
const read = (text: string, heading = '', graph: GraphConfig = {}) => extractChunk({ heading, text, start: 1, end: 9 }, 'k', makeMatchers(settingsOf(graph)), new Set()).f.map((f) => `${f.kind}:${f.name}`);

// ---- 1. a mentions cut is not a truncated graph ---------------------------------------------------------------------------------------------------------------------------------------------------

describe('1. a mentions cut is not a truncation', () => {
  const files = (): Record<string, string> => Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`n${i}.md`, `# Note ${i}\n\nThe pin gauge ${i} is checked against SOP-114 before use, and the pin gauge is put back.\n\n**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.\n`]));
  it('the default is 100 mentions (50 before); a cut list drops nothing: no `truncated`, no `dropped`, its own `mentionsCut` with the count and the length', async () => {
    expect(DEFAULT_MAX_MENTIONS).toBe(100); const w = world(files()); await w.build({ maxMentions: 3 }); const g = graphOf(w);
    expect(g.truncated).toBe(false); expect(g).not.toHaveProperty('dropped'); expect(g.mentionsCut).toEqual({ entities: expect.any(Number), max: 3 }); expect(g.mentionsCut!.entities).toBeGreaterThan(0);
    expect(g.mentions['handbook:term:pin-gauge']).toHaveLength(3); expect(g.entities['handbook:term:pin-gauge']!.n).toBe(6);   // (the true count is kept)
  });
  it('the summary, status and doctor say it on a line of its own, as a count; TRUNCATED is for dropped entities or relations only', async () => {
    const w = world(files()); const s = (await w.build({ maxMentions: 3 }))!; const text = formatGraphSummary('handbook', s);
    expect(text).not.toMatch(/TRUNCATED/); expect(text).toMatch(/\n {2}\d+ entities list only their first 3 mentions; the true count is kept/);
    const cfg = w.cfg({ maxMentions: 3 }); const r = graphReport(cfg, cfg.corpora[0]!, w.store, w.env)!; expect(r.truncated).toBe(false); expect(r.mentionsCut?.max).toBe(3);
    const lines = formatGraphReport('handbook', r).join('\n'); expect(lines).not.toMatch(/TRUNCATED/); expect(lines).toMatch(/entities list only their first 3 mentions; the true count is kept/); expect(lines).toMatch(/; not truncated\)/);
    const d = doctorReport(cfg, { env: w.env, cwd: w.home, all: true }).corpora.find((c) => c.id === 'handbook')!.graph!; expect(d.mentionsCut?.entities).toBeGreaterThan(0); expect(formatStatus(libraryStatus(w.home, { env: w.env, light: true }, cfg))).not.toMatch(/TRUNCATED/);
    const one = formatGraphSummary('x', { state: 'built', entities: 1, relations: 0, documents: 1, mentions: 1, reextracted: 1, reused: 0, truncated: false, mentionsCut: { entities: 1, max: 5 }, ms: 1 }); expect(one).toMatch(/1 entity lists only its first 5 mentions/);
  });
  it('a dropped entity is still TRUNCATED, and a graph that has both says both', async () => {
    const w = world(files()); const s = (await w.build({ maxEntities: 10, maxMentions: 3 }))!; const t = formatGraphSummary('handbook', s);
    expect(t).toMatch(/TRUNCATED \(entities 10 of \d+\): raise maxEntities or maxRelations/); expect(t).toMatch(/list only their first 3 mentions/); expect(graphOf(w).truncated).toBe(true);
  });
});

// ---- 2. defined terms are definitions, not labels -------------------------------------------------------------------------------------------------------------------------------------------------

describe('2. defined terms are definitions', () => {
  const NOTES = `# Release notes

## Enable

**Build**: run the script before every release and check the output.
**Enable**: set the flag in the config file and restart the service.
**Collapsed**: see the folded section below for the full list.
- **Tier**: use the second tier for large jobs and keep the cache warm.
- **Core**: open the core panel and check the status light.
1. **Product**: Atlas and Borealis are the names in use this year.
**Build:** open the build log and read the last lines of it.
Tier: a label with some words after it, outside a glossary.

## Core

**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.
**Datum**: refers to the reference point on a part that all measures start from.
**Torque**: means the turning force applied to a fastener.
**SPC**: Statistical Process Control as used on the press line.
`;
  const GLOSS = `# Glossary

**Core**: the central part of a tool that carries the load.
**Tier**: level of service for one customer group.
**Build**: run the script and wait for the output.
**Cache**: set of files kept near the user for fast reading.

| Term | Definition |
|---|---|
| Ram | The piston that moves inside the cylinder. |
`;
  it('a notes-style page full of `**Label**: do something` lines yields no term from them; the definitions in it stay', () => {
    expect(read(NOTES)).toEqual(['term:Pin Gauge', 'term:Datum', 'term:Torque', 'term:SPC']);
  });
  it('a glossary section still yields its terms (a definition without an article too), but never an instruction', () => {
    expect(read(GLOSS, 'Manual › Glossary').sort()).toEqual(['term:Cache', 'term:Core', 'term:Ram', 'term:Tier']);   // Build: "run the script" is an instruction even there
    expect(read('Hydraulic Ram: the piston that moves inside the cylinder and applies force.', 'Manual › Glossary')).toEqual(['term:Hydraulic Ram']); expect(read('Reset: run the reset script and wait for the light.', 'Manual › Glossary')).toEqual([]);
  });
  it('the cues: an article, means, is a / an / the, refers to, stands for, the expansion of an abbreviation; a verb first is an instruction (a noun use such as "set of" is not)', () => {
    for (const t of ['a device that holds', 'an energy source', 'the piston', 'means the force', 'is a method', 'is the number', 'refers to the datum', 'stands for something']) expect(readsAsDefinition('Thing', t), t).toBe(true);
    expect(readsAsDefinition('SPC', 'Statistical Process Control and more words here')).toBe(true); expect(readsAsDefinition('SPC', 'Something Else Entirely')).toBe(false);
    for (const t of ['run the script', 'set the flag', 'Enable it in the file', 'use the second tier', 'see Section 4', 'open the panel', 'Click Save']) { expect(isInstruction(t), t).toBe(true); expect(readsAsDefinition('Thing', t), t).toBe(false); }
    expect(isInstruction('set of rules that apply')).toBe(false); expect(isInstruction('a set of rules')).toBe(false); expect(readsAsDefinition('Thing', 'plain words with no cue at all')).toBe(false);
  });
  it('`Term (ABBR)`, glossary tables and `"X" means` stay as they were', () => {
    expect(read('Statistical Process Control (SPC) is used here.')).toEqual(['term:Statistical Process Control']); expect(read('| Term | Definition |\n|---|---|\n| Gauge | Measures a thing precisely. |\n')).toEqual(['term:Gauge']);
    expect(read('In this manual "Pin Gauge" means a go / no-go gauge for round holes.')).toEqual(['term:Pin Gauge']);
  });
  it('on a library: the notes give 4 terms (the 0.10.0 rules gave 11 on this page: every bold label with a long enough text), and the labels are not named again by the dictionary', async () => {
    const w = world({ 'notes.md': NOTES, 'glossary.md': GLOSS }); await w.build({}); const g = graphOf(w);
    expect(nameOf(g, 'term')).toEqual(['Cache', 'Core', 'Datum', 'Pin Gauge', 'Ram', 'SPC', 'Tier', 'Torque']);
    expect(Object.values(g.entities).some((e) => /^(?:Build|Enable|Collapsed|Product)$/.test(e.name) && e.kind === 'term')).toBe(false);
  });
});

// ---- 3. copies of one document are one document ---------------------------------------------------------------------------------------------------------------------------------------------

describe('3. copies of one document', () => {
  const PROC = '# SOP-114 Lockout\n\nDocument No: SOP-114\n\n## Steps\nIsolate the supply, then follow SOP-201 and check the pin gauge. See [the press manual](press-manual.md) for the details.\n\n**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.\n';
  const OTHER = '# SOP-201 Press\n\nDocument No: SOP-201\n\n## Steps\nThe lockout rules of SOP-114 apply. Use the pin gauge as before.\n';
  const MAN = '# Press Manual\n\nThe press is described here.\n';
  const base = (): Record<string, string> => ({ 'p/SOP-114.md': PROC, 'p/SOP-201.md': OTHER, 'p/press-manual.md': MAN });
  const twins = (): Record<string, string> => ({ ...base(), 'p/SOP-114.txt': PROC.replace(/^#+ /gm, '') });
  it('Markdown / text twins give half the references of the unmerged run, and the document lists its copies', async () => {
    const a = world(twins()); await a.build({}); const merged = graphOf(a); const nodes = merged.documents.length; await a.build({ mergeCopies: false }); const split = graphOf(a);
    expect(split.documents).toHaveLength(4); expect(nodes).toBe(3); expect(merged.documents.find((d) => d.rel === 'p/SOP-114.md')).toMatchObject({ ext: 'md', copies: ['p/SOP-114.txt'] }); expect(merged.documents.some((d) => d.rel === 'p/SOP-114.txt')).toBe(false);
    const from = (g: GraphFile): number => g.relations.filter((r) => r.kind === 'references' && r.src.endsWith('document:sop-114')).reduce((x, r) => x + r.weight, 0);
    expect(from(split)).toBe(4); expect(from(merged)).toBe(2); expect(refCount(split)).toBe(5); expect(refCount(merged)).toBe(3);   // (the twin's two references were counted once per copy before; the references SOP-201 makes are not copies)
    const ref = (g: GraphFile, a2: string, b2: string): number => g.relations.find((r) => r.kind === 'references' && r.src.endsWith(a2) && r.dst.endsWith(b2))?.weight ?? 0;
    expect(ref(merged, 'document:sop-114', 'document:sop-201')).toBe(1); expect(ref(merged, 'document:sop-114', 'document:press-manual')).toBe(1);   // the copy says it again: once
    expect(merged.entities['handbook:term:pin-gauge']!.n).toBe(2); expect(split.entities['handbook:term:pin-gauge']!.n).toBe(3);   // 1 passage of the md file and 1 of SOP-201; the .txt copy adds none (unmerged: it adds its own)
  });
  it('mentions are listed from every copy (a hit on the copy shows its entities); the count is the one copy that names it most', async () => {
    const a = world(twins()); await a.build({}); const g = graphOf(a); const keys = g.mentions['handbook:term:pin-gauge']!; expect(keys.length).toBeGreaterThanOrEqual(g.entities['handbook:term:pin-gauge']!.n);
    expect(Object.values(g.chunks).every((c) => c[0] < g.documents.length)).toBe(true);
  });
  it('`related` and `entity` find the document by the path of a copy; the copy is not a related document of its own document', async () => {
    const a = world({ ...base(), 'p/SOP-114.rst': PROC }); await a.build({}); const g = graphOf(a);
    const d = g.documents.find((x) => x.rel === 'p/SOP-114.md')!; expect(d.copies).toEqual(['p/SOP-114.rst']); const lib = a.lib({});
    const viaCopy = lib.related('p/SOP-114.rst'); expect(viaCopy.found).toBe(true); expect(viaCopy.target!.documentId).toBe('handbook:p/SOP-114.md'); expect(lib.related('p/SOP-114.md').graph).toEqual(viaCopy.graph);
    expect(lib.related('handbook:p/SOP-201.md').related.find((r) => r.drivePath === 'p/SOP-114.md')?.copies).toEqual(['p/SOP-114.rst']); expect(lib.entity('p/SOP-114.rst').entity?.id).toBe('handbook:document:sop-114');
    expect(viaCopy.related.some((r) => r.drivePath === 'p/SOP-114.rst' || r.drivePath === 'p/SOP-114.md')).toBe(false);
  });
  it('the PDF copy of a document is its second copy whatever the paths sort like (merge, on findings made by hand)', () => {
    const ex = (rel: string): DocEx => ({ rel, title: 'Manual', ext: rel.split('.').pop()!, sig: rel, numbers: [], chunks: [{ k: 'k-' + rel, t: ['Manual'], s: 1, e: 2, f: [{ kind: 'standard', name: 'ISO 9001', pos: 0 }], r: [] }] });
    const g = mergeGraph('lib', [ex('m/Manual.pdf'), ex('m/Manual.txt')], () => 'text', settingsOf({}), { inputKey: 'i', builtAt: 1, problems: [] });
    expect(g.documents).toEqual([{ rel: 'm/Manual.txt', title: 'Manual', ext: 'txt', copies: ['m/Manual.pdf'] }]); expect(g.entities['lib:standard:iso-9001']!.n).toBe(1); expect(g.mentions['lib:standard:iso-9001']).toEqual(['k-m/Manual.txt', 'k-m/Manual.pdf']);
  });
  it('a document with no copies has no `copies` key anywhere (the shape is the old one)', async () => { const a = world(base()); await a.build({}); expect(JSON.stringify(graphOf(a))).not.toContain('copies'); });
  it('`"mergeCopies": false` is a setting of its own (a change makes the graph again); a non-boolean is refused', async () => {
    expect(settingsOf({ mergeCopies: false }).key).not.toBe(settingsOf({}).key); expect(resolveGraph({ corpora: [], graph: { mergeCopies: 'no' as unknown as boolean } }, {}, {})).toMatchObject({ kind: 'invalid', reason: expect.stringMatching(/mergeCopies/) });
  });
});

// ---- 4. a standard with and without its year ------------------------------------------------------------------------------------------------------------------------------------------------

describe('4. a standard with and without its year is one entity', () => {
  const YEAR = '# A\n\nThe plant follows ISO 9001:2015 for its quality system and audits against it.\n'; const BARE = '# B\n\nThe auditors read ISO 9001 clause 7 before each visit to the line.\n';
  it('both orders of appearance give the same entity: the id has no year, the name is the form without it, the years seen are aliases', async () => {
    const ids: string[] = [];
    for (const files of [{ 'a.md': YEAR, 'b.md': BARE }, { 'a.md': BARE, 'b.md': YEAR }]) {
      const w = world(files); await w.build({}); const g = graphOf(w); expect(ofKind(g, 'standard')).toEqual(['handbook:standard:iso-9001']); const e = g.entities['handbook:standard:iso-9001']!;
      expect(e).toMatchObject({ name: 'ISO 9001', aliases: ['ISO 9001:2015'], n: 2 }); ids.push(JSON.stringify(e)); expect(w.lib({}).entity('iso 9001:2015').entity?.id).toBe('handbook:standard:iso-9001'); expect(w.lib({}).entity('ISO-9001').entity?.id).toBe('handbook:standard:iso-9001'); w.cleanup(); wd = undefined;
    }
    expect(ids[0]).toBe(ids[1]);
  });
  it('only the year form: the entity keeps it as its name; two years and a bare form: the bare name, both years as aliases', async () => {
    const w = world({ 'a.md': YEAR }); await w.build({}); expect(graphOf(w).entities['handbook:standard:iso-9001']).toMatchObject({ name: 'ISO 9001:2015', n: 1 }); expect(graphOf(w).entities['handbook:standard:iso-9001']).not.toHaveProperty('aliases');
    put(path.join(w.docs, 'c.md'), '# C\n\nThe old plan cites ISO 9001:2008 and also ISO 9001 and ISO-9001:2015 in one line of text.\n'); await w.build({}); const e = graphOf(w).entities['handbook:standard:iso-9001']!; expect(e.name).toBe('ISO 9001'); expect(e.aliases).toEqual(['ISO 9001:2008', 'ISO 9001:2015']);
  });
  it('a part of a standard stays its own: ISO 9001-1 is not ISO 9001', async () => { const w = world({ 'a.md': '# A\n\nSee ISO 9001-1 and ISO 9001 both, said in the plan for the plant line.\n' }); await w.build({}); expect(ofKind(graphOf(w), 'standard')).toEqual(['handbook:standard:iso-9001', 'handbook:standard:iso-9001-1']); });
});

// ---- 5. a document is one entity with its own number ----------------------------------------------------------------------------------------------------------------------------------------------

describe('5. a document is one entity with its own number', () => {
  const REF = '# Plan\n\nThe press is serviced under WI-204 and the older WI-110 rules.\n';
  it('a file named in lower case (or with a space or an underscore) is the same node as its number, once the library writes the number with a hyphen: the number wins as the id', async () => {
    const w = world({ 'wi-204-press-manual.md': '# Press manual\n\nHow to service the press every month with the checklist.\n', 'WI 110 Cleaning.md': '# Cleaning\n\nClean the press with the approved cloth only, every day.\n', 'plan.md': REF }); await w.build({}); const g = graphOf(w);
    expect(ofKind(g, 'document')).toEqual(['handbook:document:plan', 'handbook:document:wi-110', 'handbook:document:wi-204']);   // (0.10.0: 5 nodes: a number and a file name for each of the two manuals)
    const e = g.entities['handbook:document:wi-204']!; expect(e).toMatchObject({ name: 'WI-204', doc: expect.any(Number), aliases: ['wi-204-press-manual'] }); expect(g.documents[e.doc!]!.rel).toBe('wi-204-press-manual.md');
    const lib = w.lib({}); for (const ref of ['WI-204', 'wi 204', 'wi-204-press-manual', 'wi-204-press-manual.md', 'handbook:document:wi-204']) expect(lib.entity(ref).entity?.id, ref).toBe('handbook:document:wi-204');
    expect(g.relations.some((r) => r.kind === 'references' && r.src.endsWith('document:plan') && r.dst.endsWith('document:wi-204'))).toBe(true);
  });
  it('a `Document No:` line in any form (WI 204) is a document\'s own number; the id is the same on a second build', async () => {
    const w = world({ 'press manual.md': '# Press manual\n\nDocument No: WI 204\nRevision: B\n\nHow to service the press every month with the checklist.\n', 'plan.md': REF }); await w.build({}); const a = Object.keys(graphOf(w).entities).sort(); expect(a).toContain('handbook:document:wi-204'); expect(a).not.toContain('handbook:document:press-manual');
    await w.build({}, 'handbook', { force: true }); expect(Object.keys(graphOf(w).entities).sort()).toEqual(a);
  });
  it('a number that nobody writes with a hyphen is not guessed from a file name', async () => {
    const w = world({ 'Section 4 Notes.md': '# Notes\n\nWhat the section says about the press in plain words and lines.\n', 'Rev 12.md': '# Rev\n\nA short file of revision notes about the press line in detail.\n' }); await w.build({}); expect(ofKind(graphOf(w), 'document')).toEqual(['handbook:document:rev-12', 'handbook:document:section-4-notes']);   // (named by file, as before: no number entity)
    expect(Object.values(graphOf(w).entities).filter((e) => e.kind === 'document').every((e) => e.name === 'Rev 12' || e.name === 'Section 4 Notes')).toBe(true);
  });
});

// ---- 6. document numbers written with a space -----------------------------------------------------------------------------------------------------------------------------------------------

describe('6. numbers written with a space', () => {
  it('"SOP 114" is the number SOP-114 when the library also writes SOP-114 (as a mention or as a document\'s own number)', async () => {
    const w = world({ 'SOP-114.md': '# SOP-114 Lockout\n\nDocument No: SOP-114\n\nIsolate the supply first and then lock it with your own lock.\n', 'b.md': '# B\n\nBefore the work, read SOP 114 and the rules of WI 77 in the folder.\n' }); await w.build({}); const g = graphOf(w);
    expect(g.relations.some((r) => r.kind === 'references' && r.src.endsWith('document:b') && r.dst.endsWith('document:sop-114'))).toBe(true); expect(ofKind(g, 'document')).toEqual(['handbook:document:b', 'handbook:document:sop-114']);   // (WI 77 has no hyphen form and only 2 digits: nothing)
  });
  it('ordinary text never becomes a document number: Section 4, Rev 2, REV 12, PAGE 10, STEP 12 stay out when nothing writes them with a hyphen', async () => {
    const w = world({ 'a.md': '# A\n\nSee Section 4 and Rev 2 of the plan, REV 12 and PAGE 10 and STEP 12 of the list, also SOP 114 once.\n' }); await w.build({}); expect(ofKind(graphOf(w), 'document')).toEqual(['handbook:document:a']);
    put(path.join(w.docs, 'b.md'), '# B\n\nThe list has REV-12 in it, written with a hyphen.\n'); await w.build({}); expect(ofKind(graphOf(w), 'document')).toEqual(['handbook:document:a', 'handbook:document:b', 'handbook:document:rev-12']);   // (a hyphen elsewhere makes REV 12 safe: that is what the rule says)
  });
  it('a file name with a space is a document\'s own number only when the library writes the number with a hyphen', async () => {
    expect(weakOwnNumbers('procs/SOP 114 Lockout.docx', '')).toEqual(['SOP-114']); expect(weakOwnNumbers('procs/wi_204_press.pdf', '')).toEqual(['WI-204']); expect(weakOwnNumbers('a/Section 4 Notes.md', 'Rev 2 plan')).toEqual([]);
    const w = world({ 'SOP 114 Lockout.md': '# Lockout\n\nIsolate the supply first and then lock it with your own lock.\n', 'b.md': '# B\n\nBefore the work, read SOP-114 in the folder.\n' }); await w.build({}); expect(ofKind(graphOf(w), 'document')).toEqual(['handbook:document:b', 'handbook:document:sop-114']);
  });
  it('a library that writes ALL its numbers with a space has its own pattern: `graph.patterns` (README example)', async () => {
    const files = { 'a.md': '# Lockout\n\nThis follows WI 204 and WI 110 and nothing else in the plant.\n', 'WI 204 Press.md': '# Press\n\nHow to service the press with the checklist every month.\n' };
    const w = world(files); await w.build({}); expect(ofKind(graphOf(w), 'document')).toEqual(['handbook:document:a', 'handbook:document:wi-204-press']);
    const g: GraphConfig = { patterns: [{ kind: 'document', regex: '\\b(?:WI|SOP|FM) \\d{3}\\b' }] };   // (the README example) await w.build(g); const r = graphOf(w); expect(ofKind(r, 'document')).toEqual(['handbook:document:a', 'handbook:document:wi-110', 'handbook:document:wi-204']); expect(r.entities['handbook:document:wi-204']!.doc).toBeDefined();
  });
});

// ---- 7. topics -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

describe('7. topics', () => {
  const PAGES = (n: number): string => Array.from({ length: n }, (_, i) => `## ACME Plant Procedures\n\nPage ${i + 1} text about the press line and its daily checks goes here.\n`).join('\n');
  const DOC = `# Press Manual

## Revision: A Pg. 2 of 2

Some words about the revision of this manual and its sections.

## S A F E T Y

Wear eye protection near the press at all times and keep the guards closed.

## Page 3 of 9

More text on a page whose footer was read as a heading by the extractor.

## 2025-03-04

A date line that is a header and not a heading of the text in the manual.

## Purpose

The purpose of the press manual is to describe the work in plain words.

${PAGES(5)}`;
  it('a running header or footer line is no topic: page x of y, Pg., Rev / Revision, a date; a line repeated as a heading on many pages is none either', async () => {
    const w = world({ 'manual.md': DOC }); await w.build({}); const names = nameOf(graphOf(w), 'topic'); expect(names).toEqual(['Press Manual', 'Purpose', 'SAFETY']);   // (0.10.0: 9 topics: the 4 lines, the repeated header and the file name in front of each)
    for (const t of ['Revision: A Pg. 2 of 2', 'Page 3 of 9', '2025-03-04', 'ACME Plant Procedures']) expect(names.some((n) => n.includes(t)), t).toBe(false);
  });
  it('isRunningLine: what is a running line and what is not', () => {
    for (const t of ['Page 2 of 5', 'Pg. 2 of 2', 'Revision: A Pg. 2 of 2', 'Rev B Page 1 of 4', 'Rev. 2', 'Revision A', 'page 3', '2025-03-04', '4 March 2025', 'March 4, 2025', 'Date: 12/03/2025', 'Effective date: 2025-01-01']) expect(isRunningLine(t), t).toBe(true);
    for (const t of ['Revision History', 'Purpose', 'Page layout', 'Scope of work', '4.1 Preparation', 'Revised procedure for the press', 'Safety']) expect(isRunningLine(t), t).toBe(false);
  });
  it('joinSpaced: three or more single letters in a row are one word, two spaces are a word boundary, shorter runs are left alone', () => {
    expect(joinSpaced('S A F E T Y')).toBe('SAFETY'); expect(joinSpaced('S A F E T Y   P R O C E D U R E')).toBe('SAFETY PROCEDURE'); expect(joinSpaced('1 S A F E T Y')).toBe('1 SAFETY'); expect(joinSpaced('Form A B C')).toBe('Form ABC');
    expect(joinSpaced('Part A B')).toBe('Part A B'); expect(joinSpaced('Safety rules')).toBe('Safety rules'); expect(joinSpaced('A B')).toBe('A B'); expect(joinSpaced('')).toBe('');
  });
  it('the NAME of a topic is the heading itself, never the file name; the same heading in two documents is two topics, told apart by their document', async () => {
    const w = world({ 'one/alpha.md': '# Alpha\n\n## Purpose\n\nThe purpose of the first document is stated here in plain words.\n', 'two/beta.md': '# Beta\n\n## Purpose\n\nThe purpose of the second document is stated here in plain words.\n' }); await w.build({}); const g = graphOf(w);
    const purposes = Object.entries(g.entities).filter(([, e]) => e.kind === 'topic' && e.name === 'Purpose'); expect(purposes).toHaveLength(2); expect(purposes.map(([id]) => id).sort()).toEqual(['handbook:topic:one-alpha-alpha-purpose', 'handbook:topic:two-beta-beta-purpose']);
    for (const [id] of purposes) { const up = g.relations.find((r) => r.kind === 'part_of' && r.src === id)!; expect(g.entities[up.dst]!.kind).toBe('topic'); }
    expect(Object.values(g.entities).filter((e) => e.kind === 'topic').every((e) => !/alpha|beta/i.test(e.name) || /^(?:Alpha|Beta)$/.test(e.name))).toBe(true);
    const top = g.relations.find((r) => r.kind === 'part_of' && r.src === 'handbook:topic:one-alpha-alpha')!; expect(top.dst).toBe('handbook:document:alpha');   // the document is still reached through part_of
  });
  it('a heading repeated only twice is a topic (the line must repeat on many pages)', async () => {
    const w = world({ 'a.md': '# A\n\n## Notes\n\nFirst notes about the line and its checks in some words.\n\n## Notes\n\nSecond notes about the line and its checks in some words.\n' }); await w.build({}); expect(nameOf(graphOf(w), 'topic')).toEqual(['A', 'Notes']);
  });
});

// ---- 8. a path as the library shows it ------------------------------------------------------------------------------------------------------------------------------------------------------

describe('8. `related` and `entity` accept a path', () => {
  const files = (): Record<string, string> => ({ 'procs/SOP-114-lockout.md': '# SOP-114 Lockout\n\nDocument No: SOP-114\n\nIsolate the supply and check the pin gauge before work starts.\n\n**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole.\n', 'a/readme.md': '# Readme A\n\nThe first readme names SOP-114 and the pin gauge for the press line.\n', 'b/readme.md': '# Readme B\n\nThe second readme names SOP-114 and the pin gauge for the cell line.\n' });
  it('the relative path, the absolute path and a unique file name all find the document; an ambiguous file name lists the candidates; the id form keeps working', async () => {
    const w = world(files()); await w.build({}); const lib = w.lib({}); const abs = path.join(w.docs, 'procs/SOP-114-lockout.md'); const want = lib.related('handbook:procs/SOP-114-lockout.md');
    expect(want.found).toBe(true);
    for (const t of ['procs/SOP-114-lockout.md', abs, 'SOP-114-lockout.md', 'sop-114-LOCKOUT.md', './procs/SOP-114-lockout.md', `handbook:${abs.slice(w.docs.length + 1)}`]) expect(lib.related(t), t).toEqual(want);
    expect(lib.related(`${abs}:3-4`).target).toMatchObject({ documentId: 'handbook:procs/SOP-114-lockout.md', passage: '3-4' }); expect(lib.related('SOP-114-lockout.md:3-4').found).toBe(true);
    for (const t of ['procs/SOP-114-lockout.md', abs, 'SOP-114-lockout.md']) expect(lib.entity(t).entity?.id, t).toBe('handbook:document:sop-114');
    const amb = lib.related('readme.md'); expect(amb.found).toBe(false); expect(amb.matches).toEqual([{ id: 'handbook:a/readme.md', drivePath: 'a/readme.md' }, { id: 'handbook:b/readme.md', drivePath: 'b/readme.md' }]);
    expect(formatRelatedResult('readme.md', amb)).toMatch(/Several documents match "readme\.md": give the path of one\.\n {2}handbook:a\/readme\.md\n {2}handbook:b\/readme\.md/); expect(lib.related('b/readme.md').found).toBe(true);
    const e = lib.entity('readme.md'); expect(e.entity).toBeUndefined(); expect(e.matches).toHaveLength(2);
    expect(lib.related('nothing.md')).toEqual({ found: false, graph: { nodes: [], edges: [] }, related: [] }); expect(lib.related(path.join(w.tmp, 'elsewhere', 'SOP-114-lockout.md')).found).toBe(false);
  });
});

// ---- 9. the release loop ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------

describe('9. the kill switch hides the help; the entity text merges a neighbour; a graph left behind is named by `status`', () => {
  it('help: the section is there with a block, gone with LIBRARIAN_NO_GRAPH=1, gone with no block; HELP itself never changes', () => {
    const cfg = { corpora: [], graph: {} }; expect(graphHelp(cfg, {})).toMatch(/Entity graph \(a "graph" block is configured/); expect(graphHelp(cfg, { LIBRARIAN_NO_GRAPH: '1' })).toBe(''); expect(graphHelp(cfg, { LIBRARIAN_NO_GRAPH: 'yes' })).toBe('');
    expect(graphHelp({ corpora: [{ id: 'x', paths: [], graph: { mode: 'rules' } }] }, {})).not.toBe(''); expect(graphHelp({ corpora: [] }, {})).toBe(''); expect(HELP).not.toMatch(/Entity graph/);
  });
  it('the `entity` text lists a neighbour once, with its kinds and the total, whichever direction the edges run', async () => {
    const w = world({ 'a.md': '# SOP-100 A\n\nDocument No: SOP-100\n\nSee [the other one](b.md) for the pin gauge. **Pin Gauge**: a cylindrical gauge used to check a hole.\n', 'b.md': '# SOP-200 B\n\nDocument No: SOP-200\n\nSee [the first one](a.md) and the pin gauge too.\n' }); await w.build({});
    const r = w.lib({}).entity('SOP-100'); const text = formatEntityResult('SOP-100', r); const line = text.split('\n').find((l) => /connected to:/.test(l))!;
    expect(r.edges.filter((x) => x.kind === 'references').length).toBe(2);   // (the JSON keeps both edges)
    expect((line.match(/SOP-200/g) ?? []).length).toBe(1); expect(line).toMatch(/document SOP-200 \(references, related_to; \d+ in all\)|document SOP-200 \(references, 2\)/);
    const t2 = formatEntityResult('x', { entity: { id: 'l:term:a', kind: 'term', name: 'A', mentions: 1, library: 'l' }, nodes: [{ id: 'l:term:b', kind: 'term', name: 'B' }], edges: [{ src: 'l:term:a', dst: 'l:term:b', kind: 'references', weight: 2 }, { src: 'l:term:b', dst: 'l:term:a', kind: 'references' }], documents: [] });
    expect(t2).toContain('connected to: term B (references, 3)'); expect(t2).not.toMatch(/B \(references, 2\); /);
  });
  it('status names a graph.json left behind by a removed block: one line, only for a library that has the file; nothing otherwise (no block and no file: the 0.9.0 text)', async () => {
    const w = world({ 'a.md': '# A\n\nThe plant follows ISO 9001:2015 in every line of its work.\n' }); await w.build({}); const cfgNo = w.cfg(null); const file = graphPath(w.store, 'handbook'); expect(leftoverGraph(cfgNo, cfgNo.corpora[0]!, w.store, w.env)).toBe(file);
    const st = libraryStatus(w.home, { env: w.env, light: true }, cfgNo); const text = formatStatus(st); expect(text).toContain(`a graph from an earlier configuration is on disk and is not used; delete ${file} or configure a graph block`); expect(st.libraries[0]!.graphLeftover).toBe(file); expect(text.split('\n').filter((l) => /earlier configuration/.test(l))).toHaveLength(1);
    const withBlock = formatStatus(libraryStatus(w.home, { env: w.env, light: true }, w.cfg({}))); expect(withBlock).not.toMatch(/earlier configuration/); expect(libraryStatus(w.home, { env: w.env, light: true }, w.cfg({})).libraries[0]).not.toHaveProperty('graphLeftover');
    fs.rmSync(file); const none = formatStatus(libraryStatus(w.home, { env: w.env, light: true }, cfgNo)); expect(none).not.toMatch(/entity graph|graph\.json|earlier configuration/); expect(text.split('\n').filter((l) => !/earlier configuration/.test(l)).join('\n')).toBe(none);   // (the file is gone: the text is again the one with no graph at all, line for line)
    const killed = libraryStatus(w.home, { env: { ...w.env, LIBRARIAN_NO_GRAPH: '1' }, light: true }, w.cfg({})).libraries[0]!; expect(killed).not.toHaveProperty('graphLeftover');
  });
});

// ---- a 0.10.0 graph is made again, not half-read ----------------------------------------------------------------------------------------------------------------------------------------------

describe('rules version 3', () => {
  it('a graph.json and a graph.docs.json of the 0.10.0 rules (version 1) are read as out of date and made again from scratch', async () => {
    expect(GRAPH_RULES_VERSION).toBe(3); const w = world({ 'a.md': '# SOP-114 A\n\nDocument No: SOP-114\n\n## Purpose\n\nThe plant follows ISO 9001:2015 and ISO 9001 in every line.\n\n**Build**: run the script before every release and check the output.\n' }); await w.build({});
    const f = graphPath(w.store, 'handbook'); const g = JSON.parse(fs.readFileSync(f, 'utf8')); g.rulesVersion = 1; g.truncated = true; g.dropped = { mentions: { entities: 3 } }; g.entities['handbook:term:build'] = { kind: 'term', name: 'Build', n: 1 }; g.entities['handbook:topic:a-old-leftover'] = { kind: 'topic', name: 'a › SOP-114 A › Purpose', n: 1 }; fs.writeFileSync(f, JSON.stringify(g));
    const dp = graphDocsPath(w.store, 'handbook'); const d = JSON.parse(fs.readFileSync(dp, 'utf8')); d.rulesVersion = 1; fs.writeFileSync(dp, JSON.stringify(d));
    const cfg = w.cfg({}); expect(graphReport(cfg, cfg.corpora[0]!, w.store, w.env)).toMatchObject({ state: 'stale', reason: expect.stringMatching(/other rules/) }); expect(w.lib({}).entity('handbook:term:build').note).toMatch(/other rules or settings/);
    const s = (await w.build({}))!; expect(s).toMatchObject({ state: 'built', reextracted: 1, reused: 0 }); const n = graphOf(w);
    expect(n.rulesVersion).toBe(3); expect(n.truncated).toBe(false); expect(n).not.toHaveProperty('dropped'); expect(n.entities).not.toHaveProperty('handbook:term:build'); expect(n.entities).not.toHaveProperty('handbook:topic:a-old-leftover'); expect(Object.keys(n.entities)).toContain('handbook:standard:iso-9001');
    expect(graphReport(cfg, cfg.corpora[0]!, w.store, w.env)).toMatchObject({ state: 'built', rulesVersion: 3 });
  });
});
