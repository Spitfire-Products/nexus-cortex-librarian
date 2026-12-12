// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The core every face (CLI, MCP, later HTTP and the TUI /ask) calls: pick corpora, search, answer. No presentation here. */
import fs from 'node:fs';
import path from 'node:path';
import { answer as makeAnswer, type Answer } from './answer.js';
import { loadConfig, storeRoot, type CorpusConfig, type LibrarianConfig } from './config.js';
import { search as searchCorpus, type Hit } from './retrieve.js';

export interface ListedCorpus { id: string; title: string; paths: string[]; builtin?: true; /** only when the configuration has set-up corpora (any `root`): the directory this corpus was made from */ root?: string; /** only when the configuration has set-up corpora: is it searched by default from the current directory? */ inScope?: boolean; }
export interface SearchOptions { corpus?: string; k?: number; perFile?: number; /** words only: no semantic leg, no sgrep process (fast, deterministic) */ lexical?: boolean; /** search every corpus the default rule would reach, whatever the directory */ all?: boolean; /** the working directory to scope from (default: process.cwd() at call time) */ cwd?: string; }
export interface Library { cfg: LibrarianConfig; list(opts?: { cwd?: string }): ListedCorpus[]; search(query: string, opts?: SearchOptions): Hit[]; ask(query: string, opts?: Omit<SearchOptions, 'perFile'>): Promise<{ answer: Answer; hits: Hit[] }>; }

/** The real path when it can be resolved, else the lexical one (a vanished root must not throw). */
const canon = (p: string): string => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
/** Is `inner` the same directory as `outer` or below it? */
export function isInside(outer: string, inner: string): boolean { const rel = path.relative(outer, inner); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); }

export interface Scope { /** the corpora a question without --corpus searches: set-up corpora whose root contains the directory (deepest root first), then hand-written corpora (no root) */ corpora: CorpusConfig[]; /** 'directory' = the user's corpora that apply here; 'all' = --all (every user corpus, else the built-in docs); 'builtin' = none of the user's corpora applies here (or there are none), so only the built-in docs (when present) */ reason: 'directory' | 'all' | 'builtin'; }

/** The default-search rule (one place; the CLI, the MCP tools, `list` and `describeScope` all call it).
 *   1. `all`  → every user corpus, else the built-in docs (the rule that applied before directory scoping existed).
 *   2. else the user corpora whose `root` contains `cwd` (deepest root first) plus every corpus WITHOUT a root (an older hand-written entry is always in scope).
 *   3. if that is empty → only the built-in docs (when present). A project's documents do not answer questions asked from an unrelated directory; `--all` reaches them.
 *  For a configuration with no `root` anywhere, rule 2 is exactly "every user corpus" and rule 3 "the built-in docs when there is no user corpus": identical to the earlier behaviour. */
export function resolveScope(cfg: LibrarianConfig, cwd: string = process.cwd(), all = false): Scope {
  const own = cfg.corpora.filter((c) => !c.builtin);
  if (all) return { corpora: own.length ? own : cfg.corpora, reason: 'all' };
  const here = canon(cwd);
  const rooted = own.filter((c) => c.root && !c.everywhere && isInside(canon(c.root), here)).sort((a, b) => canon(b.root!).length - canon(a.root!).length);
  // always in scope: older hand-written entries (no root) and libraries added as `everywhere` (a company-wide library, e.g. SOPs)
  const scoped = [...rooted, ...own.filter((c) => !c.root || c.everywhere)];
  return scoped.length ? { corpora: scoped, reason: 'directory' } : { corpora: cfg.corpora.filter((c) => c.builtin), reason: 'builtin' };
}

export function openLibrary(cfg: LibrarianConfig = loadConfig(), env: NodeJS.ProcessEnv = process.env): Library {
  const store = storeRoot(cfg, env);
  // Default scope (no --corpus): see resolveScope. The built-in nexus-cortex docs join the default scope ONLY when the user has configured no corpus of
  // their own (a fresh install) — a company SOP library must not be answered from the harness manual. `--corpus cortex-docs` always works.
  const pick = (opts: { corpus?: string; all?: boolean; cwd?: string } = {}) => (opts.corpus ? cfg.corpora.filter((c) => c.id === opts.corpus) : resolveScope(cfg, opts.cwd ?? process.cwd(), opts.all === true).corpora);
  const search = (query: string, opts: SearchOptions = {}): Hit[] => {
    const k = Math.max(1, Math.min(opts.k ?? 6, 20)); const merged: Hit[] = [];
    // lexical: skip the semantic leg for this call (no sgrep process: a caller on a latency budget, e.g. a per-prompt pointer, must never wait on a cold semantic index)
    for (const c of pick(opts)) merged.push(...searchCorpus(opts.lexical ? { ...c, semantic: false } : c, query, opts.perFile ? k * 4 : k, store, env));
    const sorted = merged.sort((a, b) => b.score - a.score);
    const kept = opts.perFile ? sorted.filter((h, i) => sorted.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile!) : sorted;
    return kept.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
  };
  return {
    cfg,
    list: (o = {}) => {
      const anyRoot = cfg.corpora.some((c) => c.root);
      const scoped = anyRoot ? new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id)) : null;
      return cfg.corpora.map((c) => ({ id: c.id, title: (c.title ?? c.id) + (c.builtin ? ' (built-in)' : ''), paths: c.paths, ...(c.builtin ? { builtin: true as const } : {}), ...(scoped ? { ...(c.root ? { root: c.root } : {}), inScope: scoped.has(c.id) } : {}) }));
    },
    search,
    ask: async (query, opts) => { const hits = search(query, opts); return { hits, answer: await makeAnswer(query, hits, cfg.answer, env) }; },
  };
}

export function formatAnswer(a: Answer): string {
  const src = a.sources.map((s) => `[${s.n}] ${s.rel}${s.heading ? ' › ' + s.heading : ''}:${s.start}-${s.end}`).join('\n');
  return `${a.text}${a.note ? `\n\n(${a.note})` : ''}${src ? `\n\nSources\n${src}` : ''}`;
}
