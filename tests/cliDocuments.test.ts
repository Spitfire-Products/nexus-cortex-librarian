// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `nexus-librarian --help` names the `documents` verb and its flags (0.6.1: it did not), `documents <id>` takes the library as a word (it was silently ignored, and every library was listed), `documents --help` has its own text, and a library given twice is usage.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { DOCUMENTS_HELP, HELP } from '../src/help.js';
import { makeMetaWorld, type MetaWorld } from './meta/metaWorld.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let w: MetaWorld; let cli: string;
beforeAll(async () => {
  w = makeMetaWorld({ metadata: { fields: { doc_id: { pattern: '[A-Z]{2,5}-\\d{2,6}' } } } }); w.writeRegistry(); cli = path.join(w.tmp, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  expect(run(['index', 'sops']).status).toBe(0);
}, 120000);
afterAll(() => w?.cleanup());
const run = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: w.tmp, env: { HOME: w.home, PATH: process.env.PATH ?? '', SGREP: path.join(w.tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' }, encoding: 'utf8', timeout: 30000 });
const rels = (out: string): string[] => (JSON.parse(out) as Array<{ corpus: string; rel: string }>).map((r) => `${r.corpus}:${r.rel}`);

describe('--help', () => {
  it('lists the documents verb and the flags --meta, --sort and --csv, with an example, for a library with no metadata block too', () => {
    for (const text of [HELP, run(['--help']).stdout, run([]).stdout]) {
      expect(text).toContain('documents [<id>] [--meta key=value ...] [--sort field] [--json | --csv]'); expect(text).toMatch(/nexus-librarian documents handbook --sort -revised_date --csv/); expect(text).toContain('--meta key=value'); expect(text).toContain('--per-document <n>');
    }
    expect(run(['--help']).status).toBe(0);
  });
});

describe('documents <id>', () => {
  it('the library as a word is the same as --corpus: only that library is listed (it was silently ignored, and every library in scope was listed)', () => {
    const a = run(['documents', 'sops', '--json']); const b = run(['documents', '--corpus', 'sops', '--json']); expect(a.status, a.stderr).toBe(0); expect(a.stdout).toBe(b.stdout);
    const all = rels(a.stdout); expect(all.length).toBe(7); expect(new Set(all.map((x) => x.split(':')[0]))).toEqual(new Set(['sops']));
    const others = rels(run(['documents', 'notes', '--json']).stdout); expect(others).toEqual(['notes:standup.md']);
    const bare = rels(run(['documents', '--all', '--json']).stdout); expect(bare.length).toBeGreaterThan(all.length);   // (without an id, --all: every library)
  });
  it('works with the other flags in any order: --meta, --sort, --csv, --json', () => {
    const r = run(['documents', '--meta', 'revision=B', 'sops', '--sort', 'rel', '--csv']); expect(r.status, r.stderr).toBe(0); const lines = r.stdout.trimEnd().split('\n'); expect(lines[0]!.startsWith('corpus,rel,size,mtime,extraction,doc_id')).toBe(true); expect(lines.length).toBe(2); expect(lines[1]!.startsWith('sops,Gauge Calibration.docx,')).toBe(true);
    expect(run(['documents', 'sops', '--sort', '-size', '--json']).status).toBe(0);
  });
  it('an unknown library is exit 3 and names the ones there are; the same id twice is fine, a second word or a different --corpus is usage (exit 2)', () => {
    const none = run(['documents', 'nosuch']); expect(none.status).toBe(3); expect(none.stderr).toMatch(/No library "nosuch"\. Known: .*sops/);
    expect(run(['documents', 'sops', '--corpus', 'sops', '--json']).status).toBe(0);
    for (const a of [['documents', 'sops', 'notes'], ['documents', 'sops', '--corpus', 'notes']]) { const r = run(a); expect(r.status, a.join(' ')).toBe(2); expect(r.stderr).toMatch(/documents takes ONE library/); expect(r.stdout).toBe(''); }
  });
  it('a value of --sort, --meta or --corpus is not read as the library', () => {
    expect(rels(run(['documents', '--sort', 'rel', '--corpus', 'sops', '--json']).stdout).length).toBe(7); const r = run(['documents', '--meta', 'status=effective', '--corpus', 'sops', '--json']); expect(r.status, r.stderr).toBe(0); expect(rels(r.stdout).length).toBeGreaterThan(0);
  });
});

describe('documents --help', () => {
  it('prints its own text on stdout with exit 0 (-h too), in any position, and it does not need a library to be set up', () => {
    for (const a of [['documents', '--help'], ['documents', '-h'], ['documents', 'sops', '--help']]) { const r = run(a); expect(r.status, a.join(' ')).toBe(0); expect(r.stdout.trimEnd()).toBe(DOCUMENTS_HELP); expect(r.stderr).toBe(''); }
    expect(DOCUMENTS_HELP).toContain('documents handbook'); expect(DOCUMENTS_HELP).toContain('the same as `documents --corpus handbook`'); for (const f of ['--meta key=value', '--sort field', '--json | --csv', '--all', 'blank_template=true|false', 'Exit codes: 0 ok · 2 usage']) expect(DOCUMENTS_HELP, f).toContain(f);
    const empty = spawnSync(process.execPath, [cli, 'documents', '--help'], { cwd: path.join(w.tmp, 'docs'), env: { HOME: path.join(w.tmp, 'nowhere'), PATH: process.env.PATH ?? '' }, encoding: 'utf8' }); expect(empty.status).toBe(0);
  });
  it('the text names no machine path and no private name', () => { expect(DOCUMENTS_HELP + HELP).not.toMatch(/\/home\/|\/Users\/|@[a-z0-9-]+\.[a-z]{2,}/i); });
});
