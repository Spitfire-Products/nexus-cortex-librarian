// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { normalizeAllowList, restrictConfig } from './allow.js';
import { loadConfig, type LibrarianConfig } from './config.js';
import { graphActive } from './graphQuery.js';
import { VERSION } from './version.js';
import { openLibrary, type Library } from './library.js';
import { guarding, noticeOf, redactStrings } from './redaction.js';
import { runConfigured, runReadOp, type ReadArgs, type ReadOp } from './ops.js';
import { acquireWorkerClient, workerDisabled, workerTimeoutMs, WorkerUnavailableError } from './workerClient.js';
import { addCorpus, formatRefresh, formatSetupSummary, isReadOnly, refreshCorpus, removeCorpus, scopeNote, setCorpusScope, SetupError } from './setup.js';

const json = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: 'text' as const, text: e instanceof SetupError ? e.message : `Failed: ${(e as Error)?.message ?? String(e)}` }] });

export interface LibrarianMcpOptions {
  /** Leave the three configuration tools (corpus_add / corpus_remove / corpus_refresh) out. Default: true when LIBRARIAN_READONLY is 1, checked when the server is created. */
  readOnly?: boolean;
  env?: NodeJS.ProcessEnv;
  /** The worker-thread script that runs corpus_search / corpus_answer off the host's event loop. Default: dist/searchWorker.js next to this module (none in a TypeScript checkout: the tools then run inline). */
  workerFile?: string | null;
  /** Limit this server to the libraries with exactly these ids (allow.ts, the choke point). Every other library DOES NOT EXIST for it: corpus_list does not show it, corpus_search / corpus_answer cannot reach it (naming it, `all: true` and the working directory change nothing, and the result is the one for an id that was never registered), corpus_refresh refreshes only these,
   *  and corpus_add, corpus_remove and corpus_scope are not offered at all (they create or change registry entries, and an id or path check would reveal a library outside the list). With a list the default search covers every library on it, whatever the directory. `[]` allows nothing. Absent = no restriction: the tool list and every output are exactly what they were. */
  allowedCorpora?: readonly string[];
}

