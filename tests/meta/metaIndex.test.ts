// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Document metadata end to end through the programmatic API and the MCP read operation: what `refresh` reads and prints, what is stored, the cache (a second run reads nothing; a changed setting is read again from the stored text, not from the files; a changed file or
// sidecar is read again), `meta` on every hit, the filter (applied BEFORE the cut to k), `documents()` with filter and sort, the allow-list (a denied library's documents and fields never appear), `doctor` counts, and DARK: with no metadata block nothing changes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, LibrarianError, openLibrary, type Librarian, type LibrarianHit, type MetadataConfig } from '../../src/index.js';
import { formatRefresh, refreshCorpus } from '../../src/setup.js';
import { metaPerf } from '../../src/metaPhase.js';
import { metaPath, metaSrcPath } from '../../src/metaStore.js';
import { runReadOp } from '../../src/ops.js';
import { resetCaches } from '../../src/store.js';
import { controlled, makeMetaWorld, SOPS, type MetaWorld } from './metaWorld.js';
import os from 'node:os';
import { embedIndex } from '../../src/neural.js';
import { FakeEmbeddingServer } from '../embedding/fakeEmbeddingServer.js';
import { FIRE, LEXICAL, makeFx, PARAPHRASE, w as writeText } from '../embedding/fixture.js';

let wd: MetaWorld;
afterEach(() => wd?.cleanup());
beforeEach(() => { resetCaches(); });
const lib = (w: MetaWorld, o: Parameters<typeof createLibrarian>[0] = {}): Librarian => createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp, ...o });
const caught = async (p: Promise<unknown>): Promise<LibrarianError> => { try { await p; } catch (e) { if (e instanceof LibrarianError) return e; throw e; } throw new Error('did not throw'); };
const BLOCK: MetadataConfig = { fields: { doc_id: { pattern: '[A-Z]{2,5}-\\d{2,6}' } } };

