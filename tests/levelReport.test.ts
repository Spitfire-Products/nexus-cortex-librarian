// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The level report (0.8.0): which retrieval level an install runs at, how answers are made (extractive, or a model at a host, private or not), what is not configured and how to reach the next level, per library and for the install.
// Every combination: no sgrep / sgrep installed (status) / sgrep ok (doctor) / neural embeddings ok, with no answer model, a model on a private network, a model off it, and a `sensitive` library with a model off it. The sgrep binary is a fake
// script, the embedding endpoint a fake server on 127.0.0.1; no answer endpoint is ever called (the rules are checked on the decision, and the one `ask` below is a refused one that sends nothing).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLibrarian } from '../src/api.js';
import { loadConfig, type LibrarianConfig } from '../src/config.js';
import { doctorReport, doctorReportAsync, formatDoctor } from '../src/doctor.js';
import { embedIndex } from '../src/neural.js';
import { answerLegOf, levelDetails, summarizeLevels, type LevelRow } from '../src/levelReport.js';
import { openLibrary } from '../src/library.js';
import { formatStatus, libraryStatus } from '../src/status.js';
import { resetCaches } from '../src/store.js';
import { resetSemanticHealth } from '../src/sgrep.js';
import { FakeEmbeddingServer } from './embedding/fakeEmbeddingServer.js';
import { FIRE, LOTO, w } from './embedding/fixture.js';

let scratch: string; const server = new FakeEmbeddingServer(); let n = 0;
beforeAll(async () => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-levelrep-')); await server.start(); });
afterAll(async () => { await server.stop(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(() => { resetSemanticHealth(); resetCaches(); server.mode = 'ok'; server.dim = 64; server.resetCounters(); });

interface Opts { sgrep?: 'ok' | 'none'; answer?: Record<string, unknown>; embedding?: boolean; sensitive?: boolean; second?: boolean; key?: boolean }
/** a synthetic install: one library `handbook` (and, with `second`, `notes`, marked sensitive when `sensitive`), a fake sgrep or none, an answer block, an embedding block pointing at the fake server */
function install(o: Opts = {}): { home: string; env: NodeJS.ProcessEnv; cfg: () => LibrarianConfig } {
  n++; const home = fs.mkdtempSync(path.join(scratch, `home${n}-`)); const docs = path.join(home, 'handbook'); const notes = path.join(home, 'notes');
  w(path.join(docs, 'fire.md'), FIRE); w(path.join(docs, 'loto.md'), LOTO); if (o.second) w(path.join(notes, 'loto.md'), LOTO);
  let sgrep = path.join(home, 'no-such-sgrep');
  if (o.sgrep === 'ok') { sgrep = path.join(home, 'sgrep'); w(sgrep, `#!/bin/sh\necho '[{"path":"fire.md","start":1,"end":6,"scores":{"semantic":0.9}}]'\n`); fs.chmodSync(sgrep, 0o755); }
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: sgrep, ...(o.key ? { LEVEL_TEST_KEY: 'a-key-value-that-must-never-be-printed' } : {}) } as NodeJS.ProcessEnv;
  const corpora = [{ id: 'handbook', title: 'Handbook', paths: [docs], ...(o.sensitive && !o.second ? { sensitive: true } : {}) }, ...(o.second ? [{ id: 'notes', title: 'Notes', paths: [notes], ...(o.sensitive ? { sensitive: true } : {}) }] : [])];
  w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), ...(o.answer ? { answer: o.answer } : {}), ...(o.embedding ? { embedding: { baseUrl: server.baseUrl, model: 'fake-a', dimensions: 64 } } : {}), corpora }));
  return { home, env, cfg: () => loadConfig(env, home, null) };
}
const MODEL = { provider: 'openai-compatible', model: 'chat-small' };
const PRIVATE = { ...MODEL, baseUrl: 'http://127.0.0.1:11434/v1' }; const PUBLIC = { ...MODEL, baseUrl: 'https://api.example.com/v1' };
const lines = (t: string, re: RegExp): string[] => t.split('\n').filter((l) => re.test(l)).map((l) => l.trim());

