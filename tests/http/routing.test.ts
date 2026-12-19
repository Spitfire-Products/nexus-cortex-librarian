// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The router sees the path as it was sent: only an exact known path is a route. A doubled slash, a trailing slash, an encoded name and an absolute-form target are 404, never read as another route.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addKey, KeyStore, listKeys } from '../../src/http/keys.js';
import { Q, raw, serve, type Served } from './fixture.js';

const open: Served[] = [];
afterEach(async () => { while (open.length) await open.pop()!.stop(); });
const start = async (o: Parameters<typeof serve>[0] = {}): Promise<Served> => { const s = await serve(o); open.push(s); return s; };

describe('exact paths only', () => {
  it('//x/v1/libraries, //v1/libraries, /v1//libraries, /v1/libraries/, /v1/./libraries, an encoded path, // and an absolute-form target are all 404 (with a key, so nothing else could be the reason)', async () => {
    const s = await start(); const k = s.key(['sales']); const auth = { authorization: `Bearer ${k}` };
    expect((await raw(s.base, { method: 'GET', path: '/v1/libraries', headers: auth })).status).toBe(200);
    for (const p of ['//x/v1/libraries', '//v1/libraries', '/v1//libraries', '/v1/libraries/', '/v1/./libraries', '/v1/%6Cibraries', '/%76%31/libraries', '//', '///health', '//health', '/health/', 'http://evil.example/v1/libraries', 'http://evil.example/health', 'http://127.0.0.1/v1/search?q=x', '*']) {
      const r = await raw(s.base, { method: 'GET', path: p, headers: auth }); expect(r.status, p).toBe(404); expect(r.json, p).toEqual({ error: 'not_found', message: 'No such route.' });
    }
  });
  it('a query string does not change the route, and the log names the path as it was sent', async () => {
    const s = await start(); const k = s.key(['sales']);
    for (const p of ['/v1/libraries?x=1', '/v1/libraries?', '/health?x', '/?q=1', `/v1/search?q=${encodeURIComponent(Q.sales)}`]) expect((await raw(s.base, { method: 'GET', path: p, headers: { authorization: `Bearer ${k}` } })).status, p).toBe(200);
    await raw(s.base, { method: 'GET', path: '//x/v1/libraries?secret=1', headers: { authorization: `Bearer ${k}` } });
    const last = JSON.parse(s.logs.at(-1)!) as { route: string; status: number }; expect(last).toMatchObject({ route: '//x/v1/libraries', status: 404 }); expect(s.logs.join('\n')).not.toContain('secret=1');
  });
});

describe('a key whose expiry cannot be read', () => {
  it('never expires is for "no expiry" only: a hand-edited value that is not a date counts as expired', () => {
    const f = `${s0()}/keys.json`; const a = addKey(f, { libraries: ['sales'], expiresDays: 30 }); const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.keys[0].expires = 'next tuesday'; fs.writeFileSync(f, JSON.stringify(j));
    expect(listKeys(f)[0]!.status).toBe('expired'); expect(new KeyStore(f).check(a.key)).toBeNull(); expect(new KeyStore(f).activeCount()).toBe(0);
    const b = addKey(`${s0()}/k2.json`, { libraries: ['sales'] }); expect(b.record.expires).toBeNull();
  });
});
const s0 = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-routing-')); created.push(d); return d; };
const created: string[] = []; afterEach(() => { for (const d of created.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
