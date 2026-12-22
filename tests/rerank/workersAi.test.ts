// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.1: `rerank.provider: "workers-ai"` (`POST {baseUrl}/{model}` with `{ query, contexts: [{ text }] }`), and the two order settings `blendBy` and `keepFused`. A fake reranker and the fake embedding server on
// 127.0.0.1; the default address is only checked through a fetch stand-in. Nothing leaves the machine.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { LibrarianConfig, RerankConfig } from '../../src/config.js';
import { doctorReportAsync, formatDoctor } from '../../src/doctor.js';
import { embedIndex } from '../../src/neural.js';
import { arrangeWindow, blendValues, parseWorkersAiScores, rerankScores, resolveRerank, type RerankSettings } from '../../src/rerank.js';
import { SIMILARITY, type Hit } from '../../src/retrieve.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { resetCaches } from '../../src/store.js';
import { fakeVector, FakeEmbeddingServer } from '../embedding/fakeEmbeddingServer.js';
import { makeFx, type Fx } from '../embedding/fixture.js';
import { KEY, makeRx, Q, rels, type Rx, type Spec } from './fixture.js';

const MODEL = '@cf/baai/bge-reranker-base';
interface Seen { url: string; auth: string | undefined; body: { query?: string; contexts?: Array<{ text: string }> } }
class FakeWorkers {
  seen: Seen[] = []; status = 200; wrap = true; delayMs = 0; raw: string | undefined;
  scores: (n: number, texts: string[]) => number[] = (n) => Array.from({ length: n }, (_, i) => (i + 1) / (n + 1));
  private s!: http.Server;
  async start(): Promise<this> {
    this.s = http.createServer((req, res) => {
      let data = ''; req.on('data', (d) => { data += d; }); req.on('end', () => {
        const body = JSON.parse(data) as Seen['body']; this.seen.push({ url: req.url ?? '', auth: req.headers.authorization, body });
        setTimeout(() => {
          if (this.status !== 200) { res.writeHead(this.status).end(`refused ${req.headers.authorization ?? ''}`); return; }
          if (this.raw !== undefined) { res.writeHead(200).end(this.raw); return; }
          const texts = (body.contexts ?? []).map((c) => c.text);
          const response = this.scores(texts.length, texts).map((score, id) => ({ id, score })).sort((a, b) => b.score - a.score);
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(this.wrap ? { result: { response }, success: true, errors: [], messages: [] } : { response }));
        }, this.delayMs);
      });
    });
    await new Promise<void>((r) => this.s.listen(0, '127.0.0.1', r)); return this;
  }
  get baseUrl(): string { return `http://127.0.0.1:${(this.s.address() as AddressInfo).port}/ai/run`; }
  reset(): void { this.seen = []; this.status = 200; this.wrap = true; this.delayMs = 0; this.raw = undefined; this.scores = (n) => Array.from({ length: n }, (_, i) => (i + 1) / (n + 1)); }
  stop(): Promise<void> { return new Promise((r) => { this.s.close(() => r()); this.s.closeAllConnections(); }); }
}

