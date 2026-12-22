// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The honest report of which level an install runs at (`status`, `doctor`, the facade's `list()` and the HTTP `/health`). `level.ts` says which RETRIEVAL level a library is at (1 = word matching, plus sgrep when it works;
 *  2 = neural embeddings answer too). This file adds the other half: which ANSWER mode a library gets (extractive, or a model answer through a configured endpoint, and whether that endpoint is private), what is NOT configured,
 *  and one line on how to reach the next level, per library and for the install as a whole. It only READS the configuration and the facts `status` / `doctor` already hold: no search, no answer, no network, and no change of behaviour.
 *  The answer rule is the one `Library.ask` applies (library.ts): a model answer needs an `answer` block with provider openai-compatible, a baseUrl and a model; a library marked `sensitive` never sends a passage to an endpoint that is
 *  not on this machine or a private network. Hosts are shown, never full URLs and never a key. */
import { answerReads, answerSettings, isPrivateEndpoint, settingsLabel, type AnswerReads } from './answer.js';
import { DEFAULT_WORD_DEPTH, poolSettings, withPool, type CorpusConfig, type LibrarianConfig, type SemanticEngine } from './config.js';
import { resolveEmbedding } from './embed.js';
import type { Level, NeuralLeg, SgrepLeg } from './level.js';

/** How a library's answers are made. `extractive`: the best sentences of the passages, no model, nothing leaves the machine. `model`: a model writes the answer from the passages through `host`. */
export interface AnswerLeg {
  mode: 'extractive' | 'model';
  /** only `model`: the model name and the host of its endpoint (no port, no path, no key), and whether that host is this machine or a private network */ model?: string; host?: string; private?: boolean;
  /** only `extractive`: why no model is used: `not-configured` (no `answer` block), `incomplete` (the block lacks a baseUrl or a model), `invalid` (0.11.1: its `temperature` or `params` cannot be used; `problem` says why), `sensitive` (the library is marked sensitive and the endpoint is not private) */ why?: 'not-configured' | 'incomplete' | 'invalid' | 'sensitive'; /** only `invalid`: the sentence that says what to change */ problem?: string;
  /** only with `model` and an `apiKeyEnv` that is not set in the environment */ keyMissing?: true;
  /** the sentence the `answer:` line shows */ note: string;
  /** 0.13.0, only with an `answer` block: what an answer reads (the effective values) */ reads?: AnswerReads;
}

/** 0.13.1: the candidate pool of one library, only when a depth is configured for it (`wordDepth`, `fusedDepth`, `embedding.depth`): the values in effect. */
export interface PoolReport { wordDepth: number; /** only when an `embedding` block applies to the library and can be used */ neuralDepth?: number; /** null = no cut: each library hands on what the search takes */ fusedDepth: number | null; /** the environment variables that replaced a depth */ env?: string[]; /** settings that cannot be used (the default applies to each) */ problems?: string[] }
export function poolReport(cfg: LibrarianConfig, corpus: CorpusConfig, env: NodeJS.ProcessEnv = process.env): PoolReport | undefined {
  const c = withPool(cfg, corpus); const own = typeof c.embedding === 'object' && c.embedding !== null ? c.embedding : undefined;
  if (c.wordDepth === undefined && c.fusedDepth === undefined && own?.depth === undefined && (cfg.embedding?.depth === undefined || c.embedding === false)) return undefined;
  const p = poolSettings(c); const r = resolveEmbedding(cfg, c, env); const used: string[] = [];
  const over = (name: string, v: number): number => { if (env[name] === undefined) return v; used.push(name); return Number(env[name]); };
  const wordDepth = over('LIBRARIAN_LEX_DEPTH', p.wordDepth ?? DEFAULT_WORD_DEPTH);
  const neuralDepth = r.kind === 'on' ? over('LIBRARIAN_SEM_DEPTH', r.s.depth) : undefined;
  return { wordDepth, ...(neuralDepth !== undefined ? { neuralDepth } : {}), fusedDepth: p.fusedDepth ?? null, ...(used.length ? { env: used } : {}), ...(p.problems.length ? { problems: p.problems } : {}) };
}
/** The `candidate pool:` line. */
export function poolLine(p: PoolReport): string {
  const parts = [`${p.wordDepth} by words`, ...(p.neuralDepth !== undefined ? [`${p.neuralDepth} by meaning (embedding.depth)`] : []), p.fusedDepth === null ? 'no cut of the fused order' : `at most ${p.fusedDepth} of the fused order handed on (a larger k gets k)`];
  return `candidate pool: ${parts.join(', ')}${p.env ? `; set by ${p.env.join(' and ')}` : ''}${p.problems ? `; ${p.problems.join('; ')} (ignored)` : ''}`;
}

