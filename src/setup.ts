// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** SETUP CORE: turn a directory into a corpus (validate, preview, register, index), refresh it, remove it, and say what is in scope from a directory.
 *  ONE implementation: the CLI (`nexus-librarian add|remove|refresh|scope`), the MCP configuration tools (`corpus_add|corpus_remove|corpus_refresh`) and the
 *  harness all call these functions. The only things this module ever writes are the librarian's own registry (corpora.json) and its own index files;
 *  it only ever READS the user's documents (and never deletes them). Node built-ins only. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { restrictConfig } from './allow.js';
import { BUILTIN_CORPUS_ID, configFiles, loadConfig, storeRoot, type CorpusConfig, type LibrarianConfig } from './config.js';
import { chunkText } from './chunk.js';
import { isInside, resolveScope, type Scope } from './library.js';
import { extractCorpus, formatExtractSummary, type ExtractPhaseSummary, type ExtractProgress } from './extractPhase.js';
import { formatMetaSummary, metaCorpus } from './metaPhase.js';
import { formatPdfCopySummary, pdfCopyCorpus, type PdfCopyProgress, type PdfCopySummary } from './pdfCopyPhase.js';
import { formatPageReadSummary, pageReadCorpus, type PageReadProgress, type PageReadSummary } from './pageReadPhase.js';
import { formatGraphSummary, graphCorpus, type GraphSummary } from './graphBuild.js';
import type { MetaSummary } from './metaTypes.js';
import { isExtractExt } from './extractFormats.js';
import { LibraryBusyError, withLibraryLock, type LockOptions } from './lock.js';
import { DEFAULT_EXCLUDES, LEGACY_SETUP_EXTENSIONS, MAX_CANDIDATE_BYTES, MAX_CANDIDATE_FILES, MAX_FILE_BYTES, SETUP_DEFAULT_EXTENSIONS, scanDirectory, type ScanResult, type ScanSkipped } from './scan.js';
import { buildIndexAsync, indexPath, resetCaches } from './store.js';

export { DEFAULT_EXCLUDES, LEGACY_SETUP_EXTENSIONS, MAX_CANDIDATE_BYTES, MAX_CANDIDATE_FILES, MAX_FILE_BYTES, SETUP_DEFAULT_EXTENSIONS };

export type SetupErrorCode = 'bad-path' | 'refused-path' | 'bad-argument' | 'id-in-use' | 'already-added' | 'too-large' | 'corrupt-registry' | 'read-only' | 'not-found' | 'builtin' | 'write-failed' | /** another process is indexing the library (the index lock, lock.ts): nothing was changed */ 'busy';
/** Every failure of this module is one of these: a code to branch on and a message that is ready to show a person. */
export class SetupError extends Error {
  constructor(readonly code: SetupErrorCode, message: string) { super(message); this.name = 'SetupError'; }
}

/** `LIBRARIAN_READONLY=1` (or `true`): the package refuses to change anything — used for sub-agents and headless runs. */
export function isReadOnly(env: NodeJS.ProcessEnv = process.env): boolean { const v = String(env.LIBRARIAN_READONLY ?? '').trim().toLowerCase(); return v === '1' || v === 'true'; }
/** `limited` = the caller is restricted to an allow-list (`allowedCorpora`): it may not create, remove or re-scope libraries (a registry entry or an id check would reveal, or change, a library the caller cannot see). Refreshing an allowed library is fine. */
const needWritable = (env: NodeJS.ProcessEnv, what: string, limited = false): void => {
  if (limited) throw new SetupError('read-only', `The librarian is limited to a fixed set of libraries here, so it will not ${what}.`);
  if (isReadOnly(env)) throw new SetupError('read-only', `The librarian is read-only here (LIBRARIAN_READONLY is set), so it will not ${what}. Run it from your own terminal or session to change the library.`);
};

const homeDir = (env: NodeJS.ProcessEnv): string => env.CORTEX_HOME || env.HOME || os.homedir();
const canon = (p: string): string => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const foldCase = process.platform === 'win32' || process.platform === 'darwin';
const same = (a: string, b: string): boolean => (foldCase ? a.toLowerCase() === b.toLowerCase() : a === b);
const inside = (outer: string, inner: string): boolean => (foldCase ? isInside(outer.toLowerCase(), inner.toLowerCase()) : isInside(outer, inner));

// ---------------------------------------------------------------------------------------------------------------------------------
// path validation
// ---------------------------------------------------------------------------------------------------------------------------------
/** What is refused, and why. The list the CLI/README quote; `validateRoot` enforces exactly this. */
export const REFUSED_PATHS: ReadonlyArray<{ what: string; why: string }> = [
  { what: 'a path that does not exist, is not a directory, or cannot be read', why: 'there is nothing to index' },
  { what: 'the filesystem root (/ or a drive root)', why: 'far too broad: it would index the whole machine' },
  { what: 'your home directory itself, or any directory that contains it (/home, /Users, …)', why: 'too broad and full of private files; add a folder INSIDE it' },
  { what: '~/.ssh, ~/.gnupg, ~/.aws, ~/.kube, ~/.docker, ~/.azure, ~/.password-store, ~/.config/gcloud and ~/.cortex (and anything inside them)', why: 'credentials, keys and the harness\'s own data (secrets vault, sessions, indexes)' },
  { what: 'system directories: /etc /proc /sys /dev /boot /bin /sbin /lib* /run /root /usr/bin /usr/sbin /usr/lib* /var/lib /System /Library/Keychains /private/etc (and inside them), and the bare containers /usr /var /opt /tmp /mnt /media /srv /Applications /Volumes; on Windows the Windows, Program Files and ProgramData directories', why: 'not documents, and some hold credentials' },
];