const fake = new FakeWorkers(); const embed = new FakeEmbeddingServer(); let scratch: string;
beforeAll(async () => { await fake.start(); await embed.start(); scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-workers-'))); });
afterAll(async () => { await fake.stop(); await embed.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { fake.reset(); embed.resetCounters(); resetCaches(); });

const ACCOUNT = 'acct0123456789';
const block = (more: Record<string, unknown> = {}): RerankConfig => ({ provider: 'workers-ai', model: MODEL, accountId: ACCOUNT, apiKeyEnv: 'RERANK_KEY', private: false, ...more } as RerankConfig);
const resolve = (b: RerankConfig, env: NodeJS.ProcessEnv = {}, sensitive = false) => resolveRerank({ corpora: [], rerank: b }, [{ sensitive }], env);
const settings = (b: RerankConfig): RerankSettings => { const r = resolve(b); if (r.kind !== 'on') throw new Error(JSON.stringify(r)); return r.s; };
const rx = (rerank: Record<string, unknown> = {}, spec: Spec = {}): Rx => makeRx(scratch, fake.baseUrl, { ...spec, rerank: { provider: 'workers-ai', model: MODEL, ...rerank } });

describe('the settings', () => {
  it('the default address holds the account; the endpoint is outside every private network', () => {
    expect(settings(block())).toMatchObject({ provider: 'workers-ai', baseUrl: `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run`, host: 'api.cloudflare.com', private: false, model: MODEL, topN: 24, blend: 0.5, maxChars: 2000, timeoutMs: 6000 });
    expect(settings(block())).not.toHaveProperty('blendBy'); expect(settings(block())).not.toHaveProperty('keepFused');
  });
  it('the account may come from a variable, or not be needed with a baseUrl of its own', () => {
    expect(resolve(block({ accountId: undefined, accountIdEnv: 'ACC' }), { ACC: ACCOUNT })).toMatchObject({ kind: 'on', s: { baseUrl: expect.stringContaining(`/accounts/${ACCOUNT}/ai/run`) } });
    expect(resolve(block({ accountId: undefined, baseUrl: 'http://127.0.0.1:9/ai/run/', private: true }))).toMatchObject({ kind: 'on', s: { baseUrl: 'http://127.0.0.1:9/ai/run', private: true } });
    expect(resolve(block({ baseUrl: 'http://127.0.0.1:9/a/{accountId}/run' }))).toMatchObject({ kind: 'on', s: { baseUrl: `http://127.0.0.1:9/a/${ACCOUNT}/run` } });
  });
  it('refuses what cannot work, and never names the account', () => {
    const bad = (more: Record<string, unknown>, e: NodeJS.ProcessEnv = {}): string => { const r = resolve(block(more), e); return r.kind === 'invalid' ? r.reason : r.kind; };
    expect(bad({ accountId: undefined })).toMatch(/accountId \(or accountIdEnv/); expect(bad({ accountId: undefined, accountIdEnv: 'ACC' })).toBe('the variable named in accountIdEnv is not set');
    expect(bad({ accountId: undefined, accountIdEnv: 'not a name' })).toBe('accountIdEnv must be the NAME of an environment variable');
    expect(bad({ accountId: '../x' })).toBe('the account id must be 1 to 64 letters, digits, "-" or "_"');
    expect(bad({ model: undefined })).toMatch(/model is required for the "workers-ai" provider/);
    for (const model of ['a?x=1', '../secret', '@cf/../x', 'a b', 'm#x']) expect(bad({ model }), model).toMatch(/model must be a model name/);
    expect(bad({ blendBy: 'score' })).toBe('blendBy must be "rank" or "similarity"'); for (const keepFused of [-1, 21, 1.5]) expect(bad({ keepFused })).toBe('keepFused must be a whole number between 0 and 20');
    expect(bad({ topN: 1 })).toBe('topN must be a whole number between 2 and 50');
  });
  it('the same privacy rule as the other endpoints', () => {
    expect(resolve(block({ private: undefined }))).toMatchObject({ kind: 'invalid', refusal: true });
    expect(resolve(block(), {}, true)).toMatchObject({ kind: 'invalid', refusal: true, reason: expect.stringContaining('marked sensitive') });
    expect(resolve(block({ baseUrl: 'http://rerank.example.invalid/ai/run' }))).toMatchObject({ kind: 'invalid', refusal: true, reason: expect.stringContaining('needs https') });
    expect(resolveRerank({ corpora: [], rerank: block() }, [], { LIBRARIAN_NO_RERANK: '1' })).toMatchObject({ kind: 'off' });
  });
});

describe('the request and the reply', () => {
  it('POSTs to {baseUrl}/{model} of the default address with the key in a header only', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ result: { response: [{ id: 1, score: 0.9 }, { id: 0, score: 0.1 }] }, success: true })); }) as unknown as typeof fetch;
    expect(await rerankScores(settings(block()), 'q', ['one', 'two'], { env: { RERANK_KEY: KEY } as NodeJS.ProcessEnv, fetchFn })).toEqual([0.1, 0.9]);
    expect(calls[0]!.url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${MODEL}`);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ query: 'q', contexts: [{ text: 'one' }, { text: 'two' }] });
    expect((calls[0]!.init.headers as Record<string, string>)['authorization']).toBe(`Bearer ${KEY}`); expect(calls[0]!.init.redirect).toBe('error');
  });
  it('reads the wrapped and the bare reply, and holds both to one score for each passage', () => {
    const rows = [{ id: 1, score: -2 }, { id: 0, score: 3 }];
    expect(parseWorkersAiScores({ result: { response: rows } }, 2)).toEqual([3, -2]); expect(parseWorkersAiScores({ response: rows }, 2)).toEqual([3, -2]);
    expect(() => parseWorkersAiScores({ success: false, result: null }, 2)).toThrow('the request failed');
    expect(() => parseWorkersAiScores({ result: {} }, 2)).toThrow('no list of scores');
    expect(() => parseWorkersAiScores({ response: rows.slice(1) }, 2)).toThrow('1 scores for 2 passages');
    expect(() => parseWorkersAiScores({ response: [rows[0], { id: 7, score: 1 }] }, 2)).toThrow('not sent');
  });
  it('a search sends each passage cut to maxChars and orders by the scores', async () => {
    const f = rx({ blend: 1, maxChars: 120 }); const r = await f.lib().searchAsync(Q, { k: 6 });
    expect(r.rerank).toEqual({ state: 'ok', order: 'blend', blend: 1, candidates: 8 }); expect(r.note).toBeUndefined();
    expect(fake.seen[0]!.url).toBe(`/ai/run/${MODEL}`); expect(fake.seen[0]!.auth).toBe(`Bearer ${KEY}`); expect(fake.seen[0]!.body.query).toBe(Q);
    expect(fake.seen[0]!.body.contexts).toHaveLength(8); for (const c of fake.seen[0]!.body.contexts!) { expect(c.text.length).toBeLessThanOrEqual(120); expect(Object.keys(c)).toEqual(['text']); }
    expect(r.hits[0]!.rerankScore).toBeCloseTo(8 / 9, 4);
  });
  it.each([['an HTTP error', () => { fake.status = 500; }], ['refused credentials', () => { fake.status = 401; }], ['not JSON', () => { fake.raw = '<html>'; }], ['a failed request', () => { fake.raw = '{"success":false}'; }], ['too slow', () => { fake.delayMs = 600; }]])('%s: the fused order is kept and the key is nowhere', async (_name, break_) => {
    const f = rx({ timeoutMs: 300 }); const good = await rx({ blend: 0 }).lib().searchAsync(Q, { k: 6 }); fake.reset(); break_();
    const r = await f.lib().searchAsync(Q, { k: 6 });
    expect(rels(r.hits)).toEqual(rels(good.hits)); expect(r.rerank).toMatchObject({ state: 'failed', order: 'fused' }); expect(r.note).toContain('the fused order is kept'); expect(JSON.stringify(r)).not.toContain(KEY);
  });
  it('doctor and status name the host and the model, never the account or the key', async () => {
    const f = rx({ accountId: ACCOUNT, baseUrl: fake.baseUrl + '/{accountId}', blendBy: 'similarity', keepFused: 0 });
    const d = formatDoctor(await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home })); const s = formatStatus(libraryStatus(f.home, { env: f.env }, f.cfg()));
    for (const t of [d, s]) { expect(t).toContain(MODEL + ' at 127.0.0.1:'); expect(t).toContain('blend 0.5 of meaning similarity and reranker score, first 0 of the fused order always kept'); expect(t).not.toContain(ACCOUNT); expect(t).not.toContain(KEY); }
    expect(d).toContain('rerank ok'); expect(fake.seen[0]!.url).toBe(`/ai/run/${ACCOUNT}/${MODEL}`);
  });
});

describe('the order', () => {
  it('blendValues: (1 - blend) * similarity + blend * score, as they come', () => {
    const sim = [0.9, 0.2, 0.6, 0]; const sc = [0.1, 0.95, 0.6, 0.99];
    expect(blendValues(sim, sc, 0.5)).toEqual([2, 1, 0, 3]);   // 0.6, 0.575, 0.5, 0.495
    expect(blendValues(sim, sc, 0)).toEqual([0, 2, 1, 3]); expect(blendValues(sim, sc, 1)).toEqual([3, 1, 2, 0]);
    expect(blendValues([0.5, 0.5], [0.5, 0.5], 0.5)).toEqual([0, 1]);
  });
  it('keepFused: how many of the fused order are always kept (default 3)', () => {
    const order = [5, 4, 3, 2, 1, 0];
    expect(arrangeWindow(order, 6, 4)).toEqual([5, 4, 1, 0]); expect(arrangeWindow(order, 6, 4, 0)).toEqual([5, 4, 3, 2]); expect(arrangeWindow(order, 6, 6, 1)).toEqual([5, 4, 3, 2, 1, 0]);
  });

  const Q2 = 'who counts everyone when the alarm sounds';
  const INVENTED = ['The floor warden counts everyone when the alarm sounds.', 'When the alarm sounds the doors of the store are closed.', 'Everyone signs the visitor book at the front desk.', 'The alarm panel is tested on the first Monday.', 'Counts of stock are made at the end of the month.'];
  const world = async (more: Record<string, unknown>, depth = 24): Promise<{ f: Fx; cfg: LibrarianConfig }> => {
    const f = makeFx(scratch, embed.baseUrl, { embedding: { quantize: 'float32', semanticMin: -1, depth } });
    INVENTED.forEach((t, i) => fs.writeFileSync(path.join(f.docs, `extra${i}.md`), `# Note ${i}\n\n${t}\n`));
    const cfg: LibrarianConfig = { ...f.cfg(), rerank: { provider: 'workers-ai', baseUrl: fake.baseUrl, model: MODEL, ...more } };
    await embedIndex(cfg.corpora[0]!, cfg, f.store, f.env); return { f, cfg };
  };
  /** the reranker likes the passages in an order of its own, whatever the search thought */
  const likes = (_n: number, texts: string[]): number[] => texts.map((t) => (/visitor book/.test(t) ? 0.97 : /stock/.test(t) ? 0.6 : /floor warden/.test(t) ? 0.55 : 0.05));
  const search = async (cfg: LibrarianConfig, env: NodeJS.ProcessEnv, k = 8) => (await import('../../src/library.js')).openLibrary(cfg, env).searchAsync(Q2, { k });

  it('blendBy "similarity" with keepFused 0 is 0.5 * cosine + 0.5 * score exactly', async () => {
    const { f, cfg } = await world({ blendBy: 'similarity', keepFused: 0 }); fake.scores = likes;
    const r = await search(cfg, f.env);
    expect(r.rerank).toMatchObject({ state: 'ok', order: 'blend', blendBy: 'similarity' }); expect(r.note).toBeUndefined();
    const cos = (a: number[], b: number[]): number => { let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { ab += a[i]! * b[i]!; aa += a[i]! ** 2; bb += b[i]! ** 2; } return ab / Math.sqrt(aa * bb); };
    for (const h of r.hits) expect(h[SIMILARITY]!).toBeCloseTo(cos(fakeVector(Q2, 512, 'fake-a'), fakeVector(`${h.heading}\n${h.text}`, 512, 'fake-a')), 2);
    const totals = r.hits.map((h: Hit) => 0.5 * h[SIMILARITY]! + 0.5 * h.rerankScore!);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
    expect(JSON.stringify(r.hits)).not.toContain('similarity');   // carried on the hit, in no output
  });
  it('a passage the meaning leg did not score counts 0', async () => {
    const { f, cfg } = await world({ blendBy: 'similarity', keepFused: 0 }, 1); fake.scores = likes;
    const r = await search(cfg, f.env); const sims = r.hits.map((h) => h[SIMILARITY]);
    expect(sims.filter((x) => x! > 0)).toHaveLength(1); expect(sims.filter((x) => x === 0).length).toBeGreaterThan(0);
  });
  it('by default the ranks are blended and the hits carry no similarity', async () => {
    const { f, cfg } = await world({}); fake.scores = likes; const r = await search(cfg, f.env);
    expect(r.rerank).not.toHaveProperty('blendBy'); for (const h of r.hits) expect(h[SIMILARITY]).toBeUndefined();
  });
  it('without a neural leg, "similarity" blends the ranks and says so', async () => {
    const base = await rx().lib().searchAsync(Q, { k: 6 }); const r = await rx({ blendBy: 'similarity' }).lib().searchAsync(Q, { k: 6 });
    expect(rels(r.hits)).toEqual(rels(base.hits)); expect(r.rerank).not.toHaveProperty('blendBy'); expect(r.note).toContain('no meaning similarity for these passages');
  });
});
