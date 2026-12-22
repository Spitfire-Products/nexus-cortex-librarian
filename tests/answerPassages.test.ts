// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.13.0: `answer.passages` (how many passages an answer is made from) and `answer.maxPassageChars` (the cut of each passage the model is sent), on every face that answers: the core, the programmatic API, the HTTP
// route, the MCP tool and the command line. A caller's own k wins; without the settings nothing changes. A fake chat endpoint on 127.0.0.1; the request bodies it received are inspected.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLibrarian } from '../src/api.js';
import { answerReads } from '../src/answer.js';
import { loadConfig, type AnswerConfig, type LibrarianConfig } from '../src/config.js';
import { doctorReport, formatDoctor } from '../src/doctor.js';
import { createHttpServer } from '../src/http/server.js';
import { addKey } from '../src/http/keys.js';
import { openLibrary } from '../src/library.js';
import { createLibrarianMCP } from '../src/mcp.js';
import { formatStatus, libraryStatus } from '../src/status.js';
import { resetCaches } from '../src/store.js';
import { FakeChat } from './http/fixture.js';

const Q = 'how is the torque wrench checked';
const chat = new FakeChat(); let tmp: string; let docs: string; let home: string; let env: NodeJS.ProcessEnv;
const LONG = 'The gauge sheet records each reading with the date and the name of the person who took it. '.repeat(8).trim();

beforeAll(async () => {
  await chat.start();
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-reads-'))); docs = path.join(tmp, 'docs'); home = path.join(tmp, 'home');
  fs.mkdirSync(docs, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  for (let i = 1; i <= 24; i++) fs.writeFileSync(path.join(docs, `bench-${String(i).padStart(2, '0')}.md`), `# Bench ${i}\n\nThe torque wrench on bench ${i} is checked against the reference arm before the shift starts. ${LONG} END-OF-BENCH-${i}\n`);
  // (a words-only search offers 12 passages; these tests are about the answer settings, so the word leg is widened to have 24 to choose from)
  env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1', LIBRARIAN_LEX_DEPTH: '24' } as NodeJS.ProcessEnv;
});
afterAll(async () => { await chat.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { chat.bodies = []; resetCaches(); });

const model = (extra: Record<string, unknown> = {}): AnswerConfig => ({ provider: 'openai-compatible', baseUrl: chat.baseUrl, model: 'chat-small', maxContextChars: 100000, ...extra } as AnswerConfig);
/** the configuration as a file under the test's own home, so every face reads it */
const config = (answer?: Record<string, unknown>): LibrarianConfig => {
  fs.writeFileSync(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(tmp, 'store'), ...(answer ? { answer } : {}), corpora: [{ id: 'bench', paths: [docs], semantic: false }] }));
  return loadConfig(env, home, null);
};
/** the passages one request to the fake model held: their numbers and their texts */
const sent = (body: string): Array<{ n: number; text: string }> => {
  const user = (JSON.parse(body) as { messages: Array<{ content: string }> }).messages[1]!.content;
  return user.slice(user.indexOf('Passages:\n\n') + 'Passages:\n\n'.length, user.lastIndexOf('\n\nQuestion: ')).split(/\n\n(?=\[\d+\] )/).map((b) => ({ n: Number(/^\[(\d+)\]/.exec(b)![1]), text: b.slice(b.indexOf('\n') + 1) }));
};

describe('answerReads: the effective values', () => {
  it('without settings: 6 passages, no cut, 9000 characters', () => {
    for (const c of [undefined, {}]) expect(answerReads(c)).toEqual({ passages: 6, passagesSet: false, maxPassageChars: null, maxContextChars: 9000, problems: [] });
  });
  it('takes the settings', () => { expect(answerReads({ passages: 14, maxPassageChars: 2200, maxContextChars: 32000 })).toEqual({ passages: 14, passagesSet: true, maxPassageChars: 2200, maxContextChars: 32000, problems: [] }); });
  it('a value that cannot be used is named and the default applies', () => {
    for (const passages of [0, 21, 2.5, '14']) { const r = answerReads({ passages } as unknown as AnswerConfig); expect(r.passagesSet, String(passages)).toBe(false); expect(r.passages).toBe(6); expect(r.problems).toEqual(['"passages" in the "answer" block must be a whole number from 1 to 20']); }
    for (const maxPassageChars of [0, 99, 100.5, 'all']) { const r = answerReads({ maxPassageChars } as unknown as AnswerConfig); expect(r.maxPassageChars, String(maxPassageChars)).toBeNull(); expect(r.problems[0]).toMatch(/at least 100/); }
  });
});