describe('refresh reads the metadata and says so', () => {
  it('the result carries the counts; the one summary line is printed by refresh and index; documents() lists every document with its fields and where each came from', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd);
    const r = await l.refresh('sops');
    expect(r.metadata).toEqual({ documents: 7, read: 6, withPlaceholders: 1, withoutBlock: 1, unchanged: 0, opened: 7 });   // 7 documents: the readme has no block, the template has only placeholders
    const text = formatRefresh((await refreshCorpus('sops', { env: wd.env, config: wd.cfg }))[0]!);
    expect(text).toContain('sops: metadata read for 6 of 7 documents (1 with placeholders, 1 without a block)');
    const rows = await l.documents('sops'); const by = (rel: string) => rows.find((x) => x.rel === rel)!;
    expect(rows.map((x) => x.rel)).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Gauge Calibration.docx', 'Procedure Template.docx', 'Stockroom Notes.md', 'Torque Wrench.docx', 'Welding Spec.pdf', 'readme.md']);   // (path order: capital letters first)
    expect(by('Gauge Calibration.docx')).toMatchObject({ corpus: 'sops', docKey: 'Gauge Calibration.docx', extraction: 'ok', meta: { doc_id: 'QMS-1042', title: 'Gauge Calibration', class: 'SOP', department: 'Quality', revision: 'B', effective_date: '2025-03-04', issued_date: '2020-01-15', approved: '2025-03-04 - J. Smith', owner: 'Quality Manager', status: 'effective', placeholders: [], raw: { effective_date: '03/04/2025', issued_date: '01/15/2020', status: 'Effective' } } });
    expect(by('Gauge Calibration.docx').meta!.provenance).toMatchObject({ doc_id: 'header', revision: 'header', status: 'header' });
    expect(by('Gauge Calibration.docx').file).toBe(path.join(wd.sops, 'Gauge Calibration.docx')); expect(by('Gauge Calibration.docx').size).toBeGreaterThan(100); expect(by('Gauge Calibration.docx').mtime).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(by('Archive/Gauge Calibration Rev A.docx').meta).toMatchObject({ revision: 'A', status: 'superseded', effective_date: '2023-01-10' });
    expect(by('Torque Wrench.docx').meta).toMatchObject({ doc_id: 'WI-0007', revision: 'C', status: 'effective', class: 'work instruction', department: 'Assembly', provenance: { doc_id: 'page1', revision: 'page1' } });   // no header part: the first table of the body
    expect(by('Welding Spec.pdf').meta).toMatchObject({ doc_id: 'SPEC-77', revision: 'D', effective_date: '2025-04-05', status: 'draft', provenance: { doc_id: 'page1' } });
    expect(by('Procedure Template.docx').meta).toMatchObject({ placeholders: expect.arrayContaining(['doc_id', 'revision', 'effective_date', 'approved', 'owner']), provenance: {} }); expect(by('Procedure Template.docx').meta!.doc_id).toBeUndefined(); expect(by('Procedure Template.docx').meta!.effective_date).toBeUndefined();
    expect(by('Stockroom Notes.md').meta).toMatchObject({ doc_id: 'NOTE-100', status: 'draft', revision: 'A', effective_date: '2024-12-31', department: 'Stores', provenance: { doc_id: 'sidecar', status: 'sidecar' } }); expect(by('Stockroom Notes.md')).not.toHaveProperty('extraction');
    expect(by('readme.md').meta).toEqual({ provenance: {}, placeholders: [] });   // read, and no header block in it
  });
  it('a library without a block gets nothing: no summary, no meta on a document or a hit, no file in the store; metadata: false opts a library out of a top-level block', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops'); await l.refresh('notes'); const lr = await l.refresh('legal');
    expect(lr).not.toHaveProperty('metadata'); expect(fs.existsSync(metaPath(wd.store, 'legal'))).toBe(false); expect(fs.existsSync(metaPath(wd.store, 'sops'))).toBe(true); expect(fs.existsSync(metaSrcPath(wd.store, 'sops'))).toBe(true);
    expect((await l.documents('legal'))[0]).not.toHaveProperty('meta'); const hit = (await l.search('contract calibration clause', { corpus: 'legal' })).hits[0]!; expect(hit.rel).toBe('contract.md'); expect(hit).not.toHaveProperty('meta');
    expect((await l.refresh('notes')).metadata).toMatchObject({ documents: 1, read: 0, withoutBlock: 1 });   // the top-level block applies to "notes" too; its one file has no block
    const info = await l.list(); expect(info.find((x) => x.id === 'sops')!.metadata).toMatchObject({ sources: ['sidecar', 'header', 'page1'], fields: expect.arrayContaining(['doc_id', 'revision', 'status']) }); expect(info.find((x) => x.id === 'legal')).not.toHaveProperty('metadata');
  });
  it('a library block alone (no top-level block) applies to that library only', async () => {
    wd = makeMetaWorld({ sopsMetadata: BLOCK }); const l = lib(wd); expect((await l.refresh('sops')).metadata?.read).toBe(6); expect(await l.refresh('notes')).not.toHaveProperty('metadata');
  });
  it('hits carry meta (provenance, placeholders, raw) in search and answer; the MCP read operation carries it too; a hit of an unread document has none', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops');
    const s = await l.search('torque wrench wheel bolts card', { corpus: 'sops' }); expect(s.hits[0]).toMatchObject({ rel: 'Torque Wrench.docx', meta: { doc_id: 'WI-0007', revision: 'C', provenance: { doc_id: 'page1' }, placeholders: [] } });
    const a = await l.answer('torque wrench wheel bolts card', { corpus: 'sops' }); expect(a.hits[0]!.meta?.doc_id).toBe('WI-0007');
    const op = await runReadOp(openLibrary(wd.cfg, wd.env), 'search', { query: 'torque wrench wheel bolts card', corpus: 'sops' }) as { hits: Array<{ file: string; meta?: { doc_id?: string } }> }; expect(op.hits[0]).toMatchObject({ file: 'Torque Wrench.docx', meta: { doc_id: 'WI-0007' } });
    const fresh = makeMetaWorld({ metadata: BLOCK }); try { const f = lib(fresh); const h = (await f.search('calibration interval gauges', { corpus: 'notes' })).hits; expect(h.length).toBeGreaterThan(0); for (const x of h) expect(x).not.toHaveProperty('meta'); } finally { fresh.cleanup(); }   // "notes" was never refreshed: nothing stored, nothing shown
  });
  it('a copy: changing what a caller got never changes what the next call returns', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops'); const h = (await l.search('torque wrench wheel bolts card', { corpus: 'sops' })).hits[0]!; h.meta!.revision = 'ZZ'; h.meta!.provenance['revision'] = 'sidecar';
    expect((await l.search('torque wrench wheel bolts card', { corpus: 'sops' })).hits[0]!.meta).toMatchObject({ revision: 'C', provenance: { revision: 'page1' } }); const d = await l.documents('sops'); d[0]!.meta!.placeholders.push('x'); expect((await l.documents('sops'))[0]!.meta!.placeholders).toEqual([]);
  });
});