const POSIX_INSIDE = ['/etc', '/proc', '/sys', '/dev', '/boot', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/libx32', '/run', '/root', '/usr/bin', '/usr/sbin', '/usr/lib', '/usr/lib32', '/usr/lib64', '/usr/libexec', '/usr/local/bin', '/usr/local/sbin', '/var/run', '/var/lib', '/System', '/Library/Keychains', '/private/etc'];
const POSIX_EXACT = ['/usr', '/var', '/opt', '/tmp', '/mnt', '/media', '/srv', '/home', '/Users', '/Volumes', '/Applications', '/Library', '/private', '/private/var', '/private/tmp', '/usr/local', '/usr/share', '/var/log'];
const HOME_SENSITIVE = ['.ssh', '.gnupg', '.aws', '.kube', '.docker', '.azure', '.password-store', path.join('.config', 'gcloud'), '.cortex'];

function refusalFor(real: string, homes: string[]): string | null {
  if (path.parse(real).root === real) return 'that is the filesystem root: far too broad (it would index the whole machine). Pick the folder that holds the documents.';
  for (const h of homes) {
    if (same(h, real)) return 'that is your home directory itself: too broad and full of private files. Pick a folder inside it, for example the one that holds the documents.';
    if (inside(real, h)) return 'that directory contains your home directory: too broad. Pick the folder that holds the documents.';
  }
  const underHome = homes.some((h) => inside(h, real));
  for (const h of homes) for (const s of HOME_SENSITIVE) { if (inside(path.join(h, s), real)) return `${path.join('~', s)} holds credentials or the harness's own data; it is never indexed.`; }
  if (process.platform === 'win32') {
    const win = [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData].filter((x): x is string => !!x);
    for (const w of win) if (inside(w, real)) return `${w} is a system directory, not documents.`;
    return null;
  }
  if (!underHome) {   // a user whose home is /root (or similar) may of course add folders inside it
    for (const d of POSIX_EXACT) if (same(d, real)) return `${d} is a system directory that holds everything under it: pick the specific folder of documents instead.`;
    for (const d of POSIX_INSIDE) if (inside(d, real)) return `${d} is a system directory, not documents.`;
  }
  return null;
}

/** Resolve and validate a directory a person or an agent wants to index. Returns its absolute REAL path (symlinks resolved) or throws a SetupError. */
export function validateRoot(input: unknown, opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): string {
  const env = opts.env ?? process.env; const cwd = opts.cwd ?? process.cwd();
  if (typeof input !== 'string' || !input.trim()) throw new SetupError('bad-path', 'A directory path is required.');
  let p = input.trim();
  if (p.includes('\0') || p.length > 4096) throw new SetupError('bad-path', 'That is not a usable path.');
  if (p === '~' || p.startsWith('~/') || p.startsWith('~' + path.sep)) p = path.join(homeDir(env), p.slice(1));
  const abs = path.resolve(cwd, p);
  let real: string;
  try { real = fs.realpathSync(abs); } catch (e) { throw new SetupError('bad-path', (e as NodeJS.ErrnoException).code === 'ENOENT' ? `${abs} does not exist.` : `${abs} cannot be read (${(e as NodeJS.ErrnoException).code ?? 'error'}).`); }
  let st: fs.Stats; try { st = fs.statSync(real); } catch { throw new SetupError('bad-path', `${real} cannot be read.`); }
  if (!st.isDirectory()) throw new SetupError('bad-path', `${real} is not a directory. Give the folder that holds the documents.`);
  try { fs.accessSync(real, fs.constants.R_OK | fs.constants.X_OK); fs.readdirSync(real); } catch { throw new SetupError('bad-path', `${real} is not readable by this user.`); }
  const homes = [...new Set([canon(homeDir(env)), canon(os.homedir())])];
  const why = refusalFor(real, homes); if (why) throw new SetupError('refused-path', `Refusing ${real}: ${why}`);
  return real;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// ids, titles, extensions, excludes
// ---------------------------------------------------------------------------------------------------------------------------------
/** kebab-case from a directory name, 1..40 chars; `docs` when nothing usable is left. */
export function kebab(name: string): string { const k = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, ''); return k || 'docs'; }
/** A stable id from the directory name, unique against `taken` (compared case-insensitively) by suffixing -2, -3, …. The built-in id is never handed out. */
export function deriveId(root: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((x) => x.toLowerCase())); used.add(BUILTIN_CORPUS_ID);
  const base = kebab(path.basename(root)); if (!used.has(base)) return base;
  for (let n = 2; ; n++) { const c = `${base}-${n}`; if (!used.has(c)) return c; }
}
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,62}$/;
// eslint-disable-next-line no-control-regex
const cleanText = (s: string, max: number): string => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function normalizeExtensions(input: unknown): string[] {
  if (input === undefined || input === null) return [...SETUP_DEFAULT_EXTENSIONS];
  const list = (Array.isArray(input) ? input : String(input).split(',')).map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  if (!list.length) return [...SETUP_DEFAULT_EXTENSIONS];
  const out: string[] = [];
  for (const e of list) { const x = e.startsWith('.') ? e : '.' + e; if (!/^\.[a-z0-9]{1,10}$/.test(x)) throw new SetupError('bad-argument', `"${e}" is not a file extension (use something like .md,.txt).`); if (!out.includes(x)) out.push(x); }
  return out;
}
export function normalizeExcludes(input: unknown): string[] {
  if (input === undefined || input === null) return [];
  const list = (Array.isArray(input) ? input : String(input).split(',')).map((e) => String(e).trim()).filter(Boolean);
  for (const e of list) if (e.includes('\0') || e.length > 200) throw new SetupError('bad-argument', 'An exclude entry is not usable.');
  return [...new Set(list)];
}

