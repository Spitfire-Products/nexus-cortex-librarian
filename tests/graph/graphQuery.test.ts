// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Reading the graph (graphQuery.ts, graphReport.ts, levelReport.ts): the shape of a node, an edge and a related document (the contract below), the graph of a search result, one entity by id / name / alias, a document or a passage,
// the reports of `status` and `doctor`, and the sentence about the highest level in every state of the graph and of reranking.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { GraphConfig } from '../../src/config.js';
import { doctorReport } from '../../src/doctor.js';
import { formatGraphReport, graphReport } from '../../src/graphReport.js';
import { graphPath } from '../../src/graphStore.js';
import { GRAPH_RULES_VERSION } from '../../src/graphTypes.js';
import type { EntityResult, GraphEdge, GraphNode, GraphView, RelatedDoc } from '../../src/graphTypes.js';
import { levelDetails } from '../../src/levelReport.js';
import { levelOf } from '../../src/level.js';
import { openLibrary } from '../../src/library.js';
import { libraryStatus, formatStatus } from '../../src/status.js';
import { SOP114, makeGWorld, w as put, type GWorld } from './fixture.js';

let wd: GWorld; beforeEach(async () => { wd = makeGWorld(); await wd.build({}); await wd.build({}, 'vault'); }); afterEach(() => wd.cleanup());
const Q = 'pin gauge lockout press';

// ---- the shape contract: the field names a client (a widget that draws a small graph and a list of related documents) reads ----
const NODE = { required: { id: 'string', kind: 'string', name: 'string' }, optional: { mentions: 'number', hit: 'boolean' } };
const EDGE = { required: { src: 'string', dst: 'string', kind: 'string' }, optional: { weight: 'number', evidence: 'string' } };
const RELATED = { required: { id: 'string', title: 'string', kind: 'string' }, optional: { drivePath: 'string', shared: 'number' } };
const ID = /^[^:\s]+:[a-z0-9_-]+:[a-z0-9-]+$/;   // <library>:<kind>:<name>
function conforms(x: unknown, shape: { required: Record<string, string>; optional: Record<string, string> }, at: string): void {
  const o = x as Record<string, unknown>; expect(o && typeof o === 'object' && !Array.isArray(o), at).toBe(true);
  for (const [k, t] of Object.entries(shape.required)) expect(typeof o[k], `${at}.${k}`).toBe(t);
  for (const [k, v] of Object.entries(o)) { const t = shape.optional[k] ?? shape.required[k]; expect(t, `${at}.${k} is not part of the shape`).toBeDefined(); expect(typeof v, `${at}.${k}`).toBe(t); }
}
const checkView = (v: GraphView, at: string): void => {
  expect(Object.keys(v.graph).sort()).toEqual(['edges', 'nodes']); v.graph.nodes.forEach((n, i) => { conforms(n, NODE, `${at}.nodes[${i}]`); if (!n.id.includes(':topic:')) expect(n.id).toMatch(ID); }); v.graph.edges.forEach((e, i) => conforms(e, EDGE, `${at}.edges[${i}]`));
  v.related.forEach((r, i) => { conforms(r, RELATED, `${at}.related[${i}]`); expect(r.id).toMatch(/^[^:\s]+:\S+/); });
  const ids = new Set(v.graph.nodes.map((n) => n.id)); for (const e of v.graph.edges) { expect(ids.has(e.src) && ids.has(e.dst), `${at}: an edge names a node that is not in the graph`).toBe(true); }
};

