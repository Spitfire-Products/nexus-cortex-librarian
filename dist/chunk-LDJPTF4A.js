import {
  describePlan,
  formatAnswer,
  formatGraphView,
  loadConfig,
  openAt,
  openLibrary,
  planJson
} from "./chunk-DPHEFOHY.js";

// src/ops.ts
async function runReadOp(lib, op, a) {
  const { query, corpus, k, all, cwd, lexical } = a;
  const scope = { ...corpus ? { corpus } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {} };
  const plan = lib.plan(scope);
  if (op === "entity") {
    const ids = plan.searched.map((e) => e.id);
    return a.id ? lib.entity(a.id, corpus ? [corpus] : void 0) : lib.entity(a.name ?? "", ids);
  }
  if (op === "related") {
    const r2 = lib.related(a.document ?? "", plan.searched.map((e) => e.id));
    return r2.found || corpus ? r2 : lib.related(a.document ?? "");
  }
  if (op === "search") {
    const res = await lib.searchAsync(query, { ...scope, ...k ? { k } : {}, ...lexical ? { lexical: true } : {} });
    const found = res.hits;
    const better = lexical ? null : lib.better(query, found, plan);
    const lines = describePlan(plan, "tool", better, lib.pending(plan));
    const noteLines = [...lines.slice(1), ...res.note ? [res.note] : []];
    const hits = found.map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: h.text.slice(0, 700), ...h.loc ? { loc: h.loc, ...h.cite ? { cite: h.cite } : {}, open: openAt(h.loc) } : {}, ...h.meta ? { meta: h.meta } : {}, ...h.rerankScore !== void 0 ? { rerankScore: h.rerankScore } : {} }));
    const gv2 = lib.graph(found, plan);
    return { ...planJson(plan), ...noteLines.length ? { note: noteLines.join(" ") } : {}, ...res.rerank ? { rerank: res.rerank } : {}, ...better ? { better: { corpus: better.corpus, file: better.rel } } : {}, hits, ...gv2 ? { graph: gv2.graph, related: gv2.related, ...gv2.note ? { graphNote: gv2.note } : {} } : {} };
  }
  const r = await lib.ask(query, { ...scope, ...k ? { k } : {} });
  const gv = lib.graph(r.hits, r.plan);
  return `${formatAnswer(r.answer)}

${describePlan(r.plan, "tool", r.better, lib.pending(r.plan)).join("\n")}${r.note ? `
${r.note}` : ""}${gv ? `
${formatGraphView(gv).join("\n")}` : ""}`;
}
function runConfigured(op, a, env, cwd, allowedCorpora) {
  return runReadOp(openLibrary(loadConfig(env, cwd, void 0, allowedCorpora), env), op, a);
}

export {
  runReadOp,
  runConfigured
};
//# sourceMappingURL=chunk-LDJPTF4A.js.map
