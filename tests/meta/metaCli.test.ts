// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The command line of the metadata feature, through the BUNDLED CLI (as installed): the one summary line of `index`, `documents` (text, --json, --csv, --meta, --sort, --corpus), `search --meta`, `doctor`, and the help, which mentions metadata only
// when a block is configured. Without a block every one of these outputs is what it was before (the byte-identical proof is tests/embedding/embedding.dark.test.ts; here are the new verbs and flags on a library that has none).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import type { DocumentInfo, MetadataConfig } from '../../src/index.js';
import { makeMetaWorld, type MetaWorld } from './metaWorld.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let cliFile: string; const worlds: MetaWorld[] = [];
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-metacli-'))); cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); });
const BLOCK: MetadataConfig = { fields: { doc_id: { pattern: '[A-Z]{2,5}-\\d{2,6}' } } };
const world = (metadata?: MetadataConfig): MetaWorld => { const w = makeMetaWorld(metadata ? { metadata } : {}); w.writeRegistry(); worlds.push(w); return w; };
const run = (w: MetaWorld, args: string[]): { status: number | null; out: string; err: string } => { const r = spawnSync(process.execPath, [cliFile, ...args], { cwd: w.tmp, env: w.env, encoding: 'utf8', timeout: 60000 }); return { status: r.status, out: r.stdout, err: r.stderr }; };
const json = <T,>(s: string): T => JSON.parse(s) as T;

