// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `nexus-librarian status`: every registered library — id, root, is it searched from here, is it searched everywhere, files, passages, last indexed.
 *  Read-only and cheap: it reads each library's stored index header, never rebuilds an index and never runs sgrep. */
import fs from 'node:fs';
import { restrictConfig } from './allow.js';
import { loadConfig, sgrepHintOf, storeRoot, type LibrarianConfig } from './config.js';
import { engineOf } from './embed.js';
import { resolveScope } from './library.js';
import { formatLevel, levelOf, type NeuralLeg } from './level.js';
import { formatLevelDetails, formatLevelSummary, levelDetails, poolLine, poolReport, summarizeLevels, type AnswerLeg, type LevelSummary, type PoolReport } from './levelReport.js';
import { neuralReport, type NeuralReport } from './neural.js';
import { formatRerank, rerankReport, type RerankReport } from './rerank.js';
import { runtimeTelemetryLine } from './embed/runtimeTelemetry.js';
import { formatGraphReport, formatLeftoverGraph, graphReport, leftoverGraph } from './graphReport.js';
import type { GraphReport } from './graphTypes.js';
import { formatSgrep, sgrepResolve, type SgrepResolution } from './sgrep.js';
import { indexPath, readIndexFile } from './store.js';
import { LEGACY_SETUP_EXTENSIONS, scanDirectory } from './scan.js';
import { extractionCoverage, formatCoverage, type ExtractionCoverage } from './coverage.js';
import { formatOtherTypes } from './setup.js';
import { formatPdfCopyReport, pdfCopyReport, type PdfCopyReport } from './pdfCopyPhase.js';
import { formatUnread, metaUnread } from './metaPhase.js';
import { formatVisionReport, pageReadReport, type VisionReport } from './pageReadPhase.js';

export interface LibraryStatus {
  id: string; title: string; /** the folder it was made from (absent for a hand-written entry) */ root?: string; builtin?: true; /** only for an agent: a library marked sensitive; its folder, and everything that would name a path, is left out */ sensitive?: true;
  /** searched by a question asked from the working directory (no --corpus, no --all) */ inScope: boolean;
  /** searched from every directory: added with --everywhere, or a hand-written entry with no folder */ everywhere: boolean;
  /** files and passages in the stored index; null = not indexed yet (it is built on the first search) */ files: number | null; passages: number | null;
  /** ISO time the stored index was last rewritten; null = not indexed yet */ lastIndexed: string | null;
  /** files in its folder left out only because of their type (extension -> count); absent for the built-in docs and hand-written entries */ otherTypes?: Record<string, number>;
  /** only when the library holds document files (docx, xlsx, pdf, csv): per type how many were extracted, failed, protected, skipped or are still waiting for `index`, and the pages without a text layer */ extraction?: ExtractionCoverage;
  /** 1 = word matching, plus sgrep when it is installed; 2 = the neural embedding leg is ready too. Nothing is run to find out (`doctor` runs the probes); levelNote is the text of the `level:` line */ level: 1 | 2; levelNote: string;
  /** how answers are made for this library: extractive, or a model at a host (and whether that host is this machine or a private network); a sensitive library never gets a non-private endpoint */ answerLeg: AnswerLeg;
  /** what is not set up for this library (sgrep, an `embedding` block, an answer model), one short phrase each */ notConfigured: string[];
  /** one line on how to reach the next level */ nextLevel: string;
  /** only when an `embedding` block applies (or is switched off) */ neural?: NeuralReport;
  /** 0.13.1, only when a candidate depth is configured (`wordDepth`, `fusedDepth`, `embedding.depth`): the values in effect */ pool?: PoolReport;
  /** only when a `metadata` block applies and not zero: files a search finds whose metadata is not read yet (a search never reads it): run `nexus-librarian index <id>` */ metadataUnread?: number;
  /** only when a `pdfCopy` block applies: how many Word files have a PDF copy (nothing is run; `doctor` asks the converter for its version) */ pdfCopy?: PdfCopyReport;
  /** only when a `vision` block applies: reading scanned pages: off / on (not asked here) / refused / invalid, the host and whether it is private, the model, and the pages without a text layer, read, and that the next refresh would send (nothing is run; `doctor` asks the endpoint) */ vision?: VisionReport;
  /** only when NO `graph` block applies and a `graph.json` is on disk from an earlier configuration: its path (it is not used) */ graphLeftover?: string;
  /** only when a `graph` block applies: the entity graph (built / absent / stale / off / invalid, how many entities, relations and documents, when, whether a cap cut it; nothing is made here: `index` makes it) */ graph?: GraphReport;
  /** only when the library names an sgrep path (`semantic.sgrepPath`, or the `sgrepPath` option of `createLibrarian`): the binary in use, where it was found, and whether the path named was usable */ sgrep?: SgrepResolution;
}
export interface StatusReport { cwd: string; registered: number; searchedHere: number; libraries: LibraryStatus[]; /** the install as a whole (the lowest level, how answers are made, what is not configured, the next step); absent when no library is registered */ levelSummary?: LevelSummary; /** only when a top-level `rerank` block is configured: its settings, host and whether the host is private (nothing is probed here; `doctor` asks the endpoint) */ rerank?: RerankReport; }
export interface StatusOptions { env?: NodeJS.ProcessEnv; builtinDir?: string | null; /** report only the libraries with exactly these ids (allow.ts, the choke point); the others are not in the report, not counted and not named */ allowedCorpora?: readonly string[]; /** skip the two folder walks (file types left out, extraction coverage): `otherTypes` and `extraction` are then absent. Used by the programmatic `list()`; the default is the full report of `nexus-librarian status`. */ light?: boolean }

