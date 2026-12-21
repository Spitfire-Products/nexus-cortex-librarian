// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Making the graph (graphBuild.ts) over the invented maintenance-manual set: the golden extraction, merges, stable ids, mentions keyed by content (a heading inserted earlier moves nothing), the incremental step, the caps and `truncated`,
// the disk format (mode 0600, atomic, versions), the kill switch, a hostile pattern, and that nothing in the graph code can reach a network.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex } from '../../src/store.js';
import { chunkKeys } from '../../src/vectors.js';
import { graphDocsPath, graphPath, readGraphFile } from '../../src/graphStore.js';
import { GRAPH_RULES_VERSION, GRAPH_VERSION, type GraphFile } from '../../src/graphTypes.js';
import { FIRST_LIB, HOSTILE, makeGWorld, PEOPLE, SOP114, w as put, type GWorld } from './fixture.js';

const here = path.dirname(fileURLToPath(import.meta.url)); const pkg = path.resolve(here, '../..');
let wd: GWorld; beforeEach(() => { wd = makeGWorld(); }); afterEach(() => wd.cleanup());
const graph = (id = 'handbook'): GraphFile => readGraphFile(graphPath(wd.store, id))!;
const strip = (g: GraphFile): Omit<GraphFile, 'builtAt'> => { const { builtAt: _b, ...rest } = g; void _b; return rest; };
const idsOf = (g: GraphFile, kind: string): string[] => Object.entries(g.entities).filter(([, e]) => e.kind === kind).map(([id]) => id.split(':').slice(2).join(':'));

describe('golden extraction over the manual set', () => {
  it('the entities and relations are what the golden file says (reviewed by hand; GRAPH_GOLDEN_WRITE=1 writes it)', async () => {
    await wd.build({}); const g = graph();
    const view = { documents: g.documents, entities: Object.entries(g.entities).map(([id, e]) => ({ id, kind: e.kind, name: e.name, ...(e.aliases ? { aliases: e.aliases } : {}), n: e.n })), relations: g.relations.map((r) => ({ kind: r.kind, src: r.src, dst: r.dst, weight: r.weight })), counts: g.counts, kinds: g.kinds };
    const file = path.join(pkg, 'tests/golden/graph-rules-manual-set.json');
    if (process.env['GRAPH_GOLDEN_WRITE'] === '1' || !fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(view, null, 2) + '\n');
    expect(view).toEqual(JSON.parse(fs.readFileSync(file, 'utf8')));
  });
  it('what each rule finds, by example (the invented set)', async () => {
    await wd.build({}); const g = graph();
    expect(idsOf(g, 'term')).toEqual(expect.arrayContaining(['energy-isolating-device', 'lockout-device', 'pin-gauge', 'hydraulic-ram', 'statistical-process-control', 'first-article-inspection', 'non-conformance-report']));   // **Term**:, tables, "means", Term (ABBR), abbreviation table
    expect(idsOf(g, 'standard')).toEqual(expect.arrayContaining(['iso-45001', 'iso-9001', 'iso-12100', 'en-693', 'astm-e8']));   // (ids carry no year: 0.10.1)
    expect(idsOf(g, 'part')).toEqual(['4411-203-a', '7782-110-b']); expect(idsOf(g, 'document')).toEqual(expect.arrayContaining(['sop-114', 'sop-201', 'wi-0021']));
    const rel = (kind: string, a: string, b: string) => g.relations.some((r) => r.kind === kind && r.src.endsWith(a) && r.dst.endsWith(b));
    expect(rel('references', 'document:sop-114', 'document:sop-201')).toBe(true);   // a document number that names another document
    expect(rel('references', 'document:sop-114', 'document:press-manual')).toBe(true);   // a Markdown link to a file of the library
    expect(g.relations.some((r) => r.kind === 'references' && g.entities[r.src]?.kind === 'topic' && /4\.2 Verification$/.test(g.entities[r.src]!.name) && /4\.1 Preparation$/.test(g.entities[r.dst]?.name ?? ''))).toBe(true);   // "Per Section 4.1" inside 4.2
    expect(g.relations.some((r) => r.kind === 'part_of' && r.src.includes(':topic:') && r.dst.endsWith(':document:sop-114'))).toBe(true);   // the heading trail as topics
    const co = g.relations.find((r) => r.kind === 'related_to' && r.src.endsWith('term:pin-gauge') && r.dst.endsWith('term:statistical-process-control'))!; expect(co.weight).toBe(2); expect(co.evidence?.length).toBeGreaterThan(5);   // co-mention, weighted by passages
  });
  it('aliases merge: case, plural s, and the abbreviation of a defined term', async () => {
    await wd.build({}); const g = graph(); const fai = g.entities['handbook:term:first-article-inspection']!; expect(fai.aliases).toEqual(['FAI']); expect(Object.keys(g.entities).filter((id) => /fai|first-article/.test(id))).toHaveLength(1);
    const pin = g.entities['handbook:term:pin-gauge']!; expect(pin.n).toBe(4);   // **Pin Gauge**:, "Pin Gauge" means, "Pin Gauges", "pin gauges": one entity
    const idx = buildIndex(wd.cfg().corpora[0]!, wd.store); const keys = chunkKeys(wd.cfg().corpora[0]!, wd.store, idx.chunks); const steps = idx.chunks.findIndex((c) => /Check the pin gauges before each shift/.test(c.text));
    expect(g.mentions['handbook:term:pin-gauge']).toContain(keys[steps]!);   // a lower-case plural in running text
    expect(g.mentions['handbook:term:statistical-process-control']!.length).toBe(g.entities['handbook:term:statistical-process-control']!.n);   // SPC the abbreviation counts for the term (3 passages: defined, used, glossary)
  });
  it('no person is an entity: the people document yields only headings, never a name', async () => {
    await wd.build({}); const g = graph(); const text = JSON.stringify([Object.values(g.entities).map((e) => [e.name, e.aliases]), g.relations.map((r) => r.evidence)]);
    for (const n of ['Maria', 'Gonzalez', 'Thomas', 'Becker', 'Robert', 'Chen', 'Anna', 'Schmidt', 'James', 'Wilson', 'Olivia', 'Martin']) expect(text, n).not.toContain(n);
    expect(g.kinds).not.toContain('person'); expect(Object.keys(g.entities).filter((id) => id.includes('people-team'))).toSatisfy((ids: string[]) => ids.every((id) => id.includes(':topic:')));
  });
  it('hostile names stay literal text: markup and control characters come back as plain strings in valid JSON', async () => {
    put(path.join(wd.docs, 'notes/hostile.md'), HOSTILE); await wd.build({}); const raw = fs.readFileSync(graphPath(wd.store, 'handbook'), 'utf8'); const g = JSON.parse(raw) as GraphFile;
    expect(raw).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e]/); expect(Object.values(g.entities).some((e) => e.name.includes('<script>'))).toBe(true);   // the heading text is kept, as text
    expect(Object.values(g.entities).some((e) => /img src=x onerror/.test(e.name))).toBe(true);
    for (const id of Object.keys(g.entities)) expect(id, id).toMatch(/^handbook:[a-z0-9_-]+:[a-z0-9-]+$/);
  });
});

