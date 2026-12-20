// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// What `status`, `doctor` and the level report say about reranking, with and without a block: `status` never calls the endpoint, `doctor` makes ONE tiny request and only when a valid block is configured and not switched
// off, the sentence about reranking at the highest level is true in every state, a failing reranker never changes `ok` or the exit code, and the key is never printed.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { doctorExitCode, doctorReport, doctorReportAsync, formatDoctor, PROBE_QUERY } from '../../src/doctor.js';
import { levelDetails } from '../../src/levelReport.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { FakeRerankServer } from './fakeRerankServer.js';
import { KEY, makeRx, type Rx, type Spec } from './fixture.js';

let scratch: string; const server = new FakeRerankServer();
beforeAll(async () => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-rerank-report-')); await server.start(); });
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { server.mode = 'ok'; server.shape = 'cohere'; server.reset(); });
const rx = (spec: Spec = {}): Rx => makeRx(scratch, server.baseUrl, spec);

describe('status: nothing is called', () => {
  it('a configured block is reported from the configuration alone: the host, the model, whether it is private, the settings, whether the key variable is set', () => {
    const f = rx({ rerank: {} }); const s = libraryStatus(f.home, { env: f.env, builtinDir: null }, f.cfg());
    expect(s.rerank).toEqual({ state: 'configured', provider: 'cohere-compatible', host: `127.0.0.1:${server.port}`, private: true, model: 'fake-rr', topN: 24, blend: 0.5, maxChars: 2000, timeoutMs: 6000, keySet: true });
    expect(server.requests).toBe(0);
    const text = formatStatus(s); expect(text).toContain(`rerank configured  fake-rr at 127.0.0.1:${server.port} (top 24 passages of at most 2000 characters, blend 0.5); the endpoint is not probed here (nexus-librarian doctor)`);
    expect(text).not.toContain(KEY); expect(JSON.stringify(s)).not.toContain(KEY);
  });
  it('says when the variable named in apiKeyEnv is not set, when the block is invalid, and when it is switched off', () => {
    const noKey = rx({ rerank: {}, env: { RERANK_KEY: '' } }); expect(formatStatus(libraryStatus(noKey.home, { env: noKey.env, builtinDir: null }, noKey.cfg()))).toContain('; the variable named in apiKeyEnv is not set');
    const bad = rx({ rerank: { topN: 99 } }); const b = libraryStatus(bad.home, { env: bad.env, builtinDir: null }, bad.cfg()); expect(b.rerank).toMatchObject({ state: 'invalid', reason: expect.stringContaining('topN must be') }); expect(formatStatus(b)).toContain('rerank invalid: the settings cannot be used: topN must be');
    const off = rx({ rerank: {}, env: { LIBRARIAN_NO_RERANK: '1' } }); const o = libraryStatus(off.home, { env: off.env, builtinDir: null }, off.cfg()); expect(o.rerank).toMatchObject({ state: 'off' }); expect(formatStatus(o)).toContain('rerank off: switched off with LIBRARIAN_NO_RERANK=1');
    const pub = rx({ rerank: { baseUrl: 'https://rerank.example.com' } }); expect(libraryStatus(pub.home, { env: pub.env, builtinDir: null }, pub.cfg()).rerank).toMatchObject({ state: 'invalid', host: 'rerank.example.com' });
    const sens = rx({ rerank: { baseUrl: 'https://rerank.example.com', private: false }, corpus: { sensitive: true } }); expect(libraryStatus(sens.home, { env: sens.env, builtinDir: null }, sens.cfg()).rerank).toMatchObject({ state: 'invalid', reason: expect.stringContaining('marked sensitive') });
  });
  it('with no block there is no `rerank` key and no rerank line, and the level report is what it always was', () => {
    const f = rx({ rerank: null }); const s = libraryStatus(f.home, { env: f.env, builtinDir: null }, f.cfg()); expect(Object.keys(s)).not.toContain('rerank'); expect(formatStatus(s)).not.toMatch(/^\s*rerank /m); expect(formatStatus(s)).not.toMatch(/reranking/);
  });
});

