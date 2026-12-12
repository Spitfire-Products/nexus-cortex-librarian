import {
  describePlan,
  formatAnswer,
  loadConfig,
  openLibrary,
  planJson
} from "./chunk-WGBHK4HW.js";

// src/ops.ts
async function runReadOp(lib, op, a) {
  const { query, corpus, k, all, cwd, lexical } = a;
  const scope = { ...corpus ? { corpus } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {} };
  const plan = lib.plan(scope);
  if (op === "search") {
    const found = lib.search(query, { ...scope, ...k ? { k } : {}, ...lexical ? { lexical: true } : {} });
    const better = lexical ? null : lib.better(query, found, plan);
    const lines = describePlan(plan, "tool", better);
    const hits = found.map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: h.text.slice(0, 700) }));
    return { ...planJson(plan), ...lines.length > 1 ? { note: lines.slice(1).join(" ") } : {}, ...better ? { better: { corpus: better.corpus, file: better.rel } } : {}, hits };
  }
  const r = await lib.ask(query, { ...scope, ...k ? { k } : {} });
  return `${formatAnswer(r.answer)}

${describePlan(r.plan, "tool", r.better).join("\n")}`;
}
function runConfigured(op, a, env, cwd) {
  return runReadOp(openLibrary(loadConfig(env, cwd), env), op, a);
}

export {
  runReadOp,
  runConfigured
};
//# sourceMappingURL=chunk-2JCUQEAJ.js.map
