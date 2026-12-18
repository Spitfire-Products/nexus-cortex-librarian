// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** THE INDEX LOCK. Two processes that index the SAME library at once (two `nexus-librarian index` runs, a `refresh` while a scheduled `index` runs, two `refresh()` calls of a server) race on the files of its store folder: `index.json`, `pdfcopy.json`, `meta.json`,
 *  `meta.src.json`, `vectors.*`, the extraction cache and the copies. One ADVISORY lock per library closes that: `<store>/<library>/.lock`, taken by the entry points that write the index (`index`, `refresh`, `add`; `refreshCorpus`, `addCorpus` and the `index` verb) and by nothing that only reads.
 *
 *  THE PROTOCOL.
 *   1. The lock is a file created with the `wx` flag (it fails when it exists) holding `{ pid, started, token }`; its modification time is the HEARTBEAT: the holder touches it every 10 s while it works.
 *   2. A lock is STALE when its owner's pid is gone, or its heartbeat is older than 120 s, or it names this very process but not a lock this process holds (a leftover of an earlier process with the same pid), or it is not even valid JSON 5 s after it was made.
 *   3. A second indexer WAITS (polling, never blocking the event loop) up to `LIBRARIAN_LOCK_WAIT_SEC` seconds (default 120); a stale lock is taken over at once: one process at a time, through a short-lived `<lock>.takeover` guard that re-checks staleness before it removes the lock.
 *   4. If the lock is still held when the wait ends, the indexer fails with `library "<id>" is being indexed by pid N (started T)` (exit code 3 on the command line, a `failed` error through the API, an error result of the MCP tool) and has changed nothing.
 *   5. The lock is released in `finally`, on SIGINT and SIGTERM (the signal is then re-raised if nobody else listens for it) and when the process exits; a lock left by `kill -9` is stale by rule 2.
 *   6. A search, `ask`, `documents`, `doctor`, `status` and `list` never take the lock and never wait for it: a library can be searched while it is being indexed (they read the files of the last complete index; every file is written whole and renamed into place).
 *   7. If the lock file cannot be created for any other reason (a read-only store, no permission) the work runs WITHOUT it: a call that worked before never starts failing because of the lock.
 *  The lock is per store folder, so two libraries are indexed side by side, and it is advisory: code that calls the lower-level functions (`extractCorpus`, `metaCorpus`, `pdfCopyCorpus`, `embedIndex`) directly takes no lock. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { indexPath } from './store.js';

export const LOCK_FILE = '.lock';
/** A heartbeat older than this means the holder is not working any more (whatever its pid says). */
export const STALE_MS = 120_000;
/** How often the holder touches the lock file. */
export const HEARTBEAT_MS = 10_000;
/** `LIBRARIAN_LOCK_WAIT_SEC` default: how long a second indexer waits for the first. */
export const DEFAULT_LOCK_WAIT_SEC = 120;
export const lockPath = (storeDir: string, corpusId: string): string => path.join(path.dirname(indexPath(storeDir, corpusId)), LOCK_FILE);

/** What a lock file holds. */
export interface LockInfo { pid: number; /** ISO time the holder took the lock */ started: string; token: string }
/** The wait is over and another process still holds the lock. The message is the one the command line prints (exit code 3). */
export class LibraryBusyError extends Error {
  readonly code = 'busy' as const;
  constructor(readonly corpus: string, readonly holder: Partial<LockInfo> | undefined, readonly waitedSec: number) {
    super(`library "${corpus}" is being indexed by pid ${holder?.pid ?? 'unknown'} (started ${holder?.started ?? 'unknown'}); waited ${Math.round(waitedSec * 10) / 10} s (LIBRARIAN_LOCK_WAIT_SEC sets the wait). Run it again when that has finished.`);
    this.name = 'LibraryBusyError';
  }
}
/** `LIBRARIAN_LOCK_WAIT_SEC`: seconds (a fraction is fine; 0 = do not wait); anything else is the default. */
export function lockWaitSec(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['LIBRARIAN_LOCK_WAIT_SEC']; if (raw === undefined || raw.trim() === '') return DEFAULT_LOCK_WAIT_SEC;
  const n = Number(raw); return Number.isFinite(n) && n >= 0 ? n : DEFAULT_LOCK_WAIT_SEC;
}

export interface LockOptions {
  env?: NodeJS.ProcessEnv;
  /** seconds to wait for a lock another process holds (default: `LIBRARIAN_LOCK_WAIT_SEC`, else 120) */ waitSec?: number;
  /** called once, when the lock is held by another process and the wait begins */ onWait?: (holder: Partial<LockInfo> | undefined, waitSec: number) => void;
  /** tests: the stale age (default 120 000 ms), the heartbeat interval (10 000 ms) and the polling interval (200 ms) */ staleMs?: number; heartbeatMs?: number; pollMs?: number;
}
export interface HeldLock { file: string; token: string; release(): void }

interface Read { info?: LockInfo; mtimeMs: number }
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const held = new Map<string, HeldLock & { timer: NodeJS.Timeout }>();   // by token: the locks THIS process holds