describe('index prints the summary line only when a block applies', () => {
  it('"<id>: metadata read for N of M documents (P with placeholders, Q without a block)" after the chunks line, on every run; nothing for a library without a block', () => {
    const w = world(BLOCK); const a = run(w, ['index', 'sops']); expect(a.status).toBe(0);
    expect(a.out).toMatch(/^sops: \d+ chunks \(/m); expect(a.out).toContain('sops: metadata read for 6 of 7 documents (1 with placeholders, 1 without a block)'); expect(a.out.split('\n').filter((l) => /metadata read for/.test(l))).toHaveLength(1);
    const b = run(w, ['index', 'sops']); expect(b.out).toContain('sops: metadata read for 6 of 7 documents (1 with placeholders, 1 without a block)');
    const n = run(w, ['index', 'notes']); expect(n.out).toContain('notes: metadata read for 0 of 1 documents (0 with placeholders, 1 without a block)');   // the top-level block applies to every library that does not opt out
    const l = run(w, ['index', 'legal']); expect(l.out).toMatch(/^legal: \d+ chunks/m); expect(l.out).not.toMatch(/metadata/);
  });
  it('a configuration mistake is reported under the summary line', () => {
    const w = world({ sources: ['page9' as never] }); const a = run(w, ['index', 'sops']); expect(a.out).toMatch(/metadata read for \d+ of 7 documents/); expect(a.out).toContain('metadata: unknown source "page9"');
  });
  it('with no block: no metadata line, no metadata file in the store', () => {
    const w = world(); const a = run(w, ['index']); expect(a.status).toBe(0); expect(a.out).not.toMatch(/metadata/i); expect(fs.readdirSync(path.join(w.store, 'sops')).filter((f) => f.startsWith('meta'))).toEqual([]);
  });
});

describe('documents', () => {
  it('--json: one row per document with its meta; --corpus, --sort and --meta narrow it; the text form is a table', () => {
    const w = world(BLOCK); run(w, ['index', 'sops']);
    const all = json<DocumentInfo[]>(run(w, ['documents', '--corpus', 'sops', '--json']).out); expect(all).toHaveLength(7); expect(all.find((r) => r.rel === 'Torque Wrench.docx')!.meta).toMatchObject({ doc_id: 'WI-0007', revision: 'C', class: 'work instruction' });
    const f = json<DocumentInfo[]>(run(w, ['documents', '--corpus', 'sops', '--json', '--meta', 'status=effective,draft', '--meta', 'effective_date=2025-01-01..', '--sort', '-effective_date']).out); expect(f.map((r) => r.rel)).toEqual(['Welding Spec.pdf', 'Gauge Calibration.docx']);
    const t = run(w, ['documents', '--corpus', 'sops', '--meta', 'revision=B']); expect(t.status).toBe(0); expect(t.out).toMatch(/^library\s+document\s+doc_id\s+revision\s+status\s+effective_date/); expect(t.out).toMatch(/sops\s+Gauge Calibration\.docx\s+QMS-1042\s+B\s+effective\s+2025-03-04/); expect(t.out).toContain('1 document.');
    expect(run(w, ['documents', '--corpus', 'sops', '--meta', 'revision=Q']).out.trim()).toBe('No documents.');
  });
  it('--csv: a header row, one row per document, the built-in fields in a fixed order, placeholders joined by ;, quotes where the text needs them', () => {
    const w = world(BLOCK); w.write('sops/Comma, and "quote".md', '# Comma\n\nA passage about commas and quotes ZQCSV.\n'); run(w, ['index', 'sops']);
    const r = run(w, ['documents', '--corpus', 'sops', '--csv', '--sort', 'rel']); expect(r.status).toBe(0); const lines = r.out.trimEnd().split('\n');
    expect(lines[0]).toBe('corpus,rel,size,mtime,extraction,doc_id,title,class,department,revision,effective_date,revised_date,issued_date,issued_by,approved,owner,replaces,status,placeholders');
    const gauge = lines.find((l) => l.startsWith('sops,Gauge Calibration.docx,'))!.split(','); expect(gauge.slice(5, 7)).toEqual(['QMS-1042', 'Gauge Calibration']);
    expect(lines.find((l) => l.startsWith('sops,Procedure Template.docx'))!).toMatch(/,(?:[a-z_]+;)+[a-z_]+$/); expect(r.out).toContain('"Comma, and ""quote"".md"'); expect(lines).toHaveLength(9);
  });
  it('without a block it lists the files (size, change time); a bad --meta or --sort is a usage error (exit 2); an unknown --corpus is exit 3', () => {
    const w = world(); const a = run(w, ['documents', '--corpus', 'sops']); expect(a.status).toBe(0); expect(a.out).toMatch(/^library\s+document\s+size\s+changed/); expect(a.out).toContain('readme.md');
    const rows = json<DocumentInfo[]>(run(w, ['documents', '--corpus', 'sops', '--json']).out); expect(rows.every((r) => !('meta' in r))).toBe(true);
    const m = run(w, ['documents', '--corpus', 'sops', '--meta', 'revision=B']); expect(m.status).toBe(2); expect(m.err).toMatch(/unknown metadata field "revision"/); expect(m.err).toMatch(/needs a "metadata" block/);
    const w2 = world(BLOCK); expect(run(w2, ['documents', '--corpus', 'sops', '--sort', 'bogus']).status).toBe(2); expect(run(w2, ['documents', '--corpus', 'sops', '--meta', 'novalue']).err).toMatch(/needs key=value/); expect(run(w2, ['documents', '--corpus', 'nope']).status).toBe(3);
  });
});

describe('search --meta', () => {
  it('only passages of documents that match; every hit carries meta (search --json); several --meta flags are all-of, a comma is any-of, a..b is a range of dates', () => {
    const w = world(BLOCK); run(w, ['index', 'sops']);
    const r = run(w, ['search', 'calibration interval gauges', '--corpus', 'sops', '--meta', 'revision=B', '--json']); expect(r.status).toBe(0); const j = json<{ hits: Array<{ rel: string; meta?: { revision?: string; doc_id?: string; provenance: Record<string, string> } }> }>(r.out);
    expect(j.hits.map((h) => h.rel)).toEqual(['Gauge Calibration.docx']); expect(j.hits[0]!.meta).toMatchObject({ revision: 'B', doc_id: 'QMS-1042', provenance: { revision: 'header' } });
    const any = json<typeof j>(run(w, ['search', 'calibration interval gauges', '--corpus', 'sops', '--meta', 'revision=A,B', '--json']).out); expect(any.hits.map((h) => h.rel).sort()).toEqual(['Archive/Gauge Calibration Rev A.docx', 'Gauge Calibration.docx']);
    const range = json<typeof j>(run(w, ['search', 'calibration interval gauges', '--corpus', 'sops', '--meta', 'effective_date=..2024-12-31', '--json']).out); expect(range.hits.map((h) => h.rel)).toEqual(['Archive/Gauge Calibration Rev A.docx']);
    const both = json<typeof j>(run(w, ['search', 'calibration interval gauges', '--corpus', 'sops', '--meta', 'revision=A,B', '--meta', 'status=effective', '--json']).out); expect(both.hits.map((h) => h.rel)).toEqual(['Gauge Calibration.docx']);
    const plain = run(w, ['search', 'calibration interval gauges', '--corpus', 'sops']); expect(plain.out).toContain('Gauge Calibration.docx');   // the text form is the one it always was
  });
  it('a library without a block is named in the output; --meta with no block anywhere is a usage error that says what to do; an unknown field lists the known ones', () => {
    const w = world(BLOCK); run(w, ['index', 'sops']); const a = run(w, ['search', 'calibration interval gauges', '--all', '--meta', 'status=effective', '--json']); expect(json<{ note: string; hits: unknown[] }>(a.out).note).toMatch(/metadata filter cannot apply \(no metadata block\): legal\./);
    const b = run(w, ['search', 'calibration', '--meta', 'planet=mars']); expect(b.status).toBe(2); expect(b.err).toMatch(/unknown metadata field "planet"\. Known: doc_id, title, class, department, revision/);
    const w2 = world(); const c = run(w2, ['search', 'calibration', '--meta', 'status=effective']); expect(c.status).toBe(2); expect(c.err).toMatch(/Known: \(none: no library has a metadata block\)/); expect(c.err).toMatch(/needs a "metadata" block/);
  });
  it('--meta takes its value: the value is never read as a word of the question', () => {
    const w = world(BLOCK); run(w, ['index', 'sops']); const r = json<{ hits: Array<{ rel: string }> }>(run(w, ['search', 'torque', 'wrench', 'wheel', 'bolts', '--meta', 'revision=C', '--corpus', 'sops', '--json']).out); expect(r.hits.map((h) => h.rel)).toEqual(['Torque Wrench.docx']);
  });
});

describe('doctor and help', () => {
  it('doctor prints the counts of a library with a block (and --json carries them); a library without a block has no line', () => {
    const w = world(BLOCK); run(w, ['index', 'sops']); const t = run(w, ['doctor', '--all']); expect(t.out).toContain('metadata: 6 of 7 documents have a header block (1 with placeholders, 1 without a block)');
    const j = json<{ corpora: Array<{ id: string; metadata?: { documents: number; read: number; withPlaceholders: number; withoutBlock: number } }> }>(run(w, ['doctor', '--all', '--json']).out);
    expect(j.corpora.find((c) => c.id === 'sops')!.metadata).toEqual({ documents: 7, read: 6, withPlaceholders: 1, withoutBlock: 1 }); expect(j.corpora.find((c) => c.id === 'legal')).not.toHaveProperty('metadata');
  });
  it('--help lists the documents verb and its flags always (0.6.1: it was missing); the section on the metadata block only when a block is configured', () => {
    const on = run(world(BLOCK), ['--help']).out; expect(on).toContain('Document metadata (a "metadata" block is configured)'); expect(on).toContain('documents [--corpus id]'); expect(on).toContain('--meta revision=B');
    const off = run(world(), ['--help']).out; expect(off).not.toContain('Document metadata (a "metadata" block is configured)'); expect(off).toContain('documents [<id>] [--meta key=value ...] [--sort field] [--json | --csv]'); expect(off).toContain('--meta key=value'); expect(off).toContain('--per-document <n>');
  });
});
