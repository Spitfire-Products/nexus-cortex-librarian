// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `sensitive: true`: no passage goes to an answer model outside this machine / a private network.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPrivateEndpoint } from '../../src/answer.js';
import { openLibrary } from '../../src/library.js';
import { resetCaches } from '../../src/store.js';

let tmp: string;
beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-sens-'))); fs.mkdirSync(path.join(tmp, 'd')); fs.writeFileSync(path.join(tmp, 'd', 'a.md'), '# Torque\n\nThe flange bolts take forty newton metres of torque in a star pattern.\n'); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('sensitive', () => {
  it('private endpoints are loopback, link-local and RFC 1918 only', () => {
    for (const u of ['http://localhost:11434/v1', 'http://127.0.0.1:8000', 'http://10.1.2.3/v1', 'http://192.168.1.5/v1', 'http://172.20.0.2/v1', 'http://[::1]:1234/v1']) expect(isPrivateEndpoint(u), u).toBe(true);
    for (const u of ['https://api.example.com/v1', 'http://172.32.0.1/v1', 'http://8.8.8.8', 'not a url', undefined]) expect(isPrivateEndpoint(u as string | undefined), String(u)).toBe(false);
  });
  it('a sensitive library keeps the answer extractive and never calls the remote model; a normal one still does', async () => {
    const env = { HOME: tmp, SGREP: path.join(tmp, 'none') } as NodeJS.ProcessEnv; const calls: string[] = [];
    const fetchSpy = (async (u: string) => { calls.push(String(u)); return new Response(JSON.stringify({ choices: [{ message: { content: 'model text [1]' } }] }), { status: 200 }); }) as unknown as typeof fetch;
    const mk = (sensitive: boolean) => openLibrary({ corpora: [{ id: 's', paths: [path.join(tmp, 'd')], extensions: ['.md'], semantic: false, ...(sensitive ? { sensitive: true } : {}) }], storeDir: path.join(tmp, 'store'), answer: { provider: 'openai-compatible', baseUrl: 'https://api.example.com/v1', model: 'm' } }, env);
    const realFetch = globalThis.fetch; globalThis.fetch = fetchSpy;
    try {
      resetCaches(); const a = await mk(true).ask('torque of the flange bolts', { corpus: 's' }); expect(calls).toEqual([]); expect(a.answer.mode).toBe('extractive'); expect(a.answer.note).toMatch(/sensitive/);
      resetCaches(); const b = await mk(false).ask('torque of the flange bolts', { corpus: 's' }); expect(calls.length).toBe(1); expect(b.answer.mode).toBe('model');
    } finally { globalThis.fetch = realFetch; }
  });
});
