// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The built-in embedder through the whole path (index, search, doctor, status) on a FAKE runtime: vectors are built and recorded with the weights hash, a paraphrase is found by the neural leg, a missing runtime
// leaves a search on words with the fix in its note, another weights file is "reindex" and never searched, and `--verify-adopt` hands over an index only when every sampled row is byte for byte the stored one.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { doctorExitCode, doctorReportAsync, formatDoctor } from '../../src/doctor.js';
import { sampleKeys, verifyAdopt } from '../../src/embed/adopt.js';
import { closeLocalEmbedders, type LocalOpts } from '../../src/embed/localEmbedder.js';
import { locateRuntime } from '../../src/embed/localFiles.js';
import { embedIndex, neuralHealth, neuralReport } from '../../src/neural.js';
import { openLibrary } from '../../src/library.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { readVectors, VECTORS_BIN, VECTORS_META } from '../../src/vectors.js';
import { SYNONYMS } from './fakeEmbeddingServer.js';
import { fakeFactory, wordsOf, writeModelDir } from './fakeLocal.js';
import { FIRE, LEXICAL, LOTO, makeFx, PARAPHRASE, PAYROLL, type Fx } from './fixture.js';

let scratch: string; let n = 0;
beforeAll(() => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-lidx-')); });
afterEach(async () => { await closeLocalEmbedders(); });
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const WORDS = wordsOf(FIRE, LOTO, PAYROLL, PARAPHRASE, LEXICAL); const SYN = { staff: 'employee', employees: 'employee', muster: 'gather', siren: 'alarm' };
void SYNONYMS;
interface Local { f: Fx; modelDir: string; opts: LocalOpts & { backend: ReturnType<typeof fakeFactory> } }
/** a library on disk whose configuration names the built-in embedder, with a model folder of its own and a fake runtime */
function local(spec: { corpus?: Record<string, unknown>; embedding?: Record<string, unknown> } = {}): Local {
  const modelDir = writeModelDir(path.join(scratch, `model-${++n}`), WORDS, SYN);
  const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { corpus: spec.corpus ?? {}, embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir, modelFile: 'model.onnx', threads: 1, batch: 3, maxTokens: 64, semanticMin: 0, precision: 'fake', ...(spec.embedding ?? {}) } });
  return { f, modelDir, opts: { backend: fakeFactory(), workerFile: null, cwd: f.home } };
}
const index = (l: Local, o: Parameters<typeof embedIndex>[4] = {}) => embedIndex(l.f.corpus(), l.f.cfg(), l.f.store, l.f.env, { local: l.opts, ...o });
const vecDir = (f: Fx): string => path.join(f.store, 'handbook');
const readMeta = (f: Fx): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(vecDir(f), VECTORS_META), 'utf8')) as Record<string, unknown>;
/** make the meta look as if an embedding service had built the index (same rows, nothing of the built-in embedder recorded) */
const asService = (f: Fx, host = '127.0.0.1:9'): void => { const m = readMeta(f); for (const k of ['provider', 'runtime', 'modelFile', 'modelSha256', 'tokenizerSha256', 'pooling', 'maxTokens', 'precision']) delete m[k]; m['endpointHost'] = host; fs.writeFileSync(path.join(vecDir(f), VECTORS_META), JSON.stringify(m)); };
const bytes = (f: Fx): { bin: Buffer; meta: Buffer } => ({ bin: fs.readFileSync(path.join(vecDir(f), VECTORS_BIN)), meta: fs.readFileSync(path.join(vecDir(f), VECTORS_META)) });

