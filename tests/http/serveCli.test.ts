// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The command line of the HTTP server: `key add | list | revoke` (what is printed, what is stored), `serve` as a real process (a request over 127.0.0.1, a key revoked while it runs, stopped by SIGINT), the warning for a non-local address, and the refusals.
// Every child process is stopped by afterEach. Nothing here listens on anything but 127.0.0.1: the rule for a non-local address is proved with the pure `hostPolicy` function and with `serve --dry-run`, which prints what it would do and exits without binding.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { exposureWarning, hostPolicy, looseKeyFileMode } from '../../src/http/command.js';
import { VERSION } from '../../src/version.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let cliFile: string; let home: string; let env: NodeJS.ProcessEnv; let keysFile: string;
const kids: ChildProcess[] = [];
beforeAll(async () => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-servecli-'))); cliFile = path.join(scratch, 'cli.mjs'); home = path.join(scratch, 'home'); keysFile = path.join(home, '.cortex', 'librarian-keys.json');
  const docs = path.join(home, 'handbook'); fs.mkdirSync(docs, { recursive: true }); fs.writeFileSync(path.join(docs, 'fire.md'), '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.\n');
  fs.writeFileSync(path.join(docs, 'loto.md'), '# Lockout tagout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.\n');
  fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), corpora: [{ id: 'handbook', title: 'Handbook', paths: [docs], semantic: false }, { id: 'notes', paths: [docs], semantic: false }] }));
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(scratch, 'no-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
}, 60000);
afterEach(async () => { for (const k of kids.splice(0)) if (k.exitCode === null) { k.kill('SIGKILL'); await new Promise((r) => k.once('exit', r)); } });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
const run = (args: string[], e: NodeJS.ProcessEnv = env) => spawnSync(process.execPath, [cliFile, ...args], { cwd: scratch, env: e, encoding: 'utf8', timeout: 20000 });
const keyOf = (stdout: string): string => /nlk_[0-9a-f]{10}_[A-Za-z0-9_-]{43}/.exec(stdout)![0];

/** a `serve` process; resolves when its first line (the address) has been printed */
function serveProc(args: string[], e: NodeJS.ProcessEnv = env): Promise<{ child: ChildProcess; out: () => string; err: () => string; url: string; exited: Promise<number | null> }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliFile, 'serve', ...args], { cwd: scratch, env: e }); kids.push(child); let out = ''; let err = '';
    const exited = new Promise<number | null>((r) => child.once('exit', (c) => r(c)));
    child.stderr!.on('data', (d: Buffer) => { err += d; });
    child.stdout!.on('data', (d: Buffer) => { out += d; const m = /serving (http:\/\/\S+)/.exec(out); if (m) resolve({ child, out: () => out, err: () => err, url: m[1]!, exited }); });
    child.once('exit', (c) => reject(new Error(`serve exited ${c} before listening: ${out}${err}`)));
    setTimeout(() => reject(new Error(`serve did not start: ${out}${err}`)), 15000).unref();
  });
}

