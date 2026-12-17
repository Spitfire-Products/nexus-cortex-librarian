// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Corpora configuration: ~/.cortex/corpora.json (user) < <project>/.cortex/corpora.json (project) < $LIBRARIAN_CONFIG (explicit). Later files win by corpus id.
 *  The package also carries a BUILT-IN corpus, `cortex-docs` (the nexus-cortex user documentation, built into <package>/corpus/cortex-docs by scripts/build-cortex-docs.mjs):
 *  it is present whenever that directory exists, unless a user corpus has the same id (the user's wins) or a config file says `"builtin": false`. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanExtractSettings, type ExtractSettings } from './extractFormats.js';

export interface CorpusConfig { id: string; /** true = in scope from EVERY directory (a company-wide library such as SOPs); default = only from inside `root` */ everywhere?: boolean; title?: string; paths: string[]; extensions?: string[]; exclude?: string[]; semantic?: boolean | SemanticConfig; /** per-library override of the neural embeddings (merged over the top-level `embedding` block); `false` = not for this library */ embedding?: EmbeddingConfig | false; /** semantic-only hits (no lexical match) must score at least this (default 0.50) */ semanticOnlyMin?: number; /** light stemming (plural / -ing / -ed) on plain words; default off */ stem?: boolean; /** weight of the lexical leg in the fusion for THIS corpus (default 2; situational prose corpora do better at 1) */ lexWeight?: number; /** score multipliers: first matching regex on the file's basename wins (e.g. demote session-resume-*, favour feedback-*) */ weights?: Array<{ match: string; w: number }>; /** a file whose first 1500 chars match is multiplied by w (retired / superseded checkpoints) */ demoteHeader?: { pattern: string; w: number }; /** floor for the semantic leg (sgrep's absolute semantic score; default 0.30 — calibrate per corpus with `nexus-librarian eval`) */ semanticMin?: number; /** keyword coverage floor: matched terms must carry this share of the question's rarity mass (default 0.5; a short-document SOP corpus wants 0.35) */ minMass?: number; /** SET UP by `addCorpus` (setup.ts): the absolute directory this corpus was made from. A corpus with a root is searched by default only from inside that directory (and is walked by the safe scanner in scan.ts); a corpus without one (a hand-written entry) behaves exactly as before. */ root?: string; /** ISO timestamp of when `addCorpus` registered it */ addedAt?: string; /** set only on the built-in corpus: `list` marks it, and indexing keys on indexKey (not file mtimes) */ builtin?: boolean; /** content key of the corpus: when it changes the stored index is discarded and rebuilt (the built-in corpus uses its MANIFEST hash — mtimes inside node_modules are not reliable) */ indexKey?: string; /** document extraction (docx, xlsx, pdf, csv): which formats are on and the per-file limits; see extractFormats.ts. Absent = every listed format on, default limits. */ extract?: ExtractSettings; /** true = no document bytes, page images or extracted text may leave the machine (a flag read in 0.2.0; the OCR / vision tiers that would honour it arrive later) */ sensitive?: boolean; /** accepted and ignored in this version (OCR arrives in a later release) */ ocr?: unknown; /** accepted and ignored in this version */ vision?: unknown; }
export interface AnswerConfig { provider?: 'extractive' | 'openai-compatible'; baseUrl?: string; model?: string; apiKeyEnv?: string; maxContextChars?: number; }
/** Which semantic leg a search uses when an `embedding` block applies: auto = neural when its vectors match and the endpoint answers in time, else sgrep when the binary exists, else words only; sgrep | embedding = that leg alone; both = the two legs fused. */
export type SemanticEngine = 'auto' | 'sgrep' | 'embedding' | 'both';
export interface SemanticConfig { engine?: SemanticEngine; }
/** Optional neural embeddings from any OpenAI-compatible `/v1/embeddings` endpoint (a local server or a hosted one). `apiKeyEnv` is the NAME of an environment variable: the key itself is never in a configuration file. Defaults: batch 32, timeoutMs 4000 for a query / 30000 for an indexing batch, quantize 'int8', semanticMin 0.30 (calibrate per model with `nexus-librarian eval`). */
export interface EmbeddingConfig { provider?: 'openai-compatible'; baseUrl?: string; model?: string; apiKeyEnv?: string; dimensions?: number; queryPrefix?: string; documentPrefix?: string; batch?: number; timeoutMs?: number; quantize?: 'int8' | 'float32'; semanticMin?: number; }
export interface LibrarianConfig { corpora: CorpusConfig[]; answer?: AnswerConfig; /** only when an `embedding` block is configured */ embedding?: EmbeddingConfig; /** only when a `semantic` block is configured */ semantic?: SemanticConfig; storeDir?: string; /** false = do not add the built-in cortex-docs corpus */ builtin?: boolean; }

export const DEFAULT_EXTENSIONS = ['.md', '.mdx', '.txt', '.rst', '.html', '.htm'];

function readJson(file: string): Partial<LibrarianConfig> | null {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LibrarianConfig>; } catch { return null; }
}

