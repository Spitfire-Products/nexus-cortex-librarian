import {
  PROBE_QUERY,
  compareRevision,
  copyMeta,
  degradedSentence,
  doctorExitCode,
  doctorReport,
  doctorReportAsync,
  doctorScope,
  documentsCsv,
  evaluate,
  evaluateAsync,
  formatDoctor,
  formatDocuments,
  formatLevel,
  formatStatus,
  levelOf,
  libraryStatus,
  listDocuments,
  loadCases,
  metaFieldsOf,
  parseCases,
  poolFor,
  refineBy,
  sortDocuments
} from "./chunk-M2Q6GOQU.js";
import {
  createLibrarianMCP
} from "./chunk-MCBNGSOU.js";
import {
  BATCH_MAX,
  DEFAULT_LOCK_WAIT_SEC,
  HEARTBEAT_MS,
  LOCK_FILE,
  LibraryBusyError,
  METRIC_COMPATIBLE,
  NO_FREE_EQUIVALENT,
  NO_RASTERISER,
  NO_REPLY,
  PAGE_MAX_ATTEMPTS,
  PAGE_MAX_TOKENS,
  PageReadError,
  REFUSED_PATHS,
  RenderError,
  STALE_MS,
  SetupError,
  acquireLibraryLock,
  addCorpus,
  askPage,
  canReadPdf,
  cleanPageText,
  convertMany,
  convertToPdf,
  converterEnv,
  deriveId,
  describeScope,
  embeddedStandsFor,
  findPdftoppm,
  findSoffice,
  fontNamesOfDocx,
  fontReport,
  formatFontReport,
  formatFontReportLines,
  formatMetaReport,
  formatMetaSummary,
  formatPageReadPlan,
  formatPageReadSummary,
  formatPdfCopyReport,
  formatPdfCopySummary,
  formatRefresh,
  formatScope,
  formatScopeChange,
  formatSetupSummary,
  formatVisionReport,
  installPlaces,
  isConnectionLevel,
  isReadOnly,
  isResolved,
  lockPath,
  lockWaitSec,
  mapPassagesToPages,
  mergeOcrPages,
  metaCorpus,
  metaReport,
  normalizeForMatch,
  ocrSection,
  pageReadCorpus,
  pageReadDir,
  pageReadPlan,
  pageReadReport,
  pdfCopyCorpus,
  pdfCopyReport,
  pdfFontNames,
  pdfNoTextPages,
  pdftoppmVersion,
  pngSize,
  probeEndpoint,
  readPageFile,
  readPdfPages,
  refreshCorpus,
  registryPath,
  removeCorpus,
  renderPage,
  resolveFont,
  scopeNote,
  setCorpusScope,
  sofficeVersion,
  stripOcrPages,
  tokenize as tokenize2,
  validateRoot,
  withLibraryLock
} from "./chunk-5YVJCDDR.js";
import "./chunk-AW2PJDLP.js";
import {
  BUILTIN_CORPUS_ID,
  Bm25,
  DEFAULT_BATCH,
  DEFAULT_INDEX_TIMEOUT_MS,
  DEFAULT_QUERY_TIMEOUT_MS,
  DEFAULT_SEMANTIC_MIN,
  DEFAULT_SGREP_TIMEOUT_MS,
  DEFAULT_VISION_PROMPT,
  EmbedError,
  LibrarianError,
  PAGE_READ_FORMAT_VERSION,
  PDF_COPY_DEFAULT_TIMEOUT_SEC,
  PDF_COPY_WORD_EXTENSIONS,
  VECTORS_BIN,
  VECTORS_META,
  VISION_DEFAULTS,
  answer,
  applySgrepPath,
  buildIndex,
  buildIndexAsync,
  builtinCorpus,
  builtinCorpusDir,
  chunkKey,
  chunkText,
  cleanPdfCopyBlock,
  cleanVisionBlock,
  compileMetaFilter,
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
  isPrivateHost,
  l2normalize,
  listFiles,
  loadConfig,
  loadConfigFile,
  mergeConfigs,
  mergePdfCopyBlocks,
  mergeVisionBlocks,
  neuralHealth,
  neuralReport,
  normalizeAllowList,
  openAt,
  openLibrary,
  packageDir,
  pageKeyOf,
  parseMetaFlags,
  pdfCopyDir,
  pdfCopyPathFor,
  pdfCopyView,
  planJson,
  planSearch,
  probeNeural,
  quantizeInt8,
  readVectors,
  resetNeuralHealth,
  resetSemanticHealth,
  resolveEmbedding,
  resolvePdfCopy,
  resolveScope,
  resolveVision,
  restrictConfig,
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
  validateMetaFilter,
  vectorCompat,
  writeVectors
} from "./chunk-VKTLBHS3.js";
import {
  DEFAULT_CLASS_MAP,
  DEFAULT_EXCLUDES,
  DEFAULT_FIELDS,
  DEFAULT_FIELD_NAMES,
  DEFAULT_SOURCES,
  DEFAULT_STATUS_MAP,
  MAX_CANDIDATE_BYTES,
  MAX_CANDIDATE_FILES,
  MAX_FILE_BYTES,
  READER_VERSION,
  SETUP_DEFAULT_EXTENSIONS,
  acceptValue,
  cleanMetadataBlock,
  comparable,
  compileGitignore,
  defaultMetadata,
  findDate,
  interpretSources,
  isPlaceholder,
  isSecretLike,
  mergeMetadataBlocks,
  metaFieldNames,
  metaFound,
  normLabel,
  normalizeDate,
  normalizeRevision,
  readBlocks,
  readHeaderBlock,
  readSidecar,
  resolveBlocks,
  resolveMetadata,
  scanDirectory,
  textToBlocks
} from "./chunk-GWO4SI2K.js";
import "./chunk-7KO66BL4.js";
import "./chunk-3SYJYB7Y.js";
import "./chunk-KFCLSDCC.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-5N6NSZWG.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-KZNICVLK.js";
import "./chunk-6ECWOCN7.js";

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
  if (r["perDocument"] !== void 0) {
    if (typeof r["perDocument"] !== "number" || !Number.isInteger(r["perDocument"]) || r["perDocument"] < 1) throw invalid("perDocument must be a whole number of at least 1.");
    out.perDocument = Math.min(r["perDocument"], 20);
  }
  if (r["filter"] !== void 0) {
    const f = r["filter"];
    if (typeof f !== "object" || f === null || Array.isArray(f)) throw invalid("filter must be an object.");
    const c = f["corpora"];
    if (c !== void 0) {
      if (!Array.isArray(c) || c.some((x) => typeof x !== "string")) throw invalid("filter.corpora must be an array of library ids.");
      out.corpora = [...c];
    }
    const m = f["meta"];
    if (m !== void 0) out.meta = m;
  }
  if (out.corpus !== void 0 && out.corpora !== void 0) throw invalid("give corpus or filter.corpora, not both.");
  return out;
}
var copyLoc = (l) => ({ ...l.page !== void 0 ? { page: l.page } : {}, ...l.pageEnd !== void 0 ? { pageEnd: l.pageEnd } : {}, ...l.headingPath ? { headingPath: [...l.headingPath] } : {}, ...l.sheet !== void 0 ? { sheet: l.sheet } : {}, ...l.range !== void 0 ? { range: l.range } : {}, ...l.ocr ? { ocr: true } : {}, ...l.ocr && l.readBy ? { readBy: l.readBy } : {}, ...l.pageSource ? { pageSource: l.pageSource } : {}, ...l.pageApprox ? { pageApprox: true } : {}, ...l.kind ? { kind: l.kind } : {}, src: l.src });
var copyOpen = (o) => ({ path: o.path, ...o.page !== void 0 ? { page: o.page } : {}, ...o.sheet !== void 0 ? { sheet: o.sheet } : {}, ...o.range !== void 0 ? { range: o.range } : {}, hint: o.hint, ...o.kind ? { kind: o.kind } : {}, ...o.original !== void 0 ? { original: o.original } : {} });
var textCite = (rel, heading, start, end) => heading ? `${rel} \u203A ${heading}` : `${rel}, lines ${start}-${end}`;
var toHit = (h) => ({ n: h.n, corpus: h.corpus, file: h.file, rel: h.rel, heading: h.heading, start: h.start, end: h.end, text: h.text, score: h.score, docKey: h.rel, via: [...h.via], cover: h.cover, ...h.loc ? { loc: copyLoc(h.loc) } : {}, cite: h.cite ?? textCite(h.rel, h.heading, h.start, h.end), ...h.open ? { open: copyOpen(h.open) } : {}, ...h.alsoIn?.length ? { alsoIn: [...h.alsoIn] } : {}, ...h.meta ? { meta: copyMeta(h.meta) } : {} });
var toSource = (s) => ({ n: s.n, rel: s.rel, heading: s.heading, start: s.start, end: s.end, ...s.loc ? { loc: copyLoc(s.loc) } : {}, cite: s.cite ?? textCite(s.rel, s.heading, s.start, s.end), ...s.open ? { open: copyOpen(s.open) } : {} });
var toNotExtracted = (p) => p.length ? { notExtracted: p.map((x) => ({ corpus: x.corpus, pending: x.pending, total: x.total })) } : {};
function originalOfCopy(lib, copies, real) {
  const rel = path.relative(copies, real).replace(/\.pdf$/i, "");
  if (!rel || rel.split(path.sep)[0] === "_external") return void 0;
  for (const r of [...lib.root ? [lib.root] : [], ...lib.paths]) {
    const c = path.join(r, rel);
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {
    }
  }
  return void 0;
}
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
  const engine = (p, scope, meta) => {
    const refine = refineBy(p.dedupe, p.perDocument);
    return { ...scope, ...p.k ? { k: p.k } : {}, ...p.lexical ? { lexical: true } : {}, ...meta ? { meta } : {}, ...refine ? { pool: poolFor(p.k ?? 6, p.perDocument), refine } : {} };
  };
  const target = (cfg, p) => {
    const names = p.corpus !== void 0 ? [p.corpus] : p.corpora;
    if (!names) return cfg;
    const visible = new Set(cfg.corpora.map((c) => c.id));
    for (const n of names) if (!visible.has(n)) throw unknownCorpusError(n, cfg);
    return restrictConfig(cfg, names);
  };
  const scopeOf = (p) => ({ ...p.all ? { all: true } : {}, ...cwd ? { cwd } : {} });
  const metaOf = (cfg, ids, p) => {
    if (p.meta === void 0) return void 0;
    const f = metaFieldsOf(cfg, cfg.corpora.filter((c) => ids.includes(c.id)));
    return validateMetaFilter(p.meta, f.names, "filter.meta", f.dates);
  };
  return {
    list: () => guard(() => {
      const cfg = current();
      const st = new Map(libraryStatus(here(), { env, light: true }, cfg).libraries.map((l) => [l.id, l]));
      return cfg.corpora.map((c) => {
        const s = st.get(c.id);
        const rm = resolveMetadata(cfg, c);
        return { id: c.id, title: c.title ?? c.id, paths: [...c.paths], ...c.root ? { root: c.root } : {}, ...c.builtin ? { builtin: true } : {}, inScope: s.inScope, everywhere: s.everywhere, files: s.files, chunks: s.passages, lastIndexed: s.lastIndexed, level: s.level, levelNote: s.levelNote, ...c.sensitive === true ? { sensitive: true } : {}, ...s.vision ? { vision: { state: s.vision.state === "configured" || s.vision.state === "ready" || s.vision.state === "unreachable" ? "on" : s.vision.state, ...s.vision.host ? { host: s.vision.host } : {}, ...s.vision.private !== void 0 ? { private: s.vision.private } : {}, ...s.vision.model ? { model: s.vision.model } : {}, ...s.vision.reason ? { reason: s.vision.reason } : {} } } : {}, ...rm ? { metadata: { sources: [...rm.sources], fields: rm.fields.map((f) => f.name), ...rm.problems.length ? { problems: [...rm.problems] } : {} } } : {} };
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
      const meta = metaOf(scoped, plan.searched.map((e) => e.id), p);
      const found = await lib.searchAsync(q, engine(p, scope, meta));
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
      const meta = metaOf(scoped, lib.plan(scope).searched.map((e) => e.id), p);
      const r = await lib.ask(q, engine(p, scope, meta));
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
      const store = storeRoot(cfg, env);
      const copies = canon(pdfCopyDir(store, lib.id));
      const roots = [...lib.root ? [lib.root] : [], ...lib.paths].map(canon);
      const real = canon(src);
      const inCopies = real !== copies && isInside(copies, real);
      if (!inCopies && !roots.some((r) => isInside(r, real))) throw invalid(`That hit does not belong to library "${lib.id}".`);
      if (rawLoc) {
        const l = rawLoc;
        const num = (x) => typeof x === "number" && Number.isFinite(x) ? x : void 0;
        const str = (x) => typeof x === "string" ? x : void 0;
        const loc = { src, ...num(l["page"]) !== void 0 ? { page: num(l["page"]) } : {}, ...num(l["pageEnd"]) !== void 0 ? { pageEnd: num(l["pageEnd"]) } : {}, ...Array.isArray(l["headingPath"]) ? { headingPath: l["headingPath"].filter((x) => typeof x === "string") } : {}, ...str(l["sheet"]) !== void 0 ? { sheet: str(l["sheet"]) } : {}, ...str(l["range"]) !== void 0 ? { range: str(l["range"]) } : {}, ...l["pageSource"] === "pdf-copy" || l["pageSource"] === "word" ? { pageSource: l["pageSource"] } : {}, ...l["pageApprox"] === true ? { pageApprox: true } : {} };
        if (loc.pageSource === "pdf-copy" && loc.page !== void 0) {
          const copy = inCopies ? src : pdfCopyPathFor(lib, store, src);
          const { original: _o, ...bare } = openAt(loc, copy);
          void _o;
          const original = inCopies ? originalOfCopy(lib, copies, real) : src;
          return { ...copyOpen({ ...bare, ...original !== void 0 ? { original } : {} }), ...loc.headingPath?.length ? { headingPath: [...loc.headingPath] } : {} };
        }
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
      const m = r.metadata;
      const pc = r.pdfCopy;
      const pr = r.pageRead;
      return { id: r.id, files: r.files, extracted, unchanged: Math.max(0, r.reused - extracted), chunks: r.chunks, unreadable: noText + (r.skipped?.unreadable ?? 0), ms: r.ms, ...m ? { metadata: { documents: m.documents, read: m.read, withPlaceholders: m.withPlaceholders, withoutBlock: m.withoutBlock, unchanged: m.unchanged, opened: m.opened, ...m.problems?.length ? { problems: [...m.problems] } : {} } } : {}, ...pc ? { pdfCopy: { words: pc.words, rendered: pc.rendered, converted: pc.converted, unchanged: pc.unchanged, failed: pc.failed, gaveUp: pc.gaveUp, absent: pc.absent, pending: pc.pending, mapped: pc.mapped, passages: pc.passages, approx: pc.approx, converter: pc.converter.state, batches: pc.batches, ...pc.fonts ? { fonts: { state: pc.fonts.state, checked: pc.fonts.checked, unresolved: pc.fonts.unresolved.map((u) => ({ ...u })), ...pc.fonts.installable ? { installable: pc.fonts.installable.map((u) => ({ ...u })) } : {}, ...pc.fonts.needsAlias ? { needsAlias: pc.fonts.needsAlias.map((u) => ({ ...u })) } : {}, ...pc.fonts.noFreeEquivalent ? { noFreeEquivalent: pc.fonts.noFreeEquivalent.map((u) => ({ ...u })) } : {}, ...pc.fonts.notKnown ? { notKnown: pc.fonts.notKnown.map((u) => ({ ...u })) } : {}, ...pc.fonts.reason ? { reason: pc.fonts.reason } : {} } } : {}, ...pc.problems?.length ? { problems: [...pc.problems] } : {} } } : {}, ...pr ? { pageRead: { state: pr.state, ...pr.host ? { host: pr.host } : {}, ...pr.private !== void 0 ? { private: pr.private } : {}, ...pr.model ? { model: pr.model } : {}, ...pr.reason ? { reason: pr.reason } : {}, files: pr.files, pagesNoText: pr.pagesNoText, sent: pr.sent, accepted: pr.accepted, read: pr.read, cached: pr.cached, failed: pr.failed, gaveUp: pr.gaveUp, skipped: pr.skipped, deferred: pr.deferred, blank: pr.blank, unsure: pr.unsure, unreadable: pr.unreadable, rasteriser: pr.rasteriser, ...pr.stopped ? { stopped: pr.stopped } : {}, seconds: pr.seconds } } : {} };
    }),
    doctor: (id) => guard(async () => {
      if (id !== void 0 && (typeof id !== "string" || id === "")) throw invalid("doctor() takes a library id (a non-empty string) or nothing.");
      const cfg = current();
      if (id !== void 0 && !cfg.corpora.some((c) => c.id === id)) throw unknownCorpusError(id, cfg);
      const read = filesRead();
      return doctorReportAsync(cfg, { env, ...cwd ? { cwd } : {}, ...id !== void 0 ? { corpus: id } : {}, ...read ? { configRead: read } : {} });
    }),
    documents: (corpusId, o) => guard(() => {
      if (corpusId !== void 0 && (typeof corpusId !== "string" || corpusId === "")) throw invalid("documents() takes a library id (a non-empty string) or nothing.");
      if (o !== void 0 && (typeof o !== "object" || o === null || Array.isArray(o))) throw invalid("options must be an object.");
      const opt = o ?? {};
      if (opt["all"] !== void 0 && typeof opt["all"] !== "boolean") throw invalid("all must be true or false.");
      const cfg = current();
      if (corpusId !== void 0 && !cfg.corpora.some((c) => c.id === corpusId)) throw unknownCorpusError(corpusId, cfg);
      const lib = openLibrary(cfg, env);
      const plan = lib.plan({ ...corpusId !== void 0 ? { corpus: corpusId } : {}, ...opt["all"] === true ? { all: true } : {}, ...cwd ? { cwd } : {} });
      const libs = cfg.corpora.filter((c) => plan.searched.some((e) => e.id === c.id));
      const f = metaFieldsOf(cfg, libs);
      let filter;
      if (opt["filter"] !== void 0) {
        const fr = opt["filter"];
        if (typeof fr !== "object" || fr === null || Array.isArray(fr)) throw invalid("filter must be an object.");
        if (fr["meta"] !== void 0) filter = { meta: validateMetaFilter(fr["meta"], f.names, "filter.meta", f.dates) };
      }
      const sort = opt["sort"];
      if (sort !== void 0 && typeof sort !== "string" && (typeof sort !== "object" || sort === null || Array.isArray(sort))) throw invalid("sort must be a field name or { by, dir }.");
      return listDocuments(cfg, libs, env, { ...filter ? { filter } : {}, ...sort !== void 0 ? { sort } : {} });
    })
  };
}
export {
  BATCH_MAX,
  BUILTIN_CORPUS_ID,
  Bm25,
  CONTRACT_VERSION,
  DEFAULT_BATCH,
  DEFAULT_CLASS_MAP,
  DEFAULT_EXCLUDES,
  DEFAULT_FIELDS,
  DEFAULT_FIELD_NAMES,
  DEFAULT_INDEX_TIMEOUT_MS,
  DEFAULT_LOCK_WAIT_SEC,
  DEFAULT_QUERY_TIMEOUT_MS,
  DEFAULT_SEMANTIC_MIN,
  DEFAULT_SGREP_TIMEOUT_MS,
  DEFAULT_SOURCES,
  DEFAULT_STATUS_MAP,
  DEFAULT_VISION_PROMPT,
  EmbedError,
  HEARTBEAT_MS,
  LOCK_FILE,
  LibrarianError,
  LibraryBusyError,
  MAX_CANDIDATE_BYTES,
  MAX_CANDIDATE_FILES,
  MAX_FILE_BYTES,
  METRIC_COMPATIBLE,
  NO_FREE_EQUIVALENT,
  NO_RASTERISER,
  NO_REPLY,
  PAGE_MAX_ATTEMPTS,
  PAGE_MAX_TOKENS,
  PAGE_READ_FORMAT_VERSION,
  PDF_COPY_DEFAULT_TIMEOUT_SEC,
  PDF_COPY_WORD_EXTENSIONS,
  PROBE_QUERY,
  PageReadError,
  READER_VERSION,
  REFUSED_PATHS,
  RenderError,
  SETUP_DEFAULT_EXTENSIONS,
  STALE_MS,
  SetupError,
  VECTORS_BIN,
  VECTORS_META,
  VISION_DEFAULTS,
  acceptValue,
  acquireLibraryLock,
  addCorpus,
  answer,
  applySgrepPath,
  askPage,
  buildIndex,
  buildIndexAsync,
  builtinCorpus,
  builtinCorpusDir,
  canReadPdf,
  chunkKey,
  chunkText,
  cleanMetadataBlock,
  cleanPageText,
  cleanPdfCopyBlock,
  cleanVisionBlock,
  comparable,
  compareRevision,
  compileGitignore,
  compileMetaFilter,
  configFiles,
  convertMany,
  convertToPdf,
  converterEnv,
  createLibrarian,
  createLibrarianMCP,
  defaultMetadata,
  degradedSentence,
  deriveId,
  describePlan,
  describeScope,
  doctorExitCode,
  doctorReport,
  doctorReportAsync,
  doctorScope,
  documentsCsv,
  embedIndex,
  embedQuery,
  embedTexts,
  embeddedStandsFor,
  embeddingKilled,
  engineOf,
  evaluate,
  evaluateAsync,
  extractiveAnswer,
  findDate,
  findPdftoppm,
  findSoffice,
  fontNamesOfDocx,
  fontReport,
  formatAnswer,
  formatDoctor,
  formatDocuments,
  formatFontReport,
  formatFontReportLines,
  formatLevel,
  formatMetaReport,
  formatMetaSummary,
  formatPageReadPlan,
  formatPageReadSummary,
  formatPdfCopyReport,
  formatPdfCopySummary,
  formatRefresh,
  formatScope,
  formatScopeChange,
  formatSetupSummary,
  formatSgrep,
  formatStatus,
  formatVisionReport,
  installPlaces,
  interpretSources,
  isConnectionLevel,
  isInside,
  isPlaceholder,
  isPrivateHost,
  isReadOnly,
  isResolved,
  isSecretLike,
  l2normalize,
  levelOf,
  libraryStatus,
  listDocuments,
  listFiles,
  loadCases,
  loadConfig,
  loadConfigFile,
  lockPath,
  lockWaitSec,
  mapPassagesToPages,
  mergeConfigs,
  mergeMetadataBlocks,
  mergeOcrPages,
  mergePdfCopyBlocks,
  mergeVisionBlocks,
  metaCorpus,
  metaFieldNames,
  metaFound,
  metaReport,
  neuralHealth,
  neuralReport,
  normLabel,
  normalizeAllowList,
  normalizeDate,
  normalizeForMatch,
  normalizeRevision,
  ocrSection,
  openLibrary,
  packageDir,
  pageKeyOf,
  pageReadCorpus,
  pageReadDir,
  pageReadPlan,
  pageReadReport,
  tokenize2 as pageWords,
  parseCases,
  parseMetaFlags,
  pdfCopyCorpus,
  pdfCopyDir,
  pdfCopyPathFor,
  pdfCopyReport,
  pdfCopyView,
  pdfFontNames,
  pdfNoTextPages,
  pdftoppmVersion,
  planJson,
  planSearch,
  pngSize,
  poolFor,
  probeEndpoint,
  probeNeural,
  quantizeInt8,
  readBlocks,
  readHeaderBlock,
  readPageFile,
  readPdfPages,
  readSidecar,
  readVectors,
  refineBy,
  refreshCorpus,
  registryPath,
  removeCorpus,
  renderPage,
  resetNeuralHealth,
  resetSemanticHealth,
  resolveBlocks,
  resolveEmbedding,
  resolveFont,
  resolveMetadata,
  resolvePdfCopy,
  resolveScope,
  resolveVision,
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
  sofficeVersion,
  sortDocuments,
  storeRoot,
  stripOcrPages,
  textToBlocks,
  tokenize,
  validateMetaFilter,
  validateRoot,
  vectorCompat,
  withLibraryLock,
  writeVectors
};
//# sourceMappingURL=index.js.map
