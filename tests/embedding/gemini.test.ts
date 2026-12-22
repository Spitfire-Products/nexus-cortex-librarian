// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.0: `provider: "gemini"` (Google's own embedding methods, with task types and the document's title), the task mode recorded with the vectors, and `index` waiting out a rate limit. A fake of the two methods on
// 127.0.0.1; nothing leaves the machine.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { doctorReportAsync, formatDoctor } from '../../src/doctor.js';
import { embedQuery, embedTexts, resolveEmbedding, retryAfterOf, type EmbeddingSettings } from '../../src/embed.js';
import { embedIndex, neuralReport, rateLimitLine, type RateLimitWait } from '../../src/neural.js';
import { openLibrary } from '../../src/library.js';
import type { Chunk } from '../../src/chunk.js';
import { documentTitles, firstMarkdownHeading, titleFromName } from '../../src/embedTitle.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { chunkKeys, readVectors } from '../../src/vectors.js';
import { fakeVector, FakeEmbeddingServer } from './fakeEmbeddingServer.js';
import { KEY, makeFx, PARAPHRASE, w, type Fx, type Spec } from './fixture.js';

interface Seen { url: string; headers: http.IncomingHttpHeaders; body: any }
/** `plan` decides the answer of request number n (1 = the first): a status with headers and a body, or nothing = embeddings. */
class FakeGemini {
  seen: Seen[] = []; plan: (n: number) => { status: number; headers?: Record<string, string>; body?: string } | undefined = () => undefined; private s!: http.Server;
  async start(): Promise<this> {
    this.s = http.createServer((req, res) => {
      let raw = ''; req.on('data', (d) => { raw += d; }); req.on('end', () => {
        const body = JSON.parse(raw); this.seen.push({ url: req.url ?? '', headers: req.headers, body });
        const bad = this.plan(this.seen.length); if (bad) { res.writeHead(bad.status, bad.headers ?? {}).end(bad.body ?? 'no'); return; }
        const vec = (c: { parts: Array<{ text: string }> }, size: number | undefined): { values: number[] } => ({ values: fakeVector(c.parts[0]!.text, size ?? 512) });
        const out = /:batchEmbedContents$/.test(req.url ?? '') ? { embeddings: body.requests.map((r: any) => vec(r.content, r.outputDimensionality)) } : { embedding: vec(body.content, body.outputDimensionality) };
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
      });
    });
    await new Promise<void>((r) => this.s.listen(0, '127.0.0.1', r)); return this;
  }
  get baseUrl(): string { return `http://127.0.0.1:${(this.s.address() as AddressInfo).port}/v1beta`; }
  reset(): void { this.seen = []; this.plan = () => undefined; }
  stop(): Promise<void> { return new Promise((r) => { this.s.close(() => r()); this.s.closeAllConnections(); }); }
}

