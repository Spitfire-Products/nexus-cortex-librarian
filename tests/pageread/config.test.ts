// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The `vision` block: what a configuration file may hold, the defaults, how a library's block lays over the top-level one, and the PRIVACY RULES (private by default, sensitive never leaves, a public host needs https and "private": false).
// Pure: nothing is read from a server and nothing is sent.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, loadConfigFile, mergeConfigs } from '../../src/config.js';
import { cleanVisionBlock, DEFAULT_VISION_PROMPT, isPrivateHost, mergeVisionBlocks, pageKeyOf, resolveVision, VISION_DEFAULTS } from '../../src/pageReadConfig.js';

const good = { enabled: true, endpoint: 'http://127.0.0.1:8080/v1', model: 'ocr-small' };
const on = (r: ReturnType<typeof resolveVision>) => { if (r.kind !== 'on') throw new Error(`expected on, got ${JSON.stringify(r)}`); return r.s; };
const lib = (v: unknown, extra: Record<string, unknown> = {}) => ({ vision: v as never, ...extra });

describe('the block as a configuration file holds it', () => {
  it('a good block resolves with the defaults: off unless enabled, 40 pages a file, 200 a run, 90 s, 150 dpi, one at a time, the plain prompt', () => {
    expect(VISION_DEFAULTS).toEqual({ maxPages: 40, maxPagesPerRun: 200, timeoutSec: 90, dpi: 150, concurrency: 1, maxPixels: 4000, imageFirst: true });
    const s = on(resolveVision({}, lib(good)));
    expect(s).toMatchObject({ chatUrl: 'http://127.0.0.1:8080/v1/chat/completions', modelsUrl: 'http://127.0.0.1:8080/v1/models', host: '127.0.0.1', private: true, requirePrivate: true, sensitive: false, model: 'ocr-small', maxPages: 40, maxPagesPerRun: 200, timeoutSec: 90, dpi: 150, concurrency: 1, promptIsDefault: true, prompt: DEFAULT_VISION_PROMPT, maxPixels: 4000, imageFirst: true });
    expect(s.apiKeyEnv).toBeUndefined(); expect(s.promptHash).toMatch(/^[0-9a-f]{16}$/);
    expect(resolveVision({}, lib({ enabled: false, endpoint: good.endpoint, model: 'm' }))).toMatchObject({ kind: 'off', host: '127.0.0.1', private: true, model: 'm' });
    expect(resolveVision({}, lib({ endpoint: good.endpoint, model: 'm' })).kind).toBe('off');   // (enabled is false unless it says true)
    expect(resolveVision({}, lib({}))).toMatchObject({ kind: 'off' });
  });

  it('every setting is read: the limits, the prompt, the key NAME, a trailing path on the endpoint', () => {
    const s = on(resolveVision({}, lib({ ...good, endpoint: 'http://ocr-box.local:9000/v1/', maxPages: 12, maxPagesPerRun: 30, timeoutSec: 20.5, dpi: 200, maxPixels: 3000, imageFirst: false, concurrency: 3, prompt: 'OCR:', apiKeyEnv: 'OCR_KEY' })));
    expect(s).toMatchObject({ chatUrl: 'http://ocr-box.local:9000/v1/chat/completions', modelsUrl: 'http://ocr-box.local:9000/v1/models', host: 'ocr-box.local', private: true, maxPages: 12, maxPagesPerRun: 30, timeoutSec: 20.5, dpi: 200, maxPixels: 3000, imageFirst: false, concurrency: 3, prompt: 'OCR:', promptIsDefault: false, apiKeyEnv: 'OCR_KEY' });
    const full = on(resolveVision({}, lib({ ...good, endpoint: 'http://127.0.0.1:8080/v1/chat/completions' }))); expect(full.chatUrl).toBe('http://127.0.0.1:8080/v1/chat/completions'); expect(full.modelsUrl).toBe('http://127.0.0.1:8080/v1/models');
    expect(pageKeyOf(s)).not.toBe(pageKeyOf({ ...s, model: 'other' })); expect(pageKeyOf(s)).not.toBe(pageKeyOf({ ...s, dpi: 150 })); expect(pageKeyOf(s)).not.toBe(pageKeyOf({ ...s, promptHash: 'x' })); expect(pageKeyOf(s)).not.toBe(pageKeyOf({ ...s, imageFirst: true })); expect(pageKeyOf(s)).not.toBe(pageKeyOf({ ...s, maxPixels: 2500 })); expect(pageKeyOf(s)).toBe(pageKeyOf({ ...s, maxPages: 1, timeoutSec: 1 }));   // (limits are not part of the key)
  });

  it('an unknown key is an error that names the key, and the block is then invalid (nothing is sent)', () => {
    const r = resolveVision({}, lib({ ...good, sensitve: true })); expect(r).toMatchObject({ kind: 'invalid', reason: 'unknown key "sensitve" in the vision block' });
    const two = resolveVision({}, lib({ ...good, bogus: 1, other: 2 })); expect(two).toMatchObject({ kind: 'invalid' }); if (two.kind === 'invalid') expect(two.problems).toEqual(['unknown key "bogus" in the vision block', 'unknown key "other" in the vision block']);
    expect(cleanVisionBlock({ ...good, x: 1 })).toMatchObject({ _problems: ['unknown key "x" in the vision block'] }); expect(cleanVisionBlock({ ...good, ['y'.repeat(60)]: 1 })).toMatchObject({ _problems: [`unknown key "${'y'.repeat(40)}" in the vision block`] });
  });

  it('wrong types and ranges are named, one by one', () => {
    const bad = (o: Record<string, unknown>): string => { const r = resolveVision({}, lib({ ...good, ...o })); if (r.kind !== 'invalid') throw new Error(`not invalid: ${JSON.stringify(o)} -> ${r.kind}`); return r.reason; };
    expect(bad({ enabled: 'yes' })).toBe('"enabled" must be true or false'); expect(bad({ private: 1 })).toBe('"private" must be true or false'); expect(bad({ sensitive: 'true' })).toBe('"sensitive" must be true or false');
    expect(bad({ maxPages: 0 })).toBe('"maxPages" must be a whole number from 1 to 10000'); expect(bad({ maxPages: 2.5 })).toBe('"maxPages" must be a whole number from 1 to 10000'); expect(bad({ maxPagesPerRun: 'many' })).toBe('"maxPagesPerRun" must be a whole number from 1 to 100000');
    expect(bad({ dpi: 30 })).toBe('"dpi" must be a whole number from 72 to 600'); expect(bad({ maxPixels: 100 })).toBe('"maxPixels" must be a whole number from 500 to 20000'); expect(bad({ imageFirst: 'yes' })).toBe('"imageFirst" must be true or false'); expect(bad({ concurrency: 9 })).toBe('"concurrency" must be a whole number from 1 to 8'); expect(bad({ timeoutSec: 0 })).toBe('"timeoutSec" must be a number from 1 to 3600'); expect(bad({ timeoutSec: 7200 })).toBe('"timeoutSec" must be a number from 1 to 3600');
    expect(bad({ prompt: '' })).toBe('"prompt" must be a non-empty text of at most 4000 characters'); expect(bad({ prompt: 'x'.repeat(4001) })).toMatch(/at most 4000/); expect(bad({ model: 5 })).toMatch(/"model" must be a non-empty text/); expect(bad({ endpoint: 5 })).toMatch(/"endpoint" must be a non-empty text/);
    expect(bad({ apiKeyEnv: 'sk-live-abc123def456' })).toMatch(/NAME of an environment variable/); expect(bad({ apiKeyEnv: 'my key' })).toMatch(/NAME of an environment variable/);
    expect(resolveVision({}, lib('yes')).kind).toBe('invalid'); expect(resolveVision({}, lib(true)).kind).toBe('invalid'); expect(resolveVision({}, lib([1])).kind).toBe('invalid');
  });

  it('an enabled block needs an endpoint and a model; the endpoint must be an http(s) URL without a user name or password', () => {
    expect(resolveVision({}, lib({ enabled: true, model: 'm' }))).toMatchObject({ kind: 'invalid', reason: '"endpoint" is required (for example http://127.0.0.1:8080/v1)' });
    expect(resolveVision({}, lib({ enabled: true, endpoint: good.endpoint }))).toMatchObject({ kind: 'invalid', reason: '"model" is required' });
    expect(resolveVision({}, lib({ ...good, endpoint: 'not a url' }))).toMatchObject({ kind: 'invalid', reason: '"endpoint" is not a valid URL' }); expect(resolveVision({}, lib({ ...good, endpoint: 'ftp://127.0.0.1/v1' }))).toMatchObject({ kind: 'invalid', reason: '"endpoint" must start with http:// or https://' });
    expect(resolveVision({}, lib({ ...good, endpoint: 'http://user:pw@127.0.0.1:8080/v1' }))).toMatchObject({ kind: 'invalid' }); expect(JSON.stringify(resolveVision({}, lib({ ...good, endpoint: 'http://user:pw@127.0.0.1:8080/v1' })))).not.toContain('pw@');
  });
});

