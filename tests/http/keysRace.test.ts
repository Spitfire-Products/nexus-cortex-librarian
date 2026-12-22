// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The key file under real concurrency: `key add` and `key revoke` read it, change it and write it back inside a lock, so commands that start at the same moment never lose a key that was printed and never undo a revoke that was reported.
// The commands here are real child processes (one node process each), released together by a file they all wait for.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { addKey, KeyStore, listKeys, revokeKey, withKeyLock } from '../../src/http/keys.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let child: string; let n = 0;
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-keyrace-'))); child = path.join(scratch, 'child.mjs');
  await esbuild.build({ stdin: { contents: `import fs from 'node:fs'; import { addKey, revokeKey, withKeyLock } from ${JSON.stringify(path.join(pkg, 'src/http/keys.ts'))};
    const [file, go, op, arg] = process.argv.slice(2); const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    if (op !== 'hold') { fs.writeFileSync(go + '.' + process.pid + '.ready', ''); while (!fs.existsSync(go)) sleep(1); }
    try { if (op === 'hold') { withKeyLock(file, () => { fs.writeFileSync(go, ''); sleep(Number(arg)); }); console.log('held'); } else if (op === 'add') console.log(addKey(file, { libraries: ['sales'] }).key); else console.log(revokeKey(file, arg) ? 'revoked ' + arg : 'none'); } catch (e) { console.error(e.message); process.exit(1); }`, resolveDir: pkg, loader: 'ts' }, outfile: child, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
}, 60000);
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

/** The sentence of a command that could not get the lock within its wait: it changed nothing, so the test runs it again (on a loaded machine one of two dozen commands can wait that long). */
const BUSY = 'The key file is locked by another nexus-librarian command';
/** Start all the commands, wait until every one of them is ready, release them together, and collect what each printed; `said` holds every attempt of every command, for the message of a failed check. */
async function together(file: string, jobs: Array<{ op: 'add' | 'revoke'; arg?: string }>): Promise<{ out: string[]; said: string }> {
  const go = path.join(scratch, `go${++n}`); const said: string[] = [];
  const run = (j: { op: 'add' | 'revoke'; arg?: string }, i: number, attempt = 1): Promise<string> => {
    const p = spawn(process.execPath, [child, file, go, j.op, j.arg ?? '']); let out = ''; let err = ''; p.stdout.on('data', (d: Buffer) => { out += d; }); p.stderr.on('data', (d: Buffer) => { err += d; });
    return new Promise<string>((res, rej) => p.once('close', (c) => {
      said.push(`command ${i} (${j.op}${j.arg ? ' ' + j.arg : ''}), attempt ${attempt}: exit ${c}; printed ${JSON.stringify(j.op === 'add' ? out.trim().slice(0, 14) : out.trim())}; stderr ${JSON.stringify(err.trim())}`);
      if (c === 0) res(out.trim()); else if (err.includes(BUSY) && attempt < 5) res(run(j, i, attempt + 1)); else rej(new Error(`what each command said:\n${said.join('\n')}`));
    }));
  };
  const done = jobs.map((j, i) => run(j, i));
  for (let i = 0; i < 400 && fs.readdirSync(scratch).filter((f) => f.startsWith(path.basename(go) + '.') && f.endsWith('.ready')).length < jobs.length; i++) await new Promise((r) => setTimeout(r, 25));
  fs.writeFileSync(go, ''); const out = await Promise.all(done); return { out, said: `what each command said:\n${said.join('\n')}` };
}
const fresh = (): string => path.join(scratch, `k${++n}`, 'librarian-keys.json');
/** Make a file look `seconds` old. */
const aged = (file: string, seconds: number): void => { const t = new Date(Date.now() - seconds * 1000); fs.utimesSync(file, t, t); };
/** The number of a process that has ended. */
const goneProcess = (): Promise<number> => new Promise((resolve) => { const p = spawn(process.execPath, ['-e', '']); p.once('close', () => resolve(p.pid!)); });

