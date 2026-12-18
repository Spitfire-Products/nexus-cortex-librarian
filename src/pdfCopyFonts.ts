// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** THE FONT REPORT of the PDF copies. A page number of a `(PDF copy)` citation equals the page Word itself shows only when the server has the fonts the document names, or fonts with the SAME letter widths (metric-compatible): a document set in Calibri printed on a
 *  server that has only DejaVu breaks its lines and pages elsewhere (a field test: with only DejaVu the page count matched Word's own PDF for 19 of 37 documents and the page TEXT for 11 % of the pages; with Liberation, Carlito and Caladea installed, 37 of 37 page counts and 211 of 211 pages).
 *  So: the font names each Word file is SET IN are read when the file is rendered (the fonts of the runs of the body, through their styles, the document defaults and the theme's Latin fonts; a font that is only listed in `word/fontTable.xml` is not counted; stored in `pdfcopy.json`), each name is resolved with `fc-match` run in the SAME environment as the converter, and the result is compared
 *  with the table of metric-compatible faces below. A name that resolves to a face that is not its own family and not in the table is reported, with the number of documents that name it. No `fc-match` on the machine: the report says the check is not possible.
 *  The resolution is also part of a copy's content key, so installing the fonts makes the next `index` render the affected documents again. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { onPath } from './pdfCopyConvert.js';
import { readZipSafe } from './extract/zipGuard.js';
import { bytesToText, decodeEntities, makeParser, parseXml } from './extract/xmlUtil.js';

/** Fonts a Word file is set in, and the families that print with the same letter widths. A font whose own family is installed counts as resolved too. Compared in lower case, spaces collapsed. */
export const METRIC_COMPATIBLE: Readonly<Record<string, readonly string[]>> = {
  'arial': ['Liberation Sans', 'Arimo'], 'helvetica': ['Liberation Sans', 'Arimo', 'Nimbus Sans'], 'arial narrow': ['Liberation Sans Narrow'],
  'times new roman': ['Liberation Serif', 'Tinos'], 'times': ['Liberation Serif', 'Tinos', 'Nimbus Roman'],
  'courier new': ['Liberation Mono', 'Cousine'], 'courier': ['Liberation Mono', 'Cousine', 'Nimbus Mono PS', 'Nimbus Mono'],
  'calibri': ['Carlito'], 'calibri light': ['Carlito'], 'cambria': ['Caladea'], 'cambria math': ['Caladea'],   // (Carlito has the widths of Calibri but no Light weight; Caladea those of Cambria)
};
/** Fonts for which NO free face with the same letter widths exists (known, not a guess): a server cannot fix their page numbers by installing anything. Tahoma: Verdana and DejaVu Sans are wider. Fonts that are in neither table are "not known": the report makes no claim about them. Compared in lower case. */
export const NO_FREE_EQUIVALENT: readonly string[] = ['tahoma', 'segoe ui', 'segoe ui light', 'segoe ui semilight', 'segoe ui semibold', 'segoe ui black', 'segoe ui symbol'];
/** Fonts of symbols and bullets: no page depends on their letter widths, and they are never "missing" in a way that matters. */
const IGNORED = /^(?:symbol|wingdings(?: \d)?|webdings|marlett|mt extra|zapfdingbats|opensymbol|\+m[nj]-[a-z]+)$/i;
export const normFont = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

const MAX_NAMES = 64; const MAX_SCAN = 16 * 1024 * 1024;
/** Version of the rule that decides which font names a Word file "names" (stored in `pdfcopy.json` beside the names): 2 = only fonts the body ACTUALLY USES (1 = also every entry of the font table and of the styles). An entry stored under another version has its names read again by the next `index`. */
export const FONT_RULE_VERSION = 2;

// ---- the fonts a Word file actually uses ------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Word writes the East Asian defaults (MS Gothic, MS Mincho) into every font table and theme, and lists every font it has ever seen: none of that is a font the pages are set in. A name is counted only when a run of the body that has text is set in it:
// the run's own `rFonts`, the character style it names, its paragraph's style (the document's default paragraph style when it names none), the table style, the document defaults, each laid over the one before (slot by slot), and the theme's Latin font
// when a slot says `asciiTheme` / `hAnsiTheme`. The East Asian and complex-script slots count only for a run that holds characters of that script.

type Slot = 'ascii' | 'hAnsi' | 'eastAsia' | 'cs';
interface SlotVal { name?: string; theme?: string }
type Fonts = Partial<Record<Slot, SlotVal>>;
interface Sty { type?: string; basedOn?: string; fonts?: Fonts }
interface ThemeSlot { latin: string; ea: string; cs: string; scripts: Map<string, string> }
interface Theme { major: ThemeSlot; minor: ThemeSlot }

const keyOf = (n: any): string => { for (const k in n) if (k !== ':@') return k; return ''; };
const kidsOf = (n: any): any[] => { const k = keyOf(n); return Array.isArray(n?.[k]) ? n[k] : []; };
const attr = (n: any, name: string): string | undefined => { const v = n?.[':@']?.['@_' + name]; return typeof v === 'string' ? v : undefined; };
const child = (n: any, name: string): any => (n ? kidsOf(n).find((c) => keyOf(c) === name) : undefined);

/** The `rFonts` of an `rPr` element, slot by slot (a theme attribute wins over the name in the same element). */
function fontsOf(rPr: any): Fonts | undefined {
  const rf = child(rPr, 'rFonts'); if (!rf) return undefined; const out: Fonts = {};
  for (const [slot, themeAttr] of [['ascii', 'asciiTheme'], ['hAnsi', 'hAnsiTheme'], ['eastAsia', 'eastAsiaTheme'], ['cs', 'cstheme']] as const) {
    const theme = attr(rf, themeAttr); const name = attr(rf, slot);
    if (theme) out[slot] = { theme }; else if (name) out[slot] = { name: decodeEntities(name).trim() };
  }
  return out;
}
const overlay = (base: Fonts, over: Fonts | undefined): Fonts => (over ? { ...base, ...over } : base);

/** The theme's major and minor fonts (Latin, East Asian, complex script, and the per-script list). Regular expressions over the text of `word/theme/theme1.xml`. */
function readTheme(xml: string): Theme | undefined {
  const slot = (tag: string): ThemeSlot | undefined => {
    const m = new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`).exec(xml); if (!m) return undefined; const body = m[1]!;
    const face = (t: string): string => { const x = new RegExp(`<a:${t}\\s+[^>]*?typeface="([^"]*)"`).exec(body); return x ? decodeEntities(x[1]!).trim() : ''; };
    const scripts = new Map<string, string>(); for (const x of body.matchAll(/<a:font\s+script="([^"]+)"\s+typeface="([^"]*)"/g)) if (x[2]) scripts.set(x[1]!, decodeEntities(x[2]).trim());
    return { latin: face('latin'), ea: face('ea'), cs: face('cs'), scripts };
  };
  const major = slot('majorFont'); const minor = slot('minorFont'); return major && minor ? { major, minor } : undefined;
}
const EA_SCRIPTS: Array<[RegExp, string[]]> = [[/[\u3040-\u30FF\u31F0-\u31FF\uFF66-\uFF9F]/, ['Jpan']], [/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7FF]/, ['Hang']], [/./su, ['Hans', 'Hant', 'Jpan']]];
const CS_SCRIPTS: Array<[RegExp, string[]]> = [[/[\u0590-\u05FF\uFB1D-\uFB4F]/, ['Hebr']], [/[\u0600-\u08FF\uFB50-\uFDFF\uFE70-\uFEFE]/, ['Arab']], [/[\u0E00-\u0E7F]/, ['Thai']], [/[\u0900-\u0DFF]/, ['Deva', 'Beng', 'Guru', 'Gujr', 'Orya', 'Taml', 'Telu', 'Knda', 'Mlym', 'Sinh']]];
/** The face a theme slot (`minorHAnsi`, `majorEastAsia` ...) stands for, for a run holding `sample`. */
function themeFace(t: Theme | undefined, key: string, sample: string): string | undefined {
  if (!t) return undefined; const s = key.startsWith('major') ? t.major : key.startsWith('minor') ? t.minor : undefined; if (!s) return undefined;
  if (/Ascii$|HAnsi$/.test(key)) return s.latin || undefined;
  const ea = /EastAsia$/.test(key); const direct = ea ? s.ea : s.cs; if (direct) return direct;
  for (const [re, tags] of ea ? EA_SCRIPTS : CS_SCRIPTS) if (re.test(sample)) for (const tag of tags) { const f = s.scripts.get(tag); if (f) return f; }
  return undefined;
}

