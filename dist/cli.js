#!/usr/bin/env node
import {
  evaluateAsync,
  loadCases,
  missedLegsNote
} from "./chunk-DGU2V26V.js";
import {
  DOCUMENTS_HELP,
  HELP,
  NO_LIBRARY,
  doctorExitCode,
  doctorReportAsync,
  documentsCsv,
  embeddingHelp,
  formatDoctor,
  formatDocuments,
  formatStatus,
  graphHelp,
  libraryStatus,
  listDocuments,
  metaFieldsOf,
  metadataHelp,
  verifyAdopt,
  visionHelp
} from "./chunk-RVGTHWDI.js";
import {
  LibraryBusyError,
  SetupError,
  VERSION,
  addCorpus,
  describeScope,
  extractCorpus,
  formatExtractSummary,
  formatMetaSummary,
  formatPageReadPlan,
  formatPageReadSummary,
  formatPdfCopySummary,
  formatRefresh,
  formatScope,
  formatScopeChange,
  formatSetupSummary,
  metaCorpus,
  pageReadCorpus,
  pageReadPlan,
  pdfCopyCorpus,
  refreshCorpus,
  removeCorpus,
  scopeNote,
  setCorpusScope,
  withLibraryLock
} from "./chunk-Y6Z732Z6.js";
import "./chunk-OLXVLXZK.js";
import {
  DEFAULT_LOAD_TIMEOUT_MS,
  answerReads,
  buildIndex,
  closeLocalEmbedders,
  coldWaitFromEnv,
  describePlan,
  embedIndex,
  engineOf,
  fallbackLabel,
  formatAnswer,
  formatEntityResult,
  formatGraphSummary,
  formatGraphView,
  formatRelatedResult,
  formatSkippedLinks,
  graphActive,
  graphCorpus,
  hasGraphBlock,
  loadConfig,
  neuralHealth,
  neuralNote,
  openLibrary,
  parseMetaFlags,
  planJson,
  poolFor,
  rateLimitLine,
  refineBy,
  resetNeuralHealth,
  resolveEmbedding,
  resolveGraph,
  sgrepHintOf,
  storeRoot,
  validateMetaFilter
} from "./chunk-GVK5FZ2N.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-GWO4SI2K.js";
import "./chunk-DX5GXZY6.js";
import "./chunk-5N6NSZWG.js";
import "./chunk-7KO66BL4.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-KZNICVLK.js";
import "./chunk-KMMJQDIJ.js";
import "./chunk-3SYJYB7Y.js";