describe('add and the registry', () => {
  it('a library added while a top-level block is configured reads its metadata at once, and the summary says so', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const { addCorpus, formatSetupSummary } = await import('../../src/setup.js');
    const s = await addCorpus({ path: wd.sops, id: 'added', config: { corpora: [], metadata: BLOCK, storeDir: wd.store, builtin: false }, env: wd.env, cwd: wd.tmp, extensions: '.md,.docx,.pdf', scope: 'global' });
    expect(s.metadata).toMatchObject({ corpus: 'added', documents: 7, read: 6, withPlaceholders: 1, withoutBlock: 1 }); expect(formatSetupSummary(s)).toContain('added: metadata read for 6 of 7 documents (1 with placeholders, 1 without a block)');
    const dark = makeMetaWorld(); try { const d = await addCorpus({ path: dark.sops, id: 'dark', config: { corpora: [], storeDir: dark.store, builtin: false }, env: dark.env, cwd: dark.tmp, extensions: '.md,.docx,.pdf', scope: 'global' }); expect(d).not.toHaveProperty('metadata'); expect(formatSetupSummary(d)).not.toMatch(/metadata/); } finally { dark.cleanup(); }
  });
  it('a block in corpora.json (top level and in a library) is read by loadConfig, cleaned, and laid library over top-level', async () => {
    wd = makeMetaWorld({ metadata: { dateOrder: 'dmy', placeholders: ['pending'] } }); wd.writeRegistry();
    const reg = JSON.parse(fs.readFileSync(path.join(wd.home, '.cortex', 'corpora.json'), 'utf8')) as { corpora: Array<Record<string, unknown>> }; reg.corpora[0]!['metadata'] = { dateOrder: 'mdy', fields: { owner: false } }; reg.corpora[1]!['metadata'] = true; fs.writeFileSync(path.join(wd.home, '.cortex', 'corpora.json'), JSON.stringify({ ...reg, metadata: { dateOrder: 'dmy', placeholders: ['pending'] } }));
    const { loadConfig, resolveMetadata } = await import('../../src/index.js'); const cfg = loadConfig(wd.env, wd.tmp, null); const by = (id: string) => cfg.corpora.find((c) => c.id === id)!;
    expect(cfg.metadata).toEqual({ dateOrder: 'dmy', placeholders: ['pending'] }); expect(by('sops').metadata).toEqual({ dateOrder: 'mdy', fields: { owner: false } }); expect(by('notes').metadata).toEqual({}); expect(by('legal').metadata).toBe(false);
    expect(resolveMetadata(cfg, by('sops'))!.dateOrder).toBe('mdy'); expect(resolveMetadata(cfg, by('sops'))!.byName.has('owner')).toBe(false); expect(resolveMetadata(cfg, by('notes'))!.dateOrder).toBe('dmy'); expect(resolveMetadata(cfg, by('legal'))).toBeNull();
  });
});

