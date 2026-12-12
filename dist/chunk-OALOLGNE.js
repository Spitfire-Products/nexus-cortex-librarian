import {
  buildIndex,
  resolveScope,
  semanticHealth,
  sgrepBinary,
  sgrepSearch,
  sgrepTimeoutMs,
  storeRoot
} from "./chunk-47MLTDBR.js";

// src/eval.ts
import fs from "node:fs";
import path from "node:path";
function parseCases(tsv) {
  return tsv.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((l) => {
    const [q, exp = "-"] = l.split("	");
    return { query: q.trim(), expected: exp.trim() === "-" ? [] : exp.split("|").map((x) => x.trim()).filter(Boolean) };
  });
}
function evaluate(cases, run, k, minScore = 0) {
  let pos = 0, neg = 0, hitK = 0, hit1 = 0, fire = 0;
  const misses = [];
  for (const c of cases) {
    const got = run(c.query).filter((h) => h.score >= minScore).slice(0, k).map((h) => path.basename(h.file));
    if (!c.expected.length) {
      neg++;
      if (got.length) fire++;
      continue;
    }
    pos++;
    if (c.expected.includes(got[0] ?? "")) hit1++;
    if (got.some((g) => c.expected.includes(g))) hitK++;
    else misses.push({ query: c.query, expected: c.expected, got });
  }
  return { cases: cases.length, positives: pos, negatives: neg, hitAtK: hitK, hitAt1: hit1, negFire: fire, misses };
}
var loadCases = (file) => parseCases(fs.readFileSync(file, "utf8"));

// src/doctor.ts
import path2 from "node:path";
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
function doctorReport(cfg, o = {}) {
  const env = o.env ?? process.env;
  const store = storeRoot(cfg, env);
  const inScope = new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id));
  const corpora = doctorScope(cfg, o).map((c) => {
    const idx = buildIndex(c, store);
    const folders = [];
    if (c.semantic !== false) {
      for (const root of c.paths) {
        sgrepSearch(PROBE_QUERY, root, 5, path2.join(store, ".sgrep-cache"), env);
        const h = semanticHealth()[root];
        folders.push({ path: root, state: h?.state ?? "error", ms: h?.ms ?? 0, hits: h?.hits ?? 0 });
      }
    }
    const bad = worst(folders.map((f) => f.state));
    return {
      id: c.id,
      title: c.title ?? c.id,
      inScope: inScope.has(c.id),
      files: idx.reused + idx.reparsed,
      chunks: idx.chunks.length,
      index: { rebuilt: idx.reparsed > 0 || idx.removed > 0, reused: idx.reused, reparsed: idx.reparsed, removed: idx.removed },
      semantic: c.semantic !== false,
      status: c.semantic === false ? "off" : bad ? "degraded" : "ok",
      ...bad ? { degraded: bad } : {},
      folders
    };
  });
  return { sgrep: { binary: sgrepBinary(env), timeoutMs: sgrepTimeoutMs(env) }, probe: PROBE_QUERY, corpora, ok: corpora.every((c) => c.status !== "degraded") };
}
var doctorExitCode = (r) => r.ok ? 0 : 1;
var secs = (ms) => ms < 1e3 ? `${ms} ms` : `${Math.round(ms / 100) / 10} s`.replace(/\.0 s$/, " s");
function degradedSentence(state, timeoutMs) {
  const off = 'or set "semantic": false for this library';
  if (state === "timeout") return `semantic search is not answering in time for this library (${secs(timeoutMs)} limit): results use word matching only. Install the incremental build with \`cortex tools install\`, ${off}.`;
  if (state === "absent") return `semantic search is not installed (no sgrep found): results use word matching only. Install it with \`cortex tools install\`, ${off}.`;
  return `semantic search failed for this library (sgrep returned an error): results use word matching only. Run sgrep by hand on the folder to see why, ${off}.`;
}
function formatDoctor(r) {
  const lines = [`sgrep: ${r.sgrep.binary ?? "not installed"}   (probe limit ${secs(r.sgrep.timeoutMs)}, probe question "${r.probe}")`];
  if (!r.corpora.length) {
    lines.push("No library to check.");
    return lines.join("\n");
  }
  const idW = Math.max(...r.corpora.map((c) => c.id.length));
  const filesW = Math.max(...r.corpora.map((c) => String(c.files).length));
  for (const c of r.corpora) {
    const idx = c.index.rebuilt ? `rebuilt now (${c.index.reparsed} re-read, ${c.index.reused} reused, ${c.index.removed} gone)` : `reused (${c.index.reused} files unchanged)`;
    lines.push("", `${c.id.padEnd(idW)}  ${String(c.files).padStart(filesW)} files  index ${idx}`);
    if (!c.semantic) {
      lines.push(`  semantic search off for this library`);
      continue;
    }
    const pathW = Math.max(...c.folders.map((f) => f.path.length));
    for (const f of c.folders) lines.push(`  semantic ${f.state.padEnd(7)} ${String(f.ms).padStart(6)} ms  ${String(f.hits).padStart(3)} hits  ${f.path.padEnd(pathW)}`.trimEnd());
    if (c.degraded) lines.push(`  ${degradedSentence(c.degraded, r.sgrep.timeoutMs)}`);
  }
  lines.push("", r.ok ? "Semantic search is working (or off by choice) for every library checked." : "At least one library is answering with word matching only (exit code 1).");
  return lines.join("\n");
}

export {
  parseCases,
  evaluate,
  loadCases,
  PROBE_QUERY,
  doctorScope,
  doctorReport,
  doctorExitCode,
  degradedSentence,
  formatDoctor
};
//# sourceMappingURL=chunk-OALOLGNE.js.map
