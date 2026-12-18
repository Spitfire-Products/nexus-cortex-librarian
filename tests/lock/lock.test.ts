// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE INDEX LOCK (src/lock.ts): one advisory lock per library store folder, so two processes that index the same library do not race on its files. The protocol (a `wx` file with pid, start time and token; a heartbeat in its mtime; stale = owner gone, or heartbeat older
// than 120 s; a second indexer waits up to LIBRARIAN_LOCK_WAIT_SEC then fails with `library "<id>" is being indexed by pid N (started T)`; released in `finally`, on SIGINT / SIGTERM and at exit; reads never take it) tested alone, through `refreshCorpus` / the facade / the MCP error,
// and through the bundled CLI with two real processes. Every process, folder and name here is made for the test and removed by it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { acquireLibraryLock, createLibrarian, DEFAULT_LOCK_WAIT_SEC, LibraryBusyError, LibrarianError, lockPath, lockWaitSec, withLibraryLock } from '../../src/index.js';
import { metaPerf } from '../../src/metaPhase.js';
import { addCorpus, refreshCorpus, SetupError } from '../../src/setup.js';
import { resetCaches } from '../../src/store.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { makePdfWorld, marked, type DocSpec, type PdfWorld } from '../pdfcopy/world.js';
import { makeMetaWorld, type MetaWorld } from '../meta/metaWorld.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dirs: string[] = []; const children: ChildProcess[] = []; const worlds: Array<{ cleanup(): void }> = [];
const tmpDir = (): string => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-lock-'))); dirs.push(d); return d; };
beforeEach(() => { resetCaches(); resetSofficeVersions(); });
afterEach(() => { for (const c of children.splice(0)) { try { c.kill('SIGKILL'); } catch { /* gone */ } } for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); for (const w of worlds.splice(0)) w.cleanup(); });
const pdfWorld = (...a: Parameters<typeof makePdfWorld>): PdfWorld => { const w = makePdfWorld(...a); worlds.push(w); return w; };

/** A process that stays alive for a minute: its pid is a live lock holder. */
const livePid = (): number => { const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }); children.push(c); return c.pid!; };
/** The pid of a process that has ended. */
const deadPid = (): number => spawnSync(process.execPath, ['-e', '0']).pid!;
const writeLock = (store: string, id: string, o: { pid: number; ageMs?: number; token?: string; raw?: string }): string => {
  const f = lockPath(store, id); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, o.raw ?? JSON.stringify({ pid: o.pid, started: '2026-01-02T03:04:05.000Z', token: o.token ?? 'holder-token' }));
  if (o.ageMs) { const t = new Date(Date.now() - o.ageMs); fs.utimesSync(f, t, t); } return f;
};
const holder = (f: string): { pid: number; started: string; token: string } => JSON.parse(fs.readFileSync(f, 'utf8'));

