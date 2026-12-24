// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `nexus-librarian doctor`: is the semantic leg of the search actually answering? Searching falls back to words alone WITHOUT a word when sgrep is missing, failing or too slow;
 *  doctor makes that visible. It runs in the calling process: it indexes each corpus (reporting what was re-read) and runs ONE fixed probe search per root the SEARCH itself asks sgrep about:
 *  the library's folders that hold text files, plus the extracted-text copy (`<store>/<library>/mirror/`) of its Word / Excel / PDF / CSV files when it exists. A folder that holds only such
 *  documents is not probed (sgrep cannot read a .docx: that answer would be an error about the file type, not about semantic search); its documents are searched through the copy. */
import path from 'node:path';
import { restrictConfig } from './allow.js';
import { sgrepHintOf, type CorpusConfig, type LibrarianConfig, type SemanticEngine } from './config.js';
import { engineOf } from './embed.js';
import { isInside, resolveScope } from './library.js';
import { formatLevel, levelOf, type NeuralLeg, type SgrepLeg } from './level.js';
import { formatLevelDetails, formatLevelSummary, levelDetails, poolLine, poolReport, summarizeLevels, type AnswerLeg, type LevelSummary, type PoolReport } from './levelReport.js';
import { neuralReport, probeNeural, type NeuralReport } from './neural.js';
import type { LocalOpts } from './embed/localEmbedder.js';
import { runtimeTelemetryLine } from './embed/runtimeTelemetry.js';
import { formatRerank, probeRerank, rerankReport, type RerankReport } from './rerank.js';
import { formatGraphReport, graphReport } from './graphReport.js';
import type { GraphReport } from './graphTypes.js';
import { formatSgrep, sgrepResolve, sgrepSearch, sgrepTimeoutMs, semanticHealth, type SemanticState, type SgrepHint, type SgrepResolution } from './sgrep.js';
import { NO_LIBRARY } from './help.js';
import { LEGACY_SETUP_EXTENSIONS, scanDirectory } from './scan.js';
import { extractionCoverage, formatCoverage, type ExtractionCoverage } from './coverage.js';
import { formatOtherTypes } from './setup.js';
import { isExtractExt } from './extractFormats.js';
import { buildIndex, formatSkippedLinks, indexPath, listFiles } from './store.js';
import { formatMetaReport, metaReport, type MetaReport } from './metaPhase.js';
import { formatPdfCopyReport, pdfCopyReport, type PdfCopyReport } from './pdfCopyPhase.js';
import { formatVisionReport, pageReadReport, probeVisionReport, type VisionReport } from './pageReadPhase.js';
import fs from 'node:fs';
import { configFiles, storeRoot } from './config.js';

/** A fixed, neutral question: the probe measures whether sgrep answers and how fast, not what it finds. */
export const PROBE_QUERY = 'overview of the main topics';