describe('the cache: unchanged files are not read again', () => {
  it('a second refresh opens no file and reads no text; the counts say so', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops'); const before = { ...metaPerf }; const r2 = await l.refresh('sops');
    expect(r2.metadata).toMatchObject({ documents: 7, read: 6, unchanged: 7, opened: 0 }); expect(metaPerf.sourceReads).toBe(before.sourceReads); expect(metaPerf.interpretations).toBe(before.interpretations);
  });
  it('a file touched without changing a byte is not read again (the content key is the hash the extraction recorded); a changed file is', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops'); const f = path.join(wd.sops, SOPS.gaugeB);
    const t = new Date(Date.now() + 5000); fs.utimesSync(f, t, t); const r = await l.refresh('sops'); expect(r.metadata).toMatchObject({ opened: 0, unchanged: 7 });
    fs.writeFileSync(f, controlled([['Process No', 'QMS-1042', 'Revision', 'C'], ['Status', 'In Review', 'Effective Date', '2026-02-01']], 'Pin gauges follow the twelve month calibration interval and are tagged after every check ZQSOPB.'));
    const r3 = await l.refresh('sops'); expect(r3.metadata).toMatchObject({ opened: 1, unchanged: 6 }); expect((await l.documents('sops', { filter: { meta: { revision: 'C' } } })).map((x) => x.rel)).toEqual(['Gauge Calibration.docx', 'Torque Wrench.docx']);
    expect((await l.documents('sops')).find((x) => x.rel === SOPS.gaugeB)!.meta).toMatchObject({ revision: 'C', status: 'in_review', effective_date: '2026-02-01' }); expect((await l.documents('sops')).find((x) => x.rel === SOPS.gaugeB)!.meta!.owner).toBeUndefined();
  });
  it('a changed setting is read again from the STORED text: no file is opened; a changed sidecar re-reads only that document', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); await lib(wd).refresh('sops'); const reads = metaPerf.sourceReads;
    const cfg2 = { ...wd.cfg, metadata: { ...BLOCK, dateOrder: 'dmy' as const } };   // 03/04/2025 now means 3 April
    const l2 = createLibrarian({ config: cfg2, env: wd.env, cwd: wd.tmp }); const stale = await l2.doctor('sops'); expect(stale.corpora[0]!.metadata).toMatchObject({ outOfDate: true });
    const r = await l2.refresh('sops'); expect(r.metadata).toMatchObject({ opened: 0, unchanged: 0 }); expect(metaPerf.sourceReads).toBe(reads);
    expect((await l2.documents('sops')).find((x) => x.rel === SOPS.gaugeB)!.meta).toMatchObject({ effective_date: '2025-04-03', raw: { effective_date: '03/04/2025' } }); expect((await l2.doctor('sops')).corpora[0]!.metadata).not.toHaveProperty('outOfDate');
    fs.writeFileSync(path.join(wd.sops, SOPS.notesMd + '.meta.json'), JSON.stringify({ doc_id: 'NOTE-101', status: 'in review' }));
    const r2 = await l2.refresh('sops'); expect(r2.metadata).toMatchObject({ unchanged: 6, opened: 0 }); expect((await l2.documents('sops')).find((x) => x.rel === SOPS.notesMd)!.meta).toMatchObject({ doc_id: 'NOTE-101', status: 'in_review' });
    expect((await l2.documents('sops')).find((x) => x.rel === SOPS.notesMd)!.meta!.department).toBeUndefined();
  });
  it('an unchanged library does not rewrite meta.json; removing the block deletes what was stored and hits carry no meta from then on', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops'); const m1 = fs.statSync(metaPath(wd.store, 'sops')).mtimeMs; await new Promise((r) => setTimeout(r, 15)); await l.refresh('sops'); expect(fs.statSync(metaPath(wd.store, 'sops')).mtimeMs).toBe(m1);
    const noBlock = { ...wd.cfg }; delete noBlock.metadata; const l2 = createLibrarian({ config: noBlock, env: wd.env, cwd: wd.tmp });
    const h = (await l2.search('torque wrench wheel bolts card', { corpus: 'sops' })).hits[0]!; expect(h.rel).toBe('Torque Wrench.docx'); expect(h).not.toHaveProperty('meta');   // before any refresh: the block is gone, so nothing is shown
    expect(await l2.refresh('sops')).not.toHaveProperty('metadata'); expect(fs.existsSync(metaPath(wd.store, 'sops'))).toBe(false); expect(fs.existsSync(metaSrcPath(wd.store, 'sops'))).toBe(false);
  });
});

