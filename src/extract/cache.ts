// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Extraction cache (design 3.3): `<dir>/<key[0:2]>/<key>.md` (normalized Markdown) + `<key>.json` (meta, warnings, quality, per-page status). The key is the SHA-256 of the source hash, `extractor.id@version` and the config slice, so a changed extractor or a changed limit re-extracts and an identical re-saved file does not. Files are written tmp-then-rename (the .json lands last and is the commit marker), mode 0600, directories 0700. */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** JSON with sorted keys, so the same slice always hashes the same. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map((k) => JSON.stringify(k) + ':' + stableJson((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v) ?? 'null';
}

export function cacheKey(sourceSha256: string, extractor: { id: string; version: string }, configSlice: unknown): string {
  return createHash('sha256').update(sourceSha256).update('\0').update(`${extractor.id}@${extractor.version}`).update('\0').update(stableJson(configSlice)).digest('hex');
}

export function cachePaths(dir: string, key: string): { shard: string; md: string; json: string } {
  const shard = path.join(dir, key.slice(0, 2));
  return { shard, md: path.join(shard, key + '.md'), json: path.join(shard, key + '.json') };
}

/** Both files present and the JSON parses, or null. A half-written or corrupt entry is a miss. */
export function cacheGet<M = Record<string, unknown>>(dir: string, key: string): { markdown: string; meta: M; mdPath: string } | null {
  const p = cachePaths(dir, key);
  try {
    const meta = JSON.parse(fs.readFileSync(p.json, 'utf8')) as M;
    return { markdown: fs.readFileSync(p.md, 'utf8'), meta, mdPath: p.md };
  } catch { return null; }
}

function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, data, { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); }
  catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

export function cachePut(dir: string, key: string, markdown: string, meta: unknown): string {
  const p = cachePaths(dir, key);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700);
  fs.mkdirSync(p.shard, { recursive: true, mode: 0o700 }); fs.chmodSync(p.shard, 0o700);
  writeAtomic(p.md, markdown);
  writeAtomic(p.json, JSON.stringify(meta));
  return p.md;
}
