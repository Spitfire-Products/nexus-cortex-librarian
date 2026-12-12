// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `nexus-librarian doctor`: is the semantic leg of the search actually answering? Searching falls back to words alone WITHOUT a word when sgrep is missing, failing or too slow;
 *  doctor makes that visible. It runs in the calling process: it indexes each corpus (reporting what was re-read) and runs ONE fixed probe search per corpus folder. */
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { resolveScope } from './library.js';
import { sgrepBinary, sgrepSearch, sgrepTimeoutMs, semanticHealth, type SemanticState } from './sgrep.js';
import { buildIndex } from './store.js';
import { storeRoot } from './config.js';

/** A fixed, neutral question: the probe measures whether sgrep answers and how fast, not what it finds. */
export const PROBE_QUERY = 'overview of the main topics';

export interface DoctorFolder { path: string; state: SemanticState; ms: number; hits: number; }
export interface DoctorCorpus {
  id: string; title: string; inScope: boolean;
  /** files in the index and how this call found it */
  files: number; chunks: number; index: { rebuilt: boolean; reused: number; reparsed: number; removed: number };
  /** the corpus asks for the semantic leg (false = `"semantic": false`, off by choice) */
  semantic: boolean;
  /** ok = the semantic leg answered everywhere; off = switched off for this library; degraded = at least one folder fell back to words only */
  status: 'ok' | 'off' | 'degraded';
  /** when degraded: the worst state seen over the folders (timeout, then error, then absent) */
  degraded?: Exclude<SemanticState, 'ok'>;
  folders: DoctorFolder[];
}
export interface DoctorReport { sgrep: { binary: string | null; timeoutMs: number }; probe: string; corpora: DoctorCorpus[]; /** true when no corpus is degraded */ ok: boolean; }

export interface DoctorOptions { /** only this corpus (any corpus id, in scope or not) */ corpus?: string; /** every corpus, the built-in docs included */ all?: boolean; cwd?: string; env?: NodeJS.ProcessEnv; }

/** The corpora doctor looks at: --corpus ID, else --all (every corpus), else the same scope a search from `cwd` would use. */
export function doctorScope(cfg: LibrarianConfig, o: DoctorOptions = {}): CorpusConfig[] {
  if (o.corpus) return cfg.corpora.filter((c) => c.id === o.corpus);
  if (o.all) return cfg.corpora;
  return resolveScope(cfg, o.cwd ?? process.cwd()).corpora;
}

const RANK: Record<Exclude<SemanticState, 'ok'>, number> = { timeout: 3, error: 2, absent: 1 };
const worst = (states: SemanticState[]): Exclude<SemanticState, 'ok'> | undefined => {
  let w: Exclude<SemanticState, 'ok'> | undefined;
  for (const s of states) if (s !== 'ok' && (!w || RANK[s] > RANK[w])) w = s;
  return w;
};

export function doctorReport(cfg: LibrarianConfig, o: DoctorOptions = {}): DoctorReport {
  const env = o.env ?? process.env; const store = storeRoot(cfg, env);
  const inScope = new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id));
  const corpora: DoctorCorpus[] = doctorScope(cfg, o).map((c) => {
    const idx = buildIndex(c, store);
    const folders: DoctorFolder[] = [];
    if (c.semantic !== false) {
      for (const root of c.paths) {
        sgrepSearch(PROBE_QUERY, root, 5, path.join(store, '.sgrep-cache'), env);
        const h = semanticHealth()[root];
        folders.push({ path: root, state: h?.state ?? 'error', ms: h?.ms ?? 0, hits: h?.hits ?? 0 });
      }
    }
    const bad = worst(folders.map((f) => f.state));
    return {
      id: c.id, title: c.title ?? c.id, inScope: inScope.has(c.id),
      files: idx.reused + idx.reparsed, chunks: idx.chunks.length, index: { rebuilt: idx.reparsed > 0 || idx.removed > 0, reused: idx.reused, reparsed: idx.reparsed, removed: idx.removed },
      semantic: c.semantic !== false, status: c.semantic === false ? 'off' : bad ? 'degraded' : 'ok', ...(bad ? { degraded: bad } : {}), folders,
    };
  });
  return { sgrep: { binary: sgrepBinary(env), timeoutMs: sgrepTimeoutMs(env) }, probe: PROBE_QUERY, corpora, ok: corpora.every((c) => c.status !== 'degraded') };
}

/** Exit code of `doctor`: 0 when every leg is ok or off by choice, 1 when a leg is degraded. */
export const doctorExitCode = (r: DoctorReport): number => (r.ok ? 0 : 1);

const secs = (ms: number): string => (ms < 1000 ? `${ms} ms` : `${Math.round(ms / 100) / 10} s`.replace(/\.0 s$/, ' s'));
/** The plain sentence for a degraded leg: what it means and what to do. */
export function degradedSentence(state: Exclude<SemanticState, 'ok'>, timeoutMs: number): string {
  const off = 'or set "semantic": false for this library';
  if (state === 'timeout') return `semantic search is not answering in time for this library (${secs(timeoutMs)} limit): results use word matching only. Install the incremental build with \`cortex tools install\`, ${off}.`;
  if (state === 'absent') return `semantic search is not installed (no sgrep found): results use word matching only. Install it with \`cortex tools install\`, ${off}.`;
  return `semantic search failed for this library (sgrep returned an error): results use word matching only. Run sgrep by hand on the folder to see why, ${off}.`;
}

export function formatDoctor(r: DoctorReport): string {
  const lines = [`sgrep: ${r.sgrep.binary ?? 'not installed'}   (probe limit ${secs(r.sgrep.timeoutMs)}, probe question "${r.probe}")`];
  if (!r.corpora.length) { lines.push('No library to check.'); return lines.join('\n'); }
  const idW = Math.max(...r.corpora.map((c) => c.id.length)); const filesW = Math.max(...r.corpora.map((c) => String(c.files).length));
  for (const c of r.corpora) {
    const idx = c.index.rebuilt ? `rebuilt now (${c.index.reparsed} re-read, ${c.index.reused} reused, ${c.index.removed} gone)` : `reused (${c.index.reused} files unchanged)`;
    lines.push('', `${c.id.padEnd(idW)}  ${String(c.files).padStart(filesW)} files  index ${idx}`);
    if (!c.semantic) { lines.push(`  semantic search off for this library`); continue; }
    const pathW = Math.max(...c.folders.map((f) => f.path.length));
    for (const f of c.folders) lines.push(`  semantic ${f.state.padEnd(7)} ${String(f.ms).padStart(6)} ms  ${String(f.hits).padStart(3)} hits  ${f.path.padEnd(pathW)}`.trimEnd());
    if (c.degraded) lines.push(`  ${degradedSentence(c.degraded, r.sgrep.timeoutMs)}`);
  }
  lines.push('', r.ok ? 'Semantic search is working (or off by choice) for every library checked.' : 'At least one library is answering with word matching only (exit code 1).');
  return lines.join('\n');
}
