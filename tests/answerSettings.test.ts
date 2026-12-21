// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.11.1: the written-answer request no longer carries `temperature` unless the "answer" block sets one (some current models refuse it with HTTP 400), the block can carry extra request fields (`params`), and a 400 on a
// request that carried such settings is asked once more without them. A fake chat endpoint on 127.0.0.1; the request bodies it received are inspected.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { answer, answerSettings, extractiveAnswer, settingsLabel } from '../src/answer.js';
import type { AnswerConfig, LibrarianConfig } from '../src/config.js';
import { answerLegOf } from '../src/levelReport.js';
import type { Hit } from '../src/retrieve.js';

const HIT: Hit = { n: 1, corpus: 'handbook', file: '/x/fire.md', rel: 'fire.md', heading: 'Fire drill', start: 1, end: 3, text: 'Every employee must gather at assembly point B in the north car park when the alarm sounds.', score: 1, via: ['bm25'], cover: 1 };
const Q = 'where do employees gather when the alarm sounds';
let server: http.Server; let base: string; let bodies: Array<Record<string, unknown>>; let behave: (b: Record<string, unknown>, n: number) => { status: number; json: unknown };
beforeAll(async () => {
  server = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }); req.on('end', () => { const b = JSON.parse(raw) as Record<string, unknown>; bodies.push(b); const r = behave(b, bodies.length); res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.json)); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
const OK = { status: 200, json: { choices: [{ message: { content: 'Gather at assembly point B [1].' } }] } };
beforeEach(() => { bodies = []; behave = () => OK; });
const blk = (extra: Record<string, unknown> = {}): AnswerConfig => ({ provider: 'openai-compatible', baseUrl: base, model: 'chat-small', ...extra } as AnswerConfig);
/** an endpoint that answers 400 to a body holding any of these fields, naming the first in the OpenAI style */
const rejects = (...fields: string[]) => { behave = (b) => { const f = fields.find((x) => x in b); return f ? { status: 400, json: { error: { message: `Unsupported value: '${f}' does not support this model. SECRET-ENDPOINT-TEXT`, type: 'invalid_request_error', param: f } } } : OK; }; };

describe('the request body', () => {
  it('carries no temperature by default: only the model and the messages', async () => {
    const a = await answer(Q, [HIT], blk()); expect(a).toMatchObject({ mode: 'model', text: 'Gather at assembly point B [1].' }); expect(a.note).toBeUndefined();
    expect(bodies).toHaveLength(1); expect(Object.keys(bodies[0]!).sort()).toEqual(['messages', 'model']); expect(bodies[0]).not.toHaveProperty('temperature');
  });
  it('carries the temperature when the block sets one (0 and 2 included)', async () => {
    for (const t of [0, 0.7, 2]) { bodies = []; expect((await answer(Q, [HIT], blk({ temperature: t }))).mode).toBe('model'); expect(bodies[0]!['temperature']).toBe(t); }
  });
  it('carries the params next to the model and the messages', async () => {
    await answer(Q, [HIT], blk({ params: { reasoning_effort: 'none', max_completion_tokens: 700, store: false } }));
    expect(bodies[0]).toMatchObject({ model: 'chat-small', reasoning_effort: 'none', max_completion_tokens: 700, store: false }); expect(bodies[0]).not.toHaveProperty('temperature'); expect(Array.isArray(bodies[0]!['messages'])).toBe(true);
  });
  it('an endpoint that accepts the request: one request, no note', async () => { const a = await answer(Q, [HIT], blk({ temperature: 0.2, params: { reasoning_effort: 'none' } })); expect(bodies).toHaveLength(1); expect(a.note).toBeUndefined(); });
});

