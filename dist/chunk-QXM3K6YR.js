import {
  SetupError,
  VERSION,
  addCorpus,
  formatRefresh,
  formatSetupSummary,
  isReadOnly,
  refreshCorpus,
  removeCorpus,
  scopeNote,
  setCorpusScope
} from "./chunk-H7L7Z77C.js";
import {
  runConfigured,
  runReadOp
} from "./chunk-LZC53XYB.js";
import {
  graphActive,
  guarding,
  loadConfig,
  normalizeAllowList,
  noticeOf,
  openLibrary,
  redactStrings,
  restrictConfig
} from "./chunk-QIXA45G5.js";
import {
  disableRuntimeTelemetry
} from "./chunk-DX5GXZY6.js";

// src/mcp.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

// src/workerClient.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
var WorkerUnavailableError = class extends Error {
  constructor(m) {
    super(m);
    this.name = "WorkerUnavailableError";
  }
};
var WorkerTimeoutError = class extends Error {
  constructor(m) {
    super(m);
    this.name = "WorkerTimeoutError";
  }
};
var WorkerExitError = class extends Error {
};
var DEFAULT_TIMEOUT_MS = 3e4;
var workerDisabled = (env) => {
  const v = String(env.LIBRARIAN_NO_WORKER ?? "").trim().toLowerCase();
  return v === "1" || v === "true";
};
function workerTimeoutMs(env) {
  const n = Number(env.LIBRARIAN_WORKER_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
}
function defaultWorkerFile(fromUrl = import.meta.url) {
  try {
    const f = path.join(path.dirname(fileURLToPath(fromUrl)), "searchWorker.js");
    return fs.statSync(f).isFile() ? f : null;
  } catch {
    return null;
  }
}
var WorkerClient = class {
  constructor(file = defaultWorkerFile()) {
    this.file = file;
    if (!file) this.disabled = true;
  }
  worker = null;
  ready = /* @__PURE__ */ new WeakSet();
  pending = /* @__PURE__ */ new Map();
  seq = 0;
  crashes = 0;
  closed = false;
  /** the worker could not be started or keeps dying: every call is unavailable (callers run inline) */
  disabled = false;
  /** how many times a dead worker was replaced (tests, diagnostics) */
  restarts = 0;
  /** TEST HOOK: the live worker thread, if any. */
  get current() {
    return this.worker;
  }
  start() {
    disableRuntimeTelemetry();
    const w = new Worker(pathToFileURL(this.file), { name: "librarian-search" });
    w.unref();
    w.on("message", (m) => {
      if (m.type === "ready") {
        this.ready.add(w);
        return;
      }
      if (typeof m.id !== "number") return;
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      clearTimeout(p.timer);
      this.crashes = 0;
      if (m.ok) p.resolve(m.result);
      else {
        const e = new Error(m.error?.message ?? "search worker error");
        e.name = m.error?.name ?? "Error";
        p.reject(e);
      }
    });
    w.on("error", () => {
    });
    w.on("exit", () => {
      if (this.worker !== w) return;
      this.worker = null;
      if (!this.ready.has(w)) {
        this.disabled = true;
        this.failAll(new WorkerUnavailableError("the search worker could not start"));
        return;
      }
      if (++this.crashes >= 2) this.disabled = true;
      this.failAll(new WorkerExitError("the search worker exited"));
    });
    return w;
  }
  failAll(e) {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) {
      clearTimeout(p.timer);
      p.reject(e);
    }
  }
  kill(e) {
    const w = this.worker;
    this.worker = null;
    this.failAll(e);
    if (w) void w.terminate().catch(() => {
    });
  }
  once(op, args, env, cwd, timeoutMs, allowedCorpora) {
    let w;
    try {
      w = this.worker ?? (this.worker = this.start());
    } catch {
      this.disabled = true;
      this.worker = null;
      throw new WorkerUnavailableError("the search worker could not be created");
    }
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new WorkerTimeoutError(`The library search did not finish within ${Math.round(timeoutMs / 1e3)}s (LIBRARIAN_WORKER_TIMEOUT_MS).`));
        this.kill(new WorkerExitError("the search worker was stopped after a timeout"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const strEnv = {};
      for (const [k, v] of Object.entries(env)) if (typeof v === "string") strEnv[k] = v;
      try {
        w.postMessage({ id, op, env: strEnv, cwd, args, ...allowedCorpora ? { allowedCorpora: [...allowedCorpora] } : {} });
      } catch (e) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(e);
      }
    });
  }
  /** Run a read operation on the worker. A worker that dies mid-request is replaced once and the request retried; failing again, or a worker that cannot start, throws WorkerUnavailableError. */
  async call(op, args, o) {
    const timeoutMs = o.timeoutMs ?? workerTimeoutMs(o.env);
    for (let attempt = 0; ; attempt++) {
      if (this.disabled || this.closed) throw new WorkerUnavailableError(this.closed ? "the search worker was closed" : "no search worker is available");
      try {
        return await this.once(op, args, o.env, o.cwd, timeoutMs, o.allowedCorpora);
      } catch (e) {
        if (e instanceof WorkerExitError) {
          if (attempt === 0) {
            this.restarts++;
            continue;
          }
          throw new WorkerUnavailableError("the search worker keeps exiting");
        }
        throw e;
      }
    }
  }
  /** After a corpus_add / corpus_remove / corpus_refresh: drop the worker's memoised indexes (the main thread's own setup code does the same with resetCaches()). Fire and forget; starts nothing. */
  invalidate() {
    if (this.worker) {
      try {
        this.worker.postMessage({ id: ++this.seq, op: "reset" });
      } catch {
      }
    }
  }
  /** Stop the worker; later calls are unavailable. */
  close() {
    this.closed = true;
    this.kill(new WorkerUnavailableError("the search worker was closed"));
  }
};
var shared = /* @__PURE__ */ new Map();
function acquireWorkerClient(file = void 0) {
  const f = file === void 0 ? defaultWorkerFile() : file;
  const key = f ?? "";
  let e = shared.get(key);
  if (!e || e.client["closed"]) {
    e = { client: new WorkerClient(f), refs: 0 };
    shared.set(key, e);
  }
  e.refs++;
  const entry = e;
  let done = false;
  return { client: entry.client, release: () => {
    if (done) return;
    done = true;
    if (--entry.refs <= 0) {
      entry.client.close();
      if (shared.get(key) === entry) shared.delete(key);
    }
  } };
}