// src/cli.ts
var args = process.argv.slice(2);
var cmd = args[0];
if (cmd === "--version" || cmd === "-v" || cmd === "version") {
  console.log(VERSION);
  process.exit(0);
}
if (cmd === "documents" && (args.includes("--help") || args.includes("-h"))) {
  console.log(DOCUMENTS_HELP);
  process.exit(0);
}
if (cmd === "serve" || cmd === "key") {
  const { runHttpCommand } = await import("./command-GNNSS3XN.js");
  process.exit(await runHttpCommand(args));
}
if (cmd === void 0 || args.includes("--help") || args.includes("-h") || cmd === "help") {
  const hc = loadConfig();
  console.log(HELP + embeddingHelp(hc) + metadataHelp(hc) + visionHelp(hc) + graphHelp(hc));
  process.exit(0);
}
var flag = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : void 0;
};
var has = (n) => args.includes(n);
var VALUE_FLAGS = ["--corpus", "-k", "--per-file", "--per-document", "--dedupe", "--id", "--title", "--ext", "--exclude", "--meta", "--sort"];
var positional = args.slice(1).filter((a, i, all2) => !a.startsWith("-") && !VALUE_FLAGS.includes(all2[i - 1] ?? ""));
var local = { coldWaitMs: coldWaitFromEnv() };
var lib = openLibrary(void 0, void 0, { local });
var k = Number(flag("-k") ?? 6);
var perFile = flag("--per-file") ? Number(flag("--per-file")) : void 0;
if (cmd === "documents" && (positional.length > 1 || flag("--corpus") !== void 0 && positional[0] !== void 0 && positional[0] !== flag("--corpus"))) {
  console.error("nexus-librarian: documents takes ONE library: documents <id>, or documents --corpus <id> (nexus-librarian documents --help)");
  process.exit(2);
}
var corpus = flag("--corpus") ?? (cmd === "documents" ? positional[0] : void 0);
var perDocument = flag("--per-document") !== void 0 ? Number(flag("--per-document")) : void 0;
var dedupe = flag("--dedupe") ?? "none";
if (perDocument !== void 0 && (!Number.isInteger(perDocument) || perDocument < 1) || !["none", "document", "stem"].includes(dedupe)) {
  console.error("nexus-librarian: --per-document needs a whole number of at least 1, and --dedupe is none, document or stem");
  process.exit(2);
}
var all = has("--all");
var metaFlags = args.flatMap((a, i) => a === "--meta" && args[i + 1] !== void 0 ? [args[i + 1]] : []);
var metaFilter = (ids) => {
  if (!metaFlags.length) return void 0;
  try {
    const f = metaFieldsOf(lib.cfg, lib.cfg.corpora.filter((c) => ids.includes(c.id)));
    return validateMetaFilter(parseMetaFlags(metaFlags), f.names, "--meta", f.dates);
  } catch (e) {
    console.error(`nexus-librarian: ${e.message}${/unknown metadata field/.test(e.message) ? ' (--meta needs a "metadata" block in the configuration of the library it searches)' : ""}`);
    return process.exit(2);
  }
};
async function finish() {
  try {
    await closeLocalEmbedders({ loadWaitMs: DEFAULT_LOAD_TIMEOUT_MS });
  } catch {
  }
  await Promise.all([process.stdout, process.stderr].map((st) => new Promise((resolve) => {
    try {
      st.write("", () => resolve());
    } catch {
      resolve();
    }
  })));
  return process.exit(process.exitCode ?? 0);
}
var usage = () => {
  console.error("(nexus-librarian --help shows every command with an example)\nusage: nexus-librarian list | index [corpus] [--force] [--count-pages] | search <query> | ask <query> | eval <cases.tsv> [-k N] [--corpus ID] [--all] [--json]\n       nexus-librarian documents [<id>] [--meta key=value] [--sort field] [--json | --csv]   (one row per document of a library)\n       nexus-librarian doctor [--corpus ID] [--all] [--json]   (is semantic search answering? exit 0 = ok or off by choice, 1 = degraded: word matching only)\n       nexus-librarian add <dir> [--id x] [--title t] [--ext .md,.txt] [--exclude a,b] [--project] [--everywhere] [--dry-run] [--force] [--json] | remove <id> [--delete-index] | refresh [id] [--force] | scope | scope <id> --everywhere|--local\n       nexus-librarian status [--json]   (every registered library: root, in scope here, everywhere, files, last indexed)");
  return process.exit(2);
};
async function setupCommand() {
  const json = has("--json");
  const say = (human, data) => console.log(json ? JSON.stringify(data, null, 2) : human);
  try {
    switch (cmd) {
      case "add": {
        const dir = positional[0];
        if (!dir) usage();
        const s = await addCorpus({ path: dir, ...flag("--id") ? { id: flag("--id") } : {}, ...flag("--title") ? { title: flag("--title") } : {}, ...flag("--ext") ? { extensions: flag("--ext") } : {}, ...flag("--exclude") ? { exclude: flag("--exclude") } : {}, ...has("--project") ? { scope: "project" } : {}, ...has("--everywhere") ? { everywhere: true } : {}, ...has("--dry-run") ? { dryRun: true } : {}, ...has("--force") ? { force: true } : {} });
        say(formatSetupSummary(s), { ...s, scopeNote: scopeNote(s).map((l) => l.trim()) });
        if (s.overCap || s.dryRun && s.files === 0 && !has("--force")) process.exitCode = 3;
        return true;
      }
      case "remove": {
        const id = positional[0];
        if (!id) usage();
        const r = await removeCorpus(id, has("--delete-index") ? { deleteIndex: true } : {});
        say(`Removed corpus "${r.id}" from ${r.removedFrom.join(", ")}${r.indexDeleted ? "; its index was deleted" : ""}. Your documents were not touched.`, r);
        return true;
      }
      case "refresh": {
        if (has("--count-pages")) {
          const cfg = loadConfig();
          const ts = cfg.corpora.filter((x) => !positional[0] || x.id === positional[0]);
          if (positional[0] && !ts.length) {
            console.error(`No library "${positional[0]}". Known: ${cfg.corpora.map((x) => x.id).join(", ")}.`);
            process.exit(3);
          }
          const ps = [];
          for (const c of ts) ps.push(await pageReadPlan(c, cfg, storeRoot(cfg)));
          say(ps.map(formatPageReadPlan).join("\n") || "No library.", ps);
          if (ps.some((p) => p.state === "none" || p.state === "invalid" || p.state === "refused")) process.exitCode = 3;
          return true;
        }
        const r = await refreshCorpus(positional[0], { ...has("--force") ? { force: true } : {}, onLockWait: (h, sec) => {
          if (!json) console.error(`nexus-librarian: another process is indexing this library (pid ${h?.pid ?? "unknown"}, started ${h?.started ?? "unknown"}); waiting up to ${sec} s for it (LIBRARIAN_LOCK_WAIT_SEC)`);
        }, onPdfCopyProgress: (p) => {
          if (!json && p.status !== "unchanged") console.error(`  [pdf ${p.done}/${p.total}] ${p.rel}: ${p.status}${p.reason ? " (" + p.reason + ")" : ""}`);
        }, onPageReadProgress: (p) => {
          if (!json) console.error(`  [page ${p.done}/${p.total}] ${p.rel} p.${p.page}: ${p.status}${p.reason ? " (" + p.reason + ")" : ""} (${p.ms} ms)`);
        } });
        say(r.map(formatRefresh).join("\n") || "Nothing to refresh.", r);
        if (r.some((x) => x.error || x.pageRead?.state === "refused" || x.pageRead?.state === "invalid")) process.exitCode = 3;
        return true;
      }
      case "scope": {
        const id = positional[0];
        if (id) {
          if (has("--everywhere") === has("--local")) {
            console.error("usage: nexus-librarian scope <id> --everywhere | --local   (--everywhere: searched from every directory; --local: only from inside its own folder)");
            process.exit(2);
          }
          const r = await setCorpusScope(id, has("--everywhere"));
          say(formatScopeChange(r), r);
          return true;
        }
        const d = describeScope();
        say(formatScope(d), d);
        return true;
      }
      case "status": {
        const r = libraryStatus();
        say(formatStatus(r), r);
        return true;
      }
      default:
        return false;
    }
  } catch (e) {
    if (e instanceof SetupError) {
      console.error(json ? JSON.stringify({ error: e.code, message: e.message }) : e.message);
      process.exit(3);
    }
    throw e;
  }
}
if (await setupCommand()) await finish();
var graphBlock = hasGraphBlock(lib.cfg);
var graphOn = graphActive(lib.cfg);
if (![...["list", "index", "search", "ask", "eval", "doctor", "documents"], ...graphBlock ? ["entity", "related"] : []].includes(cmd ?? "")) {
  console.error(`nexus-librarian: unknown command "${cmd}".

${HELP}`);
  process.exit(2);
}
if (!lib.cfg.corpora.length && cmd !== "doctor") {
  console.error(`${NO_LIBRARY}
(The built-in cortex-docs library is missing or switched off with "builtin": false. Config files read: ~/.cortex/corpora.json, ./.cortex/corpora.json, $LIBRARIAN_CONFIG.)`);
  process.exit(3);
}
var unknownCorpus = () => {
  if (corpus && !lib.cfg.corpora.some((c) => c.id === corpus)) {
    console.error(`No library "${corpus}". Known: ${lib.cfg.corpora.map((c) => c.id).join(", ")}.`);
    process.exit(3);
  }
};
try {
  switch (cmd) {
    case "list":
      console.log(JSON.stringify(lib.list(), null, 2));
      break;
    case "index":
      if (positional[0] && !lib.cfg.corpora.some((c) => c.id === positional[0])) {
        console.error(`No library "${positional[0]}". Known: ${lib.cfg.corpora.map((c) => c.id).join(", ")}. Nothing was indexed.`);
        process.exit(3);
      }
      for (const c of lib.cfg.corpora.filter((x) => !positional[0] || x.id === positional[0])) {
        if (has("--verify-adopt")) {
          if (!positional[0]) {
            console.error("nexus-librarian: --verify-adopt needs a library: nexus-librarian index <library> --verify-adopt");
            process.exitCode = 3;
            break;
          }
          try {
            await withLibraryLock(storeRoot(lib.cfg), c.id, async () => {
              const a = await verifyAdopt(c, lib.cfg, storeRoot(lib.cfg), process.env, { local });
              for (const l of a.lines) console.log(l);
              if (a.exitCode) process.exitCode = Math.max(Number(process.exitCode ?? 0), a.exitCode);
            }, { onWait: (h, sec) => console.error(`nexus-librarian: library "${c.id}" is being indexed by pid ${h?.pid ?? "unknown"} (started ${h?.started ?? "unknown"}); waiting up to ${sec} s for it (LIBRARIAN_LOCK_WAIT_SEC)`) });
          } catch (err) {
            if (err instanceof LibraryBusyError) {
              console.error(`nexus-librarian: ${err.message}`);
              process.exitCode = 3;
            } else throw err;
          }
          continue;
        }
        if (has("--count-pages")) {
          const p = await pageReadPlan(c, lib.cfg, storeRoot(lib.cfg));
          console.log(formatPageReadPlan(p));
          if (p.state === "none" || p.state === "invalid" || p.state === "refused") process.exitCode = 3;
          continue;
        }
        try {
          await withLibraryLock(storeRoot(lib.cfg), c.id, async () => {
            const x = await extractCorpus(c, storeRoot(lib.cfg), { ...has("--force") ? { force: true } : {}, onProgress: (p) => {
              if (p.total <= 200 || p.done % 10 === 0 || p.status !== "ok" && p.status !== "partial" || p.done === p.total) console.error(`  [${p.done}/${p.total}] ${p.rel}  ${p.status}${p.cached ? " (unchanged or cached)" : ` (${p.ms} ms)`}`);
            } });
            if (x.total) console.log(formatExtractSummary(x));
            const r = buildIndex(c, storeRoot(lib.cfg));
            console.log(`${c.id}: ${r.chunks.length} chunks (${r.reparsed} files parsed, ${r.reused} reused, ${r.removed} removed)`);
            if (r.skippedLinks) console.log(`${c.id}: ${formatSkippedLinks(r.skippedLinks)}`);
            const mx = await metaCorpus(c, lib.cfg, storeRoot(lib.cfg), has("--force") ? { force: true } : {});
            if (mx) console.log(formatMetaSummary(mx));
            const px = await pdfCopyCorpus(c, lib.cfg, storeRoot(lib.cfg), { ...has("--force") ? { force: true } : {}, onProgress: (p) => {
              if (p.status !== "unchanged") console.error(`  [pdf ${p.done}/${p.total}] ${p.rel}: ${p.status}${p.reason ? " (" + p.reason + ")" : ""}${p.ms ? ` (${p.ms} ms)` : ""}`);
            } });
            if (px) console.log(formatPdfCopySummary(px));
            const rx = await pageReadCorpus(c, lib.cfg, storeRoot(lib.cfg), { ...has("--force") ? { force: true } : {}, onProgress: (p) => console.error(`  [page ${p.done}/${p.total}] ${p.rel} p.${p.page}: ${p.status}${p.reason ? " (" + p.reason + ")" : ""} (${p.ms} ms)`) });
            if (rx) {
              console.log(formatPageReadSummary(rx));
              if (rx.state !== "on") process.exitCode = Math.max(Number(process.exitCode ?? 0), 3);
            }
            const gx = await graphCorpus(c, lib.cfg, storeRoot(lib.cfg), process.env, has("--force") ? { force: true } : {});
            if (gx) {
              console.log(formatGraphSummary(c.id, gx));
              if (gx.state === "invalid" || gx.state === "failed") process.exitCode = Math.max(Number(process.exitCode ?? 0), 3);
            }
            const e = await embedIndex(c, lib.cfg, storeRoot(lib.cfg), process.env, { local, ...has("--yes") ? { yes: true } : {}, ...has("--dry-run") ? { dryRun: true } : {}, ...has("--force") ? { force: true } : {}, onProgress: (p) => console.error(`  embedding [${p.done}/${p.total}] passages (${p.ms} ms)`), onWait: (w) => console.error(rateLimitLine(w)) });
            for (const l of e.lines) console.log(l);
            if (e.exitCode) process.exitCode = Math.max(Number(process.exitCode ?? 0), e.exitCode);
          }, { onWait: (h, sec) => console.error(`nexus-librarian: library "${c.id}" is being indexed by pid ${h?.pid ?? "unknown"} (started ${h?.started ?? "unknown"}); waiting up to ${sec} s for it (LIBRARIAN_LOCK_WAIT_SEC)`) });
        } catch (err) {
          if (err instanceof LibraryBusyError) {
            console.error(`nexus-librarian: ${err.message}`);
            process.exitCode = 3;
          } else throw err;
        }
      }
      break;
    case "search": {
      const q = positional.join(" ");
      if (!q) usage();
      unknownCorpus();
      const plan = lib.plan({ ...corpus ? { corpus } : {}, ...all ? { all } : {} });
      const meta = metaFilter(plan.searched.map((e) => e.id));
      const refine = refineBy(dedupe, perDocument);
      const found = await lib.searchAsync(q, { ...corpus ? { corpus } : {}, k, ...perFile ? { perFile } : {}, ...all ? { all } : {}, ...meta ? { meta } : {}, ...refine ? { pool: poolFor(k, perDocument), refine } : {} });
      const hits = found.hits;
      const better = lib.better(q, hits, plan);
      const pend = lib.pending(plan);
      const gv = graphOn ? lib.graph(hits, plan) : null;
      console.log(has("--json") ? JSON.stringify({ hits: refine ? hits.map((h) => ({ ...h, docKey: h.rel })) : hits, ...planJson(plan), ...pend.length ? { notExtracted: pend } : {}, ...better ? { better: { corpus: better.corpus, file: better.rel } } : {}, ...found.note ? { note: found.note } : {}, ...found.rerank ? { rerank: found.rerank } : {}, ...gv ? { graph: gv.graph, related: gv.related, ...gv.note ? { graphNote: gv.note } : {} } : {} }, null, 2) : `${hits.map((h) => `[${h.n}] ${h.cite ?? `${h.rel}${h.heading ? " \u203A " + h.heading : ""}:${h.start}-${h.end}`}  (${h.score}, ${h.via.join("+")}${h.rerankScore !== void 0 ? `, rerank ${h.rerankScore}` : ""})
    ${h.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n") || "No matches."}

${describePlan(plan, "cli", better, pend).join("\n")}${found.note ? `
${found.note}` : ""}${found.rerank?.state === "ok" ? `
Ordered by the reranker blended with the ${found.rerank.blendBy === "similarity" ? "meaning similarity" : "fused order"} (blend ${found.rerank.blend}; the first ${found.rerank.candidates} passages were reranked).` : ""}${gv ? `
${formatGraphView(gv).join("\n")}` : ""}`);
      break;
    }
    // (without -k the configuration's `answer.passages` applies, else 6)
    case "ask": {
      const q = positional.join(" ");
      if (!q) usage();
      unknownCorpus();
      const refine = refineBy(dedupe, perDocument);
      const reads = answerReads(lib.cfg.answer);
      const askK = flag("-k") !== void 0 ? k : reads.passagesSet ? reads.passages : 6;
      const r = await lib.ask(q, { ...corpus ? { corpus } : {}, ...flag("-k") !== void 0 ? { k } : {}, ...all ? { all } : {}, ...refine ? { pool: poolFor(askK, perDocument), refine } : {} });
      const gv = graphOn ? lib.graph(r.hits, r.plan) : null;
      console.log(has("--json") ? JSON.stringify({ answer: r.answer, sources: r.answer.sources, hits: refine ? r.hits.map((h) => ({ ...h, docKey: h.rel })) : r.hits, ...planJson(r.plan), ...lib.pending(r.plan).length ? { notExtracted: lib.pending(r.plan) } : {}, ...r.better ? { better: { corpus: r.better.corpus, file: r.better.rel } } : {}, ...r.note ? { note: r.note } : {}, ...r.rerank ? { rerank: r.rerank } : {}, ...gv ? { graph: gv.graph, related: gv.related, ...gv.note ? { graphNote: gv.note } : {} } : {} }, null, 2) : `${formatAnswer(r.answer)}

${describePlan(r.plan, "cli", r.better, lib.pending(r.plan)).join("\n")}${r.note ? `
${r.note}` : ""}${gv ? `
${formatGraphView(gv).join("\n")}` : ""}`);
      break;
    }
    case "eval": {
      const f = positional[0];
      if (!f) usage();
      const cases = loadCases(f);
      const searched = lib.plan({ ...corpus ? { corpus } : {} }).searched.map((e) => e.id);
      const libs = lib.cfg.corpora.filter((c) => searched.includes(c.id));
      const neuralMissed = /* @__PURE__ */ new Map();
      const rerankMissed = /* @__PURE__ */ new Map();
      const neuralWhy = () => {
        for (const c of libs) {
          const o = neuralHealth()[c.id];
          if (o && o.state !== "ok") return neuralNote(c.id, o, fallbackLabel(engineOf(lib.cfg, c), process.env, sgrepHintOf(c)));
          const e = resolveEmbedding(lib.cfg, c, process.env);
          if (e.kind === "invalid" || e.kind === "off" && e.killed && engineOf(lib.cfg, c) !== "sgrep") return `Neural embeddings were not used for ${c.id}: ${e.reason}.`;
        }
        return void 0;
      };
      const r = await evaluateAsync(cases, async (q) => {
        resetNeuralHealth();
        const found = await lib.searchAsync(q, { ...corpus ? { corpus } : {}, k, ...perFile ? { perFile } : {} });
        const why = neuralWhy();
        if (why) neuralMissed.set(q, why);
        if (found.rerank?.state === "failed" || found.rerank?.state === "off") rerankMissed.set(q, found.rerank.reason ?? "no reason given");
        return found.hits;
      }, k);
      const note = missedLegsNote(cases, neuralMissed, rerankMissed);
      console.log(`cases=${r.cases} positives=${r.positives} hit@1=${r.hitAt1}/${r.positives} hit@${k}=${r.hitAtK}/${r.positives} negatives-that-fired=${r.negFire}/${r.negatives}`);
      if (note) console.log(note);
      for (const m of r.misses) console.log("MISS", m.query.slice(0, 70), "| want", m.expected.join("|"), "| got", m.got.join(", "));
      break;
    }
    case "doctor": {
      if (corpus && !lib.cfg.corpora.some((c) => c.id === corpus)) {
        console.error(`No corpus "${corpus}". Known: ${lib.cfg.corpora.map((c) => c.id).join(", ")}.`);
        process.exit(3);
      }
      const r = await doctorReportAsync(lib.cfg, { ...corpus ? { corpus } : {}, ...all ? { all } : {}, local });
      console.log(has("--json") ? JSON.stringify(r, null, 2) : formatDoctor(r));
      process.exitCode = doctorExitCode(r);
      break;
    }
    case "entity":
    case "related": {
      const ref = positional.join(" ");
      if (!ref) {
        console.error(`usage: nexus-librarian ${cmd} ${cmd === "entity" ? "<id|name>" : "<document|passage>"} [--corpus ID] [--all] [--json]`);
        process.exit(2);
      }
      if (!graphOn) {
        const why = lib.cfg.corpora.map((c) => resolveGraph(lib.cfg, c)).find((r) => r.kind === "invalid" || r.kind === "off");
        console.error(`nexus-librarian: the entity graph is not available${why && (why.kind === "invalid" || why.kind === "off") ? `: ${why.reason}` : ""}.`);
        process.exit(3);
      }
      unknownCorpus();
      const plan = lib.plan({ ...corpus ? { corpus } : {}, ...all ? { all } : {} });
      const ids = plan.searched.map((e) => e.id);
      if (cmd === "entity") {
        let r = ref.includes(":") ? lib.entity(ref, corpus ? [corpus] : void 0) : lib.entity(ref, ids);
        if (ref.includes(":") && !r.entity && !r.matches) r = lib.entity(ref, ids);
        console.log(has("--json") ? JSON.stringify(r, null, 2) : formatEntityResult(ref, r));
      } else {
        let r = lib.related(ref, ids);
        if (!r.found && !corpus) r = lib.related(ref);
        console.log(has("--json") ? JSON.stringify(r, null, 2) : formatRelatedResult(ref, r));
      }
      break;
    }
    case "documents": {
      unknownCorpus();
      const plan = lib.plan({ ...corpus ? { corpus } : {}, ...all ? { all } : {} });
      const libs = lib.cfg.corpora.filter((c) => plan.searched.some((e) => e.id === c.id));
      const meta = metaFilter(plan.searched.map((e) => e.id));
      const sort = flag("--sort");
      let rows;
      try {
        rows = listDocuments(lib.cfg, libs, process.env, { ...meta ? { filter: { meta } } : {}, ...sort ? { sort } : {} });
      } catch (e) {
        console.error(`nexus-librarian: ${e.message}`);
        process.exit(2);
      }
      if (has("--json")) console.log(JSON.stringify(rows, null, 2));
      else if (has("--csv")) process.stdout.write(documentsCsv(rows));
      else console.log(formatDocuments(rows));
      if (!libs.length) console.error(describePlan(plan, "cli").join("\n"));
      break;
    }
    default:
      console.error(`nexus-librarian: unknown command "${cmd}".

${HELP}`);
      process.exit(2);
  }
} finally {
  await closeLocalEmbedders({ loadWaitMs: DEFAULT_LOAD_TIMEOUT_MS });
}
await finish();
//# sourceMappingURL=cli.js.map
