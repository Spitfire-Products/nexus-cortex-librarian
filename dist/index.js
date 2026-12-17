import {
  PROBE_QUERY,
  degradedSentence,
  doctorExitCode,
  doctorReport,
  doctorReportAsync,
  doctorScope,
  evaluate,
  evaluateAsync,
  formatDoctor,
  formatLevel,
  formatStatus,
  levelOf,
  libraryStatus,
  loadCases,
  parseCases
} from "./chunk-OLQFCVID.js";
import {
  createLibrarianMCP
} from "./chunk-WDONHT4Y.js";
import {
  REFUSED_PATHS,
  SetupError,
  addCorpus,
  deriveId,
  describeScope,
  formatRefresh,
  formatScope,
  formatScopeChange,
  formatSetupSummary,
  isReadOnly,
  refreshCorpus,
  registryPath,
  removeCorpus,
  scopeNote,
  setCorpusScope,
  validateRoot
} from "./chunk-JL2I2HGO.js";
import "./chunk-V4TDLEMA.js";
import {
  BUILTIN_CORPUS_ID,
  Bm25,
  DEFAULT_BATCH,
  DEFAULT_EXCLUDES,
  DEFAULT_INDEX_TIMEOUT_MS,
  DEFAULT_QUERY_TIMEOUT_MS,
  DEFAULT_SEMANTIC_MIN,
  DEFAULT_SGREP_TIMEOUT_MS,
  EmbedError,
  LibrarianError,
  MAX_CANDIDATE_BYTES,
  MAX_CANDIDATE_FILES,
  MAX_FILE_BYTES,
  SETUP_DEFAULT_EXTENSIONS,
  VECTORS_BIN,
  VECTORS_META,
  answer,
  applySgrepPath,
  buildIndex,
  buildIndexAsync,
  builtinCorpus,
  builtinCorpusDir,
  chunkKey,
  chunkText,
  compileGitignore,
  configFiles,
  describePlan,
  embedIndex,
  embedQuery,
  embedTexts,
  embeddingKilled,
  engineOf,
  extractiveAnswer,
  formatAnswer,
  formatSgrep,
  isInside,
  isSecretLike,
  l2normalize,
  listFiles,
  loadConfig,
  loadConfigFile,
  mergeConfigs,
  neuralHealth,
  neuralReport,
  normalizeAllowList,
  openAt,
  openLibrary,
  packageDir,
  planJson,
  planSearch,
  probeNeural,
  quantizeInt8,
  readVectors,
  resetNeuralHealth,
  resetSemanticHealth,
  resolveEmbedding,
  resolveScope,
  restrictConfig,
  scanDirectory,
  search,
  searchAsync,
  semanticHealth,
  sgrepBinary,
  sgrepHintOf,
  sgrepResolve,
  sgrepSearch,
  sgrepTimeoutMs,
  storeRoot,
  tokenize,
  unknownCorpusError,
  vectorCompat,
  writeVectors
} from "./chunk-SVHAZDSX.js";
import "./chunk-XVHLTCIY.js";
import "./chunk-XLPLZCPL.js";

