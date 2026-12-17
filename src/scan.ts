// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The safe directory walk used for corpora that were SET UP by `addCorpus` (they carry a `root`): never follows a symlink, never reads outside the
 *  root, skips dot-directories / build output / secret-looking files / everything a git work tree ignores, and counts what it skipped.
 *  Hand-written corpora (no `root`) keep the older walker in store.ts byte-for-byte. Node built-ins only; git is never spawned. */
import fs from 'node:fs';
import path from 'node:path';
import { formatOfExt, formatSwitchedOff, isExtractExt, resolveExtractConfig, type ExtractSettings } from './extractFormats.js';

/** A single file larger than this is not indexed (counted as `tooLarge`). Shared with the older walker in store.ts. */
export const MAX_FILE_BYTES = 2_000_000;
/** Without `force`, a directory holding more candidate files or more candidate text than this is refused (the walk stops as soon as it is crossed). */
export const MAX_CANDIDATE_FILES = 5_000;
export const MAX_CANDIDATE_BYTES = 200 * 1024 * 1024;
/** Safety bounds for the walk itself (without `force`): entries visited and directory depth. */
export const MAX_WALK_ENTRIES = 250_000;
export const MAX_WALK_DEPTH = 40;

/** Directory names never entered (in addition to every directory whose name starts with a dot). Matched case-insensitively. */
export const DEFAULT_EXCLUDES = ['node_modules', '.git', 'dist', 'build', '.venv', 'venv', '__pycache__', '.cortex'];
/** The 0.1.x default file types of a set-up corpus. A corpus entry that carries no `extensions` list keeps reading exactly these (existing corpora keep their lists). */
export const LEGACY_SETUP_EXTENSIONS = ['.md', '.mdx', '.txt', '.rst', '.adoc', '.html', '.htm'];
/** The default file types of a NEW set-up corpus (0.2.0): the text types plus the extracted ones. `.mdx` is markdown; `.adoc` gets `= Heading` sections in chunk.ts; `.rst` is chunked by paragraph (its underlined headings are not detected). */
export const SETUP_DEFAULT_EXTENSIONS = [...LEGACY_SETUP_EXTENSIONS, '.docx', '.xlsx', '.pdf', '.csv', '.tsv'];

/** Secret-looking file names (matched on the basename, case-insensitive): skipped whatever the extension list says. */
const SECRET_NAME_PATTERNS: RegExp[] = [
  /^\.env/i, /\.env$/i, /\.pem$/i, /\.key$/i, /^id_(rsa|dsa|ecdsa|ed25519)/i, /^credentials/i, /^secrets/i, /^secret[.\-_]/i, /\.secrets?$/i,
  /\.(p12|pfx|jks|keystore|kdbx|ppk|gpg)$/i, /^\.(netrc|npmrc|pypirc|pgpass|htpasswd)$/i,
];
export function isSecretLike(basename: string): boolean { return SECRET_NAME_PATTERNS.some((re) => re.test(basename)); }

// ---------------------------------------------------------------------------------------------------------------------------------
// .gitignore — a pure-Node reader for the common patterns
// ---------------------------------------------------------------------------------------------------------------------------------
export interface IgnoreRule { neg: boolean; dirOnly: boolean; anchored: boolean; re: RegExp; }

function globToRegexSource(glob: string): string {
  let out = ''; let i = 0;
  while (i < glob.length) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const prevSlash = i === 0 || glob[i - 1] === '/'; const nextSlash = glob[i + 2] === '/'; const atEnd = i + 2 >= glob.length;
        if (prevSlash && nextSlash) { out += '(?:.*/)?'; i += 3; continue; }   // `**/` : zero or more directories
        if (prevSlash && atEnd) { out += '.*'; i += 2; continue; }               // trailing `/**` : everything inside
        out += '[^/]*'; i += 2; continue;                                         // `a**b` behaves like `*`
      }
      out += '[^/]*'; i++; continue;
    }
    if (c === '?') { out += '[^/]'; i++; continue; }
    if (c === '[') {
      const close = glob.indexOf(']', i + 2);   // `[]` / `[!]` are literal brackets, like git
      if (close > i) {
        let cls = glob.slice(i + 1, close); if (cls[0] === '!') cls = '^' + cls.slice(1);
        out += '[' + cls.replace(/\\/g, '\\\\') + ']'; i = close + 1; continue;
      }
      out += '\\['; i++; continue;
    }
    if (c === '\\' && i + 1 < glob.length) { out += glob[i + 1]!.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); i += 2; continue; }
    out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i++;
  }
  return out;
}