describe('the filter: applied before the cut to k', () => {
  it('a filter keeps only passages of documents that match, EVEN when other documents rank far higher (fifteen better-matching notes are not in the way)', async () => {
    wd = makeMetaWorld({ metadata: BLOCK, fillers: 15 }); const l = lib(wd); await l.refresh('sops');
    const plain = await l.search('calibration of pin gauges interval', { corpus: 'sops', k: 3 }); expect(plain.hits.every((h) => h.rel.startsWith('fill/'))).toBe(true);   // without the filter the notes take every place
    const f = await l.search('calibration of pin gauges interval', { corpus: 'sops', k: 3, filter: { meta: { revision: 'B' } } }); expect(f.hits.map((h) => h.rel)).toEqual(['Gauge Calibration.docx']);
    expect(f.hits[0]!.meta).toMatchObject({ revision: 'B', status: 'effective' }); expect(f.hits[0]!.score).toBeGreaterThan(0);
  });
  it('exact match after normalisation: a revision in any case, a status through the map, a date; a list is any-of; several fields are all-of; a range of dates', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops'); const rels = async (m: Record<string, unknown>) => (await l.documents('sops', { filter: { meta: m as never } })).map((x) => x.rel);
    expect(await rels({ revision: 'b' })).toEqual(['Gauge Calibration.docx']); expect(await rels({ revision: 'Rev. B' })).toEqual(['Gauge Calibration.docx']); expect(await rels({ revision: ['A', 'D'] })).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Stockroom Notes.md', 'Welding Spec.pdf']);
    expect(await rels({ status: 'Active' })).toEqual(['Gauge Calibration.docx', 'Torque Wrench.docx']); expect(await rels({ status: ['draft', 'superseded'] })).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Stockroom Notes.md', 'Welding Spec.pdf']);
    expect(await rels({ class: 'sop', status: 'effective' })).toEqual(['Gauge Calibration.docx']); expect(await rels({ class: 'Work Instruction' })).toEqual(['Torque Wrench.docx']); expect(await rels({ doc_id: 'qms-1042' })).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Gauge Calibration.docx']);
    expect(await rels({ effective_date: '03/04/2025' })).toEqual(['Gauge Calibration.docx']);   // a filter value is read the way a stored value was
    expect(await rels({ effective_date: { from: '2025-01-01' } })).toEqual(['Gauge Calibration.docx', 'Welding Spec.pdf']); expect(await rels({ effective_date: { to: '2024-12-31' } })).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Stockroom Notes.md']);
    expect(await rels({ effective_date: { from: '2025-03-04', to: '2025-03-04' } })).toEqual(['Gauge Calibration.docx']); expect(await rels({ revision: 'Q' })).toEqual([]); expect(await rels({ owner: 'nobody' })).toEqual([]);
  });
  it('a search and answer with a filter; a library with no block is left out and named in note; a library with a block but nothing read says run index', async () => {
    wd = makeMetaWorld({ sopsMetadata: BLOCK }); const l = lib(wd); const unread = await l.search('torque wrench wheel bolts', { corpus: 'sops', filter: { meta: { revision: 'C' } } }); expect(unread.hits).toEqual([]); expect(unread.note).toMatch(/No document of sops has its metadata read yet/);
    await l.refresh('sops'); await l.refresh('notes');
    const r = await l.search('calibration interval gauges', { all: true, filter: { meta: { status: 'effective' } } }); expect(r.hits.map((h) => h.rel)).toEqual(['Gauge Calibration.docx']); expect(r.note).toMatch(/Not searched because the metadata filter cannot apply \(no metadata block\): notes, legal\./);
    const a = await l.answer('torque wrench wheel bolts card', { corpus: 'sops', filter: { meta: { doc_id: 'WI-0007' } } }); expect(a.hits.map((h) => h.rel)).toEqual(['Torque Wrench.docx']); expect(a.sources[0]!.rel).toBe('Torque Wrench.docx');
    expect((await l.search('torque wrench', { corpus: 'notes', filter: { meta: { revision: 'C' } } }).catch((e: LibrarianError) => e)) instanceof LibrarianError).toBe(true);   // no library has the field here: invalid_argument
  });
  it('the filter is checked: an unknown field, an empty list, a range on a text field, a bad date, an empty value are invalid_argument', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops');
    for (const [m, re] of [[{ nope: 'x' }, /unknown metadata field "nope"\. Known: doc_id, title/], [{ revision: [] }, /empty list/], [{ revision: { from: '2025-01-01' } }, /range is for date fields/], [{ effective_date: { from: '03/04/2025' } }, /YYYY-MM-DD/], [{ effective_date: { from: '2025-05-01', to: '2025-01-01' } }, /"from" is after "to"/], [{ revision: '' }, /must not be empty/], [{ effective_date: {} }, /give "from", "to" or both/], [{ revision: 5 }, /must be a text/], [[], /must be an object/]] as Array<[unknown, RegExp]>) {
      const e = await caught(l.search('torque', { filter: { meta: m as never } })); expect(e.code).toBe('invalid_argument'); expect(e.message).toMatch(re);
      expect((await caught(l.documents('sops', { filter: { meta: m as never } }))).code).toBe('invalid_argument');
    }
    expect((await caught(l.documents('sops', { filter: 5 as never }))).code).toBe('invalid_argument'); expect((await caught(l.search('torque', { filter: { meta: 'x' as never } }))).message).toMatch(/must be an object/);
  });
  it('a library of your own field: it can be filtered and sorted, and is known only to the libraries that read it', async () => {
    const b: MetadataConfig = { ...BLOCK, fields: { ...BLOCK.fields, review_due: { labels: ['Review Due'], type: 'date' }, plant: { labels: ['Plant'] } } };
    wd = makeMetaWorld({ sopsMetadata: b }); wd.write('sops/Extra.md', 'Plant: North\nReview Due: 06/30/2026\n\n# Extra\n\nExtra passage ZQEXTRA about the north plant.\n'); const l = lib(wd); await l.refresh('sops');
    expect((await l.documents('sops', { filter: { meta: { plant: 'north' } } })).map((x) => x.rel)).toEqual(['Extra.md']); expect((await l.documents('sops', { filter: { meta: { review_due: { to: '2026-12-31' } } }, sort: 'review_due' }))[0]!.meta).toMatchObject({ review_due: '2026-06-30', plant: 'North' });
    expect((await l.list()).find((x) => x.id === 'sops')!.metadata!.fields).toEqual(expect.arrayContaining(['plant', 'review_due'])); expect((await caught(l.documents('notes', { filter: { meta: { plant: 'x' } } }))).message).toMatch(/unknown metadata field "plant"\. Known: \(none/);
  });
});