describe('the passages an answer is made from', () => {
  it('without the settings: 6 passages, each whole (as before)', async () => {
    const r = await openLibrary(config(model() as Record<string, unknown>), env).ask(Q);
    expect(r.hits).toHaveLength(6); expect(sent(chat.bodies[0]!)).toHaveLength(6); for (const p of sent(chat.bodies[0]!)) expect(p.text).toContain('END-OF-BENCH-');
    expect(r.answer.note).toBeUndefined();
  });
  it('answer.passages 14: fourteen are retrieved and sent; a k of the caller wins', async () => {
    const lib = openLibrary(config({ ...model(), passages: 14 }), env);
    expect((await lib.ask(Q)).hits).toHaveLength(14); expect(sent(chat.bodies[0]!).map((p) => p.n)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    chat.bodies = []; expect((await lib.ask(Q, { k: 3 })).hits).toHaveLength(3); expect(sent(chat.bodies[0]!)).toHaveLength(3);
    chat.bodies = []; expect((await lib.ask(Q, { k: 18 })).hits).toHaveLength(18);
    expect(lib.search(Q)).toHaveLength(6);   // the setting is about answers, not about a passage search
  });
  it('is an upper limit: a words-only search has 12 passages to offer', async () => {
    const r = await openLibrary(config({ ...model(), passages: 14 }), { ...env, LIBRARIAN_LEX_DEPTH: '12' }).ask(Q); expect(r.hits).toHaveLength(12);
  });
  it('holds for the extractive answer too', async () => {
    const r = await openLibrary(config({ passages: 11 }), env).ask(Q); expect(r.answer.mode).toBe('extractive'); expect(r.answer.sources).toHaveLength(11); expect(chat.bodies).toHaveLength(0);
  });
  it('maxPassageChars cuts what the model is sent; the passages returned stay whole', async () => {
    const r = await openLibrary(config({ ...model(), maxPassageChars: 120 }), env).ask(Q);
    for (const p of sent(chat.bodies[0]!)) { expect(p.text).toHaveLength(120); expect(p.text).not.toContain('END-OF-BENCH-'); }
    for (const h of r.hits) expect(h.text).toContain('END-OF-BENCH-');
  });
  it('the cut lets more passages into the same context', async () => {
    await openLibrary(config({ ...model(), maxContextChars: 3000, passages: 14 }), env).ask(Q); const whole = sent(chat.bodies[0]!).length;
    chat.bodies = []; await openLibrary(config({ ...model(), maxContextChars: 3000, passages: 14, maxPassageChars: 150 }), env).ask(Q);
    expect(whole).toBeLessThan(5); expect(sent(chat.bodies[0]!)).toHaveLength(14);
  });
  it('sources list only the passages the model was sent when maxContextChars cut the rest; the passages returned stay whole (0.13.1)', async () => {
    const lib = openLibrary(config({ ...model(), maxContextChars: 3000, passages: 14 }), env); const r = await lib.ask(Q);
    const got = sent(chat.bodies[0]!).map((p) => p.n); expect(got.length).toBeGreaterThan(0); expect(got.length).toBeLessThan(14);
    expect(r.hits).toHaveLength(14); expect(r.answer.mode).toBe('model'); expect(r.answer.sources.map((s) => s.n)).toEqual(got);
    const api = createLibrarian({ config: config({ ...model(), maxContextChars: 3000, passages: 14 }), env }); const a = await api.answer(Q);
    expect(a.hits).toHaveLength(14); expect(a.sources).toHaveLength(got.length); expect(a.answer.sources).toEqual(a.sources); await api.close();
    // the extractive answer reads every passage, so it lists every one
    expect((await openLibrary(config({ maxContextChars: 3000, passages: 14 }), env).ask(Q)).answer.sources).toHaveLength(14);
  });
  it('an unusable value is said with the model answer and the default applies', async () => {
    const r = await openLibrary(config({ ...model(), passages: 99 }), env).ask(Q);
    expect(r.answer.mode).toBe('model'); expect(r.hits).toHaveLength(6); expect(r.answer.note).toBe('"passages" in the "answer" block must be a whole number from 1 to 20 (ignored)');
  });
});

describe('every face honours the setting and takes an explicit value', () => {
  it('the programmatic API, with and without dedupe', async () => {
    const lib = createLibrarian({ config: config({ ...model(), passages: 12 }), env });
    expect((await lib.answer(Q)).hits).toHaveLength(12); expect((await lib.answer(Q, { k: 2 })).hits).toHaveLength(2); expect((await lib.answer(Q, { dedupe: 'document' })).hits).toHaveLength(12);
    expect((await lib.search(Q)).hits).toHaveLength(6);
    await lib.close();
  });
  it('the HTTP answer route, also with mode extractive', async () => {
    const keysFile = path.join(tmp, 'keys', 'librarian-keys.json'); const srv = createHttpServer({ host: '127.0.0.1', port: 0, env, config: config({ ...model(), passages: 13 }), keysFile, log: () => undefined });
    const at = await srv.listen(); const key = addKey(keysFile, { libraries: ['bench'] }).key;
    const call = async (body: unknown): Promise<any> => (await fetch(`http://127.0.0.1:${at.port}/v1/answer`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    try {
      expect((await call({ query: Q })).hits).toHaveLength(13); expect(sent(chat.bodies[0]!)).toHaveLength(13);
      expect((await call({ query: Q, k: 4 })).hits).toHaveLength(4);
      chat.bodies = []; const x = await call({ query: Q, mode: 'extractive' }); expect(x.answer.mode).toBe('extractive'); expect(x.hits).toHaveLength(13); expect(chat.bodies).toHaveLength(0);
    } finally { await srv.close(); }
  });
  it('the MCP tool corpus_answer', async () => {
    config({ ...model(), passages: 15 });
    const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(undefined, { env, workerFile: null }); const client = new Client({ name: 't', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const cwd = process.cwd();
    try {
      await client.callTool({ name: 'corpus_answer', arguments: { query: Q, cwd: home } }); expect(sent(chat.bodies[0]!)).toHaveLength(15);
      chat.bodies = []; await client.callTool({ name: 'corpus_answer', arguments: { query: Q, k: 5, cwd: home } }); expect(sent(chat.bodies[0]!)).toHaveLength(5);
    } finally { await client.close(); await server.close(); expect(process.cwd()).toBe(cwd); }
  });
  it('the command line: ask takes the setting, ask -k wins, search does not', async () => {
    config({ ...model(), passages: 14 });
    const pkg = fileURLToPath(new URL('..', import.meta.url)); const cli = path.join(tmp, 'cli.mjs');
    await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
    // (not spawnSync: the fake model answers from this process)
    const run = (args: string[]): Promise<string> => new Promise((resolve, reject) => { const c = spawn(process.execPath, [cli, ...args], { cwd: home, env, timeout: 30000 }); let out = ''; let err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err || out)))); });
    expect(JSON.parse(await run(['ask', Q, '--json'])).hits).toHaveLength(14);
    expect(JSON.parse(await run(['ask', Q, '--json', '-k', '7'])).hits).toHaveLength(7);
    expect(JSON.parse(await run(['search', Q, '--json'])).hits).toHaveLength(6);
    // (0.13.1) a library that does not exist is said, with exit code 3, and nothing is indexed (before: no output, exit code 0)
    const exit = (args: string[]): Promise<{ code: number | null; out: string; err: string }> => new Promise((resolve) => { const c = spawn(process.execPath, [cli, ...args], { cwd: home, env, timeout: 30000 }); let out = ''; let err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => resolve({ code, out, err })); });
    for (const args of [['index', 'no-such-library'], ['index', 'no-such-library', '--dry-run']]) expect(await exit(args)).toEqual({ code: 3, out: '', err: 'No library "no-such-library". Known: bench. Nothing was indexed.\n' });
    expect((await exit(['index', 'bench'])).code).toBe(0);
  }, 60000);
});

