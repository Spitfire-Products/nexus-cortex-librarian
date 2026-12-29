// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The read operations of the MCP tools (corpus_search, corpus_answer), written once: the inline path (mcp.ts) and the worker thread (searchWorker.ts) both call
 *  runReadOp, so the JSON a tool returns is the same whichever thread computed it. */
import { openAt } from './cite.js';
import { unknownLine } from './exclude.js';
import { loadConfig } from './config.js';
import { formatGraphView } from './graphReport.js';
import { answerForReader, describePlan, openLibrary, openToReader, planJson, type Library } from './library.js';
import { alreadyMasked, composed, guardPrinted, guarding, hiddenLibraries, noticeOf, redactStrings, withheldSentence, type Reader } from './redaction.js';

export type ReadOp = 'search' | 'answer' | 'entity' | 'related';
export interface ReadArgs { query: string; corpus?: string; k?: number; all?: boolean; cwd?: string; lexical?: boolean; /** only `search` / `answer`: documents left out of this call (exclude.ts) */ exclude?: string[]; /** only `entity`: an entity id (any library the caller can see) or a name (the libraries a search would read) */ id?: string; name?: string; /** only `related`: a document (`<library>:<path>` or the path), optionally followed by `:<line>` or `:<first>-<last>` */ document?: string; }

/** corpus_search → `{ searched, notSearched, note?, hits }` (which libraries were read, which registered ones were not and the way in, the hit rows the tool prints);
 *  corpus_answer → the cited answer text, then the same Searched / Not searched lines. */
export async function runReadOp(lib: Library, op: ReadOp, a: ReadArgs, env: NodeJS.ProcessEnv = process.env): Promise<unknown> {
  const { query, corpus, k, all, cwd, lexical, exclude } = a;
  // these results are read by the calling agent, which is a hosted model as far as the policy is concerned (redaction.ts)
  const reader: Reader = { point: 'agent' }; const g = guarding(env, cwd);
  if (g.policy.invalid !== undefined) return `Nothing is returned: the redaction policy cannot be used (${g.policy.invalid}).`;
  const scope = { ...(corpus ? { corpus } : {}), ...(all ? { all } : {}), ...(cwd ? { cwd } : {}) };
  const plan = lib.plan(scope);
  // the two graph tools exist only when a `graph` block is configured (mcp.ts); each reads graph.json and nothing else
  const open = (ids: readonly string[]): string[] => openToReader(lib.cfg, ids, reader);
  const told = <T extends object>(r: T): T => { const safe = redactStrings(r, g, reader); const redaction = noticeOf(g); return redaction ? { ...safe, redaction } : safe; };
  if (op === 'entity') { const ids = open(plan.searched.map((e) => e.id)); return told(a.id ? lib.entity(a.id, open(corpus ? [corpus] : lib.cfg.corpora.map((c) => c.id)), { g, reader }) : lib.entity(a.name ?? '', ids, { g, reader })); }
  if (op === 'related') { const r = lib.related(a.document ?? '', open(plan.searched.map((e) => e.id)), { g, reader }); return told(r.found || corpus ? r : lib.related(a.document ?? '', open(lib.cfg.corpora.map((c) => c.id)), { g, reader })); }
  const excluding = lib.exclusion(exclude, { ...scope, reader, guarding: g });
  if (op === 'search') {
    const res = await lib.searchAsync(query, { ...scope, ...(k ? { k } : {}), ...(lexical ? { lexical: true } : {}), reader, guarding: g, excluding }); const found = res.hits;   // (the same passages as lib.search unless an `embedding` block applies; `res.note` exists only then)
    let better = lexical ? null : lib.better(query, found, plan, excluding); if (better && !open([better.corpus]).length) better = null; const lines = describePlan(plan, 'tool', better, lib.pending(plan, excluding)); const noteLines = [...lines.slice(1), ...(res.note ? [res.note] : []), ...(!found.length && res.redaction?.blocked ? [withheldSentence(g)] : [])];
    // a passage of an extracted document (docx, xlsx, pdf, csv) also carries loc (page / sheet range / heading path), cite (the citation to show) and open (where to open the original); `lines` then index the extracted text
    const hits = found.map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: alreadyMasked(g, reader, h.text.slice(0, 700)), ...(h.loc ? { loc: h.loc, ...(h.cite ? { cite: h.cite } : {}), open: openAt(h.loc) } : {}), ...(h.meta ? { meta: h.meta } : {}), ...(h.rerankScore !== undefined ? { rerankScore: h.rerankScore } : {}) }));
    const gv = lib.graph(found, { ...plan, searched: plan.searched.filter((e) => open([e.id]).length) }, { g, reader }, excluding);   // (null unless a searched library has a usable `graph` block: then the result carries no graph field at all)
    return told({ ...planJson(plan, hiddenLibraries(lib.cfg, reader)), ...(noteLines.length ? { note: noteLines.join(' ') } : {}), ...(res.rerank ? { rerank: res.rerank } : {}), ...(better ? { better: { corpus: better.corpus, file: better.rel } } : {}), ...(excluding?.unknown.length ? { excludedUnknown: excluding.unknown } : {}), hits, ...(gv ? { graph: gv.graph, related: gv.related, ...(gv.note ? { graphNote: gv.note } : {}) } : {}) });
  }
  const r = await lib.ask(query, { ...scope, ...(k ? { k } : {}), reader, guarding: g, excluding });
  const gv = lib.graph(r.hits, { ...r.plan, searched: r.plan.searched.filter((e) => open([e.id]).length) }, { g, reader }, excluding);
  const answer = answerForReader(r.answer, g, reader);
  const text = `${answer.text}\n\n${describePlan(r.plan, 'tool', r.better, lib.pending(r.plan, excluding)).join('\n')}${excluding?.unknown.length ? `\n${unknownLine(excluding.unknown)}` : ''}${r.note ? `\n${r.note}` : ''}${gv ? `\n${formatGraphView(gv).join('\n')}` : ''}`;
  return composed(g, reader, guardPrinted(g, reader, text, answer.parts));
}

/** Re-reads the configuration for this call (a corpus added a moment ago is searchable at once) and runs the operation. */
export function runConfigured(op: ReadOp, a: ReadArgs, env: NodeJS.ProcessEnv, cwd: string, allowedCorpora?: readonly string[]): Promise<unknown> {
  return runReadOp(openLibrary(loadConfig(env, cwd, undefined, allowedCorpora), env), op, { ...a, cwd: a.cwd ?? cwd }, env);   // allowedCorpora: the caller is limited to these libraries (allow.ts); undefined = as before
}
