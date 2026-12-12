// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.1.2 field fixes: --json is ONE object in ask and search; the built-in docs join --all, notSearched and the "also matches" line; one NOTHING TO INDEX phrase; a config file reached by two paths is listed once.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { configFiles, loadConfig } from '../src/config.js';
import { doctorReport, formatDoctor } from '../src/doctor.js';
import { describePlan, openLibrary, planSearch, resolveScope } from '../src/library.js';
import { addCorpus, describeScope, formatScope, formatSetupSummary, setCorpusScope } from '../src/setup.js';
import { resetCaches } from '../src/store.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let scratch: string; let cliFile: string; let home: string; let env: NodeJS.ProcessEnv; let elsewhere: string; let manuals: string; let builtin: string;
const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const Q = 'how do I add a hook?';

beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-012-')));
  cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
beforeEach(async () => {
  resetCaches();
  home = fs.mkdtempSync(path.join(scratch, 'home-'));
  manuals = path.join(home, 'work', 'manuals'); elsewhere = path.join(home, 'elsewhere'); builtin = path.join(home, 'builtin-docs');
  w(path.join(manuals, 'press.md'), '# Press manual\n\n## Adding a die\nTo add a die to the press, lower the ram and add the clamp bolts.\n\n## Crane hook\nThe overhead crane hook must be inspected before every lift. Do not add load beyond the rated capacity of the hook.\n');
  w(path.join(builtin, 'hooks.md'), '# Hooks\n\n## Adding a hook\nTo add a hook, put the hook command under the hooks key of settings.json and name the event the hook listens to.\n'); w(path.join(builtin, 'MANIFEST.json'), '{}');
  fs.mkdirSync(elsewhere, { recursive: true }); w(path.join(home, '.cortex', 'corpora.json'), '{}\n');
  env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  await addCorpus({ path: manuals, env, builtinDir: null, cwd: home });
});
const cfg = (cwd: string) => loadConfig(env, cwd, builtin);
const run = (args: string[], cwd = elsewhere) => spawnSync(process.execPath, [cliFile, ...args], { cwd, env, encoding: 'utf8', timeout: 30000 });

describe('row 24: --json is one JSON object in ask and in search', () => {
  it('search --json: { hits, searched, notSearched } (was a bare array)', () => {
    const r = run(['search', 'crane hook inspected', '--all', '--json', '-k', '1']); expect(r.status).toBe(0); const j = JSON.parse(r.stdout);
    expect(Array.isArray(j)).toBe(false); expect(j.hits).toHaveLength(1); expect(j.hits[0]).toMatchObject({ corpus: 'manuals', rel: 'press.md' }); expect(j.searched).toEqual(['manuals']); expect(j.notSearched).toEqual([]);
    const away = JSON.parse(run(['search', 'crane hook inspected', '--json']).stdout); expect(away.hits).toEqual([]); expect(away.searched).toEqual([]); expect(away.notSearched.map((x: { id: string }) => x.id)).toEqual(['manuals']);
    expect(JSON.parse(run(['search', 'crane hook', '--corpus', 'manuals', '-k', '1', '--json']).stdout).searched).toEqual(['manuals']);
  });
  it('ask --json: answer, sources, hits, searched, notSearched on one object', () => {
    const j = JSON.parse(run(['ask', 'crane hook inspected', '--all', '--json']).stdout);
    expect(j.answer.text).toMatch(/crane hook/); expect(j.sources).toEqual(j.answer.sources); expect(j.sources[0]).toMatchObject({ n: 1, rel: 'press.md' }); expect(j.hits.length).toBeGreaterThan(0); expect(j.searched).toEqual(['manuals']); expect(j.notSearched).toEqual([]);
  });
});