describe('a setting that cannot be used is reported, and no request is sent', () => {
  const cases: Array<[string, Record<string, unknown>, RegExp]> = [
    ['temperature above 2', { temperature: 3 }, /"temperature" in the "answer" block must be a number from 0 to 2/], ['negative temperature', { temperature: -0.1 }, /number from 0 to 2/], ['temperature as text', { temperature: '0.1' }, /number from 0 to 2/],
    ['params as a list', { params: ['a'] }, /"params" in the "answer" block must be an object/], ['params as text', { params: 'x' }, /must be an object/],
    ['model', { params: { model: 'other' } }, /"model" cannot be set in "params"/], ['messages', { params: { messages: 'x' } }, /"messages" cannot be set/], ['stream', { params: { stream: true } }, /"stream" cannot be set/], ['tools', { params: { tools: 'x' } }, /"tools" cannot be set/],
    ['temperature inside params', { params: { temperature: 1 } }, /use "temperature" in the block/], ['an upper-case name', { params: { Reasoning: 'x' } }, /1 to 40 lower-case letters or underscores/], ['a name with a digit', { params: { top_k2: 1 } }, /lower-case letters or underscores/],
    ['a name of 41 letters', { params: { ['a'.repeat(41)]: 1 } }, /lower-case letters/], ['an object value', { params: { a: { b: 1 } } }, /must be text .*a number or true\/false/], ['a null value', { params: { a: null } }, /must be text/], ['a text value over 200 characters', { params: { a: 'x'.repeat(201) } }, /up to 200 characters/],
    ['nine keys', { params: Object.fromEntries('abcdefghi'.split('').map((k) => [k, 1])) }, /at most 8 fields/],
  ];
  for (const [name, extra, re] of cases) it(name, async () => {
    const s = answerSettings(blk(extra)); expect(s.problem).toMatch(re);
    const a = await answer(Q, [HIT], blk(extra)); expect(bodies).toHaveLength(0); expect(a.mode).toBe('extractive'); expect(a.text).toBe(extractiveAnswer(Q, [HIT]).text); expect(a.note).toMatch(/^the answer model is not used: .*; showing the extracted passages$/);
  });
  it('eight keys are allowed', () => { expect(answerSettings(blk({ params: Object.fromEntries('abcdefgh'.split('').map((k) => [k, 1])) })).problem).toBeUndefined(); });
});

