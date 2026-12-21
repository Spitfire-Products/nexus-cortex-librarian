// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// What a host that embeds the librarian (createLibrarian, one instance per department) can do about the built-in embedder without the command line: build the vectors, adopt an index, read the status, load the
// model ahead of the first question, and search. The runtime is the fake one, injected through `localEmbedder`; the library is on disk; every store folder is passed explicitly (nothing is read from a home folder).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLibrarian, type Librarian } from '../../src/api.js';
import { closeLocalEmbedders } from '../../src/embed/localEmbedder.js';
import { LibrarianError } from '../../src/errors.js';
import { resetNeuralHealth } from '../../src/neural.js';
import { VECTORS_META } from '../../src/vectors.js';
import { fakeFactory, wordsOf, writeModelDir } from './fakeLocal.js';
import { FIRE, LEXICAL, LOTO, makeFx, PARAPHRASE, PAYROLL, type Fx } from './fixture.js';

let scratch: string; let n = 0;
beforeAll(() => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-lapi-')); });
afterEach(async () => { await closeLocalEmbedders(); resetNeuralHealth(); });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const WORDS = wordsOf(FIRE, LOTO, PAYROLL, PARAPHRASE, LEXICAL); const SYN = { staff: 'employee', employees: 'employee', muster: 'gather', siren: 'alarm' };

function host(o: { embedding?: Record<string, unknown> | null; allowed?: string[] } = {}): { f: Fx; lib: Librarian; modelDir: string; backend: ReturnType<typeof fakeFactory> } {
  const modelDir = writeModelDir(path.join(scratch, `model-${++n}`), WORDS, SYN); const backend = fakeFactory();
  const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: o.embedding === null ? null : { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir, modelFile: 'model.onnx', threads: 1, batch: 3, maxTokens: 64, semanticMin: 0, ...(o.embedding ?? {}) } });
  const lib = createLibrarian({ config: f.cfg(), env: f.env, cwd: f.home, localEmbedder: { backend, workerFile: null, cwd: f.home }, ...(o.allowed ? { allowedCorpora: o.allowed } : {}) });
  return { f, lib, modelDir, backend };
}
const asService = (f: Fx): void => { const file = path.join(f.store, 'handbook', VECTORS_META); const m = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>; for (const k of ['provider', 'runtime', 'modelFile', 'modelSha256', 'tokenizerSha256', 'pooling', 'maxTokens', 'precision']) delete m[k]; m['endpointHost'] = '127.0.0.1:9'; fs.writeFileSync(file, JSON.stringify(m)); };
const code = async (p: Promise<unknown>): Promise<string> => p.then(() => 'no error', (e: unknown) => (e instanceof LibrarianError ? `${e.code}: ${e.message}` : String(e)));

