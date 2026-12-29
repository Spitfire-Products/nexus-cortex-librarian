import {
  VERSION,
  formatMetaReport,
  formatOtherTypes,
  formatPdfCopyReport,
  formatUnread,
  formatVisionReport,
  metaReport,
  metaUnread,
  pageReadReport,
  pdfCopyReport,
  probeVisionReport
} from "./chunk-H7L7Z77C.js";
import {
  DEFAULT_LOAD_TIMEOUT_MS,
  DEFAULT_WORD_DEPTH,
  LibrarianError,
  answerReads,
  answerSettings,
  buildIndex,
  chunkKeys,
  coldWaitOf,
  compileMetaFilter,
  configFiles,
  copyNameFor,
  embedParts,
  embedTexts,
  embedderIdentityOf,
  encodeRow,
  engineOf,
  formatGraphReport,
  formatLeftoverGraph,
  formatRerank,
  formatSgrep,
  formatSkippedLinks,
  getLocalEmbedder,
  graphKilled,
  graphReport,
  indexPath,
  isInside,
  isPrivateEndpoint,
  leftoverGraph,
  listFiles,
  loadConfig,
  metaView,
  neuralReport,
  passageContexts,
  pdfCopyDir,
  pdfCopyView,
  poolSettings,
  probeNeural,
  probeRerank,
  readIndexFile,
  readVectors,
  relTo,
  rerankReport,
  resolveEmbedding,
  resolvePdfCopy,
  resolveScope,
  restrictConfig,
  rewriteMeta,
  semanticHealth,
  settingsLabel,
  sgrepHintOf,
  sgrepResolve,
  sgrepSearch,
  sgrepTimeoutMs,
  storeRoot,
  toEmbedError,
  withPool
} from "./chunk-QIXA45G5.js";
import {
  DEFAULT_FIELD_NAMES,
  LEGACY_SETUP_EXTENSIONS,
  resolveMetadata,
  scanDirectory
} from "./chunk-GWO4SI2K.js";
import {
  runtimeTelemetryLine
} from "./chunk-DX5GXZY6.js";
import {
  isExtractExt
} from "./chunk-5BM2ABLE.js";

// src/level.ts
function levelOf(i) {
  if (i.semanticOff) return { level: 1, note: "word matching only: semantic search off for this library" };
  const n = i.neural;
  const usable = !!n && (n.state === "ok" || n.state === "ready" || n.state === "stale");
  const good = [];
  const bad = [];
  if (n) {
    if (usable) good.push(`neural embeddings ${n.state === "ready" ? "ready" : "ok"}${n.state === "stale" ? ` (${(n.total ?? 0) - (n.embedded ?? 0)} of ${n.total ?? 0} passages not embedded yet)` : ""}`);
    else bad.push(`neural embeddings ${n.state}`);
  }
  if (!n || i.engine === "both" || i.engine === "auto" && !usable) (i.sgrep === "ok" || i.sgrep === "installed" ? good : bad).push(i.sgrep === "unextracted" ? "no extracted text yet: run index" : i.sgrep === "empty" ? "no extracted text: its document files hold no text" : `sgrep ${i.sgrep}`);
  return { level: usable ? 2 : 1, note: good.length ? `word matching + ${good.join(" + ")}${bad.length ? `; ${bad.join("; ")}` : ""}` : `word matching only: ${bad.join("; ")}` };
}
var formatLevel = (l) => `level: ${l.level} (${l.note})`;

