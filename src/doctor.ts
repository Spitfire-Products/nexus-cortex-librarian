// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `nexus-librarian doctor`: is the semantic leg of the search actually answering? Searching falls back to words alone WITHOUT a word when sgrep is missing, failing or too slow;
 *  doctor makes that visible. It runs in the calling process: it indexes each corpus (reporting what was re-read) and runs ONE fixed probe search per corpus folder. */
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { resolveScope } from './library.js';
import { sgrepBinary, sgrepSearch, sgrepTimeoutMs, semanticHealth, type SemanticState } from './sgrep.js';
import { NO_LIBRARY } from './help.js';
import { LEGACY_SETUP_EXTENSIONS, scanDirectory } from './scan.js';
import { extractionCoverage, formatCoverage, type ExtractionCoverage } from './coverage.js';
import { formatOtherTypes } from './setup.js';
import { buildIndex } from './store.js';
import fs from 'node:fs';
import { configFiles, storeRoot } from './config.js';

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
  /** files left out only because of their type (extension -> count) */
  otherTypes?: Record<string, number>;
  /** only when the library holds document files (docx, xlsx, pdf, csv): extracted / failed / protected / skipped / pending per type, and the unindexed pages */
  extraction?: ExtractionCoverage;
}
/** One line per REGISTERED library, checked or not. state: ok | absent | timeout | error (the semantic leg's outcome) | off (switched off for the library, by choice) | not-checked (out of scope here, or not the one --corpus named). */
export type DoctorState = SemanticState | 'off' | 'not-checked';
export interface DoctorLibrary { id: string; title: string; inScope: boolean; checked: boolean; state: DoctorState; /** only when not checked */ reason?: string }
export interface DoctorReport { sgrep: { binary: string | null; timeoutMs: number }; probe: string; /** the libraries that were checked (detail) */ corpora: DoctorCorpus[]; /** every registered library, checked or not */ libraries: DoctorLibrary[]; /** true when no checked corpus is degraded */ ok: boolean; /** how this call chose what to check */ selected: 'corpus' | 'all' | 'scope'; /** the configuration files that exist and were read (corpora.json) */ configRead: string[]; }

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
    let otherTypes: Record<string, number> | undefined; if (c.root && !c.builtin) { try { const t = scanDirectory(c.root, { extensions: c.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: c.exclude ?? [], enforceCaps: true, ...(c.extract ? { extract: c.extract } : {}) }).otherTypes; if (Object.keys(t).length) otherTypes = t; } catch { /* folder gone */ } }
    let extraction: ExtractionCoverage | undefined; try { extraction = extractionCoverage(c, store); } catch { /* none */ }
    return {
      id: c.id, title: c.title ?? c.id, inScope: inScope.has(c.id),
      files: idx.reused + idx.reparsed, chunks: idx.chunks.length, index: { rebuilt: idx.reparsed > 0 || idx.removed > 0, reused: idx.reused, reparsed: idx.reparsed, removed: idx.removed },
      semantic: c.semantic !== false, status: c.semantic === false ? 'off' : bad ? 'degraded' : 'ok', ...(bad ? { degraded: bad } : {}), folders, ...(otherTypes ? { otherTypes } : {}), ...(extraction ? { extraction } : {}),
    };
  });
  const checkedIds = new Map(corpora.map((c) => [c.id, c]));
  const selected = o.corpus ? 'corpus' : o.all ? 'all' : 'scope';
  const libraries: DoctorLibrary[] = cfg.corpora.map((c) => {
    const done = checkedIds.get(c.id);
    if (done) return { id: c.id, title: c.title ?? c.id, inScope: done.inScope, checked: true, state: done.status === 'ok' ? 'ok' : done.status === 'off' ? 'off' : (done.degraded ?? 'error') };
    return { id: c.id, title: c.title ?? c.id, inScope: inScope.has(c.id), checked: false, state: 'not-checked', reason: selected === 'corpus' ? `only ${o.corpus} was asked for` : 'out of scope; use --all' };
  });
  return { sgrep: { binary: sgrepBinary(env), timeoutMs: sgrepTimeoutMs(env) }, probe: PROBE_QUERY, corpora, libraries, ok: corpora.every((c) => c.status !== 'degraded'), selected, configRead: configFiles(env, o.cwd ?? process.cwd()).filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) };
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
  lines.push(`config read: ${r.configRead.length ? r.configRead.join(', ') : 'none found (~/.cortex/corpora.json does not exist yet)'}`);
  if (!r.libraries.length) { lines.push(`No library is registered. ${NO_LIBRARY}`); return lines.join('\n'); }
  if (r.corpora.length) {
    const idW = Math.max(...r.corpora.map((c) => c.id.length)); const filesW = Math.max(...r.corpora.map((c) => String(c.files).length));
    for (const c of r.corpora) {
      const idx = c.index.rebuilt ? `rebuilt now (${c.index.reparsed} re-read, ${c.index.reused} reused, ${c.index.removed} gone)` : `reused (${c.index.reused} files unchanged)`;
      lines.push('', `${c.id.padEnd(idW)}  ${String(c.files).padStart(filesW)} files  index ${idx}`);
      { const ot = formatOtherTypes(c.otherTypes); if (ot) lines.push(`  ${ot}`); }
      if (c.extraction) lines.push(...formatCoverage(c.extraction, '  '));
      if (!c.semantic) { lines.push(`  semantic search off for this library`); continue; }
      const pathW = Math.max(...c.folders.map((f) => f.path.length));
      for (const f of c.folders) lines.push(`  semantic ${f.state.padEnd(7)} ${String(f.ms).padStart(6)} ms  ${String(f.hits).padStart(3)} hits  ${f.path.padEnd(pathW)}`.trimEnd());
      if (c.degraded) lines.push(`  ${degradedSentence(c.degraded, r.sgrep.timeoutMs)}`);
    }
  }
  // every REGISTERED library, with the outcome or the reason it was not looked at (a field report: "for every library checked" hid that only one of three was)
  const total = r.libraries.length; const idW = Math.max(...r.libraries.map((l) => l.id.length));
  lines.push('', `${total} ${total === 1 ? 'library' : 'libraries'} registered:`);
  for (const l of r.libraries) lines.push(`  ${l.id.padEnd(idW)}  ${l.state === 'not-checked' ? `not checked here (${l.reason ?? 'out of scope; use --all'})` : l.state === 'off' ? 'semantic search off by choice' : l.state}`);
  const checked = r.libraries.filter((l) => l.checked); const notChecked = r.libraries.filter((l) => !l.checked); const names = (xs: DoctorLibrary[]) => xs.map((l) => l.id).join(', ');
  const bad = checked.filter((l) => l.state !== 'ok' && l.state !== 'off');
  lines.push('');
  if (!checked.length) lines.push('Nothing was checked: no registered library is in scope here (run with --all to check them all).');
  else if (bad.length) lines.push(`Semantic search is degraded for ${bad.length === checked.length ? (checked.length === 1 ? 'the 1 library' : `all ${checked.length} libraries`) : `${bad.length} of the ${checked.length} libraries`} checked (${names(bad)}): word matching only (exit code 1).${notChecked.length ? ` Not checked: ${names(notChecked)}.` : ''}`);
  else if (!notChecked.length) lines.push(`Semantic search is working (or off by choice) for all ${total} registered ${total === 1 ? 'library' : 'libraries'} (${names(checked)}).`);
  else lines.push(`Semantic search is working (or off by choice) for ${checked.length} of ${total} registered ${total === 1 ? 'library' : 'libraries'} (${names(checked)}). Not checked: ${names(notChecked)} (${r.selected === 'corpus' ? 'only the named library was asked for' : 'out of scope here; run with --all to check them'}).`);
  return lines.join('\n');
}