describe('building the vectors', () => {
  it('embeds every passage in batches of `batch`, records which weights, tokenizer and runtime made them, and a second run does nothing', async () => {
    const l = local(); const a = await index(l);
    expect(a).toMatchObject({ state: 'embedded', total: 4, embedded: 4, reused: 0, exitCode: 0 }); expect(a.lines[0]).toMatch(/^handbook: embedded 4 passages \(0 reused\) with fake-local, 16-d int8, \d+ ms$/);
    expect(l.opts.backend.made[0]!.runs.map((r) => r.batch)).toEqual([3, 1]);
    const m = readMeta(l.f); expect(m).toMatchObject({ provider: 'local', endpointHost: 'in-process', model: 'fake-local', dim: 16, runtime: 'fake-runtime@0.0.1', modelFile: 'model.onnx', modelSha256: sha(path.join(l.modelDir, 'model.onnx')), tokenizerSha256: sha(path.join(l.modelDir, 'tokenizer.json')), pooling: 'cls', maxTokens: 64, precision: 'fake', count: 4 });
    const runs = l.opts.backend.made[0]!.runs.length; const b = await index(l); expect(b).toMatchObject({ state: 'up-to-date', embedded: 0, reused: 4 }); expect(l.opts.backend.made[0]!.runs).toHaveLength(runs);
  });
  it('--dry-run says the passages stay inside this machine and loads nothing', async () => {
    const l = local(); const r = await index(l, { dryRun: true }); expect(r.state).toBe('dry-run'); expect(r.lines[0]).toMatch(/to the built-in embedder \(nothing leaves this machine\)\. Nothing was sent\.$/); expect(l.opts.backend.made).toHaveLength(0);
  });
  it('an edited file re-embeds only its changed passages', async () => {
    const l = local(); await index(l); fs.writeFileSync(path.join(l.f.docs, 'payroll.md'), PAYROLL.replace('Thursday', 'Friday')); const r = await index(l); expect(r).toMatchObject({ state: 'embedded', embedded: 1, reused: 3 });
  });
  it('a missing runtime stops the run before any work and says what to do; nothing is written', async () => {
    const l = local(); const r = await embedIndex(l.f.corpus(), l.f.cfg(), l.f.store, l.f.env, { local: { workerFile: null, cwd: l.f.home, runtimeFrom: path.join(scratch, 'void', 'x.js') } });
    expect(r).toMatchObject({ state: 'failed', exitCode: 1, embedded: 0 }); expect(r.lines[0]).toMatch(/^handbook: neural embeddings not built: the ONNX runtime \(onnxruntime-node\) was not found; looked in: /); expect(r.lines[1]).toBe('  Fix: run ONNXRUNTIME_NODE_INSTALL=skip npm install onnxruntime-node@~1.31.0 in the folder of your application, or set embedding.runtimeDir.'); expect(readVectors(l.f.store, 'handbook').state).toBe('absent');
  });
  it('another weights file means the old rows are not reused: everything is embedded again', async () => {
    const l = local(); await index(l); fs.writeFileSync(path.join(l.modelDir, 'model.onnx'), 'another conversion of the same model'); const fresh = { ...l.opts, backend: fakeFactory() };
    const r = await embedIndex(l.f.corpus(), l.f.cfg(), l.f.store, l.f.env, { local: fresh }); expect(r).toMatchObject({ state: 'embedded', embedded: 4, reused: 0 }); expect(readMeta(l.f)['modelSha256']).toBe(sha(path.join(l.modelDir, 'model.onnx')));
  });
  it('rows made through a service are not reused by the built-in embedder either (adopt them, or rebuild)', async () => {
    const l = local(); await index(l); asService(l.f); const r = await index(l, { dryRun: true }); expect(r.estimate!.passages).toBe(4);
  });
});