describe('the graph of a search result', () => {
  it('has the shape the contract names, ids of the form <library>:<kind>:<name>, hit nodes marked, and related documents that are not the hit documents', () => {
    const lib = wd.lib({}); const hits = lib.search(Q, { k: 5, all: true }); expect(hits.length).toBeGreaterThan(0); const v = lib.graph(hits, lib.plan({ all: true }))!; checkView(v, 'view');
    expect(v.graph.nodes.some((n) => n.hit)).toBe(true); expect(v.graph.nodes.some((n) => n.id === 'handbook:term:pin-gauge' && n.hit && n.mentions === 4 && n.kind === 'term' && n.name === 'Pin Gauge')).toBe(true);
    expect(v.graph.edges.length).toBeGreaterThan(0); expect(v.related.length).toBeGreaterThan(0); const hitDocs = new Set(hits.map((h) => `handbook:${h.rel}`)); for (const r of v.related) { expect(hitDocs.has(r.id), r.id).toBe(false); expect(r.drivePath).toBeDefined(); expect(r.id).toBe(`handbook:${r.drivePath}`); expect(r.shared).toBeGreaterThan(0); }
    expect(v.graph.nodes.length).toBeLessThanOrEqual(40); expect(v.graph.edges.length).toBeLessThanOrEqual(60); expect(v.related.length).toBeLessThanOrEqual(8);
  });
  it('is computed from the hit passages: another question names other things', () => {
    const lib = wd.lib({}); const a = lib.graph(lib.search('glossary abbreviations NCR', { k: 3, all: true }), lib.plan({ all: true }))!; const b = lib.graph(lib.search('lockout isolate electrical supply test meter', { k: 3, all: true }), lib.plan({ all: true }))!;
    expect(a.graph.nodes.filter((n) => n.hit).map((n) => n.id)).not.toEqual(b.graph.nodes.filter((n) => n.hit).map((n) => n.id));
  });
  it('the related list is the documents that share the most things, most first', () => { const lib = wd.lib({}); const v = lib.graph(lib.search(Q, { k: 5, all: true }), lib.plan({ all: true }))!; const sh = v.related.map((r) => r.shared!); expect([...sh].sort((a, b) => b - a)).toEqual(sh); });
  it('null without a block, and null when the graph is switched off (no graph field at all then)', () => {
    const lib = wd.lib(null); expect(lib.graph(lib.search(Q, { all: true }), lib.plan({ all: true }))).toBeNull();
    const killed = openLibrary(wd.cfg({}), { ...wd.env, LIBRARIAN_NO_GRAPH: '1' }); expect(killed.graph(killed.search(Q, { all: true }), killed.plan({ all: true }))).toBeNull();
  });
  it('a library with a block but no graph yet: an empty graph and a note that says what to do; a graph made by other settings: a note, the graph still shown', async () => {
    fs.rmSync(graphPath(wd.store, 'handbook')); const lib = wd.lib({}); const v = lib.graph(lib.search(Q, { all: true }), lib.plan({ all: true }))!; expect(v.graph).toEqual({ nodes: [], edges: [] }); expect(v.related).toEqual([]); expect(v.note).toMatch(/handbook has no entity graph yet: run nexus-librarian index handbook/);
    await wd.build({}); const v2 = wd.lib({ maxMentions: 9 }).graph(wd.lib({}).search(Q, { all: true }), wd.lib({}).plan({ all: true }))!; expect(v2.note).toMatch(/made with other rules or settings/); expect(v2.graph.nodes.length).toBeGreaterThan(0);
  });
});

