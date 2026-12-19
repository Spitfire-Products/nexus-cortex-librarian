// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `nexus-librarian serve`: the limits (body, question, k, address length, methods), the rate limits (per key, per address, failed keys), CORS (off unless an exact origin is named) and the request timeout. Every server is closed by the test that starts it.
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, parseCorsOrigin } from '../../src/http/server.js';
import { RateLimiter } from '../../src/http/limits.js';
import { FakeChat, Q, raw, serve, type Served } from './fixture.js';

const open: Served[] = [];
afterEach(async () => { while (open.length) await open.pop()!.stop(); });
const start = async (o: Parameters<typeof serve>[0] = {}): Promise<Served> => { const s = await serve(o); open.push(s); return s; };

describe('caps', () => {
  it('the defaults: 64 KiB body, 500 characters, 20 passages, 60 a minute per key, 120 per address', () => {
    expect(DEFAULT_LIMITS).toMatchObject({ bodyBytes: 65536, queryChars: 500, maxK: 20, ratePerKey: 60, ratePerAddress: 120, failedPerAddress: 20, windowMs: 60000, requestTimeoutMs: 30000 });
  });
  it('a body over the cap is 413 (declared, and sent in pieces without a length); one at the cap is read', async () => {
    const s = await start(); const k = s.key(['sales']); const big = JSON.stringify({ query: Q.sales, pad: 'x'.repeat(DEFAULT_LIMITS.bodyBytes) });
    const a = await s.call('POST', '/v1/search', { key: k, rawBody: big }); expect(a.status).toBe(413); expect(a.json).toEqual({ error: 'payload_too_large', message: `The request body must be at most ${DEFAULT_LIMITS.bodyBytes} bytes.` });
    const b = await raw(s.base, { method: 'POST', path: '/v1/search', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json', 'transfer-encoding': 'chunked' }, chunks: [big.slice(0, 40_000), big.slice(40_000)] }); expect(b.status).toBe(413);
    const frame = Buffer.byteLength(JSON.stringify({ query: Q.sales, pad: '' })); const pad = JSON.stringify({ query: Q.sales, pad: 'x'.repeat(DEFAULT_LIMITS.bodyBytes - frame) }); expect(Buffer.byteLength(pad)).toBe(DEFAULT_LIMITS.bodyBytes); expect((await s.call('POST', '/v1/search', { key: k, rawBody: pad })).status).toBe(200);
    expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(200);   // (the server is still serving)
  });
  it('a body is checked after the key: a request without one never gets its body read as JSON', async () => {
    const s = await start(); expect((await s.call('POST', '/v1/search', { rawBody: 'x'.repeat(70_000) })).status).toBe(401);
  });
  it('the question: at most 500 characters (400), not empty, a string', async () => {
    const s = await start(); const k = s.key(['sales']);
    expect((await s.call('POST', '/v1/search', { key: k, body: { query: 'a'.repeat(500) } })).status).toBe(200);
    const long = await s.call('POST', '/v1/search', { key: k, body: { query: 'a'.repeat(501) } }); expect(long.status).toBe(400); expect(long.json).toEqual({ error: 'query_too_long', message: 'The question must be at most 500 characters.' });
    expect((await s.call('GET', `/v1/search?q=${'a'.repeat(501)}`, { key: k })).json.error).toBe('query_too_long');
    for (const body of [{}, { query: '' }, { query: '   ' }, { query: 5 }, { query: ['x'] }, { query: null }]) { const r = await s.call('POST', '/v1/search', { key: k, body }); expect(r.status, JSON.stringify(body)).toBe(400); expect(r.json.error).toBe('invalid_argument'); }
  });
  it('k: 1 to 20 (a whole number); perDocument likewise; dedupe, lexical and library are checked', async () => {
    const s = await start(); const k = s.key(['sales']); const ok = (body: object) => s.call('POST', '/v1/search', { key: k, body: { query: Q.sales, ...body } });
    expect((await ok({ k: 20 })).status).toBe(200); expect((await ok({ k: 1 })).status).toBe(200); expect((await ok({ perDocument: 20 })).status).toBe(200);
    for (const bad of [{ k: 21 }, { k: 0 }, { k: -1 }, { k: 1.5 }, { k: 'many' }, { k: 99999999 }, { perDocument: 21 }, { perDocument: 0 }, { dedupe: 'all' }, { lexical: 'maybe' }, { library: '' }, { library: 5 }, { library: 'x'.repeat(201) }, { shape: 'other' }]) { const r = await ok(bad); expect(r.status, JSON.stringify(bad)).toBe(400); expect(r.json.error).toBe('invalid_argument'); }
    expect((await s.call('GET', `/v1/search?q=x&k=21`, { key: k })).status).toBe(400); expect((await s.call('GET', `/v1/search?q=${Q.sales}&k=2`, { key: k })).status).toBe(200);
  });
  it('the body must be JSON: another content type is 415, a broken or non-object body 400', async () => {
    const s = await start(); const k = s.key(['sales']);
    const t = await raw(s.base, { method: 'POST', path: '/v1/search', headers: { authorization: `Bearer ${k}`, 'content-type': 'text/plain' }, body: 'query=x' }); expect(t.status).toBe(415);
    for (const rawBody of ['{"query":', '[]', '"x"', 'null', '']) { const r = await s.call('POST', '/v1/search', { key: k, rawBody }); expect(r.status, rawBody).toBe(400); expect(r.json.error).toBe('invalid_json'); }
  });
  it('only GET and POST: PUT, DELETE, PATCH, HEAD and OPTIONS are 405 with Allow; an address over 2048 characters is 414; an unknown route is 404', async () => {
    const s = await start(); const k = s.key(['sales']);
    for (const m of ['PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE']) { const r = await raw(s.base, { method: m, path: '/v1/search', headers: { authorization: `Bearer ${k}` } }); expect(r.status, m).toBe(405); expect(r.headers['allow']).toBe('GET, POST'); }
    expect((await s.call('POST', '/v1/libraries', { key: k, body: {} })).status).toBe(405); expect((await s.call('POST', '/health', { body: {} })).headers.get('allow')).toBe('GET');
    expect((await s.call('GET', '/v1/search?q=' + 'a'.repeat(2100), { key: k })).status).toBe(414);
    for (const p of ['/nope', '/v1', '/v1/', '/v2/search', '/v1/search/', '/..%2f..%2fetc%2fpasswd', '/%00']) expect((await s.call('GET', p, { key: k })).status, p).toBe(404);
  });
});

describe('rate limits (429 with Retry-After)', () => {
  it('the counter itself: a window, then a new one', () => {
    let t = 0; const r = new RateLimiter(2, 60_000, () => t); expect(r.hit('a')).toEqual({ ok: true }); expect(r.hit('a')).toEqual({ ok: true }); expect(r.hit('a')).toEqual({ ok: false, retryAfterSec: 60 }); expect(r.hit('b')).toEqual({ ok: true });
    t = 59_500; expect(r.hit('a')).toEqual({ ok: false, retryAfterSec: 1 }); t = 60_000; expect(r.hit('a')).toEqual({ ok: true });
    const small = new RateLimiter(1, 1000, () => t, 3); for (const n of ['a', 'b', 'c', 'd', 'e']) small.hit(n);   // never grows without bound
  });
  it('per key: the request over the limit is 429 with a Retry-After in seconds; another key and the page are not affected; the window passes', async () => {
    let t = 1_000_000; const s = await start({ server: { limits: { ratePerKey: 3 }, now: () => t } }); const k1 = s.key(['sales']); const k2 = s.key(['sales']);
    for (let i = 0; i < 3; i++) expect((await s.call('GET', '/v1/libraries', { key: k1 })).status).toBe(200);
    const r = await s.call('GET', '/v1/libraries', { key: k1 }); expect(r.status).toBe(429); expect(r.json.error).toBe('rate_limited'); expect(Number(r.headers.get('retry-after'))).toBeGreaterThanOrEqual(1); expect(Number(r.headers.get('retry-after'))).toBeLessThanOrEqual(60); expect(r.headers.get('retry-after')).toMatch(/^\d+$/);
    expect((await s.call('GET', '/v1/libraries', { key: k2 })).status).toBe(200); expect((await s.call('GET', '/health')).status).toBe(200);
    t += 61_000; expect((await s.call('GET', '/v1/libraries', { key: k1 })).status).toBe(200);
  });
  it('per address: requests with a key count against the address, and so do requests without one (a counter of its own)', async () => {
    const s = await start({ server: { limits: { ratePerAddress: 5 } } }); const codes: number[] = []; for (let i = 0; i < 7; i++) codes.push((await s.call('GET', '/health')).status);
    expect(codes).toEqual([200, 200, 200, 200, 200, 429, 429]); const r = await s.call('GET', '/v1/libraries'); expect(r.status).toBe(429); expect(Number(r.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });
  it('failed keys: after the limit from one address even a good key is refused with 429, until the window passes', async () => {
    let t = 5_000_000; const s = await start({ server: { limits: { failedPerAddress: 3 }, now: () => t } }); const k = s.key(['sales']);
    for (let i = 0; i < 3; i++) expect((await s.call('GET', '/v1/libraries', { key: 'nlk_0000000000_' + 'A'.repeat(43) })).status).toBe(401);
    const blocked = await s.call('GET', '/v1/libraries', { key: k }); expect(blocked.status).toBe(429); expect(blocked.headers.get('retry-after')).toBe('60');
    t += 61_000; expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(200);
  });
});

describe('CORS', () => {
  it('off by default: no CORS header for any origin, and OPTIONS is refused', async () => {
    const s = await start(); const k = s.key(['sales']);
    const r = await raw(s.base, { method: 'GET', path: '/v1/libraries', headers: { authorization: `Bearer ${k}`, origin: 'https://app.example.com' } }); expect(r.status).toBe(403); expect(r.json).toEqual({ error: 'origin_not_allowed', message: 'That origin is not allowed.' }); for (const h of Object.keys(r.headers)) expect(h).not.toMatch(/^access-control-/);   // (a page from another origin is refused outright; a command-line client sends no Origin)
    expect((await raw(s.base, { method: 'GET', path: '/v1/libraries', headers: { authorization: `Bearer ${k}` } })).status).toBe(200);
    const p = await raw(s.base, { method: 'OPTIONS', path: '/v1/search', headers: { origin: 'https://app.example.com', 'access-control-request-method': 'POST' } }); expect(p.status).toBe(405); for (const h of Object.keys(p.headers)) expect(h).not.toMatch(/^access-control-/);
  });
  it('with --cors-origin: the exact origin is echoed (never *), the preflight is 204, and no credentials header is ever sent', async () => {
    const s = await start({ server: { corsOrigins: ['https://app.example.com', 'http://localhost:5173'] } }); const k = s.key(['sales']);
    const r = await raw(s.base, { method: 'GET', path: '/v1/libraries', headers: { authorization: `Bearer ${k}`, origin: 'https://app.example.com' } });
    expect(r.status).toBe(200); expect(r.headers['access-control-allow-origin']).toBe('https://app.example.com'); expect(r.headers['access-control-allow-headers']).toBe('Authorization, Content-Type'); expect(r.headers['access-control-allow-credentials']).toBeUndefined(); expect(r.headers['vary']).toContain('Origin');
    const l = await raw(s.base, { method: 'GET', path: '/health', headers: { origin: 'http://localhost:5173' } }); expect(l.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const p = await raw(s.base, { method: 'OPTIONS', path: '/v1/search', headers: { origin: 'https://app.example.com', 'access-control-request-method': 'POST' } }); expect(p.status).toBe(204); expect(p.headers['access-control-allow-origin']).toBe('https://app.example.com'); expect(p.headers['access-control-allow-methods']).toBe('GET, POST, OPTIONS'); expect(p.headers['access-control-allow-credentials']).toBeUndefined(); expect(p.text).toBe('');
  });
  it('another origin gets no CORS header (a look-alike, another port, another scheme, a sub-domain, "null"), and its preflight is 403', async () => {
    const s = await start({ server: { corsOrigins: ['https://app.example.com'] } }); const k = s.key(['sales']);
    for (const o of ['https://app.example.com.evil.test', 'https://app.example.com:8443', 'http://app.example.com', 'https://x.app.example.com', 'https://APP.example.com', 'null', 'https://app.example.com/']) {
      const r = await raw(s.base, { method: 'GET', path: '/v1/libraries', headers: { authorization: `Bearer ${k}`, origin: o } }); expect(r.headers['access-control-allow-origin'], o).toBeUndefined();
      const p = await raw(s.base, { method: 'OPTIONS', path: '/v1/search', headers: { origin: o } }); expect(p.status, o).toBe(403); expect(p.headers['access-control-allow-origin'], o).toBeUndefined();
    }
    expect((await raw(s.base, { method: 'OPTIONS', path: '/v1/search' })).status).toBe(403);   // (no Origin at all)
  });
  it('an origin must be exact: * and null are refused, and so is anything with a path', () => {
    for (const bad of ['*', 'null', 'app.example.com', 'https://app.example.com/path', 'ftp://x', '', 'https://*.example.com']) expect(() => parseCorsOrigin(bad), bad).toThrow(/--cors-origin/);
    expect(parseCorsOrigin('https://app.example.com/')).toBe('https://app.example.com'); expect(parseCorsOrigin(' http://localhost:5173 ')).toBe('http://localhost:5173');
    return expect(serve({ server: { corsOrigins: ['*'] } })).rejects.toThrow(/--cors-origin/);
  });
});

describe('the request timeout', () => {
  it('a request that takes longer than the limit is answered 504, with the same headers', async () => {
    const chat = new FakeChat(); await chat.start(); chat.delayMs = 600;
    const s = await start({ config: (c) => ({ ...c, answer: { provider: 'openai-compatible', baseUrl: chat.baseUrl, model: 'chat-small' } }), server: { limits: { requestTimeoutMs: 150 } } }); const k = s.key(['sales']);
    const r = await s.call('POST', '/v1/answer', { key: k, body: { question: Q.sales } }); await chat.stop();
    expect(r.status).toBe(504); expect(r.json).toEqual({ error: 'timeout', message: 'The request took too long.' }); expect(r.headers.get('cache-control')).toBe('no-store'); expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(200);
  });
});