describe('doctor and status print the effective values', () => {
  const view = (answer?: Record<string, unknown>): { doctor: string; status: string; reads: unknown } => {
    const cfg = config(answer); openLibrary(cfg, env).search(Q);
    const s = libraryStatus(home, { env }, cfg);
    return { doctor: formatDoctor(doctorReport(cfg, { env, cwd: home, all: true })), status: formatStatus(s), reads: s.libraries[0]!.answerLeg.reads };
  };
  it('with a model: the count, the cut and the context', () => {
    const v = view({ ...model(), passages: 14, maxPassageChars: 2200, maxContextChars: 32000 });
    const line = 'answer reads: up to 14 passages (answer.passages; -k / k of a call wins), each cut to 2200 characters, at most 32000 characters together';
    expect(v.doctor).toContain(line); expect(v.status).toContain(line); expect(v.reads).toEqual({ passages: 14, passagesSet: true, maxPassageChars: 2200, maxContextChars: 32000, problems: [] });
  });
  it('the defaults, when the block sets neither', () => {
    const v = view(model() as Record<string, unknown>); expect(v.doctor).toContain('answer reads: up to 6 passages (the default; -k / k of a call wins), each in full, at most 100000 characters together');
  });
  it('an extractive block says the count only; a value that cannot be used is named', () => {
    const v = view({ passages: 40 }); expect(v.doctor).toContain('answer reads: up to 6 passages (the default; -k / k of a call wins); "passages" in the "answer" block must be a whole number from 1 to 20 (ignored)');
  });
  it('no answer block: the report is as it was', () => { const v = view(); expect(v.doctor).not.toContain('answer reads'); expect(v.status).not.toContain('answer reads'); expect(v.reads).toBeUndefined(); });
});
