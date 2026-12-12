#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** nexus-librarian list | index [corpus] | search <q> | ask <q> | eval <cases.tsv> [-k N] | doctor  (--corpus ID, --all, --json)
 *  doctor: is the semantic leg answering? Indexes each corpus in scope, runs one probe search per folder; exit 0 = ok or off by choice, 1 = a leg is degraded (word matching only)
 *  set up:  add <dir> [--id x] [--title t] [--ext .md,.txt] [--exclude a,b] [--project] [--everywhere] [--dry-run] [--force] [--json] | remove <id> [--delete-index] | refresh [id] [--force] | scope
 *  exit codes: 0 ok · 1 unexpected error · 2 usage · 3 refused or failed precondition (nothing configured, bad path, over the size cap, corrupt registry, read-only) */
import { evaluate, loadCases } from './eval.js';
import { formatAnswer, openLibrary } from './library.js';
import { buildIndex } from './store.js';
import { doctorExitCode, doctorReport, formatDoctor } from './doctor.js';
import { storeRoot } from './config.js';
import { addCorpus, describeScope, formatRefresh, formatScope, formatSetupSummary, refreshCorpus, removeCorpus, SetupError } from './setup.js';

const args = process.argv.slice(2); const cmd = args[0];
const flag = (n: string): string | undefined => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const has = (n: string): boolean => args.includes(n);
const VALUE_FLAGS = ['--corpus', '-k', '--per-file', '--id', '--title', '--ext', '--exclude'];
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('-') && !VALUE_FLAGS.includes(all[i - 1] ?? ''));
const lib = openLibrary(); const corpus = flag('--corpus'); const k = Number(flag('-k') ?? 6); const perFile = flag('--per-file') ? Number(flag('--per-file')) : undefined;
const all = has('--all');
const usage = (): never => { console.error('usage: nexus-librarian list | index [corpus] | search <query> | ask <query> | eval <cases.tsv> [-k N] [--corpus ID] [--all] [--json]\n       nexus-librarian doctor [--corpus ID] [--all] [--json]   (is semantic search answering? exit 0 = ok or off by choice, 1 = degraded: word matching only)\n       nexus-librarian add <dir> [--id x] [--title t] [--ext .md,.txt] [--exclude a,b] [--project] [--everywhere] [--dry-run] [--force] [--json] | remove <id> [--delete-index] | refresh [id] [--force] | scope'); return process.exit(2); };

/** The set-up commands: they work with nothing configured yet (that is what they are for). */
async function setupCommand(): Promise<boolean> {
  const json = has('--json');
  const say = (human: string, data: unknown): void => console.log(json ? JSON.stringify(data, null, 2) : human);
  try {
    switch (cmd) {
      case 'add': {
        const dir = positional[0]; if (!dir) usage();
        const s = await addCorpus({ path: dir!, ...(flag('--id') ? { id: flag('--id')! } : {}), ...(flag('--title') ? { title: flag('--title')! } : {}), ...(flag('--ext') ? { extensions: flag('--ext')! } : {}), ...(flag('--exclude') ? { exclude: flag('--exclude')! } : {}), ...(has('--project') ? { scope: 'project' as const } : {}), ...(has('--everywhere') ? { everywhere: true } : {}), ...(has('--dry-run') ? { dryRun: true } : {}), ...(has('--force') ? { force: true } : {}) });
        say(formatSetupSummary(s), s); if (s.overCap) process.exitCode = 3; return true;
      }
      case 'remove': { const id = positional[0]; if (!id) usage(); const r = await removeCorpus(id!, has('--delete-index') ? { deleteIndex: true } : {}); say(`Removed corpus "${r.id}" from ${r.removedFrom.join(', ')}${r.indexDeleted ? '; its index was deleted' : ''}. Your documents were not touched.`, r); return true; }
      case 'refresh': { const r = await refreshCorpus(positional[0], has('--force') ? { force: true } : {}); say(r.map(formatRefresh).join('\n') || 'Nothing to refresh.', r); if (r.some((x) => x.error)) process.exitCode = 3; return true; }
      case 'scope': { const d = describeScope(); say(formatScope(d), d); return true; }
      default: return false;
    }
  } catch (e) {
    if (e instanceof SetupError) { console.error(json ? JSON.stringify({ error: e.code, message: e.message }) : e.message); process.exit(3); }
    throw e;
  }
}
if (await setupCommand()) process.exit(process.exitCode ?? 0);

if (!lib.cfg.corpora.length && cmd !== undefined) { console.error('No corpora configured (the built-in cortex-docs corpus is missing or switched off with "builtin": false). Create ~/.cortex/corpora.json (see the package README) or set LIBRARIAN_CONFIG.'); process.exit(3); }
const unknownCorpus = (): void => { if (corpus && !lib.cfg.corpora.some((c) => c.id === corpus)) { console.error(`No library "${corpus}". Known: ${lib.cfg.corpora.map((c) => c.id).join(', ')}.`); process.exit(3); } };
switch (cmd) {
  case 'list': console.log(JSON.stringify(lib.list(), null, 2)); break;
  case 'index': for (const c of lib.cfg.corpora.filter((x) => !positional[0] || x.id === positional[0])) { const r = buildIndex(c, storeRoot(lib.cfg)); console.log(`${c.id}: ${r.chunks.length} chunks (${r.reparsed} files parsed, ${r.reused} reused, ${r.removed} removed)`); } break;
  case 'search': { const q = positional.join(' '); if (!q) usage(); unknownCorpus(); const hits = lib.search(q, { ...(corpus ? { corpus } : {}), k, ...(perFile ? { perFile } : {}), ...(all ? { all } : {}) }); console.log(has('--json') ? JSON.stringify(hits, null, 2) : hits.map((h) => `[${h.n}] ${h.rel}${h.heading ? ' › ' + h.heading : ''}:${h.start}-${h.end}  (${h.score}, ${h.via.join('+')})\n    ${h.text.replace(/\s+/g, ' ').slice(0, 200)}`).join('\n') || 'No matches.'); break; }
  case 'ask': { const q = positional.join(' '); if (!q) usage(); unknownCorpus(); const r = await lib.ask(q, { ...(corpus ? { corpus } : {}), k, ...(all ? { all } : {}) }); console.log(has('--json') ? JSON.stringify(r, null, 2) : formatAnswer(r.answer)); break; }
  case 'eval': { const f = positional[0]; if (!f) usage(); const r = evaluate(loadCases(f!), (q) => lib.search(q, { ...(corpus ? { corpus } : {}), k, ...(perFile ? { perFile } : {}) }), k);
    console.log(`cases=${r.cases} positives=${r.positives} hit@1=${r.hitAt1}/${r.positives} hit@${k}=${r.hitAtK}/${r.positives} negatives-that-fired=${r.negFire}/${r.negatives}`); for (const m of r.misses) console.log('MISS', m.query.slice(0, 70), '| want', m.expected.join('|'), '| got', m.got.join(', ')); break; }
  case 'doctor': {
    if (corpus && !lib.cfg.corpora.some((c) => c.id === corpus)) { console.error(`No corpus "${corpus}". Known: ${lib.cfg.corpora.map((c) => c.id).join(', ')}.`); process.exit(3); }
    const r = doctorReport(lib.cfg, { ...(corpus ? { corpus } : {}), ...(all ? { all } : {}) });
    console.log(has('--json') ? JSON.stringify(r, null, 2) : formatDoctor(r)); process.exitCode = doctorExitCode(r); break;
  }
  default: usage();
}