// src/levelReport.ts
function poolReport(cfg, corpus, env = process.env) {
  const c = withPool(cfg, corpus);
  const own = typeof c.embedding === "object" && c.embedding !== null ? c.embedding : void 0;
  if (c.wordDepth === void 0 && c.fusedDepth === void 0 && own?.depth === void 0 && (cfg.embedding?.depth === void 0 || c.embedding === false)) return void 0;
  const p = poolSettings(c);
  const r = resolveEmbedding(cfg, c, env);
  const used = [];
  const over = (name, v) => {
    if (env[name] === void 0) return v;
    used.push(name);
    return Number(env[name]);
  };
  const wordDepth = over("LIBRARIAN_LEX_DEPTH", p.wordDepth ?? DEFAULT_WORD_DEPTH);
  const neuralDepth = r.kind === "on" ? over("LIBRARIAN_SEM_DEPTH", r.s.depth) : void 0;
  return { wordDepth, ...neuralDepth !== void 0 ? { neuralDepth } : {}, fusedDepth: p.fusedDepth ?? null, ...used.length ? { env: used } : {}, ...p.problems.length ? { problems: p.problems } : {} };
}
function poolLine(p) {
  const parts = [`${p.wordDepth} by words`, ...p.neuralDepth !== void 0 ? [`${p.neuralDepth} by meaning (embedding.depth)`] : [], p.fusedDepth === null ? "no cut of the fused order" : `at most ${p.fusedDepth} of the fused order handed on (a larger k gets k)`];
  return `candidate pool: ${parts.join(", ")}${p.env ? `; set by ${p.env.join(" and ")}` : ""}${p.problems ? `; ${p.problems.join("; ")} (ignored)` : ""}`;
}
var hostOf = (baseUrl) => {
  try {
    return new URL(baseUrl ?? "").hostname.replace(/^\[|\]$/g, "");
  } catch {
    return void 0;
  }
};
function answerLegOf(cfg, c, env = process.env) {
  const leg = answerModeOf(cfg, c, env);
  return cfg.answer ? { ...leg, reads: answerReads(cfg.answer) } : leg;
}
function readsLine(a) {
  const r = a.reads;
  if (!r) return null;
  const parts = [`up to ${r.passages} passages (${r.passagesSet ? "answer.passages" : "the default"}; -k / k of a call wins)`];
  if (a.mode === "model") parts.push(r.maxPassageChars === null ? "each in full" : `each cut to ${r.maxPassageChars} characters`, `at most ${r.maxContextChars} characters together`);
  return `answer reads: ${parts.join(", ")}${r.problems.length ? `; ${r.problems.join("; ")} (ignored)` : ""}`;
}
function answerModeOf(cfg, c, env) {
  const a = cfg.answer;
  if (!a || a.provider !== "openai-compatible") return { mode: "extractive", why: "not-configured", note: "extractive (no answer model configured: the best sentences of the passages, cited; nothing leaves this machine)" };
  const host = hostOf(a.baseUrl);
  if (!a.baseUrl || !a.model || !host) return { mode: "extractive", why: "incomplete", note: 'extractive (the "answer" block needs a baseUrl and a model; until then no model is used)' };
  const set = answerSettings(a);
  if (set.problem) return { mode: "extractive", why: "invalid", problem: set.problem, note: `extractive (${set.problem}; until it is fixed no model is used)` };
  const priv = isPrivateEndpoint(a.baseUrl);
  if (c.sensitive === true && !priv) return { mode: "extractive", why: "sensitive", host, private: false, note: `extractive (this library is marked sensitive and the answer model at ${host} is not on this machine or a private network, so no passage is sent to it)` };
  const keyMissing = !!a.apiKeyEnv && !env[a.apiKeyEnv];
  return { mode: "model", model: a.model, host, private: priv, ...keyMissing ? { keyMissing: true } : {}, note: `model ${a.model}${settingsLabel(set)} at ${host} (${priv ? "this machine or a private network: passages stay inside it" : "NOT a private network: the passages of a question are sent there"})${keyMissing ? `; the variable named in apiKeyEnv (${a.apiKeyEnv}) is not set` : ""}` };
}
function levelDetails(cfg, c, i, env = process.env) {
  const answerLeg = answerLegOf(cfg, c, env);
  const n = i.neural;
  const nOn = !!n && n.state !== "off";
  const usable = nOn && (n.state === "ok" || n.state === "ready" || n.state === "stale");
  const out = [];
  if (i.semanticOff) out.push('semantic search (switched off for this library with "semantic": false)');
  else {
    const sgrepMatters = !nOn || i.engine === "both" || i.engine === "auto" && !usable;
    if (sgrepMatters && i.sgrep === "absent") out.push("sgrep (local semantic search: not installed)");
    if (!i.hasEmbeddingBlock) out.push('neural embeddings (no "embedding" block)');
    else if (n?.state === "off") out.push(`neural embeddings (switched off${n.reason ? `: ${n.reason}` : ""})`);
  }
  if (answerLeg.why === "not-configured") out.push('answer model (no "answer" block: answers are extractive)');
  else if (answerLeg.why === "incomplete") out.push('answer model (the "answer" block needs a baseUrl and a model)');
  else if (answerLeg.why === "invalid") out.push(`answer model (${answerLeg.problem})`);
  else if (answerLeg.why === "sensitive") out.push("answer model (refused for a sensitive library: its endpoint is not on this machine or a private network)");
  return { answerLeg, notConfigured: out, nextLevel: nextLevelOf(i, answerLeg, nOn ? n.state : void 0) };
}
function nextLevelOf(i, a, neural) {
  if (i.semanticOff) return 'remove "semantic": false from this library to use semantic search, then add an "embedding" block for level 2 (README: "Levels, and optional neural embeddings").';
  if (i.level.level === 1) {
    if (!i.hasEmbeddingBlock) return `for level 2 add an "embedding" block pointing at any OpenAI-compatible /v1/embeddings endpoint (local or hosted), then run nexus-librarian index ${i.id}${i.sgrep === "absent" ? "; for local semantic ranking without a model server, install sgrep with `cortex tools install`" : ""} (README: "Levels, and optional neural embeddings").`;
    if (!neural) return 'for level 2 remove the switch that turns the "embedding" block off (see the neural line).';
    if (i.neural?.fix && (neural === "error" || neural === "timeout" || neural === "reindex")) return `for level 2 ${i.neural.fix}.`;
    if (neural === "invalid") return 'for level 2 fix the mistake in the "embedding" block that the neural line names.';
    if (neural === "absent" || neural === "reindex" || neural === "stale") return `for level 2 run nexus-librarian index ${i.id} to build the vectors.`;
    if (i.neural?.local) return neural === "timeout" ? "for level 2 the built-in model must load and answer in time: run nexus-librarian doctor again (LIBRARIAN_LOAD_WAIT_SEC sets how long a command waits for the load)." : "for level 2 the built-in embedder must work: see the neural line, then run nexus-librarian doctor.";
    return "for level 2 the embedding endpoint must answer: check baseUrl, model and apiKeyEnv, then run nexus-librarian doctor.";
  }
  if (a.why === "not-configured") return 'retrieval is at the highest level this package has; add an "answer" block (an OpenAI-compatible chat endpoint) for model-written answers, or keep the extractive answers that need no model.';
  if (a.why === "incomplete") return 'retrieval is at the highest level this package has; the "answer" block needs a baseUrl and a model for model-written answers.';
  if (a.why === "invalid") return `retrieval is at the highest level this package has; ${a.problem} for model-written answers.`;
  if (a.why === "sensitive") return 'retrieval is at the highest level this package has; for a model answer on this sensitive library point the "answer" block at an endpoint on this machine or a private network.';
  if (i.graph) {
    const rr = i.rerank === "on" ? "reranking is on" : i.rerank === "not-working" ? "reranking is configured but not working: see the rerank line" : "no reranking";
    return `none: this is the highest level this package has (${rr}; ${i.graph === "on" ? "the entity graph by rules is on" : "the entity graph is configured but not working: see the graph line"}).`;
  }
  return i.rerank === "on" ? "none: this is the highest level this package has (reranking is on; no entity graph)." : i.rerank === "not-working" ? "none: this is the highest level this package has (reranking is configured but not working: see the rerank line; no entity graph)." : "none: this is the highest level this package has (no reranking and no entity graph).";
}
var plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function summarizeLevels(rows) {
  if (!rows.length) return void 0;
  const at = { "1": rows.filter((r) => r.level === 1).length, "2": rows.filter((r) => r.level === 2).length };
  const level = at["1"] > 0 ? 1 : 2;
  const answers = { extractive: rows.filter((r) => r.answerLeg.mode === "extractive").length, model: rows.filter((r) => r.answerLeg.mode === "model").length, modelOutsidePrivate: rows.filter((r) => r.answerLeg.mode === "model" && r.answerLeg.private === false).length };
  const notConfigured = [];
  for (const r of rows) for (const x of r.notConfigured) {
    const kind = x.replace(/\s*\(.*$/, "");
    if (!notConfigured.some((y) => y.replace(/\s*\(.*$/, "") === kind)) notConfigured.push(x);
  }
  const low = rows.find((r) => r.level === level);
  const notes = new Set(rows.map((r) => r.levelNote));
  const total = rows.length;
  const retrieval = at["2"] === 0 ? `level 1 for ${total === 1 ? "the library" : `all ${total} libraries`}` : at["1"] === 0 ? `level 2 for ${total === 1 ? "the library" : `all ${total} libraries`}` : `level 1 for ${at["1"]} and level 2 for ${at["2"]} of ${plural(total, "library", "libraries")}`;
  const why = notes.size === 1 ? ` (${[...notes][0]})` : "";
  const answer = answers.model === 0 ? `extractive for ${total === 1 ? "the library" : `all ${total}`} (no model)` : answers.extractive === 0 ? `a model for ${total === 1 ? "the library" : `all ${total}`}${answers.modelOutsidePrivate ? `, at an endpoint outside any private network` : ", on this machine or a private network"}` : `a model for ${answers.model} and extractive for ${answers.extractive}${answers.modelOutsidePrivate ? `; the passages of ${answers.modelOutsidePrivate} of the model libraries go to an endpoint outside any private network` : ""}`;
  return { libraries: total, level, atLevel: at, answers, notConfigured, nextLevel: low.nextLevel.split(` index ${low.id}`).join(" index <library>"), text: `This install: retrieval ${retrieval}${why}; answers: ${answer}.` };
}
function formatLevelDetails(d, indent) {
  const lines = [`${indent}answer: ${d.answerLeg.note}`];
  const reads = readsLine(d.answerLeg);
  if (reads) lines.push(`${indent}${reads}`);
  if (d.notConfigured.length) lines.push(`${indent}not configured: ${d.notConfigured.join("; ")}`);
  lines.push(`${indent}next level: ${d.nextLevel}`);
  return lines;
}
function formatLevelSummary(s) {
  if (!s) return [];
  return [s.text, ...s.notConfigured.length ? [`  not configured: ${s.notConfigured.join("; ")}`] : [], `  next level: ${s.nextLevel}`];
}

// src/status.ts
import fs2 from "node:fs";

// src/coverage.ts
import fs from "node:fs";
import path from "node:path";
function extractionCoverage(corpus, storeDir) {
  const idx = readIndexFile(indexPath(storeDir, corpus.id));
  const listed = listFiles(corpus).filter((f) => isExtractExt(path.extname(f)));
  let sourceTooLarge = 0;
  let switchedOff = 0;
  if (corpus.root && !corpus.builtin) {
    try {
      const sc = scanDirectory(corpus.root, { extensions: corpus.extensions ?? [], exclude: corpus.exclude ?? [], enforceCaps: false, ...corpus.extract ? { extract: corpus.extract } : {} });
      sourceTooLarge = sc.skipped.sourceTooLarge;
      switchedOff = Object.values(sc.switchedOff).reduce((a, b) => a + b, 0);
    } catch {
    }
  }
  if (!listed.length && !sourceTooLarge && !switchedOff) return void 0;
  const by = /* @__PURE__ */ new Map();
  const fmt = (ext) => {
    let f = by.get(ext);
    if (!f) {
      f = { ext, files: 0, extracted: 0, partial: 0, empty: 0, protected: 0, failed: {}, skipped: {}, timedOut: 0, pending: 0, pagesNoText: 0, pagesCut: 0, pagesSparse: 0 };
      by.set(ext, f);
    }
    return f;
  };
  for (const f of listed) {
    const ext = path.extname(f).toLowerCase();
    const c = fmt(ext);
    c.files++;
    let st = null;
    try {
      st = fs.statSync(f);
    } catch {
    }
    const e = idx?.files[f];
    if (!e || !e.status || !st || e.mtimeMs !== st.mtimeMs || e.size !== st.size) {
      c.pending++;
      continue;
    }
    const s = e.status;
    if (s === "ok" || s === "partial") {
      c.extracted++;
      if (s === "partial") c.partial++;
    } else if (s === "empty") c.empty++;
    else if (s === "protected") c.protected++;
    else if (s === "timeout") c.timedOut++;
    else if (s.startsWith("failed")) c.failed[s] = (c.failed[s] ?? 0) + 1;
    else c.skipped[s] = (c.skipped[s] ?? 0) + 1;
    if (e.pages) {
      const read = Math.min(e.pageRead?.done ?? 0, e.pages.noText);
      c.pagesNoText += e.pages.noText - read;
      if (read) c.pagesRead = (c.pagesRead ?? 0) + read;
      c.pagesCut += e.pages.cut ?? 0;
      c.pagesSparse += e.pages.sparse ?? 0;
    }
  }
  const formats = [...by.values()].sort((a, b) => a.ext < b.ext ? -1 : 1);
  const unindexedPages = formats.reduce((n, f) => n + f.pagesNoText + f.pagesCut, 0);
  const left = formats.some((f) => f.pending || f.protected || f.empty || f.timedOut || f.partial || Object.keys(f.failed).length || Object.keys(f.skipped).length);
  return { formats, unindexedPages, sourceTooLarge, switchedOff, complete: !left && unindexedPages === 0 && sourceTooLarge === 0 };
}
var sum = (r) => Object.values(r).reduce((a, b) => a + b, 0);
var list = (r) => Object.entries(r).map(([k, n]) => `${n} ${k}`).join(", ");
function formatCoverage(c, indent = "  ") {
  const lines = [];
  for (const f of c.formats) {
    const bits = [`${f.extracted} extracted${f.partial ? ` (${f.partial} partial)` : ""}`];
    if (f.empty) bits.push(`${f.empty} with no text`);
    if (f.protected) bits.push(`${f.protected} password-protected (never opened)`);
    if (sum(f.failed)) bits.push(`${sum(f.failed)} failed (${list(f.failed)})`);
    if (sum(f.skipped)) bits.push(`${sum(f.skipped)} skipped (${list(f.skipped)})`);
    if (f.timedOut) bits.push(`${f.timedOut} stopped at the time limit`);
    if (f.pending) bits.push(`${f.pending} not yet extracted`);
    lines.push(`${indent}${f.ext} ${f.files} ${f.files === 1 ? "file" : "files"}: ${bits.join(", ")}`);
  }
  if (c.sourceTooLarge) lines.push(`${indent}skipped: ${c.sourceTooLarge} over the source size limit (extract.maxFileMB), never opened`);
  if (c.switchedOff) lines.push(`${indent}skipped: ${c.switchedOff} of a format switched off in the configuration (extract.<format>: false)`);
  const noText = c.formats.reduce((n, f) => n + f.pagesNoText, 0);
  const cut = c.formats.reduce((n, f) => n + f.pagesCut, 0);
  const read = c.formats.reduce((n, f) => n + (f.pagesRead ?? 0), 0);
  if (noText) lines.push(`${indent}unindexed pages: ${noText} (no text layer; a scanned page is read only when a "vision" block is on: README "Reading scanned pages (optional)")`);
  if (read) lines.push(`${indent}pages read from the page image: ${read} (read by a model: about 5 percent of words can be wrong; check the passages cited (OCR))`);
  if (cut) lines.push(`${indent}unindexed pages: ${cut} (beyond extract.maxPages; raise it to read them)`);
  const sparse = c.formats.reduce((n, f) => n + (f.pagesSparse ?? 0), 0);
  if (sparse) lines.push(`${indent}pages with very little text: ${sparse} (under 25 characters each; indexed; check whether they are scanned pages)`);
  const pend = c.formats.reduce((n, f) => n + f.pending, 0);
  lines.push(c.complete ? `${indent}coverage: every document file and page is indexed` : `${indent}coverage is NOT complete: ${pend ? `${pend} file${pend === 1 ? "" : "s"} not yet extracted (run nexus-librarian index); ` : ""}answers come only from what was extracted`);
  return lines;
}

// src/status.ts
function indexInfo(file) {
  try {
    const st = fs2.statSync(file);
    const j = JSON.parse(fs2.readFileSync(file, "utf8"));
    const entries = Object.values(j.files ?? {});
    return { files: entries.length, passages: entries.reduce((n, e) => n + (Array.isArray(e?.chunks) ? e.chunks.length : 0), 0), lastIndexed: new Date(typeof j.builtAt === "number" ? j.builtAt : st.mtimeMs).toISOString() };
  } catch {
    return null;
  }
}
function libraryStatus(cwd = process.cwd(), o = {}, cfg) {
  const env = o.env ?? process.env;
  const c = restrictConfig(cfg ?? loadConfig(env, cwd, o.builtinDir), o.allowedCorpora);
  const store = storeRoot(c, env);
  const here = new Set(resolveScope(c, cwd).corpora.map((x) => x.id));
  const rerank = c.rerank ? rerankReport(c, c.corpora, env) : void 0;
  const rerankLeg = rerank ? rerank.state === "configured" ? "on" : "not-working" : void 0;
  const libraries = c.corpora.map((x) => {
    const idx = indexInfo(indexPath(store, x.id));
    let otherTypes;
    if (x.root && !x.builtin && !o.light) {
      try {
        const t = scanDirectory(x.root, { extensions: x.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: x.exclude ?? [], enforceCaps: true, ...x.extract ? { extract: x.extract } : {} }).otherTypes;
        if (Object.keys(t).length) otherTypes = t;
      } catch {
      }
    }
    let extraction;
    if (!o.light) {
      try {
        extraction = extractionCoverage(x, store);
      } catch {
      }
    }
    const hasBlock = !!c.embedding || typeof x.embedding === "object" && x.embedding !== null;
    const neural = hasBlock ? (() => {
      const n = neuralReport(c, x, store, env, Object.values(readIndexFile(indexPath(store, x.id))?.files ?? {}).flatMap((e) => e.chunks));
      return n.state === "none" ? void 0 : n;
    })() : void 0;
    const on = !!neural && neural.state !== "off";
    const hint = sgrepHintOf(x);
    const sg = sgrepResolve(env, hint);
    const lv = levelOf({ semanticOff: x.semantic === false, engine: engineOf(c, x), sgrep: sg.binary ? "installed" : "absent", ...on ? { neural: { state: neural.state, embedded: neural.embedded, total: neural.total } } : {} });
    const graph = graphReport(c, x, store, env);
    const graphLeftover = graph ? void 0 : leftoverGraph(c, x, store, env);
    const graphLeg = graph ? graph.state === "off" || graph.state === "invalid" ? "not-working" : "on" : void 0;
    const detail = levelDetails(c, x, { id: x.id, level: lv, semanticOff: x.semantic === false, engine: engineOf(c, x), sgrep: sg.binary ? "installed" : "absent", hasEmbeddingBlock: hasBlock, ...rerankLeg ? { rerank: rerankLeg } : {}, ...graphLeg ? { graph: graphLeg } : {}, ...neural ? { neural: { ...neural.provider === "local" ? { local: true } : {}, state: neural.state, ...neural.reason ? { reason: neural.reason } : {}, ...neural.fix ? { fix: neural.fix } : {} } } : {} }, env);
    const pdfCopy = o.light ? void 0 : pdfCopyReport(c, x, store, env, false);
    const metadataUnread = o.light ? 0 : metaUnread(c, x, store);
    const pool = poolReport(c, x, env);
    const vision = pageReadReport(c, x, store, env, false, !o.light);
    return { id: x.id, title: x.title ?? x.id, ...x.root ? { root: x.root } : {}, ...x.builtin ? { builtin: true } : {}, inScope: here.has(x.id), everywhere: !x.builtin && (x.everywhere === true || !x.root), files: idx?.files ?? null, passages: idx?.passages ?? null, lastIndexed: idx?.lastIndexed ?? null, ...otherTypes ? { otherTypes } : {}, ...extraction ? { extraction } : {}, ...pdfCopy ? { pdfCopy } : {}, ...metadataUnread ? { metadataUnread } : {}, ...vision ? { vision } : {}, level: lv.level, levelNote: lv.note, answerLeg: detail.answerLeg, notConfigured: detail.notConfigured, nextLevel: detail.nextLevel, ...neural ? { neural } : {}, ...pool ? { pool } : {}, ...graph ? { graph } : {}, ...graphLeftover ? { graphLeftover } : {}, ...hint ? { sgrep: sg } : {} };
  });
  const levelSummary = summarizeLevels(libraries);
  return { cwd, registered: libraries.length, searchedHere: libraries.filter((l) => l.inScope).length, libraries, ...levelSummary ? { levelSummary } : {}, ...rerank ? { rerank } : {} };
}
function formatStatus(r) {
  if (!r.libraries.length) return "No library is registered. Add a folder of documents: nexus-librarian add <folder>";
  const n = r.registered;
  const idW = Math.max(...r.libraries.map((l) => l.id.length));
  const lines = [`${n} ${n === 1 ? "library" : "libraries"} registered; a question from ${r.cwd} searches ${r.searchedHere} of them.`];
  for (const l of r.libraries) {
    if (l.sensitive) {
      lines.push(`  ${l.id.padEnd(idW)}  sensitive  in scope here: ${l.inScope ? "yes" : "no "}`);
      continue;
    }
    const where = l.builtin ? "built-in docs" : l.root ? `root ${l.root}` : "hand-written entry (no root)";
    const idx = l.files === null ? "not indexed yet (built on the first search)" : `${l.files} files, ${l.passages} passages, indexed ${l.lastIndexed}`;
    const ot = formatOtherTypes(l.otherTypes);
    lines.push(`  ${l.id.padEnd(idW)}  in scope here: ${l.inScope ? "yes" : "no "}  everywhere: ${l.builtin ? "no " : l.everywhere ? "yes" : "no "}  ${idx}  (${where})`);
    if (l.extraction) lines.push(...formatCoverage(l.extraction, "    "));
    if (l.metadataUnread) lines.push(`    ${formatUnread(l.id, l.metadataUnread)}`);
    if (l.pdfCopy) for (const t of formatPdfCopyReport(l.id, l.pdfCopy, { converter: false })) lines.push(`    ${t}`);
    if (l.vision) for (const t of formatVisionReport(l.id, l.vision)) lines.push(`    ${t}`);
    if (ot) lines.push(`    ${ot}`);
    if (l.neural) {
      const n2 = l.neural;
      const withReason = n2.state === "off" || n2.state === "invalid" || n2.state === "absent" || n2.state === "reindex" || n2.provider === "local" && n2.state === "error";
      lines.push(`    neural embeddings ${n2.state}${withReason ? `: ${n2.reason ?? ""}` : `: ${n2.embedded} of ${n2.total} passages (${n2.model}${n2.dim ? `, ${n2.dim}-d ${n2.quantize}` : ""}, ${n2.host}); ${n2.provider === "local" ? "the model is not loaded here" : "the endpoint is not probed here"} (nexus-librarian doctor)`}`);
      if (n2.provider === "local" && n2.fix && n2.state !== "ready") lines.push(`      fix: ${n2.fix}`);
      if (n2.local?.runtimeTelemetry) lines.push(`      ${runtimeTelemetryLine(n2.local.runtimeTelemetry)}`);
    }
    if (l.pool) lines.push(`    ${poolLine(l.pool)}`);
    if (l.graph) lines.push(...formatGraphReport(l.id, l.graph, "    "));
    if (l.graphLeftover) lines.push(`    ${formatLeftoverGraph(l.graphLeftover)}`);
    lines.push(`    ${formatLevel({ level: l.level, note: l.levelNote })}`);
    lines.push(...formatLevelDetails({ answerLeg: l.answerLeg, notConfigured: l.notConfigured, nextLevel: l.nextLevel }, "    "));
    if (l.sgrep) lines.push(`    ${formatSgrep(l.sgrep)}`);
  }
  const out = r.libraries.filter((l) => !l.inScope && !l.builtin).map((l) => l.id);
  lines.push(...formatRerank(r.rerank));
  lines.push(...formatLevelSummary(r.levelSummary));
  if (out.length) lines.push(`Not searched from here: ${out.join(", ")}. Include them with --all, name one with --corpus <id>, or make one searched from every directory: nexus-librarian scope <id> --everywhere.`);
  return lines.join("\n");
}

// src/help.ts
var HELP = `nexus-librarian ${VERSION} \u2014 cited answers over your document libraries (folders of Markdown, text, HTML, Word, Excel, PDF and CSV files), searched on this machine.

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

Other: --version (-v), --help (-h). The agent server is nexus-librarian-mcp. From the nexus-cortex harness the same commands are: cortex librarian add|scope|status|\u2026, cortex ask "\u2026".
First time: nexus-librarian add <folder>
Exit codes: 0 ok \xB7 1 error (doctor: semantic search degraded) \xB7 2 usage \xB7 3 refused or nothing configured.`;
var DOCUMENTS_HELP = `nexus-librarian documents [<id>] [--corpus id] [--all] [--meta key=value ...] [--sort field] [--json | --csv]

One row per original document of a library (a Word, PDF, Excel, CSV or text file), from the stored index: no document is opened, and a document is listed with the size and time it had when \`index\` last read it.
  <id>, --corpus id    the library: \`documents handbook\` is the same as \`documents --corpus handbook\`. With neither, the libraries a question from this directory would search; --all = every library
  --meta key=value     only documents whose metadata matches; repeat it (all must match); a comma = any of; from..to = a range of dates (either end may be empty); blank_template=true|false.
                       Needs a "metadata" block in the library's configuration, and \`index\` having read it.
  --sort field         a metadata field, or rel, size, mtime, corpus; a leading - is descending (--sort -revised_date); rows with no value come last
  --json | --csv       the rows as JSON (with each document's metadata, where each value came from, and the PDF copy of a Word file), or as CSV for a spreadsheet; the default is a table
Table columns: library, document, and with a metadata block doc_id, revision, status, effective_date, class, department; without one size and changed.
Exit codes: 0 ok \xB7 2 usage (a library given twice, an unknown --meta field or --sort field) \xB7 3 no such library, or nothing configured.
Examples:
  nexus-librarian documents handbook
  nexus-librarian documents sops --meta status=effective --sort -revised_date --csv > register.csv`;
var NO_LIBRARY = "No library is set up yet. Add a folder of documents with one command: nexus-librarian add <folder>   (from the harness: cortex librarian add <folder>). Preview first with --dry-run.";
function embeddingHelp(cfg) {
  if (!cfg.embedding && !cfg.corpora.some((c) => c.embedding && typeof c.embedding === "object")) return "";
  return `

Neural embeddings (an "embedding" block is configured):
  index [id] [--yes] [--dry-run] [--force]   also embeds the passages that have no vector yet (unchanged passages are reused); --dry-run prints the estimate and sends nothing;
                                              an endpoint outside this machine and private networks needs --yes; a "sensitive" library never uses one; --force embeds everything again
  index <id> --verify-adopt                   with "provider": "local": keep an index that was built through an embedding service, if the built-in embedder reproduces a sample of its rows byte for byte
                                              (only vectors.meta.json is rewritten; otherwise nothing changes and you rebuild with --force)
  doctor / status                             say whether the neural leg answers (level 2) or what answers instead (and, for the built-in embedder, what is missing and the one line that fixes it); LIBRARIAN_EMBEDDING=off switches the leg off`;
}
function metadataHelp(cfg) {
  if (!cfg.metadata && !cfg.corpora.some((c) => c.metadata && typeof c.metadata === "object")) return "";
  return `

Document metadata (a "metadata" block is configured):
  documents [--corpus id] [--all] [--meta key=value ...] [--sort field] [--json | --csv]
      nexus-librarian documents --corpus sops --meta status=effective --sort -revised_date --csv     one row per document with its doc_id, revision, status, dates ...
  search <query> --meta key=value [--meta ...]
      nexus-librarian search "torque" --meta revision=B --meta effective_date=2025-01-01..2025-06-30     only passages of documents whose metadata matches (a comma = any of; a..b = a range of dates)
  index / refresh             also read each document's header block, first page and .meta.json sidecar; prints "<id>: metadata read for N of M documents (P with placeholders, Q without a block)"
  doctor                      counts the documents with a block, with placeholders and without a block, per library`;
}
function visionHelp(cfg) {
  if (!cfg.vision && !cfg.corpora.some((c) => c.vision && typeof c.vision === "object")) return "";
  return `

Scanned pages (a "vision" block is configured; README: "Reading scanned pages (optional)"):
  index [id] [--force]                     also reads the pages of PDF files that have no text layer through the vision endpoint (needs pdftoppm: poppler-utils), at most maxPages per file and maxPagesPerRun per run
  index [id] --count-pages                 prints how many pages a run would send and exits; nothing is sent
  doctor / status                          say whether the endpoint answers, its host, whether it is private, the model, and how many pages are read or waiting
  a page read this way is cited "Manual.pdf, p.7 (OCR)"; about 5 percent of its words can be wrong, so check the pages cited (OCR)`;
}
function graphHelp(cfg, env = process.env) {
  if (graphKilled(env)) return "";
  if (!cfg.graph && !cfg.corpora.some((c) => c.graph && typeof c.graph === "object")) return "";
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

// src/doctor.ts
import path2 from "node:path";
import fs3 from "node:fs";
var PROBE_QUERY = "overview of the main topics";
function doctorScope(cfg, o = {}) {
  if (o.corpus) return cfg.corpora.filter((c) => c.id === o.corpus);
  if (o.all) return cfg.corpora;
  return resolveScope(cfg, o.cwd ?? process.cwd()).corpora;
}
var RANK = { timeout: 3, error: 2, absent: 1 };
var worst = (states) => {
  let w;
  for (const s of states) if (s !== "ok" && (!w || RANK[s] > RANK[w])) w = s;
  return w;
};
var isNeuralOn = (n) => !!n && n.state !== "none" && n.state !== "off";
var neuralUsable = (n) => !!n && (n.state === "ready" || n.state === "stale" || n.state === "ok");
var asSemantic = (n) => n.state === "timeout" ? "timeout" : n.state === "absent" ? "absent" : "error";
var graphLegOf = (g) => g ? g.state === "off" || g.state === "invalid" ? "not-working" : "on" : void 0;
function derive(cfg, c, engine, folders, neural, env, extractedText, rerank, graph) {
  const sgrepBad = worst(folders.map((f) => f.state));
  const on = isNeuralOn(neural);
  const usable = neuralUsable(neural);
  const sgrepLeg = sgrepBad ?? (extractedText && !folders.length ? extractedText : "ok");
  const lv = levelOf({ semanticOff: c.semantic === false, engine, sgrep: sgrepLeg, ...on ? { neural: { state: neural.state, embedded: neural.embedded, total: neural.total } } : {} });
  const hasBlock = !!cfg.embedding || typeof c.embedding === "object" && c.embedding !== null;
  const det = levelDetails(cfg, c, { id: c.id, level: lv, semanticOff: c.semantic === false, engine, sgrep: sgrepLeg, hasEmbeddingBlock: hasBlock, ...rerank ? { rerank } : {}, ...graph ? { graph } : {}, ...neural && neural.state !== "none" ? { neural: { ...neural.provider === "local" ? { local: true } : {}, state: neural.state, ...neural.reason ? { reason: neural.reason } : {}, ...neural.fix ? { fix: neural.fix } : {} } } : {} }, env);
  const more = { answerLeg: det.answerLeg, notConfigured: det.notConfigured, nextLevel: det.nextLevel };
  if (c.semantic === false) return { status: "off", level: lv.level, levelNote: lv.note, ...more };
  let degraded = sgrepBad;
  if (on) {
    if (engine === "both") degraded = !usable ? asSemantic(neural) : sgrepBad;
    else degraded = usable ? void 0 : asSemantic(neural);
  }
  return { status: degraded ? "degraded" : "ok", ...degraded ? { degraded } : {}, level: lv.level, levelNote: lv.note, ...more };
}
function checkCorpus(cfg, c, store, env, inScope, local) {
  const idx = buildIndex(c, store);
  const engine = engineOf(cfg, c);
  const neural = neuralReport(cfg, c, store, env, idx.chunks, local);
  const on = isNeuralOn(neural);
  const folders = [];
  let notProbed;
  let extractedText;
  if (c.semantic !== false && !(on && engine === "embedding")) {
    const mirror = path2.join(path2.dirname(indexPath(store, c.id)), "mirror");
    let hasMirror = false;
    try {
      hasMirror = fs3.readdirSync(mirror).length > 0;
    } catch {
    }
    let roots = c.paths;
    if (idx.extractTotal > 0) {
      try {
        const text = listFiles(c).filter((f) => !isExtractExt(path2.extname(f)));
        roots = c.paths.filter((r) => text.some((f) => isInside(r, f)));
        const left = c.paths.filter((r) => !roots.includes(r));
        if (left.length) notProbed = left.map((p) => ({ path: p, reason: "only Word, Excel, PDF or CSV files, which sgrep cannot read: they are searched through the extracted-text copy" }));
      } catch {
        roots = c.paths;
      }
    }
    for (const root of roots) {
      sgrepSearch(PROBE_QUERY, root, 5, path2.join(store, ".sgrep-cache"), env, sgrepHintOf(c));
      const h = semanticHealth()[root];
      folders.push({ path: root, state: h?.state ?? "error", ms: h?.ms ?? 0, hits: h?.hits ?? 0 });
    }
    if (hasMirror) {
      sgrepSearch(PROBE_QUERY, mirror, 5, path2.join(store, ".sgrep-cache"), env, sgrepHintOf(c));
      const h = semanticHealth()[mirror];
      folders.push({ path: mirror, state: h?.state ?? "error", ms: h?.ms ?? 0, hits: h?.hits ?? 0, kind: "extracted-text" });
    } else if (idx.extractTotal > 0) extractedText = idx.pending > 0 ? "unextracted" : "empty";
  }
  let otherTypes;
  if (c.root && !c.builtin) {
    try {
      const t = scanDirectory(c.root, { extensions: c.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: c.exclude ?? [], enforceCaps: true, ...c.extract ? { extract: c.extract } : {} }).otherTypes;
      if (Object.keys(t).length) otherTypes = t;
    } catch {
    }
  }
  let extraction;
  try {
    extraction = extractionCoverage(c, store);
  } catch {
  }
  const rk = cfg.rerank ? rerankReport(cfg, [c], env, local) : void 0;
  const gr = graphReport(cfg, c, store, env, idx.chunks);
  const pool = poolReport(cfg, c, env);
  const d = derive(cfg, c, engine, folders, neural, env, extractedText, rk ? rk.state === "configured" ? "on" : "not-working" : void 0, graphLegOf(gr));
  const metadata = metaReport(cfg, c, store, idx.reused + idx.reparsed + idx.pending);
  const pdfCopy = pdfCopyReport(cfg, c, store, env, true);
  const vision = pageReadReport(cfg, c, store, env, true);
  const own = (() => {
    const h = sgrepHintOf(c);
    return h && h.path !== cfg.semantic?.sgrepPath ? h : void 0;
  })();
  return {
    id: c.id,
    title: c.title ?? c.id,
    inScope: inScope.has(c.id),
    files: idx.reused + idx.reparsed,
    chunks: idx.chunks.length,
    index: { rebuilt: idx.reparsed > 0 || idx.removed > 0, reused: idx.reused, reparsed: idx.reparsed, removed: idx.removed },
    semantic: c.semantic !== false,
    status: d.status,
    ...pool ? { pool } : {},
    ...d.degraded ? { degraded: d.degraded } : {},
    folders,
    ...notProbed ? { notProbed } : {},
    ...extractedText ? { extractedText } : {},
    ...otherTypes ? { otherTypes } : {},
    ...idx.skippedLinks ? { skippedLinks: idx.skippedLinks } : {},
    ...extraction ? { extraction } : {},
    level: d.level,
    levelNote: d.levelNote,
    answerLeg: d.answerLeg,
    notConfigured: d.notConfigured,
    nextLevel: d.nextLevel,
    ...neural.state !== "none" ? { neural } : {},
    ...gr ? { graph: gr } : {},
    ...metadata ? { metadata } : {},
    ...pdfCopy ? { pdfCopy } : {},
    ...vision ? { vision } : {},
    ...own ? { sgrep: sgrepResolve(env, own) } : {}
  };
}
function assemble(cfg, corpora, o, probedRerank) {
  const env = o.env ?? process.env;
  const inScope = new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id));
  const checkedIds = new Map(corpora.map((c) => [c.id, c]));
  const selected = o.corpus ? "corpus" : o.all ? "all" : "scope";
  const libraries = cfg.corpora.map((c) => {
    const done = checkedIds.get(c.id);
    if (done) return { id: c.id, title: c.title ?? c.id, inScope: done.inScope, checked: true, state: done.status === "ok" ? "ok" : done.status === "off" ? "off" : done.degraded ?? "error" };
    return { id: c.id, title: c.title ?? c.id, inScope: inScope.has(c.id), checked: false, state: "not-checked", reason: selected === "corpus" ? `only ${o.corpus} was asked for` : "out of scope; use --all" };
  });
  const top = cfg.semantic?.sgrepPath ? { path: cfg.semantic.sgrepPath, from: cfg.semantic.sgrepFrom === "option" ? "option" : "config" } : void 0;
  const sg = sgrepResolve(env, top);
  const levelSummary = summarizeLevels(corpora);
  const rerank = probedRerank ?? (cfg.rerank ? rerankReport(cfg, cfg.corpora.filter((c) => checkedIds.has(c.id)), env, o.local) : void 0);
  return { sgrep: { binary: sg.binary, timeoutMs: sgrepTimeoutMs(env), ...top ? { ...sg.source ? { source: sg.source } : {}, ...sg.configured ? { configured: sg.configured } : {} } : {} }, probe: PROBE_QUERY, corpora, libraries, ok: corpora.every((c) => c.status !== "degraded"), selected, ...levelSummary ? { levelSummary } : {}, ...rerank ? { rerank } : {}, configRead: cfg.allowedCorpora ? [] : o.configRead ? o.configRead : configFiles(env, o.cwd ?? process.cwd()).filter((f) => {
    try {
      return fs3.statSync(f).isFile();
    } catch {
      return false;
    }
  }) };
}
function doctorReport(cfg0, o = {}) {
  const cfg = restrictConfig(cfg0, o.allowedCorpora);
  const env = o.env ?? process.env;
  const store = storeRoot(cfg, env);
  const inScope = new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id));
  return assemble(cfg, doctorScope(cfg, o).map((c) => checkCorpus(cfg, c, store, env, inScope, o.local)), o);
}
async function doctorReportAsync(cfg0, o = {}) {
  const cfg = restrictConfig(cfg0, o.allowedCorpora);
  const r = doctorReport(cfg, o);
  const neuralToo = r.corpora.some((c) => c.neural && (c.neural.state === "ready" || c.neural.state === "stale"));
  const visionToo = r.corpora.some((c) => c.vision?.state === "configured");
  const rerankToo = r.rerank?.state === "configured";
  if (!neuralToo && !visionToo && !rerankToo) return r;
  const env = o.env ?? process.env;
  const corpora = [];
  const rerank = rerankToo ? await probeRerank(cfg, cfg.corpora.filter((c) => r.corpora.some((x) => x.id === c.id)), env, r.rerank, PROBE_QUERY, { ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.local ? { local: o.local } : {} }) : r.rerank;
  const rerankLeg = rerank ? rerank.state === "ok" ? "on" : "not-working" : void 0;
  for (const dc0 of r.corpora) {
    const c = cfg.corpora.find((x) => x.id === dc0.id);
    let dc = dc0;
    if (c && dc.vision?.state === "configured") dc = { ...dc, vision: await probeVisionReport(cfg, c, dc.vision, { env, ...o.fetchFn ? { fetchFn: o.fetchFn } : {} }) };
    if (c && rerankLeg) dc = { ...dc, nextLevel: derive(cfg, c, engineOf(cfg, c), dc.folders, dc.neural, env, dc.extractedText, rerankLeg, graphLegOf(dc.graph)).nextLevel };
    if (!c || !dc.neural || dc.neural.state !== "ready" && dc.neural.state !== "stale") {
      corpora.push(dc);
      continue;
    }
    const neural = await probeNeural(cfg, c, env, dc.neural, PROBE_QUERY, { ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.sleep ? { sleep: o.sleep } : {}, ...o.local ? { local: o.local } : {} });
    const d = derive(cfg, c, engineOf(cfg, c), dc.folders, neural, env, dc.extractedText, rerankLeg, graphLegOf(dc.graph));
    const { degraded: _drop, ...rest } = dc;
    void _drop;
    corpora.push({ ...rest, status: d.status, ...d.degraded ? { degraded: d.degraded } : {}, level: d.level, levelNote: d.levelNote, answerLeg: d.answerLeg, notConfigured: d.notConfigured, nextLevel: d.nextLevel, neural });
  }
  return assemble(cfg, corpora, o, rerank);
}
var doctorExitCode = (r) => r.ok ? 0 : 1;
var secs = (ms) => ms < 1e3 ? `${ms} ms` : `${Math.round(ms / 100) / 10} s`.replace(/\.0 s$/, " s");
function degradedSentence(state, timeoutMs) {
  const off = 'or set "semantic": false for this library';
  if (state === "timeout") return `semantic search is not answering in time for this library (${secs(timeoutMs)} limit): results use word matching only. Install the incremental build with \`cortex tools install\`, ${off}.`;
  if (state === "absent") return `semantic search is not installed (no sgrep found): results use word matching only. Install it with \`cortex tools install\`, ${off}.`;
  return `semantic search failed for this library (sgrep returned an error): results use word matching only. Run sgrep by hand on the folder to see why, ${off}.`;
}
function formatNeural(id, n, sgrep) {
  const instead = n.engine !== "embedding" && sgrep ? "sgrep answers instead" : "results use word matching only";
  const detail = `${n.model ?? ""}${n.dim ? `, ${n.dim}-d ${n.quantize}` : ""}${n.host ? `, ${n.host}` : ""}`;
  const ms = n.probe ? `${String(n.probe.ms).padStart(6)} ms  ` : "";
  const head = (word) => `  neural ${word.padEnd(7)} ${ms}`;
  const local = n.provider === "local" ? formatLocal(n) : n.task ? [`    task types (provider "gemini"): passages ${n.task.document} with the document's title, questions ${n.task.query}`] : [];
  switch (n.state) {
    case "off":
      return [`  neural embeddings off: ${n.reason ?? "not used"}`];
    case "invalid":
      return [`  neural invalid  the embedding settings cannot be used: ${n.reason}. ${instead.replace(/^./, (x) => x.toUpperCase())} meanwhile.`];
    case "absent":
      return [`  neural absent   ${n.reason ?? "no vectors"}: run nexus-librarian index ${id}. Until then ${instead}.`, ...local];
    case "reindex":
      return [`  neural reindex  the stored vectors cannot be used (${n.reason}): ${n.fix ?? `run nexus-librarian index ${id} to rebuild them`}. Until then ${instead}.`, ...local];
    case "timeout":
    case "error":
      return [`${head(n.state)}${n.probe?.message ?? n.reason ?? "the endpoint did not work"} (${detail}): ${instead}.`.trimEnd(), ...n.fix ? [`  fix: ${n.fix}`] : [], ...local];
    case "stale":
      return [`${head("stale")}${n.total - n.embedded} of ${n.total} passages have no vector yet and are found by words only (${detail}): run nexus-librarian index ${id}.`, ...local];
    default:
      return [`${head(n.state)}${n.embedded} of ${n.total} passages embedded (${detail})${n.probe ? "" : n.provider === "local" ? "; the model was not loaded" : "; the endpoint was not probed"}${n.keySet === false ? "; the variable named in apiKeyEnv is not set" : ""}`, ...local];
  }
}
var mb = (b) => `${Math.round(b / 104857.6) / 10} MB`;
var hash = (h) => h ? h.slice(0, 12) : "not recorded";
function formatLocal(n) {
  const l = n.local;
  if (!l) return [];
  const out = [`  built-in embedder (in this process: passages stay inside it): ${l.threads} threads, batch ${l.batch}, up to ${l.maxTokens} tokens, ${l.pooling} pooling`];
  out.push(`    model folder ${l.modelDir}: ${l.modelFile} ${l.modelFileFound ? mb(l.modelBytes ?? 0) : "NOT FOUND"}, tokenizer.json ${l.tokenizerFound ? "found" : "NOT FOUND"}`);
  out.push(l.runtime.found ? `    runtime onnxruntime-node ${l.runtime.version} at ${l.runtime.path} (${l.runtime.via})` : `    runtime NOT FOUND; looked in: ${l.runtime.looked.join("; ")}`);
  if (l.runtimeTelemetry) out.push(`    ${runtimeTelemetryLine(l.runtimeTelemetry)}`);
  if (l.recorded) out.push(`    vectors recorded: ${l.recorded.provider === "local" ? `weights ${hash(l.recorded.modelSha256)}, tokenizer ${hash(l.recorded.tokenizerSha256)}, ${l.recorded.runtime ?? "runtime not recorded"}` : `built through an embedding service (${l.recorded.endpointHost})`}${l.found ? `; loaded now: weights ${hash(l.found.modelSha256)}, tokenizer ${hash(l.found.tokenizerSha256)}` : "; the files were not hashed (doctor loads the model)"}`);
  if (l.loaded) out.push(`    loaded in ${l.loaded.loadMs} ms (hashing ${l.loaded.hashMs} ms), running in a ${l.loaded.thread === "worker" ? "worker thread" : "the calling thread"}; resident memory of the process ${l.loaded.rssMb} MB`);
  else if (l.loading) out.push(`    the model is loading (${Math.round(l.loading.ms / 100) / 10} s so far)`);
  return out;
}
function formatDoctor(r) {
  const lines = [`sgrep: ${r.sgrep.binary ?? "not installed"}   (probe limit ${secs(r.sgrep.timeoutMs)}, probe question "${r.probe}")`];
  if (r.sgrep.configured) lines.push(formatSgrep({ binary: r.sgrep.binary, ...r.sgrep.source ? { source: r.sgrep.source } : {}, configured: r.sgrep.configured }));
  lines.push(`config read: ${r.configRead.length ? r.configRead.join(", ") : "none found (~/.cortex/corpora.json does not exist yet)"}`);
  if (!r.libraries.length) {
    lines.push(`No library is registered. ${NO_LIBRARY}`);
    return lines.join("\n");
  }
  if (r.corpora.length) {
    const idW2 = Math.max(...r.corpora.map((c) => c.id.length));
    const filesW = Math.max(...r.corpora.map((c) => String(c.files).length));
    for (const c of r.corpora) {
      if (c.sensitive) {
        lines.push("", `${c.id.padEnd(idW2)}  sensitive`);
        continue;
      }
      const idx = c.index.rebuilt ? `rebuilt now (${c.index.reparsed} re-read, ${c.index.reused} reused, ${c.index.removed} gone)` : `reused (${c.index.reused} files unchanged)`;
      lines.push("", `${c.id.padEnd(idW2)}  ${String(c.files).padStart(filesW)} files  index ${idx}`);
      if (c.sgrep) lines.push(`  ${formatSgrep(c.sgrep)}`);
      {
        const ot = formatOtherTypes(c.otherTypes);
        if (ot) lines.push(`  ${ot}`);
      }
      if (c.skippedLinks) lines.push(`  ${formatSkippedLinks(c.skippedLinks)}`);
      if (c.extraction) lines.push(...formatCoverage(c.extraction, "  "));
      if (c.metadata) lines.push(`  ${formatMetaReport(c.id, c.metadata).split("\n").join("\n  ")}`);
      if (c.pdfCopy) for (const l of formatPdfCopyReport(c.id, c.pdfCopy)) lines.push(`  ${l}`);
      if (c.vision) for (const l of formatVisionReport(c.id, c.vision)) lines.push(`  ${l}`);
      if (c.pool) lines.push(`  ${poolLine(c.pool)}`);
      if (!c.semantic) {
        lines.push(`  semantic search off for this library`);
        if (c.graph) lines.push(...formatGraphReport(c.id, c.graph, "  "));
        lines.push(`  ${formatLevel({ level: c.level, note: c.levelNote })}`);
        lines.push(...formatLevelDetails(c, "  "));
        continue;
      }
      const pathW = Math.max(...c.folders.map((f) => f.path.length));
      for (const f of c.folders) lines.push(`  semantic ${f.state.padEnd(7)} ${String(f.ms).padStart(6)} ms  ${String(f.hits).padStart(3)} hits  ${f.path.padEnd(pathW)}${f.kind ? "  (extracted-text copy)" : ""}`.trimEnd());
      for (const np of c.notProbed ?? []) lines.push(`  not probed: ${np.path}  (${np.reason})`);
      if (c.extractedText === "unextracted") lines.push(`  no extracted text yet: run nexus-librarian index ${c.id} (until then semantic search has nothing to read in its document files)`);
      else if (c.extractedText === "empty") lines.push("  no extracted text: its document files were read and hold no text (see the extraction lines above)");
      const n = c.neural;
      const nOn = isNeuralOn(n);
      if (n) lines.push(...formatNeural(c.id, n, r.sgrep.binary));
      const sgrepBad = worst(c.folders.map((f) => f.state));
      if (sgrepBad && (!nOn || n.engine === "both" || n.engine === "auto" && !neuralUsable(n))) lines.push(`  ${degradedSentence(sgrepBad, r.sgrep.timeoutMs)}`);
      if (c.graph) lines.push(...formatGraphReport(c.id, c.graph, "  "));
      lines.push(`  ${formatLevel({ level: c.level, note: c.levelNote })}`);
      lines.push(...formatLevelDetails(c, "  "));
    }
  }
  const total = r.libraries.length;
  const idW = Math.max(...r.libraries.map((l) => l.id.length));
  lines.push("", `${total} ${total === 1 ? "library" : "libraries"} registered:`);
  for (const l of r.libraries) lines.push(`  ${l.id.padEnd(idW)}  ${l.state === "not-checked" ? `not checked here (${l.reason ?? "out of scope; use --all"})` : l.state === "off" ? "semantic search off by choice" : l.state}`);
  const checked = r.libraries.filter((l) => l.checked);
  const notChecked = r.libraries.filter((l) => !l.checked);
  const names = (xs) => xs.map((l) => l.id).join(", ");
  const bad = checked.filter((l) => l.state !== "ok" && l.state !== "off");
  lines.push("");
  if (!checked.length) lines.push("Nothing was checked: no registered library is in scope here (run with --all to check them all).");
  else if (bad.length) {
    const viaNeural = r.corpora.some((c) => c.status === "degraded" && isNeuralOn(c.neural) && !neuralUsable(c.neural));
    lines.push(`Semantic search is degraded for ${bad.length === checked.length ? checked.length === 1 ? "the 1 library" : `all ${checked.length} libraries` : `${bad.length} of the ${checked.length} libraries`} checked (${names(bad)}): ${viaNeural ? "see the neural lines above" : "word matching only"} (exit code 1).${notChecked.length ? ` Not checked: ${names(notChecked)}.` : ""}`);
  } else if (!notChecked.length) lines.push(`Semantic search is working (or off by choice) for all ${total} registered ${total === 1 ? "library" : "libraries"} (${names(checked)}).`);
  else lines.push(`Semantic search is working (or off by choice) for ${checked.length} of ${total} registered ${total === 1 ? "library" : "libraries"} (${names(checked)}). Not checked: ${names(notChecked)} (${r.selected === "corpus" ? "only the named library was asked for" : "out of scope here; run with --all to check them"}).`);
  lines.push(...formatRerank(r.rerank));
  lines.push(...formatLevelSummary(r.levelSummary));
  return lines.join("\n");
}

