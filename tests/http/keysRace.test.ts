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

/** Start all the commands, wait until every one of them is ready, release them together, and collect what each printed. */
async function together(file: string, jobs: Array<{ op: 'add' | 'revoke'; arg?: string }>): Promise<string[]> {
  const go = path.join(scratch, `go${++n}`); const procs = jobs.map((j) => { const p = spawn(process.execPath, [child, file, go, j.op, j.arg ?? '']); let out = ''; let err = ''; p.stdout.on('data', (d: Buffer) => { out += d; }); p.stderr.on('data', (d: Buffer) => { err += d; }); return { p, done: new Promise<string>((res, rej) => p.once('exit', (c) => (c === 0 ? res(out.trim()) : rej(new Error(`exit ${c}: ${err}`))))) }; });
  for (let i = 0; i < 400 && fs.readdirSync(scratch).filter((f) => f.startsWith(path.basename(go) + '.') && f.endsWith('.ready')).length < jobs.length; i++) await new Promise((r) => setTimeout(r, 25));
  fs.writeFileSync(go, ''); return Promise.all(procs.map((x) => x.done));
}
const fresh = (): string => path.join(scratch, `k${++n}`, 'librarian-keys.json');

describe('the key file under concurrent commands', () => {
  it('25 `key add` at the same moment: every key that was printed is stored and opens its libraries; the file is 0600 and nothing is left beside it', async () => {
    const file = fresh(); const printed = await together(file, Array.from({ length: 25 }, () => ({ op: 'add' as const })));
    expect(new Set(printed).size).toBe(25); expect(listKeys(file)).toHaveLength(25);
    const store = new KeyStore(file); for (const k of printed) expect(store.check(k), k.slice(0, 14)).not.toBeNull();
    expect(fs.statSync(file).mode & 0o777).toBe(0o600); expect(fs.readdirSync(path.dirname(file))).toEqual(['librarian-keys.json']);
  }, 60000);
  it('adds and revokes at the same moment: every revoke that was reported stays revoked, every added key is stored and active', async () => {
    const file = fresh(); const seed = Array.from({ length: 12 }, () => addKey(file, { libraries: ['sales'] })); const ids = seed.map((s) => s.record.id);
    const out = await together(file, [...ids.map((id) => ({ op: 'revoke' as const, arg: id })), ...Array.from({ length: 12 }, () => ({ op: 'add' as const }))]);
    expect(out.filter((l) => l.startsWith('revoked '))).toHaveLength(12); const added = out.filter((l) => l.startsWith('nlk_'));
    const rows = listKeys(file); expect(rows).toHaveLength(24); for (const id of ids) expect(rows.find((r) => r.id === id)!.status, id).toBe('revoked');
    const store = new KeyStore(file); for (const k of added) expect(store.check(k)).not.toBeNull(); for (const s of seed) expect(store.check(s.key)).toBeNull();
    expect(fs.readdirSync(path.dirname(file))).toEqual(['librarian-keys.json']);
  }, 60000);
  it('a lock left behind by a command that died (older than a few seconds) is taken over, and the lock is removed when the command ends or fails', () => {
    const file = fresh(); fs.mkdirSync(path.dirname(file), { recursive: true }); const lock = `${file}.lock`; fs.writeFileSync(lock, '99999\n'); const old = new Date(Date.now() - 20_000); fs.utimesSync(lock, old, old);
    expect(addKey(file, { libraries: ['sales'] }).key).toMatch(/^nlk_/); expect(fs.existsSync(lock)).toBe(false);   // (removed when the command ended)
    let inside = false; withKeyLock(file, () => { inside = fs.existsSync(lock); }); expect(inside).toBe(true); expect(fs.existsSync(lock)).toBe(false);
    expect(() => withKeyLock(file, () => { throw new Error('boom'); })).toThrow('boom'); expect(fs.existsSync(lock)).toBe(false);   // (removed when the command fails, too)
  });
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
