// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** THE FONT REPORT of the PDF copies. A page number of a `(PDF copy)` citation equals the page Word itself shows only when the server has the fonts the document names, or fonts with the SAME letter widths (metric-compatible): a document set in Calibri printed on a
 *  server that has only DejaVu breaks its lines and pages elsewhere (a field test: with only DejaVu the page count matched Word's own PDF for 19 of 37 documents and the page TEXT for 11 % of the pages; with Liberation, Carlito and Caladea installed, 37 of 37 page counts and 211 of 211 pages).
 *  So: the font names each Word file asks for are read when the file is rendered (`word/fontTable.xml`, the fonts of the styles and runs, the theme fonts; stored in `pdfcopy.json`), each name is resolved with `fc-match` run in the SAME environment as the converter, and the result is compared
 *  with the table of metric-compatible faces below. A name that resolves to a face that is not its own family and not in the table is reported, with the number of documents that name it. No `fc-match` on the machine: the report says the check is not possible.
 *  The resolution is also part of a copy's content key, so installing the fonts makes the next `index` render the affected documents again. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { onPath } from './pdfCopyConvert.js';
import { readZipSafe } from './extract/zipGuard.js';
import { bytesToText, decodeEntities } from './extract/xmlUtil.js';

/** Fonts a Word file is set in, and the families that print with the same letter widths. A font whose own family is installed counts as resolved too. Compared in lower case, spaces collapsed. */
export const METRIC_COMPATIBLE: Readonly<Record<string, readonly string[]>> = {
  'arial': ['Liberation Sans', 'Arimo'], 'helvetica': ['Liberation Sans', 'Arimo', 'Nimbus Sans'], 'arial narrow': ['Liberation Sans Narrow'],
  'times new roman': ['Liberation Serif', 'Tinos'], 'times': ['Liberation Serif', 'Tinos', 'Nimbus Roman'],
  'courier new': ['Liberation Mono', 'Cousine'], 'courier': ['Liberation Mono', 'Cousine', 'Nimbus Mono PS', 'Nimbus Mono'],
  'calibri': ['Carlito'], 'cambria': ['Caladea'],
};
/** Fonts of symbols and bullets: no page depends on their letter widths, and they are never "missing" in a way that matters. */
const IGNORED = /^(?:symbol|wingdings(?: \d)?|webdings|marlett|mt extra|zapfdingbats|opensymbol|\+m[nj]-[a-z]+)$/i;
export const normFont = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

const MAX_NAMES = 64; const MAX_SCAN = 16 * 1024 * 1024;
/** The font names a Word file asks for: the font table, the styles, the runs of the body and the theme's Latin fonts. Never throws (an unreadable file has none). */
export function fontNamesOfDocx(bytes: Uint8Array): string[] {
  const names = new Set<string>();
  try {
    const e = readZipSafe(bytes); const text = (n: string): string => { const b = e.get(n); return b && b.length <= MAX_SCAN ? bytesToText(b) : ''; };
    for (const m of text('word/fontTable.xml').matchAll(/<w:font\b[^>]*?\bw:name="([^"]+)"/g)) names.add(decodeEntities(m[1]!).trim());
    for (const part of ['word/styles.xml', 'word/document.xml']) for (const m of text(part).matchAll(/<w:rFonts\b[^>]*>/g)) for (const a of m[0].matchAll(/\bw:(?:ascii|hAnsi)="([^"]+)"/g)) names.add(decodeEntities(a[1]!).trim());
    const theme = text('word/theme/theme1.xml'); for (const f of ['majorFont', 'minorFont']) { const m = new RegExp(`<a:${f}>\\s*<a:latin\\s+typeface="([^"]*)"`).exec(theme); if (m && m[1]) names.add(decodeEntities(m[1]).trim()); }
  } catch { return []; }
  return [...names].filter((n) => n && !IGNORED.test(n) && n.length <= 80).sort().slice(0, MAX_NAMES);
}

export interface FcResult { available: boolean; /** the families `fc-match` printed for the name (the face it would use) */ families: string[] }
const cache = new Map<string, FcResult>();
export const resetFontCache = (): void => { cache.clear(); };
/** Where `fc-match` is, looked up on the PATH of this environment. */
export const fcMatchPath = (env: NodeJS.ProcessEnv): string | undefined => onPath('fc-match', env);
/** What fontconfig would print for a font name, asked in `env` (the converter's: its FONTCONFIG_FILE decides). Cached per environment and name. */
export function resolveFont(name: string, env: NodeJS.ProcessEnv): FcResult {
  const bin = fcMatchPath(env); if (!bin) return { available: false, families: [] };
  const k = `${bin}|${env['FONTCONFIG_FILE'] ?? ''}|${env['FONTCONFIG_PATH'] ?? ''}|${name}`; const got = cache.get(k); if (got) return got;
  let r: FcResult;
  try { const out = execFileSync(bin, ['-f', '%{family}\\n', name], { env, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); r = { available: true, families: out.split(/\r?\n/)[0]!.split(',').map((x) => x.trim()).filter(Boolean) }; }
  catch { r = { available: false, families: [] }; }
  cache.set(k, r); return r;
}
/** Is `name` set properly here? Its own family is installed, or the face it resolves to has the same letter widths. */
export function isResolved(name: string, families: readonly string[]): boolean {
  const have = new Set(families.map(normFont)); if (have.has(normFont(name))) return true;
  return (METRIC_COMPATIBLE[normFont(name)] ?? []).some((f) => have.has(normFont(f)));
}

export interface FontReport {
  /** `ok` = every named font has its own family or a metric-compatible face here; `unresolved` = some do not; `unavailable` = `fc-match` is not on the machine, so nothing could be checked */ state: 'ok' | 'unresolved' | 'unavailable';
  /** distinct font names the Word files ask for */ checked: number;
  /** the names with no metric-compatible face here, with the number of documents that name each (most documents first) and the face fontconfig uses instead */ unresolved: Array<{ name: string; documents: number; resolvedTo?: string }>;
  /** `unavailable` only */ reason?: string;
}
/** The report from the stored name lists of the documents (one list per document). */
export function fontReport(perDocument: ReadonlyArray<readonly string[]>, env: NodeJS.ProcessEnv): FontReport | undefined {
  const counts = new Map<string, number>(); for (const l of perDocument) for (const n of new Set(l)) counts.set(n, (counts.get(n) ?? 0) + 1);
  if (!counts.size) return undefined;
  if (!fcMatchPath(env)) return { state: 'unavailable', checked: counts.size, unresolved: [], reason: 'fc-match not found' };
  const unresolved: FontReport['unresolved'] = [];
  for (const [name, documents] of counts) { const r = resolveFont(name, env); if (!r.available) return { state: 'unavailable', checked: counts.size, unresolved: [], reason: 'fc-match could not be run' }; if (!isResolved(name, r.families)) unresolved.push({ name, documents, ...(r.families[0] ? { resolvedTo: r.families[0] } : {}) }); }
  unresolved.sort((a, b) => b.documents - a.documents || (a.name < b.name ? -1 : 1));
  return { state: unresolved.length ? 'unresolved' : 'ok', checked: counts.size, unresolved };
}
/** The line `doctor` and the `index` summary print; undefined when there is nothing to say (no names recorded, or all resolved and `quiet`). */
export function formatFontReport(r: FontReport | undefined, o: { quiet?: boolean } = {}): string | undefined {
  if (!r) return undefined;
  if (r.state === 'unavailable') return `pdf copies: font check not possible (${r.reason ?? 'fc-match not found'})`;
  if (r.state === 'ok') return o.quiet ? undefined : `pdf copies: fonts: all ${r.checked} named font${r.checked === 1 ? '' : 's'} have a metric-compatible face here`;
  const n = r.unresolved.length; const list = r.unresolved.slice(0, 8).map((u) => `${u.name} x${u.documents}`).join(', ') + (n > 8 ? `, and ${n - 8} more` : '');
  return `pdf copies: fonts: ${n} named font${n === 1 ? '' : 's'} ${n === 1 ? 'has' : 'have'} no metric-compatible face here (${list}): page numbers may differ from Word`;
}
/** What the fonts of one document resolve to, as a short hash: part of the content key of its copy, so a changed font situation (the fonts were installed) renders it again. Empty when `fc-match` is not available. */
export function fontSignature(names: readonly string[], env: NodeJS.ProcessEnv): string {
  if (!names.length || !fcMatchPath(env)) return '';
  const h = createHash('sha256'); for (const n of names) { const r = resolveFont(n, env); h.update(`${n}=${r.families.join(',')};`); } return h.digest('hex').slice(0, 16);
}

// ---- the fonts a PDF embeds (the client check script reads them) ------------------------------------------------------------------------------------------------------------------------------------------

/** The font names a PDF embeds, from its raw bytes: every `/BaseFont /XXXXXX+Name` entry, the subset prefix removed. */
export function pdfFontNames(bytes: Uint8Array): string[] {
  const s = Buffer.from(bytes).toString('latin1'); const out = new Set<string>();
  for (const m of s.matchAll(/\/BaseFont\s*\/([^\s/[\]<>()]+)/g)) out.add(m[1]!.replace(/^[A-Z]{6}\+/, ''));
  return [...out];
}
const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Does one of the embedded font names stand for `asked` (its own family, or a metric-compatible one)? Names are compared without spaces, dashes or style words (`LiberationSans-Bold` = Liberation Sans). */
export function embeddedStandsFor(asked: string, embedded: readonly string[]): boolean {
  const want = [asked, ...(METRIC_COMPATIBLE[normFont(asked)] ?? [])].map(squash).filter(Boolean); const alias: Record<string, string[]> = { arial: ['arialmt'], timesnewroman: ['timesnewromanpsmt', 'timesnewromanps'], couriernew: ['couriernewpsmt', 'couriernewps'] };
  const all = want.flatMap((w) => [w, ...(alias[w] ?? [])]);
  return embedded.some((e) => { const x = squash(e); return all.some((w) => x.startsWith(w)); });
}