/** Compile the text of one .gitignore (or info/exclude) into rules, in file order. */
export function compileGitignore(text: string): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (let line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    line = line.replace(/(?<!\\)\s+$/, '');   // trailing spaces are dropped unless escaped
    if (!line) continue;
    let neg = false; if (line.startsWith('!')) { neg = true; line = line.slice(1); } else if (line.startsWith('\\!') || line.startsWith('\\#')) line = line.slice(1);
    let dirOnly = false; if (line.endsWith('/')) { dirOnly = true; line = line.slice(0, -1); }
    if (!line) continue;
    const anchored = line.includes('/');   // a slash anywhere (leading or middle) ties the pattern to the .gitignore's directory
    if (line.startsWith('/')) line = line.slice(1);
    try { rules.push({ neg, dirOnly, anchored, re: new RegExp('^' + globToRegexSource(line) + '$') }); } catch { /* an unparsable pattern is ignored, never fatal */ }
  }
  return rules;
}

/** One rule set bound to the directory its file lives in; `rel` is a path relative to that directory, posix separators. */
export interface IgnoreLayer { base: string; rules: IgnoreRule[]; }

/** Is `abs` ignored? Layers run outermost first; the LAST matching rule wins (a `!` rule re-includes). A parent that is ignored is never entered, so its children never get here. */
export function ignoredBy(layers: IgnoreLayer[], abs: string, isDir: boolean): boolean {
  let verdict = false;
  for (const layer of layers) {
    const rel = path.relative(layer.base, abs).split(path.sep).join('/'); if (!rel || rel.startsWith('..')) continue;
    const base = rel.slice(rel.lastIndexOf('/') + 1);
    for (const r of layer.rules) {
      if (r.dirOnly && !isDir) continue;
      if (r.re.test(r.anchored ? rel : base)) verdict = !r.neg;
    }
  }
  return verdict;
}

function readText(file: string): string | null { try { const st = fs.lstatSync(file); return st.isFile() && st.size < 1_000_000 ? fs.readFileSync(file, 'utf8') : null; } catch { return null; } }

/** The top of the git work tree that contains `dir` (a directory holding `.git`, a directory or a worktree/submodule file), or null. */
export function gitTopOf(dir: string): string | null {
  let d = dir;
  for (let i = 0; i < 64; i++) {
    try { fs.lstatSync(path.join(d, '.git')); return d; } catch { /* not here */ }
    const up = path.dirname(d); if (up === d) return null; d = up;
  }
  return null;
}

