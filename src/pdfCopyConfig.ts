// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The `pdfCopy` block (opt-in, off unless configured): at `index` / `refresh` time a Word file is rendered to a PDF with LibreOffice headless, the PDF is stored beside the extracted text, and every passage of the Word file gets a page of THAT PDF
 *  (README: "PDF copies of Word files (page citations)"). This file is only the settings: what a configuration file may hold, how a library's block lays over the top-level one (field by field), and the resolved form the phase uses. Pure: no file is touched.
 *
 *  A mistake in the block is kept in `_problems` and reported by `doctor`; it never throws and never silently becomes something else (a bad value is replaced by its default AND named). */
import os from 'node:os';
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from './config.js';

/** Word file types the copy can be made of (the same four the Word extractor reads). */
export const PDF_COPY_WORD_EXTENSIONS = ['.docx', '.docm', '.dotx', '.dotm'] as const;
export const PDF_COPY_DEFAULT_TIMEOUT_SEC = 180;
/** Bump when what a copy IS changes (the way the converter is called): every stored copy is then made again. */
export const PDF_COPY_FORMAT_VERSION = 1;
/** Bump when the page mapping changes in a way that can change a page: every stored mapping is then made again (from the stored copy, no conversion). */
export const PDF_COPY_MAP_VERSION = 5;   // 5 (0.6.7): a table that no distinctive cell places is looked up inside the stretch between its neighbours with the cells of its first and last row (even 2 words), found on one page it is exact, not flagged; 4 (0.6.6): a table's page is earned: only distinctive cells place it, a doubtful first / last row is flagged approximate, merged cells and a repeated spanning title row do not place it; 3 (0.6.5): bounds from the neighbours, text-box notes not matched, rows of merged tables, a longer header stripped, two-page copies   // 2 (0.6.2): header / footer text is page 1 and table passages are aligned cell by cell; every stored mapping is made again from the stored copy (no conversion)