export interface DoctorFolder { path: string; state: SemanticState; ms: number; hits: number; /** only the extracted-text copy of the library's Word / Excel / PDF / CSV files */ kind?: 'extracted-text'; }
export interface DoctorCorpus {
  id: string; title: string; inScope: boolean; /** only for an agent: a library marked sensitive; nothing that would name a path is said about it */ sensitive?: true;
  /** files in the index and how this call found it */
  files: number; chunks: number; index: { rebuilt: boolean; reused: number; reparsed: number; removed: number };
  /** the corpus asks for the semantic leg (false = `"semantic": false`, off by choice) */
  semantic: boolean;
  /** ok = the semantic leg answered everywhere; off = switched off for this library; degraded = at least one folder fell back to words only */
  status: 'ok' | 'off' | 'degraded';
  /** when degraded: the worst state seen over the folders (timeout, then error, then absent) */
  degraded?: Exclude<SemanticState, 'ok'>;
  folders: DoctorFolder[];
  /** only for a library written by hand that holds a link whose real path leaves the library: each such link (its path inside the library). They are skipped, never indexed (store.ts `listFilesDetailed`) */
  skippedLinks?: string[];
  /** only when the library holds Word / Excel / PDF / CSV files and a folder of it was not probed: that folder and why (those files are searched through the extracted-text copy) */
  notProbed?: Array<{ path: string; reason: string }>;
  /** only when the library holds document files and there is no extracted text to search: `unextracted` = they wait for `nexus-librarian index`; `empty` = they were read and hold no text */
  extractedText?: 'unextracted' | 'empty';
  /** files left out only because of their type (extension -> count) */
  otherTypes?: Record<string, number>;
  /** only when the library holds document files (docx, xlsx, pdf, csv): extracted / failed / protected / skipped / pending per type, and the unindexed pages */
  extraction?: ExtractionCoverage;
  /** only when a `metadata` block applies: how many documents have a header block, have placeholders (template text) or have no block; `outOfDate` when the settings changed since the last `index` */
  metadata?: MetaReport;
  /** only when a `pdfCopy` block applies: the converter (path, version asked with `--version`, or why it is absent) and how many Word files have a PDF copy, failed or wait; the `level` is not affected */
  pdfCopy?: PdfCopyReport;
  /** only when a `vision` block applies: reading scanned pages (state off / configured / ready / unreachable / refused / invalid, the host and whether it is private, the model, the rasteriser, and how many pages have no text layer, are read, and would be sent by the next refresh) */
  vision?: VisionReport;
  /** the level of this library (1 = word matching, plus sgrep when it answers; 2 = the neural embedding leg answers too) and what it is made of: the text of the `level:` line */
  level: 1 | 2; levelNote: string;
  /** how answers are made for this library: extractive, or a model at a host (and whether that host is this machine or a private network); a sensitive library never gets a non-private endpoint */ answerLeg: AnswerLeg;
  /** what is not set up for this library (sgrep, an `embedding` block, an answer model), one short phrase each */ notConfigured: string[];
  /** one line on how to reach the next level */ nextLevel: string;
  /** only when an `embedding` block applies (or is switched off): the neural leg (state, model, host, passages embedded, the probe that `doctor` ran) */
  neural?: NeuralReport;
  /** 0.13.1, only when a candidate depth is configured (`wordDepth`, `fusedDepth`, `embedding.depth`): the values in effect */
  pool?: PoolReport;
  /** only when a `graph` block applies: the entity graph (state, entities, relations, documents, when it was made, whether a cap cut it, whether the passages changed since, patterns that were refused) */
  graph?: GraphReport;
  /** only when this library names its OWN sgrep path (a `semantic.sgrepPath` that differs from the top-level one): the binary in use for it and where it was found */
  sgrep?: SgrepResolution;
}
/** One line per REGISTERED library, checked or not. state: ok | absent | timeout | error (the semantic leg's outcome) | off (switched off for the library, by choice) | not-checked (out of scope here, or not the one --corpus named). */
export type DoctorState = SemanticState | 'off' | 'not-checked';
export interface DoctorLibrary { id: string; title: string; inScope: boolean; checked: boolean; state: DoctorState; /** only when not checked */ reason?: string }
export interface DoctorReport { /** `binary`: the sgrep in use (null = none). `source` and `configured` appear only when an sgrep path was named (the `sgrepPath` option or `semantic.sgrepPath`): where the binary was found, and the path named with whether it was usable */ sgrep: { binary: string | null; timeoutMs: number; source?: SgrepResolution['source']; configured?: SgrepResolution['configured'] }; probe: string; /** the libraries that were checked (detail) */ corpora: DoctorCorpus[]; /** every registered library, checked or not */ libraries: DoctorLibrary[]; /** true when no checked corpus is degraded */ ok: boolean; /** how this call chose what to check */ selected: 'corpus' | 'all' | 'scope'; /** the configuration files that exist and were read (corpora.json) */ configRead: string[]; /** the install as a whole, over the libraries that were checked (the lowest level, how answers are made, what is not configured, the next step); absent when none was checked */ levelSummary?: LevelSummary; /** only when a top-level `rerank` block is configured: the state of reranking for this install (settings, host, and for `doctor` the probe of the endpoint); a reranker that does not answer never changes `ok` or the exit code: results keep the fused order */ rerank?: RerankReport; }