function readLock(file: string): Read | null {
  let st: fs.Stats; try { st = fs.statSync(file); } catch { return null; }
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LockInfo>; if (j && typeof j.pid === 'number' && typeof j.started === 'string' && typeof j.token === 'string') return { info: { pid: j.pid, started: j.started, token: j.token }, mtimeMs: st.mtimeMs }; } catch { /* being written, or not ours */ }
  return { mtimeMs: st.mtimeMs };
}
function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }   // (ESRCH = gone; EPERM = alive, another user's)
}
function isStale(r: Read, now: number, staleMs: number): boolean {
  if (!r.info) return now - r.mtimeMs > 5000;   // (a lock file that is just being written is empty for a moment; an old one that is not valid is garbage)
  if (r.info.pid === process.pid && !held.has(r.info.token)) return true;
  if (!pidAlive(r.info.pid)) return true;
  return now - r.mtimeMs > staleMs;
}
/** Remove a stale lock, one process at a time: whoever holds the short-lived guard looks again and only then removes it. Returns true when this call held the guard (the caller tries to take the lock again at once). */
function takeOver(file: string, staleMs: number): boolean {
  const guard = file + '.takeover'; let fd: number;
  try { fd = fs.openSync(guard, 'wx', 0o600); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') { try { if (Date.now() - fs.statSync(guard).mtimeMs > 15_000) fs.unlinkSync(guard); } catch { /* gone */ } } return false; }
  try { const r = readLock(file); if (r && isStale(r, Date.now(), staleMs)) { try { fs.unlinkSync(file); } catch { /* gone */ } } return true; }
  finally { try { fs.closeSync(fd); } catch { /* ignore */ } try { fs.unlinkSync(guard); } catch { /* ignore */ } }
}

function releaseSync(h: HeldLock & { timer: NodeJS.Timeout }): void {
  clearInterval(h.timer); held.delete(h.token);
  try { const cur = readLock(h.file); if (cur?.info?.token === h.token) fs.unlinkSync(h.file); } catch { /* gone */ }   // (never remove a lock another process took over)
  if (!held.size) uninstall();
}
const onSignal = (sig: NodeJS.Signals): void => { for (const h of [...held.values()]) releaseSync(h); uninstall(); if (process.listenerCount(sig) === 0) process.kill(process.pid, sig); };
const onInt = (): void => onSignal('SIGINT'); const onTerm = (): void => onSignal('SIGTERM'); const onExit = (): void => { for (const h of [...held.values()]) releaseSync(h); };
let installed = false;
function install(): void { if (installed) return; installed = true; process.on('SIGINT', onInt); process.on('SIGTERM', onTerm); process.on('exit', onExit); }
function uninstall(): void { if (!installed) return; installed = false; process.removeListener('SIGINT', onInt); process.removeListener('SIGTERM', onTerm); process.removeListener('exit', onExit); }

/** Take the lock of a library, waiting for another process that holds it (see the protocol above). Returns the held lock, or null when no lock file can be made here (the work then runs unlocked). Throws `LibraryBusyError` when the wait ends and the lock is still held. */
export async function acquireLibraryLock(storeDir: string, corpusId: string, o: LockOptions = {}): Promise<HeldLock | null> {
  const file = lockPath(storeDir, corpusId); const waitSec = o.waitSec ?? lockWaitSec(o.env ?? process.env); const staleMs = o.staleMs ?? STALE_MS; const poll = o.pollMs ?? 200;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { return null; }
  const t0 = Date.now(); const deadline = t0 + waitSec * 1000; let told = false;
  for (;;) {
    const token = randomBytes(8).toString('hex'); const info: LockInfo = { pid: process.pid, started: new Date().toISOString(), token };
    try { const fd = fs.openSync(file, 'wx', 0o600); try { fs.writeFileSync(fd, JSON.stringify(info)); } finally { fs.closeSync(fd); } }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') return null; const r = readLock(file); if (r) {
      if (isStale(r, Date.now(), staleMs)) { if (!takeOver(file, staleMs)) await sleep(Math.min(poll, 25)); continue; }
      if (Date.now() >= deadline) throw new LibraryBusyError(corpusId, r.info, (Date.now() - t0) / 1000);
      if (!told) { told = true; o.onWait?.(r.info, waitSec); }
      await sleep(Math.max(1, Math.min(poll, deadline - Date.now()))); } continue; }
    const timer = setInterval(() => { try { const t = new Date(); fs.utimesSync(file, t, t); } catch { /* the lock is gone: nothing to keep alive */ } }, o.heartbeatMs ?? HEARTBEAT_MS); timer.unref();
    const h: HeldLock & { timer: NodeJS.Timeout } = { file, token, timer, release: () => releaseSync(h) }; held.set(token, h); install(); return h;
  }
}

/** Run `fn` holding the lock of the library; the lock is released when it ends, whatever way it ends. */
export async function withLibraryLock<T>(storeDir: string, corpusId: string, fn: () => Promise<T> | T, o: LockOptions = {}): Promise<T> {
  const h = await acquireLibraryLock(storeDir, corpusId, o);
  try { return await fn(); } finally { h?.release(); }
}