// src/mcp.ts
var json = (v) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });
var fail = (e) => ({ isError: true, content: [{ type: "text", text: e instanceof SetupError ? e.message : `Failed: ${e?.message ?? String(e)}` }] });
function createLibrarianMCP(lib, opts = {}) {
  const env = opts.env ?? process.env;
  const readOnly = opts.readOnly ?? isReadOnly(env);
  const allowed = normalizeAllowList(opts.allowedCorpora);
  const scoped = lib && allowed ? openLibrary(restrictConfig(lib.cfg, allowed), env) : lib;
  const library = (cwd) => scoped ?? openLibrary(loadConfig(env, cwd ?? process.cwd(), void 0, allowed), env);
  const server = new McpServer({ name: "nexus-librarian", version: VERSION });
  let handle = null;
  const readOp = async (op, a) => {
    if (scoped) return runReadOp(scoped, op, a, env);
    const cwd = a.cwd ?? process.cwd();
    if (workerDisabled(env)) return runConfigured(op, a, env, cwd, allowed);
    handle ??= acquireWorkerClient(opts.workerFile);
    try {
      return await handle.client.call(op, a, { env, cwd, timeoutMs: workerTimeoutMs(env), ...allowed ? { allowedCorpora: allowed } : {} });
    } catch (e) {
      if (e instanceof WorkerUnavailableError) return runConfigured(op, a, env, cwd, allowed);
      throw e;
    }
  };
  const invalidate = () => {
    handle?.client.invalidate();
  };
  const safe = (v) => {
    const g = guarding(env);
    if (g.policy.invalid !== void 0) return json(`Nothing is returned: the redaction policy cannot be used (${g.policy.invalid}).`);
    const out = redactStrings(v, g, { point: "agent" });
    const redaction = noticeOf(g);
    return json(redaction && out && typeof out === "object" && !Array.isArray(out) ? { ...out, redaction } : out);
  };
  const prevClose = server.server.onclose;
  server.server.onclose = () => {
    handle?.release();
    handle = null;
    prevClose?.();
  };
  const cwdField = z.string().optional().describe("Directory to scope the search from (default: the current working directory)");
  const excludeField = z.array(z.string().min(1)).max(500).optional().describe('Documents to leave out of this one call (for example superseded revisions): each a file path as the results give it, or "<library id>:<path>"');
  const allField = z.boolean().optional().describe("Search every corpus the user has set up, not just those that cover the working directory");
  server.registerTool(
    "corpus_list",
    { description: 'List the document libraries the user has set up and which of them are searched from the working directory: id, title, root, everywhere, inScope. A library is searched by default only when the user works inside its root (unless everywhere is true); out-of-scope ones carry a reach hint. Use it to see what exists, and when a search found nothing: the library you need may be out of scope (pass all: true or corpus: "<id>").', inputSchema: { cwd: cwdField } },
    // a library marked `sensitive` is named and said to be so: where it lies on disk is not told to a hosted model
    async ({ cwd }) => {
      const lib2 = library(cwd);
      const secret = new Set(lib2.cfg.corpora.filter((c) => c.sensitive === true).map((c) => c.id));
      return safe(lib2.list(cwd ? { cwd } : {}).map((c) => {
        if (!secret.has(c.id)) return c;
        const { paths: _p, root: _r, ...rest } = c;
        void _p;
        void _r;
        return { ...rest, sensitive: true };
      }).map((c) => c.inScope === false && !c.builtin ? { ...c, reach: `Not searched from here. Pass corpus: "${c.id}" for one search, all: true to include every library, or corpus_scope with everywhere: true to search it from every directory (ask the user first).` } : c));
    }
  );
  server.registerTool("corpus_search", {
    description: `Find the passages (file, heading, line range, score) in the user's document libraries that cover a topic. A passage from a Word, Excel, PDF or CSV file also carries cite (for example "Manual.pdf, p.7" or "Parts.xlsx \u203A Parts!A12:F18"), loc (page, sheet, cell range, heading path) and open (the original file and where to open it); cite the page or sheet range, not the line range, for those. Use for "where is X documented / which file says Y", or when you want the raw passages to read yourself; use corpus_answer instead when the user wants a cited answer. Searches the libraries that cover the working directory by default. The result is { searched, notSearched, note, hits }: notSearched names registered libraries that were out of scope here (pass all: true, or corpus: "<id>", to reach them). Quote the file and lines you rely on.`,
    inputSchema: { query: z.string().min(2), corpus: z.string().optional(), k: z.number().int().min(1).max(20).optional(), all: allField, cwd: cwdField, lexical: z.boolean().optional().describe("Match on words only (faster; skips the semantic search). Default false"), exclude: excludeField }
  }, async ({ query, corpus, k, all, cwd, lexical, exclude }) => json(await readOp("search", { query, ...corpus ? { corpus } : {}, ...k ? { k } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {}, ...lexical ? { lexical } : {}, ...exclude?.length ? { exclude } : {} })));
  server.registerTool("corpus_answer", {
    description: `Answer a question about the user's own documents (their SOPs, notes, project docs, the nexus-cortex docs) with numbered citations to source files and lines; for Word, Excel and PDF files the citation is the page or the sheet and cell range ("Manual.pdf, p.7", "Parts.xlsx \u203A Parts!A12:F18"). Use it FIRST for any "what do our documents say about X" question, before grepping files. The answer ends with the libraries searched and not searched (out of scope here: pass all: true, or corpus: "<id>"). Relay the [n] sources; if nothing matches, say which libraries were searched.`,
    inputSchema: { query: z.string().min(2), corpus: z.string().optional(), k: z.number().int().min(1).max(20).optional(), all: allField, cwd: cwdField, exclude: excludeField }
  }, async ({ query, corpus, k, all, cwd, exclude }) => json(await readOp("answer", { query, ...corpus ? { corpus } : {}, ...k ? { k } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {}, ...exclude?.length ? { exclude } : {} })));
  let graphCfg;
  try {
    graphCfg = scoped ? scoped.cfg : loadConfig(env, process.cwd(), void 0, allowed);
  } catch {
    graphCfg = void 0;
  }
  if (graphCfg && graphActive(graphCfg, env)) {
    const missing = { isError: true, content: [{ type: "text", text: "Give an id (the id of an entity a search returned) or a name." }] };
    server.registerTool("corpus_entity", {
      description: "Look up one thing the entity graph of a library knows: a defined term, a standard, a document or part number, a heading, by id (as returned in a search result's graph) or by name (a name, an alias or an abbreviation). Returns the entity, what it is connected to, the documents that mention it and where (heading and lines). The graph is made by rules at index time (no model): it finds what the text names, not what it means. Searches the libraries that cover the working directory by default.",
      inputSchema: { id: z.string().min(3).max(300).optional().describe('The id of an entity (for example "handbook:term:pin-gauge")'), name: z.string().min(2).max(300).optional().describe("A name, alias or abbreviation (used when no id is given)"), corpus: z.string().optional(), all: allField, cwd: cwdField }
    }, async ({ id, name, corpus, all, cwd }) => !id && !name ? missing : json(await readOp("entity", { query: "", ...id ? { id } : {}, ...name ? { name } : {}, ...corpus ? { corpus } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {} })));
    server.registerTool("corpus_related", {
      description: `The things the entity graph finds in a document or one passage of it, and the other documents that share them. document is "<library>:<path inside the library>" (as in a search result's related list) or the path alone; add ":<line>" or ":<first>-<last>" to name one passage. Made by rules at index time (no model).`,
      inputSchema: { document: z.string().min(1).max(600), corpus: z.string().optional(), all: allField, cwd: cwdField }
    }, async ({ document, corpus, all, cwd }) => json(await readOp("related", { query: "", document, ...corpus ? { corpus } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {} })));
  }
  if (readOnly) return server;
  if (!allowed) server.registerTool("corpus_add", {
    description: "Add a document library: set up a library on a folder (directory) the user names, so corpus_search and corpus_answer can use its Markdown, text and HTML files and, once extracted, its Word (.docx), Excel (.xlsx), PDF and CSV files (a PDF scan without a text layer is not read: OCR is not available in this version). ALWAYS call it first with dry_run: true and show the user the counts (files, passages, what was skipped), and only add it for real after they agree. It only reads documents and writes the librarian's own config and index (secret-looking files, symlinks and ignored folders are skipped). The result's scopeNote says where the library will be searched from (by default only when the user works inside that directory): relay it to the user.",
    inputSchema: {
      path: z.string().min(1).describe("The directory that holds the documents (absolute, or relative to the working directory)"),
      id: z.string().optional().describe("Short id for the corpus (default: derived from the directory name)"),
      title: z.string().optional(),
      dry_run: z.boolean().optional().describe("Preview only: count what would be indexed and write nothing"),
      force: z.boolean().optional().describe("Allow a very large directory (over 5,000 files or 200 MB of text) after the user confirmed"),
      project: z.boolean().optional().describe("Register it in <directory>/.cortex/corpora.json instead of the user's global config"),
      everywhere: z.boolean().optional().describe("Make it answer from every directory (a company-wide library such as SOPs). Default: it answers only when the user works inside that directory")
    }
  }, async ({ path: p, id, title, dry_run, force, project, everywhere }) => {
    try {
      const s = await addCorpus({ path: p, env, ...id ? { id } : {}, ...title ? { title } : {}, ...dry_run ? { dryRun: true } : {}, ...force ? { force: true } : {}, ...project ? { scope: "project" } : {}, ...everywhere ? { everywhere: true } : {} });
      return safe({ ...s, summary: formatSetupSummary(s), scopeNote: scopeNote(s).map((l) => l.trim()), next: s.dryRun ? s.overCap ? "Over the size limit: ask the user whether to narrow the directory or confirm with force: true." : "Show these counts to the user and ask before adding it for real (call corpus_add again without dry_run)." : s.everywhere ? "The corpus is ready and is searched from every directory." : 'The corpus is ready, but it is searched by default only from inside that directory: tell the user, and offer corpus_scope with everywhere: true if they want it searched from anywhere (all: true / corpus: "<id>" also reach it).' });
    } catch (e) {
      return fail(e);
    } finally {
      if (!dry_run) invalidate();
    }
  });
  if (!allowed) server.registerTool("corpus_remove", {
    description: "Remove a corpus from the library. It never deletes the user's documents; delete_index also deletes the librarian's own index for it. Ask the user before removing. The built-in docs cannot be removed.",
    inputSchema: { id: z.string().min(1), delete_index: z.boolean().optional() }
  }, async ({ id, delete_index }) => {
    try {
      return safe(await removeCorpus(id, { env, ...delete_index ? { deleteIndex: true } : {} }));
    } catch (e) {
      return fail(e);
    } finally {
      invalidate();
    }
  });
  server.registerTool("corpus_refresh", {
    description: "Re-index one corpus (or every corpus when id is omitted) after its documents changed; only changed files are re-read, and new or changed Word, Excel, PDF and CSV files are extracted (a search never extracts them; this can take minutes on a large folder). It only reads documents and writes the librarian's own index.",
    inputSchema: { id: z.string().optional() }
  }, async ({ id }) => {
    try {
      const r = await refreshCorpus(id, { env, ...allowed ? { allowedCorpora: allowed } : {} });
      return safe({ refreshed: r, summary: r.map(formatRefresh).join("\n") });
    } catch (e) {
      return fail(e);
    } finally {
      invalidate();
    }
  });
  if (!allowed) server.registerTool("corpus_scope", {
    description: "Change where an EXISTING library is searched from (its scope), without removing and re-adding it: everywhere: true = from every directory (a company-wide library); everywhere: false = only from inside its own folder. Ask the user first. Only the librarian's own config changes.",
    inputSchema: { id: z.string().min(1), everywhere: z.boolean() }
  }, async ({ id, everywhere }) => {
    try {
      return safe(await setCorpusScope(id, everywhere, { env }));
    } catch (e) {
      return fail(e);
    } finally {
      invalidate();
    }
  });
  return server;
}

export {
  createLibrarianMCP
};
//# sourceMappingURL=chunk-QXM3K6YR.js.map