describe('the lock alone', () => {
  it('is <store>/<library>/.lock holding pid, start time and token; the heartbeat keeps its mtime fresh; release removes it (twice is fine) and never removes another process\'s lock', async () => {
    const store = tmpDir(); const h = (await acquireLibraryLock(store, 'lib1', { heartbeatMs: 40 }))!; const f = lockPath(store, 'lib1'); expect(f).toBe(path.join(store, 'lib1', '.lock')); expect(h.file).toBe(f);
    const j = holder(f); expect(j.pid).toBe(process.pid); expect(new Date(j.started).getTime()).toBeGreaterThan(Date.now() - 5000); expect(j.token).toMatch(/^[0-9a-f]{16}$/); expect(fs.statSync(f).mode & 0o777).toBe(0o600);
    const old = new Date(Date.now() - 60_000); fs.utimesSync(f, old, old); await new Promise((r) => setTimeout(r, 200)); expect(Date.now() - fs.statSync(f).mtimeMs).toBeLessThan(3000);   // (the heartbeat touched it)
    h.release(); expect(fs.existsSync(f)).toBe(false); h.release();
    const h2 = (await acquireLibraryLock(store, 'lib1'))!; fs.writeFileSync(f, JSON.stringify({ pid: process.pid, started: 'x', token: 'someone-else' })); h2.release(); expect(fs.existsSync(f)).toBe(true);   // (taken over meanwhile: not ours to remove)
  });
  it('withLibraryLock releases when the work succeeds and when it throws; two libraries do not wait for each other', async () => {
    const store = tmpDir(); expect(await withLibraryLock(store, 'a', async () => { expect(fs.existsSync(lockPath(store, 'a'))).toBe(true); expect(await withLibraryLock(store, 'b', () => 7)).toBe(7); return 5; })).toBe(5); expect(fs.existsSync(lockPath(store, 'a'))).toBe(false);
    await expect(withLibraryLock(store, 'a', () => { throw new Error('boom'); })).rejects.toThrow('boom'); expect(fs.existsSync(lockPath(store, 'a'))).toBe(false);
  });
  it('a lock whose owner is gone (a dead pid) is taken over at once', async () => {
    const store = tmpDir(); const f = writeLock(store, 'lib1', { pid: deadPid() }); const t0 = Date.now(); const h = (await acquireLibraryLock(store, 'lib1', { waitSec: 5 }))!; expect(Date.now() - t0).toBeLessThan(1500); expect(holder(f).pid).toBe(process.pid); h.release();
    expect(fs.existsSync(f + '.takeover')).toBe(false);
  });
  it('a lock whose heartbeat is older than 120 s is stale even though its pid is alive', async () => {
    const store = tmpDir(); const pid = livePid(); const f = writeLock(store, 'lib1', { pid, ageMs: 200_000 }); const h = (await acquireLibraryLock(store, 'lib1', { waitSec: 5 }))!; expect(holder(f).pid).toBe(process.pid); h.release();
    const fresh = writeLock(store, 'lib2', { pid, ageMs: 100_000 }); await expect(acquireLibraryLock(store, 'lib2', { waitSec: 0.2, pollMs: 50 })).rejects.toBeInstanceOf(LibraryBusyError); expect(holder(fresh).pid).toBe(pid);   // (100 s: still a heartbeat)
  });
  it('a lock that is not valid JSON is waited for while it is new, and taken over once it is old; a lock that names this process but is not one it holds is a leftover', async () => {
    const store = tmpDir(); writeLock(store, 'new', { pid: 0, raw: '{"pid":' }); await expect(acquireLibraryLock(store, 'new', { waitSec: 0.2, pollMs: 50 })).rejects.toBeInstanceOf(LibraryBusyError);
    const f = writeLock(store, 'old', { pid: 0, raw: 'garbage', ageMs: 30_000 }); (await acquireLibraryLock(store, 'old', { waitSec: 3 }))!.release(); expect(fs.existsSync(f)).toBe(false);
    const own = writeLock(store, 'own', { pid: process.pid, token: ['left', 'by', 'an', 'earlier', 'process'].join('-') }); const t0 = Date.now(); const h = (await acquireLibraryLock(store, 'own', { waitSec: 3 }))!; expect(Date.now() - t0).toBeLessThan(1500); expect(holder(own).token).not.toBe('left-by-an-earlier-process'); h.release();
  });
  it('a lock held by a live process makes the second indexer WAIT, then fail with the message; nothing of the holder is changed; the wait is told once', async () => {
    const store = tmpDir(); const pid = livePid(); const f = writeLock(store, 'lib1', { pid }); let told = 0; let seen: unknown;
    const t0 = Date.now(); const e = await acquireLibraryLock(store, 'lib1', { waitSec: 0.5, pollMs: 50, onWait: (hld) => { told++; seen = hld; } }).catch((x: unknown) => x) as LibraryBusyError;
    expect(e).toBeInstanceOf(LibraryBusyError); expect(Date.now() - t0).toBeGreaterThanOrEqual(450); expect(Date.now() - t0).toBeLessThan(3000); expect(e.message).toContain(`library "lib1" is being indexed by pid ${pid} (started 2026-01-02T03:04:05.000Z)`); expect(e.code).toBe('busy'); expect(e.corpus).toBe('lib1');
    expect(told).toBe(1); expect(seen).toMatchObject({ pid }); expect(holder(f)).toMatchObject({ pid, token: 'holder-token' });
    expect(Math.abs((await acquireLibraryLock(store, 'lib1', { waitSec: 0, pollMs: 10 }).catch((x: unknown) => x) as LibraryBusyError).waitedSec)).toBeLessThan(0.5);   // (0 = do not wait)
  });
  it('a lock that is released while the second indexer waits is then taken', async () => {
    const store = tmpDir(); const pid = livePid(); const f = writeLock(store, 'lib1', { pid }); setTimeout(() => fs.unlinkSync(f), 250);
    const t0 = Date.now(); const h = (await acquireLibraryLock(store, 'lib1', { waitSec: 10, pollMs: 40 }))!; expect(Date.now() - t0).toBeGreaterThanOrEqual(200); expect(Date.now() - t0).toBeLessThan(3000); expect(holder(f).pid).toBe(process.pid); h.release();
  });
  it('in one process two callers take turns: never two inside at once, and every one gets in', async () => {
    const store = tmpDir(); let inside = 0; let max = 0; const order: number[] = [];
    await Promise.all([1, 2, 3, 4, 5].map((n) => withLibraryLock(store, 'lib1', async () => { inside++; max = Math.max(max, inside); order.push(n); await new Promise((r) => setTimeout(r, 40)); inside--; }, { waitSec: 30, pollMs: 15 })));
    expect(max).toBe(1); expect(order.sort()).toEqual([1, 2, 3, 4, 5]); expect(fs.existsSync(lockPath(store, 'lib1'))).toBe(false);
  });
  it('five callers that find the same stale lock: one takes it over, never two at once', async () => {
    const store = tmpDir(); writeLock(store, 'lib1', { pid: deadPid() }); let inside = 0; let max = 0; let done = 0;
    await Promise.all([1, 2, 3, 4, 5].map(() => withLibraryLock(store, 'lib1', async () => { inside++; max = Math.max(max, inside); await new Promise((r) => setTimeout(r, 30)); inside--; done++; }, { waitSec: 30, pollMs: 15 })));
    expect(max).toBe(1); expect(done).toBe(5); expect(fs.existsSync(lockPath(store, 'lib1'))).toBe(false); expect(fs.existsSync(lockPath(store, 'lib1') + '.takeover')).toBe(false);
  });
  it('a store folder that cannot take a lock file is not a failure: the work runs without the lock', async () => {
    const d = tmpDir(); const blocker = path.join(d, 'a-file'); fs.writeFileSync(blocker, 'x'); expect(await acquireLibraryLock(path.join(blocker, 'store'), 'lib1')).toBeNull(); expect(await withLibraryLock(path.join(blocker, 'store'), 'lib1', () => 'ran')).toBe('ran');
  });
  it('LIBRARIAN_LOCK_WAIT_SEC: seconds, a fraction is fine, 0 = do not wait, anything else is the default (120)', () => {
    expect(DEFAULT_LOCK_WAIT_SEC).toBe(120); expect(lockWaitSec({})).toBe(120); for (const [v, want] of [['5', 5], ['0.5', 0.5], ['0', 0], [' 7 ', 7], ['', 120], ['abc', 120], ['-3', 120], ['Infinity', 120]] as Array<[string, number]>) expect(lockWaitSec({ LIBRARIAN_LOCK_WAIT_SEC: v }), v).toBe(want);
  });
});