describe('answerLegOf: the same decision `ask` makes', () => {
  const cfg = (answer?: Record<string, unknown>): LibrarianConfig => ({ corpora: [], ...(answer ? { answer } : {}) } as LibrarianConfig);
  it('no answer block, or provider extractive: extractive, no model', () => {
    expect(answerLegOf(cfg(), {})).toMatchObject({ mode: 'extractive', why: 'not-configured' });
    expect(answerLegOf(cfg({ provider: 'extractive', baseUrl: 'http://localhost/v1', model: 'm' }), {})).toMatchObject({ mode: 'extractive', why: 'not-configured' });
  });
  it('a block without a baseUrl or without a model is incomplete: extractive', () => {
    expect(answerLegOf(cfg({ provider: 'openai-compatible', model: 'm' }), {})).toMatchObject({ mode: 'extractive', why: 'incomplete' });
    expect(answerLegOf(cfg({ provider: 'openai-compatible', baseUrl: 'http://localhost/v1' }), {})).toMatchObject({ mode: 'extractive', why: 'incomplete' });
    expect(answerLegOf(cfg({ provider: 'openai-compatible', baseUrl: 'not a url', model: 'm' }), {})).toMatchObject({ mode: 'extractive', why: 'incomplete' });
  });
  it('a model on this machine or a private network is `private: true`; one outside is `private: false`', () => {
    for (const u of ['http://localhost:11434/v1', 'http://127.0.0.1:8080/v1', 'http://10.1.2.3/v1', 'http://192.168.1.5:9000/v1', 'http://172.20.0.4/v1', 'http://[::1]:8000/v1', 'http://box.local/v1']) expect(answerLegOf(cfg({ ...MODEL, baseUrl: u }), {}), u).toMatchObject({ mode: 'model', private: true });
    for (const u of ['https://api.example.com/v1', 'http://8.8.8.8/v1', 'http://172.32.0.1/v1']) expect(answerLegOf(cfg({ ...MODEL, baseUrl: u }), {}), u).toMatchObject({ mode: 'model', private: false });
  });
  it('a sensitive library never gets an endpoint that is not private; with a private one it gets the model', () => {
    expect(answerLegOf(cfg(PUBLIC), { sensitive: true })).toMatchObject({ mode: 'extractive', why: 'sensitive', host: 'api.example.com', private: false });
    expect(answerLegOf(cfg(PRIVATE), { sensitive: true })).toMatchObject({ mode: 'model', private: true });
    expect(answerLegOf(cfg(PUBLIC), { sensitive: false })).toMatchObject({ mode: 'model', private: false });
  });
  it('shows the host only: no URL path, no port, no key; says when the variable named in apiKeyEnv is not set', () => {
    const leg = answerLegOf(cfg({ ...PRIVATE, apiKeyEnv: 'LEVEL_TEST_KEY' }), {}, { LEVEL_TEST_KEY: 'sk-secret-value' } as NodeJS.ProcessEnv);
    expect(leg.host).toBe('127.0.0.1'); expect(JSON.stringify(leg)).not.toMatch(/11434|\/v1|sk-secret-value/); expect(leg.keyMissing).toBeUndefined();
    expect(answerLegOf(cfg({ ...PRIVATE, apiKeyEnv: 'LEVEL_TEST_KEY' }), {}, {} as NodeJS.ProcessEnv)).toMatchObject({ mode: 'model', keyMissing: true });
  });
});

