// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Shared pieces of the HTTP tests: a synthetic world (the facade tests' libraries: engineering, sales, support and, on request, a Word library), keys made in a temporary key file, a server on 127.0.0.1 with an ephemeral port, and a fake answer model.
// Nothing here is real, nothing leaves 127.0.0.1, and every server is closed by the file that started it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { LibrarianConfig } from '../../src/config.js';
import { createHttpServer, type HttpServerOptions, type LibrarianHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { makeWorld, Q, type World, type WorldOptions } from '../api/world.js';

export { Q };
export interface Served {
  world: World; srv: LibrarianHttpServer; base: string; keysFile: string; logs: string[];
  /** a key for these libraries (shown once, here returned) */ key(libraries: string[], o?: { label?: string; expiresDays?: number }): string;
  /** a request with an optional key; the body of a POST is sent as JSON */ call(method: string, route: string, o?: { key?: string; body?: unknown; headers?: Record<string, string>; rawBody?: string }): Promise<{ status: number; headers: Headers; text: string; json: any }>;
  stop(): Promise<void>;
}
export async function serve(o: { world?: WorldOptions; config?: (cfg: LibrarianConfig) => LibrarianConfig; server?: Partial<HttpServerOptions> } = {}): Promise<Served> {
  const world = makeWorld(o.world); const keysFile = path.join(world.tmp, 'keys', 'librarian-keys.json'); const logs: string[] = [];
  const cfg = o.config ? o.config(world.cfg) : world.cfg;
  const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: world.env, config: cfg, keysFile, log: (l) => logs.push(l), ...o.server });
  const at = await srv.listen(); const base = `http://127.0.0.1:${at.port}`;
  const call: Served['call'] = async (method, route, c = {}) => {
    const headers: Record<string, string> = { ...(c.key ? { authorization: `Bearer ${c.key}` } : {}), ...(c.body !== undefined || c.rawBody !== undefined ? { 'content-type': 'application/json' } : {}), ...(c.headers ?? {}) };
    const r = await fetch(base + route, { method, headers, ...(c.rawBody !== undefined ? { body: c.rawBody } : c.body !== undefined ? { body: JSON.stringify(c.body) } : {}) });
    const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON (the page) */ }
    return { status: r.status, headers: r.headers, text, json };
  };
  return { world, srv, base, keysFile, logs, call, key: (libraries, k = {}) => addKey(keysFile, { libraries, ...k }).key, stop: async () => { await srv.close(); world.cleanup(); } };
}
/** the address a server listens on, for a test that needs the number */
export const portOf = (s: LibrarianHttpServer): number => (s.server.address() as AddressInfo).port;

/** A fake OpenAI-compatible chat endpoint on 127.0.0.1: answers every request with `reply`, after `delayMs`, and records the bodies it was sent. */
export class FakeChat {
  bodies: string[] = []; reply = 'The model says: gather at the assembly point [1].'; delayMs = 0; private s = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { this.bodies.push(b); setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: this.reply } }] })); }, this.delayMs); });
  });
  get baseUrl(): string { return `http://127.0.0.1:${(this.s.address() as AddressInfo).port}/v1`; }
  start(): Promise<void> { return new Promise((r) => this.s.listen(0, '127.0.0.1', () => r())); }
  stop(): Promise<void> { return new Promise((r) => { this.s.close(() => r()); this.s.closeAllConnections(); }); }
}
export const readJson = (f: string): any => JSON.parse(fs.readFileSync(f, 'utf8'));

/** A request made with Node's own client, for what `fetch` will not send (an Origin header, HEAD, PUT, a body sent in pieces). */
export function raw(base: string, o: { method: string; path: string; headers?: Record<string, string>; body?: string | Buffer; chunks?: Array<string | Buffer> }): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string; json: any }> {
  return new Promise((resolve, reject) => {
    const u = new URL(base); const req = http.request({ host: u.hostname, port: u.port, method: o.method, path: o.path, headers: o.headers, agent: false }, (res) => {
      const bufs: Buffer[] = []; res.on('data', (c: Buffer) => bufs.push(c)); res.on('end', () => { const text = Buffer.concat(bufs).toString('utf8'); let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json }); });
    });
    req.on('error', reject);
    if (o.chunks) { for (const c of o.chunks) req.write(c); req.end(); } else req.end(o.body);
  });
}