describe('documents(): the register of a library', () => {
  it('sort: by a date (newest first with -), by revision (A before B, 2 before 10), by size or path; rows without a value come last; an unknown field is invalid_argument', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); await l.refresh('sops'); const rels = async (sort: unknown) => (await l.documents('sops', { sort: sort as never })).map((x) => x.rel);
    expect((await rels('-effective_date')).slice(0, 3)).toEqual(['Welding Spec.pdf', 'Gauge Calibration.docx', 'Stockroom Notes.md']); expect((await rels({ by: 'effective_date', dir: 'asc' })).slice(0, 3)).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Stockroom Notes.md', 'Gauge Calibration.docx']);
    expect((await rels('-effective_date')).slice(-3)).toEqual(['Procedure Template.docx', 'Torque Wrench.docx', 'readme.md']);   // no date: last, in path order
    expect((await rels('revision')).slice(0, 5)).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Stockroom Notes.md', 'Gauge Calibration.docx', 'Torque Wrench.docx', 'Welding Spec.pdf']); expect((await rels('-revision')).slice(0, 2)).toEqual(['Welding Spec.pdf', 'Torque Wrench.docx']);
    expect((await rels('rel'))[0]).toBe('Archive/Gauge Calibration Rev A.docx'); expect((await rels('-size'))[0]).not.toBe((await rels('size'))[0]);
    const e = await caught(l.documents('sops', { sort: 'bogus' })); expect(e.code).toBe('invalid_argument'); expect(e.message).toMatch(/unknown field "bogus"/); expect((await caught(l.documents('sops', { sort: { by: 'rel', dir: 'up' as never } }))).code).toBe('invalid_argument');
  });
  it('without an id: the libraries a search would read (with an allow-list, every library on it); an unknown id is unknown_corpus; a library with no block lists its files with no meta', async () => {
    wd = makeMetaWorld({ sopsMetadata: BLOCK }); wd.writeRegistry(); const l = createLibrarian({ env: wd.env, cwd: wd.tmp, allowedCorpora: ['sops', 'notes'] }); await l.refresh('sops');
    const all = await l.documents(); expect([...new Set(all.map((x) => x.corpus))].sort()).toEqual(['notes', 'sops']); expect(all.find((x) => x.corpus === 'notes')).not.toHaveProperty('meta'); expect(all.find((x) => x.corpus === 'sops' && x.rel === SOPS.gaugeB)).toHaveProperty('meta');
    expect((await caught(l.documents('legal'))).code).toBe('unknown_corpus'); expect((await caught(l.documents(''))).code).toBe('invalid_argument'); expect((await caught(l.documents('sops', 5 as never))).code).toBe('invalid_argument');
    expect(await createLibrarian({ env: wd.env, cwd: wd.tmp, allowedCorpora: [] }).documents()).toEqual([]);
  });
});