describe('one entity', () => {
  const entity = (ref: string, only?: string[]): EntityResult => wd.lib({}).entity(ref, only);
  it('by id: the entity, its neighbours and edges, the documents that mention it (most first) and the passages (heading and lines, no text)', () => {
    const r = entity('handbook:term:pin-gauge'); expect(r.entity).toMatchObject({ id: 'handbook:term:pin-gauge', kind: 'term', name: 'Pin Gauge', mentions: 4, library: 'handbook' }); const { library: _l, aliases: _a, documentCount: _d, ...node } = r.entity!; void _l; void _a; expect(typeof _d).toBe('number'); expect(_d).toBe(r.documents.length); conforms(node, NODE, 'entity');
    r.nodes.forEach((n, i) => conforms(n, NODE, `nodes[${i}]`)); r.edges.forEach((e, i) => conforms(e, EDGE, `edges[${i}]`)); r.documents.forEach((d, i) => conforms(d, RELATED, `documents[${i}]`));
    expect(r.documents.map((d) => d.drivePath)).toEqual(expect.arrayContaining(['procedures/SOP-201-press-maintenance.md', 'manuals/press-manual.md'])); expect([...r.documents.map((d) => d.shared!)].sort((a, b) => b - a)).toEqual(r.documents.map((d) => d.shared!));
    expect(r.passages!.length).toBe(4); for (const p of r.passages!) { expect(Object.keys(p).sort()).toEqual(['documentId', 'heading', 'lines']); expect(p.lines).toMatch(/^\d+-\d+$/); }
    const ids = new Set([r.entity!.id, ...r.nodes.map((n) => n.id)]); for (const e of r.edges) expect(ids.has(e.src) && ids.has(e.dst)).toBe(true);
  });
  it('by name, by alias (the abbreviation), by another case or a plural: the same entity', () => {
    for (const q of ['Pin Gauge', 'pin gauge', 'pin gauges', 'FAI', 'First Article Inspection', 'first article inspections', 'SOP-114', 'sop 114', 'iso 9001:2015']) expect(entity(q).entity?.id, q).toBeDefined();
    expect(entity('FAI').entity!.id).toBe(entity('first article inspection').entity!.id); expect(entity('FAI').entity!.aliases).toEqual(['FAI']);
  });
  it('nothing found: the empty result; a name that two entities share: `matches`, no `entity`', async () => {
    expect(entity('nothing like this')).toEqual({ nodes: [], edges: [], documents: [] }); expect(entity('handbook:term:nope')).toEqual({ nodes: [], edges: [], documents: [] });
    await wd.build({ patterns: [{ kind: 'tool', regex: 'Pin Gauge' }] }); const r = wd.lib({ patterns: [{ kind: 'tool', regex: 'Pin Gauge' }] }).entity('pin gauge');
    expect(r.entity).toBeUndefined(); expect(r.matches!.map((m) => m.id).sort()).toEqual(['handbook:term:pin-gauge', 'handbook:tool:pin-gauge']);
  });
  it('an id of a library that is not in `only` is not found; an empty `only` finds nothing', () => { expect(entity('handbook:term:pin-gauge', ['vault']).entity).toBeUndefined(); expect(entity('pin gauge', []).entity).toBeUndefined(); });
  it('a document node that IS a document of the library; a topic node for a heading', () => {
    expect(entity('SOP-114').entity).toMatchObject({ kind: 'document', name: 'SOP-114' }); expect(entity('handbook:topic:procedures-sop-114-lockout-tagout-definitions').entity).toMatchObject({ kind: 'topic', name: 'Definitions' });   // (the name of a topic is the heading itself; the file is in its id)
  });
});

describe('related to a document or a passage', () => {
  const related = (t: string, only?: string[]) => wd.lib({}).related(t, only);
  it('a document, by <library>:<path> or by path: the things named in it and the documents that share them', () => {
    const a = related('handbook:procedures/SOP-114-lockout-tagout.md'); const b = related('procedures/SOP-114-lockout-tagout.md'); const c = related('PROCEDURES/sop-114-lockout-tagout.md');
    expect(a.found).toBe(true); expect(a.target).toEqual({ library: 'handbook', documentId: 'handbook:procedures/SOP-114-lockout-tagout.md' }); expect(b).toEqual(a); expect(c).toEqual(a); checkView({ graph: a.graph, related: a.related }, 'related');
    expect(a.graph.nodes.some((n) => n.id === 'handbook:term:lockout-device' && n.hit)).toBe(true); expect(a.related.map((r) => r.drivePath)).not.toContain('procedures/SOP-114-lockout-tagout.md'); expect(a.related.length).toBeGreaterThan(0);
  });
  it('a passage (line or range): only the things named there', () => {
    const doc = related('handbook:procedures/SOP-114-lockout-tagout.md'); const line = related('handbook:procedures/SOP-114-lockout-tagout.md:16'); const range = related('procedures/SOP-114-lockout-tagout.md:6-12');
    expect(line.found && range.found).toBe(true); expect(line.target!.passage).toBe('16-16'); expect(range.target!.passage).toBe('6-12');
    expect(line.graph.nodes.filter((n) => n.hit).length).toBeLessThan(doc.graph.nodes.filter((n) => n.hit).length); expect(range.graph.nodes.filter((n) => n.hit).map((n) => n.name)).toEqual(expect.arrayContaining(['ISO 45001:2018']));
  });
  it('not found: found false, empty; a library not in `only` is not found', () => {
    expect(related('nothing.md')).toEqual({ found: false, graph: { nodes: [], edges: [] }, related: [] }); expect(related('handbook:procedures/SOP-114-lockout-tagout.md', ['vault']).found).toBe(false);
  });
});