describe('the key file under concurrent commands', () => {
  it('25 `key add` at the same moment: every key that was printed is stored and opens its libraries; the file is 0600 and nothing is left beside it', async () => {
    const file = fresh(); const { out: printed, said } = await together(file, Array.from({ length: 25 }, () => ({ op: 'add' as const })));
    expect(new Set(printed).size, said).toBe(25); expect(listKeys(file), said).toHaveLength(25);
    const store = new KeyStore(file); for (const k of printed) expect(store.check(k), `${k.slice(0, 14)}\n${said}`).not.toBeNull();
    expect(fs.statSync(file).mode & 0o777).toBe(0o600); expect(fs.readdirSync(path.dirname(file)), said).toEqual(['librarian-keys.json']);
  }, 240000);
  it('adds and revokes at the same moment: every revoke that was reported stays revoked, every added key is stored and active', async () => {
    const file = fresh(); const seed = Array.from({ length: 12 }, () => addKey(file, { libraries: ['sales'] })); const ids = seed.map((s) => s.record.id);
    const { out, said } = await together(file, [...ids.map((id) => ({ op: 'revoke' as const, arg: id })), ...Array.from({ length: 12 }, () => ({ op: 'add' as const }))]);
    expect(out.filter((l) => l.startsWith('revoked ')), said).toHaveLength(12); const added = out.filter((l) => l.startsWith('nlk_')); expect(added, said).toHaveLength(12);
    const rows = listKeys(file); expect(rows, said).toHaveLength(24); for (const id of ids) expect(rows.find((r) => r.id === id)!.status, `${id}\n${said}`).toBe('revoked');
    const store = new KeyStore(file); for (const k of added) expect(store.check(k), said).not.toBeNull(); for (const s of seed) expect(store.check(s.key), said).toBeNull();
    expect(fs.readdirSync(path.dirname(file)), said).toEqual(['librarian-keys.json']);
  }, 240000);
  it('a lock left behind by a command that died (its process is gone, and it is older than a few seconds) is taken over, and the lock is removed when the command ends or fails', async () => {
    const file = fresh(); fs.mkdirSync(path.dirname(file), { recursive: true }); const lock = `${file}.lock`; fs.writeFileSync(lock, `${await goneProcess()}\n`); aged(lock, 20);
    expect(addKey(file, { libraries: ['sales'] }).key).toMatch(/^nlk_/); expect(fs.existsSync(lock)).toBe(false);   // (removed when the command ended)
    let inside = false; withKeyLock(file, () => { inside = fs.existsSync(lock); }); expect(inside).toBe(true); expect(fs.existsSync(lock)).toBe(false);
    expect(() => withKeyLock(file, () => { throw new Error('boom'); })).toThrow('boom'); expect(fs.existsSync(lock)).toBe(false);   // (removed when the command fails, too)
  });
  it('the old lock of a command that is still RUNNING is not taken over, however old its time says it is: the add waits until the holder has finished', async () => {
    const file = fresh(); fs.mkdirSync(path.dirname(file), { recursive: true }); const go = path.join(scratch, `hold${++n}`);
    const holder = spawn(process.execPath, [child, file, go, 'hold', '1500']); const done = new Promise<void>((r) => holder.once('close', () => r()));
    for (let i = 0; i < 400 && !fs.existsSync(go); i++) await new Promise((r) => setTimeout(r, 10));
    aged(`${file}.lock`, 3600); const t0 = Date.now(); const made = addKey(file, { libraries: ['sales'] });
    expect(Date.now() - t0).toBeGreaterThan(700); expect(made.key).toMatch(/^nlk_/); await done; expect(listKeys(file)).toHaveLength(1); expect(fs.readdirSync(path.dirname(file))).toEqual(['librarian-keys.json']);
  }, 30000);
  it('a lock that names no process is taken over only after a minute: before that the command waits its time and refuses, changing nothing', () => {
    for (const text of ['', `${process.pid}\n`]) {   // (no number at all; and this process's own number, which cannot be asked about)
      const file = fresh(); fs.mkdirSync(path.dirname(file), { recursive: true }); const lock = `${file}.lock`; fs.writeFileSync(lock, text); aged(lock, 61);
      expect(addKey(file, { libraries: ['sales'] }).key).toMatch(/^nlk_/); expect(fs.existsSync(lock)).toBe(false);
    }
    const file = fresh(); fs.mkdirSync(path.dirname(file), { recursive: true }); const lock = `${file}.lock`; fs.writeFileSync(lock, ''); aged(lock, 30);
    expect(() => addKey(file, { libraries: ['sales'] })).toThrow('try again in a moment'); expect(fs.existsSync(lock)).toBe(true); expect(fs.existsSync(file)).toBe(false);
  }, 30000);
  it('a command removes only its own lock: a lock another command has made in its place stays', () => {
    const file = fresh(); const lock = `${file}.lock`;
    withKeyLock(file, () => { expect(fs.readFileSync(lock, 'utf8').startsWith(`${process.pid}\n`)).toBe(true); fs.writeFileSync(lock, `${process.pid}\nsomebody-else\n`); });
    expect(fs.readFileSync(lock, 'utf8')).toBe(`${process.pid}\nsomebody-else\n`);
  });
  it('commands that all find the same left lock take it over one at a time: nothing is lost', async () => {
    const file = fresh(); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.lock`, `${await goneProcess()}\n`); aged(`${file}.lock`, 20);
    const { out, said } = await together(file, Array.from({ length: 12 }, () => ({ op: 'add' as const })));
    expect(listKeys(file), said).toHaveLength(12); const store = new KeyStore(file); for (const k of out) expect(store.check(k), said).not.toBeNull(); expect(fs.readdirSync(path.dirname(file)), said).toEqual(['librarian-keys.json']);
  }, 240000);
  it('a lock that another command holds is waited for, not broken: the add runs after the holder has finished', async () => {
    const file = fresh(); fs.mkdirSync(path.dirname(file), { recursive: true }); const go = path.join(scratch, `hold${++n}`);
    const holder = spawn(process.execPath, [child, file, go, 'hold', '700']); const done = new Promise<void>((r) => holder.once('exit', () => r()));
    for (let i = 0; i < 200 && !fs.existsSync(go); i++) await new Promise((r) => setTimeout(r, 10));
    expect(fs.existsSync(`${file}.lock`)).toBe(true); const t0 = Date.now(); const made = addKey(file, { libraries: ['sales'] }); const waited = Date.now() - t0;
    expect(waited).toBeGreaterThan(200); expect(made.key).toMatch(/^nlk_/); expect(fs.existsSync(`${file}.lock`)).toBe(false); await done; expect(listKeys(file)).toHaveLength(1);
  });
  it('the lock is released after a revoke, and a revoke of an unknown id changes nothing', () => {
    const file = fresh(); const a = addKey(file, { libraries: ['sales'] }); const before = fs.readFileSync(file, 'utf8'); expect(revokeKey(file, 'ffffffffff')).toBe(false); expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(revokeKey(file, a.record.id)).toBe(true); expect(revokeKey(file, a.record.id)).toBe(true); expect(fs.existsSync(`${file}.lock`)).toBe(false); expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });
});
