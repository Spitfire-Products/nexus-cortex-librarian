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
async function evaluateAsync(cases, run, k, minScore = 0) {
  const answers = /* @__PURE__ */ new Map();
  for (const c of cases) if (!answers.has(c.query)) answers.set(c.query, await run(c.query));
  return evaluate(cases, (q) => answers.get(q) ?? [], k, minScore);
}
var loadCases = (file) => parseCases(fs.readFileSync(file, "utf8"));

export {
  parseCases,
  evaluate,
  evaluateAsync,
  loadCases
};
//# sourceMappingURL=chunk-TUKEOVB4.js.map