describe('doctor: one tiny request, only when configured', () => {
  it('the synchronous report never calls the endpoint (it says configured); the asynchronous one makes ONE request: the fixed question and two short passages', async () => {
    const f = rx({ rerank: {} }); const sync = doctorReport(f.cfg(), { env: f.env, cwd: f.home, all: true }); expect(sync.rerank).toMatchObject({ state: 'configured' }); expect(server.requests).toBe(0);
    const r = await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home, all: true });
    expect(server.requests).toBe(1); const b = server.seen[0]!.body; expect(b['query']).toBe(PROBE_QUERY); expect((b['documents'] as string[]).length).toBe(2); expect(b['top_n']).toBe(2); expect(server.seen[0]!.auth).toBe(`Bearer ${KEY}`);
    expect(r.rerank).toMatchObject({ state: 'ok', host: `127.0.0.1:${server.port}`, private: true, model: 'fake-rr', probe: { state: 'ok' } }); expect(doctorExitCode(r)).toBe(0);
    const text = formatDoctor(r); expect(text).toMatch(new RegExp(`rerank ok +\\s*\\d+ ms  fake-rr at 127\\.0\\.0\\.1:${server.port} \\(top 24 passages of at most 2000 characters, blend 0\\.5\\)`));
    expect(text).not.toContain(KEY); expect(JSON.stringify(r)).not.toContain(KEY);
  });
  it('the tei shape is probed with { query, texts }', async () => {
    server.shape = 'tei'; const f = rx({ rerank: { provider: 'tei', model: undefined } }); const r = await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home }); expect(r.rerank?.state).toBe('ok'); expect(Array.isArray(server.seen[0]!.body['texts'])).toBe(true);
  });
  it.each([['status500', 'error', /HTTP 500/], ['notjson', 'error', /not JSON/], ['short', 'error', /scores for 2 passages/], ['status401', 'error', /refused the credentials/]] as const)('a reranker that fails (%s) shows `%s` and the fused order line, and changes neither `ok` nor the exit code', async (mode, state, re) => {
    server.mode = mode; const f = rx({ rerank: {} }); const r = await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home });
    expect(r.rerank).toMatchObject({ state, probe: { state: 'error', message: expect.stringMatching(re) } }); expect(r.ok).toBe(true); expect(doctorExitCode(r)).toBe(0);
    expect(formatDoctor(r)).toMatch(/rerank error +\s*\d+ ms  .*: results keep the fused order\./); expect(JSON.stringify(r)).not.toContain(KEY);
  });
  it('a timeout is shown as one', async () => {
    server.mode = 'slow'; server.delayMs = 3000; const f = rx({ rerank: { timeoutMs: 250 } }); const t0 = Date.now(); const r = await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home });
    expect(Date.now() - t0).toBeLessThan(2500); expect(r.rerank).toMatchObject({ state: 'timeout', probe: { state: 'timeout' } }); expect(formatDoctor(r)).toMatch(/rerank timeout/);
  });
  it('no request when the block is invalid, refused, or switched off; and none at all without a block (no `rerank` key either)', async () => {
    for (const spec of [{ rerank: { blend: 5 } }, { rerank: { baseUrl: 'https://rerank.example.com' } }, { rerank: {}, env: { LIBRARIAN_NO_RERANK: '1' } }] as Spec[]) {
      server.reset(); const f = rx(spec); const r = await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home }); expect(server.requests).toBe(0); expect(r.rerank?.state === 'invalid' || r.rerank?.state === 'off').toBe(true); expect(r.ok).toBe(true);
    }
    server.reset(); const none = rx({ rerank: null }); const r = await doctorReportAsync(none.cfg(), { env: none.env, cwd: none.home }); expect(server.requests).toBe(0); expect(Object.keys(r)).not.toContain('rerank'); expect(formatDoctor(r)).not.toMatch(/^\s*rerank /m); expect(formatDoctor(r)).not.toMatch(/reranking/);
  });
});

describe('the level report sentence about reranking is true in every state', () => {
  const answer = { provider: 'openai-compatible' as const, baseUrl: 'http://127.0.0.1:1/v1', model: 'm' };
  const at2 = (rerank?: 'on' | 'not-working') => levelDetails({ corpora: [], answer }, {}, { id: 'x', level: { level: 2, note: 'n' }, semanticOff: false, engine: 'auto', sgrep: 'ok', hasEmbeddingBlock: true, neural: { state: 'ok' }, ...(rerank ? { rerank } : {}) }).nextLevel;
  it('no block: the sentence it always was; on: reranking is on; not working: it says so and points at the rerank line', () => {
    expect(at2()).toBe('none: this is the highest level this package has (no reranking and no entity graph).');
    expect(at2('on')).toBe('none: this is the highest level this package has (reranking is on; no entity graph).');
    expect(at2('not-working')).toBe('none: this is the highest level this package has (reranking is configured but not working: see the rerank line; no entity graph).');
  });
  it('the sentences of the other steps do not change with a block', () => {
    const l1 = (rerank?: 'on') => levelDetails({ corpora: [] }, {}, { id: 'x', level: { level: 1, note: 'n' }, semanticOff: false, engine: 'auto', sgrep: 'absent', hasEmbeddingBlock: false, ...(rerank ? { rerank } : {}) }).nextLevel; expect(l1('on')).toBe(l1());
  });
  it('doctor and status give each library the sentence that is true for the state their report shows', async () => {
    const f = rx({ rerank: {}, extra: { answer, embedding: { baseUrl: 'http://127.0.0.1:9/v1', model: 'e' } } });
    const s = libraryStatus(f.home, { env: f.env, builtinDir: null }, f.cfg()); expect(s.libraries[0]!.level).toBe(1);   // (no vectors built: level 1, whose next step is about embeddings, not reranking)
    expect(s.libraries[0]!.nextLevel).not.toMatch(/rerank/i);
  });
});