const gem = new FakeGemini(); const other = new FakeEmbeddingServer(); let scratch: string;
beforeAll(async () => { await gem.start(); await other.start(); scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-gemini-'))); });
afterAll(async () => { await gem.stop(); await other.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { gem.reset(); other.resetCounters(); resetCaches(); });

const fx = (embedding: Record<string, unknown> = {}, spec: Spec = {}): Fx => makeFx(scratch, gem.baseUrl, { ...spec, embedding: { provider: 'gemini', model: 'gemini-embedding-001', ...embedding } });
const settings = (f: Fx): EmbeddingSettings => { const r = resolveEmbedding(f.cfg(), f.corpus(), f.env); if (r.kind !== 'on') throw new Error(JSON.stringify(r)); return r.s; };
const index = (f: Fx, o: Parameters<typeof embedIndex>[4] = {}) => embedIndex(f.corpus(), f.cfg(), f.store, f.env, o);
const meta = (f: Fx) => { const r = readVectors(f.store, 'handbook'); if (r.state !== 'ok') throw new Error(r.state); return r.set.meta; };
const passageKeys = (f: Fx): string[] => chunkKeys(f.corpus(), f.store, buildIndex(f.corpus(), f.store).chunks).sort();

describe('the settings', () => {
  const resolve = (embedding: Record<string, unknown>, corpus: Record<string, unknown> = {}) => resolveEmbedding({ corpora: [], embedding: { provider: 'gemini', model: 'gemini-embedding-001', ...embedding } }, { id: 'x', paths: [], ...corpus }, {});
  it('needs no baseUrl: the API\'s own address, outside every private network', () => {
    expect(resolve({})).toMatchObject({ kind: 'on', s: { provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', host: 'generativelanguage.googleapis.com', private: false, rateLimitWaitMs: 600000 } });
  });
  it('a block changed over from the OpenAI-compatible address of the same API still works; a model may be written with models/', () => {
    expect(resolve({ baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'models/gemini-embedding-001' })).toMatchObject({ kind: 'on', s: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-embedding-001' } });
    expect(resolve({ baseUrl: 'http://127.0.0.1:9/proxy/openai' })).toMatchObject({ kind: 'on', s: { baseUrl: 'http://127.0.0.1:9/proxy/openai' } });
  });
  it('refuses what cannot work', () => {
    const bad = (e: Record<string, unknown>): string => { const r = resolve(e); return r.kind === 'invalid' ? r.reason : r.kind; };
    expect(bad({ model: 'gemini-embedding-2' })).toMatch(/takes no task type/); expect(bad({ batch: 101 })).toBe('batch must be at most 100 for provider "gemini"'); expect(resolve({ batch: 100 }).kind).toBe('on');
    for (const v of [-1, 86400001, '600']) expect(bad({ rateLimitWaitMs: v })).toBe('rateLimitWaitMs must be between 0 and 86400000');
    expect(resolve({}, { sensitive: true })).toMatchObject({ kind: 'invalid', refusal: true });
  });
});

describe('the requests', () => {
  it('passages: batchEmbedContents with the document task type, the title and the size; the key in a header only', async () => {
    const s = settings(fx({ dimensions: 64 }));
    const v = await embedTexts(s, ['one text', 'two texts', 'x'.repeat(9000)], { env: { FAKE_EMBED_KEY: KEY } as NodeJS.ProcessEnv, timeoutMs: 5000, titles: ['First', undefined, 'T'.repeat(250)] });
    expect(v).toHaveLength(3); expect(v[0]).toHaveLength(64);
    const r = gem.seen[0]!; expect(r.url).toBe('/v1beta/models/gemini-embedding-001:batchEmbedContents'); expect(r.url).not.toContain(KEY);
    expect(r.headers['x-goog-api-key']).toBe(KEY); expect(r.headers['authorization']).toBeUndefined();
    expect(r.body.requests[0]).toEqual({ model: 'models/gemini-embedding-001', content: { parts: [{ text: 'one text' }] }, taskType: 'RETRIEVAL_DOCUMENT', title: 'First', outputDimensionality: 64 });
    expect(r.body.requests[1]).not.toHaveProperty('title'); expect(r.body.requests[2].content.parts[0].text).toHaveLength(8000); expect(r.body.requests[2].title).toHaveLength(200);
  });
  it('a question: embedContent with the query task type and no title', async () => {
    await embedQuery(settings(fx({ queryPrefix: 'q: ' })), 'where is the bench', { env: {} as NodeJS.ProcessEnv });
    expect(gem.seen[0]!.url).toBe('/v1beta/models/gemini-embedding-001:embedContent'); expect(gem.seen[0]!.body).toEqual({ content: { parts: [{ text: 'q: where is the bench' }] }, taskType: 'RETRIEVAL_QUERY' });
  });
  it('a reply that is not an embedding list is an error', async () => {
    gem.plan = () => ({ status: 200, body: '{"embeddings":[{}]}' });
    await expect(embedTexts(settings(fx()), ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 5000 })).rejects.toMatchObject({ message: 'the endpoint returned an embedding that is not a list of numbers' });
  });
});

describe('a library indexed with task types', () => {
  it('sends each passage with its document\'s title, records the mode, and questions find it', async () => {
    const f = fx(); w(path.join(f.docs, 'saw.md'), '---\ntitle: "Bandsaw checks"\n---\n\n# Blade\n\nLook at the blade guide and the tension gauge before cutting stock.\n');
    const r = await index(f); expect(r.state).toBe('embedded');
    const sent = gem.seen.flatMap((x) => x.body.requests) as Array<{ title: string; taskType: string; content: { parts: Array<{ text: string }> } }>;
    expect(sent.every((x) => x.taskType === 'RETRIEVAL_DOCUMENT')).toBe(true);
    expect(sent.find((x) => x.content.parts[0]!.text.includes('blade guide'))!.title).toBe('Bandsaw checks');   // the front matter's title
    expect(sent.find((x) => x.content.parts[0]!.text.includes('personal lock'))!.title).toBe('Lockout tagout');   // else the first heading (0.13.1)
    expect(meta(f)).toMatchObject({ provider: 'gemini', task: { document: 'RETRIEVAL_DOCUMENT', query: 'RETRIEVAL_QUERY' }, model: 'gemini-embedding-001' });
    gem.reset(); const got = await openLibrary(f.cfg(), f.env).searchAsync(PARAPHRASE);
    expect(got.note).toBeUndefined(); expect(got.hits[0]!.rel).toBe('fire.md'); expect(got.hits[0]!.via).toContain('semantic'); expect(gem.seen[0]!.body.taskType).toBe('RETRIEVAL_QUERY');
    gem.reset(); expect((await index(f)).state).toBe('up-to-date'); expect(gem.seen).toHaveLength(0);
  });
  it('the title a metadata block read comes first', async () => {
    const f = fx(); const file = path.join(f.home, '.cortex/corpora.json'); w(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), metadata: { sources: ['sidecar'] } }));
    w(path.join(f.docs, 'fire.md.meta.json'), JSON.stringify({ title: 'Fire drill of the north hall' }));
    const { metaCorpus } = await import('../../src/metaPhase.js'); buildIndex(f.corpus(), f.store); await metaCorpus(f.corpus(), f.cfg(), f.store);
    await index(f);
    expect((gem.seen.flatMap((x) => x.body.requests) as any[]).find((x) => x.content.parts[0].text.includes('nearest marked exit')).title).toBe('Fire drill of the north hall');
  });
  it('doctor names the task types and probes with the query one', async () => {
    const f = fx(); await index(f); gem.reset();
    const d = formatDoctor(await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home }));
    expect(d).toContain('task types (provider "gemini"): passages RETRIEVAL_DOCUMENT with the document\'s title, questions RETRIEVAL_QUERY'); expect(d).toContain('neural ok'); expect(gem.seen[0]!.body.taskType).toBe('RETRIEVAL_QUERY'); expect(d).not.toContain(KEY);
  });
});

describe('the title of a document without one in its metadata or front matter (0.13.1)', () => {
  it('a name loses its ending and one trailing hash-like part, and nothing else', () => {
    for (const [name, title] of [
      ['pump-manual-597dc95f17206b1b.md', 'pump-manual'], ['Deck crane_9F3A2C1D.pdf', 'Deck crane'], ['Winch notes 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d.docx', 'Winch notes'], ['valve (5af2147d).txt', 'valve'],
      ['anchor-550e8400-e29b-41d4-a716-446655440000.md', 'anchor'], ['report-20250131.md', 'report-20250131'], ['the-deadbeef.md', 'the-deadbeef'], ['part-ab12.md', 'part-ab12'], ['597dc95f17206b1b.md', '597dc95f17206b1b'], ['loto.md', 'loto'],
    ]) expect(titleFromName(`/x/${name}`), name).toBe(title);
  });
  it('a Markdown file\'s first # heading, not one in front matter, a comment or a fence', () => {
    const f = fx(); const file = path.join(f.home, 'h.md');
    w(file, '---\nowner: x\n# a comment of the header\n---\n<!--\n# hidden\n-->\n## Before\n```sh\n# not a heading\n```\n# The **Real** [Title](http://x.invalid/t) <a id="t"></a> ##\n\n# Second\n');
    expect(firstMarkdownHeading(file)).toBe('The Real Title');
    w(file, '```\n# not a heading\n```\n## Only a second level\n'); expect(firstMarkdownHeading(file)).toBeUndefined();
    expect(firstMarkdownHeading(path.join(f.home, 'h.txt'))).toBeUndefined();
  });
  it('else the first heading the chunker recorded; a spreadsheet\'s sheet name is not one', () => {
    const f = fx(); const chunk = (file: string, heading: string, loc?: Chunk['loc']): Chunk => ({ id: file, file, heading, start: 1, end: 2, text: 't', ...(loc ? { loc } : {}) });
    const md = path.join(f.home, 'sections-597dc95f17206b1b.md'); w(md, 'Intro text of the page.\n\n## Purpose\nWhy this exists.\n');
    const chunks = [chunk(md, ''), chunk(md, 'Purpose'), chunk('/m/a.txt', 'Hoist checks', { src: '/d/hoist.docx', headingPath: ['Hoist checks', 'Daily'] }), chunk('/m/b.txt', 'Sheet1', { src: '/d/stock list-9f3a2c1d.xlsx', sheet: 'Sheet1' }), chunk('/d/page.html', 'Page of the north hall › Exits')];
    const title = documentTitles(f.store, 'handbook', chunks);
    expect(chunks.map(title)).toEqual(['Purpose', 'Purpose', 'Hoist checks', 'stock list', 'Page of the north hall']);
  });
  it('is what index sends', async () => {
    const f = fx(); w(path.join(f.docs, 'bilge-pump-597dc95f17206b1b.md'), 'Check the float switch of the bilge pump by lifting it once a week.\n');
    await index(f);
    const sent = gem.seen.flatMap((x) => x.body.requests) as Array<{ title: string; content: { parts: Array<{ text: string }> } }>;
    expect(sent.find((x) => x.content.parts[0]!.text.includes('float switch'))!.title).toBe('bilge-pump');
    expect(sent.find((x) => x.content.parts[0]!.text.includes('nearest marked exit'))!.title).toBe('Fire drill');
  });
});

describe('a question and a rate limit (0.13.1: what the README says)', () => {
  const ask = async (retryAfter: string): Promise<{ waited: number[]; requests: number; error: string }> => {
    gem.reset(); gem.plan = () => ({ status: 429, headers: { 'retry-after': retryAfter } }); const waited: number[] = [];
    const error = await embedQuery(settings(fx()), 'q', { env: {} as NodeJS.ProcessEnv, sleep: async (ms) => { waited.push(ms); } }).then(() => '', (e: Error) => e.message);
    return { waited, requests: gem.seen.length, error };
  };
  it('is sent once more after the time asked for when that fits its time limit, else it gives up at once', async () => {
    expect(await ask('1')).toEqual({ waited: [1000], requests: 2, error: 'HTTP 429 from the endpoint' });
    expect(await ask('30')).toEqual({ waited: [], requests: 1, error: 'HTTP 429 from the endpoint' });
  });
});

describe('a change of mode is never silent', () => {
  const openai = (f: Fx): void => { f.spec.embedding = { model: 'gemini-embedding-001', baseUrl: other.baseUrl }; f.write(); };
  const gemini = (f: Fx): void => { f.spec.embedding = { provider: 'gemini', model: 'gemini-embedding-001', baseUrl: other.baseUrl }; f.write(); };
  it('an existing openai-compatible index keeps its vectors and records no mode', async () => {
    const f = fx(); openai(f); await index(f); expect(meta(f)).not.toHaveProperty('task'); expect(meta(f)).not.toHaveProperty('provider');
    expect(other.bodies.every((b) => Object.keys(b).sort().join() === 'input,model')).toBe(true); expect(neuralReport(f.cfg(), f.corpus(), f.store, f.env, buildIndex(f.corpus(), f.store).chunks).state).toBe('ready');
  });
  it('switching to gemini: the vectors are not used, doctor says the modes do not match, only `index` embeds again, and passage keys stay', async () => {
    const f = fx(); openai(f); await index(f); const keys = passageKeys(f); const before = fs.readFileSync(path.join(f.store, 'handbook', 'vectors.bin'));
    gemini(f); other.resetCounters();   // (the same host and model: only the mode differs)
    const why = 'the passages were embedded without a task type and provider "gemini" embeds questions as RETRIEVAL_QUERY: the two do not match';
    const got = await openLibrary(f.cfg(), f.env).searchAsync(PARAPHRASE); expect(got.note).toContain(why); expect(other.requests).toBe(0);
    expect(formatDoctor(await doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home }))).toContain(`neural reindex  the stored vectors cannot be used (${why})`);
    expect(fs.readFileSync(path.join(f.store, 'handbook', 'vectors.bin')).equals(before)).toBe(true);
    const dry = await index(f, { dryRun: true }); expect(dry).toMatchObject({ state: 'dry-run', reused: 0 }); expect(dry.estimate!.passages).toBe(keys.length);
    f.spec.embedding = { provider: 'gemini', model: 'gemini-embedding-001', baseUrl: '' }; f.write();   // ('' = the API's own address, which is not private: nothing is sent without --yes)
    const refused = await index(f, { fetchFn: (() => { throw new Error('must not be called'); }) as unknown as typeof fetch }); expect(refused.state).toBe('refused'); expect(meta(f)).not.toHaveProperty('task');
    gem.reset(); f.spec.embedding = { provider: 'gemini', model: 'gemini-embedding-001', baseUrl: gem.baseUrl }; f.write();
    const r = await index(f); expect(r).toMatchObject({ state: 'embedded', embedded: keys.length, reused: 0 }); expect(meta(f).task!.document).toBe('RETRIEVAL_DOCUMENT'); expect(passageKeys(f)).toEqual(keys); expect([...meta(f).keys].sort()).toEqual(keys);
  });
  it('switching back: task-type vectors are not searched with questions without one', async () => {
    const f = fx(); gem.reset(); await index(f); f.spec.embedding = { model: 'gemini-embedding-001', baseUrl: gem.baseUrl }; f.write();
    const got = await openLibrary(f.cfg(), f.env).searchAsync(PARAPHRASE); expect(got.note).toContain('the passages were embedded as RETRIEVAL_DOCUMENT (provider "gemini") and these settings embed questions without a task type: the two do not match');
  });
});

