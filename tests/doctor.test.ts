// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `nexus-librarian doctor` and the recorded semantic outcome: sgrep absent / ok / too slow / failing / switched off for the library.
// The sgrep binary is a fake shell script; the timeout is shortened with LIBRARIAN_SGREP_TIMEOUT_MS.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { loadConfig } from '../src/config.js';
import { degradedSentence, doctorExitCode, doctorReport, formatDoctor, PROBE_QUERY } from '../src/doctor.js';
import { openLibrary } from '../src/library.js';
import { resetCaches } from '../src/store.js';
import { resetSemanticHealth, semanticHealth, sgrepSearch, sgrepTimeoutMs } from '../src/sgrep.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let scratch: string; let cliFile: string;
const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const FIRE = '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.\n';
const LOTO = '# Lockout tagout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.\n';
const script = (name: string, body: string): string => { const p = path.join(scratch, name); fs.writeFileSync(p, `#!/bin/sh\n${body}\n`); fs.chmodSync(p, 0o755); return p; };

let home: string; let docs: string; let env: NodeJS.ProcessEnv; let n = 0;
const setup = (semantic?: boolean): void => {
  home = fs.mkdtempSync(path.join(scratch, 'home-')); docs = path.join(home, 'handbook');
  w(path.join(docs, 'fire.md'), FIRE); w(path.join(docs, 'loto.md'), LOTO);
  w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), corpora: [{ id: 'handbook', paths: [docs], ...(semantic === false ? { semantic: false } : {}) }] }));
};
const cfgOf = () => loadConfig(env, home, null);

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-doctor-'));
  cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
