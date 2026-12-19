// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// API keys: the format, what is stored (a salted hash, mode 0600, never the key), listing, revoking, expiry, the day of last use, and a running server picking up changes to the key file.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addKey, keysFilePath, KeyStore, listKeys, revokeKey } from '../../src/http/keys.js';

let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-keys-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const fresh = (): string => path.join(tmp, `k${++n}`, 'sub', 'librarian-keys.json');
const mode = (p: string): number => fs.statSync(p).mode & 0o777;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

describe('the key', () => {
  it('has a recognisable prefix, a public id and a 256-bit secret: nlk_<10 hex>_<43 base64url>', () => {
    const f = fresh(); const a = addKey(f, { libraries: ['sales'] }); const b = addKey(f, { libraries: ['sales'] });
    expect(a.key).toMatch(/^nlk_[0-9a-f]{10}_[A-Za-z0-9_-]{43}$/); expect(a.key).not.toBe(b.key); expect(a.record.id).toBe(a.key.split('_')[1]); expect(Buffer.from(a.key.slice('nlk_'.length + 10 + 1), 'base64url')).toHaveLength(32);   // (the secret may itself hold an underscore: cut by position, not by splitting)
  });
  it('is stored as a salted hash only: the file has no key, no secret part, no unsalted hash; mode 0600, in a folder made 0700', () => {
    const f = fresh(); const a = addKey(f, { libraries: ['sales', 'support'], label: 'intranet' }); const b = addKey(f, { libraries: ['sales'] }); const text = fs.readFileSync(f, 'utf8');
    for (const secret of [a.key, a.key.slice(15), b.key, b.key.slice(15)]) expect(text).not.toContain(secret);
    const rec = JSON.parse(text).keys as Array<{ id: string; salt: string; hash: string; libraries: string[]; label: string }>; expect(rec).toHaveLength(2);
    expect(rec[0]!.salt).toMatch(/^[0-9a-f]{32}$/); expect(rec[0]!.hash).toMatch(/^[0-9a-f]{64}$/); expect(rec[0]!.salt).not.toBe(rec[1]!.salt);
    expect(rec[0]!.hash).toBe(crypto.createHash('sha256').update(Buffer.from(rec[0]!.salt, 'hex')).update(a.key).digest('hex')); expect(rec[0]!.hash).not.toBe(crypto.createHash('sha256').update(a.key).digest('hex'));
    expect(rec[0]).toMatchObject({ id: a.record.id, libraries: ['sales', 'support'], label: 'intranet' });
    expect(mode(f)).toBe(0o600); expect(mode(path.dirname(f))).toBe(0o700); expect(fs.readdirSync(path.dirname(f))).toEqual(['librarian-keys.json']);   // (no temporary file left)
  });
  it('the file stays 0600 after every change (add, revoke, last use)', async () => {
    const f = fresh(); const a = addKey(f, { libraries: ['sales'] }); fs.chmodSync(f, 0o644); addKey(f, { libraries: ['sales'] }); expect(mode(f)).toBe(0o600); revokeKey(f, a.record.id); expect(mode(f)).toBe(0o600);
    const store = new KeyStore(f); const k = addKey(f, { libraries: ['sales'] }); expect(store.check(k.key)).not.toBeNull(); await tick(); expect(mode(f.replace(/\.json$/, '.use.json'))).toBe(0o600);
  });
  it('where it lives: ~/.cortex/librarian-keys.json, or $LIBRARIAN_KEYS_FILE', () => {
    expect(keysFilePath({ HOME: '/h' } as NodeJS.ProcessEnv)).toBe('/h/.cortex/librarian-keys.json'); expect(keysFilePath({ CORTEX_HOME: '/c', HOME: '/h' } as NodeJS.ProcessEnv)).toBe('/c/.cortex/librarian-keys.json'); expect(keysFilePath({ LIBRARIAN_KEYS_FILE: '/x/k.json' } as NodeJS.ProcessEnv)).toBe('/x/k.json');
  });
  it('needs a library; a repeated library counts once; the label is cut at 120 characters', () => {
    const f = fresh(); expect(() => addKey(f, { libraries: [] })).toThrow(/at least one library/); expect(addKey(f, { libraries: ['a', 'a', 'b'], label: 'x'.repeat(300) }).record).toMatchObject({ libraries: ['a', 'b'], label: 'x'.repeat(120) });
  });
});