export interface DoctorOptions { /** how the built-in embedder is run (tests, hosts) */ local?: LocalOpts; /** only this corpus (any corpus id, in scope or not) */ corpus?: string; /** every corpus, the built-in docs included */ all?: boolean; cwd?: string; env?: NodeJS.ProcessEnv; /** look at, and report, only the libraries with exactly these ids (allow.ts, the choke point); the configuration files that were read are then not listed (a project file can sit inside a library that is not visible) */ allowedCorpora?: readonly string[]; /** the configuration files this call actually read, when the caller knows better than the default (the usual three): the programmatic API passes `[]` for a configuration object and the one file for `configFile` */ configRead?: string[]; }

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

const isNeuralOn = (n: NeuralReport | undefined): n is NeuralReport => !!n && n.state !== 'none' && n.state !== 'off';
const neuralUsable = (n: NeuralReport | undefined): boolean => !!n && (n.state === 'ready' || n.state === 'stale' || n.state === 'ok');
/** The one-word state of the neural leg as the semantic-state vocabulary of the report (`degraded`): timeout and absent keep their meaning, everything else is an error. */
const asSemantic = (n: NeuralReport): Exclude<SemanticState, 'ok'> => (n.state === 'timeout' ? 'timeout' : n.state === 'absent' ? 'absent' : 'error');

/** The leg the level sentence mentions for a graph report: `on` = a valid block that is not switched off (nothing is probed: there is no endpoint), `not-working` = switched off or invalid. */
const graphLegOf = (g: GraphReport | undefined): 'on' | 'not-working' | undefined => (g ? (g.state === 'off' || g.state === 'invalid' ? 'not-working' : 'on') : undefined);

/** status, degraded and level of one library from what was measured: the sgrep folders and the neural report. Without an embedding block this is exactly the earlier rule. With one, the leg that ANSWERS counts:
 *  the neural leg replaces sgrep (engine auto) while it works, so a missing sgrep binary is not a degradation then; when it does not work the library is degraded whatever sgrep does. */
function derive(cfg: LibrarianConfig, c: CorpusConfig, engine: SemanticEngine, folders: DoctorFolder[], neural: NeuralReport | undefined, env: NodeJS.ProcessEnv, extractedText?: DoctorCorpus['extractedText'], rerank?: 'on' | 'not-working', graph?: 'on' | 'not-working'): Pick<DoctorCorpus, 'status' | 'level' | 'levelNote' | 'answerLeg' | 'notConfigured' | 'nextLevel'> & { degraded?: Exclude<SemanticState, 'ok'> } {
  const sgrepBad = worst(folders.map((f) => f.state)); const on = isNeuralOn(neural); const usable = neuralUsable(neural);
  // nothing to ask sgrep about (only documents that are not extracted yet): not an sgrep failure, and not a degraded library; the level says what is missing
  const sgrepLeg: SgrepLeg = sgrepBad ?? (extractedText && !folders.length ? extractedText : 'ok');
  const lv = levelOf({ semanticOff: c.semantic === false, engine, sgrep: sgrepLeg, ...(on ? { neural: { state: neural!.state as NeuralLeg, embedded: neural!.embedded, total: neural!.total } } : {}) });
  const hasBlock = !!cfg.embedding || (typeof c.embedding === 'object' && c.embedding !== null);
  const det = levelDetails(cfg, c, { id: c.id, level: lv, semanticOff: c.semantic === false, engine, sgrep: sgrepLeg, hasEmbeddingBlock: hasBlock, ...(rerank ? { rerank } : {}), ...(graph ? { graph } : {}), ...(neural && neural.state !== 'none' ? { neural: { ...(neural.provider === 'local' ? { local: true as const } : {}), state: neural.state as NeuralLeg | 'off', ...(neural.reason ? { reason: neural.reason } : {}), ...(neural.fix ? { fix: neural.fix } : {}) } } : {}) }, env);
  const more = { answerLeg: det.answerLeg, notConfigured: det.notConfigured, nextLevel: det.nextLevel };
  if (c.semantic === false) return { status: 'off', level: lv.level, levelNote: lv.note, ...more };
  let degraded: Exclude<SemanticState, 'ok'> | undefined = sgrepBad;
  if (on) {
    if (engine === 'both') degraded = !usable ? asSemantic(neural!) : sgrepBad;
    else degraded = usable ? undefined : asSemantic(neural!);   // auto and embedding: sgrep is the fallback, not the leg that is measured
  }
  return { status: degraded ? 'degraded' : 'ok', ...(degraded ? { degraded } : {}), level: lv.level, levelNote: lv.note, ...more };
}