const hostOf = (baseUrl: string | undefined): string | undefined => { try { return new URL(baseUrl ?? '').hostname.replace(/^\[|\]$/g, ''); } catch { return undefined; } };

/** The answer mode `ask` would use for this library (the same decision as library.ts), with the reason when it is extractive. */
export function answerLegOf(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'sensitive'>, env: NodeJS.ProcessEnv = process.env): AnswerLeg {
  const leg = answerModeOf(cfg, c, env); return cfg.answer ? { ...leg, reads: answerReads(cfg.answer) } : leg;
}
/** The `answer reads:` line: the effective values. The two character limits are said only where a model is sent the passages. */
export function readsLine(a: AnswerLeg): string | null {
  const r = a.reads; if (!r) return null;
  const parts = [`up to ${r.passages} passages (${r.passagesSet ? 'answer.passages' : 'the default'}; -k / k of a call wins)`];
  if (a.mode === 'model') parts.push(r.maxPassageChars === null ? 'each in full' : `each cut to ${r.maxPassageChars} characters`, `at most ${r.maxContextChars} characters together`);
  return `answer reads: ${parts.join(', ')}${r.problems.length ? `; ${r.problems.join('; ')} (ignored)` : ''}`;
}
function answerModeOf(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'sensitive'>, env: NodeJS.ProcessEnv): AnswerLeg {
  const a = cfg.answer;
  if (!a || a.provider !== 'openai-compatible') return { mode: 'extractive', why: 'not-configured', note: 'extractive (no answer model configured: the best sentences of the passages, cited; nothing leaves this machine)' };
  const host = hostOf(a.baseUrl);
  if (!a.baseUrl || !a.model || !host) return { mode: 'extractive', why: 'incomplete', note: 'extractive (the "answer" block needs a baseUrl and a model; until then no model is used)' };
  const set = answerSettings(a); if (set.problem) return { mode: 'extractive', why: 'invalid', problem: set.problem, note: `extractive (${set.problem}; until it is fixed no model is used)` };
  const priv = isPrivateEndpoint(a.baseUrl);
  if (c.sensitive === true && !priv) return { mode: 'extractive', why: 'sensitive', host, private: false, note: `extractive (this library is marked sensitive and the answer model at ${host} is not on this machine or a private network, so no passage is sent to it)` };
  const keyMissing = !!a.apiKeyEnv && !env[a.apiKeyEnv];
  return { mode: 'model', model: a.model, host, private: priv, ...(keyMissing ? { keyMissing: true as const } : {}), note: `model ${a.model}${settingsLabel(set)} at ${host} (${priv ? 'this machine or a private network: passages stay inside it' : 'NOT a private network: the passages of a question are sent there'})${keyMissing ? `; the variable named in apiKeyEnv (${a.apiKeyEnv}) is not set` : ''}` };
}

export interface LevelDetails {
  /** how answers are made for this library */ answerLeg: AnswerLeg;
  /** what is not set up, one short phrase each: sgrep missing, no `embedding` block (or it is switched off), no answer model */ notConfigured: string[];
  /** one line: what to do for the next retrieval level; at level 2, the next answer step; or that this package has nothing further */ nextLevel: string;
}
export interface LevelDetailInput {
  id: string; level: Level; semanticOff: boolean; engine: SemanticEngine; sgrep: SgrepLeg;
  /** the neural leg: absent = no `embedding` block applies; `off` = a block exists and is switched off (reason in `reason`) */ neural?: { state: NeuralLeg | 'off'; reason?: string; /** the built-in embedder only: the one thing to do about it */ fix?: string; /** the leg is the built-in embedder: there is no endpoint to check */ local?: true };
  /** a top-level or library `embedding` block exists at all (a switched-off block still counts) */ hasEmbeddingBlock: boolean;
  /** absent = no top-level `rerank` block (the sentence is the one it always was); `on` = a `rerank` block with valid settings (and, in `doctor`, an endpoint that answered); `not-working` = a block that is switched off, invalid or does not answer */ rerank?: 'on' | 'not-working';
  /** absent = no `graph` block applies (the sentence is the one it always was); `on` = a `graph` block that is valid and not switched off; `not-working` = a block that is switched off or invalid */ graph?: 'on' | 'not-working';
}

