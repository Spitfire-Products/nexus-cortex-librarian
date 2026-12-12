// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The CLI introduces itself: --version, --help (every verb with an example, exit 0), an unknown verb is an error WITH the help, and "no library" names the one command to run.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { HELP } from '../src/help.js';
import { VERSION } from '../src/version.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let scratch: string; let cliFile: string; let env: NodeJS.ProcessEnv;
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-help-'))); cliFile = path.join(scratch, 'cli.mjs');
  fs.mkdirSync(path.join(scratch, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(scratch, '.cortex', 'corpora.json'), '{ "builtin": false }\n');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  env = { HOME: scratch, PATH: process.env.PATH ?? '' } as NodeJS.ProcessEnv;
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
const run = (args: string[]) => spawnSync(process.execPath, [cliFile, ...args], { cwd: scratch, env, encoding: 'utf8', timeout: 20000 });

describe('nexus-librarian introduces itself', () => {
  it('the version constant matches package.json', () => { expect(VERSION).toBe((JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')) as { version: string }).version); });
  it('--version / -v print the version and exit 0', () => { for (const f of ['--version', '-v']) { const r = run([f]); expect(r.status).toBe(0); expect(r.stdout.trim()).toBe(VERSION); } });
  it('--help / -h / no arguments / `add --help` print the full help on stdout and exit 0', () => {
    for (const a of [['--help'], ['-h'], [], ['add', '--help']]) { const r = run(a); expect(r.status).toBe(0); expect(r.stdout).toContain('nexus-librarian add <folder>'); expect(r.stderr).toBe(''); }
  });
  it('the help names every verb with an example', () => {
    for (const verb of ['add', 'scope', 'refresh', 'remove', 'ask', 'search', 'status', 'list', 'doctor', 'index', 'eval']) expect(HELP, verb).toMatch(new RegExp(`nexus-librarian ${verb}\\b`));
    expect(HELP).toContain('--everywhere'); expect(HELP).toContain('--all'); expect(HELP).toContain('cortex librarian add');
  });
  it('an unknown verb exits 2 and prints the help on stderr', () => { const r = run(['frobnicate']); expect(r.status).toBe(2); expect(r.stderr).toMatch(/unknown command "frobnicate"/); expect(r.stderr).toContain('nexus-librarian add <folder>'); });
  it('no library: the message names the one command (both spellings) and `status` says the same', () => {
    const r = run(['list']); expect(r.status).toBe(3); expect(r.stderr).toContain('nexus-librarian add <folder>'); expect(r.stderr).toContain('cortex librarian add <folder>'); expect(r.stderr).not.toMatch(/package README/);
    expect(run(['status']).stdout).toContain('nexus-librarian add <folder>');
  });
  it('doctor prints the config files it read', () => { const r = run(['doctor']); expect(r.stdout).toMatch(/config read: .*corpora\.json/); });
});