// src/api.ts
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
var CONTRACT_VERSION = 1;
var invalid = (message) => new LibrarianError("invalid_argument", message);
function toLibrarianError(e) {
  if (e instanceof LibrarianError) return e;
  if (e instanceof SetupError) {
    return new LibrarianError(e.code === "read-only" ? "read_only" : "failed", e.message);
  }
  return new LibrarianError("failed", `Failed: ${e?.message ?? String(e)}`);
}
async function guard(fn) {
  try {
    return await fn();
  } catch (e) {
    throw toLibrarianError(e);
  }
}
function guardSync(fn) {
  try {
    return fn();
  } catch (e) {
    throw toLibrarianError(e);
  }
}
var MAX_QUERY = 2e3;
function checkQuery(q) {
  if (typeof q !== "string") throw invalid("query must be a string.");
  if (!q.trim()) throw invalid("query must not be empty.");
  if (q.length > MAX_QUERY) throw invalid(`query must be at most ${MAX_QUERY} characters.`);
  return q;
}
function parseOptions(o) {
  if (o === void 0) return { lexical: false, all: false, dedupe: "none" };
  if (typeof o !== "object" || o === null || Array.isArray(o)) throw invalid("options must be an object.");
  const r = o;
  const out = { lexical: false, all: false, dedupe: "none" };
  if (r["k"] !== void 0) {
    if (typeof r["k"] !== "number" || !Number.isInteger(r["k"]) || r["k"] < 1) throw invalid("k must be a whole number of at least 1.");
    out.k = Math.min(r["k"], 20);
  }
  if (r["corpus"] !== void 0) {
    if (typeof r["corpus"] !== "string" || r["corpus"] === "") throw invalid("corpus must be a library id (a non-empty string).");
    out.corpus = r["corpus"];
  }
  if (r["lexical"] !== void 0) {
    if (typeof r["lexical"] !== "boolean") throw invalid("lexical must be true or false.");
    out.lexical = r["lexical"];
  }
  if (r["all"] !== void 0) {
    if (typeof r["all"] !== "boolean") throw invalid("all must be true or false.");
    out.all = r["all"];
  }
  if (r["dedupe"] !== void 0) {
    if (r["dedupe"] !== "none" && r["dedupe"] !== "document" && r["dedupe"] !== "stem") throw invalid("dedupe must be 'none', 'document' or 'stem'.");
    out.dedupe = r["dedupe"];
  }
  if (r["filter"] !== void 0) {
    const f = r["filter"];
    if (typeof f !== "object" || f === null || Array.isArray(f)) throw invalid("filter must be an object.");
    const c = f["corpora"];
    if (c !== void 0) {
      if (!Array.isArray(c) || c.some((x) => typeof x !== "string")) throw invalid("filter.corpora must be an array of library ids.");
      out.corpora = [...c];
    }
  }
  if (out.corpus !== void 0 && out.corpora !== void 0) throw invalid("give corpus or filter.corpora, not both.");
  return out;
}
var copyLoc = (l) => ({ ...l.page !== void 0 ? { page: l.page } : {}, ...l.pageEnd !== void 0 ? { pageEnd: l.pageEnd } : {}, ...l.headingPath ? { headingPath: [...l.headingPath] } : {}, ...l.sheet !== void 0 ? { sheet: l.sheet } : {}, ...l.range !== void 0 ? { range: l.range } : {}, ...l.ocr ? { ocr: true } : {}, src: l.src });
var copyOpen = (o) => ({ path: o.path, ...o.page !== void 0 ? { page: o.page } : {}, ...o.sheet !== void 0 ? { sheet: o.sheet } : {}, ...o.range !== void 0 ? { range: o.range } : {}, hint: o.hint });
var toHit = (h) => ({ n: h.n, corpus: h.corpus, file: h.file, rel: h.rel, heading: h.heading, start: h.start, end: h.end, text: h.text, score: h.score, docKey: h.rel, via: [...h.via], cover: h.cover, ...h.loc ? { loc: copyLoc(h.loc) } : {}, ...h.cite !== void 0 ? { cite: h.cite } : {}, ...h.open ? { open: copyOpen(h.open) } : {}, ...h.alsoIn?.length ? { alsoIn: [...h.alsoIn] } : {} });
var stemOf = (rel) => {
  const x = path.extname(rel);
  return x ? rel.slice(0, -x.length) : rel;
};
function dedupeBy(mode) {
  return (hits) => {
    const first = /* @__PURE__ */ new Map();
    const siblings = /* @__PURE__ */ new Map();
    const order = [];
    for (const h of hits) {
      const key = `${h.corpus}\0${mode === "document" ? h.rel : stemOf(h.rel)}`;
      const kept = first.get(key);
      if (!kept) {
        first.set(key, h);
        order.push(key);
        continue;
      }
      if (mode === "stem" && h.rel !== kept.rel) {
        const l = siblings.get(key) ?? [];
        if (!l.includes(h.rel)) l.push(h.rel);
        siblings.set(key, l);
      }
    }
    return order.map((key) => {
      const h = first.get(key);
      const also = siblings.get(key);
      return also?.length ? { ...h, alsoIn: also } : h;
    });
  };
}
var toSource = (s) => ({ n: s.n, rel: s.rel, heading: s.heading, start: s.start, end: s.end, ...s.loc ? { loc: copyLoc(s.loc) } : {}, ...s.cite !== void 0 ? { cite: s.cite } : {}, ...s.open ? { open: copyOpen(s.open) } : {} });
var toNotExtracted = (p) => p.length ? { notExtracted: p.map((x) => ({ corpus: x.corpus, pending: x.pending, total: x.total })) } : {};
var canon = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
function createLibrarian(opts = {}) {
  if (typeof opts !== "object" || opts === null) throw invalid("options must be an object.");
  const allowed = normalizeAllowList(opts.allowedCorpora);
  const explicit = opts.config;
  const env = opts.env ?? process.env;
  const cwd = opts.cwd;
  const here = () => cwd ?? process.cwd();
  const home = () => env.CORTEX_HOME || env.HOME || os.homedir();
  const given = (p, what) => {
    if (typeof p !== "string" || !p.trim()) throw invalid(`${what} must be a non-empty path.`);
    const t = p.trim();
    return t === "~" || t.startsWith("~/") ? path.join(home(), t.slice(1)) : path.resolve(here(), t);
  };
  if (explicit !== void 0 && opts.configFile !== void 0) throw invalid("give config or configFile, not both.");
  if (explicit !== void 0 && (typeof explicit !== "object" || explicit === null || !Array.isArray(explicit.corpora))) throw invalid("config must be a configuration object with a corpora array.");
  if (opts.isolated !== void 0 && typeof opts.isolated !== "boolean") throw invalid("isolated must be true or false.");
  const hasSource = explicit !== void 0 || opts.configFile !== void 0;
  if (opts.isolated === true && !hasSource) throw invalid("isolated needs a config or a configFile to be isolated to.");
  const isolated = opts.isolated ?? hasSource;
  const sgrepPath = opts.sgrepPath === void 0 ? void 0 : given(opts.sgrepPath, "sgrepPath");
  const fileOf = () => opts.configFile === void 0 ? void 0 : given(opts.configFile, "configFile");
  const base = () => {
    let cfg;
    if (!hasSource) cfg = loadConfig(env, here());
    else {
      const supplied = explicit ?? loadConfigFile(fileOf(), env);
      cfg = isolated ? supplied : mergeConfigs(loadConfig(env, here()), supplied);
    }
    return applySgrepPath(cfg, sgrepPath);
  };
  const filesRead = () => {
    if (!hasSource) return void 0;
    const f = fileOf();
    const own = f && fs.existsSync(f) ? [f] : [];
    return isolated ? own : [...configFiles(env, here()).filter((x) => {
      try {
        return fs.statSync(x).isFile();
      } catch {
        return false;
      }
    }), ...own];
  };
  const current = () => restrictConfig(base(), allowed);
  const engine = (p, scope) => ({ ...scope, ...p.k ? { k: p.k } : {}, ...p.lexical ? { lexical: true } : {}, ...p.dedupe !== "none" ? { pool: Math.min(Math.max(p.k ?? 6, 1) * 3, 60), refine: dedupeBy(p.dedupe) } : {} });
  const target = (cfg, p) => {
    const names = p.corpus !== void 0 ? [p.corpus] : p.corpora;
    if (!names) return cfg;
    const visible = new Set(cfg.corpora.map((c) => c.id));
    for (const n of names) if (!visible.has(n)) throw unknownCorpusError(n, cfg);
    return restrictConfig(cfg, names);
  };
  const scopeOf = (p) => ({ ...p.all ? { all: true } : {}, ...cwd ? { cwd } : {} });
  return {
    list: () => guard(() => {
      const cfg = current();
      const st = new Map(libraryStatus(here(), { env, light: true }, cfg).libraries.map((l) => [l.id, l]));
      return cfg.corpora.map((c) => {
        const s = st.get(c.id);
        return { id: c.id, title: c.title ?? c.id, paths: [...c.paths], ...c.root ? { root: c.root } : {}, ...c.builtin ? { builtin: true } : {}, inScope: s.inScope, everywhere: s.everywhere, files: s.files, chunks: s.passages, lastIndexed: s.lastIndexed, level: s.level, levelNote: s.levelNote, ...c.sensitive === true ? { sensitive: true } : {} };
      });
    }),
    search: (query, o) => guard(async () => {
      const q = checkQuery(query);
      const p = parseOptions(o);
      const cfg = current();
      const scoped = target(cfg, p);
      const lib = openLibrary(scoped, env);
      const scope = scopeOf(p);
      const plan = lib.plan(scope);
      const found = await lib.searchAsync(q, engine(p, scope));
      const better = p.lexical ? null : lib.better(q, found.hits, plan);
      const searched = plan.searched.map((e) => e.id);
      return { query, hits: found.hits.map(toHit), searched, notSearched: plan.notSearched.map((e) => e.id), ...found.note ? { note: found.note } : {}, ...toNotExtracted(lib.pending(plan)), ...better ? { better: { corpus: better.corpus, file: better.rel } } : {} };
    }),
    answer: (query, o) => guard(async () => {
      const q = checkQuery(query);
      const p = parseOptions(o);
      const cfg = current();
      const scoped = target(cfg, p);
      const lib = openLibrary(scoped, env);
      const scope = scopeOf(p);
      const r = await lib.ask(q, engine(p, scope));
      const searched = r.plan.searched.map((e) => e.id);
      const sources = r.answer.sources.map(toSource);
      return { query, answer: { text: r.answer.text, mode: r.answer.mode, sources: r.answer.sources.map(toSource), ...r.answer.note ? { note: r.answer.note } : {} }, sources, hits: r.hits.map(toHit), searched, notSearched: r.plan.notSearched.map((e) => e.id), ...toNotExtracted(lib.pending(r.plan)), ...r.better ? { better: { corpus: r.better.corpus, file: r.better.rel } } : {}, ...r.note ? { note: r.note } : {} };
    }),
    open: (hit) => guardSync(() => {
      if (typeof hit !== "object" || hit === null) throw invalid("open() needs a hit returned by search().");
      const h = hit;
      if (typeof h["corpus"] !== "string" || typeof h["file"] !== "string") throw invalid("open() needs a hit returned by search() (it has no corpus or file).");
      const rawLoc = h["loc"];
      if (rawLoc !== void 0 && (typeof rawLoc !== "object" || rawLoc === null || typeof rawLoc["src"] !== "string")) throw invalid("the hit has a loc without a src.");
      const cfg = current();
      const lib = cfg.corpora.find((c) => c.id === h["corpus"]);
      if (!lib) throw unknownCorpusError(h["corpus"], cfg);
      const src = rawLoc ? String(rawLoc["src"]) : h["file"];
      const roots = [...lib.root ? [lib.root] : [], ...lib.paths].map(canon);
      const real = canon(src);
      if (!roots.some((r) => isInside(r, real))) throw invalid(`That hit does not belong to library "${lib.id}".`);
      if (rawLoc) {
        const l = rawLoc;
        const num = (x) => typeof x === "number" && Number.isFinite(x) ? x : void 0;
        const str = (x) => typeof x === "string" ? x : void 0;
        const loc = { src, ...num(l["page"]) !== void 0 ? { page: num(l["page"]) } : {}, ...num(l["pageEnd"]) !== void 0 ? { pageEnd: num(l["pageEnd"]) } : {}, ...Array.isArray(l["headingPath"]) ? { headingPath: l["headingPath"].filter((x) => typeof x === "string") } : {}, ...str(l["sheet"]) !== void 0 ? { sheet: str(l["sheet"]) } : {}, ...str(l["range"]) !== void 0 ? { range: str(l["range"]) } : {} };
        const o = openAt(loc);
        return { ...copyOpen(o), ...loc.headingPath?.length ? { headingPath: [...loc.headingPath] } : {} };
      }
      const heading = typeof h["heading"] === "string" ? h["heading"] : "";
      const trail = heading ? heading.split(" \u203A ").filter(Boolean) : [];
      const name = path.basename(src);
      const lines = typeof h["start"] === "number" && typeof h["end"] === "number" ? ` (lines ${h["start"]}-${h["end"]})` : "";
      return { path: src, ...trail.length ? { headingPath: trail } : {}, hint: `Open ${name}${trail.length ? ` and find the heading "${trail[trail.length - 1]}"` : ""}${lines}.` };
    }),
    refresh: (id) => guard(async () => {
      if (typeof id !== "string" || id === "") throw invalid("refresh() needs a library id (a non-empty string).");
      const cfg = current();
      if (!cfg.corpora.some((c) => c.id === id)) throw unknownCorpusError(id, cfg);
      let rs;
      try {
        rs = await refreshCorpus(id, { env, config: base(), ...allowed ? { allowedCorpora: allowed } : {} });
      } catch (e) {
        if (e instanceof SetupError && e.code === "not-found") throw unknownCorpusError(id, current());
        throw e;
      }
      const r = rs.find((x) => x.id === id) ?? rs[0];
      if (!r) throw unknownCorpusError(id, current());
      const ex = r.extraction;
      const extracted = ex?.processed ?? 0;
      const noText = Object.entries(ex?.byStatus ?? {}).filter(([s]) => s !== "ok" && s !== "partial").reduce((n, [, v]) => n + v, 0);
      return { id: r.id, files: r.files, extracted, unchanged: Math.max(0, r.reused - extracted), chunks: r.chunks, unreadable: noText + (r.skipped?.unreadable ?? 0), ms: r.ms };
    }),
    doctor: (id) => guard(async () => {
      if (id !== void 0 && (typeof id !== "string" || id === "")) throw invalid("doctor() takes a library id (a non-empty string) or nothing.");
      const cfg = current();
      if (id !== void 0 && !cfg.corpora.some((c) => c.id === id)) throw unknownCorpusError(id, cfg);
      const read = filesRead();
      return doctorReportAsync(cfg, { env, ...cwd ? { cwd } : {}, ...id !== void 0 ? { corpus: id } : {}, ...read ? { configRead: read } : {} });
    })
  };
}
export {
  BUILTIN_CORPUS_ID,
  Bm25,
  CONTRACT_VERSION,
  DEFAULT_BATCH,
  DEFAULT_EXCLUDES,
  DEFAULT_INDEX_TIMEOUT_MS,
  DEFAULT_QUERY_TIMEOUT_MS,
  DEFAULT_SEMANTIC_MIN,
  DEFAULT_SGREP_TIMEOUT_MS,
  EmbedError,
  LibrarianError,
  MAX_CANDIDATE_BYTES,
  MAX_CANDIDATE_FILES,
  MAX_FILE_BYTES,
  PROBE_QUERY,
  REFUSED_PATHS,
  SETUP_DEFAULT_EXTENSIONS,
  SetupError,
  VECTORS_BIN,
  VECTORS_META,
  addCorpus,
  answer,
  applySgrepPath,
  buildIndex,
  buildIndexAsync,
  builtinCorpus,
  builtinCorpusDir,
  chunkKey,
  chunkText,
  compileGitignore,
  configFiles,
  createLibrarian,
  createLibrarianMCP,
  degradedSentence,
  deriveId,
  describePlan,
  describeScope,
  doctorExitCode,
  doctorReport,
  doctorReportAsync,
  doctorScope,
  embedIndex,
  embedQuery,
  embedTexts,
  embeddingKilled,
  engineOf,
  evaluate,
  evaluateAsync,
  extractiveAnswer,
  formatAnswer,
  formatDoctor,
  formatLevel,
  formatRefresh,
  formatScope,
  formatScopeChange,
  formatSetupSummary,
  formatSgrep,
  formatStatus,
  isInside,
  isReadOnly,
  isSecretLike,
  l2normalize,
  levelOf,
  libraryStatus,
  listFiles,
  loadCases,
  loadConfig,
  loadConfigFile,
  mergeConfigs,
  neuralHealth,
  neuralReport,
  normalizeAllowList,
  openLibrary,
  packageDir,
  parseCases,
  planJson,
  planSearch,
  probeNeural,
  quantizeInt8,
  readVectors,
  refreshCorpus,
  registryPath,
  removeCorpus,
  resetNeuralHealth,
  resetSemanticHealth,
  resolveEmbedding,
  resolveScope,
  restrictConfig,
  scanDirectory,
  scopeNote,
  search,
  searchAsync,
  semanticHealth,
  setCorpusScope,
  sgrepBinary,
  sgrepHintOf,
  sgrepResolve,
  sgrepSearch,
  sgrepTimeoutMs,
  storeRoot,
  tokenize,
  validateRoot,
  vectorCompat,
  writeVectors
};
//# sourceMappingURL=index.js.map