describe('ids and passages are stable', () => {
  it('a second build of the same documents (forced) gives the same graph, id for id, apart from the time', async () => {
    await wd.build({}); const a = strip(graph()); await wd.build({}, 'handbook', { force: true }); expect(strip(graph())).toEqual(a);
  });
  it('a heading inserted earlier in a file moves no mention: the positional ids shift, the content keys do not', async () => {
    const c = wd.cfg().corpora[0]!; await wd.build({}); const before = graph(); const idsBefore = buildIndex(c, wd.store).chunks.map((x) => x.id);
    const file = path.join(wd.docs, 'procedures/SOP-114-lockout-tagout.md'); put(file, SOP114.replace('## Purpose', '## Scope\nThis procedure covers every press in building two and nothing else in the plant.\n\n## Purpose'));
    await wd.build({}); const after = graph(); const idsAfter = buildIndex(c, wd.store).chunks.map((x) => x.id);
    expect(idsAfter.length).toBe(idsBefore.length + 1);   // (a chunk was added before the others of that file: their positional ids moved)
    const idx = buildIndex(c, wd.store); const shifted = idx.chunks.filter((x) => x.file === file && /Definitions$/.test(x.heading))[0]!; const oldPos = idsBefore.findIndex((id) => id.endsWith('#' + (Number(shifted.id.split('#')[1]) - 1)) && id.startsWith(file));
    expect(oldPos).toBeGreaterThanOrEqual(0);
    // every entity that existed keeps its id and exactly its mentions (the new passage adds the topic of the new heading, and a mention of the document that the top heading names)
    const docId = 'handbook:document:sop-114';   // (the passage under `# SOP-114 Lockout Tagout` belongs to the document SOP-114, 0.10.2: its mentions grow by that one passage)
    for (const [id, keys] of Object.entries(before.mentions)) { if (id === docId) { expect(after.mentions[id], id).toEqual(expect.arrayContaining(keys)); expect(after.mentions[id]).toHaveLength(keys.length + 1); } else expect(after.mentions[id], id).toEqual(keys); }
    expect(Object.keys(before.entities).every((id) => id in after.entities)).toBe(true);
    expect(Object.keys(after.entities).filter((id) => !(id in before.entities))).toEqual([expect.stringContaining(':topic:procedures-sop-114-lockout-tagout-scope')]);
    expect(Object.entries(before.chunks).every(([k, v]) => JSON.stringify(after.chunks[k]?.slice(0, 1)) === JSON.stringify(v.slice(0, 1)))).toBe(true);
  });
});