describe('status: what can be known without running anything', () => {
  it('no sgrep, no answer block: level 1 (sgrep absent), extractive, what is not configured, the next step', () => {
    const f = install(); const r = libraryStatus(f.home, { env: f.env }, f.cfg()); const l = r.libraries[0]!;
    expect(l.level).toBe(1); expect(l.levelNote).toBe('word matching only: sgrep absent');
    expect(l.answerLeg).toMatchObject({ mode: 'extractive', why: 'not-configured' });
    expect(l.notConfigured).toEqual(['sgrep (local semantic search: not installed)', 'neural embeddings (no "embedding" block)', 'answer model (no "answer" block: answers are extractive)']);
    expect(l.nextLevel).toMatch(/^for level 2 add an "embedding" block .*run nexus-librarian index handbook.*install sgrep with `cortex tools install`/);
    const t = formatStatus(r);
    expect(lines(t, /^\s*level: /)).toEqual(['level: 1 (word matching only: sgrep absent)']);
    expect(lines(t, /^\s*answer: /)).toEqual(['answer: extractive (no answer model configured: the best sentences of the passages, cited; nothing leaves this machine)']);
    expect(lines(t, /^\s*not configured: /)).toHaveLength(2);   // the library's line and the install's
    expect(t).toContain('This install: retrieval level 1 for the library (word matching only: sgrep absent); answers: extractive for the library (no model).');
  });
  it('sgrep installed (status does not run it): level 1 with sgrep; sgrep is not listed as missing', () => {
    const f = install({ sgrep: 'ok' }); const l = libraryStatus(f.home, { env: f.env }, f.cfg()).libraries[0]!;
    expect(l.levelNote).toBe('word matching + sgrep installed'); expect(l.notConfigured.join(';')).not.toMatch(/sgrep/); expect(l.nextLevel).not.toMatch(/install sgrep/); expect(l.nextLevel).toMatch(/^for level 2 add an "embedding" block/);
  });
  it('a model on a private network: the answer line names the host and says private', () => {
    const f = install({ sgrep: 'ok', answer: PRIVATE }); const r = libraryStatus(f.home, { env: f.env }, f.cfg()); const l = r.libraries[0]!;
    expect(l.answerLeg).toMatchObject({ mode: 'model', model: 'chat-small', host: '127.0.0.1', private: true });
    expect(l.notConfigured.join(';')).not.toMatch(/answer model/);
    expect(lines(formatStatus(r), /^\s*answer: /)[0]).toBe('answer: model chat-small at 127.0.0.1 (this machine or a private network: passages stay inside it)');
    expect(r.levelSummary!.text).toContain('answers: a model for the library, on this machine or a private network.');
  });
  it('a model off the private network: the line says NOT private and that passages are sent there; the install summary counts it', () => {
    const f = install({ answer: PUBLIC }); const r = libraryStatus(f.home, { env: f.env }, f.cfg()); const l = r.libraries[0]!;
    expect(l.answerLeg).toMatchObject({ mode: 'model', host: 'api.example.com', private: false });
    expect(lines(formatStatus(r), /^\s*answer: /)[0]).toBe('answer: model chat-small at api.example.com (NOT a private network: the passages of a question are sent there)');
    expect(r.levelSummary!.answers).toEqual({ extractive: 0, model: 1, modelOutsidePrivate: 1 });
    expect(r.levelSummary!.text).toContain('answers: a model for the library, at an endpoint outside any private network.');
  });
  it('a sensitive library with a model off the private network: extractive, and it says why (and ask agrees)', async () => {
    const f = install({ answer: PUBLIC, sensitive: true }); const cfg = f.cfg(); const r = libraryStatus(f.home, { env: f.env }, cfg); const l = r.libraries[0]!;
    expect(l.answerLeg).toMatchObject({ mode: 'extractive', why: 'sensitive', host: 'api.example.com' });
    expect(l.notConfigured).toContain('answer model (refused for a sensitive library: its endpoint is not on this machine or a private network)');
    expect(lines(formatStatus(r), /^\s*answer: /)[0]).toMatch(/^answer: extractive \(this library is marked sensitive and the answer model at api\.example\.com is not on this machine or a private network, so no passage is sent to it\)$/);
    // what `ask` does with the same configuration: extractive, nothing sent (the endpoint above is never called)
    const a = await openLibrary(cfg, f.env).ask('where do employees gather when the alarm sounds', { corpus: 'handbook' }); expect(a.answer.mode).toBe('extractive'); expect(a.answer.note).toMatch(/marked sensitive/);
  });
  it('a sensitive library with a PRIVATE endpoint gets the model', () => {
    const f = install({ answer: PRIVATE, sensitive: true }); expect(libraryStatus(f.home, { env: f.env }, f.cfg()).libraries[0]!.answerLeg).toMatchObject({ mode: 'model', private: true });
  });
  it('a library with "semantic": false says so: nothing to configure for retrieval, the next step is to remove the switch', () => {
    const f = install(); const cfg = f.cfg(); cfg.corpora[0] = { ...cfg.corpora[0]!, semantic: false }; const l = libraryStatus(f.home, { env: f.env }, cfg).libraries[0]!;
    expect(l.notConfigured[0]).toMatch(/^semantic search \(switched off for this library/); expect(l.nextLevel).toMatch(/^remove "semantic": false/);
  });
  it('an embedding block that is switched off for the library is said to be off, not missing', () => {
    const f = install({ embedding: true }); const cfg = f.cfg(); cfg.corpora[0] = { ...cfg.corpora[0]!, embedding: false }; const l = libraryStatus(f.home, { env: f.env }, cfg).libraries[0]!;
    expect(l.notConfigured.join(';')).toMatch(/neural embeddings \(switched off: switched off for this library/); expect(l.nextLevel).toMatch(/remove the switch/);
  });
  it('an embedding block with no vectors yet: level 1, and the next step is `index`', () => {
    const f = install({ sgrep: 'ok', embedding: true }); const l = libraryStatus(f.home, { env: f.env }, f.cfg()).libraries[0]!;
    expect(l.level).toBe(1); expect(l.levelNote).toMatch(/neural embeddings absent/); expect(l.nextLevel).toBe('for level 2 run nexus-librarian index handbook to build the vectors.');
  });
});

describe('doctor: with the probes run', () => {
  it('sgrep answers: level 1 (sgrep ok); no sgrep: word matching only; the same extra lines as status', async () => {
    const ok = install({ sgrep: 'ok', answer: PRIVATE }); const a = await doctorReportAsync(ok.cfg(), { env: ok.env, cwd: ok.home });
    expect(a.corpora[0]!.levelNote).toBe('word matching + sgrep ok'); expect(a.corpora[0]!.answerLeg.mode).toBe('model'); expect(a.corpora[0]!.notConfigured).toEqual(['neural embeddings (no "embedding" block)']);
    const t = formatDoctor(a); expect(lines(t, /^\s*level: /)).toEqual(['level: 1 (word matching + sgrep ok)']); expect(t).toMatch(/This install: retrieval level 1 for the library \(word matching \+ sgrep ok\)/);
    resetSemanticHealth(); const none = install({ answer: PUBLIC, sensitive: true }); const b = await doctorReportAsync(none.cfg(), { env: none.env, cwd: none.home });
    expect(b.corpora[0]!.levelNote).toBe('word matching only: sgrep absent'); expect(b.corpora[0]!.answerLeg).toMatchObject({ mode: 'extractive', why: 'sensitive' });
    expect(b.levelSummary).toMatchObject({ level: 1, answers: { extractive: 1, model: 0, modelOutsidePrivate: 0 } });
  });
  it('neural embeddings answering: level 2; the next step is then about the answer, and at the top there is none in this package', async () => {
    const f = install({ embedding: true }); const cfg = f.cfg(); const c = cfg.corpora[0]!;
    await embedIndex(c, cfg, path.join(f.home, 'store'), f.env, { yes: true, sleep: async () => undefined });
    const r = await doctorReportAsync(cfg, { env: f.env, cwd: f.home }); const d = r.corpora[0]!;
    expect(d.level).toBe(2); expect(d.levelNote).toBe('word matching + neural embeddings ok'); expect(d.notConfigured).toEqual(['answer model (no "answer" block: answers are extractive)']);
    expect(d.nextLevel).toMatch(/^retrieval is at the highest level this package has; add an "answer" block/);
    expect(r.levelSummary).toMatchObject({ level: 2, atLevel: { '1': 0, '2': 1 } }); expect(r.levelSummary!.text).toContain('retrieval level 2 for the library (word matching + neural embeddings ok)');
    const top = install({ embedding: true, answer: PRIVATE }); const tc = top.cfg(); await embedIndex(tc.corpora[0]!, tc, path.join(top.home, 'store'), top.env, { yes: true, sleep: async () => undefined });
    const t = await doctorReportAsync(tc, { env: top.env, cwd: top.home }); expect(t.corpora[0]!.nextLevel).toBe('none: this is the highest level this package has (no reranking and no entity graph).'); expect(t.corpora[0]!.notConfigured).toEqual([]);
    expect(lines(formatDoctor(t), /^\s*not configured: /)).toEqual([]);
  });
  it('the synchronous report carries the same fields', () => {
    const f = install({ sgrep: 'ok' }); const r = doctorReport(f.cfg(), { env: f.env, cwd: f.home }); expect(r.corpora[0]!.answerLeg.mode).toBe('extractive'); expect(typeof r.corpora[0]!.nextLevel).toBe('string'); expect(r.levelSummary!.libraries).toBe(1);
  });
});

describe('the install as a whole', () => {
  it('two libraries at different levels or answer modes: counts, the lowest level, no library name, no host, no key', () => {
    const f = install({ sgrep: 'ok', second: true, sensitive: true, answer: { ...PUBLIC, apiKeyEnv: 'LEVEL_TEST_KEY' }, key: true });
    const r = libraryStatus(f.home, { env: f.env }, f.cfg()); const s = r.levelSummary!;
    expect(s.libraries).toBe(2); expect(s.level).toBe(1); expect(s.answers).toEqual({ extractive: 1, model: 1, modelOutsidePrivate: 1 });   // handbook: the model off the private network; notes (sensitive): extractive
    const text = JSON.stringify(s); expect(text).not.toMatch(/handbook|notes|api\.example\.com|a-key-value|127\.0\.0\.1/); expect(s.nextLevel).toContain('nexus-librarian index <library>');
    const t = formatStatus(r); expect(t).not.toMatch(/a-key-value-that-must-never-be-printed/);
  });
  it('rows at both levels: "level 1 for 1 and level 2 for 1 of 2 libraries", the lowest is 1, and the next step is the lowest library\'s', () => {
    const row = (id: string, level: 1 | 2, mode: 'extractive' | 'model'): LevelRow => ({ id, level, levelNote: level === 2 ? 'word matching + neural embeddings ok' : 'word matching only: sgrep absent', answerLeg: mode === 'model' ? { mode, model: 'm', host: 'h', private: true, note: 'x' } : { mode, why: 'not-configured', note: 'x' }, notConfigured: level === 1 ? ['sgrep (local semantic search: not installed)'] : [], nextLevel: `for level 2 run nexus-librarian index ${id} to build the vectors.` });
    const s = summarizeLevels([row('one', 2, 'model'), row('two', 1, 'extractive')])!;
    expect(s.level).toBe(1); expect(s.atLevel).toEqual({ '1': 1, '2': 1 }); expect(s.text).toBe('This install: retrieval level 1 for 1 and level 2 for 1 of 2 libraries; answers: a model for 1 and extractive for 1.');
    expect(s.nextLevel).toBe('for level 2 run nexus-librarian index <library> to build the vectors.');
    expect(summarizeLevels([])).toBeUndefined();
  });
  it('levelDetails is a pure function of its inputs (no search, no network)', () => {
    const d = levelDetails({ corpora: [] }, {}, { id: 'x', level: { level: 1, note: 'n' }, semanticOff: false, engine: 'auto', sgrep: 'absent', hasEmbeddingBlock: false });
    expect(d.answerLeg.why).toBe('not-configured'); expect(d.notConfigured).toHaveLength(3);
  });
});

describe('the facade and the allow-list', () => {
  it('list() carries answerLeg, notConfigured and nextLevel; an allow-listed Librarian reports only its own libraries', async () => {
    const f = install({ sgrep: 'ok', second: true, answer: PRIVATE }); const all = await createLibrarian({ config: f.cfg(), env: f.env }).list();
    expect(all.map((l) => l.id)).toEqual(['handbook', 'notes']); for (const l of all) { expect(l.answerLeg).toMatchObject({ mode: 'model', private: true }); expect(Array.isArray(l.notConfigured)).toBe(true); expect(typeof l.nextLevel).toBe('string'); }
    const one = await createLibrarian({ config: f.cfg(), env: f.env, allowedCorpora: ['handbook'] }).list(); expect(one.map((l) => l.id)).toEqual(['handbook']);
    const d = await createLibrarian({ config: f.cfg(), env: f.env, allowedCorpora: ['handbook'] }).doctor(); expect(d.levelSummary!.libraries).toBe(1); expect(JSON.stringify(d)).not.toContain('notes');
  });
});