/** The ignore layers that apply at the top of `root`: `.git/info/exclude` and every .gitignore from the work-tree top down to `root` itself. Empty when `root` is not inside a git work tree. */
export function initialIgnoreLayers(root: string): { layers: IgnoreLayer[]; gitTop: string | null } {
  const top = gitTopOf(root); if (!top) return { layers: [], gitTop: null };
  const layers: IgnoreLayer[] = [];
  const exclude = readText(path.join(top, '.git', 'info', 'exclude')); if (exclude) layers.push({ base: top, rules: compileGitignore(exclude) });   // (.git as a file — a linked worktree — has no readable info/exclude here)
  const chain: string[] = []; for (let d = root; ; d = path.dirname(d)) { chain.unshift(d); if (d === top || path.dirname(d) === d) break; }
  for (const d of chain) { const t = readText(path.join(d, '.gitignore')); if (t) layers.push({ base: d, rules: compileGitignore(t) }); }
  return { layers, gitTop: top };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// the walk
// ---------------------------------------------------------------------------------------------------------------------------------
export interface ScanOptions {
  extensions: string[];
  /** Names, relative paths or simple globs (`*`, `?`) of directories/files to skip, on top of the dot-directory rule. */
  exclude?: string[];
  /** Stop and report `overCap` as soon as a cap is crossed (default true). `force` callers pass false. */
  enforceCaps?: boolean;
  /** The corpus's `extract` block: sets the source size limit of extracted types (maxFileMB) and which of them are switched off. */
  extract?: ExtractSettings;
}
/** `tooLarge`: a TEXT file over 2 MB. `sourceTooLarge`: an extracted type (docx, xlsx, pdf, csv) over `extract.maxFileMB` (default 100). */
export interface ScanSkipped { ignored: number; secretLike: number; tooLarge: number; symlinks: number; unreadable: number; sourceTooLarge: number; }
export interface ScanResult {
  /** Candidate files: absolute paths, sorted by directory then name. */
  files: string[];
  /** Their total size. */
  bytes: number;
  skipped: ScanSkipped;
  /** Files that were passed over only because their TYPE is not one this version reads (extension -> count; "(none)" = no extension). Dot-files are not counted. Legacy .doc / .xls / .ppt and .pptx land here (Word, Excel, PDF and CSV are read since 0.2.0). */
  otherTypes: Record<string, number>;
  /** Files of an extracted type that are candidates (extension -> count): they are read by the extraction phase (`index`), not by the scan. Their source bytes are NOT in `bytes` (the 200 MB cap applies to extracted text, checked while extracting). */
  extractable: Record<string, number>;
  /** Their total source size. */
  extractBytes: number;
  /** Files of an extracted type left out because the corpus switched that format off (`extract.<format>: false`). */
  switchedOff: Record<string, number>;
  /** The walk stopped early because a cap was crossed; the numbers are then lower bounds. */
  overCap?: string;
  /** Whether the root is inside a git work tree whose ignore rules were applied. */
  gitWorkTree: boolean;
}

function matchesExclude(rel: string, name: string, excl: string[]): boolean {
  const low = rel.toLowerCase();
  return excl.some((e) => {
    const x = e.toLowerCase().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, ''); if (!x) return false;
    if (/[*?]/.test(x)) { const re = new RegExp('^' + globToRegexSource(x) + '$', 'i'); return re.test(low) || re.test(name.toLowerCase()); }
    return name.toLowerCase() === x || low === x || low.startsWith(x + '/');
  });
}

