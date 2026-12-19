// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `nexus-librarian serve` answers exactly as `nexus-librarian ask` does: a model answer only when the configuration allows it, `mode: "extractive"` never asks a model, and a `sensitive` library never reaches an endpoint outside this machine or a
// private network. The model is a fake chat endpoint on 127.0.0.1; no endpoint off this machine is ever called (the refused case sends nothing, which the test shows by giving it an address that could not be reached).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { answer as makeAnswer } from '../../src/answer.js';
import { FakeChat, Q, serve, type Served } from './fixture.js';

const chat = new FakeChat(); let model: Served; let sensitive: Served; let sensitivePrivate: Served; let unreachable: Served;
beforeAll(async () => {
  await chat.start();
  const answer = { provider: 'openai-compatible' as const, baseUrl: chat.baseUrl, model: 'chat-small' };
  model = await serve({ config: (c) => ({ ...c, answer }) });
  // a sensitive library and an endpoint that is NOT private: nothing may be sent (203.0.113.7 is a documentation address: a request to it would hang or fail, and the test would show it)
  sensitive = await serve({ config: (c) => ({ ...c, answer: { provider: 'openai-compatible', baseUrl: 'http://203.0.113.7:9/v1', model: 'remote-big' }, corpora: c.corpora.map((x) => (x.id === 'sales' ? { ...x, sensitive: true } : x)) }) });
  sensitivePrivate = await serve({ config: (c) => ({ ...c, answer, corpora: c.corpora.map((x) => (x.id === 'sales' ? { ...x, sensitive: true } : x)) }) });
  unreachable = await serve({ config: (c) => ({ ...c, answer: { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1', model: 'gone' } }) });
});
afterAll(async () => { for (const s of [model, sensitive, sensitivePrivate, unreachable]) await s.stop(); await chat.stop(); });
beforeEach(() => { chat.bodies = []; chat.reply = 'The model says: gather at the assembly point [1].'; chat.delayMs = 0; });

describe('a model answer, when the configuration has one', () => {
  it('mode auto (the default): the model writes the answer from the numbered passages, and the answer says which model', async () => {
    const k = model.key(['sales']); const r = await model.call('POST', '/v1/answer', { key: k, body: { question: Q.sales, library: 'sales' } }); expect(r.status).toBe(200);
    expect(r.json.answer).toMatchObject({ mode: 'model', text: chat.reply, model: 'chat-small' }); expect(r.json.answer.sources[0]).toMatchObject({ n: 1, rel: 'pricing.md' });
    expect(chat.bodies).toHaveLength(1); const sent = JSON.parse(chat.bodies[0]!) as { model: string; messages: Array<{ content: string }> }; expect(sent.model).toBe('chat-small'); expect(sent.messages[1]!.content).toContain('regional director'); expect(sent.messages[1]!.content).not.toContain('<server path>');
    expect(r.text).not.toContain(chat.baseUrl); expect(r.text).not.toContain('127.0.0.1');   // (the endpoint is not told to the caller)
  });
  it('mode extractive: no model is asked, whatever is configured', async () => {
    const k = model.key(['sales']); const r = await model.call('POST', '/v1/answer', { key: k, body: { question: Q.sales, library: 'sales', mode: 'extractive' } });
    expect(r.json.answer.mode).toBe('extractive'); expect(r.json.answer).not.toHaveProperty('model'); expect(chat.bodies).toHaveLength(0);
    const s = await model.call('POST', '/v1/search', { key: k, body: { query: Q.sales, answer: true, mode: 'extractive' } }); expect(s.json.answer.mode).toBe('extractive'); expect(chat.bodies).toHaveLength(0);
  });
  it('/v1/search without answer never asks the model; with answer it does', async () => {
    const k = model.key(['sales']); await model.call('POST', '/v1/search', { key: k, body: { query: Q.sales } }); expect(chat.bodies).toHaveLength(0);
    const r = await model.call('POST', '/v1/search', { key: k, body: { query: Q.sales, answer: true } }); expect(r.json.answer.mode).toBe('model'); expect(chat.bodies).toHaveLength(1);
  });
  it('/v1/libraries says each library\'s answer mode (extractive or model), and /v1/status (behind a key) counts them, with no name and no host; /health says nothing of it', async () => {
    const k = model.key(['sales', 'support']); const l = await model.call('GET', '/v1/libraries', { key: k }); expect(l.json.libraries.map((x: { answer: string }) => x.answer)).toEqual(['model', 'model']);
    const h = await model.call('GET', '/v1/status', { key: model.key(['engineering', 'sales', 'support']) }); expect(h.json.level.answers).toEqual({ extractive: 0, model: 3, modelOutsidePrivate: 0 }); expect(h.text).not.toMatch(/127\.0\.0\.1|chat-small|sales/);
    expect((await model.call('GET', '/health')).text).not.toMatch(/answers|model/);
  });
  it('a model that does not answer falls back to the extracted passages, as on the command line, and says so', async () => {
    const k = unreachable.key(['sales']); const r = await unreachable.call('POST', '/v1/answer', { key: k, body: { question: Q.sales, library: 'sales' } }); expect(r.status).toBe(200);
    expect(r.json.answer.mode).toBe('extractive'); expect(r.json.answer.text).toContain('regional director'); expect(r.json.answer.note).toMatch(/answer model unreachable/); expect(r.text).not.toContain('127.0.0.1');
  });
});

describe('a sensitive library', () => {
  it('with an endpoint that is not private: extractive, the model is not asked, and the caller is told why', async () => {
    const k = sensitive.key(['sales']); const t0 = Date.now(); const r = await sensitive.call('POST', '/v1/answer', { key: k, body: { question: Q.sales, library: 'sales' } });
    expect(Date.now() - t0).toBeLessThan(5000); expect(r.status).toBe(200); expect(r.json.answer.mode).toBe('extractive'); expect(r.json.answer.note).toMatch(/marked sensitive.*no passage was sent/); expect(r.json.answer.text).toContain('regional director'); expect(r.text).not.toContain('203.0.113.7'); expect(r.text).not.toContain('remote-big');
    const l = await sensitive.call('GET', '/v1/libraries', { key: k }); expect(l.json.libraries[0].answer).toBe('extractive');
  });
  it('the same through /v1/search?answer=1 and for a question across several libraries when one of them is sensitive', async () => {
    const k = sensitive.key(['sales', 'support']); const a = await sensitive.call('GET', `/v1/search?q=${encodeURIComponent(Q.sales)}&answer=1`, { key: k }); expect(a.json.answer.mode).toBe('extractive');
    const b = await sensitive.call('POST', '/v1/answer', { key: k, body: { question: Q.support } }); expect(b.json.answer.mode).toBe('extractive'); expect(b.json.answer.note).toMatch(/marked sensitive/);
  });
  it('with a private endpoint it gets the model', async () => {
    const k = sensitivePrivate.key(['sales']); const r = await sensitivePrivate.call('POST', '/v1/answer', { key: k, body: { question: Q.sales, library: 'sales' } }); expect(r.json.answer.mode).toBe('model'); expect(chat.bodies).toHaveLength(1);
  });
  it('/v1/status counts the refused library as extractive', async () => {
    const h = await sensitive.call('GET', '/v1/status', { key: sensitive.key(['engineering', 'sales', 'support']) }); expect(h.json.level.answers).toEqual({ extractive: 1, model: 2, modelOutsidePrivate: 2 });
  });
});

/** A fake chat endpoint that answers every request with a redirect to another address, and counts what it was sent. */
class Redirector {
  hits = 0; status = 307; to = ''; private s = http.createServer((req, res) => { this.hits++; req.resume(); req.on('end', () => { res.writeHead(this.status, { location: this.to }); res.end(); }); });
  get baseUrl(): string { return `http://127.0.0.1:${(this.s.address() as AddressInfo).port}/v1`; }
  start(): Promise<void> { return new Promise((r) => this.s.listen(0, '127.0.0.1', () => r())); }
  stop(): Promise<void> { return new Promise((r) => { this.s.close(() => r()); this.s.closeAllConnections(); }); }
}

describe('the answer endpoint never redirects the passages to another host', () => {
  it('a private endpoint of a sensitive library that answers 307 (or 301, 302, 308) with another address: the second host receives nothing and the answer is extractive, with one plain sentence', async () => {
    const target = new FakeChat(); await target.start(); const red = new Redirector(); await red.start();
    const s = await serve({ config: (c) => ({ ...c, answer: { provider: 'openai-compatible', baseUrl: red.baseUrl, model: 'chat-small' }, corpora: c.corpora.map((x) => (x.id === 'sales' ? { ...x, sensitive: true } : x)) }) });
    try {
      const k = s.key(['sales']);
      for (const status of [307, 308, 301, 302]) {
        red.status = status; red.to = `${target.baseUrl}/chat/completions`; red.hits = 0;
        const r = await s.call('POST', '/v1/answer', { key: k, body: { question: Q.sales, library: 'sales' } }); expect(r.status, String(status)).toBe(200);
        expect(r.json.answer.mode).toBe('extractive'); expect(r.json.answer.text).toContain('regional director'); expect(r.json.answer.note).toBe('answer model unreachable (the endpoint answered with a redirect, which is never followed); showing the extracted passages');
        expect(red.hits).toBe(1); expect(target.bodies, `after a ${status}`).toHaveLength(0);   // (the second host was never sent a passage)
        expect(r.text).not.toContain(target.baseUrl); expect(r.text).not.toContain(red.baseUrl);
      }
    } finally { await s.stop(); await red.stop(); await target.stop(); }
  });
  it('the request is made with redirect: "error" (the same rule as the embedding and page-reading clients)', async () => {
    let init: RequestInit | undefined; const fetchFn = (async (_u: unknown, i?: RequestInit) => { init = i; return new Response(JSON.stringify({ choices: [{ message: { content: 'ok [1]' } }] }), { status: 200 }); }) as typeof fetch;
    const hit = { n: 1, corpus: 'x', file: '/a.md', rel: 'a.md', heading: '', start: 1, end: 2, text: 'A sentence long enough to be quoted here.', score: 1, via: ['bm25'], cover: 1 } as any;
    const a = await makeAnswer('q', [hit], { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', model: 'm' }, {}, fetchFn); expect(a.mode).toBe('model'); expect(init?.redirect).toBe('error');
  });
  it('an address that does not parse is not echoed back in the note', async () => {
    const bad = await serve({ config: (c) => ({ ...c, answer: { provider: 'openai-compatible', baseUrl: 'not a url, secret-config-text', model: 'm' } }) });
    try { const r = await bad.call('POST', '/v1/answer', { key: bad.key(['sales']), body: { question: Q.sales, library: 'sales' } }); expect(r.status).toBe(200); expect(r.json.answer.mode).toBe('extractive'); expect(r.json.answer.note).toBe('answer model unreachable (the endpoint address is not a valid URL); showing the extracted passages'); expect(r.text).not.toMatch(/secret-config-text|not a url/); }
    finally { await bad.stop(); }
  });
  it('a refused connection says only that the connection failed', async () => {
    const k = unreachable.key(['sales']); const r = await unreachable.call('POST', '/v1/answer', { key: k, body: { question: Q.sales, library: 'sales' } }); expect(r.json.answer.note).toBe('answer model unreachable (the connection failed); showing the extracted passages');
  });
});