const EA_CHARS = /[\u1100-\u11FF\u2E80-\u2FDF\u3000-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]|[\u{20000}-\u{3134F}]/u;   // CJK ideographs and symbols, kana, Hangul, full- and half-width forms
const CS_CHARS = /[\u0590-\u109F\u1780-\u17FF\uFB1D-\uFDFF\uFE70-\uFEFE]/;   // Hebrew, Arabic, Syriac, Thaana, the Indic scripts, Thai, Lao, Tibetan, Myanmar, Khmer
const OUTSIDE_LATIN = /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20CF]/;
/** Which fonts of a run its text calls for: the Latin ones (letters and digits of any other script, or a run with no letters at all: spaces, punctuation), the East Asian one (a character of CJK, kana or Hangul), the complex-script one. */
function scriptsOf(text: string): { latin: boolean; ea: boolean; cs: boolean } {
  if (!OUTSIDE_LATIN.test(text)) return { latin: true, ea: false, cs: false };
  let ea = false; let cs = false; let latin = false;
  for (const ch of text) { if (EA_CHARS.test(ch)) ea = true; else if (CS_CHARS.test(ch)) cs = true; else if (/[\p{L}\p{N}]/u.test(ch)) latin = true; }
  return { latin: latin || !(ea || cs), ea, cs };
}