// src/embed/adopt.ts
var ADOPT_SAMPLE = 20;
function sampleKeys(keys, n = ADOPT_SAMPLE) {
  const sorted = [...new Set(keys)].sort();
  if (sorted.length <= n) return sorted;
  return Array.from({ length: n }, (_, i) => sorted[Math.floor(i * sorted.length / n)]);
}
function rowCosine(a, b, quantize) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  if (quantize === "int8") {
    const x = new Int8Array(a.buffer, a.byteOffset, a.length);
    const y = new Int8Array(b.buffer, b.byteOffset, b.length);
    for (let i = 0; i < x.length; i++) {
      dot += x[i] * y[i];
      na += x[i] * x[i];
      nb += y[i] * y[i];
    }
  } else {
    const x = new DataView(a.buffer, a.byteOffset, a.length);
    const y = new DataView(b.buffer, b.byteOffset, b.length);
    for (let i = 0; i < a.length / 4; i++) {
      const p = x.getFloat32(i * 4, true);
      const q = y.getFloat32(i * 4, true);
      dot += p * q;
      na += p * p;
      nb += q * q;
    }
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
async function verifyAdopt(corpus, cfg, store, env, o = {}) {
  const t0 = Date.now();
  const id = corpus.id;
  const res = (r2) => ({ corpus: id, checked: 0, identical: 0, minCosine: null, rows: 0, exitCode: r2.state === "adopted" || r2.state === "already" ? 0 : r2.state === "differs" ? 1 : 3, ms: Date.now() - t0, ...r2 });
  const r = resolveEmbedding(cfg, corpus, env);
  if (r.kind === "none") return res({ state: "unusable", lines: [`${id}: no embedding block applies to this library, so there is nothing to adopt.`] });
  if (r.kind === "off") return res({ state: "unusable", lines: [`${id}: neural embeddings are off (${r.reason}), so there is nothing to adopt.`] });
  if (r.kind === "invalid") return res({ state: "unusable", lines: [`${id}: the embedding settings cannot be used: ${r.reason}.`] });
  const s = r.s;
  if (s.provider !== "local") return res({ state: "unusable", lines: [`${id}: --verify-adopt hands an index to the built-in embedder; the settings of this library name an endpoint (set "provider": "local" first).`] });
  const rd = readVectors(store, id);
  if (rd.state === "absent") return res({ state: "unusable", lines: [`${id}: no vectors are built yet, so there is nothing to adopt. Run nexus-librarian index ${id}.`] });
  if (rd.state === "corrupt") return res({ state: "unusable", lines: [`${id}: the stored vectors cannot be read (${rd.reason}). Run nexus-librarian index ${id} --force.`] });
  const set = rd.set;
  const meta = set.meta;
  const rows = meta.count;
  const rebuild = `Nothing was changed. Rebuild with nexus-librarian index ${id} --force.`;
  if ((meta.provider ?? "openai-compatible") === "local") {
    const info2 = getLocalEmbedder(s.local, o.local).loadedInfo;
    return res({ state: "already", rows, lines: [`${id}: the stored vectors were already built by the built-in embedder${meta.adoptedFrom ? ` (adopted from ${meta.adoptedFrom.endpointHost} on ${meta.adoptedFrom.at.slice(0, 10)})` : ""}.${info2 ? "" : " Nothing was checked now."}`] });
  }
  if (meta.task) return res({ state: "unusable", rows, lines: [`${id}: the stored vectors were built with Gemini task types (provider "gemini"), which the built-in embedder cannot reproduce. ${rebuild}`] });
  if (meta.model !== s.model) return res({ state: "unusable", rows, lines: [`${id}: the stored vectors name the model ${meta.model} and the settings name ${s.model}. ${rebuild}`] });
  if ((meta.prefixes?.document ?? "") !== s.documentPrefix) return res({ state: "unusable", rows, lines: [`${id}: the document prefix differs from the one the stored vectors were built with. ${rebuild}`] });
  if (meta.quantize !== s.quantize) return res({ state: "unusable", rows, lines: [`${id}: the stored rows are ${meta.quantize} and the settings say ${s.quantize}. ${rebuild}`] });
  if (s.dimensions && meta.dim !== s.dimensions) return res({ state: "unusable", rows, lines: [`${id}: the stored rows have ${meta.dim} numbers and the settings say ${s.dimensions}. ${rebuild}`] });
  const idx = buildIndex(corpus, store);
  const keys = chunkKeys(corpus, store, idx.chunks);
  const text = /* @__PURE__ */ new Map();
  idx.chunks.forEach((c, i) => {
    if (!text.has(keys[i])) text.set(keys[i], embedParts(c, s.documentPrefix));
  });
  const contexts = passageContexts(corpus, store, idx.chunks, keys);
  const sample = sampleKeys([...text.keys()].filter((k) => set.rowOf.has(k)), o.sample ?? ADOPT_SAMPLE);
  if (!sample.length) return res({ state: "nothing", rows, lines: [`${id}: no stored row belongs to a passage that is in the library now, so there is nothing to compare. Run nexus-librarian index ${id}.`] });
  const em = getLocalEmbedder(s.local, o.local);
  let info;
  try {
    info = await em.prepare({ retry: true, timeoutMs: DEFAULT_LOAD_TIMEOUT_MS, ...coldWaitOf(o.local) });
  } catch (e) {
    const ee = toEmbedError(e);
    return res({ state: "unusable", rows, exitCode: 1, lines: [`${id}: the built-in embedder could not load: ${ee.message}.`, ...ee.fix ? [`  Fix: ${ee.fix}.`] : [], "Nothing was changed."] });
  }
  let identical = 0;
  let minCos = 1;
  let wrongDim = 0;
  try {
    for (let i = 0; i < sample.length; i += s.batch) {
      const part = sample.slice(i, i + s.batch);
      const vecs = await embedTexts(s, part.map((k) => text.get(k)), { env, contexts: part.map((k) => contexts.get(k)), timeoutMs: s.indexTimeoutMs, priority: "index", ...o.local ? { local: o.local } : {} });
      part.forEach((k, j) => {
        const v = vecs[j];
        if (v.length !== meta.dim) {
          wrongDim++;
          minCos = 0;
          return;
        }
        const fresh = encodeRow(v, meta.quantize);
        const stored = set.raw(set.rowOf.get(k));
        if (fresh.length === stored.length && fresh.every((b, n) => b === stored[n])) identical++;
        minCos = Math.min(minCos, rowCosine(fresh, stored, meta.quantize));
      });
    }
  } catch (e) {
    const ee = toEmbedError(e);
    return res({ state: "unusable", rows, exitCode: 1, lines: [`${id}: the check stopped: ${ee.message}. Nothing was changed.`] });
  }
  const cos = Math.round(minCos * 1e6) / 1e6;
  if (identical !== sample.length || wrongDim) {
    return res({ state: "differs", rows, checked: sample.length, identical, minCosine: cos, lines: [`${id}: ${identical} of ${sample.length} sampled rows are identical to the stored rows; the lowest cosine is ${cos}${wrongDim ? ` and ${wrongDim} rows have another length` : ""}. The built-in embedder does not reproduce this index (another weights file, or another tokenizer, gives other numbers). ${rebuild}`] });
  }
  const at = (/* @__PURE__ */ new Date()).toISOString();
  const ident = embedderIdentityOf(s, info);
  rewriteMeta(store, id, (m) => ({
    ...m,
    endpointHost: s.host,
    provider: "local",
    runtime: ident.runtime,
    modelFile: ident.modelFile,
    modelSha256: ident.modelSha256,
    tokenizerSha256: ident.tokenizerSha256,
    pooling: ident.pooling,
    maxTokens: ident.maxTokens,
    ...ident.precision ? { precision: ident.precision } : {},
    prefixes: { query: s.queryPrefix, document: m.prefixes.document },
    adoptedFrom: { endpointHost: m.endpointHost, at, checked: sample.length, identical, minCosine: cos }
  }));
  return res({ state: "adopted", rows, checked: sample.length, identical, minCosine: cos, lines: [`${id}: adopted ${rows.toLocaleString("en-US")} stored rows: all ${sample.length} sampled rows are identical to the ones the service made (lowest cosine ${cos}). Only vectors.meta.json was rewritten; the vectors are as they were. Questions are now embedded inside this process.`] });
}

// src/copies.ts
import fs4 from "node:fs";
import path3 from "node:path";
var TEXT_COPIES = /* @__PURE__ */ new Set([".md", ".mdx", ".markdown", ".txt"]);
var MAX_COMPARED = 1024 * 1024;
var LIGATURES = { "\uFB00": "ff", "\uFB01": "fi", "\uFB02": "fl", "\uFB03": "ffi", "\uFB04": "ffl" };
var RULE_LINE = /^[ \t]*(?:[-*_=][ \t]*){3,}$/;
var TABLE_RULE = /^[ \t|:-]+$/;
var PAGE_NUMBER = /^[ \t]*(?:page|pg\.?)[ \t]*\d{1,4}(?:[ \t]*(?:of|\/)[ \t]*\d{1,4})?[ \t]*$/i;
var PAGE_MARK = /^<!-- p:(?:\d+|-) -->$/;
function comparedText(text, pdf = false) {
  const out = [];
  for (let line of text.replace(/^﻿/, "").split(/\r?\n/)) {
    if (pdf && (PAGE_MARK.test(line.trim()) || PAGE_NUMBER.test(line.trim()))) continue;
    if (RULE_LINE.test(line) || line.includes("|") && TABLE_RULE.test(line)) continue;
    line = line.replace(/`/g, "").replace(/(?<![\p{L}\p{N}])(\*\*|__)(?=\S)(.{0,300}?\S)\1(?![\p{L}\p{N}])/gu, "$2").replace(/^[ \t]{0,3}#{1,6}[ \t]+/, "").replace(new RegExp("^[ \\t]*(?:[\u2022\u25AA\u25E6\u2023][ \\t]*|[-*+][ \\t]+(?=\\p{L}))", "u"), "").replace(/\|(?=[ \t]*\|)/g, "| \u2205 ").replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, "$1").replace(/\|/g, " ");
    out.push(line);
  }
  return out.join(" ").replace(/[ﬀ-ﬄ]/g, (c) => LIGATURES[c]).normalize("NFC").replace(/\s+/g, " ").trim();
}
function fromTextFile(file) {
  try {
    return fs4.statSync(file).size > MAX_COMPARED ? void 0 : comparedText(fs4.readFileSync(file, "utf8"));
  } catch {
    return void 0;
  }
}
function fromPdf(index, file) {
  const e = index?.files[file];
  if (!e?.mirror || e.status !== "ok" || e.textTruncated || e.pageRead || e.pages?.noText || e.pages?.sparse || e.pages?.cut) return void 0;
  try {
    const st = fs4.statSync(file);
    if (st.mtimeMs !== e.mtimeMs || st.size !== e.size || fs4.statSync(e.mirror).size > MAX_COMPARED) return void 0;
    const text = fs4.readFileSync(e.mirror, "utf8");
    return /Header\/footer: /.test(text) ? void 0 : comparedText(text, true);
  } catch {
    return void 0;
  }
}
var documentOf = (h) => `${h.corpus}\0${h.rel}`;
function oneHitPerDocument(hits, cfg, env = process.env) {
  const claimed = /* @__PURE__ */ new Map();
  for (const h of hits) {
    const id = h.meta?.doc_id;
    const revision = h.meta?.revision;
    if (typeof id !== "string" || typeof revision !== "string" || !id.trim() || !revision) continue;
    const ext = path3.extname(h.file).toLowerCase();
    const side = ext === ".pdf" ? "pdfs" : TEXT_COPIES.has(ext) ? "texts" : void 0;
    if (!side) continue;
    const key = JSON.stringify([h.corpus, id.trim().toUpperCase(), revision]);
    const group = claimed.get(key) ?? claimed.set(key, { texts: /* @__PURE__ */ new Map(), pdfs: /* @__PURE__ */ new Map() }).get(key);
    if (!group[side].has(documentOf(h))) group[side].set(documentOf(h), h);
  }
  const into = /* @__PURE__ */ new Map();
  const copies = /* @__PURE__ */ new Map();
  const indexes = /* @__PURE__ */ new Map();
  const read = /* @__PURE__ */ new Map();
  const textOf = (h, pdf) => {
    if (!read.has(h.file)) {
      if (pdf && !indexes.has(h.corpus)) indexes.set(h.corpus, readIndexFile(indexPath(storeRoot(cfg, env), h.corpus)));
      read.set(h.file, pdf ? fromPdf(indexes.get(h.corpus), h.file) : fromTextFile(h.file));
    }
    return read.get(h.file);
  };
  for (const { texts, pdfs } of claimed.values()) {
    if (!texts.size) continue;
    for (const [pdfKey, pdf] of pdfs) {
      const a = textOf(pdf, true);
      if (!a) continue;
      for (const [textKey, text] of texts) if (textOf(text, false) === a) {
        into.set(pdfKey, textKey);
        const l = copies.get(textKey) ?? copies.set(textKey, []).get(textKey);
        l.push(pdf.rel);
        break;
      }
    }
  }
  if (!into.size) return hits;
  const best = /* @__PURE__ */ new Map();
  for (const h of hits) if (copies.has(documentOf(h)) && !best.has(documentOf(h))) best.set(documentOf(h), h);
  const out = [];
  const placed = /* @__PURE__ */ new Set();
  const put = (h) => {
    if (placed.has(h)) return;
    placed.add(h);
    const also = copies.get(documentOf(h));
    out.push(also ? { ...h, copies: [...also] } : h);
  };
  for (const h of hits) {
    const folded = into.get(documentOf(h));
    const target = folded ?? (copies.has(documentOf(h)) ? documentOf(h) : void 0);
    if (target) put(best.get(target));
    if (!folded) put(h);
  }
  return out.map((h, i) => ({ ...h, n: i + 1 }));
}

// src/documents.ts
import path4 from "node:path";
import fs5 from "node:fs";
var BASE_SORT = ["corpus", "rel", "file", "size", "mtime"];
var FLAGS = ["blank_template", "revisionIsDefault", "patternMiss"];
function copyMeta(m) {
  const out = {};
  for (const [k, v] of Object.entries(m)) {
    if (k === "provenance" || k === "raw") out[k] = { ...v };
    else if (k === "placeholders" || k === "patternMiss") out[k] = [...v];
    else if (typeof v === "string") out[k] = v;
    else if (v === true) out[k] = true;
  }
  return out;
}
function metaFieldsOf(cfg, corpora) {
  const names = /* @__PURE__ */ new Set();
  const dates = /* @__PURE__ */ new Set();
  let any = false;
  for (const c of corpora) {
    const rm = resolveMetadata(cfg, c);
    if (!rm) continue;
    any = true;
    for (const f of rm.fields) {
      names.add(f.name);
      if (f.type === "date") dates.add(f.name);
    }
  }
  const ordered = [...DEFAULT_FIELD_NAMES.filter((n) => names.has(n)), ...[...names].filter((n) => !DEFAULT_FIELD_NAMES.includes(n)).sort()];
  return { names: any ? ordered : [], dates: [...dates] };
}
var iso = (ms) => new Date(ms).toISOString();
function pdfCopyOf(e, dir) {
  if (!e) return { status: "pending" };
  if (e.status === "failed") return { status: "failed", ...e.reason ? { reason: e.reason } : {} };
  return { status: "ok", ...e.pdf ? { path: path4.join(dir, e.pdf) } : {}, ...e.pages !== void 0 ? { pages: e.pages } : {} };
}
function listDocuments(cfg, corpora, env, o = {}) {
  const store = storeRoot(cfg, env);
  const rows = [];
  const filter = o.filter?.meta;
  for (const c of corpora) {
    const rm = resolveMetadata(cfg, c);
    const pc = resolvePdfCopy(cfg, c);
    const pcView = pc ? pdfCopyView(store, c.id) : null;
    buildIndex(c, store);
    const idx = readIndexFile(indexPath(store, c.id));
    const view = rm ? metaView(store, c.id) : null;
    const test = filter ? rm ? compileMetaFilter(filter, rm) : () => false : null;
    for (const f of listFiles(c)) {
      let st;
      try {
        st = fs5.lstatSync(f);
      } catch {
        continue;
      }
      const e = idx?.files[f];
      const current = !!e && e.mtimeMs === st.mtimeMs && e.size === st.size;
      const meta = rm ? view?.docs.get(f) : void 0;
      if (test && !test(meta)) continue;
      const rel = relTo(c.paths, f);
      rows.push({ corpus: c.id, file: f, rel, docKey: rel, size: st.size, mtime: iso(st.mtimeMs), ...isExtractExt(path4.extname(f)) ? { extraction: current ? e.status ?? "ok" : "pending" } : {}, ...meta ? { meta: copyMeta(meta) } : {}, ...pc && pc.extensions.includes(path4.extname(f).toLowerCase()) ? { pdfCopy: pdfCopyOf(pcView?.entries[copyNameFor(c, f).rel], pdfCopyDir(store, c.id)) } : {} });
    }
  }
  return o.sort !== void 0 ? sortDocuments(rows, o.sort, metaFieldsOf(cfg, corpora).names) : rows;
}
function compareRevision(a, b) {
  const na = /^\d+(?:\.\d+)*$/.test(a);
  const nb = /^\d+(?:\.\d+)*$/.test(b);
  if (na && nb) {
    const x = a.split(".").map(Number);
    const y = b.split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] ?? 0) - (y[i] ?? 0);
      if (d) return d;
    }
    return 0;
  }
  if (na !== nb) return na ? -1 : 1;
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}
var fieldOfRow = (r, by) => by === "rel" || by === "file" || by === "corpus" || by === "mtime" ? r[by] : by === "size" ? r.size : typeof r.meta?.[by] === "string" ? r.meta[by] : void 0;
function sortDocuments(rows, sort, fields) {
  const spec = typeof sort === "string" ? { by: sort.replace(/^-/, ""), dir: sort.startsWith("-") ? "desc" : "asc" } : { by: sort?.by, dir: sort?.dir ?? "asc" };
  if (typeof spec.by !== "string" || !spec.by) throw new LibrarianError("invalid_argument", "sort must be a field name or { by, dir }.");
  if (spec.dir !== "asc" && spec.dir !== "desc") throw new LibrarianError("invalid_argument", "sort.dir must be 'asc' or 'desc'.");
  if (!BASE_SORT.includes(spec.by) && !fields.includes(spec.by)) throw new LibrarianError("invalid_argument", `sort: unknown field "${spec.by.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, 60)}". Known: ${[...BASE_SORT, ...fields].join(", ")}.`);
  const sign = spec.dir === "desc" ? -1 : 1;
  const tie = (a, b) => a.corpus < b.corpus ? -1 : a.corpus > b.corpus ? 1 : a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0;
  return rows.map((r, i) => ({ r, i })).sort((x, y) => {
    const a = fieldOfRow(x.r, spec.by);
    const b = fieldOfRow(y.r, spec.by);
    if (a === void 0 && b === void 0) return tie(x.r, y.r) || x.i - y.i;
    if (a === void 0) return 1;
    if (b === void 0) return -1;
    const c = typeof a === "number" && typeof b === "number" ? a - b : spec.by === "revision" ? compareRevision(String(a), String(b)) : String(a).toLowerCase() < String(b).toLowerCase() ? -1 : String(a).toLowerCase() > String(b).toLowerCase() ? 1 : 0;
    return sign * c || tie(x.r, y.r) || x.i - y.i;
  }).map((x) => x.r);
}
function documentsCsv(rows) {
  const extra = /* @__PURE__ */ new Set();
  for (const r of rows) for (const k of Object.keys(r.meta ?? {})) if (!DEFAULT_FIELD_NAMES.includes(k) && !["provenance", "placeholders", "raw", ...FLAGS].includes(k)) extra.add(k);
  const fields = [...DEFAULT_FIELD_NAMES, ...[...extra].sort()];
  const q = (s) => /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  const lines = [["corpus", "rel", "size", "mtime", "extraction", ...fields, "placeholders"].join(",")];
  for (const r of rows) lines.push([r.corpus, r.rel, String(r.size), r.mtime, r.extraction ?? "", ...fields.map((f) => typeof r.meta?.[f] === "string" ? r.meta[f] : ""), (r.meta?.placeholders ?? []).join(";")].map(q).join(","));
  return lines.join("\n") + "\n";
}
function formatDocuments(rows) {
  if (!rows.length) return "No documents.";
  const withMeta = rows.some((r) => r.meta);
  const cols = withMeta ? ["doc_id", "revision", "status", "effective_date", "class", "department"] : [];
  const cell = (r, c) => typeof r.meta?.[c] === "string" ? r.meta[c] : "-";
  const head = ["library", "document", ...withMeta ? cols : ["size", "changed"]];
  const body = rows.map((r) => [r.corpus, r.rel, ...withMeta ? cols.map((c) => cell(r, c)) : [String(r.size), r.mtime.slice(0, 10)]]);
  const w = head.map((h, i) => Math.min(60, Math.max(h.length, ...body.map((b) => b[i].length))));
  const line = (a) => a.map((x, i) => (x.length > w[i] ? x.slice(0, w[i] - 1) + "\u2026" : x).padEnd(w[i])).join("  ").trimEnd();
  return [line(head), ...body.map(line), `${rows.length} ${rows.length === 1 ? "document" : "documents"}${withMeta && rows.some((r) => r.meta?.placeholders.length) ? `; ${rows.filter((r) => r.meta?.placeholders.length).length} with placeholders (template text not filled in; see --json)` : ""}.`].join("\n");
}

export {
  levelOf,
  formatLevel,
  answerLegOf,
  levelDetails,
  summarizeLevels,
  formatLevelDetails,
  formatLevelSummary,
  libraryStatus,
  formatStatus,
  HELP,
  DOCUMENTS_HELP,
  NO_LIBRARY,
  embeddingHelp,
  metadataHelp,
  visionHelp,
  graphHelp,
  PROBE_QUERY,
  doctorScope,
  doctorReport,
  doctorReportAsync,
  doctorExitCode,
  degradedSentence,
  formatDoctor,
  ADOPT_SAMPLE,
  sampleKeys,
  verifyAdopt,
  oneHitPerDocument,
  copyMeta,
  metaFieldsOf,
  listDocuments,
  compareRevision,
  sortDocuments,
  documentsCsv,
  formatDocuments
};
//# sourceMappingURL=chunk-3PFDHUJM.js.map