describe('searching', () => {
  it('a paraphrase with no word in common is found by the neural leg, in process', async () => {
    const l = local(); await index(l); const lib = openLibrary(l.f.cfg(), l.f.env, { local: l.opts });
    const r = await lib.searchAsync(PARAPHRASE, { k: 3 }); expect(r.hits[0]).toMatchObject({ file: expect.stringMatching(/fire\.md$/), via: ['semantic'] }); expect(r.note).toBeUndefined(); expect(neuralHealth()['handbook']).toMatchObject({ state: 'ok' });
    const w = await lib.searchAsync(LEXICAL, { k: 3 }); expect(w.hits[0]!.via).toContain('bm25');
  });
  it('with no runtime a search still answers on words, and its note names what is missing and the fix', async () => {
    const l = local(); await index(l); const lib = openLibrary(l.f.cfg(), l.f.env, { local: { workerFile: null, cwd: l.f.home, runtimeFrom: path.join(scratch, 'void', 'x.js') } });
    const r = await lib.searchAsync(LEXICAL, { k: 3 }); expect(r.hits[0]).toMatchObject({ file: expect.stringMatching(/fire\.md$/) }); expect(r.hits[0]!.via).toEqual(['bm25']);
    expect(r.note).toMatch(/^Neural embeddings were not used for handbook: the built-in embedder could not run: the ONNX runtime \(onnxruntime-node\) was not found; looked in: /); expect(r.note).toMatch(/Fix: run ONNXRUNTIME_NODE_INSTALL=skip npm install onnxruntime-node@~1\.31\.0 in the folder of your application/);
    expect(neuralHealth()['handbook']).toMatchObject({ state: 'error', provider: 'local', fix: expect.stringContaining('ONNXRUNTIME_NODE_INSTALL=skip') });
  });
  it('rows made by other weights are never searched: the outcome is "reindex", the note says why and what to run', async () => {
    const l = local(); await index(l); fs.writeFileSync(path.join(l.modelDir, 'model.onnx'), 'another conversion of the same model'); const lib = openLibrary(l.f.cfg(), l.f.env, { local: { ...l.opts, backend: fakeFactory() } });
    const r = await lib.searchAsync(PARAPHRASE, { k: 3 }); expect(r.hits.every((h) => !h.via.includes('semantic'))).toBe(true); expect(neuralHealth()['handbook']).toMatchObject({ state: 'reindex' }); expect(r.note).toMatch(/the stored vectors cannot be used \(the model file changed \(sha256 [0-9a-f]{12} -> [0-9a-f]{12}\)\); run nexus-librarian index handbook --force; results use word matching only\.$/);
  });
  it('a library that is marked sensitive uses the built-in embedder: it is private by construction', async () => {
    const l = local({ corpus: { sensitive: true } }); const i = await index(l); expect(i.state).toBe('embedded'); const r = await openLibrary(l.f.cfg(), l.f.env, { local: l.opts }).searchAsync(PARAPHRASE, { k: 3 }); expect(r.hits[0]!.via).toEqual(['semantic']);
  });
  it('a question that arrives while the model is still loading is answered on words, with a note that says so', async () => {
    const l = local(); await index(l); await closeLocalEmbedders(); const slow = Object.assign(async () => { await new Promise((r) => setTimeout(r, 600)); return (await fakeFactory()({} as never)); }, { made: [] });
    const lib = openLibrary({ ...l.f.cfg(), embedding: { ...l.f.cfg().embedding!, timeoutMs: 150 } }, l.f.env, { local: { backend: slow as never, workerFile: null, cwd: l.f.home } });
    const r = await lib.searchAsync(LEXICAL, { k: 3 }); expect(r.hits[0]!.file).toMatch(/fire\.md$/); expect(r.note).toMatch(/the embedding model is still loading/); expect(neuralHealth()['handbook']).toMatchObject({ state: 'timeout' });
  });
});