const EMBEDDING_KEYS = ['provider', 'baseUrl', 'model', 'apiKeyEnv', 'dimensions', 'queryPrefix', 'documentPrefix', 'batch', 'timeoutMs', 'quantize', 'semanticMin'] as const;
/** The known keys of an `embedding` block, primitive values only (a nested object or array is dropped); validation (types, ranges, the URL) happens where the block is used, so a mistake is REPORTED (doctor, search note) rather than silently replaced by a default. */
export function cleanEmbeddingBlock(raw: unknown): EmbeddingConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of EMBEDDING_KEYS) { const v = (raw as Record<string, unknown>)[k]; if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v; }
  return out as EmbeddingConfig;
}

/** The configuration files in precedence order (later wins by corpus id). Two locations that resolve to ONE real file (a project folder that is the home folder, a symlink,
 *  $LIBRARIAN_CONFIG pointing at the user file) are listed once, at the LAST position (where the file would have won anyway); a path that does not exist compares by its absolute path. */
export function configFiles(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string[] {
  const home = env.CORTEX_HOME || env.HOME || os.homedir();
  const files = [path.join(home, '.cortex', 'corpora.json'), path.join(cwd, '.cortex', 'corpora.json')];
  if (env.LIBRARIAN_CONFIG) files.push(env.LIBRARIAN_CONFIG);
  const real = (f: string): string => { try { return fs.realpathSync(f); } catch { return path.resolve(f); } };
  return files.filter((f, i) => !files.slice(i + 1).some((g) => real(g) === real(f)));
}

export const BUILTIN_CORPUS_ID = 'cortex-docs';
const PACKAGE_NAME = '@nexus-cortex/librarian';

/** The installed package's directory, found from THIS module's own location (dist/*.js when installed or built, src/*.ts in a checkout) — never from the cwd. */
export function packageDir(fromUrl: string = import.meta.url): string | null {
  let dir = path.dirname(fileURLToPath(fromUrl));
  for (let i = 0; i < 6; i++) {
    try { if ((JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: string }).name === PACKAGE_NAME) return dir; } catch { /* keep walking up */ }
    const up = path.dirname(dir); if (up === dir) break; dir = up;
  }
  return null;
}

/** <package>/corpus/cortex-docs when the snapshot is present (it has a MANIFEST.json), else null. */
export function builtinCorpusDir(pkgDir: string | null = packageDir()): string | null {
  if (!pkgDir) return null;
  const dir = path.join(pkgDir, 'corpus', BUILTIN_CORPUS_ID);
  try { return fs.statSync(path.join(dir, 'MANIFEST.json')).isFile() ? dir : null; } catch { return null; }
}

