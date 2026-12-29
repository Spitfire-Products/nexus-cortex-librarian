// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
import type { LibrarianConfig } from './config.js';
import { graphKilled } from './graphConfig.js';
import { VERSION } from './version.js';

/** `nexus-librarian --help`: every verb with one example. Printed to stdout with exit 0 for --help / -h / no arguments; printed to stderr with exit 2 for an unknown verb. */
export const HELP = `nexus-librarian ${VERSION} — cited answers over your document libraries (folders of Markdown, text, HTML, Word, Excel, PDF and CSV files), searched on this machine.

Set up a library (nothing is changed in your documents; the index lives under ~/.cortex/librarian):
  add <folder> [--id x] [--title t] [--ext .md,.txt] [--exclude a,b] [--project] [--everywhere] [--dry-run] [--force]
      nexus-librarian add ~/docs/handbook --dry-run      preview first: counts, what is skipped, where it will be searched from
      nexus-librarian add ~/docs/handbook --everywhere   searched from every directory (default: only from inside that folder)
  scope [<id> --everywhere|--local]
      nexus-librarian scope                              what a question from this directory searches
      nexus-librarian scope handbook --everywhere        change where an existing library is searched from
  refresh [id] [--force]      nexus-librarian refresh handbook        re-read changed files
  remove <id> [--delete-index]  nexus-librarian remove handbook       unregister it; your documents are never touched

Ask:
  ask <question>              nexus-librarian ask "how many vacation days carry over?"      cited answer
  search <query> [-k N]       nexus-librarian search "lockout tagout" -k 5                  passages only
      options: --corpus <id> (one library), --all (every library, whatever the directory), --json,
               --meta key=value (only documents whose metadata matches), --per-document <n> [--dedupe stem|document] (up to n passages of each document; Manual.docx and Manual.pdf count once with stem),
               --all-copies (search only: list a text file and its PDF copy both; without it one document is listed once),
               --exclude <path> (search and ask: leave that document out of this call; repeatable),
               --exclude-from <file> (search and ask: the same, one path per line of the file; blank lines and # lines skipped),
               --reader agent|person (who reads the output; default a person. An agent gets secrets and personal details masked and nothing of a "sensitive" library; a nexus-cortex harness agent is always an agent)

Look:
  status [--json]             nexus-librarian status        every library: root, in scope here, everywhere, files, last indexed
  list                        nexus-librarian list          the libraries as JSON
  documents [<id>] [--meta key=value ...] [--sort field] [--json | --csv]
      nexus-librarian documents handbook --sort -revised_date --csv    one row per document of a library: path, size, changed and, with a "metadata" block, its doc_id, revision, status, dates (nexus-librarian documents --help)
  doctor [--all] [--corpus id]  nexus-librarian doctor --all  is semantic search answering? (exit 1 = word matching only)
  index [id] [--force]        nexus-librarian index handbook    extract Word / Excel / PDF / CSV files and build or update the index (a search never extracts: run this after adding or changing such files)
  eval <cases.tsv> [-k N]     nexus-librarian eval cases.tsv    measure retrieval on your own questions

Serve over HTTP (a server install; keys per library, a search page, plain HTTP: put a reverse proxy with TLS in front of it):
  key add <library...> [--label t] [--expires days]   nexus-librarian key add handbook --label "intranet"     prints a key ONCE; key list | key revoke <id>
  serve [--port N] [--host a] [--cors-origin o]       nexus-librarian serve                                   http://127.0.0.1:7437  (nexus-librarian serve --help)

Other: --version (-v), --help (-h). The agent server is nexus-librarian-mcp. From the nexus-cortex harness the same commands are: cortex librarian add|scope|status|…, cortex ask "…".
First time: nexus-librarian add <folder>
Exit codes: 0 ok · 1 error (doctor: semantic search degraded) · 2 usage · 3 refused or nothing configured.`;

/** `nexus-librarian documents --help`. */
export const DOCUMENTS_HELP = `nexus-librarian documents [<id>] [--corpus id] [--all] [--meta key=value ...] [--sort field] [--json | --csv]

One row per original document of a library (a Word, PDF, Excel, CSV or text file), from the stored index: no document is opened, and a document is listed with the size and time it had when \`index\` last read it.
  <id>, --corpus id    the library: \`documents handbook\` is the same as \`documents --corpus handbook\`. With neither, the libraries a question from this directory would search; --all = every library
  --meta key=value     only documents whose metadata matches; repeat it (all must match); a comma = any of; from..to = a range of dates (either end may be empty); blank_template=true|false.
                       Needs a "metadata" block in the library's configuration, and \`index\` having read it.
  --sort field         a metadata field, or rel, size, mtime, corpus; a leading - is descending (--sort -revised_date); rows with no value come last
  --json | --csv       the rows as JSON (with each document's metadata, where each value came from, and the PDF copy of a Word file), or as CSV for a spreadsheet; the default is a table
Table columns: library, document, and with a metadata block doc_id, revision, status, effective_date, class, department; without one size and changed.
Exit codes: 0 ok · 2 usage (a library given twice, an unknown --meta field or --sort field) · 3 no such library, or nothing configured.
Examples:
  nexus-librarian documents handbook
  nexus-librarian documents sops --meta status=effective --sort -revised_date --csv > register.csv`;