describe('through refresh, add and the facade', () => {
  const docs = (n: number): Record<string, DocSpec> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`D${i}.docx`, { paras: Array.from({ length: 4 }, (_x, k) => marked(`lk${i}`, k, 1)) } as DocSpec]));
  it('two refreshes of the same library at once take turns: the second finds everything cached (extraction, metadata and converter call counts)', async () => {
    const w = pdfWorld({ docs: docs(3), fake: { perPage: 4, delayMs: 300 } }); const cfg = { ...w.cfg, metadata: {} }; const before = metaPerf.sourceReads;
    const [a, b] = await Promise.all([refreshCorpus('policies', { env: w.env, config: cfg }), refreshCorpus('policies', { env: w.env, config: cfg })]);
    const processed = [a, b].map((r) => r[0]!.extraction?.processed ?? 0).sort(); expect(processed).toEqual([0, 3]);   // one run read the three files, the other had nothing to read
    expect(metaPerf.sourceReads - before).toBe(3); expect([a, b].map((r) => r[0]!.metadata!.opened).sort()).toEqual([0, 3]); expect(w.fake.calls().length).toBe(1); expect(w.fake.files()).toBe(3);   // (one converter process, three files: not six)
    expect([a, b].map((r) => r[0]!.pdfCopy!.converted).sort()).toEqual([0, 3]); expect(fs.existsSync(lockPath(w.store, 'policies'))).toBe(false);
  });
  it('the facade: two refresh() calls at once give the same; a library with a stale lock (dead pid) is refreshed', async () => {
    const w = pdfWorld({ docs: docs(2), fake: { perPage: 4, delayMs: 200 } }); const l = createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp }); const [a, b] = await Promise.all([l.refresh('policies'), l.refresh('policies')]);
    expect([a.extracted, b.extracted].sort()).toEqual([0, 2]); expect(w.fake.calls().length).toBe(1);
    writeLock(w.store, 'policies', { pid: deadPid() }); expect((await l.refresh('policies')).files).toBeGreaterThan(0); expect(fs.existsSync(lockPath(w.store, 'policies'))).toBe(false);
  });
  it('a library another live process is indexing: refreshCorpus is a `busy` SetupError after the wait; the facade says `failed` with the message; refresh of every library names it in the row; nothing was changed', async () => {
    const w = pdfWorld({ docs: docs(1) }); const pid = livePid(); const f = writeLock(w.store, 'policies', { pid }); const env = { ...w.env, LIBRARIAN_LOCK_WAIT_SEC: '0.3' } as NodeJS.ProcessEnv; const msg = `library "policies" is being indexed by pid ${pid} (started 2026-01-02T03:04:05.000Z)`;
    const e = await refreshCorpus('policies', { env, config: w.cfg }).catch((x: unknown) => x) as SetupError; expect(e).toBeInstanceOf(SetupError); expect(e.code).toBe('busy'); expect(e.message).toContain(msg);
    const fe = await createLibrarian({ config: w.cfg, env, cwd: w.tmp }).refresh('policies').catch((x: unknown) => x) as LibrarianError; expect(fe).toBeInstanceOf(LibrarianError); expect(fe.code).toBe('failed'); expect(fe.message).toContain(msg);
    const all = await refreshCorpus(undefined, { env, config: w.cfg }); expect(all[0]!.error).toContain(msg); expect(holder(f)).toMatchObject({ pid, token: 'holder-token' }); expect(fs.existsSync(path.join(w.store, 'policies', 'index.json'))).toBe(false);
  });
  it('addCorpus waits for the same lock and says busy; it does not remove the index folder of the process that holds it', async () => {
    const m = makeMetaWorld(); worlds.push(m); const target = path.join(m.tmp, 'docs', 'fresh'); fs.mkdirSync(target, { recursive: true }); fs.writeFileSync(path.join(target, 'a.md'), '# A\n\nA note long enough to be indexed by the add.\n');
    const pid = livePid(); const f = writeLock(m.store, 'fresh', { pid }); const env = { ...m.env, HOME: m.home, LIBRARIAN_LOCK_WAIT_SEC: '0.3' } as NodeJS.ProcessEnv;
    const e = await addCorpus({ path: target, id: 'fresh', env, config: { corpora: [], storeDir: m.store, builtin: false }, cwd: m.tmp }).catch((x: unknown) => x) as SetupError; expect(e.code).toBe('busy'); expect(e.message).toContain(`library "fresh" is being indexed by pid ${pid}`); expect(fs.existsSync(f)).toBe(true);
    expect(fs.existsSync(path.join(m.home, '.cortex', 'corpora.json'))).toBe(false);
  });
  it('a refresh that fails (the folder is gone) still releases the lock', async () => {
    const w = pdfWorld({ docs: docs(1) }); fs.rmSync(w.dir, { recursive: true, force: true }); await expect(refreshCorpus('policies', { env: w.env, config: w.cfg })).rejects.toThrow(/no longer exists/); expect(fs.existsSync(lockPath(w.store, 'policies'))).toBe(false);
  });
  it('SEARCH DURING AN INDEX RUN works: search, answer, documents, doctor and list neither take the lock nor wait for it', async () => {
    const m = makeMetaWorld({ metadata: {} }); worlds.push(m); const l = createLibrarian({ config: m.cfg, env: m.env, cwd: m.tmp }); await l.refresh('sops');
    const pid = livePid(); const f = writeLock(m.store, 'sops', { pid }); const before = fs.statSync(f).mtimeMs; const env = { ...m.env, LIBRARIAN_LOCK_WAIT_SEC: '60' } as NodeJS.ProcessEnv; const r = createLibrarian({ config: m.cfg, env, cwd: m.tmp }); const t0 = Date.now();
    expect((await r.search('torque wrench wheel bolts', { corpus: 'sops' })).hits.length).toBeGreaterThan(0); expect((await r.answer('torque wrench wheel bolts', { corpus: 'sops' })).answer.text.length).toBeGreaterThan(0); expect((await r.documents('sops')).length).toBe(7); expect((await r.doctor('sops')).corpora.length).toBe(1); expect((await r.list()).length).toBe(3);
    expect(Date.now() - t0).toBeLessThan(20_000); expect(holder(f)).toMatchObject({ pid, token: 'holder-token' }); expect(fs.statSync(f).mtimeMs).toBe(before);   // (a 60 s wait that was taken would not have ended)
  });
  it('a search while a real refresh is running (the converter is slow) returns what the last complete index had', async () => {
    const w = pdfWorld({ docs: docs(2), fake: { perPage: 4, delayMs: 700 } }); const l = createLibrarian({ config: w.cfg, env: w.env, cwd: w.tmp }); const run = l.refresh('policies');
    await new Promise((r) => setTimeout(r, 150)); expect(fs.existsSync(lockPath(w.store, 'policies'))).toBe(true); const t0 = Date.now(); const s = await l.search('torque', { corpus: 'policies', lexical: true }); expect(Date.now() - t0).toBeLessThan(1500); expect(Array.isArray(s.hits)).toBe(true);
    await run; expect(fs.existsSync(lockPath(w.store, 'policies'))).toBe(false); expect((await l.search('Marker zqlk0' + '0x', { corpus: 'policies', lexical: true })).hits.length).toBeGreaterThan(0);
  });
});