function indexInfo(file: string): { files: number; passages: number; lastIndexed: string } | null {
  try {
    const st = fs.statSync(file); const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { builtAt?: number; files?: Record<string, { chunks?: unknown[] }> };
    const entries = Object.values(j.files ?? {});
    return { files: entries.length, passages: entries.reduce((n, e) => n + (Array.isArray(e?.chunks) ? e.chunks.length : 0), 0), lastIndexed: new Date(typeof j.builtAt === 'number' ? j.builtAt : st.mtimeMs).toISOString() };
  } catch { return null; }
}

export function libraryStatus(cwd: string = process.cwd(), o: StatusOptions = {}, cfg?: LibrarianConfig): StatusReport {
  const env = o.env ?? process.env; const c = restrictConfig(cfg ?? loadConfig(env, cwd, o.builtinDir), o.allowedCorpora); const store = storeRoot(c, env);
  const here = new Set(resolveScope(c, cwd).corpora.map((x) => x.id));
  const rerank = c.rerank ? rerankReport(c, c.corpora, env) : undefined; const rerankLeg: 'on' | 'not-working' | undefined = rerank ? (rerank.state === 'configured' ? 'on' : 'not-working') : undefined;
  const libraries = c.corpora.map((x): LibraryStatus => {
    const idx = indexInfo(indexPath(store, x.id));
    let otherTypes: Record<string, number> | undefined; if (x.root && !x.builtin && !o.light) { try { const t = scanDirectory(x.root, { extensions: x.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: x.exclude ?? [], enforceCaps: true, ...(x.extract ? { extract: x.extract } : {}) }).otherTypes; if (Object.keys(t).length) otherTypes = t; } catch { /* folder gone */ } }
    let extraction: ExtractionCoverage | undefined; if (!o.light) { try { extraction = extractionCoverage(x, store); } catch { /* unreadable folder or index: no extraction lines */ } }
    // the neural leg is read from the stored vectors and the stored index only (nothing is run, nothing is sent); the passages come from the index file as it is
    const hasBlock = !!c.embedding || (typeof x.embedding === 'object' && x.embedding !== null);
    const neural: NeuralReport | undefined = hasBlock ? (() => { const n = neuralReport(c, x, store, env, Object.values(readIndexFile(indexPath(store, x.id))?.files ?? {}).flatMap((e) => e.chunks)); return n.state === 'none' ? undefined : n; })() : undefined;
    const on = !!neural && neural.state !== 'off';
    const hint = sgrepHintOf(x); const sg = sgrepResolve(env, hint);
    const lv = levelOf({ semanticOff: x.semantic === false, engine: engineOf(c, x), sgrep: sg.binary ? 'installed' : 'absent', ...(on ? { neural: { state: neural!.state as NeuralLeg, embedded: neural!.embedded, total: neural!.total } } : {}) });
    const graph = graphReport(c, x, store, env); const graphLeftover = graph ? undefined : leftoverGraph(c, x, store, env); const graphLeg: 'on' | 'not-working' | undefined = graph ? (graph.state === 'off' || graph.state === 'invalid' ? 'not-working' : 'on') : undefined;
    const detail = levelDetails(c, x, { id: x.id, level: lv, semanticOff: x.semantic === false, engine: engineOf(c, x), sgrep: sg.binary ? 'installed' : 'absent', hasEmbeddingBlock: hasBlock, ...(rerankLeg ? { rerank: rerankLeg } : {}), ...(graphLeg ? { graph: graphLeg } : {}), ...(neural ? { neural: { ...(neural.provider === 'local' ? { local: true as const } : {}), state: neural.state as NeuralLeg | 'off', ...(neural.reason ? { reason: neural.reason } : {}), ...(neural.fix ? { fix: neural.fix } : {}) } } : {}) }, env);
    const pdfCopy = o.light ? undefined : pdfCopyReport(c, x, store, env, false);
    const metadataUnread = o.light ? 0 : metaUnread(c, x, store);
    const pool = poolReport(c, x, env);
    const vision = pageReadReport(c, x, store, env, false, !o.light);   // (light: the state of the block only; the page counts need the stored index)
    return { id: x.id, title: x.title ?? x.id, ...(x.root ? { root: x.root } : {}), ...(x.builtin ? { builtin: true as const } : {}), inScope: here.has(x.id), everywhere: !x.builtin && (x.everywhere === true || !x.root), files: idx?.files ?? null, passages: idx?.passages ?? null, lastIndexed: idx?.lastIndexed ?? null, ...(otherTypes ? { otherTypes } : {}), ...(extraction ? { extraction } : {}), ...(pdfCopy ? { pdfCopy } : {}), ...(metadataUnread ? { metadataUnread } : {}), ...(vision ? { vision } : {}), level: lv.level, levelNote: lv.note, answerLeg: detail.answerLeg, notConfigured: detail.notConfigured, nextLevel: detail.nextLevel, ...(neural ? { neural } : {}), ...(pool ? { pool } : {}), ...(graph ? { graph } : {}), ...(graphLeftover ? { graphLeftover } : {}), ...(hint ? { sgrep: sg } : {}) };
  });
  const levelSummary = summarizeLevels(libraries);
  return { cwd, registered: libraries.length, searchedHere: libraries.filter((l) => l.inScope).length, libraries, ...(levelSummary ? { levelSummary } : {}), ...(rerank ? { rerank } : {}) };
}

