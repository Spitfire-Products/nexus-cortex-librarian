import {
  formatAnswer,
  loadConfig,
  openLibrary
} from "./chunk-47MLTDBR.js";

// src/ops.ts
async function runReadOp(lib, op, a) {
  const { query, corpus, k, all, cwd, lexical } = a;
  if (op === "search") {
    return lib.search(query, { ...corpus ? { corpus } : {}, ...k ? { k } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {}, ...lexical ? { lexical: true } : {} }).map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: h.text.slice(0, 700) }));
  }
  return formatAnswer((await lib.ask(query, { ...corpus ? { corpus } : {}, ...k ? { k } : {}, ...all ? { all } : {}, ...cwd ? { cwd } : {} })).answer);
}
function runConfigured(op, a, env, cwd) {
  return runReadOp(openLibrary(loadConfig(env, cwd), env), op, a);
}

export {
  runReadOp,
  runConfigured
};
//# sourceMappingURL=chunk-AVW75X33.js.map