describe('embed()', () => {
  it('builds the vectors, reports counts and the lines the command line prints, and a second call does nothing', async () => {
    const h = host(); const done: number[] = []; const a = await h.lib.embed('handbook', { onProgress: (p) => done.push(p.done) });
    expect(a).toMatchObject({ id: 'handbook', state: 'embedded', total: 4, reused: 0, embedded: 4 }); expect(a.ms).toBeGreaterThanOrEqual(0); expect(a.lines[0]).toMatch(/^handbook: embedded 4 passages/); expect(done).toEqual([3, 4]);
    expect(await h.lib.embed('handbook')).toMatchObject({ state: 'up-to-date', embedded: 0, reused: 4 }); expect(await h.lib.embed('handbook', { force: true })).toMatchObject({ state: 'embedded', embedded: 4, reused: 0 });
  });
  it('a library with no embedding block says so (state none); an unknown library, a bad id and a bad option are typed errors', async () => {
    const h = host({ embedding: null }); expect(await h.lib.embed('handbook')).toMatchObject({ state: 'none', embedded: 0 });
    const g = host(); expect(await code(g.lib.embed('nope'))).toMatch(/^unknown_corpus/); expect(await code(g.lib.embed(''))).toMatch(/^invalid_argument/); expect(await code(g.lib.embed('handbook', { force: 'yes' as never }))).toBe('invalid_argument: force must be true or false.');
  });
  it('a library outside the allow-list does not exist for it, and a read-only environment refuses', async () => {
    const h = host({ allowed: ['other'] }); expect(await code(h.lib.embed('handbook'))).toMatch(/^unknown_corpus/); expect(await code(h.lib.verifyAdopt('handbook'))).toMatch(/^unknown_corpus/); expect(await code(h.lib.embeddingStatus('handbook'))).toMatch(/^unknown_corpus/); expect(await h.lib.embeddingStatus()).toEqual([]);
    const g = host(); const ro = createLibrarian({ config: g.f.cfg(), env: { ...g.f.env, LIBRARIAN_READONLY: '1' }, cwd: g.f.home, localEmbedder: { backend: g.backend, workerFile: null } }); expect(await code(ro.embed('handbook'))).toMatch(/^read_only: The librarian is read-only here/);
  });
  it('a missing runtime is a result with the fix, not an exception', async () => {
    const h = host(); const lib = createLibrarian({ config: h.f.cfg(), env: h.f.env, cwd: h.f.home, localEmbedder: { workerFile: null, cwd: h.f.home, runtimeFrom: path.join(scratch, 'void', 'x.js') } });
    const r = await lib.embed('handbook'); expect(r.state).toBe('failed'); expect(r.lines[0]).toMatch(/the ONNX runtime \(onnxruntime-node\) was not found/); expect(r.lines[1]).toMatch(/^ {2}Fix: run ONNXRUNTIME_NODE_INSTALL=skip npm install onnxruntime-node@~1\.31\.0/);
  });
});

describe('search through the API', () => {
  it('finds a paraphrase by the neural leg with no service, and words alone find the rest', async () => {
    const h = host(); await h.lib.embed('handbook'); const r = await h.lib.search(PARAPHRASE, { k: 3 }); expect(r.hits[0]).toMatchObject({ via: ['semantic'] }); expect(r.hits[0]!.rel).toBe('fire.md'); expect(r.note).toBeUndefined();
    expect((await h.lib.search(LEXICAL, { k: 3 })).hits[0]!.via).toContain('bm25');
  });
});

describe('embeddingStatus()', () => {
  it('before any vectors: absent, with the one line to run; after: ready with the files, runtime, hashes and counts', async () => {
    const h = host(); const [a] = await h.lib.embeddingStatus('handbook'); expect(a).toMatchObject({ id: 'handbook', state: 'absent', provider: 'local', model: 'fake-local', vectors: { rows: 0, embedded: 0, passages: 0 }, needsReindex: false });
    await h.lib.embed('handbook'); const [b] = await h.lib.embeddingStatus('handbook'); expect(b).toMatchObject({ state: 'ready', needsReindex: false, vectors: { rows: 4, embedded: 4, passages: 4 }, local: { modelFileFound: true, tokenizerFound: true, modelDir: h.modelDir, modelFile: 'model.onnx', recorded: { provider: 'local', modelSha256: sha(path.join(h.modelDir, 'model.onnx')) }, found: { runtime: 'fake-runtime@0.0.1' } } });
    expect(b!.local!.loaded).toMatchObject({ thread: 'inline' }); expect(b!.local!.loaded!.rssMb).toBeGreaterThan(0);
  });
  it('with hash: true the two model files are read and compared with what the vectors recorded: another weights file is "needs reindex" and why', async () => {
    const h = host(); await h.lib.embed('handbook'); const [ok] = await h.lib.embeddingStatus('handbook', { hash: true }); expect(ok).toMatchObject({ needsReindex: false, local: { hashed: true, found: { modelSha256: sha(path.join(h.modelDir, 'model.onnx')), tokenizerSha256: sha(path.join(h.modelDir, 'tokenizer.json')) } } });
    fs.writeFileSync(path.join(h.modelDir, 'model.onnx'), 'another conversion'); const [bad] = await h.lib.embeddingStatus('handbook', { hash: true }); expect(bad).toMatchObject({ state: 'reindex', needsReindex: true }); expect(bad!.reindexReason).toMatch(/^the model file changed \(sha256 [0-9a-f]{12} -> [0-9a-f]{12}\)$/);
  });
  it('a missing file is reported with where it looked and how to fix it; a library with no block is state none; no id lists every visible library', async () => {
    const h = host(); await h.lib.embed('handbook'); fs.unlinkSync(path.join(h.modelDir, 'tokenizer.json')); const [m] = await h.lib.embeddingStatus('handbook'); expect(m).toMatchObject({ state: 'error', reason: `tokenizer.json is missing from the model folder ${h.modelDir}`, fix: `copy tokenizer.json into ${h.modelDir}`, local: { tokenizerFound: false } });
    const g = host({ embedding: null }); expect(await g.lib.embeddingStatus()).toMatchObject([{ id: 'handbook', state: 'none', provider: null }]);
  });
  it('the runtime that was found, and where it looked when it was not', async () => {
    const h = host(); const lib = createLibrarian({ config: h.f.cfg(), env: h.f.env, cwd: h.f.home, localEmbedder: { workerFile: null, cwd: h.f.home, runtimeFrom: path.join(scratch, 'void', 'x.js') } });
    const [s] = await lib.embeddingStatus('handbook'); if (!s!.local!.runtime.found) { expect(s!.local!.runtime.looked).toHaveLength(2); expect(s).toMatchObject({ state: 'error', fix: expect.stringMatching(/^run ONNXRUNTIME_NODE_INSTALL=skip npm install onnxruntime-node@~1\.31\.0/) }); }
  });
});