/** `lib` is optional: without it every call re-reads the configuration (so a corpus added a moment ago is searchable at once, and the working directory is the one at call time). */
export function createLibrarianMCP(lib?: Library, opts: LibrarianMcpOptions = {}): McpServer {
  const env = opts.env ?? process.env;
  const readOnly = opts.readOnly ?? isReadOnly(env);
  const allowed = normalizeAllowList(opts.allowedCorpora);   // a copy: the caller's array can change afterwards without changing what this server may reach
  const scoped: Library | undefined = lib && allowed ? openLibrary(restrictConfig(lib.cfg, allowed), env) : lib;   // (`env` should be the one `lib` was opened with)
  const library = (cwd?: string): Library => scoped ?? openLibrary(loadConfig(env, cwd ?? process.cwd(), undefined, allowed), env);
  const server = new McpServer({ name: 'nexus-librarian', version: VERSION });
  // corpus_search / corpus_answer run in a worker thread (index load, BM25 and the sgrep child process are synchronous: on the host's event loop a first search froze a terminal UI
  // for seconds). Not with an explicit `lib` (an instance cannot cross threads) nor with LIBRARIAN_NO_WORKER=1, and any call a worker cannot serve runs inline as before.
  let handle: ReturnType<typeof acquireWorkerClient> | null = null;
  const readOp = async (op: ReadOp, a: ReadArgs): Promise<unknown> => {
    if (scoped) return runReadOp(scoped, op, a, env);
    const cwd = a.cwd ?? process.cwd();
    if (workerDisabled(env)) return runConfigured(op, a, env, cwd, allowed);
    handle ??= acquireWorkerClient(opts.workerFile);
    try { return await handle.client.call(op, a, { env, cwd, timeoutMs: workerTimeoutMs(env), ...(allowed ? { allowedCorpora: allowed } : {}) }); }
    catch (e) { if (e instanceof WorkerUnavailableError) return runConfigured(op, a, env, cwd, allowed); throw e; }
  };
  const invalidate = (): void => { handle?.client.invalidate(); };
  /** What a tool other than corpus_search / corpus_answer returns (lists, set-up summaries) is read by a hosted model too: it passes the policy, string by string (the two read tools do it in ops.ts, where the library of each passage is known). */
  const safe = (v: unknown) => {
    const g = guarding(env);
    if (g.policy.invalid !== undefined) return json(`Nothing is returned: the redaction policy cannot be used (${g.policy.invalid}).`);
    const out = redactStrings(v, g, { point: 'agent' }); const redaction = noticeOf(g);
    return json(redaction && out && typeof out === 'object' && !Array.isArray(out) ? { ...out, redaction } : out);
  };
  const prevClose = server.server.onclose;
  server.server.onclose = () => { handle?.release(); handle = null; prevClose?.(); };
  const cwdField = z.string().optional().describe('Directory to scope the search from (default: the current working directory)');
  const excludeField = z.array(z.string().min(1)).max(500).optional().describe('Documents to leave out of this one call (for example superseded revisions): each a file path as the results give it, or "<library id>:<path>"');
  const allField = z.boolean().optional().describe('Search every corpus the user has set up, not just those that cover the working directory');
  server.registerTool('corpus_list', { description: 'List the document libraries the user has set up and which of them are searched from the working directory: id, title, root, everywhere, inScope. A library is searched by default only when the user works inside its root (unless everywhere is true); out-of-scope ones carry a reach hint. Use it to see what exists, and when a search found nothing: the library you need may be out of scope (pass all: true or corpus: "<id>").', inputSchema: { cwd: cwdField } },
    // a library marked `sensitive` is named and said to be so: where it lies on disk is not told to a hosted model
    async ({ cwd }) => { const lib = library(cwd); const secret = new Set(lib.cfg.corpora.filter((c) => c.sensitive === true).map((c) => c.id)); return safe(lib.list(cwd ? { cwd } : {}).map((c) => { if (!secret.has(c.id)) return c; const { paths: _p, root: _r, ...rest } = c; void _p; void _r; return { ...rest, sensitive: true }; }).map((c: { id: string; inScope?: boolean; builtin?: true }) => (c.inScope === false && !c.builtin ? { ...c, reach: `Not searched from here. Pass corpus: "${c.id}" for one search, all: true to include every library, or corpus_scope with everywhere: true to search it from every directory (ask the user first).` } : c))); });
  server.registerTool('corpus_search', {
    description: 'Find the passages (file, heading, line range, score) in the user\'s document libraries that cover a topic. A passage from a Word, Excel, PDF or CSV file also carries cite (for example "Manual.pdf, p.7" or "Parts.xlsx › Parts!A12:F18"), loc (page, sheet, cell range, heading path) and open (the original file and where to open it); cite the page or sheet range, not the line range, for those. Use for "where is X documented / which file says Y", or when you want the raw passages to read yourself; use corpus_answer instead when the user wants a cited answer. Searches the libraries that cover the working directory by default. The result is { searched, notSearched, note, hits }: notSearched names registered libraries that were out of scope here (pass all: true, or corpus: "<id>", to reach them). Quote the file and lines you rely on.',
    inputSchema: { query: z.string().min(2), corpus: z.string().optional(), k: z.number().int().min(1).max(20).optional(), all: allField, cwd: cwdField, lexical: z.boolean().optional().describe('Match on words only (faster; skips the semantic search). Default false'), exclude: excludeField },
  }, async ({ query, corpus, k, all, cwd, lexical, exclude }) => json(await readOp('search', { query, ...(corpus ? { corpus } : {}), ...(k ? { k } : {}), ...(all ? { all } : {}), ...(cwd ? { cwd } : {}), ...(lexical ? { lexical } : {}), ...(exclude?.length ? { exclude } : {}) })));
  server.registerTool('corpus_answer', {
    description: 'Answer a question about the user\'s own documents (their SOPs, notes, project docs, the nexus-cortex docs) with numbered citations to source files and lines; for Word, Excel and PDF files the citation is the page or the sheet and cell range ("Manual.pdf, p.7", "Parts.xlsx › Parts!A12:F18"). Use it FIRST for any "what do our documents say about X" question, before grepping files. The answer ends with the libraries searched and not searched (out of scope here: pass all: true, or corpus: "<id>"). Relay the [n] sources; if nothing matches, say which libraries were searched.',
    inputSchema: { query: z.string().min(2), corpus: z.string().optional(), k: z.number().int().min(1).max(20).optional(), all: allField, cwd: cwdField, exclude: excludeField },
  }, async ({ query, corpus, k, all, cwd, exclude }) => json(await readOp('answer', { query, ...(corpus ? { corpus } : {}), ...(k ? { k } : {}), ...(all ? { all } : {}), ...(cwd ? { cwd } : {}), ...(exclude?.length ? { exclude } : {}) })));

  // Two more READ tools, only when a `graph` block is configured and not switched off (looked at when the server is created): without one the tool list is exactly what it was. They read graph.json of the libraries this server may see and
  // nothing else, so they stay in a read-only server, and a library outside the allow-list is not there for them either.
  let graphCfg: LibrarianConfig | undefined; try { graphCfg = scoped ? scoped.cfg : loadConfig(env, process.cwd(), undefined, allowed); } catch { graphCfg = undefined; }
  if (graphCfg && graphActive(graphCfg, env)) {
    const missing = { isError: true, content: [{ type: 'text' as const, text: 'Give an id (the id of an entity a search returned) or a name.' }] };
    server.registerTool('corpus_entity', {
      description: 'Look up one thing the entity graph of a library knows: a defined term, a standard, a document or part number, a heading, by id (as returned in a search result\'s graph) or by name (a name, an alias or an abbreviation). Returns the entity, what it is connected to, the documents that mention it and where (heading and lines). The graph is made by rules at index time (no model): it finds what the text names, not what it means. Searches the libraries that cover the working directory by default.',
      inputSchema: { id: z.string().min(3).max(300).optional().describe('The id of an entity (for example "handbook:term:pin-gauge")'), name: z.string().min(2).max(300).optional().describe('A name, alias or abbreviation (used when no id is given)'), corpus: z.string().optional(), all: allField, cwd: cwdField },
    }, async ({ id, name, corpus, all, cwd }) => (!id && !name ? missing : json(await readOp('entity', { query: '', ...(id ? { id } : {}), ...(name ? { name } : {}), ...(corpus ? { corpus } : {}), ...(all ? { all } : {}), ...(cwd ? { cwd } : {}) }))));
    server.registerTool('corpus_related', {
      description: 'The things the entity graph finds in a document or one passage of it, and the other documents that share them. document is "<library>:<path inside the library>" (as in a search result\'s related list) or the path alone; add ":<line>" or ":<first>-<last>" to name one passage. Made by rules at index time (no model).',
      inputSchema: { document: z.string().min(1).max(600), corpus: z.string().optional(), all: allField, cwd: cwdField },
    }, async ({ document, corpus, all, cwd }) => json(await readOp('related', { query: '', document, ...(corpus ? { corpus } : {}), ...(all ? { all } : {}), ...(cwd ? { cwd } : {}) })));
  }

  if (readOnly) return server;   // sub-agents and headless runs: the configuration tools do not exist at all

  if (!allowed) server.registerTool('corpus_add', {
    description: 'Add a document library: set up a library on a folder (directory) the user names, so corpus_search and corpus_answer can use its Markdown, text and HTML files and, once extracted, its Word (.docx), Excel (.xlsx), PDF and CSV files (a PDF scan without a text layer is not read: OCR is not available in this version). ALWAYS call it first with dry_run: true and show the user the counts (files, passages, what was skipped), and only add it for real after they agree. It only reads documents and writes the librarian\'s own config and index (secret-looking files, symlinks and ignored folders are skipped). The result\'s scopeNote says where the library will be searched from (by default only when the user works inside that directory): relay it to the user.',
    inputSchema: {
      path: z.string().min(1).describe('The directory that holds the documents (absolute, or relative to the working directory)'),
      id: z.string().optional().describe('Short id for the corpus (default: derived from the directory name)'),
      title: z.string().optional(), dry_run: z.boolean().optional().describe('Preview only: count what would be indexed and write nothing'),
      force: z.boolean().optional().describe('Allow a very large directory (over 5,000 files or 200 MB of text) after the user confirmed'),
      project: z.boolean().optional().describe('Register it in <directory>/.cortex/corpora.json instead of the user\'s global config'),
      everywhere: z.boolean().optional().describe('Make it answer from every directory (a company-wide library such as SOPs). Default: it answers only when the user works inside that directory'),
    },
  }, async ({ path: p, id, title, dry_run, force, project, everywhere }) => {
    try {
      const s = await addCorpus({ path: p, env, ...(id ? { id } : {}), ...(title ? { title } : {}), ...(dry_run ? { dryRun: true } : {}), ...(force ? { force: true } : {}), ...(project ? { scope: 'project' as const } : {}), ...(everywhere ? { everywhere: true } : {}) });
      return safe({ ...s, summary: formatSetupSummary(s), scopeNote: scopeNote(s).map((l) => l.trim()), next: s.dryRun ? (s.overCap ? 'Over the size limit: ask the user whether to narrow the directory or confirm with force: true.' : 'Show these counts to the user and ask before adding it for real (call corpus_add again without dry_run).') : (s.everywhere ? 'The corpus is ready and is searched from every directory.' : 'The corpus is ready, but it is searched by default only from inside that directory: tell the user, and offer corpus_scope with everywhere: true if they want it searched from anywhere (all: true / corpus: "<id>" also reach it).') });
    } catch (e) { return fail(e); } finally { if (!dry_run) invalidate(); }
  });
  if (!allowed) server.registerTool('corpus_remove', {
    description: 'Remove a corpus from the library. It never deletes the user\'s documents; delete_index also deletes the librarian\'s own index for it. Ask the user before removing. The built-in docs cannot be removed.',
    inputSchema: { id: z.string().min(1), delete_index: z.boolean().optional() },
  }, async ({ id, delete_index }) => { try { return safe(await removeCorpus(id, { env, ...(delete_index ? { deleteIndex: true } : {}) })); } catch (e) { return fail(e); } finally { invalidate(); } });
  server.registerTool('corpus_refresh', {
    description: 'Re-index one corpus (or every corpus when id is omitted) after its documents changed; only changed files are re-read, and new or changed Word, Excel, PDF and CSV files are extracted (a search never extracts them; this can take minutes on a large folder). It only reads documents and writes the librarian\'s own index.',
    inputSchema: { id: z.string().optional() },
  }, async ({ id }) => { try { const r = await refreshCorpus(id, { env, ...(allowed ? { allowedCorpora: allowed } : {}) }); return safe({ refreshed: r, summary: r.map(formatRefresh).join('\n') }); } catch (e) { return fail(e); } finally { invalidate(); } });
  if (!allowed) server.registerTool('corpus_scope', {
    description: 'Change where an EXISTING library is searched from (its scope), without removing and re-adding it: everywhere: true = from every directory (a company-wide library); everywhere: false = only from inside its own folder. Ask the user first. Only the librarian\'s own config changes.',
    inputSchema: { id: z.string().min(1), everywhere: z.boolean() },
  }, async ({ id, everywhere }) => { try { return safe(await setCorpusScope(id, everywhere, { env })); } catch (e) { return fail(e); } finally { invalidate(); } });
  return server;
}
