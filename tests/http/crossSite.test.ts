// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A web page open in the user's browser can send requests to 127.0.0.1 (no-cors fetches, images, forms): they must never lock the user out or use up the user's allowance. A request that carries no key is a 401 and not a failed sign-in;
// a request from a page that is not this server's own page (an `Origin` that is not ours and not a --cors-origin, or a cross-site `Sec-Fetch-Site`) is refused with 403 before any limiter, and is counted in a small bucket of its own.
import { afterEach, describe, expect, it } from 'vitest';
import { Q, raw, serve, type Served } from './fixture.js';

const open: Served[] = [];
afterEach(async () => { while (open.length) await open.pop()!.stop(); });
const start = async (o: Parameters<typeof serve>[0] = {}): Promise<Served> => { const s = await serve(o); open.push(s); return s; };
const get = (s: Served, p: string, headers: Record<string, string> = {}) => raw(s.base, { method: 'GET', path: p, headers });
const FOREIGN = 'https://evil.example';

describe('a request without a key is not a failed sign-in', () => {
  it('50 keyless requests (plain, with a wrong Origin, with a cross-site Sec-Fetch-Site) and the legitimate user, with a good key, still gets 200', async () => {
    const s = await start(); const k = s.key(['sales']); const codes = new Set<number>();
    for (let i = 0; i < 50; i++) {
      const h: Record<string, string> = i % 3 === 0 ? {} : i % 3 === 1 ? { origin: FOREIGN } : { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' };
      codes.add((await get(s, '/v1/libraries', h)).status);
    }
    expect([...codes].sort()).toEqual([401, 403]);   // (never 429: nothing was counted against the address)
    const ok = await s.call('GET', '/v1/libraries', { key: k }); expect(ok.status).toBe(200);
    expect((await s.call('POST', '/v1/search', { key: k, body: { query: Q.sales } })).status).toBe(200);
  });
  it('the failed-key lockout counts only a key that was PRESENTED: 25 keyless requests leave no lockout, 3 wrong keys do', async () => {
    const s = await start({ server: { limits: { failedPerAddress: 3 } } }); const k = s.key(['sales']);
    for (let i = 0; i < 25; i++) expect((await s.call('GET', '/v1/libraries')).status).toBe(401);
    expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(200);
    for (let i = 0; i < 3; i++) expect((await s.call('GET', '/v1/libraries', { key: 'nlk_0000000000_' + 'A'.repeat(43) })).status).toBe(401);
    expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(429);
  });
  it('a keyless request is the same 401 as before (same body, WWW-Authenticate); a flood of them stops at its own counter and the keyed budget is untouched', async () => {
    const s = await start({ server: { limits: { ratePerAddress: 4 } } }); const k = s.key(['sales']);
    const first = await s.call('GET', '/v1/libraries'); expect(first.status).toBe(401); expect(first.json).toEqual({ error: 'unauthorized', message: 'A valid API key is required (Authorization: Bearer <key>).' }); expect(first.headers.get('www-authenticate')).toBe('Bearer realm="librarian"');
    const codes: number[] = []; for (let i = 0; i < 6; i++) codes.push((await s.call('GET', '/v1/libraries')).status); expect(codes).toContain(429);
    for (let i = 0; i < 4; i++) expect((await s.call('GET', '/v1/libraries', { key: k })).status, `keyed request ${i + 1}`).toBe(200);   // (the keyless flood used none of the keyed budget)
    expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(429);
  });
});

describe('a foreign browser origin is refused before any limiter', () => {
  it('403 with a plain body, also with a valid key; no CORS header; the refused requests use none of the keyed budget', async () => {
    const s = await start({ server: { limits: { ratePerAddress: 3, failedPerAddress: 2 } } }); const k = s.key(['sales']);
    for (let i = 0; i < 10; i++) {
      const r = await get(s, '/v1/libraries', { authorization: `Bearer ${i % 2 ? k : 'nlk_0000000000_' + 'A'.repeat(43)}`, origin: FOREIGN });
      expect(r.status).toBe(403); expect(r.json).toEqual({ error: 'origin_not_allowed', message: 'That origin is not allowed.' }); expect(r.headers['access-control-allow-origin']).toBeUndefined();
    }
    for (let i = 0; i < 3; i++) expect((await s.call('GET', '/v1/libraries', { key: k })).status, `keyed request ${i + 1}`).toBe(200);
  });
  it('the refused requests have a small bucket of their own: past it they are 429, and only they', async () => {
    const s = await start({ server: { limits: { refusedPerAddress: 4 } } }); const k = s.key(['sales']);
    const codes: number[] = []; for (let i = 0; i < 7; i++) codes.push((await get(s, '/v1/libraries', { origin: FOREIGN })).status);
    expect(codes).toEqual([403, 403, 403, 403, 429, 429, 429]);
    expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(200); expect((await s.call('GET', '/health')).status).toBe(200);
  });
  it('"null", another port, another scheme and a look-alike are foreign; this server\'s own origin, a --cors-origin and a client with no Origin pass', async () => {
    const s = await start({ server: { corsOrigins: ['https://app.example.com'] } }); const k = s.key(['sales']); const auth = { authorization: `Bearer ${k}` }; const own = s.base;
    for (const o of ['null', 'http://127.0.0.1:1', 'https://' + own.slice(7), 'http://localhost:' + own.split(':')[2], FOREIGN, 'https://app.example.com.evil.test']) expect((await get(s, '/v1/libraries', { ...auth, origin: o })).status, o).toBe(403);
    for (const o of [own, 'https://app.example.com']) expect((await get(s, '/v1/libraries', { ...auth, origin: o })).status, o).toBe(200);
    expect((await get(s, '/v1/libraries', auth)).status).toBe(200);
    const post = await raw(s.base, { method: 'POST', path: '/v1/search', headers: { ...auth, 'content-type': 'application/json', origin: own }, body: JSON.stringify({ query: Q.sales }) }); expect(post.status).toBe(200);   // (the search page's own POST)
    const bad = await raw(s.base, { method: 'POST', path: '/v1/search', headers: { ...auth, 'content-type': 'application/json', origin: FOREIGN }, body: JSON.stringify({ query: Q.sales }) }); expect(bad.status).toBe(403);
  });
  it('Sec-Fetch-Site: cross-site and same-site are refused unless it is a page navigation; same-origin and none pass', async () => {
    const s = await start(); const k = s.key(['sales']); const auth = { authorization: `Bearer ${k}` };
    for (const site of ['cross-site', 'same-site']) { expect((await get(s, '/health', { 'sec-fetch-site': site, 'sec-fetch-mode': 'no-cors' })).status, site).toBe(403); expect((await get(s, '/v1/libraries', { ...auth, 'sec-fetch-site': site })).status, site).toBe(403); }
    expect((await get(s, '/', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })).status).toBe(200);   // (a link to the search page from another site)
    for (const site of ['same-origin', 'none']) expect((await get(s, '/v1/libraries', { ...auth, 'sec-fetch-site': site })).status, site).toBe(200);
  });
  it('a preflight from a foreign origin is 403 with no CORS header; from a named one 204', async () => {
    const s = await start({ server: { corsOrigins: ['https://app.example.com'] } });
    const bad = await raw(s.base, { method: 'OPTIONS', path: '/v1/search', headers: { origin: FOREIGN, 'access-control-request-method': 'POST' } }); expect(bad.status).toBe(403); expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    const ok = await raw(s.base, { method: 'OPTIONS', path: '/v1/search', headers: { origin: 'https://app.example.com', 'access-control-request-method': 'POST' } }); expect(ok.status).toBe(204);
  });
});
