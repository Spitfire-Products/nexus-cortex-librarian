#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** nexus-librarian list | index [corpus] [--force] | search <q> | ask <q> | eval <cases.tsv> [-k N] | doctor | documents [id]  (--corpus ID, --all, --json)
 *  index <library> --count-pages: how many scanned pages (PDF pages with no text layer) a run would send to the vision endpoint; sends nothing, writes nothing (README: "Reading scanned pages (optional)")
 *  doctor: is the semantic leg answering? Indexes each corpus in scope, runs one probe search per folder; exit 0 = ok or off by choice, 1 = a leg is degraded (word matching only)
 *  status [--json]: every registered library (root, in scope here, everywhere, files, last indexed)
 *  set up:  add <dir> [--id x] [--title t] [--ext .md,.txt] [--exclude a,b] [--project] [--everywhere] [--dry-run] [--force] [--json] | remove <id> [--delete-index] | refresh [id] [--force] | scope | scope <id> --everywhere|--local
 *  serve [--port N] [--host A] [--cors-origin O] [--log-queries] | key add <library...> | key list | key revoke <id>: the HTTP server and its API keys (src/http/, nexus-librarian serve --help)
 *  exit codes: 0 ok · 1 unexpected error · 2 usage · 3 refused or failed precondition (nothing configured, bad path, over the size cap, corrupt registry, read-only) */
import fs from 'node:fs';
import { excludeProblem, unknownLine } from './exclude.js';
import { evaluateAsync, loadCases, missedLegsNote } from './eval.js';
import { DOCUMENTS_HELP, embeddingHelp, graphHelp, HELP, metadataHelp, NO_LIBRARY, visionHelp } from './help.js';
import { poolFor, refineBy, type DedupeMode } from './perDocument.js';
import { oneHitPerDocument } from './copies.js';
import { answerReads } from './answer.js';
import { VERSION } from './version.js';
import { describePlan, answerForReader, openLibrary, openToReader, planJson } from './library.js';
import { composed, formatPolicyInForce, forReader, guardDocuments, guardPrinted, guarding, hiddenLibraries, noticeOf, policyInForce, redactStrings, withheldSentence, withoutFolders, type Reader } from './redaction.js';
import { buildIndex, formatSkippedLinks } from './store.js';
import { LibraryBusyError, withLibraryLock } from './lock.js';
import { extractCorpus, formatExtractSummary } from './extractPhase.js';
import { doctorExitCode, doctorReportAsync, formatDoctor } from './doctor.js';
import { embedIndex, fallbackLabel, neuralHealth, neuralNote, rateLimitLine, resetNeuralHealth } from './neural.js';
import { engineOf, resolveEmbedding } from './embed.js';
import { verifyAdopt } from './embed/adopt.js';
import { closeLocalEmbedders, coldWaitFromEnv, DEFAULT_LOAD_TIMEOUT_MS } from './embed/localEmbedder.js';
import { formatGraphSummary, graphCorpus } from './graphBuild.js';
import { hasGraphBlock, resolveGraph } from './graphConfig.js';
import { graphActive } from './graphQuery.js';
import { formatEntityResult, formatGraphView, formatRelatedResult } from './graphReport.js';
import { loadConfig, sgrepHintOf, storeRoot } from './config.js';
import { addCorpus, describeScope, formatRefresh, formatScope, formatScopeChange, formatSetupSummary, refreshCorpus, removeCorpus, scopeNote, setCorpusScope, SetupError } from './setup.js';
import { formatStatus, libraryStatus } from './status.js';
import { documentsCsv, formatDocuments, listDocuments, metaFieldsOf } from './documents.js';
import { parseMetaFlags, validateMetaFilter } from './metaFilter.js';
import { formatMetaSummary, metaCorpus } from './metaPhase.js';
import { formatPdfCopySummary, pdfCopyCorpus } from './pdfCopyPhase.js';
import { formatPageReadPlan, formatPageReadSummary, pageReadCorpus, pageReadPlan } from './pageReadPhase.js';
import type { MetaFilter } from './metaTypes.js';