/** The built-in corpus definition. indexKey = hash of MANIFEST.json (it lists every file's sha256 and the nexus-cortex version), so a new package version re-indexes. */
export function builtinCorpus(dir: string): CorpusConfig {
  let key = ''; try { key = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'MANIFEST.json'))).digest('hex'); } catch { /* unreadable: no key, mtimes decide */ }
  return { id: BUILTIN_CORPUS_ID, title: 'nexus-cortex documentation', paths: [dir], extensions: ['.md'], builtin: true, ...(key ? { indexKey: key } : {}) };
}

/** builtinDir: undefined = the installed package's snapshot (default); null = none (tests, embedders that want only their own corpora). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd(), builtinDir: string | null | undefined = undefined): LibrarianConfig {
  const byId = new Map<string, CorpusConfig>(); let answer: AnswerConfig | undefined; let embedding: EmbeddingConfig | undefined; let semantic: SemanticConfig | undefined; let storeDir: string | undefined; let builtin: boolean | undefined;
  for (const f of configFiles(env, cwd)) {
    const c = readJson(f); if (!c) continue;
    for (const corpus of c.corpora ?? []) {
      if (!corpus || typeof corpus.id !== 'string' || !Array.isArray(corpus.paths)) continue;
      // a library SET UP by `add` (it has a root) is made of the user's own prose (SOPs, notes): word-form folding and the 0.35 coverage floor find "signs" for "sign off" and short-document answers that the strict defaults
      // missed (field report 2026-12-11: 'first article sign off' -> No matches). Applied when the entry does not say otherwise; hand-written entries and the built-in docs keep their old defaults. Measured on the package eval set: no change (hit@6 16/16, 0/8 negatives fire).
      const prose = typeof corpus.root === 'string' && corpus.root ? { ...(corpus.stem === undefined ? { stem: true } : {}), ...(corpus.minMass === undefined ? { minMass: 0.35 } : {}) } : {};
      const extract = cleanExtractSettings((corpus as { extract?: unknown }).extract); const { extract: _x, sensitive: _s, embedding: _e, ...rest } = corpus; void _x; void _s; void _e;
      const corpusEmbedding = (corpus as { embedding?: unknown }).embedding === false ? false as const : cleanEmbeddingBlock((corpus as { embedding?: unknown }).embedding);
      byId.set(corpus.id, { ...prose, ...rest, ...(extract ? { extract } : {}), ...(corpusEmbedding !== undefined ? { embedding: corpusEmbedding } : {}), ...(corpus.sensitive === true ? { sensitive: true } : {}), paths: corpus.paths.map((p) => path.resolve(path.dirname(f), p)), ...(typeof corpus.root === 'string' && corpus.root ? { root: path.resolve(path.dirname(f), corpus.root) } : {}) });
    }
    if (c.answer) answer = { ...answer, ...c.answer };
    { const e = cleanEmbeddingBlock((c as { embedding?: unknown }).embedding); if (e) embedding = { ...embedding, ...e }; }
    { const sc = (c as { semantic?: unknown }).semantic; if (sc && typeof sc === 'object' && !Array.isArray(sc)) semantic = { ...semantic, ...(sc as SemanticConfig) }; }
    if (c.storeDir) storeDir = c.storeDir;
    if (typeof c.builtin === 'boolean') builtin = c.builtin;
  }
  const dir = builtin === false ? null : builtinDir === undefined ? builtinCorpusDir() : builtinDir;
  const corpora = [...byId.values()];
  if (dir && !byId.has(BUILTIN_CORPUS_ID)) corpora.push(builtinCorpus(dir));
  return { corpora, ...(answer ? { answer } : {}), ...(embedding ? { embedding } : {}), ...(semantic ? { semantic } : {}), ...(storeDir ? { storeDir } : {}), ...(builtin !== undefined ? { builtin } : {}) };
}

export function storeRoot(cfg: LibrarianConfig, env: NodeJS.ProcessEnv = process.env): string {
  return cfg.storeDir ?? path.join(env.CORTEX_HOME || env.HOME || os.homedir(), '.cortex', 'librarian');
}
