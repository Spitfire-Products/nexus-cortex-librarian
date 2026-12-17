// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
import type { LibrarianConfig } from './config.js';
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
      options: --corpus <id> (one library), --all (every library, whatever the directory), --json

Look:
  status [--json]             nexus-librarian status        every library: root, in scope here, everywhere, files, last indexed
  list                        nexus-librarian list          the libraries as JSON
  doctor [--all] [--corpus id]  nexus-librarian doctor --all  is semantic search answering? (exit 1 = word matching only)
  index [id] [--force]        nexus-librarian index handbook    extract Word / Excel / PDF / CSV files and build or update the index (a search never extracts: run this after adding or changing such files)
  eval <cases.tsv> [-k N]     nexus-librarian eval cases.tsv    measure retrieval on your own questions

Other: --version (-v), --help (-h). The agent server is nexus-librarian-mcp. From the nexus-cortex harness the same commands are: cortex librarian add|scope|status|…, cortex ask "…".
First time: nexus-librarian add <folder>
Exit codes: 0 ok · 1 error (doctor: semantic search degraded) · 2 usage · 3 refused or nothing configured.`;

export const NO_LIBRARY = 'No library is set up yet. Add a folder of documents with one command: nexus-librarian add <folder>   (from the harness: cortex librarian add <folder>). Preview first with --dry-run.';

/** Printed after the help only when the configuration has an `embedding` block (the help of a library without one is unchanged). */
export function embeddingHelp(cfg: LibrarianConfig): string {
  if (!cfg.embedding && !cfg.corpora.some((c) => c.embedding && typeof c.embedding === 'object')) return '';
  return `

Neural embeddings (an "embedding" block is configured):
  index [id] [--yes] [--dry-run] [--force]   also embeds the passages that have no vector yet (unchanged passages are reused); --dry-run prints the estimate and sends nothing;
                                              an endpoint outside this machine and private networks needs --yes; a "sensitive" library never uses one; --force embeds everything again
  doctor / status                             say whether the neural leg answers (level 2) or what answers instead; LIBRARIAN_EMBEDDING=off switches the leg off`;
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