describe('rows 22, 25, 41: the built-in docs are part of --all, of notSearched and of the better-match line', () => {
  it('resolveScope: --all returns every registered library, the built-in docs included; the default scope is unchanged', () => {
    const c = cfg(manuals);
    expect(resolveScope(c, elsewhere, true).corpora.map((x) => x.id)).toEqual(['manuals', 'cortex-docs']);
    expect(resolveScope(c, manuals).corpora.map((x) => x.id)).toEqual(['manuals']); expect(resolveScope(c, elsewhere)).toMatchObject({ reason: 'builtin' });
  });
  it('--all search reaches the built-in docs ("how do I add a hook?" finds hooks.md)', () => {
    const lib = openLibrary(cfg(elsewhere), env); const hits = lib.search(Q, { cwd: elsewhere, all: true, k: 6 });
    expect(hits.some((h) => h.corpus === 'cortex-docs' && h.rel === 'hooks.md')).toBe(true); expect(lib.search(Q, { cwd: manuals, k: 6 }).every((h) => h.corpus === 'manuals')).toBe(true);
  });
  it('notSearched lists the built-in library, marked built-in, when a user library is in scope', () => {
    const plan = planSearch(cfg(manuals), { cwd: manuals }); expect(plan.searched.map((x) => x.id)).toEqual(['manuals']); expect(plan.notSearched).toMatchObject([{ id: 'cortex-docs', builtin: true }]);
    const cli = describePlan(plan, 'cli').join('\n'); expect(cli).toMatch(/Not searched from here \(out of scope\): cortex-docs \(built-in\)\. Include them with --all/); expect(cli).not.toMatch(/scope <id> --everywhere/);
    expect(describePlan(plan, 'tool').join('\n')).toMatch(/cortex-docs \(built-in\)\. Pass all: true.*corpus: "cortex-docs"/s);
    expect(planSearch(cfg(manuals), { cwd: manuals, all: true }).notSearched).toEqual([]);
    expect(describePlan(planSearch(cfg(elsewhere), { cwd: elsewhere }), 'cli').join('\n')).toMatch(/Searched: cortex-docs\.\nNot searched from here \(out of scope\): manuals\..*scope <id> --everywhere/s);
  });
  it('the better-match line names the out-of-scope built-in docs even when the searched manual matches the same words', () => {
    const lib = openLibrary(cfg(manuals), env); const r = lib.search(Q, { cwd: manuals }); const plan = lib.plan({ cwd: manuals }); const b = lib.better(Q, r, plan);
    expect(b).toMatchObject({ corpus: 'cortex-docs', rel: 'hooks.md', also: true }); expect(describePlan(plan, 'cli', b).join('\n')).toMatch(/built-in nexus-cortex docs also match this question \(hooks\.md\): ask them with --corpus cortex-docs/);
    expect(describePlan(plan, 'tool', b).join('\n')).toMatch(/ask again with corpus: "cortex-docs"/);
  });
  it('no false alarm: a question about the user\'s own manual does not name the built-in docs; naming a library silences the line', () => {
    const lib = openLibrary(cfg(manuals), env); const q = 'what must be done before every crane lift'; const plan = lib.plan({ cwd: manuals });
    expect(lib.better(q, lib.search(q, { cwd: manuals }), plan)).toBeNull();
    const named = lib.plan({ corpus: 'manuals' }); expect(lib.better(Q, lib.search(Q, { corpus: 'manuals' }), named)).toBeNull();
  });
  it('scope: names the built-in docs among the libraries not searched from here', async () => {
    const d = describeScope(manuals, { env, builtinDir: builtin }); expect(d.message).toMatch(/Not searched from here: cortex-docs \(built-in\) \(out of scope: --all, --corpus <id>\)/); expect(formatScope(d)).toContain('cortex-docs');
  });
});

describe('row 36: one phrase for the nothing-indexable outcome', () => {
  it('dry run and real add both say NOTHING TO INDEX and exit 3', () => {
    const d = path.join(home, 'office'); w(path.join(d, 'a.docx'), 'x');
    const dry = run(['add', d, '--dry-run']); expect(dry.status).toBe(3); expect(dry.stdout).toContain('NOTHING TO INDEX');
    const real = run(['add', d]); expect(real.status).toBe(3); expect(real.stderr).toContain('NOTHING TO INDEX'); expect(real.stderr).toMatch(/no empty library was registered/);
  });
  it('a forced empty add still prints the line in the summary', async () => { const d = path.join(home, 'office2'); w(path.join(d, 'a.docx'), 'x'); expect(formatSetupSummary(await addCorpus({ path: d, force: true, env, builtinDir: null, cwd: home }))).toContain('NOTHING TO INDEX'); });
});

describe('row 37: a config file reached by two paths is listed once', () => {
  it('configFiles / doctor "config read" / scope "registry" dedupe by real path', async () => {
    // cwd = home: <home>/.cortex/corpora.json is both the user file and the project file
    expect(configFiles(env, home)).toEqual([path.join(home, '.cortex', 'corpora.json')]);
    expect(configFiles({ ...env, LIBRARIAN_CONFIG: path.join(home, '.cortex', 'corpora.json') } as NodeJS.ProcessEnv, home)).toHaveLength(1);
    const text = formatDoctor(doctorReport(loadConfig(env, home, null), { env, cwd: home })); const line = text.split('\n').find((l) => l.startsWith('config read:'))!; expect(line.split(',').length).toBe(1);
    const r = await setCorpusScope('manuals', true, { env, builtinDir: null, cwd: home }); expect(r.registry).toHaveLength(1);
    // a symlinked project folder resolves to the same file; a different file stays listed; missing files do not throw
    const link = path.join(scratch, `link-${path.basename(home)}`); fs.symlinkSync(home, link);
    expect(configFiles(env, link)).toHaveLength(1);
    const other = path.join(home, 'other.json'); expect(configFiles({ ...env, LIBRARIAN_CONFIG: other } as NodeJS.ProcessEnv, home)).toEqual([path.join(home, '.cortex', 'corpora.json'), other]);
    expect(configFiles({ ...env, HOME: path.join(home, 'nowhere') } as NodeJS.ProcessEnv, elsewhere)).toHaveLength(2);
  });
});
