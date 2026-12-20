import {
  describePlan,
  formatAnswer,
  loadConfig,
  openAt,
  openLibrary,
  planJson
} from "./chunk-PKGPM4TZ.js";

// src/ops.ts
async function runReadOp(lib, op, a) {
  const { query, corpus, k, all, cwd, lexical } = a;
  const scope = { ...corpus ? { corpus } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {} };
  const plan = lib.plan(scope);
  if (op === "search") {
    const res = await lib.searchAsync(query, { ...scope, ...k ? { k } : {}, ...lexical ? { lexical: true } : {} });
    const found = res.hits;
    const better = lexical ? null : lib.better(query, found, plan);
    const lines = describePlan(plan, "tool", better, lib.pending(plan));
    const noteLines = [...lines.slice(1), ...res.note ? [res.note] : []];
    const hits = found.map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: h.text.slice(0, 700), ...h.loc ? { loc: h.loc, ...h.cite ? { cite: h.cite } : {}, open: openAt(h.loc) } : {}, ...h.meta ? { meta: h.meta } : {}, ...h.rerankScore !== void 0 ? { rerankScore: h.rerankScore } : {} }));
    return { ...planJson(plan), ...noteLines.length ? { note: noteLines.join(" ") } : {}, ...res.rerank ? { rerank: res.rerank } : {}, ...better ? { better: { corpus: better.corpus, file: better.rel } } : {}, hits };
  }
  const r = await lib.ask(query, { ...scope, ...k ? { k } : {} });
  return `${formatAnswer(r.answer)}

${describePlan(r.plan, "tool", r.better, lib.pending(r.plan)).join("\n")}${r.note ? `
${r.note}` : ""}`;
}
function runConfigured(op, a, env, cwd, allowedCorpora) {
  return runReadOp(openLibrary(loadConfig(env, cwd, void 0, allowedCorpora), env), op, a);
}

export {
  runReadOp,
  runConfigured
};
//# sourceMappingURL=chunk-R2JSO5SJ.js.map