/** The font names a Word file is SET IN: the fonts of the runs of its body that have text (see the rule above). The font table and styles nobody uses are not counted. Never throws (an unreadable file has none). */
export function fontNamesOfDocx(bytes: Uint8Array): string[] {
  const names = new Set<string>();
  try {
    const e = readZipSafe(bytes); const text = (n: string): string => { const b = e.get(n); return b && b.length <= MAX_SCAN ? bytesToText(b) : ''; };
    const parser = makeParser({ preserveOrder: true }); const body = text('word/document.xml'); if (!body) return [];
    // the styles: the document defaults, and each style's own fonts with the style it is based on
    const styles = new Map<string, Sty>(); let defaults: Fonts = {}; let defaultPara: string | undefined;
    const stylesXml = text('word/styles.xml');
    if (stylesXml) for (const r of parseXml(stylesXml, parser)) if (keyOf(r) === 'styles') for (const s of kidsOf(r)) {
      const k = keyOf(s);
      if (k === 'docDefaults') defaults = fontsOf(child(child(s, 'rPrDefault'), 'rPr')) ?? {};
      else if (k === 'style') {
        const id = attr(s, 'styleId'); if (!id) continue; const type = attr(s, 'type'); const f = fontsOf(child(s, 'rPr')); const basedOn = attr(child(s, 'basedOn'), 'val');
        styles.set(id, { ...(type ? { type } : {}), ...(basedOn ? { basedOn } : {}), ...(f ? { fonts: f } : {}) }); if (type === 'paragraph' && /^(?:1|true)$/i.test(attr(s, 'default') ?? '')) defaultPara = id;
      }
    }
    const chain = new Map<string, Fonts>();   // a style's fonts laid over those of the style it is based on, root first
    const styleFonts = (id: string | undefined): Fonts => {
      if (!id) return {}; const got = chain.get(id); if (got) return got;
      const list: Fonts[] = []; const seen = new Set<string>(); for (let cur: string | undefined = id; cur && !seen.has(cur); cur = styles.get(cur)?.basedOn) { seen.add(cur); const f = styles.get(cur)?.fonts; if (f) list.unshift(f); }
      const out = list.reduce(overlay, {} as Fonts); chain.set(id, out); return out;
    };
    const themeXml = text('word/theme/theme1.xml'); const theme = themeXml ? readTheme(themeXml) : undefined;
    const add = (v: SlotVal | undefined, sample: string): void => { if (!v) return; const n = v.name ?? (v.theme ? themeFace(theme, v.theme, sample) : undefined); if (n) names.add(n); };
    const base = new Map<string, Fonts>();   // document defaults, table style, paragraph style
    const baseOf = (tbl: string | undefined, para: string | undefined): Fonts => { const k = `${tbl ?? ''}\u0000${para ?? ''}`; let b = base.get(k); if (!b) { b = overlay(overlay(defaults, styleFonts(tbl)), styleFonts(para ?? defaultPara)); base.set(k, b); } return b; };
    const run = (r: any, tbl: string | undefined, para: string | undefined): void => {
      let t = ''; for (const c of kidsOf(r)) if (keyOf(c) === 't') for (const x of kidsOf(c)) if (typeof x['#text'] === 'string') t += x['#text'];
      if (!t) return; t = decodeEntities(t); const rPr = child(r, 'rPr');
      const f = overlay(overlay(baseOf(tbl, para), styleFonts(attr(child(rPr, 'rStyle'), 'val'))), fontsOf(rPr)); const sc = scriptsOf(t);
      if (sc.latin) { add(f.ascii, t); add(f.hAnsi, t); }
      if (sc.ea) add(f.eastAsia, t); if (sc.cs) add(f.cs, t);
    };
    const SKIP = new Set(['pPr', 'rPr', 'sectPr', 'tblPr', 'trPr', 'tcPr', 'tblGrid']);
    const walk = (nodes: any[], tbl: string | undefined, para: string | undefined): void => {
      for (const n of nodes) {
        const k = keyOf(n); if (!k || k === '#text' || SKIP.has(k)) continue; const ks = kidsOf(n);
        if (k === 'p') walk(ks, tbl, attr(child(child(n, 'pPr'), 'pStyle'), 'val'));
        else if (k === 'tbl') walk(ks, attr(child(child(n, 'tblPr'), 'tblStyle'), 'val'), para);
        else if (k === 'r') { run(n, tbl, para); walk(ks, tbl, para); }   // (a run can hold a text box: its paragraphs are walked on their own)
        else walk(ks, tbl, para);
      }
    };
    for (const r of parseXml(body, parser)) if (keyOf(r) === 'document') for (const b of kidsOf(r)) if (keyOf(b) === 'body') walk(kidsOf(b), undefined, undefined);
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

/** One font of the report: how many documents name it and the face fontconfig uses instead. */
export interface FontFinding { name: string; documents: number; resolvedTo?: string }
export interface FontReport {
  /** `ok` = every named font has its own family or a metric-compatible face here; `unresolved` = some do not; `unavailable` = `fc-match` is not on the machine, so nothing could be checked */ state: 'ok' | 'unresolved' | 'unavailable';
  /** distinct font names the Word files ask for (fonts only a font table lists are not asked for: see fontNamesOfDocx) */ checked: number;
  /** ALL the names with no metric-compatible face here, with the number of documents that name each (most documents first) and the face fontconfig uses instead; the three lists below split it */ unresolved: FontFinding[];
  /** `unresolved` only: the ones with a known free metric-compatible face (Calibri -> Carlito): installing `equivalent` fixes them */ installable?: Array<FontFinding & { equivalent: string }>;
  /** `unresolved` only: the ones whose free metric-compatible face (`equivalent`) IS installed here but fontconfig has no alias from this name to it (`Cambria Math` with Caladea installed): installing nothing helps, an alias in the fonts.conf does */ needsAlias?: Array<FontFinding & { equivalent: string }>;
  /** `unresolved` only: the ones for which no free metric-compatible face exists (Tahoma, Segoe UI ...): the page numbers of these documents may differ from Word's whatever fonts the server has */ noFreeEquivalent?: FontFinding[];
  /** `unresolved` only: the ones the report knows nothing about (Aptos, Open Sans ...): they are not available here, and whether a metric-compatible face exists is not known: no claim either way */ notKnown?: FontFinding[];
  /** `unavailable` only */ reason?: string;
}
/** The report from the stored name lists of the documents (one list per document). */
export function fontReport(perDocument: ReadonlyArray<readonly string[]>, env: NodeJS.ProcessEnv): FontReport | undefined {
  const counts = new Map<string, number>(); for (const l of perDocument) for (const n of new Set(l)) counts.set(n, (counts.get(n) ?? 0) + 1);
  if (!counts.size) return undefined;
  if (!fcMatchPath(env)) return { state: 'unavailable', checked: counts.size, unresolved: [], reason: 'fc-match not found' };
  const unresolved: FontFinding[] = [];
  for (const [name, documents] of counts) { const r = resolveFont(name, env); if (!r.available) return { state: 'unavailable', checked: counts.size, unresolved: [], reason: 'fc-match could not be run' }; if (!isResolved(name, r.families)) unresolved.push({ name, documents, ...(r.families[0] ? { resolvedTo: r.families[0] } : {}) }); }
  unresolved.sort((a, b) => b.documents - a.documents || (a.name < b.name ? -1 : 1));
  if (!unresolved.length) return { state: 'ok', checked: counts.size, unresolved };
  const equivalent = (n: string): string | undefined => METRIC_COMPATIBLE[normFont(n)]?.[0];
  const have = (face: string): boolean => resolveFont(face, env).families.some((f) => normFont(f) === normFont(face));   // is the face itself installed here?
  const withFace = unresolved.flatMap((u) => { const e = equivalent(u.name); return e ? [{ ...u, equivalent: e }] : []; });
  const needsAlias = withFace.filter((u) => have(u.equivalent)); const installable = withFace.filter((u) => !have(u.equivalent));
  const noFreeEquivalent = unresolved.filter((u) => !equivalent(u.name) && NO_FREE_EQUIVALENT.includes(normFont(u.name)));
  const notKnown = unresolved.filter((u) => !equivalent(u.name) && !NO_FREE_EQUIVALENT.includes(normFont(u.name)));
  return { state: 'unresolved', checked: counts.size, unresolved, installable, ...(needsAlias.length ? { needsAlias } : {}), noFreeEquivalent, notKnown };
}
const fontList = (a: readonly FontFinding[]): string => a.slice(0, 8).map((u) => `${u.name} x${u.documents}`).join(', ') + (a.length > 8 ? `, and ${a.length - 8} more` : '');
/** The lines `doctor` and the `index` summary print (none when there is nothing to say: no names recorded, or all resolved and `quiet`). Fonts that can be fixed by installing a face say which face; fonts that no free face fixes say so plainly; the rest make no claim. */
export function formatFontReportLines(r: FontReport | undefined, o: { quiet?: boolean } = {}): string[] {
  if (!r) return [];
  if (r.state === 'unavailable') return [`pdf copies: font check not possible (${r.reason ?? 'fc-match not found'})`];
  if (r.state === 'ok') return o.quiet ? [] : [`pdf copies: fonts: all ${r.checked} named font${r.checked === 1 ? '' : 's'} have a metric-compatible face here`];
  const grouped = r.installable !== undefined || r.noFreeEquivalent !== undefined || r.notKnown !== undefined; const out: string[] = [];
  const alias = r.needsAlias ?? [];
  const inst: Array<FontFinding & { equivalent?: string }> = grouped ? r.installable ?? [] : r.unresolved; const nofree = r.noFreeEquivalent ?? []; const unknown = r.notKnown ?? [];
  if (inst.length) { const n = inst.length; const faces = [...new Set(inst.flatMap((u) => (u.equivalent ? [`${u.equivalent} for ${u.name}`] : [])))].slice(0, 6); out.push(`pdf copies: fonts: ${n} named font${n === 1 ? '' : 's'} ${n === 1 ? 'has' : 'have'} no metric-compatible face here (${fontList(inst)}): page numbers may differ from Word${faces.length ? `; install ${faces.join(', ')}` : ''}`); }
  if (alias.length) { const faces = [...new Set(alias.map((u) => u.equivalent))].join(', '); out.push(`pdf copies: fonts: ${fontList(alias)}: ${faces} ${new Set(alias.map((u) => u.equivalent)).size === 1 ? 'is' : 'are'} installed, but fontconfig has no alias from ${alias.length === 1 ? 'this name' : 'these names'} to ${alias.length === 1 ? 'it' : 'them'}: add an alias to the fonts.conf (pdfCopy.fontconfig), see the README; installing nothing more helps`); }
  if (nofree.length) out.push(`pdf copies: fonts: ${fontList(nofree)}: no free metric-compatible face exists: page numbers for these documents may differ from Word whatever fonts the server has`);
  if (unknown.length) out.push(`pdf copies: fonts: ${fontList(unknown)}: not available here, and whether a free metric-compatible face exists is not known: page numbers may differ from Word`);
  return out;
}
/** The report as text (the lines of `formatFontReportLines` joined); undefined when there is nothing to say. */
export function formatFontReport(r: FontReport | undefined, o: { quiet?: boolean } = {}): string | undefined { const l = formatFontReportLines(r, o); return l.length ? l.join('\n') : undefined; }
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