describe('status and doctor', () => {
  it('doctor loads the model, probes it and prints the embedder: files, runtime, hashes recorded and found, load time, memory', async () => {
    const l = local(); await index(l); const rt = path.join(scratch, 'rt-found'); fs.mkdirSync(rt);
    const r = await doctorReportAsync(l.f.cfg(), { env: l.f.env, cwd: l.f.home, local: l.opts }); const c = r.corpora[0]!; expect(c.neural).toMatchObject({ state: 'ok', provider: 'local', embedded: 4, total: 4, probe: { state: 'ok' } }); expect(c.level).toBe(2); expect(doctorExitCode(r)).toBe(0);
    expect(c.neural!.local).toMatchObject({ modelFileFound: true, tokenizerFound: true, threads: 1, found: { runtime: 'fake-runtime@0.0.1', modelSha256: sha(path.join(l.modelDir, 'model.onnx')) }, loaded: { thread: 'inline' } });
    const text = formatDoctor(r); expect(text).toMatch(/built-in embedder \(in this process: passages stay inside it\): 1 threads, batch 3, up to 64 tokens, cls pooling/); expect(text).toContain(`model folder ${l.modelDir}: model.onnx`); expect(text).toMatch(/vectors recorded: weights [0-9a-f]{12}, tokenizer [0-9a-f]{12}, fake-runtime@0\.0\.1; loaded now: weights [0-9a-f]{12}/); expect(text).toMatch(/loaded in \d+ ms .* resident memory of the process \d+ MB/);
    void rt;
  });
  it('doctor with a missing runtime degrades the library, names every place looked at, and prints one fix line', async () => {
    const l = local(); await index(l); const r = await doctorReportAsync(l.f.cfg(), { env: l.f.env, cwd: l.f.home, local: { workerFile: null, runtimeFrom: path.join(scratch, 'void', 'x.js') } });
    const c = r.corpora[0]!; expect(c.neural).toMatchObject({ state: 'error', provider: 'local', fix: expect.stringContaining('ONNXRUNTIME_NODE_INSTALL=skip npm install') }); expect(c.status).toBe('degraded'); expect(doctorExitCode(r)).toBe(1); expect(c.nextLevel).toMatch(/^for level 2 run ONNXRUNTIME_NODE_INSTALL=skip npm install/);
    const text = formatDoctor(r); expect(text).toMatch(/neural error .*the ONNX runtime \(onnxruntime-node\) was not found; looked in: .*the librarian's own install .*the current project/); expect(text.split('\n').filter((x) => /^ {2}fix: run ONNXRUNTIME_NODE_INSTALL=skip/.test(x))).toHaveLength(1); expect(text).toMatch(/runtime NOT FOUND; looked in/);
  });
  it('doctor with a missing weights file says which file, in which folder, and what to copy', async () => {
    const l = local(); await index(l); fs.unlinkSync(path.join(l.modelDir, 'model.onnx')); const r = await doctorReportAsync(l.f.cfg(), { env: l.f.env, cwd: l.f.home, local: l.opts });
    expect(r.corpora[0]!.neural).toMatchObject({ state: 'error', reason: `model.onnx is missing from the model folder ${l.modelDir}`, fix: `copy model.onnx into ${l.modelDir}` }); expect(formatDoctor(r)).toContain(`  fix: copy model.onnx into ${l.modelDir}`);
  });
  it('status runs nothing: vectors that match say "ready" and that the model is not loaded here; a missing piece says what and how to fix it', async () => {
    const l = local(); const rt = path.join(scratch, 'rt-status'); fs.mkdirSync(path.join(rt, 'node_modules', 'onnxruntime-node', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(rt, 'node_modules', 'onnxruntime-node', 'package.json'), JSON.stringify({ name: 'onnxruntime-node', version: '1.31.1', main: 'dist/index.js' })); fs.writeFileSync(path.join(rt, 'node_modules', 'onnxruntime-node', 'dist', 'index.js'), '');
    const withRt = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir: l.modelDir, modelFile: 'model.onnx', runtimeDir: rt, threads: 1, batch: 3, maxTokens: 64, semanticMin: 0 } });
    await embedIndex(withRt.corpus(), withRt.cfg(), withRt.store, withRt.env, { local: { backend: fakeFactory(), workerFile: null, cwd: withRt.home } });
    const s = libraryStatus(withRt.home, { env: withRt.env }, withRt.cfg()); const lib = s.libraries[0]!; expect(lib.neural).toMatchObject({ state: 'ready', provider: 'local', embedded: 4, total: 4 }); expect(formatStatus(s)).toMatch(/neural embeddings ready: 4 of 4 passages \(fake-local, 16-d int8, in-process\); the model is not loaded here \(nexus-librarian doctor\)/);
    if (locateRuntime({ cwd: l.f.home }).found) return;   // (this machine has a runtime of its own on the librarian's path: the missing-runtime half cannot be shown here)
    const none = libraryStatus(l.f.home, { env: l.f.env }, l.f.cfg()).libraries[0]!; expect(none.neural).toMatchObject({ state: 'error', provider: 'local', fix: expect.stringContaining('ONNXRUNTIME_NODE_INSTALL=skip') }); expect(formatStatus(libraryStatus(l.f.home, { env: l.f.env }, l.f.cfg()))).toMatch(/neural embeddings error: the ONNX runtime[^\n]*\n\s+fix: run ONNXRUNTIME_NODE_INSTALL=skip/);
  });
  it('the report of a service-built index tells the one line to adopt it or rebuild it', async () => {
    const l = local(); await index(l); asService(l.f);
    const rep2 = neuralReport(l.f.cfg(), l.f.corpus(), l.f.store, l.f.env, [], l.opts); expect(rep2).toMatchObject({ state: 'reindex', fix: 'run nexus-librarian index handbook --verify-adopt to keep them if the built-in embedder reproduces them, otherwise nexus-librarian index handbook --force' }); expect(rep2.reason).toMatch(/built through an embedding service \(127\.0\.0\.1:9\)/);
  });
});

