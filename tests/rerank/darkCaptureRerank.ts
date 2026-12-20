// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Dark-identity capture for the reranking release: everything `tests/embedding/darkCapture.ts` captures (every CLI verb and the MCP tools), plus the HTTP server's routes, the programmatic API (list, search, answer,
// doctor) and the library's own async search and ask, for a library with NO `rerank` block. `tests/golden/dark-identity-rerank-0.8.1.json` was captured from the 0.8.1 sources (the last release before any rerank code
// existed) by regenerate.mjs; rerank.dark.test.ts runs the same capture on the current sources and requires the identical text, byte for byte, with no stripping of any line.
import fs from 'node:fs';
import path from 'node:path';
import { captureDark, type Capture } from '../embedding/darkCapture.js';
import { makeWorld, Q } from '../api/world.js';
import { createHttpServer } from '../../src/http/server.js';
import { addKey } from '../../src/http/keys.js';
import { createLibrarian } from '../../src/api.js';
import { openLibrary } from '../../src/library.js';
import { search } from '../../src/retrieve.js';

const norm = (s: string, real: string, version: string): string => s.split(real).join('<TMP>').split(version).join('<VERSION>')
  .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<ISO>').replace(/\s+\d+ ms\b/g, ' <N> ms').replace(/"(ms|took)":\s*\d+/g, '"$1": 0').replace(/"token":\s*"[^"]*"/g, '"token": "<TOKEN>"').replace(/"builtAt":\s*\d+/g, '"builtAt": 0');

export async function captureAll(pkg: string, scratch: string, version: string): Promise<Capture> {
  const real = fs.realpathSync(scratch); const out: Capture = { ...(await captureDark(pkg, scratch, version)) };
  const world = makeWorld({ docx: false }); const n = (x: unknown): string => norm(JSON.stringify(x, null, 2), world.tmp, version).split(real).join('<TMP>');
  try {
    // the library's own search paths
    const lib = openLibrary(world.cfg, world.env); const all = { all: true, cwd: world.home };
    out['lib: search'] = n(lib.search(Q.eng, { k: 4, ...all })); out['lib: searchAsync'] = n(await lib.searchAsync(Q.eng, { k: 4, ...all })); out['lib: searchAsync all'] = n(await lib.searchAsync(Q.sales, { k: 6, ...all }));
    out['lib: searchAsync perFile pool'] = n(await lib.searchAsync(Q.support, { k: 5, perFile: 1, pool: 12, ...all })); out['lib: searchAsync lexical'] = n(await lib.searchAsync(Q.eng, { k: 3, lexical: true, ...all }));
    out['lib: ask'] = n((({ answer, hits, plan, better, note }) => ({ answer, hits, plan, better, note }))(await lib.ask(Q.eng, { k: 4, ...all }))); out['lib: ask nothing'] = n((await lib.ask('recipe for sourdough bread with rye flour', { ...all })).answer);
    out['retrieve: search'] = n(search(world.cfg.corpora[0]!, Q.eng, 5, world.store, world.env));
    // the programmatic API
    const api = createLibrarian({ config: world.cfg, env: world.env, cwd: world.home });
    out['api: list'] = n(await api.list()); out['api: search'] = n(await api.search(Q.eng, { all: true })); out['api: search dedupe'] = n(await api.search(Q.sales, { all: true, dedupe: 'document', k: 3 })); out['api: search lexical'] = n(await api.search(Q.support, { lexical: true, all: true }));
    out['api: answer'] = n(await api.answer(Q.eng, { all: true })); out['api: doctor'] = n(await api.doctor());
    // the HTTP server, in process, on 127.0.0.1 with an ephemeral port
    const keysFile = path.join(world.tmp, 'keys', 'librarian-keys.json'); const key = addKey(keysFile, { libraries: ['engineering', 'sales', 'support'] }).key;
    const srv = createHttpServer({ host: '127.0.0.1', port: 0, env: world.env, config: world.cfg, keysFile, log: () => undefined }); const at = await srv.listen(); const base = `http://127.0.0.1:${at.port}`;
    try {
      const call = async (name: string, method: string, route: string, body?: unknown): Promise<void> => {
        const r = await fetch(base + route, { method, headers: { ...(route === '/' || route === '/health' ? {} : { authorization: `Bearer ${key}` }), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
        const t = await r.text(); out[`http: ${name}`] = norm(`status ${r.status}\n${t}`, world.tmp, version).split(real).join('<TMP>').replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<PORT>');
      };
      await call('health', 'GET', '/health'); await call('libraries', 'GET', '/v1/libraries'); await call('status', 'GET', '/v1/status'); await call('page', 'GET', '/');
      await call('search', 'POST', '/v1/search', { query: Q.eng, k: 4 }); await call('search all libs', 'POST', '/v1/search', { query: Q.sales, k: 6 }); await call('search hosted', 'POST', '/v1/search', { query: Q.sales, k: 3, shape: 'hosted' });
      await call('search lexical', 'GET', `/v1/search?q=${encodeURIComponent(Q.support)}&k=3&lexical=1`); await call('search dedupe', 'POST', '/v1/search', { query: Q.sales, dedupe: 'document', perDocument: 1 });
      await call('answer', 'POST', '/v1/answer', { query: Q.eng, k: 4 }); await call('answer extractive', 'GET', `/v1/answer?q=${encodeURIComponent(Q.sales)}&extractive=1`); await call('search nothing', 'POST', '/v1/search', { query: 'recipe for sourdough bread with rye flour' });
      await call('bad request', 'POST', '/v1/search', { query: 'a' }); await call('unknown route', 'GET', '/v1/nothing');
    } finally { await srv.close(); }
  } finally { world.cleanup(); }
  return out;
}