beforeEach(() => { resetSemanticHealth(); resetCaches(); n++; setup(); env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep') } as NodeJS.ProcessEnv; });

describe('sgrep absent', () => {
  it('reports "not installed", marks the library degraded and exits 1', () => {
    const r = doctorReport(cfgOf(), { env, cwd: home });
    expect(r.sgrep.binary).toBeNull(); expect(r.ok).toBe(false); expect(doctorExitCode(r)).toBe(1);
    expect(r.corpora[0]).toMatchObject({ id: 'handbook', files: 2, semantic: true, status: 'degraded', degraded: 'absent' });
    expect(r.corpora[0]!.folders).toEqual([{ path: docs, state: 'absent', ms: 0, hits: 0 }]);
    expect(r.corpora[0]!.index).toMatchObject({ rebuilt: true, reparsed: 2, reused: 0, removed: 0 });
    const t = formatDoctor(r); expect(t).toMatch(/^sgrep: not installed/); expect(t).toMatch(/not installed \(no sgrep found\): results use word matching only/); expect(t).toContain('cortex tools install');
    expect(semanticHealth()[docs]).toMatchObject({ state: 'absent', binary: null, hits: 0 });
  });
});

describe('sgrep answering', () => {
  it('ok: records state, time and rows; the second call reuses the index; exit 0', () => {
    env.SGREP = script('sgrep-ok', `echo '[{"path":"fire.md","start":1,"end":3,"scores":{"semantic":0.9}},{"path":"loto.md","start":1,"end":3,"scores":{"semantic":0.8}}]'`);
    const r = doctorReport(cfgOf(), { env, cwd: home });
    expect(r.ok).toBe(true); expect(doctorExitCode(r)).toBe(0); expect(r.sgrep.binary).toBe(env.SGREP);
    expect(r.corpora[0]).toMatchObject({ status: 'ok', semantic: true }); expect(r.corpora[0]!.degraded).toBeUndefined();
    expect(r.corpora[0]!.folders[0]).toMatchObject({ path: docs, state: 'ok', hits: 2 });
    expect(semanticHealth()[docs]).toMatchObject({ state: 'ok', hits: 2, binary: env.SGREP }); expect(Date.parse(semanticHealth()[docs]!.at)).toBeGreaterThan(0);
    expect(formatDoctor(r)).toMatch(/semantic ok\s+\d+ ms\s+2 hits/);
    const again = doctorReport(cfgOf(), { env, cwd: home }); expect(again.corpora[0]!.index).toMatchObject({ rebuilt: false, reparsed: 0, reused: 2 });
    expect(formatDoctor(again)).toMatch(/index reused \(2 files unchanged\)/);
  });
  it('output that is not a result list counts as an error, an empty list as ok with 0 hits', () => {
    env.SGREP = script('sgrep-junk', 'echo "sorry, not json"');
    expect(doctorReport(cfgOf(), { env, cwd: home }).corpora[0]).toMatchObject({ status: 'degraded', degraded: 'error' });
    env.SGREP = script('sgrep-empty', 'echo "[]"');
    expect(doctorReport(cfgOf(), { env, cwd: home }).corpora[0]!.folders[0]).toMatchObject({ state: 'ok', hits: 0 });
  });
});

describe('sgrep too slow or failing', () => {
  it('timeout: killed at LIBRARIAN_SGREP_TIMEOUT_MS, reported as a timeout with the plain sentence, exit 1', () => {
    env.SGREP = script('sgrep-slow', 'exec sleep 5'); env.LIBRARIAN_SGREP_TIMEOUT_MS = '300';
    expect(sgrepTimeoutMs(env)).toBe(300);
    const t0 = Date.now(); const r = doctorReport(cfgOf(), { env, cwd: home }); expect(Date.now() - t0).toBeLessThan(4000);
    expect(r.corpora[0]).toMatchObject({ status: 'degraded', degraded: 'timeout' }); expect(doctorExitCode(r)).toBe(1);
    expect(r.corpora[0]!.folders[0]!.ms).toBeGreaterThanOrEqual(250); expect(r.sgrep.timeoutMs).toBe(300);
    const t = formatDoctor(r); expect(t).toContain('semantic search is not answering in time for this library (300 ms limit): results use word matching only.'); expect(t).toContain('cortex tools install'); expect(t).toContain('"semantic": false');
    expect(degradedSentence('timeout', 8000)).toContain('(8 s limit)');
  });
  it('error: a non-zero exit is an error, not a timeout', () => {
    env.SGREP = script('sgrep-bad', 'exit 3');
    const r = doctorReport(cfgOf(), { env, cwd: home });
    expect(r.corpora[0]).toMatchObject({ status: 'degraded', degraded: 'error' }); expect(doctorExitCode(r)).toBe(1);
    expect(formatDoctor(r)).toMatch(/semantic search failed for this library \(sgrep returned an error\)/);
  });
  it('the timeout variable: default 8000, junk and non-positive values fall back to it', () => {
    expect(sgrepTimeoutMs({})).toBe(8000); expect(sgrepTimeoutMs({ LIBRARIAN_SGREP_TIMEOUT_MS: 'abc' })).toBe(8000); expect(sgrepTimeoutMs({ LIBRARIAN_SGREP_TIMEOUT_MS: '0' })).toBe(8000); expect(sgrepTimeoutMs({ LIBRARIAN_SGREP_TIMEOUT_MS: '1500' })).toBe(1500);
  });
});

describe('semantic: false', () => {
  it('says so, runs no probe and exits 0', () => {
    setup(false); env = { ...env, HOME: home, SGREP: script('sgrep-never', `echo called >> ${path.join(scratch, 'never-called')}; echo '[]'`) } as NodeJS.ProcessEnv;
    const r = doctorReport(cfgOf(), { env, cwd: home });
    expect(r.corpora[0]).toMatchObject({ semantic: false, status: 'off', folders: [] }); expect(r.ok).toBe(true); expect(doctorExitCode(r)).toBe(0);
    expect(formatDoctor(r)).toContain('semantic search off for this library'); expect(Object.keys(semanticHealth())).toEqual([]); expect(fs.existsSync(path.join(scratch, 'never-called'))).toBe(false);
  });
});

describe('recorded outcome', () => {
  it('a normal search records the leg per folder, and the hits keep their shape (plus cover)', () => {
    env.SGREP = script('sgrep-ok2', `echo '[{"path":"fire.md","start":1,"end":3,"scores":{"semantic":0.9}}]'`);
    const lib = openLibrary(cfgOf(), env); const hits = lib.search('where do employees gather when the alarm sounds', { cwd: home });
    expect(hits.length).toBeGreaterThan(0); expect(Object.keys(hits[0]!).sort()).toEqual(['corpus', 'cover', 'end', 'file', 'heading', 'n', 'rel', 'score', 'start', 'text', 'via']);   // + cover (0.1.1: the share of the question's words the passage covers)
    expect(semanticHealth()[docs]).toMatchObject({ state: 'ok' });
    const lex = lib.search('alarm', { lexical: true, cwd: home }); expect(lex.length).toBeGreaterThan(0);
  });
  it('keeps at most 50 folders, dropping the oldest, and resetSemanticHealth clears it', () => {
    for (let i = 0; i < 60; i++) sgrepSearch('q', `/nowhere/${n}/${i}`, 5, path.join(scratch, 'c'), env);
    const keys = Object.keys(semanticHealth()); expect(keys.length).toBe(50); expect(keys).not.toContain(`/nowhere/${n}/0`); expect(keys).toContain(`/nowhere/${n}/59`);
    const copy = semanticHealth(); copy[`/nowhere/${n}/59`]!.state = 'ok'; expect(semanticHealth()[`/nowhere/${n}/59`]!.state).toBe('absent');   // a copy
    resetSemanticHealth(); expect(semanticHealth()).toEqual({});
  });
});

describe('the command line', () => {
  const run = (args: string[], e: NodeJS.ProcessEnv = env) => spawnSync(process.execPath, [cliFile, ...args], { cwd: home, env: e, encoding: 'utf8', timeout: 20000 });
  it('exit 1 + JSON when degraded, exit 0 when ok or off, exit 3 for an unknown corpus, usage names doctor', () => {
    const bad = run(['doctor', '--json']); expect(bad.status).toBe(1); const j = JSON.parse(bad.stdout); expect(j).toMatchObject({ ok: false, probe: PROBE_QUERY }); expect(j.corpora[0]).toMatchObject({ id: 'handbook', status: 'degraded', degraded: 'absent' });
    const human = run(['doctor']); expect(human.status).toBe(1); expect(human.stdout).toMatch(/^sgrep: not installed/);
    const ok = run(['doctor', '--corpus', 'handbook'], { ...env, SGREP: script('sgrep-cli-ok', `echo '[]'`) } as NodeJS.ProcessEnv); expect(ok.status).toBe(0); expect(ok.stdout).toMatch(/semantic ok/);
    expect(run(['doctor', '--all', '--json'], { ...env, SGREP: script('sgrep-cli-ok2', `echo '[]'`) } as NodeJS.ProcessEnv).status).toBe(0);
    const unknown = run(['doctor', '--corpus', 'nope']); expect(unknown.status).toBe(3); expect(unknown.stderr).toMatch(/No corpus "nope"/);
    expect(run(['bogus']).stderr).toMatch(/nexus-librarian doctor/);
    setup(false); const off = run(['doctor'], { ...env, HOME: home } as NodeJS.ProcessEnv); expect(off.status).toBe(0); expect(off.stdout).toContain('semantic search off for this library');
  });
});