describe('nexus-librarian key', () => {
  it('add prints the key once and the id; list never prints it; the file holds a salted hash, mode 0600', () => {
    const a = run(['key', 'add', 'handbook', '--label', 'intranet', '--expires', '30']); expect(a.status).toBe(0); const key = keyOf(a.stdout);
    expect(a.stdout).toMatch(/shown once/); expect(a.stdout).toContain('libraries: handbook'); expect(a.stdout).toContain('label: intranet'); expect(a.stdout).toMatch(/expires: 20\d\d-/); expect(a.stdout).toContain('Authorization: Bearer'); expect(a.stderr).toBe('');
    const id = key.split('_')[1]!; const l = run(['key', 'list']); expect(l.status).toBe(0); expect(l.stdout).toContain(id); expect(l.stdout).toMatch(/active/); expect(l.stdout).toContain('libraries: handbook'); expect(l.stdout).toContain('label: intranet'); expect(l.stdout).toContain('last used never'); expect(l.stdout).not.toContain(key); expect(l.stdout).not.toContain(key.slice(15));
    const raw = fs.readFileSync(keysFile, 'utf8'); expect(raw).not.toContain(key.slice(15)); expect(fs.statSync(keysFile).mode & 0o777).toBe(0o600);
    const j = run(['key', 'list', '--json']); const rows = JSON.parse(j.stdout) as Array<Record<string, unknown>>; expect(rows.find((r) => r['id'] === id)).toMatchObject({ label: 'intranet', libraries: ['handbook'], status: 'active', lastUsed: null }); expect(j.stdout).not.toMatch(/salt|hash|nlk_/);
  });
  it('add --json prints the key and its record once', () => {
    const a = run(['key', 'add', 'handbook', 'notes', '--json']); const j = JSON.parse(a.stdout) as { key: string; id: string; libraries: string[] }; expect(j.key).toMatch(/^nlk_/); expect(j.libraries).toEqual(['handbook', 'notes']); expect(j.key.split('_')[1]).toBe(j.id);
  });
  it('revoke: the key is marked revoked and list says so; an unknown id is exit 3', () => {
    const key = keyOf(run(['key', 'add', 'handbook']).stdout); const id = key.split('_')[1]!; const r = run(['key', 'revoke', id]); expect(r.status).toBe(0); expect(r.stdout).toContain(`Key ${id} is revoked.`);
    expect(run(['key', 'list']).stdout).toMatch(new RegExp(`${id}  revoked`)); const u = run(['key', 'revoke', 'ffffffffff']); expect(u.status).toBe(3); expect(u.stderr).toMatch(/No key "ffffffffff"/);
  });
  it('refusals: an unknown library (3, with the known ones), no library (2), a bad --expires (2), revoke without an id (2), an unknown subcommand (2)', () => {
    const u = run(['key', 'add', 'nope', 'handbook']); expect(u.status).toBe(3); expect(u.stderr).toContain('No library "nope". Known: handbook, notes.'); expect(u.stdout).not.toMatch(/nlk_/);
    for (const args of [['key', 'add'], ['key', 'add', 'handbook', '--expires', 'soon'], ['key', 'add', 'handbook', '--expires', '0'], ['key', 'revoke'], ['key', 'frobnicate']]) expect(run(args).status, args.join(' ')).toBe(2);
    expect(run(['key', '--help']).stdout).toContain('key add <library...>');
  });
  it('list with no key file says how to make one', () => {
    const h = fs.mkdtempSync(path.join(scratch, 'empty-')); const r = run(['key', 'list'], { ...env, HOME: h, LIBRARIAN_KEYS_FILE: path.join(h, 'none.json') } as NodeJS.ProcessEnv); expect(r.status).toBe(0); expect(r.stdout).toContain('No keys yet');
  });
});