function checkCorpus(cfg: LibrarianConfig, c: CorpusConfig, store: string, env: NodeJS.ProcessEnv, inScope: Set<string>, local?: LocalOpts): DoctorCorpus {
  const idx = buildIndex(c, store);
  const engine = engineOf(cfg, c); const neural = neuralReport(cfg, c, store, env, idx.chunks, local); const on = isNeuralOn(neural);
  const folders: DoctorFolder[] = []; let notProbed: DoctorCorpus['notProbed']; let extractedText: DoctorCorpus['extractedText'];
  if (c.semantic !== false && !(on && engine === 'embedding')) {
    // the roots a search asks sgrep about (retrieve.ts): the library's folders, plus the extracted-text copy once it exists. A folder with only document files in it (nothing sgrep can read) is left out of the probe.
    const mirror = path.join(path.dirname(indexPath(store, c.id)), 'mirror'); let hasMirror = false; try { hasMirror = fs.readdirSync(mirror).length > 0; } catch { /* no copy yet */ }
    let roots = c.paths;
    if (idx.extractTotal > 0) {
      try {
        const text = listFiles(c).filter((f) => !isExtractExt(path.extname(f)));
        roots = c.paths.filter((r) => text.some((f) => isInside(r, f)));
        const left = c.paths.filter((r) => !roots.includes(r));
        if (left.length) notProbed = left.map((p) => ({ path: p, reason: 'only Word, Excel, PDF or CSV files, which sgrep cannot read: they are searched through the extracted-text copy' }));
      } catch { roots = c.paths; /* the folder cannot be listed: probe it as before */ }
    }
    for (const root of roots) {
      sgrepSearch(PROBE_QUERY, root, 5, path.join(store, '.sgrep-cache'), env, sgrepHintOf(c));
      const h = semanticHealth()[root];
      folders.push({ path: root, state: h?.state ?? 'error', ms: h?.ms ?? 0, hits: h?.hits ?? 0 });
    }
    if (hasMirror) {
      sgrepSearch(PROBE_QUERY, mirror, 5, path.join(store, '.sgrep-cache'), env, sgrepHintOf(c));
      const h = semanticHealth()[mirror];
      folders.push({ path: mirror, state: h?.state ?? 'error', ms: h?.ms ?? 0, hits: h?.hits ?? 0, kind: 'extracted-text' });
    } else if (idx.extractTotal > 0) extractedText = idx.pending > 0 ? 'unextracted' : 'empty';
  }
  let otherTypes: Record<string, number> | undefined; if (c.root && !c.builtin) { try { const t = scanDirectory(c.root, { extensions: c.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: c.exclude ?? [], enforceCaps: true, ...(c.extract ? { extract: c.extract } : {}) }).otherTypes; if (Object.keys(t).length) otherTypes = t; } catch { /* folder gone */ } }
  let extraction: ExtractionCoverage | undefined; try { extraction = extractionCoverage(c, store); } catch { /* none */ }
  const rk = cfg.rerank ? rerankReport(cfg, [c], env, local) : undefined;
  const gr = graphReport(cfg, c, store, env, idx.chunks); const pool = poolReport(cfg, c, env);
  const d = derive(cfg, c, engine, folders, neural, env, extractedText, rk ? (rk.state === 'configured' ? 'on' : 'not-working') : undefined, graphLegOf(gr)); const metadata = metaReport(cfg, c, store, idx.reused + idx.reparsed + idx.pending); const pdfCopy = pdfCopyReport(cfg, c, store, env, true); const vision = pageReadReport(cfg, c, store, env, true);   // (every document: the ones not extracted yet count too)
  const own = ((): SgrepHint | undefined => { const h = sgrepHintOf(c); return h && h.path !== cfg.semantic?.sgrepPath ? h : undefined; })();   // an sgrep path of its own, not the top-level one
  return {
    id: c.id, title: c.title ?? c.id, inScope: inScope.has(c.id),
    files: idx.reused + idx.reparsed, chunks: idx.chunks.length, index: { rebuilt: idx.reparsed > 0 || idx.removed > 0, reused: idx.reused, reparsed: idx.reparsed, removed: idx.removed },
    semantic: c.semantic !== false, status: d.status, ...(pool ? { pool } : {}), ...(d.degraded ? { degraded: d.degraded } : {}), folders, ...(notProbed ? { notProbed } : {}), ...(extractedText ? { extractedText } : {}), ...(otherTypes ? { otherTypes } : {}), ...(idx.skippedLinks ? { skippedLinks: idx.skippedLinks } : {}), ...(extraction ? { extraction } : {}), level: d.level, levelNote: d.levelNote, answerLeg: d.answerLeg, notConfigured: d.notConfigured, nextLevel: d.nextLevel, ...(neural.state !== 'none' ? { neural } : {}), ...(gr ? { graph: gr } : {}), ...(metadata ? { metadata } : {}), ...(pdfCopy ? { pdfCopy } : {}), ...(vision ? { vision } : {}),
    ...(own ? { sgrep: sgrepResolve(env, own) } : {}),
  };
}