describe('--verify-adopt', () => {
  const adopt = (l: Local, o: { sample?: number } = {}) => verifyAdopt(l.f.corpus(), l.f.cfg(), l.f.store, l.f.env, { ...o, local: l.opts });
  it('every sampled row identical: only the meta file is rewritten, the rows and the build id stay, and the index is searched by the built-in embedder from then on', async () => {
    const l = local(); await index(l); asService(l.f, '127.0.0.1:9'); const before = bytes(l.f); const bid = readMeta(l.f)['buildId'];
    const r = await adopt(l); expect(r).toMatchObject({ state: 'adopted', exitCode: 0, checked: 4, identical: 4, minCosine: 1, rows: 4 }); expect(r.lines[0]).toBe('handbook: adopted 4 stored rows: all 4 sampled rows are identical to the ones the service made (lowest cosine 1). Only vectors.meta.json was rewritten; the vectors are as they were. Questions are now embedded inside this process.');
    expect(Buffer.compare(bytes(l.f).bin, before.bin)).toBe(0); expect(Buffer.compare(bytes(l.f).meta, before.meta)).not.toBe(0);
    expect(readMeta(l.f)).toMatchObject({ provider: 'local', endpointHost: 'in-process', buildId: bid, modelSha256: sha(path.join(l.modelDir, 'model.onnx')), tokenizerSha256: sha(path.join(l.modelDir, 'tokenizer.json')), runtime: 'fake-runtime@0.0.1', pooling: 'cls', maxTokens: 64, adoptedFrom: { endpointHost: '127.0.0.1:9', checked: 4, identical: 4, minCosine: 1 } });
    const lib = openLibrary(l.f.cfg(), l.f.env, { local: { ...l.opts, backend: fakeFactory() } }); const s = await lib.searchAsync(PARAPHRASE, { k: 3 }); expect(s.hits[0]!.via).toEqual(['semantic']); expect(neuralHealth()['handbook']).toMatchObject({ state: 'ok' });
    expect((await adopt(l)).state).toBe('already');
  });
  it('one differing row: NOTHING is changed (both files byte for byte), the answer counts the rows and says how to rebuild', async () => {
    const l = local(); await index(l); asService(l.f); const bin = path.join(vecDir(l.f), VECTORS_BIN); const b = fs.readFileSync(bin); b[16 + 16 * 2 + 3] = (b[16 + 16 * 2 + 3]! + 40) & 0xff; fs.writeFileSync(bin, b);   // a byte of row 3
    const before = bytes(l.f); const r = await adopt(l);
    expect(r).toMatchObject({ state: 'differs', exitCode: 1, checked: 4, identical: 3 }); expect(r.minCosine!).toBeLessThan(1); expect(r.lines[0]).toMatch(/^handbook: 3 of 4 sampled rows are identical to the stored rows; the lowest cosine is 0\.\d+\. The built-in embedder does not reproduce this index .* Nothing was changed\. Rebuild with nexus-librarian index handbook --force\.$/);
    const after = bytes(l.f); expect(Buffer.compare(after.bin, before.bin)).toBe(0); expect(Buffer.compare(after.meta, before.meta)).toBe(0);
  });
  it('rows built with another weights file (every row differs) are not adopted', async () => {
    const l = local(); await index(l); asService(l.f); const tf = path.join(l.modelDir, 'tokenizer.json'); const tj = JSON.parse(fs.readFileSync(tf, 'utf8')) as { model: { vocab: Record<string, number> } };
    tj.model.vocab = Object.fromEntries(Object.entries(tj.model.vocab).map(([k, v]) => [k, v < 1000 ? v : v + 7])); fs.writeFileSync(tf, JSON.stringify(tj));   // another vocabulary numbering: every id, so every row, moves
    const before = bytes(l.f); const r = await adopt({ ...l, opts: { ...l.opts, backend: fakeFactory() } }); expect(r.state).toBe('differs'); expect(r.identical).toBeLessThan(r.checked); expect(Buffer.compare(bytes(l.f).meta, before.meta)).toBe(0);
  });
  it('the refusals say why and change nothing: no block, an endpoint, no vectors, another model name, another quantisation', async () => {
    const l = local(); expect((await adopt(l)).lines[0]).toBe('handbook: no vectors are built yet, so there is nothing to adopt. Run nexus-librarian index handbook.');
    await index(l); asService(l.f); const before = bytes(l.f);
    const other = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: null }); expect((await verifyAdopt(other.corpus(), other.cfg(), other.store, other.env, {})).lines[0]).toBe('handbook: no embedding block applies to this library, so there is nothing to adopt.');
    const ep = makeFx(scratch, 'http://127.0.0.1:1/v1', {}); expect((await verifyAdopt(ep.corpus(), ep.cfg(), ep.store, ep.env, {})).lines[0]).toMatch(/^handbook: --verify-adopt hands an index to the built-in embedder; the settings of this library name an endpoint/);
    const m = readMeta(l.f); fs.writeFileSync(path.join(vecDir(l.f), VECTORS_META), JSON.stringify({ ...m, model: 'another-model' })); expect((await adopt(l)).lines[0]).toMatch(/^handbook: the stored vectors name the model another-model and the settings name fake-local\. Nothing was changed\. Rebuild with/);
    fs.writeFileSync(path.join(vecDir(l.f), VECTORS_META), JSON.stringify({ ...m, prefixes: { query: '', document: 'doc: ' } })); expect((await adopt(l)).lines[0]).toMatch(/document prefix differs/);
    fs.writeFileSync(path.join(vecDir(l.f), VECTORS_META), before.meta); expect(Buffer.compare(bytes(l.f).meta, before.meta)).toBe(0);
  });
  it('a missing runtime is reported with its fix and nothing is changed', async () => {
    const l = local(); await index(l); asService(l.f); const before = bytes(l.f); const r = await verifyAdopt(l.f.corpus(), l.f.cfg(), l.f.store, l.f.env, { local: { workerFile: null, cwd: l.f.home, runtimeFrom: path.join(scratch, 'void', 'x.js') } });
    expect(r).toMatchObject({ state: 'unusable', exitCode: 1 }); expect(r.lines[0]).toMatch(/^handbook: the built-in embedder could not load: the ONNX runtime/); expect(r.lines[1]).toMatch(/^ {2}Fix: run ONNXRUNTIME_NODE_INSTALL=skip/); expect(r.lines.at(-1)).toBe('Nothing was changed.'); expect(Buffer.compare(bytes(l.f).meta, before.meta)).toBe(0);
  });
  it('the sample is up to 20 stored keys, sorted and evenly spaced, the same whatever the order they are given in', () => {
    const keys = Array.from({ length: 50 }, (_, i) => crypto.createHash('sha1').update(String(i)).digest('hex')); const a = sampleKeys(keys); const b = sampleKeys([...keys].reverse());
    expect(a).toHaveLength(20); expect(b).toEqual(a); expect(a).toEqual([...a].sort()); expect(new Set(a).size).toBe(20); expect(a[0]).toBe([...keys].sort()[0]);
    expect(sampleKeys(keys.slice(0, 7))).toEqual([...keys.slice(0, 7)].sort()); expect(sampleKeys(keys, 5)).toHaveLength(5); expect(sampleKeys([])).toEqual([]);
  });
});
