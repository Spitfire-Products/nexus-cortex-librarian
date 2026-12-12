// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Extraction cache: key derivation, layout, atomic write, permissions, corrupt entries are misses.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cacheGet, cacheKey, cachePaths, cachePut, stableJson } from '../../src/extract/cache.js';

let dir: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-cache-')); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const mode = (p: string): number => fs.statSync(p).mode & 0o777;

describe('extraction cache', () => {
  it('keys on source hash, extractor id@version and the config slice (order-insensitive)', () => {
    const x = { id: 'docx-mammoth', version: '1' };
    const k = cacheKey('aa'.repeat(32), x, { maxPages: 10, maxTextKB: 5 });
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(cacheKey('aa'.repeat(32), x, { maxTextKB: 5, maxPages: 10 })).toBe(k);
    expect(cacheKey('bb'.repeat(32), x, { maxPages: 10, maxTextKB: 5 })).not.toBe(k);
    expect(cacheKey('aa'.repeat(32), { ...x, version: '2' }, { maxPages: 10, maxTextKB: 5 })).not.toBe(k);
    expect(cacheKey('aa'.repeat(32), { ...x, id: 'other' }, { maxPages: 10, maxTextKB: 5 })).not.toBe(k);
    expect(cacheKey('aa'.repeat(32), x, { maxPages: 11, maxTextKB: 5 })).not.toBe(k);
    expect(stableJson({ b: [1, { d: 1, c: 2 }], a: null })).toBe('{"a":null,"b":[1,{"c":2,"d":1}]}');
  });

  it('writes <dir>/<key[0:2]>/<key>.md and .json with 0600 files and 0700 directories, and reads them back', () => {
    const key = cacheKey('cc'.repeat(32), { id: 'x', version: '1' }, {});
    const md = cachePut(dir, key, '# Title\n\ntext ZQCACHE1\n', { status: 'ok', n: 1 });
    const p = cachePaths(dir, key);
    expect(md).toBe(p.md); expect(p.md).toBe(path.join(dir, key.slice(0, 2), key + '.md'));
    expect(mode(p.md)).toBe(0o600); expect(mode(p.json)).toBe(0o600); expect(mode(p.shard)).toBe(0o700); expect(mode(dir)).toBe(0o700);
    expect(fs.readdirSync(p.shard).filter((f) => f.endsWith('.tmp'))).toEqual([]);   // tmp files are renamed away
    const hit = cacheGet<{ status: string; n: number }>(dir, key)!; expect(hit.markdown).toContain('ZQCACHE1'); expect(hit.meta).toEqual({ status: 'ok', n: 1 });
  });

  it('treats a missing, half-written or corrupt entry as a miss', () => {
    const key = cacheKey('dd'.repeat(32), { id: 'x', version: '1' }, {}); const p = cachePaths(dir, key);
    expect(cacheGet(dir, key)).toBeNull();
    fs.mkdirSync(p.shard, { recursive: true }); fs.writeFileSync(p.md, 'md only');   // the .json is the commit marker and is missing
    expect(cacheGet(dir, key)).toBeNull();
    fs.writeFileSync(p.json, '{ not json'); expect(cacheGet(dir, key)).toBeNull();
    cachePut(dir, key, 'fresh', { ok: true }); expect(cacheGet(dir, key)!.markdown).toBe('fresh');   // overwritten atomically
  });
});