describe('the incremental step', () => {
  it('nothing changed: "unchanged", the files are not written again', async () => {
    const s1 = await wd.build({}); expect(s1).toMatchObject({ state: 'built', reextracted: 5, reused: 0 }); const m1 = fs.statSync(graphPath(wd.store, 'handbook')).mtimeMs;
    const s2 = await wd.build({}); expect(s2).toMatchObject({ state: 'unchanged', reextracted: 0 }); expect(fs.statSync(graphPath(wd.store, 'handbook')).mtimeMs).toBe(m1);
  });
  it('a file touched without a change in its text is not read again (its passages are the same)', async () => {
    await wd.build({}); const f = path.join(wd.docs, 'manuals/glossary.md'); const t = new Date(Date.now() + 5000); fs.utimesSync(f, t, t);
    expect(await wd.build({})).toMatchObject({ state: 'unchanged' });
  });
  it('one file changed: only it is read again, and only its mentions change', async () => {
    await wd.build({}); const a = graph(); const f = path.join(wd.docs, 'procedures/SOP-201-press-maintenance.md');
    const c0 = wd.cfg().corpora[0]!; const i0 = buildIndex(c0, wd.store); const k0 = chunkKeys(c0, wd.store, i0.chunks); const ownOld = new Set(i0.chunks.map((c, i) => [c, k0[i]!] as const).filter(([c]) => c.file === f).map(([, k]) => k));
    put(f, fs.readFileSync(f, 'utf8').replace('## Steps', '## Steps\nTests follow ISO 6892-1 on every new batch of seals.\n'));
    expect(await wd.build({})).toMatchObject({ state: 'built', reextracted: 1, reused: 4 }); const b = graph();
    expect(Object.keys(b.entities).filter((id) => !(id in a.entities))).toContain('handbook:standard:iso-6892-1');
    const idx = buildIndex(wd.cfg().corpora[0]!, wd.store); const keys = chunkKeys(wd.cfg().corpora[0]!, wd.store, idx.chunks); const own = new Set([...ownOld, ...idx.chunks.map((c, i) => [c, keys[i]!] as const).filter(([c]) => c.file === f).map(([, k]) => k)]);
    for (const [id, ks] of Object.entries(a.mentions)) { const rest = (l: string[]): string[] => l.filter((k) => !own.has(k)); expect(rest(b.mentions[id] ?? []), id).toEqual(rest(ks)); }   // outside the changed file nothing moved
  });
  it('a removed file takes its mentions with it; a changed setting reads everything again', async () => {
    await wd.build({}); fs.unlinkSync(path.join(wd.docs, 'people/team.md')); const s = await wd.build({}); expect(s).toMatchObject({ state: 'built', documents: 4, reextracted: 0, reused: 4 });
    expect(Object.keys(graph().entities).some((id) => id.includes('people-team'))).toBe(false);
    expect(await wd.build({ maxMentions: 7 })).toMatchObject({ state: 'built', reextracted: 4, reused: 0 });
  });
  it('a rule change (another rules version in the stored graph) makes the graph again', async () => {
    await wd.build({}); const f = graphPath(wd.store, 'handbook'); const g = JSON.parse(fs.readFileSync(f, 'utf8')) as GraphFile; g.rulesVersion = GRAPH_RULES_VERSION - 1; fs.writeFileSync(f, JSON.stringify(g));
    const d = JSON.parse(fs.readFileSync(graphDocsPath(wd.store, 'handbook'), 'utf8')) as { rulesVersion: number }; d.rulesVersion = GRAPH_RULES_VERSION - 1; fs.writeFileSync(graphDocsPath(wd.store, 'handbook'), JSON.stringify(d));
    expect(await wd.build({})).toMatchObject({ state: 'built', reextracted: 5 }); expect(graph().rulesVersion).toBe(GRAPH_RULES_VERSION);
  });
});

