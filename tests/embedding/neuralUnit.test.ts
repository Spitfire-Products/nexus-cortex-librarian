// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Units of the neural leg: the embedding client (request shape, order, normalisation, retries, time limits, bad replies, redaction), the settings (validation, merging, kill switch), and the vector store (round trip,
// int8 error bound, damaged files, content keys, scan).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chunkText } from '../../src/chunk.js';
import type { CorpusConfig, LibrarianConfig } from '../../src/config.js';
import { embeddingKilled, embedQuery, embedTexts, EmbedError, engineOf, l2normalize, resolveEmbedding, type EmbeddingSettings } from '../../src/embed.js';
import { alignChunks, chunkKey, chunkKeys, encodeRow, forgetVectors, keyFile, quantizeInt8, readVectors, topK, vectorCompat, vectorReusable, writeVectors } from '../../src/vectors.js';

let scratch: string;
beforeAll(() => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-nunit-')); });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

const S: EmbeddingSettings = { baseUrl: 'http://127.0.0.1:9/v1', host: '127.0.0.1:9', private: true, model: 'm', apiKeyEnv: 'K', queryPrefix: '', documentPrefix: '', batch: 32, queryTimeoutMs: 4000, indexTimeoutMs: 30000, quantize: 'int8', semanticMin: 0.3, engine: 'auto' };
const reply = (vectors: number[][], init: ResponseInit = { status: 200 }): Response => new Response(JSON.stringify({ data: vectors.map((embedding, index) => ({ index, embedding })) }), init);
const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

describe('l2normalize', () => {
  it('gives unit length, and leaves a zero vector at zero', () => {
    const v = l2normalize([3, 4]); expect(Array.from(v).map((x) => Math.round(x * 100) / 100)).toEqual([0.6, 0.8]); expect(Math.hypot(...v)).toBeCloseTo(1, 6);
    expect(Array.from(l2normalize([0, 0, 0]))).toEqual([0, 0, 0]);
  });
});

describe('embedTexts', () => {
  it('POSTs {baseUrl}/embeddings with exactly { model, input } (+ dimensions when configured) and a bearer key read from the NAMED variable', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = []; const fetchFn = (async (url: string, init: RequestInit) => { seen.push({ url, init }); return reply([[3, 4], [0, 2]]); }) as unknown as typeof fetch;
    const out = await embedTexts({ ...S, baseUrl: 'http://x.local/v1' }, ['a', 'b'], { env: { K: 'secret-1' } as NodeJS.ProcessEnv, timeoutMs: 1000, fetchFn });
    expect(seen[0]!.url).toBe('http://x.local/v1/embeddings'); expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ model: 'm', input: ['a', 'b'] }); expect((seen[0]!.init.headers as Record<string, string>)['authorization']).toBe('Bearer secret-1'); expect(seen[0]!.init.method).toBe('POST'); expect(seen[0]!.init.redirect).toBe('error');
    expect(Array.from(out[0]!).map((x) => Math.round(x * 10) / 10)).toEqual([0.6, 0.8]); expect(Array.from(out[1]!)).toEqual([0, 1]);
    seen.length = 0; await embedTexts({ ...S, dimensions: 2 }, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 1000, fetchFn: (async (u: string, i: RequestInit) => { seen.push({ url: u, init: i }); return reply([[1, 0]]); }) as unknown as typeof fetch });
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ model: 'm', input: ['a'], dimensions: 2 }); expect((seen[0]!.init.headers as Record<string, string>)['authorization']).toBeUndefined();   // the variable is unset: no header
  });
  it('puts the results back in the order of the inputs when the server answers in another order', async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }] }))) as unknown as typeof fetch;
    const out = await embedTexts(S, ['a', 'b'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 1000, fetchFn }); expect(Array.from(out[0]!)).toEqual([1, 0]); expect(Array.from(out[1]!)).toEqual([0, 1]);
  });
  it('retries a 429 and a 5xx with a doubling wait, honours Retry-After (capped), and gives up after `retries`', async () => {
    const waits: number[] = []; const sleep = async (ms: number) => { waits.push(ms); };
    let n = 0; const flaky = (async () => (++n < 3 ? new Response('x', { status: n === 1 ? 429 : 503 }) : reply([[1]]))) as unknown as typeof fetch;
    await embedTexts(S, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 60000, fetchFn: flaky, sleep, retries: 2, backoffMs: 100 }); expect(waits).toEqual([100, 200]); expect(n).toBe(3);
    waits.length = 0; n = 0; const dead = (async () => { n++; return new Response('x', { status: 500 }); }) as unknown as typeof fetch;
    await expect(embedTexts(S, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 60000, fetchFn: dead, sleep, retries: 3, backoffMs: 50 })).rejects.toMatchObject({ name: 'EmbedError', state: 'error', status: 500, message: 'HTTP 500 from the endpoint' }); expect(n).toBe(4); expect(waits).toEqual([50, 100, 200]);
    waits.length = 0; n = 0; const ra = (async () => (++n === 1 ? new Response('x', { status: 429, headers: { 'retry-after': '3' } }) : reply([[1]]))) as unknown as typeof fetch;
    await embedTexts(S, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 60000, fetchFn: ra, sleep }); expect(waits).toEqual([3000]);
    waits.length = 0; n = 0; const big = (async () => (++n === 1 ? new Response('x', { status: 429, headers: { 'retry-after': '999' } }) : reply([[1]]))) as unknown as typeof fetch;
    await embedTexts(S, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 60000, fetchFn: big, sleep }); expect(waits).toEqual([5000]);
  });
  it('does not retry a 4xx, and stops retrying when the next wait would pass the time limit', async () => {
    let n = 0; const bad = (async () => { n++; return new Response('x', { status: 400 }); }) as unknown as typeof fetch;
    await expect(embedTexts(S, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 1000, fetchFn: bad })).rejects.toMatchObject({ status: 400, message: 'HTTP 400 from the endpoint' }); expect(n).toBe(1);
    n = 0; const down = (async () => { n++; return new Response('x', { status: 503 }); }) as unknown as typeof fetch;
    await expect(embedTexts(S, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 300, fetchFn: down, backoffMs: 5000, retries: 5, sleep: async () => undefined })).rejects.toMatchObject({ status: 503 }); expect(n).toBe(1);
  });
  it('401 / 403 say the credentials were refused and point at apiKeyEnv, never at the key', async () => {
    const f = (async () => new Response(JSON.stringify({ error: 'bad key secret-1' }), { status: 401 })) as unknown as typeof fetch;
    const e = await embedTexts(S, ['a'], { env: { K: 'secret-1' } as NodeJS.ProcessEnv, timeoutMs: 1000, fetchFn: f }).catch((x: EmbedError) => x); expect(e).toBeInstanceOf(EmbedError); expect(e.message).toBe('HTTP 401: the endpoint refused the credentials (is the variable named in apiKeyEnv set?)'); expect(e.message).not.toContain('secret-1');
  });
  it('a call that does not finish in time is a timeout (state "timeout"), and returns when the limit says', async () => {
    const hang = ((_u: string, init: RequestInit) => new Promise((_res, rej) => { init.signal!.addEventListener('abort', () => rej(init.signal!.reason)); })) as unknown as typeof fetch;
    const t0 = Date.now(); const e = await embedTexts(S, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 200, fetchFn: hang }).catch((x: EmbedError) => x); expect(Date.now() - t0).toBeLessThan(1500);
    expect(e).toMatchObject({ name: 'EmbedError', state: 'timeout', message: 'the endpoint did not answer within 0.2 s' });
  });
  it('a refused connection is an error that names the code, not the URL', async () => {
    const gone = http.createServer(); await new Promise<void>((r) => gone.listen(0, '127.0.0.1', r)); const port = (gone.address() as { port: number }).port; await new Promise<void>((r) => gone.close(() => r()));   // a port nobody listens on
    const e = await embedTexts({ ...S, baseUrl: `http://127.0.0.1:${port}/v1` }, ['a'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 2000 }).catch((x: EmbedError) => x); expect(e).toMatchObject({ state: 'error' }); expect(e.message).toBe('cannot reach the endpoint (ECONNREFUSED)');
  });
  it('an error message never carries the key, even when the failure text does', async () => {
    const f = (async () => { throw Object.assign(new TypeError('fetch failed Bearer secret-1 secret-1'), { cause: { code: 'ECONNRESET' } }); }) as unknown as typeof fetch;
    const e = await embedTexts(S, ['a'], { env: { K: 'secret-1' } as NodeJS.ProcessEnv, timeoutMs: 1000, fetchFn: f }).catch((x: EmbedError) => x); expect(e.message).toBe('cannot reach the endpoint (ECONNRESET)');
  });
  it('rejects a reply that is not an embedding list: wrong count, not numbers, different lengths, not JSON, the wrong dimension when one was asked for', async () => {
    const run = (r: () => Response, s = S) => embedTexts(s, ['a', 'b'], { env: {} as NodeJS.ProcessEnv, timeoutMs: 1000, fetchFn: (async () => r()) as unknown as typeof fetch }).catch((x: EmbedError) => x.message);
    expect(await run(() => reply([[1, 0]]))).toBe('the endpoint returned 1 embeddings for 2 inputs');
    expect(await run(() => reply([[1, 0], ['x'] as unknown as number[]]))).toBe('the endpoint returned an embedding that is not a list of numbers');
    expect(await run(() => reply([[1, 0], [1, 0, 0]]))).toBe('the endpoint returned embeddings of different lengths');
    expect(await run(() => new Response('<html>', { status: 200 }))).toBe('the endpoint answered with something that is not JSON');
    expect(await run(() => reply([[1, 0], [0, 1]]), { ...S, dimensions: 3 })).toBe('wrong dimension: 3 were asked for, the endpoint returned 2');
  });
  it('embedQuery uses the query prefix, the query time limit and one retry', async () => {
    const bodies: string[] = []; let n = 0; const f = (async (_u: string, init: RequestInit) => { bodies.push(String(init.body)); return ++n === 1 ? new Response('x', { status: 500 }) : reply([[1, 0]]); }) as unknown as typeof fetch;
    const v = await embedQuery({ ...S, queryPrefix: 'query: ' }, 'hello', { env: {} as NodeJS.ProcessEnv, fetchFn: f, sleep: async () => undefined }); expect(JSON.parse(bodies[0]!).input).toEqual(['query: hello']); expect(Array.from(v)).toEqual([1, 0]); expect(n).toBe(2);
  });
});