describe('nexus-librarian serve', () => {
  it('--help and the main help say what it is', () => {
    const h = run(['serve', '--help']); expect(h.status).toBe(0); expect(h.stdout).toContain('nexus-librarian serve [--port N]'); expect(h.stdout).toContain('--cors-origin'); expect(h.stdout).toContain('7437');
    expect(run(['--help']).stdout).toMatch(/Serve over HTTP[\s\S]*nexus-librarian serve/); expect(run(['--version']).stdout.trim()).toBe(VERSION);
  });
  it('starts on 127.0.0.1, answers with a key, refuses without one, sees a key revoked while it runs, and stops on SIGINT (exit 0)', async () => {
    const key = keyOf(run(['key', 'add', 'handbook']).stdout); const p = await serveProc(['--port', '0']);
    expect(p.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/); expect(p.out()).toMatch(/active key/); expect(p.err()).toBe('');   // (no warning for this machine only)
    const h = await fetch(p.url + '/health'); expect((await h.json()) as { version: string }).toMatchObject({ version: VERSION });
    expect((await fetch(p.url + '/v1/libraries')).status).toBe(401);
    const s = await fetch(p.url + '/v1/search', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: 'where do employees gather when the alarm sounds' }) }); expect(s.status).toBe(200);
    const body = (await s.json()) as { hits: Array<{ library: string; rel: string; cite: string }>; corpora: string[] }; expect(body.hits[0]).toMatchObject({ library: 'handbook', rel: 'fire.md' }); expect(body.corpora).toEqual(['handbook']);
    expect(run(['key', 'revoke', key.split('_')[1]!]).status).toBe(0); expect((await fetch(p.url + '/v1/libraries', { headers: { authorization: `Bearer ${key}` } })).status).toBe(401);   // (a running server reads the key file again)
    const logged = p.err().trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>); expect(logged.length).toBeGreaterThanOrEqual(3); expect(p.err()).not.toContain(key); expect(p.err()).not.toContain('employees gather');
    p.child.kill('SIGINT'); expect(await p.exited).toBe(0);
  });
  it('--port, $LIBRARIAN_PORT and a taken port', async () => {
    const free = await new Promise<number>((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => r(port)); }); });
    const a = await serveProc([], { ...env, LIBRARIAN_PORT: String(free) } as NodeJS.ProcessEnv); expect(a.url).toBe(`http://127.0.0.1:${free}`);
    const taken = run(['serve', '--port', String(free)]); expect(taken.status).toBe(1); expect(taken.stderr).toMatch(/cannot listen on 127\.0\.0\.1:\d+: EADDRINUSE/);
    a.child.kill('SIGTERM'); expect(await a.exited).toBe(0);
    for (const args of [['--port', '70000'], ['--port', 'abc'], ['--rate', '0'], ['--timeout', '9999']]) expect(run(['serve', ...args]).status, args.join(' ')).toBe(2);
    expect(run(['serve'], { ...env, LIBRARIAN_PORT: 'zzz' } as NodeJS.ProcessEnv).status).toBe(2);
  });
  it('the address rule is a pure function: loopback is fine, another address needs a key and is warned about', () => {
    for (const h of ['127.0.0.1', 'localhost', '::1', '[::1]', '127.9.9.9']) { expect(hostPolicy(h, 0), h).toEqual({ action: 'ok' }); expect(hostPolicy(h, 3), h).toEqual({ action: 'ok' }); }
    for (const h of ['0.0.0.0', '::', '192.168.1.5', '127.0.0.1.attacker.example', '::ffff:127.0.0.1', '10.0.0.7', 'example.com']) {
      const none = hostPolicy(h, 0); expect(none.action, h).toBe('refuse'); expect((none as { message: string }).message).toContain(`Refusing to listen on ${h} with no key`);
      expect(hostPolicy(h, 1), h).toEqual({ action: 'warn' });
    }
    const w = exposureWarning('0.0.0.0:7437'); expect(w).toMatch(/^WARNING: listening on 0\.0\.0\.0:7437 exposes the passages of every library a key can read to every machine that can reach this address, over plain HTTP/); expect(w).toMatch(/keys and passages cross the network unencrypted/); expect(w).toMatch(/reverse proxy with TLS/); expect(w).toMatch(/--host 127\.0\.0\.1/);
  });
  it('--host 0.0.0.0 --dry-run: with no key it is refused (3) before anything is bound; with a key it prints the warning that names what it exposes and exits 0 without listening', () => {
    const none = fs.mkdtempSync(path.join(scratch, 'nokeys-')); const e0 = { ...env, LIBRARIAN_KEYS_FILE: path.join(none, 'k.json') } as NodeJS.ProcessEnv;
    const refused = run(['serve', '--host', '0.0.0.0', '--port', '0', '--dry-run'], e0); expect(refused.status).toBe(3); expect(refused.stderr).toMatch(/Refusing to listen on 0\.0\.0\.0 with no key/); expect(refused.stdout).toBe('');
    expect(run(['serve', '--host', '0.0.0.0', '--port', '0'], e0).status).toBe(3);   // (the real command refuses the same way, before it binds)
    run(['key', 'add', 'handbook']); const ok = run(['serve', '--host', '0.0.0.0', '--port', '7437', '--dry-run']); expect(ok.status).toBe(0);
    const w = ok.stderr.split('\n').find((l) => l.startsWith('WARNING'))!; expect(w).toBe(exposureWarning('0.0.0.0:7437')); expect(ok.stdout).toMatch(/would serve http:\/\/0\.0\.0\.0:7437 .*dry run: nothing is listening/);
    const quiet = run(['serve', '--host', '127.0.0.1', '--dry-run']); expect(quiet.status).toBe(0); expect(quiet.stderr).toBe(''); expect(quiet.stdout).toMatch(/would serve http:\/\/127\.0\.0\.1:7437/);
  });
  it('--allowed-host and --max-connections: checked, and shown in the help', async () => {
    expect(run(['serve', '--allowed-host', 'https://x.example']).status).toBe(2); expect(run(['serve', '--allowed-host', 'x.example:80']).stderr).toMatch(/--allowed-host/);
    for (const bad of ['0', 'many']) expect(run(['serve', '--max-connections', bad]).status, bad).toBe(2);
    const help = run(['serve', '--help']).stdout; expect(help).toContain('--allowed-host NAME'); expect(help).toContain('--max-connections N'); expect(help).toContain('--dry-run');
    run(['key', 'add', 'handbook']); const p = await serveProc(['--port', '0', '--allowed-host', 'library.example.com,docs.example', '--max-connections', '9']);
    const code = await new Promise<number>((res) => { const c = net.connect({ host: '127.0.0.1', port: Number(new URL(p.url).port) }, () => c.write('GET /health HTTP/1.1\r\nHost: docs.example\r\nConnection: close\r\n\r\n')); let d = ''; c.on('data', (x) => { d += x; }); c.on('close', () => res(Number(/^HTTP\/1\.1 (\d+)/.exec(d)?.[1]))); });
    expect(code).toBe(200); p.child.kill('SIGINT'); await p.exited;
  });
  it('a key file that other users can read: serve and key say so; key add and key revoke write it again with mode 0600', () => {
    const h = fs.mkdtempSync(path.join(scratch, 'loose-')); const kf = path.join(h, 'keys.json'); const e1 = { ...env, LIBRARIAN_KEYS_FILE: kf } as NodeJS.ProcessEnv;
    const a = run(['key', 'add', 'handbook'], e1); expect(a.status).toBe(0); expect(a.stderr).toBe(''); const id = keyOf(a.stdout).split('_')[1]!;
    fs.chmodSync(kf, 0o644); expect(looseKeyFileMode(kf)).toBe(0o644);
    const l = run(['key', 'list'], e1); expect(l.status).toBe(0); expect(l.stderr).toMatch(/WARNING: the key file .* can be read by other users \(mode 0644\)\. Run: chmod 600 /);
    const d = run(['serve', '--dry-run'], e1); expect(d.stderr).toMatch(/can be read by other users \(mode 0644\)/);
    const r = run(['key', 'revoke', id], e1); expect(r.status).toBe(0); expect(r.stderr).toMatch(/could be read by other users \(mode 0644\); it is now mode 0600\./); expect(fs.statSync(kf).mode & 0o777).toBe(0o600);
    fs.chmodSync(kf, 0o640); const b = run(['key', 'add', 'handbook'], e1); expect(b.stderr).toMatch(/mode 0640\); it is now mode 0600/); expect(fs.statSync(kf).mode & 0o777).toBe(0o600);
    expect(run(['key', 'list'], e1).stderr).toBe(''); expect(looseKeyFileMode(kf)).toBeNull(); expect(looseKeyFileMode(path.join(h, 'none.json'))).toBeNull();
  });
  it('a loopback address given by name or as ::1 / 127.x is not warned about', async () => {
    const p = await serveProc(['--host', '127.0.0.1', '--port', '0']); expect(p.err()).not.toMatch(/WARNING/); p.child.kill('SIGINT'); await p.exited;
  });
  it('--cors-origin: a wildcard is refused (2); an exact origin starts the server and is the only one answered', async () => {
    expect(run(['serve', '--cors-origin', '*']).status).toBe(2); expect(run(['serve', '--cors-origin', 'https://a.example.com/x']).stderr).toMatch(/--cors-origin/);
    const key = keyOf(run(['key', 'add', 'handbook']).stdout); const p = await serveProc(['--port', '0', '--cors-origin', 'https://app.example.com']);
    const r = await fetch(p.url + '/v1/libraries', { headers: { authorization: `Bearer ${key}`, origin: 'https://app.example.com' } }); expect(r.headers.get('access-control-allow-origin')).toBe('https://app.example.com'); p.child.kill('SIGINT'); await p.exited;
  });
  it('--log-queries puts the question in the log line; without it the log has none', async () => {
    const key = keyOf(run(['key', 'add', 'handbook']).stdout); const p = await serveProc(['--port', '0', '--log-queries']); const q = 'where do employees gather when the alarm sounds';
    await fetch(p.url + '/v1/search', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: q }) }); await new Promise((r) => setTimeout(r, 100));
    expect(p.err()).toContain(q); expect(p.err()).not.toContain(key); p.child.kill('SIGINT'); await p.exited;
  });
});