describe('prepare() and verifyAdopt()', () => {
  it('prepare loads the model now and reports the hashes, the load time and the resident memory; a library on an endpoint, or a missing runtime, is an error', async () => {
    const h = host(); const p = await h.lib.prepare('handbook'); expect(p).toMatchObject({ id: 'handbook', runtime: 'fake-runtime@0.0.1', modelFile: 'model.onnx', modelSha256: sha(path.join(h.modelDir, 'model.onnx')) }); expect(p.loadMs).toBeGreaterThanOrEqual(0); expect(p.rssMb).toBeGreaterThan(0); expect(h.backend.made).toHaveLength(1);
    const ep = host({ embedding: { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1' } }); expect(await code(ep.lib.prepare('handbook'))).toMatch(/^invalid_argument: library "handbook" does not use the built-in embedder/);
    const lib = createLibrarian({ config: h.f.cfg(), env: h.f.env, cwd: h.f.home, localEmbedder: { workerFile: null, cwd: h.f.home, runtimeFrom: path.join(scratch, 'void', 'x.js') } }); expect(await code(lib.prepare('handbook'))).toMatch(/^failed: the ONNX runtime \(onnxruntime-node\) was not found.*\. Fix: run ONNXRUNTIME_NODE_INSTALL=skip/);
  });
  it('verifyAdopt: an index the same weights built is adopted (and found by the built-in embedder afterwards); a damaged row is not', async () => {
    const h = host(); await h.lib.embed('handbook'); asService(h.f); const meta = path.join(h.f.store, 'handbook', VECTORS_META); const before = fs.readFileSync(meta);
    const r = await h.lib.verifyAdopt('handbook'); expect(r).toMatchObject({ id: 'handbook', state: 'adopted', checked: 4, identical: 4, minCosine: 1, rows: 4 }); expect(r).not.toHaveProperty('exitCode'); expect(Buffer.compare(fs.readFileSync(meta), before)).not.toBe(0);
    expect((await h.lib.search(PARAPHRASE, { k: 2 })).hits[0]!.via).toEqual(['semantic']); expect((await h.lib.embeddingStatus('handbook'))[0]).toMatchObject({ state: 'ready' });
    const g = host(); await g.lib.embed('handbook'); asService(g.f); const bin = path.join(g.f.store, 'handbook', 'vectors.bin'); const b = fs.readFileSync(bin); b[40] = (b[40]! + 50) & 0xff; fs.writeFileSync(bin, b); const gm = fs.readFileSync(path.join(g.f.store, 'handbook', VECTORS_META));
    const d = await g.lib.verifyAdopt('handbook'); expect(d).toMatchObject({ state: 'differs', checked: 4 }); expect(d.identical).toBe(3); expect(Buffer.compare(fs.readFileSync(path.join(g.f.store, 'handbook', VECTORS_META)), gm)).toBe(0);
  });
});