// ---------------------------------------------------------------------------------------------------------------------------------
// the registry file (corpora.json): read, lock, write atomically
// ---------------------------------------------------------------------------------------------------------------------------------
export type RegistryScope = 'global' | 'project';
/** Where a corpus is registered: the GLOBAL file (~/.cortex/corpora.json, honouring CORTEX_HOME) or, with scope 'project', <root>/.cortex/corpora.json. */
export function registryPath(scope: RegistryScope, root: string, env: NodeJS.ProcessEnv = process.env): string {
  return scope === 'project' ? path.join(root, '.cortex', 'corpora.json') : path.join(homeDir(env), '.cortex', 'corpora.json');
}

type RegistryDoc = Record<string, unknown> & { corpora?: unknown[] };
/** The parsed registry, `{}` when the file does not exist; a file that exists but is not a JSON object (or whose `corpora` is not a list) is CORRUPT and is never touched. */
function readRegistry(file: string): RegistryDoc {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw new SetupError('corrupt-registry', `Cannot read ${file} (${(e as NodeJS.ErrnoException).code ?? 'error'}); nothing was changed.`); }
  let doc: unknown; try { doc = JSON.parse(text); } catch (e) { throw new SetupError('corrupt-registry', `${file} is not valid JSON (${(e as Error).message}); it was left untouched. Fix or move it, then try again.`); }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new SetupError('corrupt-registry', `${file} is not a JSON object; it was left untouched.`);
  const d = doc as RegistryDoc; if (d.corpora !== undefined && !Array.isArray(d.corpora)) throw new SetupError('corrupt-registry', `${file} has a "corpora" value that is not a list; it was left untouched.`);
  return d;
}
/** Run `fn` holding the library's index lock (lock.ts); a library another process is indexing, still busy when the wait ends, is a `busy` SetupError (exit code 3, a `failed` error of the API, an error result of the MCP tool) and nothing was changed. */
async function locked<T>(store: string, id: string, o: LockOptions, fn: () => Promise<T>): Promise<T> {
  try { return await withLibraryLock(store, id, fn, o); } catch (e) { if (e instanceof LibraryBusyError) throw new SetupError('busy', e.message); throw e; }
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A small cross-process lock (an exclusive lock file next to the registry; a lock older than 30 s is treated as abandoned). */
async function withLock<T>(file: string, fn: () => T | Promise<T>): Promise<T> {
  const lock = file + '.lock'; fs.mkdirSync(path.dirname(file), { recursive: true });
  let fd = -1; const until = Date.now() + 5000;
  for (;;) {
    try { fd = fs.openSync(lock, 'wx'); break; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw new SetupError('write-failed', `Cannot lock ${file} (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 30_000) { fs.unlinkSync(lock); continue; } } catch { continue; }
      if (Date.now() > until) throw new SetupError('write-failed', `${file} is being changed by another process (lock ${lock}); try again in a moment.`);
      await sleep(25);
    }
  }
  try { return await fn(); } finally { try { fs.closeSync(fd); } catch { /* */ } try { fs.unlinkSync(lock); } catch { /* */ } }
}
/** Atomic write: a temp file in the same directory, fsynced, then renamed over the target (a symlinked registry — a dotfile manager — is written THROUGH, not replaced). */
function writeAtomic(file: string, doc: unknown): void {
  let target = file; try { if (fs.lstatSync(file).isSymbolicLink()) target = fs.realpathSync(file); } catch { /* new file */ }
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const fd = fs.openSync(tmp, 'w', 0o644);
    try { fs.writeFileSync(fd, JSON.stringify(doc, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, target);
  } catch (e) { try { fs.unlinkSync(tmp); } catch { /* */ } throw new SetupError('write-failed', `Could not write ${file} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}); nothing was changed.`); }
}
/** Read-modify-write under the lock. Unknown top-level keys and every entry `mutate` does not touch are kept as they were parsed. */
async function updateRegistry(file: string, mutate: (doc: RegistryDoc) => RegistryDoc | null): Promise<boolean> {
  return withLock(file, () => { const next = mutate(readRegistry(file)); if (!next) return false; writeAtomic(file, next); return true; });
}

// ---------------------------------------------------------------------------------------------------------------------------------
// summaries
// ---------------------------------------------------------------------------------------------------------------------------------
export interface SetupSummary {
  id: string; title: string; root: string; scope: RegistryScope; registry: string; dryRun: boolean;
  files: number; chunks: number; bytes: number; ms: number;
  /** registered as searched from every directory (`--everywhere`) */ everywhere: boolean;
  skipped: ScanSkipped;
  /** files left out only because of their type (extension -> count) */ otherTypes: Record<string, number>;
  /** document files (docx, xlsx, pdf, csv) found, by extension: they are read by the extraction phase, not counted in `chunks` of a dry run */ extractable: Record<string, number>;
  /** a real add: how the extraction of those went */ extraction?: ExtractPhaseSummary;
  /** a real add, only when a `graph` block applies: the entity-graph step */ graph?: GraphSummary;
  /** a real add, only when a top-level `metadata` block applies: the metadata step */ metadata?: MetaSummary;
  /** a real add, only when a top-level `pdfCopy` block applies: the PDF-copy step (Word files rendered to PDF, their passages given the page of the copy) */ pdfCopy?: PdfCopySummary;
  /** only when this library is NOT searched from the directory `add` ran in: what a question there still searches */ fromHere?: { cwd: string; searches: string[] };
  extensions: string[]; exclude: string[]; gitWorkTree: boolean;
  /** Dry run only: the directory is over a cap; the numbers are lower bounds and a real add needs `force`. */
  overCap?: string;
}
export interface RefreshSummary { /** only when a `graph` block applies to the library: the entity-graph step */ graph?: GraphSummary; extraction?: ExtractPhaseSummary; /** only when a `metadata` block applies to the library */ metadata?: MetaSummary; /** only when a `pdfCopy` block applies to the library */ pdfCopy?: PdfCopySummary; /** only when an enabled, refused or invalid `vision` block applies to the library: the page-reading step */ pageRead?: PageReadSummary; id: string; root?: string; files: number; chunks: number; reparsed: number; reused: number; removed: number; ms: number; skipped?: ScanSkipped; otherTypes?: Record<string, number>; error?: string; }
export interface RemoveSummary { id: string; removedFrom: string[]; indexDeleted: boolean; }

interface Common { cwd?: string; env?: NodeJS.ProcessEnv; /** tests/embedders: the built-in snapshot to assume (null = none) */ builtinDir?: string | null; /** use this configuration instead of reading the configuration files (embedders that build theirs in code) */ config?: LibrarianConfig; /** limit the call to the libraries with exactly these ids (allow.ts, the choke point): any other library does not exist for it; add / remove / scope are refused, refresh and scope description see only these */ allowedCorpora?: readonly string[]; }
const cfgOf = (o: Common): LibrarianConfig => restrictConfig(o.config ?? loadConfig(o.env ?? process.env, o.cwd ?? process.cwd(), o.builtinDir), o.allowedCorpora);

const capText = (): string => `${MAX_CANDIDATE_FILES.toLocaleString('en-US')} files or ${Math.round(MAX_CANDIDATE_BYTES / 1024 / 1024)} MB of text`;

/** Count chunks without storing anything (the dry run), yielding to the event loop now and then. */
async function countChunks(files: string[]): Promise<number> {
  let n = 0; let t = Date.now();
  for (const f of files) {
    if (isExtractExt(path.extname(f))) continue;   // document files are read by the extraction phase, never as text
    let raw = ''; try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; }
    n += chunkText(f, raw, path.extname(f).toLowerCase(), undefined, { hygiene: true }).length;
    if (Date.now() - t >= 20) { await new Promise<void>((r) => setImmediate(r)); t = Date.now(); }
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// addCorpus
// ---------------------------------------------------------------------------------------------------------------------------------
export interface AddCorpusOptions extends Common {
  path: string; id?: string; title?: string; extensions?: string[] | string; exclude?: string[] | string;
  /** where to register it: 'global' (default, ~/.cortex/corpora.json) or 'project' (<root>/.cortex/corpora.json, read when you work from that directory) */
  scope?: RegistryScope;
  /** In scope from every directory, not only from inside this folder (a company-wide library such as SOPs). Default false. */
  everywhere?: boolean;
  /** Preview only: validate, scan and count; write nothing (no registry, no index, no directory). */
  dryRun?: boolean;
  /** Allow a directory over the caps (5,000 files / 200 MB of text). */
  force?: boolean;
  /** A real add extracts the document files (docx, xlsx, pdf, csv) first: called after each file. */
  onProgress?: (p: ExtractProgress) => void;
  /** called after each Word file the PDF-copy step looked at (only with a `pdfCopy` block) */
  onPdfCopyProgress?: (p: PdfCopyProgress) => void;
}

export async function addCorpus(o: AddCorpusOptions): Promise<SetupSummary> {
  const env = o.env ?? process.env; const t0 = Date.now();
  needWritable(env, 'add a corpus', o.allowedCorpora !== undefined);
  const scope: RegistryScope = o.scope === 'project' ? 'project' : 'global';
  const root = validateRoot(o.path, { ...(o.cwd ? { cwd: o.cwd } : {}), env });
  const cfg = cfgOf(o);
  const taken = cfg.corpora.map((c) => c.id);

  const existing = cfg.corpora.find((c) => !c.builtin && c.root && same(canon(c.root), root));
  if (existing) throw new SetupError('already-added', `${root} is already set up as "${existing.id}". Use refresh to re-index it, or remove it first. To change which file types it reads (for example to add .docx, .xlsx or .pdf): nexus-librarian remove ${existing.id}, then add the folder again with --id ${existing.id} --ext <list>; only the index is rebuilt, the documents are never touched.`);

  let id: string;
  if (o.id !== undefined && String(o.id).trim()) {
    id = String(o.id).trim().toLowerCase();
    if (!ID_RE.test(id)) throw new SetupError('bad-argument', `"${o.id}" is not a usable id (letters, digits, . _ - ; at most 63 characters).`);
    if (id === BUILTIN_CORPUS_ID) throw new SetupError('id-in-use', `"${BUILTIN_CORPUS_ID}" is the built-in nexus-cortex documentation; choose another id.`);
    if (taken.some((x) => x.toLowerCase() === id)) throw new SetupError('id-in-use', `The id "${id}" is already used by another corpus; choose another id.`);
  } else id = deriveId(root, taken);
  const title = cleanText(o.title ?? '', 120) || path.basename(root) || id;
  const extensions = normalizeExtensions(o.extensions); const userExclude = normalizeExcludes(o.exclude);
  const exclude = [...new Set([...DEFAULT_EXCLUDES, ...userExclude])];
  const registry = registryPath(scope, root, env);

  const scan: ScanResult = scanDirectory(root, { extensions, exclude: userExclude, enforceCaps: o.force !== true });
  const extractable = scan.extractable;
  const cwdHere = canon(o.cwd ?? process.cwd());
  const coversHere = o.everywhere === true || (scope === 'global' && inside(root, cwdHere));
  const fromHere = coversHere ? undefined : { cwd: cwdHere, searches: resolveScope(cfg, cwdHere).corpora.map((c) => c.id) };
  const base = { id, title, root, scope, registry, extensions, exclude, gitWorkTree: scan.gitWorkTree, skipped: scan.skipped, otherTypes: scan.otherTypes, extractable, everywhere: o.everywhere === true, ...(fromHere ? { fromHere } : {}) };

  if (o.dryRun) {
    if (scan.overCap) return { ...base, dryRun: true, files: scan.files.length, chunks: 0, bytes: scan.bytes, ms: Date.now() - t0, overCap: `${scan.overCap} (limit ${capText()}); a real add needs force` };
    const chunks = await countChunks(scan.files);
    return { ...base, dryRun: true, files: scan.files.length, chunks, bytes: scan.bytes, ms: Date.now() - t0 };
  }
  if (scan.overCap) throw new SetupError('too-large', `${root} holds ${scan.overCap} — over the limit of ${capText()}. Nothing was added. Narrow it (a sub-folder, or --exclude), or confirm with force.`);
  if (!scan.files.length && o.force !== true) throw new SetupError('bad-argument', `NOTHING TO INDEX: ${root} holds no ${extensions.join(' ')} files that can be indexed (${scan.skipped.ignored} ignored, ${scan.skipped.secretLike} secret-looking, ${scan.skipped.tooLarge} too large). ${formatOtherTypes(scan.otherTypes, extensions) ? formatOtherTypes(scan.otherTypes, extensions) + '. ' : ''}Nothing was added; no empty library was registered (use --force to register it anyway).`);

  readRegistry(registry);   // a corrupt registry fails HERE, before anything is indexed or written
  const entry: CorpusConfig = { id, title, paths: [root], root, ...(o.everywhere ? { everywhere: true } : {}), extensions, exclude, addedAt: new Date().toISOString() };
  const store = storeRoot(cfg, env); const indexDir = path.dirname(indexPath(store, id)); const hadIndex = fs.existsSync(indexDir);
  let idx;
  let extraction: ExtractPhaseSummary | undefined;
  let metadata: MetaSummary | null = null; let pdfCopy: PdfCopySummary | null = null; let graph: GraphSummary | null = null;
  try {
    await locked(store, id, { env }, async () => { if (scan.files.some((f) => isExtractExt(path.extname(f)))) extraction = await extractCorpus(entry, store, o.onProgress ? { onProgress: o.onProgress } : {}); idx = await buildIndexAsync(entry, store); metadata = await metaCorpus(entry, cfg, store); pdfCopy = await pdfCopyCorpus(entry, cfg, store, { env, ...(o.onPdfCopyProgress ? { onProgress: o.onPdfCopyProgress } : {}) }); graph = await graphCorpus(entry, cfg, store, env); });
  } catch (e) {
    if (e instanceof SetupError && e.code === 'busy') throw e;   // (another process is indexing a library of this id: its files are not ours to remove)
    if (!hadIndex) fs.rmSync(indexDir, { recursive: true, force: true }); throw new SetupError('write-failed', `Could not build the index (${(e as Error).message}); nothing was registered.`);
  }
  try {
    await updateRegistry(registry, (doc) => {
      const list = (doc.corpora ?? []) as unknown[];
      if (list.some((x) => x && typeof x === 'object' && String((x as { id?: unknown }).id ?? '').toLowerCase() === id.toLowerCase())) throw new SetupError('id-in-use', `The id "${id}" was just taken in ${registry}; try again.`);
      return { ...doc, corpora: [...list, entry] };
    });
  } catch (e) { if (!hadIndex) fs.rmSync(indexDir, { recursive: true, force: true }); resetCaches(); throw e; }
  return { ...base, dryRun: false, files: scan.files.length, chunks: idx!.chunks.length, bytes: scan.bytes, ms: Date.now() - t0, ...(extraction && extraction.total ? { extraction } : {}), ...(metadata ? { metadata } : {}), ...(pdfCopy ? { pdfCopy } : {}), ...(graph ? { graph } : {}) };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// removeCorpus / refreshCorpus / describeScope
// ---------------------------------------------------------------------------------------------------------------------------------
export interface RemoveCorpusOptions extends Common { deleteIndex?: boolean }

/** Unregister a corpus (from every registry file that lists it). Never touches the documents; with `deleteIndex` also deletes the librarian's own index for it. The built-in docs cannot be removed. */
export async function removeCorpus(id: string, o: RemoveCorpusOptions = {}): Promise<RemoveSummary> {
  const env = o.env ?? process.env; const cwd = o.cwd ?? process.cwd();
  needWritable(env, 'remove a corpus', o.allowedCorpora !== undefined);
  const want = String(id ?? '').trim().toLowerCase(); if (!want) throw new SetupError('bad-argument', 'A corpus id is required.');
  const removedFrom: string[] = [];
  for (const file of configFiles(env, cwd)) {
    let doc: RegistryDoc; try { doc = readRegistry(file); } catch { continue; }   // a file the loader cannot read cannot be holding the corpus
    const has = (doc.corpora ?? []).some((x) => x && typeof x === 'object' && String((x as { id?: unknown }).id ?? '').toLowerCase() === want);
    if (!has) continue;
    await updateRegistry(file, (d) => ({ ...d, corpora: (d.corpora ?? []).filter((x) => !(x && typeof x === 'object' && String((x as { id?: unknown }).id ?? '').toLowerCase() === want)) }));
    removedFrom.push(file);
  }
  if (!removedFrom.length) {
    if (want === BUILTIN_CORPUS_ID) throw new SetupError('builtin', `"${BUILTIN_CORPUS_ID}" is the built-in nexus-cortex documentation and cannot be removed. To switch it off, put "builtin": false at the top level of ${registryPath('global', '', env)}.`);
    const known = cfgOf(o).corpora.map((c) => c.id).join(', ') || '(none)';
    throw new SetupError('not-found', `No corpus "${id}" is registered. Known: ${known}.`);
  }
  let indexDeleted = false;
  if (o.deleteIndex) {
    const store = storeRoot(cfgOf(o), env); const dir = path.dirname(indexPath(store, want));
    if (path.dirname(path.resolve(dir)) === path.resolve(store) && fs.existsSync(dir)) { fs.rmSync(dir, { recursive: true, force: true }); indexDeleted = true; }   // only <store>/<id>, never anything else
  }
  resetCaches();
  return { id: want, removedFrom, indexDeleted };
}

export interface RefreshCorpusOptions extends Common { force?: boolean; /** called after each page the page-reading step tried (only with an enabled `vision` block) */ onPageReadProgress?: (p: PageReadProgress) => void; /** called after each Word file the PDF-copy step looked at (only with a `pdfCopy` block) */ onPdfCopyProgress?: (p: PdfCopyProgress) => void; /** called once when another process holds the library's index lock and this call starts to wait for it */ onLockWait?: LockOptions['onWait'] }

/** Incrementally re-index one corpus (or every corpus when no id is given): only files whose size/mtime changed are re-read. A library another process is indexing is waited for (the index lock; `LIBRARIAN_LOCK_WAIT_SEC`, default 120 s): the second run then finds everything it would do already done. */
export async function refreshCorpus(id?: string, o: RefreshCorpusOptions = {}): Promise<RefreshSummary[]> {
  const env = o.env ?? process.env;
  needWritable(env, 'refresh an index');
  const cfg = cfgOf(o); const want = id ? String(id).trim().toLowerCase() : '';
  const targets = want ? cfg.corpora.filter((c) => c.id.toLowerCase() === want) : cfg.corpora;
  if (want && !targets.length) throw new SetupError('not-found', `No corpus "${id}" is registered. Known: ${cfg.corpora.map((c) => c.id).join(', ') || '(none)'}.`);
  const store = storeRoot(cfg, env); const out: RefreshSummary[] = [];
  for (const c of targets) {
    const t0 = Date.now();
    try {
      out.push(await locked(store, c.id, { env, ...(o.onLockWait ? { onWait: o.onLockWait } : {}) }, async (): Promise<RefreshSummary> => {
        let skipped: ScanSkipped | undefined; let otherTypes: Record<string, number> | undefined;
        if (c.root) {
          let isDir = false; try { isDir = fs.statSync(c.root).isDirectory(); } catch { /* gone */ }
          if (!isDir) throw new SetupError('bad-path', `${c.root} no longer exists or is not a directory.`);
          const scan = scanDirectory(c.root, { extensions: c.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: c.exclude ?? [], enforceCaps: o.force !== true, ...(c.extract ? { extract: c.extract } : {}) });
          if (scan.overCap) throw new SetupError('too-large', `${c.root} now holds ${scan.overCap} — over the limit of ${capText()}; confirm with force.`);
          skipped = scan.skipped; otherTypes = scan.otherTypes;
        }
        const ex = await extractCorpus(c, store, o.force ? { force: true } : {});   // the extraction phase (docx, xlsx, pdf, csv); a search never does this
        const idx = await buildIndexAsync(c, store);
        const mx = await metaCorpus(c, cfg, store, o.force ? { force: true } : {});   // the metadata step (only for a library with a `metadata` block): headers and first pages are read here, never by a search
        const pc = await pdfCopyCorpus(c, cfg, store, { env, ...(o.force ? { force: true } : {}), ...(o.onPdfCopyProgress ? { onProgress: o.onPdfCopyProgress } : {}) });   // the PDF-copy step (only for a library with a `pdfCopy` block): Word files are rendered here, never by a search
        const ixAt = (): number => { try { return fs.statSync(indexPath(store, c.id)).mtimeMs; } catch { return 0; } }; const ixBefore = ixAt();
        const pr = await pageReadCorpus(c, cfg, store, { env, ...(o.force ? { force: true } : {}), ...(o.onPageReadProgress ? { onProgress: o.onPageReadProgress } : {}) });   // the page-reading step (only for a library with an enabled `vision` block): scanned pages are read here, never by a search
        const chunksNow = ixAt() !== ixBefore ? (await buildIndexAsync(c, store)).chunks.length : idx.chunks.length;   // (the step rewrote the index: the passages it added or took out count)
        const gx = await graphCorpus(c, cfg, store, env, o.force ? { force: true } : {});   // the entity-graph step (only for a library with a `graph` block): the rules read the passages here, never a search
        return { ...(gx ? { graph: gx } : {}), ...(ex.total ? { extraction: ex } : {}), ...(mx ? { metadata: mx } : {}), ...(pc ? { pdfCopy: pc } : {}), ...(pr ? { pageRead: pr } : {}), id: c.id, ...(c.root ? { root: c.root } : {}), files: idx.reused + idx.reparsed, chunks: chunksNow, reparsed: idx.reparsed, reused: idx.reused, removed: idx.removed, ms: Date.now() - t0, ...(skipped ? { skipped } : {}), ...(otherTypes ? { otherTypes } : {}) };
      }));
    } catch (e) {
      if (want) throw e;   // a single named corpus: the caller gets the real error
      out.push({ id: c.id, files: 0, chunks: 0, reparsed: 0, reused: 0, removed: 0, ms: Date.now() - t0, error: (e as Error).message });
    }
  }
  return out;
}

export interface ScopeDescription { cwd: string; reason: Scope['reason']; corpora: Array<{ id: string; title: string; root?: string; builtin?: true; everywhere?: true; inScope: boolean; /** only for an agent: a library marked sensitive, whose folder is not told */ sensitive?: true }>; message: string; }

/** What a question asked from `cwd` (no --corpus, no --all) would search. Read-only: allowed even under LIBRARIAN_READONLY. */
export function describeScope(cwd: string = process.cwd(), o: Common = {}): ScopeDescription {
  const cfg = cfgOf({ ...o, cwd }); const scope = resolveScope(cfg, cwd); const ids = new Set(scope.corpora.map((c) => c.id));
  const corpora = cfg.corpora.map((c) => ({ id: c.id, title: c.title ?? c.id, ...(c.root ? { root: c.root } : {}), ...(c.builtin ? { builtin: true as const } : {}), ...(c.everywhere ? { everywhere: true as const } : {}), inScope: ids.has(c.id) }));
  const out = corpora.filter((c) => !c.inScope).map((c) => c.id + (c.builtin ? ' (built-in)' : ''));
  const lead = scope.reason === 'directory' ? `From ${cwd}, a question searches: ${scope.corpora.map((c) => c.id).join(', ')}.`
    : scope.reason === 'all' ? 'All of your corpora.'
      : scope.corpora.length ? `None of your corpora covers ${cwd}, so a question searches only the built-in docs.` : `None of your corpora covers ${cwd}, and there are no built-in docs: a question has nothing to search.`;
  const reach = out.length ? ` Not searched from here: ${out.join(', ')} (out of scope: --all, --corpus <id>${out.some((x) => !x.endsWith('(built-in)')) ? ', or nexus-librarian scope <id> --everywhere' : ''}).` : '';
  return { cwd, reason: scope.reason, corpora, message: lead + reach };
}

export interface ScopeChange { id: string; everywhere: boolean; changed: boolean; root?: string; registry: string[]; message: string }
/** Make an EXISTING library searched from every directory (`everywhere` true) or only from inside its own folder (false) — without removing and re-adding it. The rest of the entry is kept as it was. */
export async function setCorpusScope(id: string, everywhere: boolean, o: Common = {}): Promise<ScopeChange> {
  const env = o.env ?? process.env; const cwd = o.cwd ?? process.cwd();
  needWritable(env, 'change where a corpus is searched from', o.allowedCorpora !== undefined);
  const want = String(id ?? '').trim().toLowerCase(); if (!want) throw new SetupError('bad-argument', 'A corpus id is required.');
  const cfg = cfgOf(o); const known = cfg.corpora.find((c) => c.id.toLowerCase() === want);
  if (known?.builtin && !cfg.corpora.some((c) => c.id === known.id && !c.builtin)) throw new SetupError('builtin', `"${BUILTIN_CORPUS_ID}" is the built-in nexus-cortex documentation: it is searched only when none of your own libraries covers the directory, or when you name it with --corpus.`);
  if (!known) throw new SetupError('not-found', `No corpus "${id}" is registered. Known: ${cfg.corpora.map((c) => c.id).join(', ') || '(none)'}.`);
  if (!known.root) {
    if (everywhere) return { id: known.id, everywhere: true, changed: false, registry: [], message: `"${known.id}" is already searched from every directory (it was written by hand and has no folder to be limited to).` };
    throw new SetupError('bad-argument', `"${known.id}" has no folder of its own (it was written by hand), so it is always searched from every directory. To limit it, add the folder again with: nexus-librarian add <dir> (and remove this entry).`);
  }
  const edited: string[] = []; let changed = false;
  for (const file of configFiles(env, cwd)) {
    let doc: RegistryDoc; try { doc = readRegistry(file); } catch { continue; }
    const idx = (doc.corpora ?? []).findIndex((x) => x && typeof x === 'object' && String((x as { id?: unknown }).id ?? '').toLowerCase() === want);
    if (idx < 0) continue;
    const did = await updateRegistry(file, (d) => {
      const list = [...(d.corpora ?? [])]; const cur = { ...(list[idx] as Record<string, unknown>) };
      if ((cur.everywhere === true) === everywhere) return null;
      if (everywhere) cur.everywhere = true; else delete cur.everywhere;
      list[idx] = cur; return { ...d, corpora: list };
    });
    edited.push(file); if (did) changed = true;
  }
  if (!edited.length) throw new SetupError('not-found', `No registry file lists "${id}".`);
  resetCaches();
  const where = everywhere ? `"${known.id}" is now searched from every directory.` : `"${known.id}" is now searched only from inside ${known.root}.`;
  return { id: known.id, everywhere, changed, ...(known.root ? { root: known.root } : {}), registry: edited, message: changed ? where : `${where.replace('is now', 'is already')} (nothing to change)` };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// presentation (the CLI and the MCP tools show the same few lines)
// ---------------------------------------------------------------------------------------------------------------------------------
const mb = (n: number): string => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export function formatSetupSummary(s: SetupSummary): string {
  const k = s.skipped; const skippedText = `${k.ignored} ignored, ${k.secretLike} secret-looking, ${k.tooLarge} over ${Math.round(MAX_FILE_BYTES / 1_000_000)} MB${k.sourceTooLarge ? `, ${k.sourceTooLarge} documents over the source size limit` : ''}${k.symlinks ? `, ${k.symlinks} symlinks` : ''}${k.unreadable ? `, ${k.unreadable} unreadable` : ''}`;
  const head = s.dryRun ? `Preview (nothing written): ${s.root} would become corpus "${s.id}"` : `Added corpus "${s.id}" from ${s.root}`;
  const lines = [head, `  ${s.files}${s.overCap ? '+' : ''} files, ${s.overCap ? '?' : s.chunks} passages, ${mb(s.bytes)}   (types ${s.extensions.join(' ')}${s.gitWorkTree ? '; git ignore rules applied' : ''})`, `  skipped: ${skippedText}`];
  if (s.overCap) lines.push(`  OVER THE LIMIT: ${s.overCap}`);
  lines.push(s.dryRun ? `  would register in ${s.registry} (${s.scope})` : `  registered in ${s.registry} (${s.scope}) in ${s.ms} ms`);
  const ex = Object.entries(s.extractable ?? {}).sort((a, b) => b[1] - a[1]).map(([x, n]) => `${n} ${x}`).join(', ');
  if (ex) lines.push(s.dryRun ? `  document files to extract: ${ex} (read once, on add or by nexus-librarian index; text only, no OCR: a scanned PDF page without a text layer is not indexed)` : `  document files: ${ex}`);
  if (s.extraction) lines.push(`  ${formatExtractSummary(s.extraction)}`);
  if (s.metadata) lines.push(`  ${formatMetaSummary(s.metadata).split('\n').join('\n  ')}`);
  if (s.pdfCopy) lines.push(`  ${formatPdfCopySummary(s.pdfCopy).split('\n').join('\n  ')}`);
  if (s.graph) lines.push(`  ${formatGraphSummary(s.id, s.graph).split('\n').join('\n  ')}`);
  const ot = formatOtherTypes(s.otherTypes, s.extensions); if (ot) lines.push(`  ${ot}`);
  if (s.files === 0 && !s.overCap) lines.push(`  NOTHING TO INDEX: this folder holds no ${s.extensions.join(' ')} files${Object.keys(s.otherTypes).length ? ' (every file in it is of an unsupported type, listed above)' : ''}. ${s.dryRun ? 'A real add would be refused' : 'The library was registered empty because of --force'}${s.dryRun ? ' (exit code 3); nothing is registered unless you use --force.' : '.'}`);
  lines.push(...scopeNote(s));
  return lines.join('\n');
}
/** "not indexed (file types this version does not read): 191 .docx, 85 .pdf …" — empty when there is nothing to say. */
export function formatOtherTypes(t: Record<string, number> | undefined, readTypes: readonly string[] = SETUP_DEFAULT_EXTENSIONS): string {
  const e = Object.entries(t ?? {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)); if (!e.length) return '';
  const shown = e.slice(0, 6).map(([x, n]) => `${n} ${x}`).join(', ') + (e.length > 6 ? `, … +${e.length - 6} more types` : '');
  const readable = e.some(([x]) => isExtractExt(x) && !['.doc', '.xls', '.ppt', '.pptx'].includes(x)); const legacy = e.some(([x]) => ['.doc', '.xls', '.ppt', '.pptx', '.odt'].includes(x));
  const hint = [readable ? 'Word, Excel, PDF and CSV files are read when their type is listed: add it with --ext, for example --ext .md,.txt,.docx,.pdf' : '', legacy ? 'legacy Office, PowerPoint and OpenDocument files are not read: save them as .docx, .xlsx or .pdf' : ''].filter(Boolean).join('; ');
  return `not indexed — unsupported type: ${shown}; this version reads ${readTypes.join(' ')}${hint ? ` (${hint})` : ''}`;
}
/** The two plain lines every add ends with: where this library will be searched from, and the exact ways to reach it from elsewhere. */
export function scopeNote(s: Pick<SetupSummary, 'id' | 'root' | 'scope' | 'everywhere' | 'dryRun' | 'fromHere'>): [string, string] {
  const tense = s.dryRun ? 'would be searched from' : 'searched from';
  const here = s.fromHere ? ` — from ${s.fromHere.cwd} a question ${s.fromHere.searches.length ? `still searches: ${s.fromHere.searches.join(', ')}` : 'searches nothing yet'}` : '';
  if (s.everywhere) return [`  ${tense}: every directory (added with --everywhere)`, `  to limit it to this folder: nexus-librarian scope ${s.id} --local`];
  if (s.scope === 'project') return [`  ${tense}: only when you work from ${s.root} itself (it is registered in that folder's own .cortex/corpora.json)${here}`, `  from elsewhere: re-add it with --everywhere (not --project), or name it per question with --corpus ${s.id}`];
  return [`  ${tense}: only from inside ${s.root} (a question asked from another directory skips it)${here}`, `  from elsewhere: --everywhere at add time (or later: nexus-librarian scope ${s.id} --everywhere), --corpus ${s.id} for one question, or --all`];
}
export function formatRefresh(r: RefreshSummary): string { const ot = formatOtherTypes(r.otherTypes, SETUP_DEFAULT_EXTENSIONS); return r.error ? `${r.id}: FAILED — ${r.error}` : `${r.id}: ${r.chunks} passages in ${r.files} files (${r.reparsed} re-read, ${r.reused} unchanged, ${r.removed} gone) in ${r.ms} ms${r.extraction ? `\n  ${formatExtractSummary(r.extraction)}` : ''}${r.metadata ? `\n  ${formatMetaSummary(r.metadata).split('\n').join('\n  ')}` : ''}${r.pdfCopy ? `\n  ${formatPdfCopySummary(r.pdfCopy).split('\n').join('\n  ')}` : ''}${r.pageRead ? `\n  ${formatPageReadSummary(r.pageRead).split('\n').join('\n  ')}` : ''}${r.graph ? `\n  ${formatGraphSummary(r.id, r.graph).split('\n').join('\n  ')}` : ''}${ot ? `\n  ${ot}` : ''}`; }
export function formatScope(d: ScopeDescription): string {
  return [d.message, ...d.corpora.map((c) => (c.sensitive ? `  ${c.inScope ? '*' : ' '} ${c.id}  sensitive` : `  ${c.inScope ? '*' : ' '} ${c.id}${c.builtin ? ' (built-in)' : ''}${c.root ? `  ${c.root}` : ''}${c.everywhere ? '  (searched from every directory)' : c.root && !c.builtin ? '  (only from inside that folder)' : !c.root && !c.builtin ? '  (hand-written entry: searched from every directory)' : ''}`))].join('\n');
}
export function formatScopeChange(r: ScopeChange): string { return r.message + (r.registry.length ? `\n  registry: ${r.registry.join(', ')}` : ''); }
