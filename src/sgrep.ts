// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Optional semantic leg: the harness's own sgrep (static embeddings, no model server). Absent or failing ⇒ the caller keeps BM25 alone. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SgrepHit { file: string; start: number; end: number; score: number; }

export function sgrepBinary(env: NodeJS.ProcessEnv = process.env): string | null {
  const home = env.CORTEX_HOME || env.HOME || os.homedir();
  for (const c of [env.SGREP, path.join(home, '.cortex', 'bin', 'sgrep'), path.join(home, '.local', 'bin', 'sgrep'), '/usr/local/bin/sgrep']) {
    try { if (c && fs.statSync(c).isFile()) { fs.accessSync(c, fs.constants.X_OK); return c; } } catch { /* next */ }
  }
  return null;
}

/** Parsed rows, or null when the output is not a JSON array (sgrep answered with something that is not a result list). */
function parseRows(stdout: string): any[] | null {
  let rows: any; try { rows = JSON.parse(stdout || '[]'); } catch { return null; }
  return Array.isArray(rows) ? rows : null;
}

export function parseSgrep(stdout: string, root: string): SgrepHit[] {
  return toHits(parseRows(stdout) ?? [], root);
}
function toHits(rows: any[], root: string): SgrepHit[] {
  return rows.filter((r) => r && typeof r.path === 'string').map((r) => ({
    file: path.isAbsolute(r.path) ? r.path : path.join(root, r.path), start: Number(r.start) || 0, end: Number(r.end) || 0,
    score: Number(r.scores?.semantic ?? r.scores?.fused ?? 0),
  }));
}

/** How the last semantic call for a folder went. `absent` = no sgrep binary; `timeout` = it did not answer within the limit; `error` = it failed or printed something that is not a result list. */
export type SemanticState = 'ok' | 'absent' | 'timeout' | 'error';
export interface SemanticOutcome { state: SemanticState; /** wall time of the call, milliseconds */ ms: number; /** rows sgrep returned (before the score floor) */ hits: number; /** ISO time of the call */ at: string; /** the sgrep binary used, null when none was found */ binary: string | null; }

const MAX_ROOTS = 50;
const health = new Map<string, SemanticOutcome>();
function record(root: string, o: Omit<SemanticOutcome, 'at'>): void {
  health.delete(root);   // re-insert: the Map's order is then oldest-call first
  health.set(root, { ...o, at: new Date().toISOString() });
  while (health.size > MAX_ROOTS) { const oldest = health.keys().next().value; if (oldest === undefined) break; health.delete(oldest); }
}
/** The recorded outcome of the last sgrep call per folder (a copy). Per process, and per worker thread: a worker keeps its own record. */
export function semanticHealth(): Record<string, SemanticOutcome> { return Object.fromEntries([...health].map(([k, v]) => [k, { ...v }])); }
export function resetSemanticHealth(): void { health.clear(); }

export const DEFAULT_SGREP_TIMEOUT_MS = 8000;
/** How long one sgrep run may take: LIBRARIAN_SGREP_TIMEOUT_MS (a package-level variable, not a harness lever), default 8000. */
export function sgrepTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env['LIBRARIAN_SGREP_TIMEOUT_MS']); return Number.isFinite(n) && n > 0 ? Math.round(n) : DEFAULT_SGREP_TIMEOUT_MS;
}

export function sgrepSearch(query: string, root: string, k: number, cacheDir: string, env: NodeJS.ProcessEnv = process.env): SgrepHit[] {
  const bin = sgrepBinary(env);
  if (!bin) { record(root, { state: 'absent', ms: 0, hits: 0, binary: null }); return []; }
  const t0 = Date.now();
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const out = execFileSync(bin, ['--json', '--explain', '--cache-dir', cacheDir, '-n', String(k), query, root], { timeout: sgrepTimeoutMs(env), maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const rows = parseRows(out);
    if (!rows) { record(root, { state: 'error', ms: Date.now() - t0, hits: 0, binary: bin }); return []; }
    record(root, { state: 'ok', ms: Date.now() - t0, hits: rows.length, binary: bin });
    return toHits(rows, root);
  } catch (e) {
    const x = e as NodeJS.ErrnoException & { killed?: boolean; signal?: string | null };
    const timedOut = x.code === 'ETIMEDOUT' || (x.killed === true && x.signal === 'SIGTERM');
    record(root, { state: timedOut ? 'timeout' : 'error', ms: Date.now() - t0, hits: 0, binary: bin });
    return [];
  }
}