function assemble(cfg: LibrarianConfig, corpora: DoctorCorpus[], o: DoctorOptions, probedRerank?: RerankReport): DoctorReport {
  const env = o.env ?? process.env;
  const inScope = new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id));
  const checkedIds = new Map(corpora.map((c) => [c.id, c]));
  const selected = o.corpus ? 'corpus' : o.all ? 'all' : 'scope';
  const libraries: DoctorLibrary[] = cfg.corpora.map((c) => {
    const done = checkedIds.get(c.id);
    if (done) return { id: c.id, title: c.title ?? c.id, inScope: done.inScope, checked: true, state: done.status === 'ok' ? 'ok' : done.status === 'off' ? 'off' : (done.degraded ?? 'error') };
    return { id: c.id, title: c.title ?? c.id, inScope: inScope.has(c.id), checked: false, state: 'not-checked', reason: selected === 'corpus' ? `only ${o.corpus} was asked for` : 'out of scope; use --all' };
  });
  const top: SgrepHint | undefined = cfg.semantic?.sgrepPath ? { path: cfg.semantic.sgrepPath, from: cfg.semantic.sgrepFrom === 'option' ? 'option' : 'config' } : undefined; const sg = sgrepResolve(env, top);
  const levelSummary = summarizeLevels(corpora);
  const rerank = probedRerank ?? (cfg.rerank ? rerankReport(cfg, cfg.corpora.filter((c) => checkedIds.has(c.id)), env, o.local) : undefined);
  return { sgrep: { binary: sg.binary, timeoutMs: sgrepTimeoutMs(env), ...(top ? { ...(sg.source ? { source: sg.source } : {}), ...(sg.configured ? { configured: sg.configured } : {}) } : {}) }, probe: PROBE_QUERY, corpora, libraries, ok: corpora.every((c) => c.status !== 'degraded'), selected, ...(levelSummary ? { levelSummary } : {}), ...(rerank ? { rerank } : {}), configRead: cfg.allowedCorpora ? [] : o.configRead ? o.configRead : configFiles(env, o.cwd ?? process.cwd()).filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) };
}

/** The report, synchronously: it never calls an embedding endpoint (an `embedding` block is read from its stored vectors only: state `ready`, not `ok`). `doctorReportAsync` also probes the endpoint. */
export function doctorReport(cfg0: LibrarianConfig, o: DoctorOptions = {}): DoctorReport {
  const cfg = restrictConfig(cfg0, o.allowedCorpora); const env = o.env ?? process.env; const store = storeRoot(cfg, env);
  const inScope = new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id));
  return assemble(cfg, doctorScope(cfg, o).map((c) => checkCorpus(cfg, c, store, env, inScope, o.local)), o);
}