export function formatStatus(r: StatusReport): string {
  if (!r.libraries.length) return 'No library is registered. Add a folder of documents: nexus-librarian add <folder>';
  const n = r.registered; const idW = Math.max(...r.libraries.map((l) => l.id.length));
  const lines = [`${n} ${n === 1 ? 'library' : 'libraries'} registered; a question from ${r.cwd} searches ${r.searchedHere} of them.`];
  for (const l of r.libraries) {
    if (l.sensitive) { lines.push(`  ${l.id.padEnd(idW)}  sensitive  in scope here: ${l.inScope ? 'yes' : 'no '}`); continue; }
    const where = l.builtin ? 'built-in docs' : l.root ? `root ${l.root}` : 'hand-written entry (no root)';
    const idx = l.files === null ? 'not indexed yet (built on the first search)' : `${l.files} files, ${l.passages} passages, indexed ${l.lastIndexed}`;
    const ot = formatOtherTypes(l.otherTypes);
    lines.push(`  ${l.id.padEnd(idW)}  in scope here: ${l.inScope ? 'yes' : 'no '}  everywhere: ${l.builtin ? 'no ' : l.everywhere ? 'yes' : 'no '}  ${idx}  (${where})`);
    if (l.extraction) lines.push(...formatCoverage(l.extraction, '    '));
    if (l.metadataUnread) lines.push(`    ${formatUnread(l.id, l.metadataUnread)}`);
    if (l.pdfCopy) for (const t of formatPdfCopyReport(l.id, l.pdfCopy, { converter: false })) lines.push(`    ${t}`);
    if (l.vision) for (const t of formatVisionReport(l.id, l.vision)) lines.push(`    ${t}`);
    if (ot) lines.push(`    ${ot}`);
    if (l.neural) {
      const n = l.neural; const withReason = n.state === 'off' || n.state === 'invalid' || n.state === 'absent' || n.state === 'reindex' || (n.provider === 'local' && n.state === 'error');
      lines.push(`    neural embeddings ${n.state}${withReason ? `: ${n.reason ?? ''}` : `: ${n.embedded} of ${n.total} passages (${n.model}${n.dim ? `, ${n.dim}-d ${n.quantize}` : ''}, ${n.host}); ${n.provider === 'local' ? 'the model is not loaded here' : 'the endpoint is not probed here'} (nexus-librarian doctor)`}`);
      if (n.provider === 'local' && n.fix && n.state !== 'ready') lines.push(`      fix: ${n.fix}`);
      if (n.local?.runtimeTelemetry) lines.push(`      ${runtimeTelemetryLine(n.local.runtimeTelemetry)}`);
    }
    if (l.pool) lines.push(`    ${poolLine(l.pool)}`);
    if (l.graph) lines.push(...formatGraphReport(l.id, l.graph, '    '));
    if (l.graphLeftover) lines.push(`    ${formatLeftoverGraph(l.graphLeftover)}`);
    lines.push(`    ${formatLevel({ level: l.level, note: l.levelNote })}`);
    lines.push(...formatLevelDetails({ answerLeg: l.answerLeg, notConfigured: l.notConfigured, nextLevel: l.nextLevel }, '    '));
    if (l.sgrep) lines.push(`    ${formatSgrep(l.sgrep)}`);
  }
  const out = r.libraries.filter((l) => !l.inScope && !l.builtin).map((l) => l.id);
  lines.push(...formatRerank(r.rerank));
  lines.push(...formatLevelSummary(r.levelSummary));
  if (out.length) lines.push(`Not searched from here: ${out.join(', ')}. Include them with --all, name one with --corpus <id>, or make one searched from every directory: nexus-librarian scope <id> --everywhere.`);
  return lines.join('\n');
}