describe('every name is one line of plain text, whatever the graph file holds', () => {
  it('a graph.json that was edited by hand (control characters, markup) is shown as text on one line', () => {
    const f = graphPath(wd.store, 'handbook'); const g = JSON.parse(fs.readFileSync(f, 'utf8')); const e = g.entities['handbook:term:pin-gauge']; e.name = 'Pin\u001b[31m Gauge\u2028<b>x</b>\nsecond line'; e.aliases = ['a\u0007b']; g.relations[0].evidence = 'e\u001b]0;title\u0007v'; fs.writeFileSync(f, JSON.stringify(g));
    const r = wd.lib({}).entity('handbook:term:pin-gauge'); const text = JSON.stringify(r); expect(text).not.toMatch(/\\u001b|\\u0007|\\u2028|\\n/); expect(r.entity!.name).toBe('Pin [31m Gauge <b>x</b> second line');
  });
});

describe('status and doctor', () => {
  it('without a block: no graph key, no graph line', () => { const cfg = wd.cfg(null); const r = libraryStatus(wd.home, { env: wd.env, light: true }, cfg); for (const l of r.libraries) expect(l).not.toHaveProperty('graph'); expect(formatStatus(r)).not.toMatch(/entity graph \(rules\)/); });
  it('built: counts, when, rules version, truncated or not; doctor adds whether the passages changed since', async () => {
    const cfg = wd.cfg({}); const r = libraryStatus(wd.home, { env: wd.env, light: true }, cfg).libraries.find((l) => l.id === 'handbook')!.graph!; expect(r).toMatchObject({ state: 'built', mode: 'rules', entities: 36, relations: 46, documents: 5, citedNumbers: 1, truncated: false, rulesVersion: GRAPH_RULES_VERSION, patterns: 0 }); expect(r.builtAt).toMatch(/^\d{4}-\d\d-\d\dT/); expect(r).not.toHaveProperty('outOfDate');
    const d = doctorReport(cfg, { env: wd.env, cwd: wd.home, all: true }).corpora.find((c) => c.id === 'handbook')!.graph!; expect(d.outOfDate).toBe(false);
    put(path.join(wd.docs, 'manuals/glossary.md'), '# Abbreviations\n\nOne new line about ISO 1234 here for the graph to read.\n'); const d2 = doctorReport(cfg, { env: wd.env, cwd: wd.home, all: true }).corpora.find((c) => c.id === 'handbook')!.graph!; expect(d2.outOfDate).toBe(true);
    expect(formatGraphReport('handbook', d2).join('\n')).toMatch(/entity graph \(rules\) built: 36 entities, 46 relations; 5 documents in the library; 1 other document number is cited but is not a file here \(rules v3, made \d{4}.*; not truncated\); the passages changed since: run nexus-librarian index handbook/);
  });
  it('absent, stale (other settings), truncated, off (kill switch), invalid: each says what to do', async () => {
    const cfg = wd.cfg({}); fs.rmSync(graphPath(wd.store, 'handbook')); expect(graphReport(cfg, cfg.corpora[0]!, wd.store, wd.env)).toMatchObject({ state: 'absent' });
    await wd.build({}); const other = wd.cfg({ maxMentions: 9 }); expect(graphReport(other, other.corpora[0]!, wd.store, wd.env)).toMatchObject({ state: 'stale', reason: expect.stringMatching(/other settings/) });
    await wd.build({ maxEntities: 15 }); const cap = wd.cfg({ maxEntities: 15 }); const t = graphReport(cap, cap.corpora[0]!, wd.store, wd.env)!; expect(t.truncated).toBe(true); expect(formatGraphReport('handbook', t)[0]).toMatch(/TRUNCATED \(entities 15 of \d+\)/);
    expect(graphReport(cfg, cfg.corpora[0]!, wd.store, { ...wd.env, LIBRARIAN_NO_GRAPH: '1' })).toMatchObject({ state: 'off', reason: expect.stringContaining('LIBRARIAN_NO_GRAPH=1') });
    const bad = wd.cfg({ mode: 'model' }); expect(formatGraphReport('handbook', graphReport(bad, bad.corpora[0]!, wd.store, wd.env)!)[0]).toMatch(/invalid: mode must be "rules"/);
  });
  it('doctor and status print the graph lines before the level line', () => { const cfg = wd.cfg({}); const t = formatStatus(libraryStatus(wd.home, { env: wd.env, light: true }, cfg)); const lines = t.split('\n'); expect(lines.findIndex((l) => /entity graph \(rules\) built/.test(l))).toBeGreaterThan(0); expect(lines.findIndex((l) => /entity graph \(rules\) built/.test(l))).toBeLessThan(lines.findIndex((l) => /^\s+level: /.test(l))); });
  it('the invalid patterns are listed under the graph line', async () => { const g: GraphConfig = { patterns: [{ kind: 'x', regex: '(a+)+' }] }; await wd.build(g); const cfg = wd.cfg(g); const lines = formatGraphReport('handbook', graphReport(cfg, cfg.corpora[0]!, wd.store, wd.env)!); expect(lines.join('\n')).toMatch(/graph pattern: pattern 1 \(x\)/); });
});