/** `doctorReport` plus one real embedding call (the fixed probe question) per library whose neural leg is ready: the state becomes ok, timeout or error, and the level, status and exit code follow. Without an `embedding` block this is `doctorReport`. */
export async function doctorReportAsync(cfg0: LibrarianConfig, o: DoctorOptions & { fetchFn?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}): Promise<DoctorReport> {
  const cfg = restrictConfig(cfg0, o.allowedCorpora); const r = doctorReport(cfg, o);
  const neuralToo = r.corpora.some((c) => c.neural && (c.neural.state === 'ready' || c.neural.state === 'stale')); const visionToo = r.corpora.some((c) => c.vision?.state === 'configured');
  const rerankToo = r.rerank?.state === 'configured';
  if (!neuralToo && !visionToo && !rerankToo) return r;
  const env = o.env ?? process.env; const corpora: DoctorCorpus[] = [];
  // reranking: ONE tiny request for the install (two short passages and the probe question), only when a valid block is configured and not switched off
  const rerank = rerankToo ? await probeRerank(cfg, cfg.corpora.filter((c) => r.corpora.some((x) => x.id === c.id)), env, r.rerank!, PROBE_QUERY, { ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), ...(o.local ? { local: o.local } : {}) }) : r.rerank;
  const rerankLeg: 'on' | 'not-working' | undefined = rerank ? (rerank.state === 'ok' ? 'on' : 'not-working') : undefined;
  for (const dc0 of r.corpora) {
    const c = cfg.corpora.find((x) => x.id === dc0.id); let dc = dc0;
    // reading scanned pages: ask the endpoint for its model list (a GET: no page is sent)
    if (c && dc.vision?.state === 'configured') dc = { ...dc, vision: await probeVisionReport(cfg, c, dc.vision, { env, ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}) }) };
    if (c && rerankLeg) dc = { ...dc, nextLevel: derive(cfg, c, engineOf(cfg, c), dc.folders, dc.neural, env, dc.extractedText, rerankLeg, graphLegOf(dc.graph)).nextLevel };   // (the next-level sentence says whether reranking works)
    if (!c || !dc.neural || (dc.neural.state !== 'ready' && dc.neural.state !== 'stale')) { corpora.push(dc); continue; }
    const neural = await probeNeural(cfg, c, env, dc.neural, PROBE_QUERY, { ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), ...(o.sleep ? { sleep: o.sleep } : {}), ...(o.local ? { local: o.local } : {}) });
    const d = derive(cfg, c, engineOf(cfg, c), dc.folders, neural, env, dc.extractedText, rerankLeg, graphLegOf(dc.graph));
    const { degraded: _drop, ...rest } = dc; void _drop;
    corpora.push({ ...rest, status: d.status, ...(d.degraded ? { degraded: d.degraded } : {}), level: d.level, levelNote: d.levelNote, answerLeg: d.answerLeg, notConfigured: d.notConfigured, nextLevel: d.nextLevel, neural });
  }
  return assemble(cfg, corpora, o, rerank);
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

/** The lines about the neural leg of one library (only when an `embedding` block applies to it). */
function formatNeural(id: string, n: NeuralReport, sgrep: string | null): string[] {
  const instead = n.engine !== 'embedding' && sgrep ? 'sgrep answers instead' : 'results use word matching only';
  const detail = `${n.model ?? ''}${n.dim ? `, ${n.dim}-d ${n.quantize}` : ''}${n.host ? `, ${n.host}` : ''}`;
  const ms = n.probe ? `${String(n.probe.ms).padStart(6)} ms  ` : '';
  const head = (word: string): string => `  neural ${word.padEnd(7)} ${ms}`;
  const local = n.provider === 'local' ? formatLocal(n) : n.task ? [`    task types (provider "gemini"): passages ${n.task.document} with the document's title, questions ${n.task.query}`] : [];
  switch (n.state) {
    case 'off': return [`  neural embeddings off: ${n.reason ?? 'not used'}`];
    case 'invalid': return [`  neural invalid  the embedding settings cannot be used: ${n.reason}. ${instead.replace(/^./, (x) => x.toUpperCase())} meanwhile.`];
    case 'absent': return [`  neural absent   ${n.reason ?? 'no vectors'}: run nexus-librarian index ${id}. Until then ${instead}.`, ...local];
    case 'reindex': return [`  neural reindex  the stored vectors cannot be used (${n.reason}): ${n.fix ?? `run nexus-librarian index ${id} to rebuild them`}. Until then ${instead}.`, ...local];
    case 'timeout': case 'error': return [`${head(n.state)}${n.probe?.message ?? n.reason ?? 'the endpoint did not work'} (${detail}): ${instead}.`.trimEnd(), ...(n.fix ? [`  fix: ${n.fix}`] : []), ...local];
    case 'stale': return [`${head('stale')}${n.total - n.embedded} of ${n.total} passages have no vector yet and are found by words only (${detail}): run nexus-librarian index ${id}.`, ...local];
    default: return [`${head(n.state)}${n.embedded} of ${n.total} passages embedded (${detail})${n.probe ? '' : n.provider === 'local' ? '; the model was not loaded' : '; the endpoint was not probed'}${n.keySet === false ? '; the variable named in apiKeyEnv is not set' : ''}`, ...local];
  }
}

