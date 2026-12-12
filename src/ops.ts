// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The read operations of the MCP tools (corpus_search, corpus_answer), written once: the inline path (mcp.ts) and the worker thread (searchWorker.ts) both call
 *  runReadOp, so the JSON a tool returns is the same whichever thread computed it. */
import { loadConfig } from './config.js';
import { formatAnswer, openLibrary, type Library } from './library.js';

export type ReadOp = 'search' | 'answer';
export interface ReadArgs { query: string; corpus?: string; k?: number; all?: boolean; cwd?: string; lexical?: boolean; }

/** corpus_search → the hit rows the tool prints; corpus_answer → the cited answer text. */
export async function runReadOp(lib: Library, op: ReadOp, a: ReadArgs): Promise<unknown> {
  const { query, corpus, k, all, cwd, lexical } = a;
  if (op === 'search') {
    return lib.search(query, { ...(corpus ? { corpus } : {}), ...(k ? { k } : {}), ...(all ? { all } : {}), ...(cwd ? { cwd } : {}), ...(lexical ? { lexical: true } : {}) })
      .map((h) => ({ n: h.n, corpus: h.corpus, file: h.rel, heading: h.heading, lines: `${h.start}-${h.end}`, score: h.score, passage: h.text.slice(0, 700) }));
  }
  return formatAnswer((await lib.ask(query, { ...(corpus ? { corpus } : {}), ...(k ? { k } : {}), ...(all ? { all } : {}), ...(cwd ? { cwd } : {}) })).answer);
}

/** Re-reads the configuration for this call (a corpus added a moment ago is searchable at once) and runs the operation. */
export function runConfigured(op: ReadOp, a: ReadArgs, env: NodeJS.ProcessEnv, cwd: string): Promise<unknown> {
  return runReadOp(openLibrary(loadConfig(env, cwd), env), op, a);
}