describe('index waits out a rate limit', () => {
  const waits: number[] = []; const lines: RateLimitWait[] = []; beforeEach(() => { waits.length = 0; lines.length = 0; });
  const o = { sleep: async (ms: number) => { waits.push(ms); }, onWait: (x: RateLimitWait) => { lines.push(x); } };

  it('reads the time asked for: Retry-After in seconds or as a date, else the retryDelay of a Google error body', () => {
    expect(retryAfterOf('7', '')).toBe(7000); expect(retryAfterOf('Thu, 01 Jan 1970 00:00:10 GMT', '', 4000)).toBe(6000);
    expect(retryAfterOf(null, '{"error":{"details":[{"retryDelay": "37s"}]}}')).toBe(37000); expect(retryAfterOf(null, 'slow down')).toBeUndefined();
  });
  it('waits as long as it is asked to (header, then body) and goes on; one line per wait', async () => {
    const f = fx({ batch: 2 }); const n = buildIndex(f.corpus(), f.store).chunks.length;
    gem.plan = (i) => (i === 2 ? { status: 429, headers: { 'retry-after': '30' } } : i === 3 ? { status: 429, body: '{"error":{"message":"SECRET-BODY","details":[{"retryDelay":"45s"}]}}' } : undefined);
    const r = await index(f, o); expect(r).toMatchObject({ state: 'embedded', embedded: n }); expect(waits).toEqual([30000, 45000]);
    expect(lines.map(rateLimitLine)).toEqual([`  embedding: HTTP 429 from the endpoint, waiting 30 s (0 s of 600 s waited so far); 2 of ${n} passages done`, `  embedding: HTTP 429 from the endpoint, waiting 45 s (30 s of 600 s waited so far); 2 of ${n} passages done`]);
  });
  it('without a time: 2 s, doubling, at most 60 s; a 503 that says when to come back is waited out too', async () => {
    const f = fx(); gem.plan = (i) => (i <= 8 ? (i % 2 ? { status: 429 } : { status: 503, headers: { 'retry-after': '0' } }) : undefined);
    expect((await index(f, o)).state).toBe('embedded'); expect(waits).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  });
  it('a 503 that says nothing is a broken endpoint: the short retries, then it stops, as before', async () => {
    const f = fx(); gem.plan = () => ({ status: 503 });
    const r = await index(f, o); expect(r.state).toBe('failed'); expect(lines).toHaveLength(0); expect(waits).toEqual([400, 800, 1600]); expect(r.lines[0]).toContain('HTTP 503 from the endpoint. What was embedded is kept');
  });
  it('a time of 0 does not spin', async () => { const f = fx(); gem.plan = (i) => (i <= 3 ? { status: 429, headers: { 'retry-after': '0' } } : undefined); await index(f, o); expect(waits).toEqual([2000, 4000, 8000]); });
  it('stops at the limit for the whole run; what was embedded stays and a second run continues', async () => {
    const f = fx({ batch: 1, rateLimitWaitMs: 10000 }); const n = buildIndex(f.corpus(), f.store).chunks.length; expect(n).toBeGreaterThan(2);
    gem.plan = (i) => (i >= 3 ? { status: 429 } : undefined);
    const r = await index(f, o); expect(r).toMatchObject({ state: 'failed', exitCode: 1, embedded: 2 }); expect(waits).toEqual([2000, 4000, 4000]);   // (the last wait is what is left of the limit)
    expect(r.lines[0]).toBe(`handbook: embedding stopped after 2 of ${n} passages: HTTP 429 from the endpoint (rate limit); waiting longer would pass the limit of 10 s (embedding.rateLimitWaitMs; 10 s already waited). What was embedded is kept; run nexus-librarian index handbook again to continue.`);
    expect(meta(f).count).toBe(2);
    gem.reset(); const again = await index(f, o); expect(again).toMatchObject({ state: 'embedded', embedded: n - 2, reused: 2 }); expect(gem.seen).toHaveLength(n - 2);
  });
  it('a wait longer than the limit is not started', async () => {
    const f = fx(); gem.plan = () => ({ status: 429, headers: { 'retry-after': '3600' } });
    const r = await index(f, o); expect(r.state).toBe('failed'); expect(waits).toEqual([]); expect(r.lines[0]).toContain('waiting the 3600 s it asks for would pass the limit of 600 s');
  });
  it('the wait is written to disk before it starts', async () => {
    const f = fx({ batch: 1 }); gem.plan = (i) => (i === 2 ? { status: 429 } : undefined); let stored = -1;
    await index(f, { sleep: async () => { stored = meta(f).count; } }); expect(stored).toBe(1);
  });
  it('rateLimitWaitMs 0: only the short retries, then it stops', async () => {
    const f = fx({ rateLimitWaitMs: 0 }); gem.plan = () => ({ status: 429 });
    const r = await index(f, o); expect(r.state).toBe('failed'); expect(lines).toHaveLength(0); expect(waits).toEqual([400, 800, 1600]); expect(gem.seen).toHaveLength(4);
  });
  it('the same for an OpenAI-compatible endpoint', async () => {
    const f = makeFx(scratch, gem.baseUrl, {}); let n = 0;
    const fetchFn = (async (_u: string, i: RequestInit) => (++n === 1 ? new Response('no', { status: 429, headers: { 'retry-after': '12' } }) : new Response(JSON.stringify({ data: (JSON.parse(String(i.body)) as { input: string[] }).input.map((t) => ({ embedding: fakeVector(t, 32) })) }), { status: 200 }))) as unknown as typeof fetch;
    expect((await index(f, { ...o, fetchFn })).state).toBe('embedded'); expect(waits).toEqual([12000]);
  });
  it('a question does not wait', async () => {
    const f = fx(); await index(f); gem.reset(); gem.plan = () => ({ status: 429, headers: { 'retry-after': '30' } });
    const t0 = Date.now(); const got = await openLibrary(f.cfg(), f.env).searchAsync(PARAPHRASE); expect(Date.now() - t0).toBeLessThan(5000); expect(got.note).toContain('HTTP 429');
  });
  it('the command line prints the line', async () => {
    const f = fx(); gem.plan = (i) => (i === 1 ? { status: 429 } : undefined);
    const pkg = fileURLToPath(new URL('../..', import.meta.url)); const cli = path.join(f.home, 'cli.mjs');
    await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
    const out = await new Promise<{ code: number | null; err: string }>((resolve) => { const c = spawn(process.execPath, [cli, 'index'], { cwd: f.home, env: { ...f.env, LIBRARIAN_NO_WORKER: '1' }, timeout: 30000 }); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => resolve({ code, err })); });
    expect(out.code).toBe(0); expect(out.err).toContain('  embedding: HTTP 429 from the endpoint, waiting 2 s (0 s of 600 s waited so far); 0 of ');
  }, 60000);
});
