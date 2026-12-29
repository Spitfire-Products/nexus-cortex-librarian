// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.15.1 `exclude` over HTTP (`/v1/search`, `/v1/answer`): a server on 127.0.0.1, a key made in a temporary file, a fake answer model.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { addKey } from '../../src/http/keys.js';
import { createHttpServer, type LibrarianHttpServer } from '../../src/http/server.js';
import { FakeChat } from '../http/fixture.js';
import { ANNEX, makeWorld, Q, SHOP, type World } from './world.js';

const chat = new FakeChat(); let w: World; let srv: LibrarianHttpServer; let base: string; let key: string;
beforeAll(async () => {
  await chat.start(); chat.reply = 'It is written in the log [1].';
  w = makeWorld({ shop: { ...SHOP, 'hidden/Plan.md': '# Plan\n\nThe torque wrench calibration interval of the zqpd routine, the hidden sheet (MARKSECRET).\n' }, annex: ANNEX });
  fs.writeFileSync(path.join(w.home, '.cortex', 'redaction.policy.json'), JSON.stringify({ schema: 'nexus.redaction-policy/1', revision: 1, labels: [{ name: 'hidden-folder', class: 'sensitive', match: { folder: 'hidden' }, action: 'block' }] }));
  const keys = path.join(w.tmp, 'keys.json');
  srv = createHttpServer({ host: '127.0.0.1', port: 0, env: w.env, cwd: w.tmp, config: { ...w.cfg, answer: { provider: 'openai-compatible', baseUrl: chat.baseUrl, model: 'stub-model' } }, keysFile: keys, log: () => undefined });
  base = `http://127.0.0.1:${(await srv.listen()).port}`; key = addKey(keys, { libraries: ['shop'] }).key;   // (this key does not read `annex`)
});
afterAll(async () => { await srv.close(); await chat.stop(); w.cleanup(); });
type Reply = { status: number; json: { error?: string; took?: number; hits: Array<{ rel: string; open?: unknown }>; answer?: { sources: Array<{ rel: string }>; text: string }; excludedUnknown?: string[]; redaction?: { blocked: number } } };
const call = async (route: string, body?: unknown): Promise<Reply> => {
  const r = await fetch(base + route, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, json: (await r.json()) as Reply['json'] };
};
const rels = (r: Reply): string[] => r.json.hits.map((h) => h.rel);

describe('exclude over HTTP', () => {
  it('POST /v1/search: the document is absent from the hits, and unknown names are listed once', async () => {
    const plain = await call('/v1/search', { query: Q, k: 20 }); expect(rels(plain)).toContain('Manual.md');
    const r = await call('/v1/search', { query: Q, k: 20, exclude: ['Manual.md', 'gone.md', 'gone.md'] }); expect(r.status).toBe(200);
    expect(rels(r).length).toBeGreaterThan(0); expect(rels(r)).not.toContain('Manual.md'); expect(r.json.excludedUnknown).toEqual(['gone.md']); expect(plain.json).not.toHaveProperty('excludedUnknown');
  });
  it('POST /v1/answer: absent from the sources, the hits and the text the model is sent', async () => {
    chat.bodies = []; const r = await call('/v1/answer', { question: Q, k: 20, exclude: ['shop:Manual.md'] }); expect(r.status).toBe(200);
    expect(r.json.answer!.sources.length).toBeGreaterThan(0); expect([...r.json.answer!.sources, ...r.json.hits].map((x) => x.rel)).not.toContain('Manual.md');
    expect(chat.bodies).toHaveLength(1); expect(chat.bodies[0]).not.toContain('MARKMANUAL'); expect(chat.bodies[0]).toContain('MARKOTHER');
  });
  it('GET: a repeated parameter names several documents, on both routes', async () => {
    const q = `?query=${encodeURIComponent(Q)}&k=20&exclude=Manual.md&exclude=Other.md`;
    for (const route of ['/v1/search', '/v1/answer']) { const r = await call(route + q); expect(r.status).toBe(200); expect(rels(r)).not.toContain('Manual.md'); expect(rels(r)).not.toContain('Other.md'); expect(rels(r)).toContain('Short.md'); }
  });
  it('a hidden file, and a file of a library the key does not read, answer as names that do not exist', async () => {
    const plain = await call('/v1/search', { query: Q, k: 20 }); expect(JSON.stringify(plain.json)).not.toContain('MARKSECRET'); expect(plain.json.redaction?.blocked).toBeGreaterThan(0);
    // (the time taken and the one-use tokens differ between any two requests)
    const same = (r: Reply, name: string): string => JSON.stringify({ ...r.json, took: 0, hits: r.json.hits.map(({ open: _o, ...h }) => h), ...(r.json.answer ? { answer: { ...r.json.answer, sources: r.json.answer.sources.map((s) => ({ ...s, open: 0 })) } } : {}) }).split(name).join('NAME');
    for (const route of ['/v1/search', '/v1/answer']) for (const [hidden, unknown] of [['hidden/Plan.md', 'hidden/None.md'], ['annex:Extra.md', 'annex:None.md']]) {
      const a = await call(route, { query: Q, k: 20, exclude: [hidden] }); expect(a.json.excludedUnknown).toEqual([hidden]); expect(same(a, hidden!)).toEqual(same(await call(route, { query: Q, k: 20, exclude: [unknown] }), unknown!));
    }
  });
  it('a list over 500 names, a value that is not a list, and exclude in the address of a POST are refused, never ignored', async () => {
    const many = Array.from({ length: 501 }, (_, i) => `f${i}.md`);
    for (const route of ['/v1/search', '/v1/answer']) {
      for (const exclude of [many, 'Manual.md', ['']]) { const r = await call(route, { query: Q, exclude }); expect(r.status).toBe(400); expect(r.json.error).toBe('invalid_argument'); }
      expect((await call(`${route}?exclude=Manual.md`, { query: Q })).status).toBe(400);
    }
    expect((await call('/v1/search', { query: Q, exclude: many.slice(1) })).status).toBe(200);
  });
});