describe('caps say so', () => {
  it('maxEntities: kept entities are the ones with the most mentions, headings go first, edges to dropped entities go too; `truncated` and the counts say it', async () => {
    const s = await wd.build({ maxEntities: 15 }); const g = graph(); expect(g.truncated).toBe(true); expect(g.dropped?.entities).toEqual({ kept: 15, total: expect.any(Number) }); expect(g.dropped!.entities!.total).toBeGreaterThan(15);
    expect(Object.keys(g.entities)).toHaveLength(15); expect(g.counts.entities).toBe(15); expect(g.relations.every((r) => r.src in g.entities && r.dst in g.entities)).toBe(true); expect(Object.keys(g.mentions).every((id) => id in g.entities)).toBe(true);
    expect(g.entities['handbook:term:pin-gauge']).toBeDefined(); expect(s).toMatchObject({ truncated: true });
  });
  it('maxMentions: the list is cut, the true count is kept in `n`, and it is a count on its own, not a truncation (0.10.1)', async () => {
    await wd.build({ maxMentions: 1 }); const g = graph(); expect(g.truncated).toBe(false); expect(g).not.toHaveProperty('dropped'); expect(g.mentionsCut?.entities).toBeGreaterThan(0); expect(g.mentionsCut?.max).toBe(1);
    expect(g.mentions['handbook:term:pin-gauge']).toHaveLength(1); expect(g.entities['handbook:term:pin-gauge']!.n).toBe(4);
  });
  it('maxRelations: references and headings are kept before co-mentions', async () => {
    await wd.build({ maxRelations: 12 }); const g = graph(); expect(g.truncated).toBe(true); expect(g.dropped?.relations).toEqual({ kept: 12, total: expect.any(Number) }); expect(g.relations).toHaveLength(12);
    expect(g.relations.filter((r) => r.kind === 'references').length).toBeGreaterThan(0);
  });
  it('no cap hit: not truncated, and no `dropped` field', async () => { await wd.build({}); const g = graph(); expect(g.truncated).toBe(false); expect(g).not.toHaveProperty('dropped'); });
  it('the summary line says what was cut and what to raise', async () => { const { formatGraphSummary } = await import('../../src/graphBuild.js'); const s = (await wd.build({ maxEntities: 15 }))!; expect(formatGraphSummary('handbook', s)).toMatch(/TRUNCATED \(entities 15 of \d+\).*raise maxEntities/); });
});

describe('a hostile pattern cannot hang indexing, and is reported', () => {
  it('a nested repeat is refused up front; a pattern only the clock can judge is cut off passage by passage; the rest of the graph is made', async () => {
    const bomb = 'a'.repeat(33) + '!' + 'a'.repeat(40); for (let i = 0; i < 6; i++) put(path.join(wd.docs, `bombs/b${i}.md`), `# Bomb ${i}\n\nSOP-114 is cited here. ${bomb} and more text to read for number ${i}.\n`);
    const t0 = Date.now(); const s = await wd.build({ patterns: [{ kind: 'nest', regex: '(a+)+$' }, { kind: 'slow', regex: '(?:a?){34}a{34}' }, { kind: 'fine', regex: 'ISO \\d{4}' }] });
    expect(Date.now() - t0).toBeLessThan(20_000); expect(s?.state).toBe('built'); const g = graph(); expect(g.problems?.some((p) => /pattern 1 \(nest\).*repeated group/.test(p))).toBe(true); expect(g.problems?.some((p) => /pattern "slow" ran out of time on 3 passages and was switched off/.test(p))).toBe(true);
    expect(Object.keys(g.entities)).toContain('handbook:document:sop-114'); expect(Object.values(g.entities).some((e) => e.kind === 'slow' || e.kind === 'nest')).toBe(false);
  }, 60_000);
  it('doctor-style report: the refused pattern is listed (status and doctor read it from the settings, no graph needed)', async () => {
    const { graphReport } = await import('../../src/graphReport.js'); const cfg = wd.cfg({ patterns: [{ kind: 'nest', regex: '(a+)+$' }] }); const r = graphReport(cfg, cfg.corpora[0]!, wd.store, wd.env)!;
    expect(r.state).toBe('absent'); expect(r.problems).toEqual([expect.stringMatching(/pattern 1 \(nest\): a repeated group/)]);
  });
});