export interface PdfCopyConfig {
  /** the only value is `libreoffice` */ converter?: 'libreoffice';
  /** the converter binary: a path (relative to the configuration file, `~/` = home) or a command name; default: `soffice`, then `libreoffice` on PATH, then the usual install places */ soffice?: string;
  /** per-document time limit in seconds (default 180); a document that takes longer is stopped and recorded as failed */ timeoutSec?: number;
  /** Word file types to render (default `.docx .docm .dotx .dotm`) */ extensions?: string[];
  /** `prefer` (default): a page of the copy wins over a page the Word file itself recorded; `fallback`: the copy is used only for passages without a page */ pages?: 'prefer' | 'fallback';
  /** a fontconfig file (`fonts.conf`): set as FONTCONFIG_FILE for the converter and for the font check, so the metric-compatible fonts (Liberation, Carlito, Caladea) are found where they are installed (a path, relative to the configuration file; `~/` = home) */ fontconfig?: string;
  /** set by the cleaner, never read from a file as such: what was wrong in the block (reported by doctor) */ _problems?: string[];
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** `~/x` is the home directory; a path with a separator is taken from the folder of the file that names it; a bare command name stays a command name. */
function pathFromFile(p: string, file: string | undefined, env: NodeJS.ProcessEnv): string {
  if (p === '~' || p.startsWith('~/')) return path.join(env.CORTEX_HOME || env.HOME || os.homedir(), p.slice(1));
  if (!/[\\/]/.test(p)) return p;
  return file ? path.resolve(path.dirname(file), p) : path.resolve(p);
}

/** A `pdfCopy` value from a configuration file: `false` (off for this library), `true` / `{}` (on, with the defaults), or a block. */
export function cleanPdfCopyBlock(raw: unknown, ctx: { file?: string; env?: NodeJS.ProcessEnv } = {}): PdfCopyConfig | false | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (raw === false) return false;
  if (raw === true) return {};
  if (!isObj(raw)) return { _problems: ['"pdfCopy" must be an object (or true / false); the defaults are used'] };
  const env = ctx.env ?? process.env; const problems: string[] = Array.isArray(raw['_problems']) ? (raw['_problems'] as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const out: PdfCopyConfig = {}; const known = new Set(['converter', 'soffice', 'timeoutSec', 'extensions', 'pages', 'fontconfig', '_problems']);
  for (const k of Object.keys(raw)) if (!known.has(k)) problems.push(`unknown key "${k.slice(0, 40)}" in the pdfCopy block (ignored)`);
  if (raw['converter'] !== undefined) { if (raw['converter'] === 'libreoffice') out.converter = 'libreoffice'; else problems.push('"converter" must be "libreoffice" (the only converter; it is used)'); }
  if (raw['soffice'] !== undefined) { if (typeof raw['soffice'] === 'string' && raw['soffice'].trim()) out.soffice = pathFromFile(raw['soffice'].trim(), ctx.file, env); else problems.push('"soffice" must be a non-empty path or command name (ignored)'); }
  if (raw['fontconfig'] !== undefined) { if (typeof raw['fontconfig'] === 'string' && raw['fontconfig'].trim()) { const t = raw['fontconfig'].trim(); out.fontconfig = t === '~' || t.startsWith('~/') ? pathFromFile(t, ctx.file, env) : ctx.file ? path.resolve(path.dirname(ctx.file), t) : path.resolve(t); } else problems.push('"fontconfig" must be the path of a fonts.conf file (ignored)'); }
  if (raw['timeoutSec'] !== undefined) { const t = raw['timeoutSec']; if (typeof t === 'number' && Number.isFinite(t) && t >= 1 && t <= 3600) out.timeoutSec = Math.floor(t); else problems.push(`"timeoutSec" must be a number from 1 to 3600 (${PDF_COPY_DEFAULT_TIMEOUT_SEC} is used)`); }
  if (raw['extensions'] !== undefined) {
    const l = raw['extensions'];
    if (!Array.isArray(l) || l.some((x) => typeof x !== 'string')) problems.push('"extensions" must be a list of file types such as ".docx" (the defaults are used)');
    else { const lower = (l as string[]).map((x) => x.trim().toLowerCase().replace(/^(?=[^.])/, '.')); const ok = [...new Set(lower.filter((x) => (PDF_COPY_WORD_EXTENSIONS as readonly string[]).includes(x)))]; for (const x of lower) if (!ok.includes(x)) problems.push(`"extensions": ${x.slice(0, 20)} is not a Word file type (use ${PDF_COPY_WORD_EXTENSIONS.join(' ')})`); if (ok.length) out.extensions = ok; }
  }
  if (raw['pages'] !== undefined) { if (raw['pages'] === 'prefer' || raw['pages'] === 'fallback') out.pages = raw['pages']; else problems.push('"pages" must be "prefer" or "fallback" (prefer is used)'); }
  if (problems.length) out._problems = problems;
  return out;
}

/** A library's block laid over the top-level one, field by field (the library's own value wins; a top-level `false` means nothing). */
export function mergePdfCopyBlocks(base: PdfCopyConfig | false | undefined, over: PdfCopyConfig | false | undefined): PdfCopyConfig | undefined {
  const b = base === false ? undefined : base; if (over === false) return undefined; const o = over;
  if (!b && !o) return undefined;
  const problems = [...(b?._problems ?? []), ...(o?._problems ?? [])];
  return { ...b, ...o, ...(problems.length ? { _problems: [...new Set(problems)] } : {}) };
}

export interface ResolvedPdfCopy {
  converter: 'libreoffice'; soffice?: string; fontconfig?: string; timeoutSec: number; extensions: string[]; pages: 'prefer' | 'fallback';
  /** mistakes found in the block (empty = clean) */ problems: string[];
}

/** The settings that apply to one library, or null when no `pdfCopy` block does (the built-in docs never have one; `false` on the library turns it off). */
export function resolvePdfCopy(cfg: Pick<LibrarianConfig, 'pdfCopy'>, corpus: Pick<CorpusConfig, 'pdfCopy' | 'builtin'>): ResolvedPdfCopy | null {
  const own = cleanPdfCopyBlock(corpus.pdfCopy); const top = cleanPdfCopyBlock(cfg.pdfCopy);   // (cleaning is idempotent: a block read from a file is already clean, one given in code may not be)
  if (own === false) return null;
  if (own === undefined && (top === undefined || top === false || corpus.builtin === true)) return null;
  const m = mergePdfCopyBlocks(top, own) ?? {};
  return { converter: 'libreoffice', ...(m.soffice ? { soffice: m.soffice } : {}), ...(m.fontconfig ? { fontconfig: m.fontconfig } : {}), timeoutSec: m.timeoutSec ?? PDF_COPY_DEFAULT_TIMEOUT_SEC, extensions: m.extensions ?? [...PDF_COPY_WORD_EXTENSIONS], pages: m.pages ?? 'prefer', problems: [...(m._problems ?? [])] };
}