/** The three extra facts about one library, from the facts `levelOf` was given. */
export function levelDetails(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'sensitive'>, i: LevelDetailInput, env: NodeJS.ProcessEnv = process.env): LevelDetails {
  const answerLeg = answerLegOf(cfg, c, env); const n = i.neural; const nOn = !!n && n.state !== 'off';
  const usable = nOn && (n!.state === 'ok' || n!.state === 'ready' || n!.state === 'stale');
  const out: string[] = [];
  if (i.semanticOff) out.push('semantic search (switched off for this library with "semantic": false)');
  else {
    // sgrep only matters when it can be the semantic leg (no neural leg, engine "both", or "auto" while the neural leg is not usable)
    const sgrepMatters = !nOn || i.engine === 'both' || (i.engine === 'auto' && !usable);
    if (sgrepMatters && i.sgrep === 'absent') out.push('sgrep (local semantic search: not installed)');
    if (!i.hasEmbeddingBlock) out.push('neural embeddings (no "embedding" block)');
    else if (n?.state === 'off') out.push(`neural embeddings (switched off${n.reason ? `: ${n.reason}` : ''})`);
  }
  if (answerLeg.why === 'not-configured') out.push('answer model (no "answer" block: answers are extractive)');
  else if (answerLeg.why === 'incomplete') out.push('answer model (the "answer" block needs a baseUrl and a model)');
  else if (answerLeg.why === 'invalid') out.push(`answer model (${answerLeg.problem})`);
  else if (answerLeg.why === 'sensitive') out.push('answer model (refused for a sensitive library: its endpoint is not on this machine or a private network)');
  return { answerLeg, notConfigured: out, nextLevel: nextLevelOf(i, answerLeg, nOn ? n!.state as NeuralLeg : undefined) };
}

function nextLevelOf(i: LevelDetailInput, a: AnswerLeg, neural: NeuralLeg | undefined): string {
  if (i.semanticOff) return 'remove "semantic": false from this library to use semantic search, then add an "embedding" block for level 2 (README: "Levels, and optional neural embeddings").';
  if (i.level.level === 1) {
    if (!i.hasEmbeddingBlock) return `for level 2 add an "embedding" block pointing at any OpenAI-compatible /v1/embeddings endpoint (local or hosted), then run nexus-librarian index ${i.id}${i.sgrep === 'absent' ? '; for local semantic ranking without a model server, install sgrep with \`cortex tools install\`' : ''} (README: "Levels, and optional neural embeddings").`;
    if (!neural) return 'for level 2 remove the switch that turns the "embedding" block off (see the neural line).';
    if (i.neural?.fix && (neural === 'error' || neural === 'timeout' || neural === 'reindex')) return `for level 2 ${i.neural.fix}.`;
    if (neural === 'invalid') return 'for level 2 fix the mistake in the "embedding" block that the neural line names.';
    if (neural === 'absent' || neural === 'reindex' || neural === 'stale') return `for level 2 run nexus-librarian index ${i.id} to build the vectors.`;
    if (i.neural?.local) return neural === 'timeout' ? 'for level 2 the built-in model must load and answer in time: run nexus-librarian doctor again (LIBRARIAN_LOAD_WAIT_SEC sets how long a command waits for the load).' : 'for level 2 the built-in embedder must work: see the neural line, then run nexus-librarian doctor.';
    return 'for level 2 the embedding endpoint must answer: check baseUrl, model and apiKeyEnv, then run nexus-librarian doctor.';
  }
  if (a.why === 'not-configured') return 'retrieval is at the highest level this package has; add an "answer" block (an OpenAI-compatible chat endpoint) for model-written answers, or keep the extractive answers that need no model.';
  if (a.why === 'incomplete') return 'retrieval is at the highest level this package has; the "answer" block needs a baseUrl and a model for model-written answers.';
  if (a.why === 'invalid') return `retrieval is at the highest level this package has; ${a.problem} for model-written answers.`;
  if (a.why === 'sensitive') return 'retrieval is at the highest level this package has; for a model answer on this sensitive library point the "answer" block at an endpoint on this machine or a private network.';
  if (i.graph) {   // a `graph` block applies: the sentence says what is true of both (the entity graph is made by rules, with no model)
    const rr = i.rerank === 'on' ? 'reranking is on' : i.rerank === 'not-working' ? 'reranking is configured but not working: see the rerank line' : 'no reranking';
    return `none: this is the highest level this package has (${rr}; ${i.graph === 'on' ? 'the entity graph by rules is on' : 'the entity graph is configured but not working: see the graph line'}).`;
  }
  return i.rerank === 'on' ? 'none: this is the highest level this package has (reranking is on; no entity graph).' : i.rerank === 'not-working' ? 'none: this is the highest level this package has (reranking is configured but not working: see the rerank line; no entity graph).' : 'none: this is the highest level this package has (no reranking and no entity graph).';
}

