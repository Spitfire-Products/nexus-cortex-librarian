// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The Host header: a server bound to this machine answers only to 127.0.0.1, localhost and [::1] (with its own port) and to the names given with --allowed-host; any other name (a DNS-rebinding page) is refused with 421, for the page and /health too.
// Every listener here is on 127.0.0.1 (a server that is told it is bound to another address is made to listen on loopback through its underlying Node server).
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpServer, parseAllowedHost } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { makeWorld } from '../api/world.js';
import { portOf, Q, raw, serve, type Served } from './fixture.js';

const open: Served[] = [];
afterEach(async () => { while (open.length) await open.pop()!.stop(); });
const start = async (o: Parameters<typeof serve>[0] = {}): Promise<Served> => { const s = await serve(o); open.push(s); return s; };
const withHost = (s: Served, host: string, p = '/health', extra: Record<string, string> = {}) => raw(s.base, { method: 'GET', path: p, headers: { host, ...extra } });
const REFUSED = { error: 'host_not_allowed', message: 'This server does not answer to that host name.' };

describe('a server bound to this machine', () => {
  it('Host: attacker.example is refused (421, a plain body) on /, /health and /v1, with or without a key', async () => {
    const s = await start(); const k = s.key(['sales']);
    for (const p of ['/', '/health', '/v1/libraries', '/v1/search?q=x', '/nope']) for (const auth of [{}, { authorization: `Bearer ${k}` }]) { const r = await withHost(s, 'attacker.example', p, auth); expect(r.status, p).toBe(421); expect(r.json).toEqual(REFUSED); expect(r.text).not.toMatch(/version|<html/i); }
    const r2 = await withHost(s, `attacker.example:${portOf(s.srv)}`); expect(r2.status).toBe(421);
  });
  it('127.0.0.1, localhost and [::1] with the server\'s port are served (any case); another port, no port, a look-alike or a name that only starts like one are refused', async () => {
    const s = await start(); const port = portOf(s.srv);
    for (const h of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`, `LocalHost:${port}`]) expect((await withHost(s, h)).status, h).toBe(200);
    for (const h of [`127.0.0.1:${port + 1}`, `localhost:1`, 'localhost', '127.0.0.1', `127.0.0.1.attacker.example:${port}`, `localhost.attacker.example:${port}`, `attacker.example:${port}`, `127.0.0.2:${port}`, `0.0.0.0:${port}`, `localhost:${port}.evil`, ' ', `user@localhost:${port}`]) expect((await withHost(s, h)).status, h).toBe(421);
  });
  it('the refused requests are counted in their own bucket: they use none of the budget of a request that carries a key', async () => {
    const s = await start({ server: { limits: { ratePerAddress: 3, failedPerAddress: 2, refusedPerAddress: 5 } } }); const k = s.key(['sales']); const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await withHost(s, 'attacker.example', '/v1/libraries', { authorization: `Bearer ${i % 2 ? k : 'nlk_0000000000_' + 'A'.repeat(43)}` })).status);
    expect(codes).toEqual([421, 421, 421, 421, 421, 429, 429, 429]);
    for (let i = 0; i < 3; i++) expect((await s.call('GET', '/v1/libraries', { key: k })).status).toBe(200);
  });
  it('--allowed-host names (a reverse proxy forwarding its public name): served with or without a port; others still refused; the proxy\'s https origin is this server\'s own', async () => {
    const s = await start({ server: { allowedHosts: ['Library.Example.com', 'intranet.example'] } }); const k = s.key(['sales']); const port = portOf(s.srv);
    for (const h of ['library.example.com', 'library.example.com:8443', 'intranet.example', `localhost:${port}`, `127.0.0.1:${port}`]) expect((await withHost(s, h)).status, h).toBe(200);
    for (const h of ['other.example', 'library.example.com.evil.test', 'xlibrary.example.com']) expect((await withHost(s, h)).status, h).toBe(421);
    const post = (origin: string) => raw(s.base, { method: 'POST', path: '/v1/search', headers: { host: 'library.example.com', authorization: `Bearer ${k}`, 'content-type': 'application/json', origin }, body: JSON.stringify({ query: Q.sales }) });
    expect((await post('https://library.example.com')).status).toBe(200); expect((await post('http://library.example.com')).status).toBe(200); expect((await post('https://evil.example')).status).toBe(403);
  });
  it('an allowed host is a plain name: no scheme, no port, no path, no wildcard', () => {
    expect(parseAllowedHost(' Library.Example.com ')).toBe('library.example.com'); expect(parseAllowedHost('[::1]')).toBe('[::1]');
    for (const bad of ['', 'https://library.example.com', 'library.example.com:8443', 'library.example.com/x', '*.example.com', 'a b']) expect(() => parseAllowedHost(bad), bad).toThrow(/--allowed-host/);
    return expect(serve({ server: { allowedHosts: ['*'] } })).rejects.toThrow(/--allowed-host/);
  });
});

describe('a server bound to another address is reached by whatever name the network gives it', () => {
  it('no Host check unless names were given (bound to 0.0.0.0 in name only: it listens on 127.0.0.1 here)', async () => {
    const world = makeWorld(); const keysFile = path.join(world.tmp, 'keys', 'k.json'); const key = addKey(keysFile, { libraries: ['sales'] }).key;
    const srv = createHttpServer({ host: '0.0.0.0', port: 0, env: world.env, config: world.cfg, keysFile, log: () => undefined });
    await new Promise<void>((r) => srv.server.listen(0, '127.0.0.1', () => r())); const base = `http://127.0.0.1:${(srv.server.address() as AddressInfo).port}`;
    try {
      expect((await raw(base, { method: 'GET', path: '/health', headers: { host: 'files.office.example' } })).status).toBe(200);
      expect((await raw(base, { method: 'GET', path: '/v1/libraries', headers: { host: '192.168.1.5:7437', authorization: `Bearer ${key}` } })).status).toBe(200);
      expect((await raw(base, { method: 'POST', path: '/v1/search', headers: { host: 'files.office.example', authorization: `Bearer ${key}`, 'content-type': 'application/json', origin: 'https://files.office.example' }, body: JSON.stringify({ query: Q.sales }) })).status).toBe(200);   // (behind a TLS proxy: the https origin of its own name)
    } finally { await srv.close(); fs.rmSync(world.tmp, { recursive: true, force: true }); }
  });
  it('with --allowed-host the check applies there too', async () => {
    const world = makeWorld(); const keysFile = path.join(world.tmp, 'keys', 'k.json');
    const srv = createHttpServer({ host: '0.0.0.0', port: 0, env: world.env, config: world.cfg, keysFile, allowedHosts: ['files.office.example'], log: () => undefined });
    await new Promise<void>((r) => srv.server.listen(0, '127.0.0.1', () => r())); const base = `http://127.0.0.1:${(srv.server.address() as AddressInfo).port}`;
    try { expect((await raw(base, { method: 'GET', path: '/health', headers: { host: 'files.office.example' } })).status).toBe(200); expect((await raw(base, { method: 'GET', path: '/health', headers: { host: 'other.example' } })).status).toBe(421); }
    finally { await srv.close(); fs.rmSync(world.tmp, { recursive: true, force: true }); }
  });
});