describe('the allow-list: a denied library, its documents and its fields do not exist', () => {
  const CANARY = 'QZCANARY5521';
  it('documents, hits, filters and errors of an instance limited to "notes" hold nothing of "sops": no path, no doc_id, no custom field name', async () => {
    const b: MetadataConfig = { ...BLOCK, fields: { ...BLOCK.fields, secretfield: { labels: ['Secret Field'] } } };
    wd = makeMetaWorld({ sopsMetadata: b }); wd.write('sops/Canary.md', `Secret Field: ${CANARY}\nProcess No: QMS-9999\n\n# Canary\n\nThe canary passage names the gauges and the calibration interval ${CANARY}.\n`); wd.writeRegistry();
    const all = createLibrarian({ env: wd.env, cwd: wd.tmp }); await all.refresh('sops'); await all.refresh('notes');
    const idx = metaPath(wd.store, 'sops'); const before = fs.statSync(idx).mtimeMs; resetCaches();
    const notes = createLibrarian({ env: wd.env, cwd: wd.tmp, allowedCorpora: ['notes'] }); const seen: string[] = []; const rec = <T,>(x: T): T => { seen.push(JSON.stringify(x)); return x; };
    rec(await notes.list()); rec(await notes.documents()); rec(await notes.documents('notes')); rec(await notes.search('calibration interval gauges')); rec(await notes.search('canary passage gauges calibration', { all: true })); rec(await notes.answer('canary passage gauges')); rec(await notes.doctor()); rec(await notes.refresh('notes'));
    const errors = [await caught(notes.documents('sops')), await caught(notes.search('x', { corpus: 'sops', filter: { meta: { doc_id: 'QMS-9999' } } })), await caught(notes.documents('notes', { filter: { meta: { secretfield: CANARY } } })), await caught(notes.search('x', { filter: { meta: { doc_id: 'x' } } })), await caught(notes.refresh('sops'))];
    expect(errors.map((e) => e.code)).toEqual(['unknown_corpus', 'unknown_corpus', 'invalid_argument', 'invalid_argument', 'unknown_corpus']); expect(errors[2]!.message).toBe('filter.meta: unknown metadata field "secretfield". Known: (none: no library has a metadata block).');   // (it echoes the name the caller typed, and lists nothing of the library it cannot see)
    for (const e of errors) seen.push(e.message.split('"secretfield"').join('<NAME>'));
    for (const s of seen) { expect(s).not.toContain(CANARY); expect(s).not.toContain('QMS-9999'); expect(s).not.toContain('secretfield'); expect(s).not.toContain(wd.sops); expect(s).not.toMatch(/Gauge Calibration|Torque Wrench|Controlled documents/); }
    expect(fs.statSync(idx).mtimeMs).toBe(before);   // the denied library's stored metadata was never opened for writing
    const sops = createLibrarian({ env: wd.env, cwd: wd.tmp, allowedCorpora: ['sops'] }); expect((await sops.documents()).some((x) => x.rel === 'Canary.md')).toBe(true); expect((await sops.documents('sops', { filter: { meta: { secretfield: CANARY } } })).map((x) => x.rel)).toEqual(['Canary.md']);
  });
});

describe('doctor counts the documents of a library with a block', () => {
  it('with a block, without a block, with placeholders; a library without a block has no metadata entry; the text report has the line', async () => {
    wd = makeMetaWorld({ metadata: BLOCK }); const l = lib(wd); const before = await l.doctor('sops'); expect(before.corpora[0]!.metadata).toMatchObject({ documents: 7, read: 0, outOfDate: true });
    await l.refresh('sops'); const d = await l.doctor('sops'); expect(d.corpora[0]!.metadata).toEqual({ documents: 7, read: 6, withPlaceholders: 1, withoutBlock: 1 });
    expect((await l.doctor('legal')).corpora[0]).not.toHaveProperty('metadata'); const { formatDoctor } = await import('../../src/doctor.js'); expect(formatDoctor(d)).toContain('metadata: 6 of 7 documents have a header block (1 with placeholders, 1 without a block)');
    expect(formatDoctor(before)).toMatch(/not read with the current settings: run nexus-librarian index sops/);
  });
  it('a mistake in the block is reported by doctor and list, not thrown', async () => {
    wd = makeMetaWorld({ metadata: { sources: ['header', 'footer' as never], fields: { doc_id: { pattern: '[A-' } } } }); const l = lib(wd); const d = await l.doctor('sops'); expect(d.corpora[0]!.metadata!.problems!.join('\n')).toMatch(/unknown source "footer"/); expect(d.corpora[0]!.metadata!.problems!.join('\n')).toMatch(/pattern is not a valid regular expression/);
    expect((await l.list()).find((x) => x.id === 'sops')!.metadata!.problems!.length).toBe(2); expect((await l.refresh('sops')).metadata!.problems!.length).toBe(2);
  });
});