// ---- the whole install ----------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The install as a whole: the lowest level over its libraries, how many are at each, how answers are made, what is not configured anywhere, and the next step. No library name, path or host is in it (the HTTP `/health` returns it as it is). */
export interface LevelSummary {
  /** how many libraries the summary covers */ libraries: number;
  /** the lowest retrieval level over them (1 = word matching, plus sgrep when it works; 2 = neural embeddings answer too) */ level: 1 | 2;
  /** libraries at each level */ atLevel: { '1': number; '2': number };
  /** libraries by answer mode; `model` counts libraries whose answer goes to a model, `modelOutsidePrivate` those of them whose endpoint is NOT a private network */ answers: { extractive: number; model: number; modelOutsidePrivate: number };
  /** what is not configured for at least one library, without repeats */ notConfigured: string[];
  /** the next step (of the lowest-level library) */ nextLevel: string;
  /** the one-line statement `status` and `doctor` print */ text: string;
}
export interface LevelRow { id: string; level: 1 | 2; levelNote: string; answerLeg: AnswerLeg; notConfigured: string[]; nextLevel: string }

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The summary over the libraries of one report; undefined when there is none. */
export function summarizeLevels(rows: readonly LevelRow[]): LevelSummary | undefined {
  if (!rows.length) return undefined;
  const at = { '1': rows.filter((r) => r.level === 1).length, '2': rows.filter((r) => r.level === 2).length };
  const level: 1 | 2 = at['1'] > 0 ? 1 : 2;
  const answers = { extractive: rows.filter((r) => r.answerLeg.mode === 'extractive').length, model: rows.filter((r) => r.answerLeg.mode === 'model').length, modelOutsidePrivate: rows.filter((r) => r.answerLeg.mode === 'model' && r.answerLeg.private === false).length };
  const notConfigured: string[] = []; for (const r of rows) for (const x of r.notConfigured) { const kind = x.replace(/\s*\(.*$/, ''); if (!notConfigured.some((y) => y.replace(/\s*\(.*$/, '') === kind)) notConfigured.push(x); }
  const low = rows.find((r) => r.level === level)!;
  const notes = new Set(rows.map((r) => r.levelNote)); const total = rows.length;
  const retrieval = at['2'] === 0 ? `level 1 for ${total === 1 ? 'the library' : `all ${total} libraries`}` : at['1'] === 0 ? `level 2 for ${total === 1 ? 'the library' : `all ${total} libraries`}` : `level 1 for ${at['1']} and level 2 for ${at['2']} of ${plural(total, 'library', 'libraries')}`;
  const why = notes.size === 1 ? ` (${[...notes][0]})` : '';
  const answer = answers.model === 0 ? `extractive for ${total === 1 ? 'the library' : `all ${total}`} (no model)` : answers.extractive === 0 ? `a model for ${total === 1 ? 'the library' : `all ${total}`}${answers.modelOutsidePrivate ? `, at an endpoint outside any private network` : ', on this machine or a private network'}` : `a model for ${answers.model} and extractive for ${answers.extractive}${answers.modelOutsidePrivate ? `; the passages of ${answers.modelOutsidePrivate} of the model libraries go to an endpoint outside any private network` : ''}`;
  return { libraries: total, level, atLevel: at, answers, notConfigured, nextLevel: low.nextLevel.split(` index ${low.id}`).join(' index <library>'), text: `This install: retrieval ${retrieval}${why}; answers: ${answer}.` };
}

/** The lines `status` and `doctor` print for one library (after its `level:` line). */
export function formatLevelDetails(d: LevelDetails, indent: string): string[] {
  const lines = [`${indent}answer: ${d.answerLeg.note}`];
  const reads = readsLine(d.answerLeg); if (reads) lines.push(`${indent}${reads}`);
  if (d.notConfigured.length) lines.push(`${indent}not configured: ${d.notConfigured.join('; ')}`);
  lines.push(`${indent}next level: ${d.nextLevel}`);
  return lines;
}
/** The lines for the whole install, printed once at the end. */
export function formatLevelSummary(s: LevelSummary | undefined): string[] {
  if (!s) return [];
  return [s.text, ...(s.notConfigured.length ? [`  not configured: ${s.notConfigured.join('; ')}`] : []), `  next level: ${s.nextLevel}`];
}