describe('where a block lives', () => {
  it('"vision": false switches it off for a library; the built-in docs never have one; a library with no block and no top-level one has none', () => {
    expect(resolveVision({ vision: good }, lib(false))).toMatchObject({ kind: 'off', reason: 'switched off for this library ("vision": false)' }); expect(resolveVision({ vision: good }, { builtin: true } as never)).toEqual({ kind: 'none' });
    expect(resolveVision({}, {} as never)).toEqual({ kind: 'none' }); expect(resolveVision({ vision: false as never }, {} as never)).toEqual({ kind: 'none' });
  });

  it('the top-level block is the default of every library; a library\'s own block is laid over it field by field', () => {
    const top = { enabled: true, endpoint: 'http://127.0.0.1:8080/v1', model: 'top-model', maxPages: 10, dpi: 200 };
    expect(on(resolveVision({ vision: top }, {} as never))).toMatchObject({ model: 'top-model', maxPages: 10, dpi: 200 });
    expect(on(resolveVision({ vision: top }, lib({ model: 'own-model', maxPages: 5 })))).toMatchObject({ model: 'own-model', maxPages: 5, dpi: 200, host: '127.0.0.1' });
    expect(resolveVision({ vision: top }, lib({ enabled: false }))).toMatchObject({ kind: 'off' });
    expect(mergeVisionBlocks({ model: 'a', _problems: ['p1'] }, { model: 'b', dpi: 100 })).toEqual({ model: 'b', dpi: 100, _problems: ['p1'] }); expect(mergeVisionBlocks(undefined, false)).toBeUndefined(); expect(mergeVisionBlocks(false, undefined)).toBeUndefined();
    // a mistake in the top-level block makes every library that uses it invalid
    expect(resolveVision({ vision: { ...top, bogus: 1 } as never }, {} as never).kind).toBe('invalid');
  });

  describe('in a corpora.json file', () => {
    let tmp: string; beforeEach(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-visioncfg-'))); }); afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });
    it('is read from the library and from the top level, merged across files, and kept by loadConfigFile and mergeConfigs', () => {
      const home = path.join(tmp, 'home'); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); const f = path.join(home, '.cortex', 'corpora.json');
      fs.writeFileSync(f, JSON.stringify({ vision: { endpoint: 'http://127.0.0.1:8080/v1', model: 'top' }, corpora: [{ id: 'a', paths: [tmp], vision: { enabled: true, maxPages: 3 } }, { id: 'b', paths: [tmp], vision: false }, { id: 'c', paths: [tmp] }] }));
      const env = { HOME: home } as NodeJS.ProcessEnv; const cfg = loadConfig(env, tmp, null);
      expect(cfg.vision).toEqual({ endpoint: 'http://127.0.0.1:8080/v1', model: 'top' }); expect(cfg.corpora.find((c) => c.id === 'a')!.vision).toEqual({ enabled: true, maxPages: 3 }); expect(cfg.corpora.find((c) => c.id === 'b')!.vision).toBe(false); expect(cfg.corpora.find((c) => c.id === 'c')!.vision).toBeUndefined();
      expect(on(resolveVision(cfg, cfg.corpora[0]!))).toMatchObject({ model: 'top', maxPages: 3 }); expect(resolveVision(cfg, cfg.corpora[1]!).kind).toBe('off'); expect(resolveVision(cfg, cfg.corpora[2]!).kind).toBe('off');   // (c: the top block says no enabled: off)
      expect(loadConfigFile(f, env).vision).toEqual(cfg.vision); expect(mergeConfigs({ corpora: [], vision: { model: 'x', dpi: 100 } }, { corpora: [], vision: { model: 'y' } }).vision).toEqual({ model: 'y', dpi: 100 });
      fs.writeFileSync(path.join(tmp, 'p.json'), JSON.stringify({ corpora: [{ id: 'z', paths: [tmp], vision: { enabled: true, endpoint: 'http://127.0.0.1:1/v1', model: 'm', typo: 1 } }] })); const z = loadConfigFile(path.join(tmp, 'p.json'), env);
      expect(resolveVision(z, z.corpora[0]!)).toMatchObject({ kind: 'invalid', reason: 'unknown key "typo" in the vision block' });
    });
  });
});