describe('DARK: no metadata block, nothing changes', () => {
  it('no meta anywhere in any shape, no file in the store, the same keys as before; hits are those of an earlier version', async () => {
    wd = makeMetaWorld(); const l = lib(wd); const r = await l.refresh('sops'); expect(Object.keys(r).sort()).toEqual(['chunks', 'extracted', 'files', 'id', 'ms', 'unchanged', 'unreadable']);
    for (const id of ['sops', 'notes', 'legal']) { await l.refresh(id); expect(fs.existsSync(metaPath(wd.store, id))).toBe(false); expect(fs.existsSync(metaSrcPath(wd.store, id))).toBe(false); }
    const s = await l.search('torque wrench wheel bolts card'); expect(JSON.stringify(s)).not.toContain('"meta"'); expect(s.note).toBeUndefined(); expect(JSON.stringify(await l.list())).not.toContain('metadata'); expect(JSON.stringify(await l.doctor())).not.toContain('metadata');
    const rows = await l.documents('sops'); expect(rows).toHaveLength(7); for (const x of rows) expect(Object.keys(x).sort()).toEqual(x.extraction ? ['corpus', 'docKey', 'extraction', 'file', 'mtime', 'rel', 'size'] : ['corpus', 'docKey', 'file', 'mtime', 'rel', 'size']);
    expect(formatRefresh((await refreshCorpus('sops', { env: wd.env, config: wd.cfg }))[0]!)).not.toMatch(/metadata/);
    expect((await caught(l.search('x', { filter: { meta: { revision: 'B' } } }))).message).toMatch(/Known: \(none: no library has a metadata block\)/);
    const hits: LibrarianHit[] = (await l.search('calibration interval gauges', { all: true })).hits; for (const h of hits) expect(h).not.toHaveProperty('meta');
  });
});

describe('the filter reaches the semantic legs too (neural and sgrep), before the cut', () => {
  const server = new FakeEmbeddingServer(); let scratch: string;
  beforeEach(async () => { await server.start(); scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-metasem-'))); });
  afterEach(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
  const twin = (docs: string): void => { writeText(path.join(docs, 'fire-b.md'), FIRE.replace('assembly point B', 'assembly point C')); writeText(path.join(docs, 'fire.md.meta.json'), JSON.stringify({ revision: 'A', doc_id: 'FD-1' })); writeText(path.join(docs, 'fire-b.md.meta.json'), JSON.stringify({ revision: 'B', doc_id: 'FD-2' })); };
  it('neural: a paraphrase only the vectors find is found among the documents that match, and a document that does not match is never returned', async () => {
    const fx = makeFx(scratch, server.baseUrl); twin(fx.docs); const cfg = { ...fx.cfg(), metadata: {} } as ReturnType<typeof fx.cfg>; const l = createLibrarian({ config: cfg, env: fx.env, cwd: fx.home });
    await l.refresh('handbook'); await embedIndex(cfg.corpora[0]!, cfg, fx.store, fx.env, { sleep: async () => undefined });
    const all = await l.search(PARAPHRASE, { k: 6 }); expect(all.hits.map((h) => h.rel).sort()).toEqual(['fire-b.md', 'fire.md']); expect(all.hits.every((h) => h.via.join() === 'semantic')).toBe(true);
    const b = await l.search(PARAPHRASE, { k: 6, filter: { meta: { revision: 'B' } } }); expect(b.hits.map((h) => h.rel)).toEqual(['fire-b.md']); expect(b.hits[0]).toMatchObject({ via: ['semantic'], cover: 0, meta: { doc_id: 'FD-2', revision: 'B' } }); expect(b.note).toBeUndefined();
    expect((await l.search(PARAPHRASE, { filter: { meta: { revision: 'Z' } } })).hits).toEqual([]); expect((await l.search(PARAPHRASE, { lexical: true, filter: { meta: { revision: 'B' } } })).hits).toEqual([]);   // lexical: the paraphrase has no word in common, so nothing
    expect((await l.search(LEXICAL, { filter: { meta: { revision: 'A' } } })).hits.map((h) => h.rel)).toEqual(['fire.md']);
  });
  it('sgrep: a passage sgrep proposes is dropped when its document does not match, and kept when it does (a semantic-only hit)', async () => {
    const fx = makeFx(scratch, server.baseUrl, { embedding: null, sgrep: true }); twin(fx.docs); const cfg = { ...fx.cfg(), metadata: {} } as ReturnType<typeof fx.cfg>; const l = createLibrarian({ config: cfg, env: fx.env, cwd: fx.home });
    await l.refresh('handbook'); const q = 'rota for tea breaks';   // no word of any document: only the fake sgrep, which always answers fire.md, has an opinion
    expect((await l.search(q)).hits.map((h) => h.rel)).toEqual(['fire.md']); expect((await l.search(q, { filter: { meta: { revision: 'A' } } })).hits.map((h) => h.rel)).toEqual(['fire.md']); expect((await l.search(q, { filter: { meta: { revision: 'B' } } })).hits).toEqual([]);
  });
});