describe('list, expiry, revoke', () => {
  it('list: label, libraries, created, last used (a day), expiry and status; never the key, the salt or the hash', async () => {
    const f = fresh(); const a = addKey(f, { libraries: ['sales'], label: 'one', expiresDays: 30 }, Date.parse('2026-12-01T10:00:00Z')); const b = addKey(f, { libraries: ['support', 'sales'] }, Date.parse('2026-12-02T10:00:00Z'));
    const rows = listKeys(f, Date.parse('2026-12-10T00:00:00Z')); expect(rows).toEqual([
      { id: a.record.id, label: 'one', libraries: ['sales'], created: '2026-12-01T10:00:00.000Z', lastUsed: null, expires: '2026-12-31T10:00:00.000Z', revoked: null, status: 'active' },
      { id: b.record.id, label: '', libraries: ['support', 'sales'], created: '2026-12-02T10:00:00.000Z', lastUsed: null, expires: null, revoked: null, status: 'active' }]);
    const t = JSON.stringify(rows); expect(t).not.toContain(a.key); expect(t).not.toMatch(/salt|hash|nlk_/);
    expect(listKeys(f, Date.parse('2027-02-01T00:00:00Z'))[0]!.status).toBe('expired'); expect(listKeys(f, Date.parse('2027-02-01T00:00:00Z'))[1]!.status).toBe('active');
    const store = new KeyStore(f); expect(store.check(a.key)).toMatchObject({ id: a.record.id, libraries: ['sales'] }); await tick(); const day = new Date().toISOString().slice(0, 10); expect(listKeys(f).find((r) => r.id === a.record.id)!.lastUsed).toBe(day); expect(listKeys(f).find((r) => r.id === b.record.id)!.lastUsed).toBeNull();
  });
  it('the day of last use is kept in a second file, so the key file is never rewritten by a request', async () => {
    const f = fresh(); const a = addKey(f, { libraries: ['sales'] }); const before = fs.readFileSync(f, 'utf8'); const mtime = fs.statSync(f).mtimeMs; const store = new KeyStore(f);
    for (let i = 0; i < 5; i++) store.check(a.key); await tick(); expect(fs.readFileSync(f, 'utf8')).toBe(before); expect(fs.statSync(f).mtimeMs).toBe(mtime); expect(JSON.parse(fs.readFileSync(f.replace(/\.json$/, '.use.json'), 'utf8'))).toEqual({ [a.record.id]: new Date().toISOString().slice(0, 10) });
  });
  it('revoke: the key stops working at once, also for a store that already read the file; the record stays, marked revoked; revoking twice or an unknown id is harmless', () => {
    const f = fresh(); const a = addKey(f, { libraries: ['sales'] }); const b = addKey(f, { libraries: ['sales'] }); const store = new KeyStore(f); expect(store.check(a.key)).not.toBeNull(); expect(store.activeCount()).toBe(2);
    expect(revokeKey(f, a.record.id, Date.parse('2026-12-05T00:00:00Z'))).toBe(true); expect(store.check(a.key)).toBeNull(); expect(store.check(b.key)).not.toBeNull(); expect(store.activeCount()).toBe(1);
    expect(listKeys(f).find((r) => r.id === a.record.id)).toMatchObject({ status: 'revoked', revoked: '2026-12-05T00:00:00.000Z' }); expect(revokeKey(f, a.record.id, Date.parse('2026-12-09T00:00:00Z'))).toBe(true); expect(listKeys(f)[0]!.revoked).toBe('2026-12-05T00:00:00.000Z'); expect(revokeKey(f, 'ffffffffff')).toBe(false);
  });
  it('a key made after the store was created works (the file is read again when it changes); an expired key does not', () => {
    const f = fresh(); const store = new KeyStore(f, () => Date.parse('2026-12-20T00:00:00Z')); expect(store.activeCount()).toBe(0); expect(store.check('nlk_abc')).toBeNull();
    const a = addKey(f, { libraries: ['sales'] }, Date.parse('2026-12-19T00:00:00Z')); expect(store.check(a.key)).not.toBeNull();
    const e = addKey(f, { libraries: ['sales'], expiresDays: 1 }, Date.parse('2026-12-18T00:00:00Z')); expect(store.check(e.key)).toBeNull(); expect(store.activeCount()).toBe(1);
  });
  it('a key is checked against its own record: a key with the right id and another secret, or the secret of another key, fails', () => {
    const f = fresh(); const a = addKey(f, { libraries: ['sales'] }); const b = addKey(f, { libraries: ['sales'] }); const store = new KeyStore(f);
    expect(store.check(`nlk_${a.record.id}_${b.key.slice(15)}`)).toBeNull(); expect(store.check(a.key + 'x')).toBeNull(); expect(store.check(a.key.slice(0, -1))).toBeNull(); expect(store.check(a.key.toUpperCase())).toBeNull(); expect(store.check(` ${a.key}`)).toBeNull();
  });
  it('an unreadable or damaged key file opens nothing, and `key add` refuses to overwrite it', () => {
    const f = fresh(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{ not json', { mode: 0o600 });
    const store = new KeyStore(f); expect(store.check('nlk_0000000000_' + 'A'.repeat(43))).toBeNull(); expect(store.activeCount()).toBe(0);
    expect(() => addKey(f, { libraries: ['sales'] })).toThrow(/not valid JSON; it was not changed/); expect(fs.readFileSync(f, 'utf8')).toBe('{ not json'); expect(() => listKeys(f)).toThrow(/not valid JSON/);
  });
});
