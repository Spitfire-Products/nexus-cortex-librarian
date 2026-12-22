// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** API keys of the HTTP server (`nexus-librarian serve`). A key names the libraries it may read; the server hands exactly that list to `createLibrarian({ allowedCorpora })`, so a library outside it does not exist for the caller (allow.ts).
 *
 *  KEY FORMAT: `nlk_<id>_<secret>`: `nlk_` marks it as one of these keys, `<id>` is 10 hex characters (public: `key list` and the access log show it), `<secret>` is 32 random bytes in base64url (43 characters).
 *  STORAGE: `<home>/.cortex/librarian-keys.json` (or `$LIBRARIAN_KEYS_FILE`), mode 0600, written whole and renamed into place. A record holds the id, label, libraries, creation time, expiry, revocation time, a random 16-byte salt and
 *  sha-256(salt + key). The key itself is shown once, by `key add`, and is never stored. The day a key was last used is kept in a SECOND file (`librarian-keys.use.json`, written by the server only), so a running server and
 *  `key add` / `key revoke` never rewrite the same file. A key is 256 bits of randomness, so a fast salted hash is enough; a slow one would only let anyone who can send requests keep the server busy.
 *  CHECKING: every failure (no key, malformed, unknown id, wrong secret, expired, revoked) takes the same path (one hash and one constant-time compare, against a stand-in record when the id is unknown) and gives the same answer. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEY_PREFIX = 'nlk_';
const KEY_RE = /^nlk_([0-9a-f]{10})_([A-Za-z0-9_-]{43})$/;
const DAY_MS = 86_400_000;

export interface KeyRecord {
  id: string; label: string; libraries: string[]; created: string; /** ISO time, or null = never */ expires: string | null; /** ISO time the key was revoked, or null */ revoked: string | null;
  /** hex, 16 random bytes */ salt: string; /** hex sha-256 of the salt followed by the key text */ hash: string;
}
interface KeyFile { version: 1; keys: KeyRecord[] }
export type KeyStatus = 'active' | 'expired' | 'revoked';
/** a record without the salt and hash, as `key list` shows it */
export interface KeyListing { id: string; label: string; libraries: string[]; created: string; lastUsed: string | null; expires: string | null; revoked: string | null; status: KeyStatus }

export function keysFilePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.LIBRARIAN_KEYS_FILE) return path.resolve(env.LIBRARIAN_KEYS_FILE);
  return path.join(env.CORTEX_HOME || env.HOME || os.homedir(), '.cortex', 'librarian-keys.json');
}
const usePathOf = (file: string): string => file.replace(/\.json$/, '') + '.use.json';
const hashKey = (salt: Buffer, key: string): Buffer => crypto.createHash('sha256').update(salt).update(key, 'utf8').digest();

/** a file written whole into a temporary name and renamed into place, mode 0600 (the folder is created with mode 0700 when it is missing) */
function writeSecret(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }   // ('wx': a name somebody planted as a link is never written through)
}