const mb = (b: number): string => `${Math.round(b / 104857.6) / 10} MB`;
const hash = (h: string | undefined): string => (h ? h.slice(0, 12) : 'not recorded');
/** The detail lines of the built-in embedder: the model folder and runtime found (and where it looked), what the vectors recorded against what is loaded, and what is resident. Passages never leave the process. */
function formatLocal(n: NeuralReport): string[] {
  const l = n.local; if (!l) return [];
  const out = [`  built-in embedder (in this process: passages stay inside it): ${l.threads} threads, batch ${l.batch}, up to ${l.maxTokens} tokens, ${l.pooling} pooling`];
  out.push(`    model folder ${l.modelDir}: ${l.modelFile} ${l.modelFileFound ? mb(l.modelBytes ?? 0) : 'NOT FOUND'}, tokenizer.json ${l.tokenizerFound ? 'found' : 'NOT FOUND'}`);
  out.push(l.runtime.found ? `    runtime onnxruntime-node ${l.runtime.version} at ${l.runtime.path} (${l.runtime.via})` : `    runtime NOT FOUND; looked in: ${l.runtime.looked.join('; ')}`);
  if (l.runtimeTelemetry) out.push(`    ${runtimeTelemetryLine(l.runtimeTelemetry)}`);
  if (l.recorded) out.push(`    vectors recorded: ${l.recorded.provider === 'local' ? `weights ${hash(l.recorded.modelSha256)}, tokenizer ${hash(l.recorded.tokenizerSha256)}, ${l.recorded.runtime ?? 'runtime not recorded'}` : `built through an embedding service (${l.recorded.endpointHost})`}${l.found ? `; loaded now: weights ${hash(l.found.modelSha256)}, tokenizer ${hash(l.found.tokenizerSha256)}` : '; the files were not hashed (doctor loads the model)'}`);
  if (l.loaded) out.push(`    loaded in ${l.loaded.loadMs} ms (hashing ${l.loaded.hashMs} ms), running in a ${l.loaded.thread === 'worker' ? 'worker thread' : 'the calling thread'}; resident memory of the process ${l.loaded.rssMb} MB`);
  else if (l.loading) out.push(`    the model is loading (${Math.round(l.loading.ms / 100) / 10} s so far)`);
  return out;
}