/** Walk `root` (an absolute, real directory). Never throws; unreadable entries are counted. */
export function scanDirectory(root: string, opts: ScanOptions): ScanResult {
  const exts = new Set(opts.extensions.map((e) => e.toLowerCase()));
  const excl = [...DEFAULT_EXCLUDES, ...(opts.exclude ?? [])];
  const enforce = opts.enforceCaps !== false;
  const skipped: ScanSkipped = { ignored: 0, secretLike: 0, tooLarge: 0, symlinks: 0, unreadable: 0, sourceTooLarge: 0 };
  const files: string[] = []; let bytes = 0; let visited = 0; let overCap: string | undefined; const otherTypes: Record<string, number> = {};
  const extractable: Record<string, number> = {}; const switchedOff: Record<string, number> = {}; let extractBytes = 0; const maxSourceBytes = resolveExtractConfig({ ...(opts.extract ? { extract: opts.extract } : {}) }).maxFileMB * 1024 * 1024;
  const empty = (): ScanResult => ({ files, bytes, skipped, otherTypes, extractable, extractBytes, switchedOff, gitWorkTree: false });
  const { layers: top, gitTop } = initialIgnoreLayers(root);
  try { if (fs.lstatSync(root).isSymbolicLink()) { skipped.symlinks++; return empty(); } } catch { skipped.unreadable++; return empty(); }

  const walk = (dir: string, layers: IgnoreLayer[], depth: number): void => {
    if (overCap) return;
    if (enforce && depth > MAX_WALK_DEPTH) { overCap = `directories nested deeper than ${MAX_WALK_DEPTH} levels`; return; }
    let entries: fs.Dirent[]; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { skipped.unreadable++; return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    let here = layers;
    if (gitTop && dir !== root) { const t = readText(path.join(dir, '.gitignore')); if (t) here = [...layers, { base: dir, rules: compileGitignore(t) }]; }   // (root's own .gitignore is already in `top`)
    for (const e of entries) {
      if (overCap) return;
      if (enforce && ++visited > MAX_WALK_ENTRIES) { overCap = `more than ${MAX_WALK_ENTRIES.toLocaleString('en-US')} directory entries`; return; }
      const abs = path.join(dir, e.name); const rel = path.relative(root, abs).split(path.sep).join('/');
      if (e.isSymbolicLink()) { skipped.symlinks++; continue; }   // never followed: a link can point anywhere
      if (e.isDirectory()) {
        if (e.name.startsWith('.') || matchesExclude(rel, e.name, excl) || (gitTop && ignoredBy(here, abs, true))) { skipped.ignored++; continue; }
        walk(abs, here, depth + 1); continue;
      }
      if (!e.isFile()) continue;   // sockets, fifos, devices
      if (matchesExclude(rel, e.name, excl) || (gitTop && ignoredBy(here, abs, false))) { skipped.ignored++; continue; }
      if (isSecretLike(e.name)) { skipped.secretLike++; continue; }
      if (e.name.startsWith('~$')) continue;   // Office lock / owner files (~$report.docx): junk that exists only while a file is open — skipped silently, never counted as a document
      if (!exts.has(path.extname(e.name).toLowerCase())) { if (!e.name.startsWith('.')) { const x = path.extname(e.name).toLowerCase() || '(none)'; otherTypes[x] = (otherTypes[x] ?? 0) + 1; } continue; }
      let st: fs.Stats; try { st = fs.lstatSync(abs); } catch { skipped.unreadable++; continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (isExtractExt(ext)) {   // an extracted type: its limit is on SOURCE bytes (extract.maxFileMB); the text it yields is capped later (2 MB per file, 200 MB per corpus)
        if (opts.extract && formatSwitchedOff(ext, { extract: opts.extract })) { switchedOff[ext] = (switchedOff[ext] ?? 0) + 1; continue; }
        if (formatOfExt(ext) === null) { otherTypes[ext] = (otherTypes[ext] ?? 0) + 1; continue; }   // .doc / .xls / .ppt(x): reported as not read, as before
        if (st.size > maxSourceBytes) { skipped.sourceTooLarge++; continue; }
        files.push(abs); extractBytes += st.size; extractable[ext] = (extractable[ext] ?? 0) + 1;
        if (enforce && files.length > MAX_CANDIDATE_FILES) { overCap = `more than ${MAX_CANDIDATE_FILES.toLocaleString('en-US')} files`; return; }
        continue;
      }
      if (st.size > MAX_FILE_BYTES) { skipped.tooLarge++; continue; }
      files.push(abs); bytes += st.size;
      if (enforce && files.length > MAX_CANDIDATE_FILES) { overCap = `more than ${MAX_CANDIDATE_FILES.toLocaleString('en-US')} files`; return; }
      if (enforce && bytes > MAX_CANDIDATE_BYTES) { overCap = `more than ${Math.round(MAX_CANDIDATE_BYTES / 1024 / 1024)} MB of text`; return; }
    }
  };
  walk(root, top, 0);
  return { files, bytes, skipped, otherTypes, extractable, extractBytes, switchedOff, ...(overCap ? { overCap } : {}), gitWorkTree: gitTop !== null };
}
