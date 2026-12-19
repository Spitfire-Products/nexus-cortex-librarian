// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Slow and many connections: a client that never finishes its headers or its body is cut off in time, an idle keep-alive connection is closed, and the number of open connections has a ceiling. The timeouts are made short here so the tests are fast; every socket is on 127.0.0.1.
import { afterEach, describe, expect, it } from 'vitest';
import net from 'node:net';
import { DEFAULT_LIMITS } from '../../src/http/server.js';
import { portOf, serve, type Served } from './fixture.js';

const open: Served[] = []; const socks: net.Socket[] = [];
afterEach(async () => { for (const s of socks.splice(0)) s.destroy(); while (open.length) await open.pop()!.stop(); });
const start = async (o: Parameters<typeof serve>[0] = {}): Promise<Served> => { const s = await serve(o); open.push(s); return s; };
/** a TCP connection to the server; `closed` resolves with the time (ms) it took the server to close it, and `data` collects what the server sent */
function connect(s: Served): Promise<{ sock: net.Socket; data: () => string; closed: Promise<number>; t0: number }> {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: '127.0.0.1', port: portOf(s.srv) }); socks.push(sock); let data = ''; const t0 = Date.now();
    sock.on('data', (d) => { data += d.toString('latin1'); }); const closed = new Promise<number>((r) => sock.once('close', () => r(Date.now() - t0)));
    sock.once('connect', () => resolve({ sock, data: () => data, closed, t0 })); sock.once('error', (e) => { if (!sock.connecting) return; reject(e); }); sock.on('error', () => undefined);
  });
}
const hostOf = (s: Served): string => `127.0.0.1:${portOf(s.srv)}`;

describe('defaults', () => {
  it('headers within 5 seconds, an idle connection closed after 5 seconds, at most 128 connections, the whole request within the request limit', () => {
    expect(DEFAULT_LIMITS).toMatchObject({ headersTimeoutMs: 5000, keepAliveMs: 5000, maxConnections: 128, requestTimeoutMs: 30000 });
  });
  it('the Node server carries them (and checks its timers every second at most)', async () => {
    const s = await start(); expect(s.srv.server.headersTimeout).toBe(5000); expect(s.srv.server.requestTimeout).toBe(30000); expect(s.srv.server.keepAliveTimeout).toBe(5000); expect(s.srv.server.maxConnections).toBe(128); expect(s.srv.server.maxHeadersCount).toBe(50);
    expect(s.srv.server.connectionsCheckingInterval).toBeLessThanOrEqual(1000);
  });
});

describe('slow connections are closed in time', () => {
  it('slow headers: one byte every 100 ms, never finished: closed (408) within a few seconds of the limit, not after 30', async () => {
    const s = await start({ server: { limits: { headersTimeoutMs: 400, requestTimeoutMs: 1500 } } }); const c = await connect(s);
    const drip = setInterval(() => { if (!c.sock.destroyed) c.sock.write('X'); }, 100); c.sock.write(`GET /health HTTP/1.1\r\nHost: ${hostOf(s)}\r\nX-Slow: `);
    const took = await c.closed; clearInterval(drip); expect(took).toBeLessThan(3000); expect(c.data()).toMatch(/^HTTP\/1\.1 408/);
  });
  it('headers that are never finished (nothing more is sent): closed', async () => {
    const s = await start({ server: { limits: { headersTimeoutMs: 400, requestTimeoutMs: 1500 } } }); const c = await connect(s); c.sock.write(`GET /health HTTP/1.1\r\nHost: ${hostOf(s)}\r\n`);
    expect(await c.closed).toBeLessThan(3000);
  });
  it('a slow body (one byte every 100 ms of a declared 20000), with a valid key or without: closed within the request limit', async () => {
    const s = await start({ server: { limits: { headersTimeoutMs: 400, requestTimeoutMs: 1200 } } }); const k = s.key(['sales']);
    for (const auth of [`Authorization: Bearer ${k}\r\n`, '']) {
      const c = await connect(s); c.sock.write(`POST /v1/search HTTP/1.1\r\nHost: ${hostOf(s)}\r\n${auth}Content-Type: application/json\r\nContent-Length: 20000\r\n\r\n{`);
      const drip = setInterval(() => { if (!c.sock.destroyed) c.sock.write(' '); }, 100); const took = await c.closed; clearInterval(drip); expect(took, auth ? 'with a key' : 'without').toBeLessThan(4000);
    }
  });
  it('an idle keep-alive connection is closed after the keep-alive time', async () => {
    const s = await start({ server: { limits: { keepAliveMs: 300 } } }); const c = await connect(s); c.sock.write(`GET /health HTTP/1.1\r\nHost: ${hostOf(s)}\r\n\r\n`);
    const took = await c.closed; expect(c.data()).toMatch(/^HTTP\/1\.1 200/); expect(took).toBeLessThan(3000);
  });
  it('a normal request on a fresh connection is served', async () => {
    const s = await start({ server: { limits: { headersTimeoutMs: 400, requestTimeoutMs: 1500 } } }); expect((await s.call('GET', '/health')).status).toBe(200);
  });
});

describe('the connection cap', () => {
  it('with a cap of 3: three idle connections are held, the fourth is closed at once with no answer, and a new one is served once one is freed', async () => {
    const s = await start({ server: { limits: { maxConnections: 3 } } }); const held = [await connect(s), await connect(s), await connect(s)];
    await new Promise((r) => setTimeout(r, 100));
    const extra = await connect(s); extra.sock.write(`GET /health HTTP/1.1\r\nHost: ${hostOf(s)}\r\n\r\n`); const took = await extra.closed; expect(took).toBeLessThan(2000); expect(extra.data()).toBe('');
    held[0]!.sock.destroy(); await held[0]!.closed; await new Promise((r) => setTimeout(r, 100));
    const again = await connect(s); again.sock.write(`GET /health HTTP/1.1\r\nHost: ${hostOf(s)}\r\nConnection: close\r\n\r\n`); await again.closed; expect(again.data()).toMatch(/^HTTP\/1\.1 200/);
  });
});