describe('resolveEmbedding', () => {
  const corpus = (o: Partial<CorpusConfig> = {}): CorpusConfig => ({ id: 'c', paths: ['/x'], ...o });
  const cfg = (e?: Record<string, unknown>, extra: Partial<LibrarianConfig> = {}): LibrarianConfig => ({ corpora: [], ...(e ? { embedding: e } : {}), ...extra });
  const ok = { baseUrl: 'http://127.0.0.1:11434/v1', model: 'nomic' };
  const env = {} as NodeJS.ProcessEnv;
  it('no block anywhere = none; a block = on with the documented defaults', () => {
    expect(resolveEmbedding(cfg(), corpus(), env)).toEqual({ kind: 'none' });
    const r = resolveEmbedding(cfg(ok), corpus(), env); expect(r).toMatchObject({ kind: 'on', s: { baseUrl: 'http://127.0.0.1:11434/v1', host: '127.0.0.1:11434', private: true, model: 'nomic', batch: 32, queryTimeoutMs: 4000, indexTimeoutMs: 30000, quantize: 'int8', semanticMin: 0.3, engine: 'auto', queryPrefix: '', documentPrefix: '' } });
  });
  it('timeoutMs, when set, is the limit of both a query and an indexing batch; a trailing slash on baseUrl is dropped', () => {
    const r = resolveEmbedding(cfg({ ...ok, baseUrl: 'http://127.0.0.1:11434/v1/', timeoutMs: 1500 }), corpus(), env); expect(r).toMatchObject({ kind: 'on', s: { baseUrl: 'http://127.0.0.1:11434/v1', queryTimeoutMs: 1500, indexTimeoutMs: 1500 } });
  });
  it('a per-library block overrides field by field; "embedding": false switches one library off', () => {
    const r = resolveEmbedding(cfg(ok), corpus({ embedding: { model: 'other', semanticMin: 0.5 } }), env); expect(r).toMatchObject({ kind: 'on', s: { model: 'other', semanticMin: 0.5, baseUrl: 'http://127.0.0.1:11434/v1' } });
    expect(resolveEmbedding(cfg(ok), corpus({ embedding: false }), env)).toMatchObject({ kind: 'off' });
    expect(resolveEmbedding(cfg(), corpus({ embedding: ok }), env)).toMatchObject({ kind: 'on' });   // a block on the library alone is enough
  });
  it('is off (not invalid) when the library has semantic search off, the engine is sgrep, or LIBRARIAN_EMBEDDING=off; the kill switch is the only one worth a note', () => {
    expect(resolveEmbedding(cfg(ok), corpus({ semantic: false }), env)).toMatchObject({ kind: 'off', reason: 'semantic search is off for this library' });
    expect(resolveEmbedding(cfg(ok, { semantic: { engine: 'sgrep' } }), corpus(), env)).toMatchObject({ kind: 'off', reason: 'the engine for this library is sgrep' });
    expect(resolveEmbedding(cfg(ok), corpus({ semantic: { engine: 'sgrep' } }), env)).toMatchObject({ kind: 'off' });
    const k = resolveEmbedding(cfg(ok), corpus(), { LIBRARIAN_EMBEDDING: 'off' } as NodeJS.ProcessEnv); expect(k).toMatchObject({ kind: 'off', killed: true });
    for (const v of ['off', 'OFF', '0', 'false', 'no', ' off ']) expect(embeddingKilled({ LIBRARIAN_EMBEDDING: v } as NodeJS.ProcessEnv), v).toBe(true);
    for (const v of ['', 'on', '1', 'true', 'auto', undefined]) expect(embeddingKilled({ LIBRARIAN_EMBEDDING: v } as NodeJS.ProcessEnv), String(v)).toBe(false);
  });
  it('reports every mistake with its reason (and echoes none of the values)', () => {
    const bad = (e: Record<string, unknown>) => { const r = resolveEmbedding(cfg({ ...ok, ...e }), corpus(), env); return r.kind === 'invalid' ? r.reason : r.kind; };
    expect(bad({ baseUrl: undefined })).toMatch(/baseUrl is required/); expect(bad({ baseUrl: 'not a url' })).toBe('baseUrl is not a valid URL'); expect(bad({ baseUrl: 'ftp://x/y' })).toBe('baseUrl must start with http:// or https://');
    expect(bad({ baseUrl: 'http://u:p@h/v1' })).toMatch(/must not contain a user name or password/); expect(bad({ model: ' ' })).toBe('model is required'); expect(bad({ provider: 'cohere' })).toBe('provider must be "openai-compatible", "gemini" or "local"');
    expect(bad({ apiKeyEnv: 'sk-live-123' })).toMatch(/NAME of an environment variable/); expect(bad({ apiKeyEnv: 'sk-live-123' })).not.toContain('sk-live'); expect(bad({ apiKeyEnv: 5 })).toMatch(/NAME of an environment variable/); expect(bad({ apiKeyEnv: 'MY_KEY' })).toBe('on');
    expect(bad({ dimensions: 0 })).toMatch(/dimensions must be/); expect(bad({ dimensions: 1.5 })).toMatch(/dimensions must be/); expect(bad({ batch: 0 })).toMatch(/batch must be/); expect(bad({ batch: 'x' })).toMatch(/batch must be/);
    expect(bad({ timeoutMs: 5 })).toMatch(/timeoutMs must be/); expect(bad({ quantize: 'int4' })).toBe('quantize must be "int8" or "float32"'); expect(bad({ semanticMin: 3 })).toMatch(/semanticMin must be/); expect(bad({ queryPrefix: 'x'.repeat(201) })).toMatch(/queryPrefix must be/);
  });
  it('a sensitive library accepts only an endpoint on this machine or a private network (the refusal is flagged for `index`)', () => {
    const r = resolveEmbedding(cfg({ ...ok, baseUrl: 'https://api.example.com/v1' }), corpus({ sensitive: true }), env); expect(r).toMatchObject({ kind: 'invalid', refusal: true }); expect((r as { reason: string }).reason).toContain('marked sensitive');
    expect(resolveEmbedding(cfg(ok), corpus({ sensitive: true }), env)).toMatchObject({ kind: 'on' });
    expect(resolveEmbedding(cfg({ ...ok, baseUrl: 'https://api.example.com/v1' }), corpus(), env)).toMatchObject({ kind: 'on', s: { private: false, host: 'api.example.com' } });
  });
  it('engineOf: a library overrides the top-level engine; an unknown value is auto', () => {
    expect(engineOf(cfg(ok), corpus())).toBe('auto'); expect(engineOf(cfg(ok, { semantic: { engine: 'both' } }), corpus())).toBe('both'); expect(engineOf(cfg(ok, { semantic: { engine: 'both' } }), corpus({ semantic: { engine: 'embedding' } }))).toBe('embedding');
    expect(engineOf(cfg(ok, { semantic: { engine: 'turbo' as never } }), corpus())).toBe('auto');
  });
});

