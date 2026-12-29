import {
  alreadyMasked,
  answerForReader,
  composed,
  describePlan,
  formatGraphView,
  guardPrinted,
  guarding,
  hiddenLibraries,
  loadConfig,
  noticeOf,
  openAt,
  openLibrary,
  openToReader,
  planJson,
  redactStrings,
  unknownLine,
  withheldSentence
} from "./chunk-QIXA45G5.js";

// src/ops.ts
async function runReadOp(lib, op, a, env = process.env) {
  const { query, corpus, k, all, cwd, lexical, exclude } = a;
  const reader = { point: "agent" };
  const g = guarding(env, cwd);
  if (g.policy.invalid !== void 0) return `Nothing is returned: the redaction policy cannot be used (${g.policy.invalid}).`;
  const scope = { ...corpus ? { corpus } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {} };
  const plan = lib.plan(scope);
  const open = (ids) => openToReader(lib.cfg, ids, reader);
  const told = (r2) => {
    const safe = redactStrings(r2, g, reader);
    const redaction = noticeOf(g);
    return redaction ? { ...safe, redaction } : safe;
  };
  if (op === "entity") {
    const ids = open(plan.searched.map((e) => e.id));
    return told(a.id ? lib.entity(a.id, open(corpus ? [corpus] : lib.cfg.corpora.map((c) => c.id)), { g, reader }) : lib.entity(a.name ?? "", ids, { g, reader }));
  }
  if (op === "related") {
    const r2 = lib.related(a.document ?? "", open(plan.searched.map((e) => e.id)), { g, reader });
    return told(r2.found || corpus ? r2 : lib.related(a.document ?? "", open(lib.cfg.corpora.map((c) => c.id)), { g, reader }));
  }
  const excluding = lib.exclusion(exclude, { ...scope, reader, guarding: g });
  if (op === "search") {
    const res = await lib.searchAsync(query, { ...scope, ...k ? { k } : {}, ...lexical ? { lexical: true } : {}, reader, guarding: g, excluding });
    const found = res.hits;
    let better = lexical ? null : lib.better(query, found, plan, excluding);
    if (better && !open([better.corpus]).length) better = null;
    const lines = describePlan(plan, "tool", better, lib.pending(plan, excluding));
    const noteLines = [...lines.slice(1), ...res.note ? [res.note] : [], ...!found.length && res.redaction?.blocked ? [withheldSentence(g)] : []];
    const hits = found.map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: alreadyMasked(g, reader, h.text.slice(0, 700)), ...h.loc ? { loc: h.loc, ...h.cite ? { cite: h.cite } : {}, open: openAt(h.loc) } : {}, ...h.meta ? { meta: h.meta } : {}, ...h.rerankScore !== void 0 ? { rerankScore: h.rerankScore } : {} }));
    const gv2 = lib.graph(found, { ...plan, searched: plan.searched.filter((e) => open([e.id]).length) }, { g, reader }, excluding);
    return told({ ...planJson(plan, hiddenLibraries(lib.cfg, reader)), ...noteLines.length ? { note: noteLines.join(" ") } : {}, ...res.rerank ? { rerank: res.rerank } : {}, ...better ? { better: { corpus: better.corpus, file: better.rel } } : {}, ...excluding?.unknown.length ? { excludedUnknown: excluding.unknown } : {}, hits, ...gv2 ? { graph: gv2.graph, related: gv2.related, ...gv2.note ? { graphNote: gv2.note } : {} } : {} });
  }
  const r = await lib.ask(query, { ...scope, ...k ? { k } : {}, reader, guarding: g, excluding });
  const gv = lib.graph(r.hits, { ...r.plan, searched: r.plan.searched.filter((e) => open([e.id]).length) }, { g, reader }, excluding);
  const answer = answerForReader(r.answer, g, reader);
  const text = `${answer.text}

${describePlan(r.plan, "tool", r.better, lib.pending(r.plan, excluding)).join("\n")}${excluding?.unknown.length ? `
${unknownLine(excluding.unknown)}` : ""}${r.note ? `
${r.note}` : ""}${gv ? `
${formatGraphView(gv).join("\n")}` : ""}`;
  return composed(g, reader, guardPrinted(g, reader, text, answer.parts));
}
function runConfigured(op, a, env, cwd, allowedCorpora) {
  return runReadOp(openLibrary(loadConfig(env, cwd, void 0, allowedCorpora), env), op, { ...a, cwd: a.cwd ?? cwd }, env);
}

export {
  runReadOp,
  runConfigured
};
//# sourceMappingURL=chunk-LZC53XYB.js.map