export const NO_LIBRARY = 'No library is set up yet. Add a folder of documents with one command: nexus-librarian add <folder>   (from the harness: cortex librarian add <folder>). Preview first with --dry-run.';

/** Printed after the help only when the configuration has an `embedding` block (the help of a library without one is unchanged). */
export function embeddingHelp(cfg: LibrarianConfig): string {
  if (!cfg.embedding && !cfg.corpora.some((c) => c.embedding && typeof c.embedding === 'object')) return '';
  return `

Neural embeddings (an "embedding" block is configured):
  index [id] [--yes] [--dry-run] [--force]   also embeds the passages that have no vector yet (unchanged passages are reused); --dry-run prints the estimate and sends nothing;
                                              an endpoint outside this machine and private networks needs --yes; a "sensitive" library never uses one; --force embeds everything again
  index <id> --verify-adopt                   with "provider": "local": keep an index that was built through an embedding service, if the built-in embedder reproduces a sample of its rows byte for byte
                                              (only vectors.meta.json is rewritten; otherwise nothing changes and you rebuild with --force)
  doctor / status                             say whether the neural leg answers (level 2) or what answers instead (and, for the built-in embedder, what is missing and the one line that fixes it); LIBRARIAN_EMBEDDING=off switches the leg off`;
}

/** Printed after the help only when the configuration has a `metadata` block (the help of a library without one is unchanged). */
export function metadataHelp(cfg: LibrarianConfig): string {
  if (!cfg.metadata && !cfg.corpora.some((c) => c.metadata && typeof c.metadata === 'object')) return '';
  return `

Document metadata (a "metadata" block is configured):
  documents [--corpus id] [--all] [--meta key=value ...] [--sort field] [--json | --csv]
      nexus-librarian documents --corpus sops --meta status=effective --sort -revised_date --csv     one row per document with its doc_id, revision, status, dates ...
  search <query> --meta key=value [--meta ...]
      nexus-librarian search "torque" --meta revision=B --meta effective_date=2025-01-01..2025-06-30     only passages of documents whose metadata matches (a comma = any of; a..b = a range of dates)
  index / refresh             also read each document's header block, first page and .meta.json sidecar; prints "<id>: metadata read for N of M documents (P with placeholders, Q without a block)"
  doctor                      counts the documents with a block, with placeholders and without a block, per library`;
}

/** The scanned-page lines of `--help`, only when a `vision` block is configured. */
export function visionHelp(cfg: LibrarianConfig): string {
  if (!cfg.vision && !cfg.corpora.some((c) => c.vision && typeof c.vision === 'object')) return '';
  return `

Scanned pages (a "vision" block is configured; README: "Reading scanned pages (optional)"):
  index [id] [--force]                     also reads the pages of PDF files that have no text layer through the vision endpoint (needs pdftoppm: poppler-utils), at most maxPages per file and maxPagesPerRun per run
  index [id] --count-pages                 prints how many pages a run would send and exits; nothing is sent
  doctor / status                          say whether the endpoint answers, its host, whether it is private, the model, and how many pages are read or waiting
  a page read this way is cited "Manual.pdf, p.7 (OCR)"; about 5 percent of its words can be wrong, so check the pages cited (OCR)`;
}

/** Printed after the help only when a `graph` block is configured and the graph is not switched off with LIBRARIAN_NO_GRAPH=1 (the help of a library without a block is unchanged; with the switch on, `entity` and `related` are not available, so the help does not offer them). */
export function graphHelp(cfg: LibrarianConfig, env: NodeJS.ProcessEnv = process.env): string {
  if (graphKilled(env)) return '';
  if (!cfg.graph && !cfg.corpora.some((c) => c.graph && typeof c.graph === 'object')) return '';
  return `

Entity graph (a "graph" block is configured; made by rules, no model; README: "Optional entity graph (rules)"):
  index / refresh                   also reads the passages of changed documents for defined terms, standards and document numbers, references and headings; prints "<id>: entity graph made: N entities, ..."
  entity <id|name> [--corpus id] [--all] [--json]
      nexus-librarian entity "pin gauge"           what the graph knows about it: its aliases, what it is connected to, the documents and passages that name it
  related <document|passage> [--corpus id] [--all] [--json]
      nexus-librarian related handbook:sop-114.md:20-40   the things named in a document (or in lines 20-40 of it) and the other documents that share them
      (a document is named by its path inside the library, its absolute path, or its file name when only one document has it; entity takes the same)
  search --json / ask --json        also carry "graph" { nodes, edges } and "related" (the passages the answer is written from do not change)
  doctor / status                   say whether the graph is built, how big, and whether a cap cut it; LIBRARIAN_NO_GRAPH=1 switches the graph off`;
}