describe('HTTP 400 on a request that carried settings: once more without them', () => {
  it('a model that refuses temperature: the retry has no temperature, the answer is written, the note names the setting and says what to change', async () => {
    rejects('temperature'); const a = await answer(Q, [HIT], blk({ temperature: 0.1 }));
    expect(bodies).toHaveLength(2); expect(bodies[0]).toHaveProperty('temperature'); expect(bodies[1]).not.toHaveProperty('temperature'); expect(Object.keys(bodies[1]!).sort()).toEqual(['messages', 'model']);
    expect(a).toMatchObject({ mode: 'model', text: 'Gather at assembly point B [1].' }); expect(a.note).toBe('the answer model refused the setting temperature; remove "temperature" from the answer block (this answer was made without it)');
    expect(a.note).not.toContain('SECRET-ENDPOINT-TEXT');
  });
  it('a model that refuses one of two params: only that one is named, and the retry drops all of them', async () => {
    rejects('reasoning_effort'); const a = await answer(Q, [HIT], blk({ params: { reasoning_effort: 'minimal', max_completion_tokens: 700 } }));
    expect(bodies).toHaveLength(2); expect(bodies[1]).not.toHaveProperty('reasoning_effort'); expect(bodies[1]).not.toHaveProperty('max_completion_tokens'); expect(a.mode).toBe('model'); expect(a.note).toMatch(/refused the setting reasoning_effort; remove "reasoning_effort" from the answer block/); expect(a.note).not.toContain('max_completion_tokens');
  });
  it('a 400 that names nothing we sent: every setting is listed (names only), the endpoint\'s words are never kept', async () => {
    behave = (b) => ('temperature' in b ? { status: 400, json: { error: { message: 'bad request SECRET-ENDPOINT-TEXT' } } } : OK); const a = await answer(Q, [HIT], blk({ temperature: 0.1, params: { reasoning_effort: 'none' } }));
    expect(a.mode).toBe('model'); expect(a.note).toMatch(/refused the settings temperature, reasoning_effort; remove "temperature", "reasoning_effort" from the answer block/); expect(a.note).not.toContain('SECRET'); expect(a.note!.length).toBeLessThanOrEqual(220);
  });
  it('the 400 body in plain words (not JSON) is searched for our names too', async () => {
    const srv = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }); req.on('end', () => { const b = JSON.parse(raw) as Record<string, unknown>; bodies.push(b); if ('temperature' in b) { res.writeHead(400); res.end('Unsupported parameter: temperature'); } else { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(OK.json)); } }); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1`;
    try { const a = await answer(Q, [HIT], blk({ baseUrl: url, temperature: 0.1, params: { reasoning_effort: 'none' } })); expect(a.note).toMatch(/refused the setting temperature; remove "temperature"/); } finally { await new Promise<void>((r) => srv.close(() => r())); }
  });
  it('the retry fails too: the plain HTTP note (the settings were not the cause), after exactly two requests', async () => {
    behave = () => ({ status: 400, json: { error: { message: 'no' } } }); const a = await answer(Q, [HIT], blk({ temperature: 0.1 })); expect(bodies).toHaveLength(2); expect(a.mode).toBe('extractive'); expect(a.note).toBe('answer model returned HTTP 400; showing the extracted passages');
  });
  it('a 400 with no setting in the request is not retried (the old behaviour)', async () => {
    behave = () => ({ status: 400, json: { error: { message: 'no' } } }); const a = await answer(Q, [HIT], blk()); expect(bodies).toHaveLength(1); expect(a.note).toBe('answer model returned HTTP 400; showing the extracted passages');
  });
  it('other statuses are not retried', async () => { behave = () => ({ status: 500, json: {} }); const a = await answer(Q, [HIT], blk({ temperature: 0.1 })); expect(bodies).toHaveLength(1); expect(a.note).toBe('answer model returned HTTP 500; showing the extracted passages'); });
});

describe('what doctor and status say', () => {
  const cfg = (a?: Record<string, unknown>): LibrarianConfig => ({ corpora: [], ...(a ? { answer: a } : {}) } as LibrarianConfig);
  const M = { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1', model: 'chat-small' };
  it('the model line is as before with nothing set, and names the settings (never their values) when set', () => {
    expect(answerLegOf(cfg(M), {}).note).toMatch(/^model chat-small at 127\.0\.0\.1 \(this machine/);
    expect(answerLegOf(cfg({ ...M, temperature: 0.2 }), {}).note).toMatch(/^model chat-small \(temperature 0\.2\) at 127\.0\.0\.1 /);
    const n = answerLegOf(cfg({ ...M, params: { reasoning_effort: 'none', user_tag: 'abc-private-value' } }), {}).note; expect(n).toMatch(/^model chat-small \(extra settings: reasoning_effort, user_tag\) at /); expect(n).not.toContain('abc-private-value'); expect(n).not.toContain('none');
    expect(answerLegOf(cfg({ ...M, temperature: 1, params: { a: 1 } }), {}).note).toMatch(/^model chat-small \(temperature 1; extra settings: a\) at /);
  });
  it('a setting that cannot be used: extractive, why invalid, with the sentence', () => {
    const l = answerLegOf(cfg({ ...M, temperature: 9 }), {}); expect(l).toMatchObject({ mode: 'extractive', why: 'invalid', problem: expect.stringMatching(/number from 0 to 2/) }); expect(l.note).toMatch(/^extractive \(.*number from 0 to 2; until it is fixed no model is used\)$/);
  });
  it('settingsLabel: nothing for no settings', () => { expect(settingsLabel(answerSettings(blk()))).toBe(''); });
});

describe('dark: no answer block, or an extractive one, is unchanged', () => {
  it('no answer block and provider extractive: the extractive answer, no request', async () => {
    const e = extractiveAnswer(Q, [HIT], ['handbook']); expect(await answer(Q, [HIT], undefined, process.env, fetch, ['handbook'])).toEqual(e); expect(await answer(Q, [HIT], { provider: 'extractive', baseUrl: base, model: 'm', temperature: 9 } as AnswerConfig, process.env, fetch, ['handbook'])).toEqual(e); expect(bodies).toHaveLength(0);
  });
});
