// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `nexus-librarian index` with an embedding block: incremental embedding by content key, the estimate and the refusals (an endpoint off this machine needs --yes; a sensitive library never), an interrupted run,
// and the report side (status, doctor). The endpoint is a fake server on 127.0.0.1; the CLI runs as a child process (asynchronously: the fake server lives in this process).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { doctorExitCode, doctorReportAsync, formatDoctor } from '../../src/doctor.js';
import { embedIndex } from '../../src/neural.js';
import { buildIndex } from '../../src/store.js';
import { readVectors } from '../../src/vectors.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { FakeEmbeddingServer, fakeVector } from './fakeEmbeddingServer.js';
import { KEY, LEXICAL, LOTO, makeFx, PARAPHRASE, w, type Fx, type Spec } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let cliFile: string; const server = new FakeEmbeddingServer();
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-nindex-')); await server.start(); cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
}, 60000);
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { server.mode = 'ok'; server.dim = 512; server.resetCounters(); });

const fx = (spec: Spec = {}): Fx => makeFx(scratch, server.baseUrl, spec);
const nap = async (): Promise<undefined> => undefined;
const idx = (f: Fx, o: Parameters<typeof embedIndex>[4] = {}) => embedIndex(f.corpus(), f.cfg(), f.store, f.env, { sleep: nap, ...o });
const cli = (f: Fx, args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> => new Promise((resolve) => {
  const p = spawn(process.execPath, [cliFile, ...args], { cwd: f.home, env: f.env }); let stdout = ''; let stderr = '';
  p.stdout.on('data', (d: Buffer) => { stdout += d; }); p.stderr.on('data', (d: Buffer) => { stderr += d; }); p.on('close', (status) => resolve({ status, stdout, stderr }));
});
const count = (f: Fx): number => { const r = readVectors(f.store, 'handbook'); return r.state === 'ok' ? r.set.count : -1; };
const filesUnder = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe('incremental indexing by content key', () => {
  it('the first run embeds every passage; the second embeds none; an edited file re-embeds only its changed passages', async () => {
    const f = fx(); const n = f.chunks(); expect(n).toBe(4);
    const a = await idx(f); expect(a).toMatchObject({ state: 'embedded', embedded: n, reused: 0, exitCode: 0 }); expect(server.inputsSeen).toBe(n); expect(a.lines[0]).toMatch(/^handbook: embedded 4 passages \(0 reused\) with fake-a, 512-d int8, \d+ ms$/);
    server.resetCounters(); const b = await idx(f); expect(b).toMatchObject({ state: 'up-to-date', embedded: 0, reused: n }); expect(server.requests).toBe(0); expect(b.lines[0]).toBe('handbook: neural embeddings up to date (4 passages, fake-a, 512-d, int8)');
    w(path.join(f.docs, 'payroll.md'), fs.readFileSync(path.join(f.docs, 'payroll.md'), 'utf8').replace('Thursday', 'Friday')); server.resetCounters();
    const c = await idx(f); expect(c).toMatchObject({ state: 'embedded', embedded: 1, reused: 3 }); expect(server.inputsSeen).toBe(1); expect(count(f)).toBe(n);
  });
  it('inserting a section ABOVE existing passages shifts their ids (file#n) but not their content keys: only the new passage is embedded', async () => {
    const f = fx(); await idx(f);
    const chunkIds = (): string[] => buildIndex(f.corpus(), f.store).chunks.filter((c) => c.file.endsWith('loto.md')).map((c) => c.id); const idsBefore = chunkIds(); w(path.join(f.docs, 'loto.md'), '# Lockout tagout\n\n## Scope\nThis procedure applies to every press and every shear in the machine shop of the plant.\n\n' + LOTO.replace('# Lockout tagout\n\n', ''));
    server.resetCounters(); const r = await idx(f); expect(r).toMatchObject({ embedded: 1, reused: 4 }); expect(server.inputsSeen).toBe(1); expect(idsBefore).toHaveLength(1); expect(chunkIds()).toHaveLength(2); expect(chunkIds()).toContain(idsBefore[0]!.replace(/#0$/, '#1'));   // the old passage is now #1: its id moved, its vector did not
  });
  it('a passage that left the library leaves the vector file', async () => {
    const f = fx(); await idx(f); expect(count(f)).toBe(4); fs.unlinkSync(path.join(f.docs, 'payroll.md')); server.resetCounters(); const r = await idx(f); expect(r.state).toBe('up-to-date'); expect(server.requests).toBe(0); expect(count(f)).toBe(3);
  });
  it('batches of `batch` passages; `dimensions` is sent when configured and decides the vector length', async () => {
    const f = fx({ embedding: { batch: 3, dimensions: 64 } }); await idx(f); expect(server.requests).toBe(2); expect(server.bodies.map((b) => b.input!.length)).toEqual([3, 1]); expect(server.bodies[0]!.dimensions).toBe(64);
    const r = readVectors(f.store, 'handbook'); expect(r.state === 'ok' && r.set.dim).toBe(64);
  });
  it('--force embeds everything again; a changed model or storage format also does (the old vectors cannot answer for the new settings)', async () => {
    const f = fx(); await idx(f); server.resetCounters(); expect((await idx(f, { force: true })).embedded).toBe(4);
    f.spec.embedding = { model: 'fake-b' }; f.write(); server.resetCounters(); const m = await idx(f); expect(m).toMatchObject({ embedded: 4, reused: 0 }); const r = readVectors(f.store, 'handbook'); expect(r.state === 'ok' && r.set.meta.model).toBe('fake-b');
    f.spec.embedding = { model: 'fake-b', quantize: 'float32' }; f.write(); server.resetCounters(); expect((await idx(f)).embedded).toBe(4); const q = readVectors(f.store, 'handbook'); expect(q.state === 'ok' && q.set.meta.quantize).toBe('float32');
  });
  it('an interrupted run keeps what was embedded and the next run embeds only the rest', async () => {
    const f = fx({ embedding: { batch: 1 } }); let seen = 0;
    const flaky = (async (url: string, init: RequestInit) => { if (++seen > 2) return new Response('down', { status: 503 }); return fetch(url, init); }) as unknown as typeof fetch;
    const a = await idx(f, { fetchFn: flaky, flushEvery: 1 }); expect(a).toMatchObject({ state: 'failed', embedded: 2, exitCode: 1 }); expect(a.lines[0]).toMatch(/^handbook: embedding stopped after 2 of 4 passages: HTTP 503 from the endpoint\. What was embedded is kept; run nexus-librarian index handbook again to continue\.$/);
    expect(count(f)).toBe(2); server.resetCounters(); const b = await idx(f); expect(b).toMatchObject({ state: 'embedded', embedded: 2, reused: 2, exitCode: 0 }); expect(server.inputsSeen).toBe(2); expect(count(f)).toBe(4);
  });
  it('progress is reported per batch', async () => {
    const f = fx({ embedding: { batch: 2 } }); const seen: string[] = []; await idx(f, { onProgress: (p) => seen.push(`${p.done}/${p.total}`) }); expect(seen).toEqual(['2/4', '4/4']);
  });
});

describe('what leaves the machine, and the estimate', () => {
  const OFF_HOST = 'https://embeddings.example.invalid/v1';
  const spy = (): { fetchFn: typeof fetch; urls: string[] } => { const urls: string[] = []; return { urls, fetchFn: (async (url: string, init: RequestInit) => { urls.push(String(url)); const body = JSON.parse(String(init.body)) as { input: string[]; model: string }; return new Response(JSON.stringify({ data: body.input.map((t, index) => ({ index, embedding: fakeVector(t, 32, body.model) })) }), { status: 200 }); }) as unknown as typeof fetch }; };
  it('an endpoint off this machine: the estimate is printed, nothing is sent, exit 3, and --yes is what lets it through', async () => {
    const f = fx({ embedding: { baseUrl: OFF_HOST } }); const s = spy();
    const r = await idx(f, { fetchFn: s.fetchFn }); expect(s.urls).toEqual([]); expect(r).toMatchObject({ state: 'refused', exitCode: 3, estimate: { passages: 4 } }); expect(fs.existsSync(path.join(f.store, 'handbook', 'vectors.bin'))).toBe(false);
    const text = r.lines.join('\n'); expect(text).toMatch(/^handbook: not embedded\. It would send 4 of 4 passages \(0 reused\): about [\d,]+ characters, roughly [\d,]+ tokens, to embeddings\.example\.invalid, which is outside this machine and private networks\./); expect(text).toContain('Nothing was sent.'); expect(text).toContain('--yes');
    expect(text).not.toMatch(/\$|price|cost|usd|dollar|cent/i);     // a size, never a price
    expect(r.estimate!.tokens).toBe(Math.ceil(r.estimate!.chars / 4));
    const y = await idx(f, { fetchFn: s.fetchFn, yes: true }); expect(y).toMatchObject({ state: 'embedded', embedded: 4, exitCode: 0 }); expect(s.urls.length).toBe(1); expect(s.urls[0]).toBe(OFF_HOST + '/embeddings');
  });
  it('--dry-run prints the estimate for any endpoint, sends nothing and writes nothing', async () => {
    const f = fx(); const r = await idx(f, { dryRun: true }); expect(r.state).toBe('dry-run'); expect(r.lines[0]).toMatch(/^handbook: would embed 4 of 4 passages \(0 reused\): about [\d,]+ characters, roughly [\d,]+ tokens, to 127\.0\.0\.1:\d+\. Nothing was sent\.$/);
    expect(server.requests).toBe(0); expect(fs.existsSync(path.join(f.store, 'handbook', 'vectors.bin'))).toBe(false);
  });
  it('a nothing-to-embed run to an endpoint off this machine sends nothing and needs no --yes', async () => {
    const f = fx(); await idx(f); f.spec.embedding = { baseUrl: server.baseUrl }; const s = spy(); const r = await idx(f, { fetchFn: s.fetchFn }); expect(r.state).toBe('up-to-date'); expect(s.urls).toEqual([]);
  });
  it('a library marked sensitive refuses an endpoint off this machine, and --yes does not change that', async () => {
    const f = fx({ embedding: { baseUrl: OFF_HOST }, corpus: { sensitive: true } }); const s = spy();
    for (const yes of [false, true]) { const r = await idx(f, { fetchFn: s.fetchFn, yes }); expect(r).toMatchObject({ state: 'invalid', exitCode: 3 }); expect(r.lines[0]).toMatch(/this library is marked sensitive: its passages and questions may only go to an embedding endpoint on this machine or a private network \(embeddings\.example\.invalid is not\)\. --yes does not change this\./); }
    expect(s.urls).toEqual([]); const q = await f.lib().searchAsync(LEXICAL); expect(q.note).toMatch(/marked sensitive/); expect(q.hits[0]!.rel).toBe('fire.md');
  });
  it('a sensitive library may use an endpoint on this machine or a private network', async () => {
    const f = fx({ corpus: { sensitive: true } }); expect(await idx(f)).toMatchObject({ state: 'embedded', embedded: 4 }); expect((await f.lib().searchAsync(PARAPHRASE)).hits[0]!.rel).toBe('fire.md');
    for (const host of ['http://10.1.2.3:8080/v1', 'http://192.168.0.5/v1', 'http://172.20.0.9/v1', 'http://[::1]:11434/v1', 'http://localhost:11434/v1', 'http://gpu.local/v1']) { const g = fx({ embedding: { baseUrl: host }, corpus: { sensitive: true } }); expect((await idx(g, { dryRun: true })).state, host).toBe('dry-run'); }
  });
  it('moving the stored vectors to a new endpoint off this machine needs --yes too (a configuration file cannot redirect questions by itself)', async () => {
    const f = fx(); await idx(f); f.spec.embedding = { baseUrl: OFF_HOST }; f.write(); const s = spy();
    const r = await idx(f, { fetchFn: s.fetchFn }); expect(r.state).toBe('refused'); expect(r.lines[0]).toMatch(/the embedding endpoint changed from 127\.0\.0\.1:\d+ to embeddings\.example\.invalid, which is outside this machine and private networks/); expect(s.urls).toEqual([]);
    expect(await idx(f, { fetchFn: s.fetchFn, yes: true })).toMatchObject({ state: 'up-to-date' }); const v = readVectors(f.store, 'handbook'); expect(v.state === 'ok' && v.set.meta.endpointHost).toBe('embeddings.example.invalid');
  });
  it('a dry run after the endpoint moved off this machine records nothing: the next question still goes nowhere new (0.13.1)', async () => {
    const f = fx(); await idx(f); const snap = (): string => ['vectors.bin', 'vectors.meta.json'].map((n) => { const p = path.join(f.store, 'handbook', n); return fs.existsSync(p) ? fs.readFileSync(p).toString('base64') : '-'; }).join('|'); const before = snap(); f.spec.embedding = { baseUrl: OFF_HOST }; f.write(); const s = spy();
    const r = await idx(f, { fetchFn: s.fetchFn, dryRun: true }); expect(r.state).toBe('dry-run'); expect(r.lines[0]).toMatch(/the embedding endpoint would change from 127\.0\.0\.1:\d+ to embeddings\.example\.invalid, which is outside this machine and private networks: questions would be sent there\. Nothing was changed\. A run without --dry-run needs --yes\./);
    expect(s.urls).toEqual([]); expect(snap()).toBe(before);
    const v = readVectors(f.store, 'handbook'); expect(v.state === 'ok' && v.set.meta.endpointHost).toMatch(/^127\.0\.0\.1:\d+$/);
    expect((await idx(f, { fetchFn: s.fetchFn })).state).toBe('refused'); expect(s.urls).toEqual([]);
  });
  it('an invalid block is refused with the reason; LIBRARIAN_EMBEDDING=off builds nothing and says so', async () => {
    const f = fx({ embedding: { baseUrl: 'ftp://x/v1' } }); const r = await idx(f); expect(r).toMatchObject({ state: 'invalid', exitCode: 3 }); expect(r.lines[0]).toMatch(/baseUrl must start with http:\/\/ or https:\/\//);
    const g = fx({ env: { LIBRARIAN_EMBEDDING: 'off' } }); const o = await idx(g); expect(o.state).toBe('off'); expect(o.lines[0]).toBe('handbook: neural embeddings not built (switched off with LIBRARIAN_EMBEDDING=off)'); expect(server.requests).toBe(0);
    const h = fx({ embedding: null }); const n = await idx(h); expect(n).toMatchObject({ state: 'none', lines: [], exitCode: 0 });
  });
});

describe('the key is read from the environment and never goes anywhere else', () => {
  it('the Authorization header carries it; no output, no stored file and no note contains it', async () => {
    const f = fx(); const out: string[] = [];
    const i = await cli(f, ['index']); out.push(i.stdout, i.stderr); expect(i.status).toBe(0); expect(server.auths.every((a) => a === `Bearer ${KEY}`)).toBe(true); expect(server.auths.length).toBeGreaterThan(0);
    for (const a of [['search', PARAPHRASE, '--json'], ['ask', PARAPHRASE, '--json'], ['doctor'], ['doctor', '--json'], ['status'], ['status', '--json'], ['list'], ['--help']]) { const r = await cli(f, a); out.push(r.stdout, r.stderr); }
    server.mode = 'status401'; for (const a of [['search', LEXICAL, '--json'], ['doctor'], ['doctor', '--json']]) { const r = await cli(f, a); out.push(r.stdout, r.stderr); }
    expect(out.join('\n')).not.toContain(KEY); expect(out.join('\n')).not.toContain('sekret');
    for (const file of filesUnder(f.store)) expect(fs.readFileSync(file).includes(KEY), file).toBe(false);
    expect(fs.readFileSync(path.join(f.home, '.cortex/corpora.json'), 'utf8')).not.toContain(KEY);     // the configuration names the VARIABLE
  }, 60_000);   // a dozen command-line runs in a row: 5 s is not enough on a busy machine
  it('a key written into apiKeyEnv by mistake is refused and never echoed', async () => {
    const f = fx({ embedding: { apiKeyEnv: 'sk-live-abcdef1234567890' } }); const i = await cli(f, ['index']); const d = await cli(f, ['doctor']); const s = await cli(f, ['search', LEXICAL, '--json']);
    expect(i.status).toBe(3); for (const o of [i, d, s]) { expect(o.stdout + o.stderr).not.toContain('sk-live'); } expect(i.stdout).toMatch(/apiKeyEnv must be the NAME of an environment variable/); expect(server.requests).toBe(0);
  }, 60_000);   // a dozen command-line runs in a row: 5 s is not enough on a busy machine
  it('a baseUrl with a user name or password is refused and not echoed', async () => {
    const f = fx({ embedding: { baseUrl: 'http://user:hunter2@127.0.0.1:1/v1' } }); const i = await cli(f, ['index']); expect(i.stdout + i.stderr).not.toContain('hunter2'); expect(i.stdout).toMatch(/must not contain a user name or password/);
  });
  it('the vector files are private to the user', async () => {
    const f = fx(); await idx(f); const dir = path.join(f.store, 'handbook'); for (const n of ['vectors.bin', 'vectors.meta.json']) expect(fs.statSync(path.join(dir, n)).mode & 0o777, n).toBe(0o600);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'vectors.meta.json'), 'utf8')) as Record<string, unknown>; expect(Object.keys(meta).sort()).toEqual(['buildId', 'builtAt', 'count', 'dim', 'endpointHost', 'keys', 'model', 'prefixes', 'quantize', 'version']);
    expect(meta['endpointHost']).toMatch(/^127\.0\.0\.1:\d+$/); expect(JSON.stringify(meta)).not.toContain('http'); expect(fs.readdirSync(dir).filter((n) => n.includes('.tmp'))).toEqual([]);
  });
});

describe('the CLI', () => {
  it('index prints the embedding line and progress on stderr; search --json carries `note` only on a fallback; eval uses the neural leg', async () => {
    const f = fx(); const i = await cli(f, ['index']); expect(i.status).toBe(0); expect(i.stdout).toMatch(/^handbook: 4 chunks \(3 files parsed, 0 reused, 0 removed\)\nhandbook: embedded 4 passages \(0 reused\) with fake-a, 512-d int8, \d+ ms\n$/); expect(i.stderr).toContain('embedding [4/4] passages');
    const ok = JSON.parse((await cli(f, ['search', PARAPHRASE, '--json'])).stdout) as { hits: Array<{ rel: string }>; note?: string }; expect(ok.hits[0]!.rel).toBe('fire.md'); expect(ok).not.toHaveProperty('note');
    server.mode = 'status500'; const bad = JSON.parse((await cli(f, ['search', LEXICAL, '--json'])).stdout) as { hits: unknown[]; note?: string }; expect(bad.note).toMatch(/Neural embeddings were not used for handbook/);
    const text = (await cli(f, ['search', LEXICAL])).stdout; expect(text).toContain('Neural embeddings were not used for handbook');
    server.mode = 'ok'; w(path.join(f.home, 'cases.tsv'), `${PARAPHRASE}\tfire.md\nrecipe for sourdough bread with rye flour\t-\n`); const e = await cli(f, ['eval', path.join(f.home, 'cases.tsv'), '-k', '3']); expect(e.stdout).toContain('hit@1=1/1'); expect(e.stdout).toContain('negatives-that-fired=0/1');
    const a = await cli(f, ['ask', PARAPHRASE]); expect(a.stdout).toMatch(/\[1\] fire\.md/);
  });
  it('index --dry-run and the refusal without --yes through the real CLI (nothing is sent)', async () => {
    const f = fx({ embedding: { baseUrl: 'https://embeddings.example.invalid/v1' } }); const r = await cli(f, ['index']); expect(r.status).toBe(3); expect(r.stdout).toMatch(/handbook: not embedded\. It would send 4 of 4 passages/); expect(r.stdout).not.toMatch(/\$|price/i);
    const g = fx(); const d = await cli(g, ['index', '--dry-run']); expect(d.status).toBe(0); expect(d.stdout).toMatch(/would embed 4 of 4 passages/); expect(server.requests).toBe(0);
  });
  it('--help lists the embedding options only when a block is configured', async () => {
    const withBlock = (await cli(fx(), ['--help'])).stdout; expect(withBlock).toContain('Neural embeddings (an "embedding" block is configured)'); expect(withBlock).toContain('LIBRARIAN_EMBEDDING=off');
    const without = (await cli(fx({ embedding: null }), ['--help'])).stdout; expect(without).not.toContain('Neural embeddings');
  });
});

describe('status and doctor', () => {
  const doc = async (f: Fx) => doctorReportAsync(f.cfg(), { env: f.env, cwd: f.home, sleep: nap });
  it('built and answering: level 2 (the neural leg replaces sgrep, so a missing sgrep binary is no degradation), exit 0', async () => {
    const f = fx(); await idx(f); const r = await doc(f); expect(doctorExitCode(r)).toBe(0); expect(r.ok).toBe(true);
    expect(r.corpora[0]).toMatchObject({ status: 'ok', level: 2, levelNote: 'word matching + neural embeddings ok', neural: { state: 'ok', embedded: 4, total: 4, model: 'fake-a', dim: 512, quantize: 'int8', probe: { state: 'ok' } } });
    const t = formatDoctor(r); expect(t).toMatch(/\n  neural ok +\d+ ms  4 of 4 passages embedded \(fake-a, 512-d int8, 127\.0\.0\.1:\d+\)\n/); expect(t).toContain('  level: 2 (word matching + neural embeddings ok)'); expect(t).not.toContain('semantic search is not installed');
    const s = formatStatus(libraryStatus(f.home, { env: f.env, builtinDir: null }, f.cfg())); expect(s).toContain('    neural embeddings ready: 4 of 4 passages (fake-a, 512-d int8, 127.0.0.1:'); expect(s).toContain('    level: 2 (word matching + neural embeddings ready)');
    const j = libraryStatus(f.home, { env: f.env, builtinDir: null }, f.cfg()).libraries[0]!; expect(j).toMatchObject({ level: 2, levelNote: 'word matching + neural embeddings ready', neural: { state: 'ready', embedded: 4, total: 4 } });
  });
  it('no vectors yet: absent, the library is degraded (exit 1), level 1 with what answers instead', async () => {
    const f = fx({ sgrep: true }); const r = await doc(f); expect(doctorExitCode(r)).toBe(1); expect(r.corpora[0]).toMatchObject({ status: 'degraded', degraded: 'absent', level: 1, levelNote: 'word matching + sgrep ok; neural embeddings absent', neural: { state: 'absent' } });
    expect(formatDoctor(r)).toContain('  neural absent   no vectors are built yet: run nexus-librarian index handbook. Until then sgrep answers instead.'); expect(server.requests).toBe(0);
    expect(formatDoctor(r)).toContain('Semantic search is degraded for the 1 library checked (handbook): see the neural lines above (exit code 1).');
  });
  it('stale n of m: still level 2, exit 0, and it says how many passages wait', async () => {
    const f = fx(); await idx(f); w(path.join(f.docs, 'new.md'), '# Cafeteria\n\n## Opening hours\nThe cafeteria opens at seven and closes at three in the afternoon on weekdays.\n'); const r = await doc(f);
    expect(doctorExitCode(r)).toBe(0); expect(r.corpora[0]).toMatchObject({ level: 2, levelNote: 'word matching + neural embeddings ok (1 of 5 passages not embedded yet)', neural: { state: 'stale', embedded: 4, total: 5 } });
    expect(formatDoctor(r)).toMatch(/neural stale +\d+ ms  1 of 5 passages have no vector yet and are found by words only/);
  });
  it('model changed: reindex, exit 1, "run nexus-librarian index"; the endpoint is not called', async () => {
    const f = fx(); await idx(f); f.spec.embedding = { model: 'fake-b' }; f.write(); server.resetCounters(); const r = await doc(f); expect(server.requests).toBe(0);
    expect(r.corpora[0]).toMatchObject({ status: 'degraded', degraded: 'error', neural: { state: 'reindex', reason: 'the model changed (fake-a -> fake-b)' }, level: 1 }); expect(doctorExitCode(r)).toBe(1);
    expect(formatDoctor(r)).toContain('  neural reindex  the stored vectors cannot be used (the model changed (fake-a -> fake-b)): run nexus-librarian index handbook to rebuild them. Until then results use word matching only.');
  });
  it('the endpoint down (500) or slow (timeout) or answering with another dimension: error / timeout / reindex, each with exit 1', async () => {
    const f = fx({ embedding: { timeoutMs: 300 } }); await idx(f);
    server.mode = 'status500'; let r = await doc(f); expect(r.corpora[0]!.neural).toMatchObject({ state: 'error', probe: { state: 'error', message: 'HTTP 500 from the endpoint' } }); expect(doctorExitCode(r)).toBe(1); expect(r.corpora[0]!.degraded).toBe('error');
    server.mode = 'slow'; server.delayMs = 3000; r = await doc(f); expect(r.corpora[0]!.neural).toMatchObject({ state: 'timeout' }); expect(r.corpora[0]!.degraded).toBe('timeout'); expect(formatDoctor(r)).toMatch(/neural timeout +\d+ ms  the endpoint did not answer within 0\.3 s/);
    server.mode = 'ok'; server.dim = 128; r = await doc(f); expect(r.corpora[0]!.neural).toMatchObject({ state: 'reindex' }); expect(r.corpora[0]!.neural!.reason).toMatch(/wrong dimension/); expect(doctorExitCode(r)).toBe(1);
  });
  it('a switched-off block says so, and level 1 is reported as before', async () => {
    const f = fx({ sgrep: true, env: { LIBRARIAN_EMBEDDING: 'off' } }); const r = await doc(f); expect(r.corpora[0]).toMatchObject({ status: 'ok', level: 1, levelNote: 'word matching + sgrep ok', neural: { state: 'off', reason: 'switched off with LIBRARIAN_EMBEDDING=off' } }); expect(formatDoctor(r)).toContain('  neural embeddings off: switched off with LIBRARIAN_EMBEDDING=off');
    expect(server.requests).toBe(0);
  });
  it('engine "both" reports both legs; engine "embedding" never mentions sgrep', async () => {
    const f = fx({ sgrep: true, semantic: { engine: 'both' } }); await idx(f); const r = await doc(f); expect(r.corpora[0]).toMatchObject({ level: 2, levelNote: 'word matching + neural embeddings ok + sgrep ok' });
    const g = fx({ semantic: { engine: 'embedding' } }); await idx(g); const e = await doc(g); expect(e.corpora[0]).toMatchObject({ level: 2, levelNote: 'word matching + neural embeddings ok', folders: [] });
  });
  it('doctorReport (synchronous) never calls the endpoint: the neural leg is ready, not ok', async () => {
    const f = fx(); await idx(f); server.resetCounters(); const { doctorReport } = await import('../../src/doctor.js'); const r = doctorReport(f.cfg(), { env: f.env, cwd: f.home }); expect(server.requests).toBe(0); expect(r.corpora[0]!.neural).toMatchObject({ state: 'ready' }); expect(r.corpora[0]!.levelNote).toBe('word matching + neural embeddings ready');
  });
});