/** How long a command waits for the lock before it gives up. */
export const KEY_LOCK_WAIT_MS = 10_000;
/** A lock whose process is no longer running on this machine is taken over once it is this old (a process of another container or machine cannot be asked about, so a fresh lock is never taken). */
export const KEY_LOCK_STALE_MS = 5_000;
/** A lock that names no process, or one that cannot be asked about, is taken over only once it is this old. */
export const KEY_LOCK_UNKNOWN_STALE_MS = 60_000;
const sleepSync = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
/** What the process named in a lock is doing: `process.kill(pid, 0)` sends nothing and only asks. `unknown`: no process is named, or it is this one (another thread of it, or an earlier process with the same number, as in a container). */
function holderOf(text: string): 'running' | 'gone' | 'unknown' {
  const m = /^([1-9]\d{0,9})\n/.exec(text); const pid = m ? Number(m[1]) : 0;
  if (!pid || pid > 0x7fffffff || pid === process.pid) return 'unknown';
  try { process.kill(pid, 0); return 'running'; } catch (e) { const code = (e as NodeJS.ErrnoException).code; return code === 'ESRCH' ? 'gone' : code === 'EPERM' ? 'running' : 'unknown'; }
}
/** Was the lock left behind? A running holder keeps its lock however old it is (it may only not have been scheduled for a while). Throws when the lock is gone. */
function leftBehind(lock: string): boolean {
  const age = Date.now() - fs.statSync(lock).mtimeMs; let text = ''; try { text = fs.readFileSync(lock, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw e; }
  const holder = holderOf(text); return holder === 'running' ? false : age > (holder === 'gone' ? KEY_LOCK_STALE_MS : KEY_LOCK_UNKNOWN_STALE_MS);
}
/** Remove a lock that was left behind. Only one command at a time does this (a second exclusive file), and it looks again while it is the only one: of several that found the same old lock, none removes the lock another has just made. True = removed. */
function removeLeftLock(lock: string): boolean {
  const guard = `${lock}.takeover`; let fd: number;
  try { fd = fs.openSync(guard, 'wx', 0o600); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; try { if (Date.now() - fs.statSync(guard).mtimeMs > KEY_LOCK_UNKNOWN_STALE_MS) fs.unlinkSync(guard); } catch { /* gone */ } return false; }
  try { if (!leftBehind(lock)) return false; fs.unlinkSync(lock); return true; } catch { return false; } finally { try { fs.closeSync(fd); } catch { /* closed */ } try { fs.unlinkSync(guard); } catch { /* gone */ } }
}
/** Run `fn` while holding the lock of the key file: `<file>.lock`, made with an exclusive open (only one command can make it), holding this process's number, removed when `fn` ends, whatever happens (only while it is still this command's own). Another command that finds it waits a few milliseconds and tries again. A lock is taken over only when the process it names is not running any more and it is a few seconds old, or, when it names no process that can be asked about, a minute old. The commands that change the key file (`key add`, `key revoke`) read it, change it and write it back inside this lock, so two of them that start at the same moment never lose each other's change. */
export function withKeyLock<T>(file: string, fn: () => T): T {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const lock = `${file}.lock`; const own = `${process.pid}\n${crypto.randomBytes(8).toString('hex')}\n`; const t0 = Date.now(); let fd: number | undefined;
  while (fd === undefined) {
    try { fd = fs.openSync(lock, 'wx', 0o600); fs.writeSync(fd, own); }
    catch (e) {
      if (fd !== undefined) { try { fs.closeSync(fd); fs.unlinkSync(lock); } catch { /* gone */ } throw e; }
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      let left = false; try { left = leftBehind(lock); } catch { continue; }   // (gone meanwhile: try again at once)
      if (left && removeLeftLock(lock)) continue;
      if (Date.now() - t0 > KEY_LOCK_WAIT_MS) throw new Error('The key file is locked by another nexus-librarian command that has not finished; try again in a moment.');
      sleepSync(5 + Math.floor(Math.random() * 20));
    }
  }
  try { return fn(); } finally { try { fs.closeSync(fd); } catch { /* closed */ } try { if (fs.readFileSync(lock, 'utf8') === own) fs.unlinkSync(lock); } catch { /* gone */ } }
}
function readKeyFile(file: string): KeyFile {
  let raw: string; try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, keys: [] }; throw e; }
  let j: unknown; try { j = JSON.parse(raw); } catch { throw new Error('The key file is not valid JSON; it was not changed. Fix or remove it by hand.'); }
  const keys = (j as KeyFile | null)?.keys; if (!Array.isArray(keys)) throw new Error('The key file has no "keys" list; it was not changed.');
  return { version: 1, keys: keys.filter((k): k is KeyRecord => !!k && typeof k.id === 'string' && typeof k.salt === 'string' && typeof k.hash === 'string' && Array.isArray(k.libraries)) };
}
const statusOf = (k: KeyRecord, now: number): KeyStatus => (k.revoked ? 'revoked' : k.expires && !(Date.parse(k.expires) > now) ? 'expired' : 'active');
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

