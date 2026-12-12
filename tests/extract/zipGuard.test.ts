// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Zip guard (design 3.9): unsafe names, entry/total/ratio caps checked from the central directory AND while inflating, corrupt archives.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { ExtractError } from '../../src/extract/types.js';
import { inspectZip, readZipSafe, unsafeEntryName } from '../../src/extract/zipGuard.js';
import { zipOf } from './helpers.js';

const code = (fn: () => unknown): string | undefined => { try { fn(); return undefined; } catch (e) { return e instanceof ExtractError ? e.code : 'other:' + String(e); } };

describe('zip guard', () => {
  it('reads selected entries and never inflates the rest', () => {
    const z = zipOf({ 'a.xml': '<a>one</a>', 'b/c.xml': '<c>two</c>' });
    const m = readZipSafe(z, { only: (n) => n === 'b/c.xml' });
    expect([...m.keys()]).toEqual(['b/c.xml']);
    expect(new TextDecoder().decode(m.get('b/c.xml')!)).toBe('<c>two</c>');
  });

  it('classifies unsafe entry names', () => {
    expect(unsafeEntryName('word/document.xml')).toBeNull();
    expect(unsafeEntryName('../evil.xml')).toMatch(/parent/);
    expect(unsafeEntryName('a/../../evil')).toMatch(/parent/);
    expect(unsafeEntryName('/etc/passwd')).toMatch(/absolute/);
    expect(unsafeEntryName('\\windows\\x')).toMatch(/absolute/);
    expect(unsafeEntryName('C:\\x\\y')).toMatch(/drive/);
    expect(unsafeEntryName('a\0b')).toMatch(/NUL/);
    expect(unsafeEntryName('a..b/c.xml')).toBeNull();   // `..` inside a name is not a segment
  });

  it('rejects a path-traversal entry name (planted token never returned)', () => {
    const z = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), '../../ZQ9TRAVERSALTOKEN.xml': strToU8('<x/>') });
    expect(code(() => readZipSafe(z))).toBe('unsafe');
    expect(code(() => inspectZip(zipSync({ '/abs/x.xml': strToU8('<x/>') })))).toBe('unsafe');
    expect(code(() => inspectZip(zipSync({ 'C:/x.xml': strToU8('<x/>') })))).toBe('unsafe');
  });

  it('rejects a zip bomb by the declared compression ratio', () => {
    const bomb = zipSync({ 'big.xml': new Uint8Array(20 * 1024 * 1024) }, { level: 6 });   // 20 MB of zeros, a few KB packed
    expect(bomb.length).toBeLessThan(200 * 1024);
    expect(code(() => readZipSafe(bomb))).toBe('unsafe');
  });

  it('enforces the entry-size limit while inflating even when the header lies', () => {
    const real = zipSync({ 'big.xml': new Uint8Array(8 * 1024 * 1024) }, { level: 6 });
    const lie = Uint8Array.from(real); const dv = new DataView(lie.buffer);
    // patch the declared uncompressed size to 100 bytes in the local header (offset 22) and the central directory entry (offset 24)
    for (let i = 0; i + 4 < lie.length; i++) {
      if (dv.getUint32(i, true) === 0x04034b50) dv.setUint32(i + 22, 100, true);
      if (dv.getUint32(i, true) === 0x02014b50) dv.setUint32(i + 24, 100, true);
    }
    expect(inspectZip(lie)[0]!.original).toBe(100);   // the header now says 100 bytes, so the declared checks pass
    expect(code(() => readZipSafe(lie, { limits: { maxEntryBytes: 1024 * 1024, maxRatio: 1_000_000 } }))).toBe('unsafe');   // inflation passes 1 MB
    expect(code(() => readZipSafe(lie))).toBe('unsafe');   // default limits: the real ratio (8 MB from a few KB) is caught while inflating
  });

  it('enforces the total-size and entry-count limits', () => {
    const z = zipOf({ 'a.xml': 'x'.repeat(1000), 'b.xml': 'y'.repeat(1000) });
    expect(code(() => readZipSafe(z, { limits: { maxTotalBytes: 1500 } }))).toBe('unsafe');
    expect(code(() => readZipSafe(z, { limits: { maxEntries: 1 } }))).toBe('unsafe');
  });

  it('reports a corrupt archive as corrupt', () => {
    expect(code(() => readZipSafe(strToU8('this is not a zip file at all')))).toBe('corrupt');
    const z = zipOf({ 'a.xml': 'x'.repeat(5000) }); const cut = z.subarray(0, Math.floor(z.length / 2));
    expect(code(() => readZipSafe(cut))).toBe('corrupt');
  });
});