describe('the vector store', () => {
  const unit = (r: () => number, dim: number): Float32Array => l2normalize(Array.from({ length: dim }, () => r() * 2 - 1));
  const rowsOf = (vs: Float32Array[], q: 'int8' | 'float32') => vs.map((v, i) => ({ key: `k${i}`, raw: encodeRow(v, q) }));
  const info = (dim: number, q: 'int8' | 'float32' = 'int8') => ({ model: 'm', endpointHost: 'h:1', dim, quantize: q, prefixes: { query: '', document: '' } });
  it('writes and reads back int8 and float32; the files are private, atomic (no temp file left) and the set answers dot products and raw rows', () => {
    const r = mulberry(7); const vs = Array.from({ length: 5 }, () => unit(r, 16));
    for (const q of ['int8', 'float32'] as const) {
      const dir = path.join(scratch, 'rt-' + q); writeVectors(dir, 'lib', rowsOf(vs, q), info(16, q)); const rd = readVectors(dir, 'lib'); expect(rd.state).toBe('ok'); if (rd.state !== 'ok') return;
      expect(rd.set).toMatchObject({ dim: 16, count: 5, quantize: q }); expect([...rd.set.rowOf]).toEqual([['k0', 0], ['k1', 1], ['k2', 2], ['k3', 3], ['k4', 4]]); expect(rd.set.dot(vs[3]!, 3)).toBeGreaterThan(0.98); expect(rd.set.raw(2)).toEqual(encodeRow(vs[2]!, q));
      expect(fs.statSync(path.join(dir, 'lib', 'vectors.bin')).size).toBe(16 + 5 * 16 * (q === 'int8' ? 1 : 4)); expect(fs.readdirSync(path.join(dir, 'lib')).sort()).toEqual(['vectors.bin', 'vectors.meta.json']);
      expect(fs.statSync(path.join(dir, 'lib', 'vectors.bin')).mode & 0o777).toBe(0o600); expect(fs.statSync(path.join(dir, 'lib')).mode & 0o777).toBe(0o700);
    }
  });
  it('int8 error bound: the stored dot product is within 0.012 of the float32 one (dim 384, 600 pairs), and rounds to the same top-1 on a 200-passage scan', () => {
    const r = mulberry(42); const dim = 384; let worst = 0;
    for (let i = 0; i < 600; i++) { const a = unit(r, dim); const b = unit(r, dim); const q = quantizeInt8(b); let d8 = 0; let d32 = 0; const q8 = new Int8Array(q.buffer); for (let j = 0; j < dim; j++) { d8 += a[j]! * q8[j]!; d32 += a[j]! * b[j]!; } worst = Math.max(worst, Math.abs(d8 / 127 - d32)); }
    expect(worst).toBeLessThan(0.012);
    const passages = Array.from({ length: 200 }, () => unit(r, dim)); const dir = path.join(scratch, 'topk'); writeVectors(dir, 'lib', rowsOf(passages, 'int8'), info(dim)); const rd = readVectors(dir, 'lib'); if (rd.state !== 'ok') throw new Error('read');
    let same = 0; for (let t = 0; t < 40; t++) { const q = passages[t * 5]!; const exact = passages.map((p, i) => ({ i, s: p.reduce((acc, x, j) => acc + x * q[j]!, 0) })).sort((x, y) => y.s - x.s)[0]!.i; const al = { rows: Int32Array.from(passages.map((_, i) => i)), embedded: 200, total: 200 }; if (topK(rd.set, q, al, 1, -1)[0]!.index === exact) same++; }
    expect(same).toBe(40);   // the query IS a stored passage: its own row must win after quantisation
    expect(quantizeInt8(Float32Array.from([1, -1, 0.5, -0.5, 2, -2]))).toEqual(new Uint8Array(new Int8Array([127, -127, 64, -63, 127, -127]).buffer));   // rounded (Math.round: -63.5 -> -63), clamped to +-127
  });
  it('a damaged or mismatched pair is "corrupt" with the reason, never read as vectors; a missing pair is "absent"', () => {
    const r = mulberry(1); const vs = Array.from({ length: 3 }, () => unit(r, 8)); const dir = path.join(scratch, 'bad'); const f = (n: string) => path.join(dir, 'lib', n);
    expect(readVectors(dir, 'lib')).toEqual({ state: 'absent' });
    writeVectors(dir, 'lib', rowsOf(vs, 'int8'), info(8)); const good = { bin: fs.readFileSync(f('vectors.bin')), meta: fs.readFileSync(f('vectors.meta.json')) };
    const check = (mutate: () => void, reason: RegExp) => { mutate(); forgetVectors(dir, 'lib'); const rd = readVectors(dir, 'lib'); expect(rd.state).toBe('corrupt'); expect((rd as { reason: string }).reason).toMatch(reason); fs.writeFileSync(f('vectors.bin'), good.bin); fs.writeFileSync(f('vectors.meta.json'), good.meta); forgetVectors(dir, 'lib'); expect(readVectors(dir, 'lib').state).toBe('ok'); };
    check(() => fs.writeFileSync(f('vectors.bin'), good.bin.subarray(0, 30)), /does not have the size/);
    check(() => { const b = Buffer.from(good.bin); b.write('XXXX', 0, 'latin1'); fs.writeFileSync(f('vectors.bin'), b); }, /do not belong together/);
    check(() => { const b = Buffer.from(good.bin); b[8] = b[8]! ^ 0xff; fs.writeFileSync(f('vectors.bin'), b); }, /do not belong together/);
    check(() => fs.writeFileSync(f('vectors.meta.json'), '{not json'), /not readable JSON/);
    check(() => fs.writeFileSync(f('vectors.meta.json'), JSON.stringify({ ...JSON.parse(good.meta.toString()), count: 2 })), /not a version 1 vector file/);
    check(() => fs.unlinkSync(f('vectors.bin')), /vectors\.bin is missing/);
    // an interrupted write: the new vectors.bin landed, the old vectors.meta.json is still there
    writeVectors(dir, 'lib', rowsOf(vs, 'int8'), info(8)); const newBin = fs.readFileSync(f('vectors.bin')); fs.writeFileSync(f('vectors.bin'), good.bin); fs.writeFileSync(f('vectors.meta.json'), good.meta); fs.writeFileSync(f('vectors.bin'), newBin); forgetVectors(dir, 'lib');
    const rd = readVectors(dir, 'lib'); expect(rd).toMatchObject({ state: 'corrupt' }); expect((rd as { reason: string }).reason).toMatch(/do not belong together \(an interrupted write\)/);
  });
  it('the content key is sha1(file, heading, text): it survives a heading inserted above (Chunk.id shifts, the key does not), and changes with any of the three', () => {
    const a = chunkText('/d/f.md', '# T\n\n## One\nThe first section has enough words to be a passage of its own.\n\n## Two\nThe second section also has enough words to count as a passage.\n');
    const b = chunkText('/d/f.md', '# T\n\n## Zero\nA new section inserted above the others, with enough words to be a passage.\n\n## One\nThe first section has enough words to be a passage of its own.\n\n## Two\nThe second section also has enough words to count as a passage.\n');
    const one = (cs: typeof a) => cs.find((c) => c.heading.endsWith('One'))!; expect(one(a).id).not.toBe(one(b).id);
    const key = (c: (typeof a)[number]) => chunkKey(c.file, c.heading, c.text); expect(key(one(a))).toBe(key(one(b))); expect(key(one(a))).toMatch(/^[0-9a-f]{40}$/);
    expect(chunkKey('/d/g.md', 'h', 't')).not.toBe(chunkKey('/d/f.md', 'h', 't')); expect(chunkKey('f', 'h', 't')).not.toBe(chunkKey('f', 'h', 'u')); expect(chunkKey('f', 'ab', 'c')).not.toBe(chunkKey('f', 'a', 'bc'));
    expect(chunkKey('f', 'h', 't')).toBe(chunkKey('f', 'h', 't'));
  });
  it('the file part of the key is relative to the library folder: moving the folder re-embeds nothing', () => {
    const t = 'A passage long enough to be kept as a passage of the library.'; const mk = (root: string): CorpusConfig => ({ id: 'c', paths: [root], root });
    const k = (root: string) => chunkKeys(mk(root), path.join(scratch, 'st'), [{ id: '', file: path.join(root, 'sub', 'a.md'), heading: 'H', start: 1, end: 2, text: t }]);
    expect(k('/one/place')).toEqual(k('/another/place')); expect(keyFile(mk('/one/place'), '/s', '/one/place/sub/a.md')).toBe('sub/a.md'); expect(keyFile(mk('/one/place'), '/s', '/elsewhere/a.md')).toBe('/elsewhere/a.md');
    const mirror = path.join('/s', 'c', 'mirror', 'doc.pdf.md'); expect(keyFile(mk('/one/place'), '/s', mirror)).toBe('mirror:doc.pdf.md');
  });
  it('alignChunks says which passages have a vector; topK is best-first, floored, and breaks ties by position', () => {
    const r = mulberry(3); const vs = Array.from({ length: 4 }, () => unit(r, 8)); const dir = path.join(scratch, 'align'); const corpus: CorpusConfig = { id: 'lib', paths: ['/d'] };
    const chunks = ['a', 'b', 'c', 'd'].map((x, i) => ({ id: `/d/f.md#${i}`, file: '/d/f.md', heading: x, start: 1, end: 2, text: `passage ${x} with enough characters in it` }));
    const keys = chunkKeys(corpus, dir, chunks); writeVectors(dir, 'lib', [0, 1, 3].map((i) => ({ key: keys[i]!, raw: encodeRow(vs[i]!, 'int8') })), info(8)); const rd = readVectors(dir, 'lib'); if (rd.state !== 'ok') throw new Error('read');
    const al = alignChunks(rd.set, corpus, dir, chunks); expect(Array.from(al.rows)).toEqual([0, 1, -1, 2]); expect(al).toMatchObject({ embedded: 3, total: 4 }); expect(alignChunks(rd.set, corpus, dir, chunks)).toBe(al);   // cached
    const top = topK(rd.set, vs[1]!, al, 2, 0.5); expect(top[0]).toMatchObject({ index: 1 }); expect(top[0]!.score).toBeGreaterThan(0.98); expect(top.every((t) => t.score >= 0.5)).toBe(true); expect(topK(rd.set, vs[1]!, al, 8, 2)).toEqual([]);
    const same = new Float32Array(8).fill(1 / Math.sqrt(8)); const dir2 = path.join(scratch, 'ties'); writeVectors(dir2, 'lib', [0, 1, 2].map((i) => ({ key: `t${i}`, raw: encodeRow(same, 'float32') })), info(8, 'float32')); const t2 = readVectors(dir2, 'lib'); if (t2.state !== 'ok') throw new Error('read');
    expect(topK(t2.set, same, { rows: Int32Array.from([0, 1, 2]), embedded: 3, total: 3 }, 2, 0).map((x) => x.index)).toEqual([0, 1]);
  });
  it('compat: model, dimension, document prefix and endpoint host are re-index reasons; the query prefix is not; the host is not a reason for `index` to rebuild', () => {
    const r = mulberry(5); const dir = path.join(scratch, 'compat'); writeVectors(dir, 'lib', rowsOf([unit(r, 8)], 'int8'), { ...info(8), endpointHost: 'h:1' }); const rd = readVectors(dir, 'lib'); if (rd.state !== 'ok') throw new Error('read'); const m = rd.set.meta;
    const s = { ...S, model: 'm', host: 'h:1' }; expect(vectorCompat(m, s)).toBeNull(); expect(vectorCompat(m, { ...s, queryPrefix: 'q: ' })).toBeNull();
    expect(vectorCompat(m, { ...s, model: 'n' })).toBe('the model changed (m -> n)'); expect(vectorCompat(m, { ...s, dimensions: 4 })).toBe('the dimension changed (8 -> 4)'); expect(vectorCompat(m, { ...s, dimensions: 8 })).toBeNull();
    expect(vectorCompat(m, { ...s, documentPrefix: 'd: ' })).toBe('the document prefix changed'); expect(vectorCompat(m, { ...s, host: 'other:2' })).toBe('the endpoint changed (h:1 -> other:2)');
    expect(vectorReusable(m, { ...s, host: 'other:2' })).toBe(true); expect(vectorReusable(m, { ...s, quantize: 'float32' })).toBe(false); expect(vectorReusable(m, { ...s, model: 'n' })).toBe(false);
  });
});