const args = process.argv.slice(2); const cmd = args[0];
if (cmd === '--version' || cmd === '-v' || cmd === 'version') { console.log(VERSION); process.exit(0); }
if (cmd === 'documents' && (args.includes('--help') || args.includes('-h'))) { console.log(DOCUMENTS_HELP); process.exit(0); }
// `serve` (the HTTP server) and `key` (its API keys): loaded only when one of them is run, so every other command starts exactly as before; `serve` stays running until it is stopped (README: "Serve it over HTTP")
if (cmd === 'serve' || cmd === 'key') { const { runHttpCommand } = await import('./http/command.js'); process.exit(await runHttpCommand(args)); }
if (cmd === undefined || args.includes('--help') || args.includes('-h') || cmd === 'help') { const hc = loadConfig(); console.log(HELP + embeddingHelp(hc) + metadataHelp(hc) + visionHelp(hc) + graphHelp(hc)); process.exit(0); }
const flag = (n: string): string | undefined => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const has = (n: string): boolean => args.includes(n);
const VALUE_FLAGS = ['--corpus', '-k', '--per-file', '--per-document', '--dedupe', '--id', '--title', '--ext', '--exclude', '--exclude-from', '--meta', '--sort', '--reader'];
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('-') && !VALUE_FLAGS.includes(all[i - 1] ?? ''));
// One command, then this process ends: there is no next question to find a model ready, so a question, `doctor` and `index` WAIT for a built-in model to load (LIBRARIAN_LOAD_WAIT_SEC, default 60 s). `serve` left above and keeps the short wait.
const local = { coldWaitMs: coldWaitFromEnv() };
// Who reads this output (README: "Secrets, personal and sensitive information"): a PERSON, unless something says it is an agent. A pipe, a script or cron says nothing of the kind. The harness stamps every process an agent's tool
// starts (CORTEX_TOOL_PARENT_DEPTH, any value): that wins over everything, so an agent cannot switch its own masking off. Else `--reader agent|person`, else NEXUS_LIBRARIAN_READER.
// (`--reader agent` and `--reader=agent`; any other spelling or value is refused, never ignored: a caller that asked to be treated as an agent must not get a person's view)
const readerOptions = args.flatMap((a, i) => (/^-{1,2}reader/i.test(a) ? [a === '--reader' ? (args[i + 1] ?? '') : a.startsWith('--reader=') ? a.slice('--reader='.length) : null] : []));
const readerEnv = process.env['NEXUS_LIBRARIAN_READER']?.trim() || undefined;
if (readerOptions.some((v) => v === null || !['agent', 'person'].includes(v.toLowerCase()))) { console.error('nexus-librarian: --reader must be agent or person (--reader agent, or --reader=agent)'); process.exit(2); }
if (readerEnv !== undefined && !['agent', 'person'].includes(readerEnv.toLowerCase())) { console.error('nexus-librarian: NEXUS_LIBRARIAN_READER must be agent or person'); process.exit(2); }
const readerOption = readerOptions.some((v) => v!.toLowerCase() === 'agent') ? 'agent' : readerOptions[0] ?? undefined;
const byHarness = !!process.env['CORTEX_TOOL_PARENT_DEPTH'];
const reader: Reader = { point: byHarness || (readerOption ?? readerEnv)?.toLowerCase() === 'agent' ? 'agent' : 'terminal' };
const shield = guarding();
/** A printed text: paths and headers are checked line by line. `parts` = what was composed from text that passed the guard with its context (citations, headings, passage lines): not read a second time. */
const safeText = (text: string, parts: readonly string[] = []): string => guardPrinted(shield, reader, text, parts);
/** The citation line of each passage, composed from the guarded heading and the path checked on its own, and the line of its text. */
const printedHits = <H extends { n: number; rel: string; heading: string; start: number; end: number; text: string; cite?: string; open?: { hint: string } }>(hits: readonly H[]): { cites: string[]; lines: string[]; parts: string[] } => {
  const cites = hits.map((h) => composed(shield, reader, h.cite ?? `${forReader(shield, reader, h.rel) ?? '[WITHHELD]'}${h.heading ? ' › ' + h.heading : ''}:${h.start}-${h.end}`));
  const lines = hits.map((h) => h.text.replace(/\s+/g, ' ').slice(0, 200));
  for (const h of hits) { if (h.cite) composed(shield, reader, h.cite); if (h.open) composed(shield, reader, h.open.hint); }
  return { cites, lines, parts: [...cites, ...lines] };
};
/** What the checks of the printed text themselves masked (the passages say their own): one sentence on stderr. */
const sayShield = (): void => { const n = noticeOf(shield); if (n) console.error(n.sentence); };
const lib = openLibrary(undefined, undefined, { local }); const k = Number(flag('-k') ?? 6); const perFile = flag('--per-file') ? Number(flag('--per-file')) : undefined;
// `documents <id>`: the library may be given as the first word after the verb (the same as --corpus <id>); both, or two words, is a mistake
if (cmd === 'documents' && (positional.length > 1 || (flag('--corpus') !== undefined && positional[0] !== undefined && positional[0] !== flag('--corpus')))) { console.error('nexus-librarian: documents takes ONE library: documents <id>, or documents --corpus <id> (nexus-librarian documents --help)'); process.exit(2); }
const corpus = flag('--corpus') ?? (cmd === 'documents' ? positional[0] : undefined);
// search / ask --per-document <n> [--dedupe none|document|stem]: up to n passages of each document (twin copies of one document, with stem, count once)
const perDocument = flag('--per-document') !== undefined ? Number(flag('--per-document')) : undefined; const dedupe = (flag('--dedupe') ?? 'none') as DedupeMode;
if ((perDocument !== undefined && (!Number.isInteger(perDocument) || perDocument < 1)) || !['none', 'document', 'stem'].includes(dedupe)) { console.error('nexus-librarian: --per-document needs a whole number of at least 1, and --dedupe is none, document or stem'); process.exit(2); }
/** search / ask `--exclude <path>` (repeatable) and `--exclude-from <file>` (one path per line, trimmed; blank lines and lines starting with '#' skipped): the documents left out of this one call. A spelling this would not read is refused, never ignored. */
const excluded = (): string[] => {
  const stop = (message: string, code = 2): never => { console.error(`nexus-librarian: ${message}`); return process.exit(code); };
  const names: string[] = [];
  args.forEach((a, i) => {
    if (a.startsWith('--exclude=') || a.startsWith('--exclude-from=')) stop(`write ${a.slice(0, a.indexOf('='))} and its value as two words`);
    if (a !== '--exclude' && a !== '--exclude-from') return;
    const v = args[i + 1]; if (v === undefined || v === '' || v.startsWith('--')) stop(`${a} needs a value`);
    if (a === '--exclude') { names.push(v!); return; }
    let text = ''; try { text = fs.readFileSync(v!, 'utf8'); } catch { stop(`--exclude-from: cannot read ${v}`, 3); }
    names.push(...text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#')));
  });
  const why = excludeProblem(names); if (why) stop(why);
  return names;
};
const all = has('--all'); const metaFlags = args.flatMap((a, i) => (a === '--meta' && args[i + 1] !== undefined ? [args[i + 1]!] : []));
/** `--meta key=value` as a checked filter for the libraries a command reads; a mistake ends the command with exit code 2. */
const metaFilter = (ids: readonly string[]): MetaFilter | undefined => {
  if (!metaFlags.length) return undefined;
  try { const f = metaFieldsOf(lib.cfg, lib.cfg.corpora.filter((c) => ids.includes(c.id))); return validateMetaFilter(parseMetaFlags(metaFlags), f.names, '--meta', f.dates); }
  catch (e) { console.error(`nexus-librarian: ${(e as Error).message}${/unknown metadata field/.test((e as Error).message) ? ' (--meta needs a "metadata" block in the configuration of the library it searches)' : ''}`); return process.exit(2); }
};
/** The end of every command: release the built-in embedder if one was started (its worker thread and the model), let stdout and stderr drain, then leave with the exit code. Nothing is waited for beyond that, so a run never hangs at its end (0.11.1). */
async function finish(): Promise<never> {
  // a model that is still being created (a question gave up waiting for it at its load limit) cannot be cut off safely, so the run waits for it, at most DEFAULT_LOAD_TIMEOUT_MS: the answer is already printed
  try { await closeLocalEmbedders({ loadWaitMs: DEFAULT_LOAD_TIMEOUT_MS }); } catch { /* nothing left to release */ }
  await Promise.all([process.stdout, process.stderr].map((st) => new Promise<void>((resolve) => { try { st.write('', () => resolve()); } catch { resolve(); } })));
  return process.exit(process.exitCode ?? 0);
}
const usage = (): never => { console.error('(nexus-librarian --help shows every command with an example)\nusage: nexus-librarian list | index [corpus] [--force] [--count-pages] | search <query> | ask <query> | eval <cases.tsv> [-k N] [--corpus ID] [--all] [--json]\n       nexus-librarian documents [<id>] [--meta key=value] [--sort field] [--json | --csv]   (one row per document of a library)\n       nexus-librarian doctor [--corpus ID] [--all] [--json]   (is semantic search answering? exit 0 = ok or off by choice, 1 = degraded: word matching only)\n       nexus-librarian add <dir> [--id x] [--title t] [--ext .md,.txt] [--exclude a,b] [--project] [--everywhere] [--dry-run] [--force] [--json] | remove <id> [--delete-index] | refresh [id] [--force] | scope | scope <id> --everywhere|--local\n       nexus-librarian status [--json]   (every registered library: root, in scope here, everywhere, files, last indexed)'); return process.exit(2); };

// A library marked `sensitive` is, for an agent, its id and the word: `list`, `status`, `scope` and `doctor` do not tell where it lies (a person sees the paths as before)
const hidden = hiddenLibraries(lib.cfg, reader);
const named = <T extends { id: string }>(x: T, keep: ReadonlyArray<keyof T>): T => (hidden.has(x.id) ? { ...Object.fromEntries(keep.map((k) => [k, x[k]])), sensitive: true } as unknown as T : x);

/** The set-up commands: they work with nothing configured yet (that is what they are for). */
async function setupCommand(): Promise<boolean> {
  const json = has('--json');
  const say = (human: string, data: unknown): void => console.log(withoutFolders(json ? JSON.stringify(data, null, 2) : human, lib.cfg, hidden));
  try {
    switch (cmd) {
      case 'add': {
        const dir = positional[0]; if (!dir) usage();
        const s = await addCorpus({ path: dir!, ...(flag('--id') ? { id: flag('--id')! } : {}), ...(flag('--title') ? { title: flag('--title')! } : {}), ...(flag('--ext') ? { extensions: flag('--ext')! } : {}), ...(flag('--exclude') ? { exclude: flag('--exclude')! } : {}), ...(has('--project') ? { scope: 'project' as const } : {}), ...(has('--everywhere') ? { everywhere: true } : {}), ...(has('--dry-run') ? { dryRun: true } : {}), ...(has('--force') ? { force: true } : {}) });
        say(formatSetupSummary(s), { ...s, scopeNote: scopeNote(s).map((l) => l.trim()) }); if (s.overCap || (s.dryRun && s.files === 0 && !has('--force'))) process.exitCode = 3; return true;
      }
      case 'remove': { const id = positional[0]; if (!id) usage(); const r = await removeCorpus(id!, has('--delete-index') ? { deleteIndex: true } : {}); say(`Removed corpus "${r.id}" from ${r.removedFrom.join(', ')}${r.indexDeleted ? '; its index was deleted' : ''}. Your documents were not touched.`, r); return true; }
      case 'refresh': {
        if (has('--count-pages')) { const cfg = loadConfig(); const ts = cfg.corpora.filter((x) => !positional[0] || x.id === positional[0]); if (positional[0] && !ts.length) { console.error(`No library "${positional[0]}". Known: ${cfg.corpora.map((x) => x.id).join(', ')}.`); process.exit(3); } const ps = []; for (const c of ts) ps.push(await pageReadPlan(c, cfg, storeRoot(cfg))); say(ps.map(formatPageReadPlan).join('\n') || 'No library.', ps); if (ps.some((p) => p.state === 'none' || p.state === 'invalid' || p.state === 'refused')) process.exitCode = 3; return true; }
        const r = await refreshCorpus(positional[0], { ...(has('--force') ? { force: true } : {}), onLockWait: (h, sec) => { if (!json) console.error(`nexus-librarian: another process is indexing this library (pid ${h?.pid ?? 'unknown'}, started ${h?.started ?? 'unknown'}); waiting up to ${sec} s for it (LIBRARIAN_LOCK_WAIT_SEC)`); }, onPdfCopyProgress: (p) => { if (!json && p.status !== 'unchanged') console.error(`  [pdf ${p.done}/${p.total}] ${p.rel}: ${p.status}${p.reason ? ' (' + p.reason + ')' : ''}`); }, onPageReadProgress: (p) => { if (!json) console.error(`  [page ${p.done}/${p.total}] ${p.rel} p.${p.page}: ${p.status}${p.reason ? ' (' + p.reason + ')' : ''} (${p.ms} ms)`); } }); say(r.map(formatRefresh).join('\n') || 'Nothing to refresh.', r); if (r.some((x) => x.error || x.pageRead?.state === 'refused' || x.pageRead?.state === 'invalid')) process.exitCode = 3; return true; }
      case 'scope': {
        const id = positional[0];
        if (id) {   // scope <id> --everywhere | --local: change where an existing library is searched from
          if (has('--everywhere') === has('--local')) { console.error('usage: nexus-librarian scope <id> --everywhere | --local   (--everywhere: searched from every directory; --local: only from inside its own folder)'); process.exit(2); }
          const r = await setCorpusScope(id, has('--everywhere')); say(formatScopeChange(r), r); return true;
        }
        const all0 = describeScope(); const d = { ...all0, corpora: all0.corpora.map((c) => named(c, ['id', 'title', 'inScope'])) }; say(formatScope(d), d); return true;
      }
      case 'status': { const found = libraryStatus(); const r = { ...found, libraries: found.libraries.map((l) => named(l, ['id', 'title', 'inScope', 'everywhere', 'files', 'passages', 'lastIndexed'])) }; const redaction = policyInForce(); say(`${formatStatus(r)}\n${formatPolicyInForce(redaction)}`, { ...r, redaction }); return true; }
      default: return false;
    }
  } catch (e) {
    if (e instanceof SetupError) { console.error(json ? JSON.stringify({ error: e.code, message: e.message }) : e.message); process.exit(3); }
    throw e;
  }
}
if (await setupCommand()) await finish();

const graphBlock = hasGraphBlock(lib.cfg); const graphOn = graphActive(lib.cfg);   // `entity` and `related` exist only when a `graph` block is configured
if (![...['list', 'index', 'search', 'ask', 'eval', 'doctor', 'documents'], ...(graphBlock ? ['entity', 'related'] : [])].includes(cmd ?? '')) { console.error(`nexus-librarian: unknown command "${cmd}".\n\n${HELP}`); process.exit(2); }
if (!lib.cfg.corpora.length && cmd !== 'doctor') { console.error(`${NO_LIBRARY}\n(The built-in cortex-docs library is missing or switched off with "builtin": false. Config files read: ~/.cortex/corpora.json, ./.cortex/corpora.json, $LIBRARIAN_CONFIG.)`); process.exit(3); }
const unknownCorpus = (): void => { if (corpus && !lib.cfg.corpora.some((c) => c.id === corpus)) { console.error(`No library "${corpus}". Known: ${lib.cfg.corpora.map((c) => c.id).join(', ')}.`); process.exit(3); } };
try {
switch (cmd) {
  case 'list': console.log(withoutFolders(JSON.stringify(lib.list().map((c) => named(c, ['id', 'title', 'inScope', 'everywhere'])), null, 2), lib.cfg, hidden)); break;
  case 'index': if (positional[0] && !lib.cfg.corpora.some((c) => c.id === positional[0])) { console.error(`No library "${positional[0]}". Known: ${lib.cfg.corpora.map((c) => c.id).join(', ')}. Nothing was indexed.`); process.exit(3); }   // (0.13.1; before: nothing printed, exit code 0)
  for (const c of lib.cfg.corpora.filter((x) => !positional[0] || x.id === positional[0])) {
    // `index <library> --verify-adopt`: keep an index built through an embedding service when the built-in embedder reproduces its rows (a sample is re-embedded and compared byte for byte; only vectors.meta.json is rewritten, or nothing is). Only when asked for.
    if (has('--verify-adopt')) {
      if (!positional[0]) { console.error('nexus-librarian: --verify-adopt needs a library: nexus-librarian index <library> --verify-adopt'); process.exitCode = 3; break; }
      try { await withLibraryLock(storeRoot(lib.cfg), c.id, async () => { const a = await verifyAdopt(c, lib.cfg, storeRoot(lib.cfg), process.env, { local }); for (const l of a.lines) console.log(l); if (a.exitCode) process.exitCode = Math.max(Number(process.exitCode ?? 0), a.exitCode); }, { onWait: (h, sec) => console.error(`nexus-librarian: library "${c.id}" is being indexed by pid ${h?.pid ?? 'unknown'} (started ${h?.started ?? 'unknown'}); waiting up to ${sec} s for it (LIBRARIAN_LOCK_WAIT_SEC)`) }); }
      catch (err) { if (err instanceof LibraryBusyError) { console.error(`nexus-librarian: ${err.message}`); process.exitCode = 3; } else throw err; }
      continue;
    }
    // `index <library> --count-pages`: how many scanned pages a run would send; nothing is sent and nothing is written
    if (has('--count-pages')) { const p = await pageReadPlan(c, lib.cfg, storeRoot(lib.cfg)); console.log(formatPageReadPlan(p)); if (p.state === 'none' || p.state === 'invalid' || p.state === 'refused') process.exitCode = 3; continue; }
    // one process indexes a library at a time (the index lock, lock.ts): a second `index` of the same library waits (LIBRARIAN_LOCK_WAIT_SEC, default 120 s) and then finds everything done; still busy when the wait ends = exit code 3, nothing changed
    try { await withLibraryLock(storeRoot(lib.cfg), c.id, async () => {
    // the extraction phase: Word / Excel / PDF / CSV files are read HERE (with progress on stderr), never during a search; text files are read by the index build as before
    const x = await extractCorpus(c, storeRoot(lib.cfg), { ...(has('--force') ? { force: true } : {}), onProgress: (p) => { if (p.total <= 200 || p.done % 10 === 0 || (p.status !== 'ok' && p.status !== 'partial') || p.done === p.total) console.error(`  [${p.done}/${p.total}] ${p.rel}  ${p.status}${p.cached ? ' (unchanged or cached)' : ` (${p.ms} ms)`}`); } });
    if (x.total) console.log(formatExtractSummary(x));
    const r = buildIndex(c, storeRoot(lib.cfg)); console.log(`${c.id}: ${r.chunks.length} chunks (${r.reparsed} files parsed, ${r.reused} reused, ${r.removed} removed)`); if (r.skippedLinks) console.log(`${c.id}: ${formatSkippedLinks(r.skippedLinks)}`);
    // the metadata step (only for a library with a `metadata` block): headers, first pages and sidecar files are read HERE, never by a search; one summary line
    const mx = await metaCorpus(c, lib.cfg, storeRoot(lib.cfg), has('--force') ? { force: true } : {}); if (mx) console.log(formatMetaSummary(mx));
    // the PDF-copy step (only for a library with a `pdfCopy` block): Word files are rendered to PDF HERE (one at a time, with progress on stderr), their passages get the page of the copy; one summary line
    const px = await pdfCopyCorpus(c, lib.cfg, storeRoot(lib.cfg), { ...(has('--force') ? { force: true } : {}), onProgress: (p) => { if (p.status !== 'unchanged') console.error(`  [pdf ${p.done}/${p.total}] ${p.rel}: ${p.status}${p.reason ? ' (' + p.reason + ')' : ''}${p.ms ? ` (${p.ms} ms)` : ''}`); } }); if (px) console.log(formatPdfCopySummary(px));
    // the page-reading step (only for a library with an enabled `vision` block): scanned pages are read HERE (one request per page, progress on stderr), never by a search; one summary line
    const rx = await pageReadCorpus(c, lib.cfg, storeRoot(lib.cfg), { ...(has('--force') ? { force: true } : {}), onProgress: (p) => console.error(`  [page ${p.done}/${p.total}] ${p.rel} p.${p.page}: ${p.status}${p.reason ? ' (' + p.reason + ')' : ''} (${p.ms} ms)`) }); if (rx) { console.log(formatPageReadSummary(rx)); if (rx.state !== 'on') process.exitCode = Math.max(Number(process.exitCode ?? 0), 3); }
    // the entity graph (only for a library with a `graph` block that is not switched off): the rules read the passages of changed documents HERE, never a search; no model, no network; one summary line
    const gx = await graphCorpus(c, lib.cfg, storeRoot(lib.cfg), process.env, has('--force') ? { force: true } : {}); if (gx) { console.log(formatGraphSummary(c.id, gx)); if (gx.state === 'invalid' || gx.state === 'failed') process.exitCode = Math.max(Number(process.exitCode ?? 0), 3); }
    // the neural embeddings (only when an `embedding` block applies to this library; nothing is printed and nothing is sent otherwise)
    const e = await embedIndex(c, lib.cfg, storeRoot(lib.cfg), process.env, { local, ...(has('--yes') ? { yes: true } : {}), ...(has('--dry-run') ? { dryRun: true } : {}), ...(has('--force') ? { force: true } : {}), onProgress: (p) => console.error(`  embedding [${p.done}/${p.total}] passages (${p.ms} ms)`), onWait: (w) => console.error(rateLimitLine(w)) });
    for (const l of e.lines) console.log(l);
    if (e.exitCode) process.exitCode = Math.max(Number(process.exitCode ?? 0), e.exitCode);
    }, { onWait: (h, sec) => console.error(`nexus-librarian: library "${c.id}" is being indexed by pid ${h?.pid ?? 'unknown'} (started ${h?.started ?? 'unknown'}); waiting up to ${sec} s for it (LIBRARIAN_LOCK_WAIT_SEC)`) }); }
    catch (err) { if (err instanceof LibraryBusyError) { console.error(`nexus-librarian: ${err.message}`); process.exitCode = 3; } else throw err; }
  } break;
  case 'search': { const q = positional.join(' '); if (!q) usage(); unknownCorpus(); const plan = lib.plan({ ...(corpus ? { corpus } : {}), ...(all ? { all } : {}) }); const meta = metaFilter(plan.searched.map((e) => e.id)); const refine = refineBy(dedupe, perDocument); const excluding = lib.exclusion(excluded(), { ...(corpus ? { corpus } : {}), ...(all ? { all } : {}), reader }); const found = await lib.searchAsync(q, { excluding, ...(corpus ? { corpus } : {}), k, ...(perFile ? { perFile } : {}), ...(all ? { all } : {}), ...(meta ? { meta } : {}), ...(refine ? { pool: poolFor(k, perDocument), refine } : {}), reader }); const hits = found.hits; let better = lib.better(q, hits, plan, excluding); if (better && !openToReader(lib.cfg, [better.corpus], reader).length) better = null; const pend = lib.pending(plan, excluding); const open = openToReader(lib.cfg, plan.searched.map((e) => e.id), reader); const gv = graphOn ? lib.graph(hits, { ...plan, searched: plan.searched.filter((e) => open.includes(e.id)) }, { g: shield, reader }, excluding) : null;
    // --json: ONE object (0.1.2; 0.1.0/0.1.1 printed a bare array of hits): the passages plus which libraries were and were not read, the same keys `ask --json` and the corpus_search tool carry
    // (the list a person or a program reads: a text file and its PDF copy once; --all-copies lists both)
    const shown = has('--all-copies') ? hits : oneHitPerDocument(hits, lib.cfg);
    const printed = printedHits(shown); console.log(has('--json') ? JSON.stringify(redactStrings({ hits: refine ? shown.map((h) => ({ ...h, docKey: h.rel })) : shown, ...planJson(plan, hidden), ...(pend.length ? { notExtracted: pend } : {}), ...(better ? { better: { corpus: better.corpus, file: better.rel } } : {}), ...(excluding?.unknown.length ? { excludedUnknown: excluding.unknown } : {}), ...(found.note ? { note: found.note } : {}), ...(found.rerank ? { rerank: found.rerank } : {}), ...(found.redaction ? { redaction: found.redaction } : {}), ...(gv ? { graph: gv.graph, related: gv.related, ...(gv.note ? { graphNote: gv.note } : {}) } : {}) }, shield, reader), null, 2) : safeText(`${shown.map((h, i) => `[${h.n}] ${printed.cites[i]}  (${h.score}, ${h.via.join('+')}${h.rerankScore !== undefined ? `, rerank ${h.rerankScore}` : ''})\n    ${printed.lines[i]}${h.copies?.length ? `\n    same document, not listed again: ${h.copies.join(', ')}` : ''}`).join('\n') || (found.redaction?.blocked ? withheldSentence(shield) : 'No matches.')}\n\n${describePlan(plan, 'cli', better, pend).join('\n')}${excluding?.unknown.length ? `\n${unknownLine(excluding.unknown)}` : ''}${found.note ? `\n${found.note}` : ''}${found.rerank?.state === 'ok' ? `\nOrdered by the reranker blended with the ${found.rerank.blendBy === 'similarity' ? 'meaning similarity' : 'fused order'} (blend ${found.rerank.blend}; the first ${found.rerank.candidates} passages were reranked).` : ''}${found.redaction ? `\n${found.redaction.sentence}` : ''}${gv ? `\n${formatGraphView(gv).join('\n')}` : ''}`, printed.parts)); break; }
  // (without -k the configuration's `answer.passages` applies, else 6)
  case 'ask': { const q = positional.join(' '); if (!q) usage(); unknownCorpus();
    // (0.13.3; before, ask accepted and ignored them) --per-document / --dedupe go to the search that feeds the answer, as on `search`; the wider candidate list is sized by the number of passages the answer reads
    const refine = refineBy(dedupe, perDocument); const reads = answerReads(lib.cfg.answer); const askK = flag('-k') !== undefined ? k : reads.passagesSet ? reads.passages : 6;
    const excluding = lib.exclusion(excluded(), { ...(corpus ? { corpus } : {}), ...(all ? { all } : {}), reader });
    const r = await lib.ask(q, { excluding, ...(corpus ? { corpus } : {}), ...(flag('-k') !== undefined ? { k } : {}), ...(all ? { all } : {}), ...(refine ? { pool: poolFor(askK, perDocument), refine } : {}), reader }); const open = openToReader(lib.cfg, r.plan.searched.map((e) => e.id), reader); const gv = graphOn ? lib.graph(r.hits, { ...r.plan, searched: r.plan.searched.filter((e) => open.includes(e.id)) }, { g: shield, reader }, excluding) : null; printedHits(r.hits); const printed = answerForReader(r.answer, shield, reader); console.log(has('--json') ? JSON.stringify(redactStrings({ answer: r.answer, sources: r.answer.sources, hits: refine ? r.hits.map((h) => ({ ...h, docKey: h.rel })) : r.hits, ...planJson(r.plan, hidden), ...(lib.pending(r.plan, excluding).length ? { notExtracted: lib.pending(r.plan, excluding) } : {}), ...(r.better ? { better: { corpus: r.better.corpus, file: r.better.rel } } : {}), ...(excluding?.unknown.length ? { excludedUnknown: excluding.unknown } : {}), ...(r.note ? { note: r.note } : {}), ...(r.rerank ? { rerank: r.rerank } : {}), ...(r.redaction ? { redaction: r.redaction } : {}), ...(gv ? { graph: gv.graph, related: gv.related, ...(gv.note ? { graphNote: gv.note } : {}) } : {}) }, shield, reader), null, 2) : safeText(`${printed.text}\n\n${describePlan(r.plan, 'cli', r.better, lib.pending(r.plan, excluding)).join('\n')}${excluding?.unknown.length ? `\n${unknownLine(excluding.unknown)}` : ''}${r.note ? `\n${r.note}` : ''}${gv ? `\n${formatGraphView(gv).join('\n')}` : ''}`, printed.parts)); break; }
  case 'eval': { const f = positional[0]; if (!f) usage(); const cases = loadCases(f!);
    // the cases that ran without a leg the configuration asks for are counted and named (0.12.2): their scores say nothing about the library
    const searched = lib.plan({ ...(corpus ? { corpus } : {}) }).searched.map((e) => e.id); const libs = lib.cfg.corpora.filter((c) => searched.includes(c.id));
    const neuralMissed = new Map<string, string>(); const rerankMissed = new Map<string, string>();
    const neuralWhy = (): string | undefined => {
      for (const c of libs) {
        const o = neuralHealth()[c.id]; if (o && o.state !== 'ok') return neuralNote(c.id, o, fallbackLabel(engineOf(lib.cfg, c), process.env, sgrepHintOf(c)))!;
        const e = resolveEmbedding(lib.cfg, c, process.env); if (e.kind === 'invalid' || (e.kind === 'off' && e.killed && engineOf(lib.cfg, c) !== 'sgrep')) return `Neural embeddings were not used for ${c.id}: ${e.reason}.`;
      }
      return undefined;
    };
    const r = await evaluateAsync(cases, async (q) => { resetNeuralHealth(); const found = await lib.searchAsync(q, { ...(corpus ? { corpus } : {}), k, ...(perFile ? { perFile } : {}) }); const why = neuralWhy(); if (why) neuralMissed.set(q, why); if (found.rerank?.state === 'failed' || found.rerank?.state === 'off') rerankMissed.set(q, found.rerank.reason ?? 'no reason given'); return found.hits; }, k);
    const note = missedLegsNote(cases, neuralMissed, rerankMissed);
    console.log(`cases=${r.cases} positives=${r.positives} hit@1=${r.hitAt1}/${r.positives} hit@${k}=${r.hitAtK}/${r.positives} negatives-that-fired=${r.negFire}/${r.negatives}`); if (note) console.log(note); for (const m of r.misses) console.log('MISS', m.query.slice(0, 70), '| want', m.expected.join('|'), '| got', m.got.join(', ')); break; }
  case 'doctor': {
    if (corpus && !lib.cfg.corpora.some((c) => c.id === corpus)) { console.error(`No corpus "${corpus}". Known: ${lib.cfg.corpora.map((c) => c.id).join(', ')}.`); process.exit(3); }
    const r = await doctorReportAsync(lib.cfg, { ...(corpus ? { corpus } : {}), ...(all ? { all } : {}), local });
    const redaction = policyInForce();
    const shown = { ...r, corpora: r.corpora.map((c) => named(c, ['id', 'title', 'inScope', 'files', 'chunks'])) };
    console.log(withoutFolders(has('--json') ? JSON.stringify({ ...shown, redaction }, null, 2) : `${formatDoctor(shown)}\n${formatPolicyInForce(redaction)}`, lib.cfg, hidden)); process.exitCode = doctorExitCode(r); break;
  }
  case 'entity': case 'related': {   // only with a `graph` block (see `graphBlock` above): what the graph of the libraries searched knows, from graph.json alone
    const ref = positional.join(' ');
    if (!ref) { console.error(`usage: nexus-librarian ${cmd} ${cmd === 'entity' ? '<id|name>' : '<document|passage>'} [--corpus ID] [--all] [--json]`); process.exit(2); }
    if (!graphOn) { const why = lib.cfg.corpora.map((c) => resolveGraph(lib.cfg, c)).find((r) => r.kind === 'invalid' || r.kind === 'off'); console.error(`nexus-librarian: the entity graph is not available${why && (why.kind === 'invalid' || why.kind === 'off') ? `: ${why.reason}` : ''}.`); process.exit(3); }
    unknownCorpus(); const plan = lib.plan({ ...(corpus ? { corpus } : {}), ...(all ? { all } : {}) }); const ids = openToReader(lib.cfg, plan.searched.map((e) => e.id), reader); const every = openToReader(lib.cfg, lib.cfg.corpora.map((c) => c.id), reader);
    if (cmd === 'entity') {
      const view = { g: shield, reader };
      let r = ref.includes(':') ? lib.entity(ref, openToReader(lib.cfg, corpus ? [corpus] : every, reader), view) : lib.entity(ref, ids, view); if (ref.includes(':') && !r.entity && !r.matches && !r.withheld) r = lib.entity(ref, ids, view);
      console.log(has('--json') ? JSON.stringify(redactStrings(r, shield, reader), null, 2) : safeText(formatEntityResult(ref, redactStrings(r, shield, reader))));
    } else { const view = { g: shield, reader }; let r = lib.related(ref, ids, view); if (!r.found && !corpus) r = lib.related(ref, every, view); console.log(has('--json') ? JSON.stringify(redactStrings(r, shield, reader), null, 2) : safeText(formatRelatedResult(ref, redactStrings(r, shield, reader)))); }
    sayShield(); break;
  }
  case 'documents': {   // one row per original document of the libraries a search would read (--corpus, --all); with a `metadata` block each row carries its metadata
    unknownCorpus(); const plan = lib.plan({ ...(corpus ? { corpus } : {}), ...(all ? { all } : {}) }); const readable = openToReader(lib.cfg, plan.searched.map((e) => e.id), reader); const libs = lib.cfg.corpora.filter((c) => readable.includes(c.id));
    const meta = metaFilter(plan.searched.map((e) => e.id)); const sort = flag('--sort');
    let rows; try { rows = listDocuments(lib.cfg, libs, process.env, { ...(meta ? { filter: { meta } } : {}), ...(sort ? { sort } : {}) }); } catch (e) { console.error(`nexus-librarian: ${(e as Error).message}`); process.exit(2); }
    const shown = guardDocuments(rows, lib.cfg, shield, reader); if (has('--json')) console.log(JSON.stringify(shown, null, 2)); else if (has('--csv')) process.stdout.write(documentsCsv(shown)); else console.log(formatDocuments(shown));
    sayShield();
    if (!libs.length) console.error(describePlan(plan, 'cli').join('\n'));   // (nothing was read: say which libraries were not and the way in)
    break;
  }
  default: console.error(`nexus-librarian: unknown command "${cmd}".\n\n${HELP}`); process.exit(2);
}
} finally { await closeLocalEmbedders({ loadWaitMs: DEFAULT_LOAD_TIMEOUT_MS }); }   // also when a command throws: the model is released, then the error ends the run as before
await finish();