// ---- the commands ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface CreatedKey { /** the key: show it once */ key: string; record: Omit<KeyRecord, 'salt' | 'hash'> }
export function addKey(file: string, o: { libraries: string[]; label?: string; expiresDays?: number }, now: number = Date.now()): CreatedKey {
  if (!o.libraries.length) throw new Error('A key needs at least one library.');
  return withKeyLock(file, () => addKeyLocked(file, o, now));
}
function addKeyLocked(file: string, o: { libraries: string[]; label?: string; expiresDays?: number }, now: number): CreatedKey {
  const kf = readKeyFile(file); let id: string; do { id = crypto.randomBytes(5).toString('hex'); } while (kf.keys.some((k) => k.id === id));
  const key = `${KEY_PREFIX}${id}_${crypto.randomBytes(32).toString('base64url')}`; const salt = crypto.randomBytes(16);
  const record: KeyRecord = { id, label: (o.label ?? '').slice(0, 120), libraries: [...new Set(o.libraries)], created: new Date(now).toISOString(), expires: o.expiresDays !== undefined ? new Date(now + o.expiresDays * DAY_MS).toISOString() : null, revoked: null, salt: salt.toString('hex'), hash: hashKey(salt, key).toString('hex') };
  kf.keys.push(record); writeSecret(file, JSON.stringify(kf, null, 2) + '\n');
  const { salt: _s, hash: _h, ...pub } = record; void _s; void _h;
  return { key, record: pub };
}
export function listKeys(file: string, now: number = Date.now()): KeyListing[] {
  let use: Record<string, string> = {}; try { use = JSON.parse(fs.readFileSync(usePathOf(file), 'utf8')) as Record<string, string>; } catch { /* never used, or no file */ }
  return readKeyFile(file).keys.map((k) => ({ id: k.id, label: k.label, libraries: [...k.libraries], created: k.created, lastUsed: typeof use[k.id] === 'string' ? use[k.id]! : null, expires: k.expires, revoked: k.revoked, status: statusOf(k, now) }));
}
/** false = no key with that id */
export function revokeKey(file: string, id: string, now: number = Date.now()): boolean {
  return withKeyLock(file, () => {
    const kf = readKeyFile(file); const k = kf.keys.find((x) => x.id === id); if (!k) return false;
    if (!k.revoked) {
      k.revoked = new Date(now).toISOString(); writeSecret(file, JSON.stringify(kf, null, 2) + '\n');
      if (!readKeyFile(file).keys.some((x) => x.id === id && x.revoked)) throw new Error(`Key ${id} could not be revoked: the key file did not keep the change. Try again.`);   // (said out loud, never "revoked" when it is not)
    }
    return true;
  });
}

// ---- the check the server makes -------------------------------------------------------------------------------------------------------------------------------------------------------

export interface AuthKey { id: string; libraries: readonly string[] }
/** The keys of a running server: the file is read again whenever its modification time or size changes, so `key add` and `key revoke` take effect without a restart. */
export class KeyStore {
  private cache: { sig: string; keys: Map<string, KeyRecord> } | null = null;
  private used = new Map<string, string>();
  private readonly standIn: KeyRecord;
  constructor(private readonly file: string, private readonly now: () => number = Date.now) {
    const salt = crypto.randomBytes(16); this.standIn = { id: '0000000000', label: '', libraries: [], created: '', expires: null, revoked: null, salt: salt.toString('hex'), hash: crypto.randomBytes(32).toString('hex') };
  }
  private load(): Map<string, KeyRecord> {
    let sig = 'none'; try { const st = fs.statSync(this.file); sig = `${st.mtimeMs}:${st.size}`; } catch { /* no file: no keys */ }
    if (this.cache?.sig === sig) return this.cache.keys;
    let keys = new Map<string, KeyRecord>(); try { keys = new Map(readKeyFile(this.file).keys.map((k) => [k.id, k])); } catch { /* an unreadable file means no key opens anything */ }
    this.cache = { sig, keys }; return keys;
  }
  /** how many keys can open something right now */
  activeCount(): number { const t = this.now(); return [...this.load().values()].filter((k) => statusOf(k, t) === 'active').length; }
  /** The key a request presented (the text after `Bearer `), or null. Every outcome takes the same steps. */
  check(presented: string | undefined): AuthKey | null {
    const text = typeof presented === 'string' ? presented : ''; const m = KEY_RE.exec(text);
    const rec = (m ? this.load().get(m[1]!) : undefined) ?? this.standIn; const real = rec !== this.standIn && !!m;
    const got = hashKey(Buffer.from(rec.salt, 'hex'), text); const want = Buffer.from(rec.hash, 'hex');
    const same = want.length === got.length && crypto.timingSafeEqual(got, want);
    const live = statusOf(rec, this.now()) === 'active';
    if (!(same && real && live)) return null;
    this.touch(rec.id); return { id: rec.id, libraries: rec.libraries };
  }
  /** remember the day a key was used (one write a day per key, never on the request's path) */
  private touch(id: string): void {
    const day = dayOf(this.now()); if (this.used.get(id) === day) return; this.used.set(id, day);
    setImmediate(() => { try { let u: Record<string, string> = {}; try { u = JSON.parse(fs.readFileSync(usePathOf(this.file), 'utf8')) as Record<string, string>; } catch { /* first use */ } u[id] = day; writeSecret(usePathOf(this.file), JSON.stringify(u) + '\n'); } catch { /* the day of last use is a convenience: a read-only folder must not fail a request */ } });
  }
}
