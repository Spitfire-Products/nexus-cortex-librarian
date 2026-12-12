// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Safe reading of an OOXML (ZIP) container held in memory (design 3.9). Entries are read by name into memory and never written to disk; every limit is checked against the central directory first and AGAIN while inflating, because a header can lie. */
import { Unzip, UnzipInflate, unzipSync } from 'fflate';
import { ExtractError } from './types.js';

export interface ZipLimits { maxEntries: number; maxEntryBytes: number; maxTotalBytes: number; maxRatio: number; ratioFloorBytes: number }
export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 20_000, maxEntryBytes: 64 * 1024 * 1024, maxTotalBytes: 512 * 1024 * 1024, maxRatio: 200,
  /** The ratio test applies only to entries that inflate past this size, so a 1 KB part that compresses to 4 bytes is not a "bomb". */
  ratioFloorBytes: 1024 * 1024,
};

/** Entry names that must never be accepted: parent-directory segments, absolute paths, drive letters, NUL. */
export function unsafeEntryName(name: string): string | null {
  if (name.includes('\0')) return 'NUL in entry name';
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/')) return 'absolute path';
  if (/^[A-Za-z]:/.test(n)) return 'drive letter';
  if (n.split('/').includes('..')) return 'parent-directory segment';
  return null;
}

interface Declared { name: string; compressed: number; original: number }

/** Names + declared sizes from the central directory; nothing is inflated. Throws `corrupt` when it is not a ZIP, `unsafe` when a declared limit is broken. */
export function inspectZip(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Declared[] {
  const out: Declared[] = []; let total = 0;
  try {
    unzipSync(bytes, {
      filter: (f) => {
        if (out.length + 1 > limits.maxEntries) throw new ExtractError('unsafe', `zip guard: more than ${limits.maxEntries} entries`);
        const bad = unsafeEntryName(f.name);
        if (bad) throw new ExtractError('unsafe', `zip guard: unsafe entry name (${bad}): ${JSON.stringify(f.name.slice(0, 80))}`);
        if (f.originalSize > limits.maxEntryBytes) throw new ExtractError('unsafe', `zip guard: entry larger than ${limits.maxEntryBytes} bytes uncompressed`);
        total += f.originalSize;
        if (total > limits.maxTotalBytes) throw new ExtractError('unsafe', `zip guard: more than ${limits.maxTotalBytes} bytes uncompressed in total`);
        if (f.originalSize > limits.ratioFloorBytes && f.originalSize / Math.max(1, f.size) > limits.maxRatio) throw new ExtractError('unsafe', `zip guard: compression ratio above ${limits.maxRatio}:1`);
        out.push({ name: f.name, compressed: f.size, original: f.originalSize });
        return false;   // central-directory pass only
      },
    });
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    throw new ExtractError('corrupt', 'not a readable ZIP container: ' + oneLine(e));
  }
  return out;
}

export function oneLine(e: unknown): string { return String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 160); }

/**
 * Read entries into memory under the guards. `only` selects entries by name (default: all); entries not selected are never inflated.
 * Inflation is streamed and aborted the moment an entry, the running total or the running ratio passes its limit.
 */
export function readZipSafe(bytes: Uint8Array, opts: { only?: (name: string) => boolean; limits?: Partial<ZipLimits> } = {}): Map<string, Uint8Array> {
  const limits = { ...DEFAULT_ZIP_LIMITS, ...opts.limits };
  const declared = inspectZip(bytes, limits);
  const compressedOf = new Map<string, number>(); for (const d of declared) if (!compressedOf.has(d.name)) compressedOf.set(d.name, d.compressed);
  const result = new Map<string, Uint8Array>(); let total = 0;
  let guardErr: ExtractError | null = null;   // fflate catches anything thrown inside a data callback and hands it back as `err`, so violations are recorded here and thrown after the push
  const uz = new Unzip();
  uz.register(UnzipInflate);
  uz.onfile = (file) => {
    const bad = unsafeEntryName(file.name);
    if (bad) { guardErr = guardErr ?? new ExtractError('unsafe', `zip guard: unsafe entry name (${bad}): ${JSON.stringify(file.name.slice(0, 80))}`); return; }
    if (guardErr || file.name.endsWith('/') || (opts.only && !opts.only(file.name)) || result.has(file.name)) return;
    const comp = Math.max(1, compressedOf.get(file.name) ?? file.size ?? 1);
    const parts: Uint8Array[] = []; let size = 0;
    file.ondata = (err, chunk, final) => {
      if (guardErr) return;
      if (err) { guardErr = new ExtractError('corrupt', 'corrupt ZIP entry ' + JSON.stringify(file.name.slice(0, 80)) + ': ' + oneLine(err)); return; }
      size += chunk.length; total += chunk.length;
      const stop = (m: string): void => { guardErr = new ExtractError('unsafe', 'zip guard: ' + m); parts.length = 0; file.terminate(); };
      if (size > limits.maxEntryBytes) return stop(`entry exceeds ${limits.maxEntryBytes} bytes while inflating`);
      if (total > limits.maxTotalBytes) return stop(`total exceeds ${limits.maxTotalBytes} bytes while inflating`);
      if (size > limits.ratioFloorBytes && size / comp > limits.maxRatio) return stop(`compression ratio above ${limits.maxRatio}:1 while inflating`);
      parts.push(chunk);
      if (final) result.set(file.name, parts.length === 1 ? parts[0]! : concat(parts, size));
    };
    file.start();
  };
  try { uz.push(bytes, true); }
  catch (e) {
    if (e instanceof ExtractError) throw e;
    throw new ExtractError('corrupt', 'not a readable ZIP container: ' + oneLine(e));
  }
  if (guardErr) throw guardErr;
  return result;
}

function concat(parts: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