describe('the privacy rules', () => {
  it('this machine and private networks, by spelling: loopback, 10/8, 172.16/12, 192.168/16, fc00::/7, localhost, *.local, *.internal; nothing else (a name is not looked up; link-local is not private)', () => {
    for (const h of ['127.0.0.1', '127.8.8.8', 'localhost', 'LOCALHOST', 'ocr.localhost', '::1', '[::1]', '10.0.0.5', '10.255.255.255', '172.16.0.1', '172.31.255.255', '192.168.1.20', 'gpu-box.local', 'ocr.corp.internal', 'fd12:3456::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:10.1.2.3']) expect(isPrivateHost(h), h).toBe(true);
    for (const h of ['', '8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.0.1', '11.0.0.1', '169.254.169.254', '0.0.0.0', '256.1.1.1', 'ocr.example.com', 'localhost.example.com', '127.0.0.1.example.com', 'internal', 'local', 'fe80::1', '2001:db8::1', '::ffff:8.8.8.8', 'xlocal']) expect(isPrivateHost(h), h).toBe(false);
  });

  it('"private" is true unless the block says otherwise: a public host is refused, with the host in the sentence', () => {
    const r = resolveVision({}, lib({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm' }));
    expect(r).toMatchObject({ kind: 'refused', host: 'ocr.example.com', private: false }); if (r.kind === 'refused') { expect(r.reason).toContain('ocr.example.com'); expect(r.reason).toBe('"private" is true (the default), so page images may only go to a server on this machine or a private network, and ocr.example.com is not one; use a local or private-network server, or set "private": false for a library that is not sensitive'); }
    expect(resolveVision({}, lib({ enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm', private: true })).kind).toBe('refused');
    // the refusal is checked whether or not the block is enabled
    expect(resolveVision({}, lib({ enabled: false, endpoint: 'https://ocr.example.com/v1', model: 'm' })).kind).toBe('refused');
    expect(resolveVision({}, lib({ enabled: true, endpoint: 'http://[2001:db8::7]:8080/v1', model: 'm' }))).toMatchObject({ kind: 'refused', host: '2001:db8::7' });
  });

  it('a public host is allowed only with "private": false, https, and a library that is not sensitive', () => {
    const open = { enabled: true, endpoint: 'https://ocr.example.com/v1', model: 'm', private: false };
    expect(on(resolveVision({}, lib(open)))).toMatchObject({ host: 'ocr.example.com', private: false, requirePrivate: false, sensitive: false, chatUrl: 'https://ocr.example.com/v1/chat/completions' });
    const plain = resolveVision({}, lib({ ...open, endpoint: 'http://ocr.example.com/v1' })); expect(plain).toMatchObject({ kind: 'refused', host: 'ocr.example.com' }); if (plain.kind === 'refused') expect(plain.reason).toBe('ocr.example.com is a public host and the endpoint is http: a public host needs https');
    // sensitive: the library's own flag, or the block's, refuses any non-private host whatever "private" says
    const a = resolveVision({}, lib(open, { sensitive: true })); expect(a).toMatchObject({ kind: 'refused', host: 'ocr.example.com' }); if (a.kind === 'refused') expect(a.reason).toBe('this library is sensitive: page images may only go to a server on this machine or a private network, and ocr.example.com is not one (no setting lifts this)');
    expect(resolveVision({}, lib({ ...open, sensitive: true })).kind).toBe('refused'); expect(resolveVision({ vision: { sensitive: true } }, lib(open)).kind).toBe('refused');
    expect(on(resolveVision({}, lib({ ...good, sensitive: true }), ))).toMatchObject({ sensitive: true, private: true });   // (a private host is fine for a sensitive library)
    expect(on(resolveVision({}, lib(good, { sensitive: true })))).toMatchObject({ sensitive: true });
    expect(on(resolveVision({}, lib({ ...good, endpoint: 'http://192.168.1.20:8080/v1', private: false })))).toMatchObject({ private: true, requirePrivate: false });   // ("private": false on a private host: allowed, the host is private anyway)
  });
});