describe('the sentence about the highest level is true in every state', () => {
  const lv = levelOf({ semanticOff: false, engine: 'auto', sgrep: 'ok', neural: { state: 'ok', embedded: 1, total: 1 } });
  const base = { id: 'x', level: lv, semanticOff: false, engine: 'auto' as const, sgrep: 'ok' as const, hasEmbeddingBlock: true, neural: { state: 'ok' as const } };
  const next = (rerank?: 'on' | 'not-working', graph?: 'on' | 'not-working'): string => levelDetails({ corpora: [], answer: { provider: 'extractive' } }, {}, { ...base, ...(rerank ? { rerank } : {}), ...(graph ? { graph } : {}) }).nextLevel.replace(/^.*?(?=none:)/, '');
  const nextNoAnswer = (rerank?: 'on' | 'not-working', graph?: 'on' | 'not-working'): string => levelDetails({ corpora: [] }, {}, { ...base, ...(rerank ? { rerank } : {}), ...(graph ? { graph } : {}) }).nextLevel;
  void next;
  it('no graph block: the three sentences are exactly the ones of 0.9.0', () => {
    const cfg = { corpora: [], answer: { provider: 'openai-compatible' as const, baseUrl: 'http://127.0.0.1:1', model: 'm' } }; const d = (r?: 'on' | 'not-working'): string => levelDetails(cfg, {}, { ...base, ...(r ? { rerank: r } : {}) }).nextLevel;
    expect(d()).toBe('none: this is the highest level this package has (no reranking and no entity graph).'); expect(d('on')).toBe('none: this is the highest level this package has (reranking is on; no entity graph).');
    expect(d('not-working')).toBe('none: this is the highest level this package has (reranking is configured but not working: see the rerank line; no entity graph).'); void nextNoAnswer;
  });
  it('a graph block: the sentence says the graph is on, or configured but not working, and still says what is true about reranking', () => {
    const cfg = { corpora: [], answer: { provider: 'openai-compatible' as const, baseUrl: 'http://127.0.0.1:1', model: 'm' } }; const d = (r: 'on' | 'not-working' | undefined, g: 'on' | 'not-working'): string => levelDetails(cfg, {}, { ...base, ...(r ? { rerank: r } : {}), graph: g }).nextLevel;
    expect(d(undefined, 'on')).toBe('none: this is the highest level this package has (no reranking; the entity graph by rules is on).'); expect(d('on', 'on')).toBe('none: this is the highest level this package has (reranking is on; the entity graph by rules is on).');
    expect(d('not-working', 'on')).toBe('none: this is the highest level this package has (reranking is configured but not working: see the rerank line; the entity graph by rules is on).'); expect(d(undefined, 'not-working')).toBe('none: this is the highest level this package has (no reranking; the entity graph is configured but not working: see the graph line).');
    for (const s of [d(undefined, 'on'), d('on', 'on'), d('not-working', 'not-working')]) expect(s).not.toMatch(/no entity graph/);
  });
  it('status of a library at the highest level with a graph block carries the true sentence', () => {
    const cfg = { ...wd.cfg({}), answer: { provider: 'openai-compatible' as const, baseUrl: 'http://127.0.0.1:1', model: 'm' }, embedding: undefined }; void cfg;
    const st = libraryStatus(wd.home, { env: wd.env, light: true }, { ...wd.cfg({}) }).libraries[0]!; expect(st.nextLevel).not.toMatch(/no entity graph/);
  });
});
void SOP114; type _Unused = [GraphNode, GraphEdge, RelatedDoc];