describe('with real processes: the command line, signals and a killed holder', () => {
  const bundle = async (entry: string, out: string): Promise<void> => { await esbuild.build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } }); };
  const runAsync = (cli: string, args: string[], env: NodeJS.ProcessEnv, cwd: string): Promise<{ code: number | null; out: string; err: string }> => new Promise((resolve) => { const c = spawn(process.execPath, [cli, ...args], { cwd, env }); children.push(c); let out = ''; let err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => resolve({ code, out, err })); });
  it('two `nexus-librarian index` processes on one library: the second waits, then finds everything done (one converter run, "0 made now"); a third with the lock held by a live process exits 3 with the message', async () => {
    const w = pdfWorld({ docs: Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`D${i}.docx`, { paras: Array.from({ length: 4 }, (_x, k) => marked(`cl${i}`, k, 1)) } as DocSpec])), fake: { perPage: 4, delayMs: 1500 }, extra: { extensions: ['.md', '.docx'] } });
    const d = tmpDir(); const cli = path.join(d, 'cli.mjs'); await bundle(path.join(pkg, 'src/cli.ts'), cli); fs.mkdirSync(path.join(w.home, '.cortex'), { recursive: true });
    fs.writeFileSync(path.join(w.home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: w.store, pdfCopy: { soffice: w.fake.bin }, corpora: [w.corpus] })); const env = { ...w.env, LIBRARIAN_LOCK_WAIT_SEC: '60' } as NodeJS.ProcessEnv;
    const first = runAsync(cli, ['index', 'policies'], env, w.dir); await new Promise((r) => setTimeout(r, 400)); const second = runAsync(cli, ['index', 'policies'], env, w.dir); const [a, b] = await Promise.all([first, second]);
    expect([a.code, b.code]).toEqual([0, 0]); expect(a.out).toMatch(/extracted 3 of 3 document files \(0 unchanged/); expect(b.out).toMatch(/extracted 0 of 3 document files \(3 unchanged/); expect(b.err).toMatch(/library "policies" is being indexed by pid \d+ \(started \d{4}-\d\d-\d\dT[\d:.]+Z\); waiting up to 60 s/);
    expect(b.out).toMatch(/pdf copies: 3 of 3 Word files rendered \(0 made now, 3 unchanged/); expect(w.fake.calls().length).toBe(1); expect(fs.existsSync(lockPath(w.store, 'policies'))).toBe(false);
    const pid = livePid(); const f = writeLock(w.store, 'policies', { pid }); const c = await runAsync(cli, ['index', 'policies'], { ...w.env, LIBRARIAN_LOCK_WAIT_SEC: '0.4' } as NodeJS.ProcessEnv, w.dir);
    expect(c.code).toBe(3); expect(c.err).toContain(`nexus-librarian: library "policies" is being indexed by pid ${pid} (started 2026-01-02T03:04:05.000Z)`); expect(c.out).toBe(''); expect(holder(f)).toMatchObject({ pid, token: 'holder-token' });
    const rf = await runAsync(cli, ['refresh', 'policies'], { ...w.env, LIBRARIAN_LOCK_WAIT_SEC: '0.4' } as NodeJS.ProcessEnv, w.dir); expect(rf.code).toBe(3); expect(rf.err + rf.out).toContain(`library "policies" is being indexed by pid ${pid}`);
    const s = await runAsync(cli, ['search', 'torque calibration', '--corpus', 'policies'], { ...w.env, LIBRARIAN_LOCK_WAIT_SEC: '60' } as NodeJS.ProcessEnv, w.dir); expect(s.code).toBe(0);   // (a search with the lock held: no wait)
  }, 120000);
  it('SIGTERM and SIGINT release the lock and end the process by the signal; a holder killed with SIGKILL leaves a lock that the next indexer takes over', async () => {
    const d = tmpDir(); const entry = path.join(d, 'hold.ts'); fs.writeFileSync(entry, `import { acquireLibraryLock } from ${JSON.stringify(path.join(pkg, 'src/lock.ts'))};\nconst h = await acquireLibraryLock(process.argv[2]!, 'lib1', { waitSec: 0 });\nconsole.log(h ? 'locked' : 'unlocked');\nsetInterval(() => {}, 1000);\n`);
    const hold = path.join(d, 'hold.mjs'); await bundle(entry, hold); const store = path.join(d, 'store'); const f = lockPath(store, 'lib1');
    const start = async (): Promise<ChildProcess> => { const c = spawn(process.execPath, [hold, store]); children.push(c); await new Promise<void>((res, rej) => { c.stdout!.on('data', (x) => { if (String(x).includes('locked')) res(); }); c.on('exit', () => rej(new Error('exited early'))); }); return c; };
    const ended = (c: ChildProcess): Promise<{ code: number | null; signal: NodeJS.Signals | null }> => new Promise((res) => c.on('exit', (code, signal) => res({ code, signal })));
    for (const sig of ['SIGTERM', 'SIGINT'] as const) { const c = await start(); expect(holder(f).pid).toBe(c.pid); const e = ended(c); c.kill(sig); const r = await e; expect(r.signal, sig).toBe(sig); expect(fs.existsSync(f), sig).toBe(false); }
    const k = await start(); const pidK = k.pid!; const ek = ended(k); k.kill('SIGKILL'); await ek; expect(holder(f).pid).toBe(pidK);   // (nobody released it)
    const t0 = Date.now(); const h = (await acquireLibraryLock(store, 'lib1', { waitSec: 5 }))!; expect(Date.now() - t0).toBeLessThan(2000); expect(holder(f).pid).toBe(process.pid); h.release();
  }, 60000);
});