export function formatDoctor(r: DoctorReport): string {
  const lines = [`sgrep: ${r.sgrep.binary ?? 'not installed'}   (probe limit ${secs(r.sgrep.timeoutMs)}, probe question "${r.probe}")`];
  if (r.sgrep.configured) lines.push(formatSgrep({ binary: r.sgrep.binary, ...(r.sgrep.source ? { source: r.sgrep.source } : {}), configured: r.sgrep.configured }));
  lines.push(`config read: ${r.configRead.length ? r.configRead.join(', ') : 'none found (~/.cortex/corpora.json does not exist yet)'}`);
  if (!r.libraries.length) { lines.push(`No library is registered. ${NO_LIBRARY}`); return lines.join('\n'); }
  if (r.corpora.length) {
    const idW = Math.max(...r.corpora.map((c) => c.id.length)); const filesW = Math.max(...r.corpora.map((c) => String(c.files).length));
    for (const c of r.corpora) {
      if (c.sensitive) { lines.push('', `${c.id.padEnd(idW)}  sensitive`); continue; }
      const idx = c.index.rebuilt ? `rebuilt now (${c.index.reparsed} re-read, ${c.index.reused} reused, ${c.index.removed} gone)` : `reused (${c.index.reused} files unchanged)`;
      lines.push('', `${c.id.padEnd(idW)}  ${String(c.files).padStart(filesW)} files  index ${idx}`);
      if (c.sgrep) lines.push(`  ${formatSgrep(c.sgrep)}`);
      { const ot = formatOtherTypes(c.otherTypes); if (ot) lines.push(`  ${ot}`); }
      if (c.skippedLinks) lines.push(`  ${formatSkippedLinks(c.skippedLinks)}`);
      if (c.extraction) lines.push(...formatCoverage(c.extraction, '  '));
      if (c.metadata) lines.push(`  ${formatMetaReport(c.id, c.metadata).split('\n').join('\n  ')}`);
      if (c.pdfCopy) for (const l of formatPdfCopyReport(c.id, c.pdfCopy)) lines.push(`  ${l}`);
      if (c.vision) for (const l of formatVisionReport(c.id, c.vision)) lines.push(`  ${l}`);
      if (c.pool) lines.push(`  ${poolLine(c.pool)}`);
      if (!c.semantic) { lines.push(`  semantic search off for this library`); if (c.graph) lines.push(...formatGraphReport(c.id, c.graph, '  ')); lines.push(`  ${formatLevel({ level: c.level, note: c.levelNote })}`); lines.push(...formatLevelDetails(c, '  ')); continue; }
      const pathW = Math.max(...c.folders.map((f) => f.path.length));
      for (const f of c.folders) lines.push(`  semantic ${f.state.padEnd(7)} ${String(f.ms).padStart(6)} ms  ${String(f.hits).padStart(3)} hits  ${f.path.padEnd(pathW)}${f.kind ? '  (extracted-text copy)' : ''}`.trimEnd());
      for (const np of c.notProbed ?? []) lines.push(`  not probed: ${np.path}  (${np.reason})`);
      if (c.extractedText === 'unextracted') lines.push(`  no extracted text yet: run nexus-librarian index ${c.id} (until then semantic search has nothing to read in its document files)`);
      else if (c.extractedText === 'empty') lines.push('  no extracted text: its document files were read and hold no text (see the extraction lines above)');
      const n = c.neural; const nOn = isNeuralOn(n);
      if (n) lines.push(...formatNeural(c.id, n, r.sgrep.binary));
      // sgrep's own sentence: whenever it is the leg that answers (no embedding block, engine "both", or "auto" while the neural leg is not usable)
      const sgrepBad = worst(c.folders.map((f) => f.state));
      if (sgrepBad && (!nOn || n!.engine === 'both' || (n!.engine === 'auto' && !neuralUsable(n)))) lines.push(`  ${degradedSentence(sgrepBad, r.sgrep.timeoutMs)}`);
      if (c.graph) lines.push(...formatGraphReport(c.id, c.graph, '  '));
      lines.push(`  ${formatLevel({ level: c.level, note: c.levelNote })}`);
      lines.push(...formatLevelDetails(c, '  '));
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
  else if (bad.length) { const viaNeural = r.corpora.some((c) => c.status === 'degraded' && isNeuralOn(c.neural) && !neuralUsable(c.neural)); lines.push(`Semantic search is degraded for ${bad.length === checked.length ? (checked.length === 1 ? 'the 1 library' : `all ${checked.length} libraries`) : `${bad.length} of the ${checked.length} libraries`} checked (${names(bad)}): ${viaNeural ? 'see the neural lines above' : 'word matching only'} (exit code 1).${notChecked.length ? ` Not checked: ${names(notChecked)}.` : ''}`); }
  else if (!notChecked.length) lines.push(`Semantic search is working (or off by choice) for all ${total} registered ${total === 1 ? 'library' : 'libraries'} (${names(checked)}).`);
  else lines.push(`Semantic search is working (or off by choice) for ${checked.length} of ${total} registered ${total === 1 ? 'library' : 'libraries'} (${names(checked)}). Not checked: ${names(notChecked)} (${r.selected === 'corpus' ? 'only the named library was asked for' : 'out of scope here; run with --all to check them'}).`);
  lines.push(...formatRerank(r.rerank));
  lines.push(...formatLevelSummary(r.levelSummary));
  return lines.join('\n');
}