describe('the files', () => {
  it('graph.json and graph.docs.json: mode 0600, in the library folder, versions, no temporary file left', async () => {
    await wd.build({}); for (const f of [graphPath(wd.store, 'handbook'), graphDocsPath(wd.store, 'handbook')]) { expect(path.dirname(f)).toBe(wd.storeOf('handbook')); expect(fs.statSync(f).mode & 0o777).toBe(0o600); }
    const g = graph(); expect(g).toMatchObject({ version: GRAPH_VERSION, rulesVersion: GRAPH_RULES_VERSION, mode: 'rules', corpus: 'handbook' }); expect(g.builtAt).toBeGreaterThan(1.7e12); expect(g.inputKey).toMatch(/^[0-9a-f]{40}$/); expect(g.settingsKey).toMatch(/^[0-9a-f]{40}$/);
    expect(fs.readdirSync(wd.storeOf('handbook')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
  it('an unreadable or foreign graph.json is "no graph" (made again), never a crash', async () => {
    await wd.build({}); fs.writeFileSync(graphPath(wd.store, 'handbook'), '{"version": 99}'); expect(readGraphFile(graphPath(wd.store, 'handbook'))).toBeNull(); expect(await wd.build({})).toMatchObject({ state: 'built' });
    fs.writeFileSync(graphPath(wd.store, 'handbook'), 'not json'); expect(await wd.build({})).toMatchObject({ state: 'built' });
  });
  it('a graph that cannot be written is a "failed" line, never a thrown error', async () => {
    await wd.build({}); fs.rmSync(graphPath(wd.store, 'handbook')); fs.mkdirSync(graphPath(wd.store, 'handbook')); const s = await wd.build({}, 'handbook', { force: true });
    expect(s?.state).toBe('failed'); expect(s?.reason).toMatch(/could not be made/); fs.rmSync(graphPath(wd.store, 'handbook'), { recursive: true });
  });
  it('no block: nothing is made, no file; LIBRARIAN_NO_GRAPH=1 with a block: nothing is made either', async () => {
    expect(await wd.build(null)).toBeNull(); expect(fs.existsSync(graphPath(wd.store, 'handbook'))).toBe(false);
    const c = wd.cfg({}); const { graphCorpus } = await import('../../src/graphBuild.js'); expect(await graphCorpus(c.corpora[0]!, c, wd.store, { ...wd.env, LIBRARIAN_NO_GRAPH: '1' })).toBeNull(); expect(fs.existsSync(graphPath(wd.store, 'handbook'))).toBe(false);
    expect(await wd.build({ mode: 'model' })).toMatchObject({ state: 'invalid' });
  });
  it('a per-library override: `false` leaves one library without a graph; a library block over the top-level one', async () => {
    const { graphCorpus } = await import('../../src/graphBuild.js'); const c = wd.cfg({}); c.corpora[0] = { ...c.corpora[0]!, graph: false }; expect(await graphCorpus(c.corpora[0]!, c, wd.store, wd.env)).toBeNull();
    const c2 = wd.cfg(null); c2.corpora[1] = { ...c2.corpora[1]!, graph: { maxEntities: 10 } }; expect(await graphCorpus(c2.corpora[0]!, c2, wd.store, wd.env)).toBeNull(); const s = await graphCorpus(c2.corpora[1]!, c2, wd.store, wd.env); expect(s?.state).toBe('built');
  });
  it('the graph code has no network in it: no fetch, no http, no socket, no process spawn in any src/graph*.ts', () => {
    for (const f of fs.readdirSync(path.join(pkg, 'src')).filter((n) => /^graph.*\.ts$/.test(n))) {
      const t = fs.readFileSync(path.join(pkg, 'src', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(t, f).not.toMatch(/\bfetch\s*\(|node:https?|node:net|node:dgram|node:tls|node:dns|node:child_process|XMLHttpRequest|WebSocket|\.listen\s*\(/);
    }
  });
  it('the people document and the first library are what the fixture says (a guard on the fixture itself)', () => { expect(Object.keys(FIRST_LIB)).toHaveLength(5); expect(PEOPLE).toContain('Maria Gonzalez'); });
});
