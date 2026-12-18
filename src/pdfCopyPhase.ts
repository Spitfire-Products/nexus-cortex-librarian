// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The PDF-copy step of `nexus-librarian index`, `refresh` and `add` (and of the programmatic `refresh()`): it runs AFTER the extraction and the index build, for a library that has a `pdfCopy` block.
 *
 *  For each Word file whose extraction is current it renders the file to a PDF with LibreOffice (pdfCopyConvert.ts), stores the copy beside the extracted text (`<store>/<library>/pdfcopy/<path>.pdf`), reads the copy's pages, maps EVERY passage of the file to a page of
 *  THAT copy (pdfPageMap.ts) and writes the result into the passages of the index (`loc.page`, `loc.pageEnd`, `loc.pageSource`, `loc.pageApprox`). The Word file stays the document of record: the copy is never indexed as a document of its own.
 *  A file is rendered again only when its content, the converter's version or the format of the copy changed (the content key); a failure is recorded for THAT file and never stops the run, and is not retried until the file changes (or `force`).
 *  A library whose block was removed has its copies, `pdfcopy.json` and the pages it gave the passages taken away. Without a converter nothing is converted and nothing else changes: the report says `absent`.
 *  A search never does any of this. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chunkText, type Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { BATCH_MAX, convertMany, converterEnv, findSoffice, sofficeVersion, type ConvertResult } from './pdfCopyConvert.js';
import { FONT_RULE_VERSION, fontNamesOfDocx, fontReport, fontSignature, formatFontReportLines, type FontReport } from './pdfCopyFonts.js';
import { PDF_COPY_FORMAT_VERSION, PDF_COPY_MAP_VERSION, resolvePdfCopy, type ResolvedPdfCopy } from './pdfCopyConfig.js';
import { canReadPdf, readPdfPages } from './pdfCopyRead.js';
import { readZipSafe } from './extract/zipGuard.js';
import { copyNameFor, forgetPdfCopyView, pdfCopyJsonPath, pdfCopyPathFor, readPdfCopyFile, removeCopyFile, sweepCopies, writePdfCopyFile, writePrivateBytes, type PdfCopyEntry, type PdfCopyFile } from './pdfCopyStore.js';
import { mapPassagesToPages, type PageMapResult } from './pdfPageMap.js';
import { forgetIndex, indexPath, isUnderDir, listFiles, pdfCopyDir, readIndexFile, writeIndexFile, type FileEntry } from './store.js';

const sha = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 32);
const unlinkQuiet = (f: string): void => { try { fs.unlinkSync(f); } catch { /* not there */ } };
/** A failed conversion is tried again by every `index` / `refresh`, this many times in all (a converter failure is often transient: a profile lock, a killed batch, out of memory). */
export const MAX_ATTEMPTS = 3;
/** Is this failed entry left alone? It has used its attempts, or its reason is permanent. */
const settled = (e: PdfCopyEntry): boolean => e.status === 'failed' && (e.permanent === true || (e.attempts ?? 1) >= MAX_ATTEMPTS);
/** Why a Word file can certainly never be rendered, found without starting the converter; undefined when nothing is wrong with the package itself. */
export function wordFileProblem(bytes: Uint8Array): string | undefined {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return 'not a Word document: the file is not a zip package (a password-protected or legacy file saved under a .docx name?)';
  try { const e = readZipSafe(bytes); if (!e.has('word/document.xml')) return 'not a Word document: the package has no word/document.xml'; } catch (e) { return `corrupt Word file: the zip package cannot be read (${String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 80)})`; }
  return undefined;
}

export interface PdfCopyProgress { done: number; total: number; rel: string; status: 'ok' | 'failed' | 'unchanged'; ms: number; reason?: string }
export interface PdfCopyOptions { /** render every Word file again (and retry the failed ones) */ force?: boolean; env?: NodeJS.ProcessEnv; onProgress?: (p: PdfCopyProgress) => void }
export interface PdfCopyConverterState { state: 'present' | 'absent'; path?: string; version?: string; reason?: string; /** `unsupported` = this runtime cannot read a PDF (Node.js 22 or newer is needed): nothing was converted */ reading?: 'ok' | 'unsupported'; readingReason?: string }
export interface PdfCopySummary {
  corpus: string;
  /** Word files of the library (of the types the block names) */ words: number;
  /** of them with a PDF copy in place now */ rendered: number;
  /** rendered in this run */ converted: number;
  /** already rendered and current: nothing was run for them */ unchanged: number;
  /** of them whose conversion failed (the reason is in `pdfcopy.json`); a failed file is tried again by every run until it has failed 3 times */ failed: number;
  /** of the failed: the ones that used their 3 attempts, or whose Word file is certainly unreadable: left alone until the file changes or `index --force` */ gaveUp: number;
  /** without a copy because the converter is absent (or this runtime cannot read the copies) */ absent: number;
  /** without a copy yet because they are not extracted yet or were not reached (run `index` again) */ pending: number;
  /** passages of the rendered files: located with confidence / in all / with a guessed page */ mapped: number; passages: number; approx: number;
  /** soffice processes started for the conversions (one per chunk of at most 25 files; a chunk that failed is not counted again for its one-by-one retries) */ batches: number;
  converter: PdfCopyConverterState;
  /** the fonts the Word files name and whether each has a metric-compatible face here (only with a converter and at least one rendered or failed file) */ fonts?: FontReport;
  /** mistakes in the `pdfCopy` block */ problems?: string[];
  ms: number;
}

/** The key of the stamp a file's passages carry: the copy and the way its pages were applied. */
const stampOf = (e: PdfCopyEntry, pages: ResolvedPdfCopy['pages']): string => sha(`${e.key}|${pages}|${PDF_COPY_MAP_VERSION}`);
const keyOf = (fileSha: string, version: string | undefined, fonts: string): string => sha(`${fileSha}\0libreoffice\0${version ?? ''}\0${PDF_COPY_FORMAT_VERSION}\0${fonts}`);

/** The passages of a file as the extraction made them (Word pages only): re-chunked from its extracted-text copy when they carry a stamp. */
function plainChunks(f: string, fe: FileEntry): Chunk[] {
  if (!fe.pdfStamp) return fe.chunks;
  if (fe.mirror) { try { return chunkText(fe.mirror, fs.readFileSync(fe.mirror, 'utf8'), '.md', undefined, { src: f }); } catch { /* fall through */ } }
  return fe.chunks.map((c) => { if (!c.loc) return c; const { pageSource: _s, pageApprox: _a, kind: _k, ...loc } = c.loc; void _s; void _a; void _k; return { ...c, loc }; });
}
/** The passages with the page of the copy written into them. `prefer`: the copy's page wins; `fallback`: only a passage that has no page of its own takes the copy's. A passage with no page from the copy is left as it is. */
function stampChunks(base: Chunk[], r: PageMapResult, mode: ResolvedPdfCopy['pages']): Chunk[] {
  return base.map((c, i) => {
    const p = r.passages[i]; if (!c.loc || !p || p.page === undefined) return c;
    if (mode === 'fallback' && c.loc.page !== undefined) return { ...c, loc: { ...c.loc, pageSource: 'word' as const } };
    const { page: _p, pageEnd: _e, pageSource: _s, pageApprox: _a, kind: _k, ...rest } = c.loc; void _p; void _e; void _s; void _a; void _k;
    return { ...c, loc: { ...rest, page: p.page, ...(p.pageEnd !== undefined ? { pageEnd: p.pageEnd } : {}), pageSource: 'pdf-copy' as const, ...(p.approx ? { pageApprox: true as const } : {}), ...(p.kind ? { kind: p.kind } : {}) } };
  });
}

/** A library with no (or a removed) `pdfCopy` block: delete what an earlier configuration left, and the pages it gave the passages. Costs nothing when there is nothing to delete. */
function dropPdfCopies(corpus: CorpusConfig, store: string): void {
  const dir = pdfCopyDir(store, corpus.id); const jfile = pdfCopyJsonPath(store, corpus.id);
  if (!fs.existsSync(jfile) && !fs.existsSync(dir)) return;
  const ifile = indexPath(store, corpus.id); const idx = readIndexFile(ifile);
  if (idx) { let dirty = false; for (const [f, fe] of Object.entries(idx.files)) if (fe.pdfStamp) { const { pdfStamp: _s, ...rest } = fe; void _s; idx.files[f] = { ...rest, chunks: plainChunks(f, fe) }; dirty = true; } if (dirty) { writeIndexFile(ifile, corpus, idx.files); forgetIndex(store, corpus.id); } }
  unlinkQuiet(jfile);
  if (path.dirname(path.resolve(dir)) === path.resolve(path.dirname(indexPath(store, corpus.id)))) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } }   // only <store>/<id>/pdfcopy, never anything else
  forgetPdfCopyView(store, corpus.id);
}

/** The Word files of a library's index that this block covers. */
const wordFiles = (corpus: CorpusConfig, store: string, rc: ResolvedPdfCopy): string[] => { const dir = pdfCopyDir(store, corpus.id); return listFiles(corpus).filter((f) => rc.extensions.includes(path.extname(f).toLowerCase()) && !isUnderDir(dir, f)); };

export async function pdfCopyCorpus(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o: PdfCopyOptions = {}): Promise<PdfCopySummary | null> {
  const t0 = Date.now(); const env = o.env ?? process.env; const rc = resolvePdfCopy(cfg, corpus);
  if (!rc) { dropPdfCopies(corpus, store); return null; }
  const dir = pdfCopyDir(store, corpus.id); const jfile = pdfCopyJsonPath(store, corpus.id); const ifile = indexPath(store, corpus.id);
  const idx = readIndexFile(ifile); const files = wordFiles(corpus, store, rc); const prev = readPdfCopyFile(jfile, corpus.id);
  const cenv = converterEnv(env, rc.fontconfig);   // what the converter and the font check run in
  const problems = [...rc.problems, ...(rc.fontconfig && !fs.existsSync(rc.fontconfig) ? [`"fontconfig": ${path.basename(rc.fontconfig)} was not found (the converter gets FONTCONFIG_FILE all the same)`] : [])];
  const found = findSoffice(rc, cenv); const version = found.ok ? sofficeVersion(found.path, cenv) : undefined;
  const read = found.ok ? await canReadPdf() : { ok: true as const }; const can = found.ok && read.ok;
  const converter: PdfCopyConverterState = found.ok ? { state: 'present', path: found.path, ...(version ? { version } : {}), reading: read.ok ? 'ok' : 'unsupported', ...(read.ok ? {} : { readingReason: read.reason ?? 'the PDF reader is not available' }) } : { state: 'absent', reason: found.reason };
  const sum: PdfCopySummary = { corpus: corpus.id, words: files.length, rendered: 0, converted: 0, unchanged: 0, failed: 0, gaveUp: 0, absent: 0, pending: 0, mapped: 0, passages: 0, approx: 0, batches: 0, converter, ...(problems.length ? { problems: problems.slice(0, 10) } : {}), ms: 0 };
  if (!idx) { sum.ms = Date.now() - t0; return { ...sum, pending: files.length }; }   // nothing indexed yet: nothing to map
  const entries: Record<string, PdfCopyEntry> = {}; let indexDirty = false; let done = 0; const listed = new Set<string>();
  const drop = (rel: string): void => { const old = prev?.entries[rel]; if (old?.pdf) removeCopyFile(dir, path.join(dir, old.pdf)); };
  const readFonts = (f: string): string[] => { try { return fontNamesOfDocx(new Uint8Array(fs.readFileSync(f))); } catch { return []; } };

  // pass 1: what each extracted Word file needs. The key of a copy is the file, the converter and its version, and what the file's fonts resolve to here (installing the missing fonts renders the document again).
  interface Plan { rel: string; pdf: string; fe: FileEntry; fileSha: string; names: string[]; key: string; /** failed conversions of this file so far (with this key) */ tried: number; /** certain never to work: why */ permanent?: string; reuse?: PdfCopyEntry }
  const plans = new Map<string, Plan>(); const todo: string[] = [];
  for (const f of files) {
    const { rel, pdf } = copyNameFor(corpus, f); listed.add(rel); const fe = idx.files[f]; const old = prev?.entries[rel];
    let st: fs.Stats; try { st = fs.lstatSync(f); } catch { continue; }
    const current = !!fe && (fe.status === 'ok' || fe.status === 'partial') && !!fe.hash && fe.mtimeMs === st.mtimeMs && fe.size === st.size;
    if (!current) { if (old) entries[rel] = old; continue; }   // not extracted yet (or changed since): what it had stays until `index` has read it
    const fileSha = fe!.hash!; const stored = old && old.sha === fileSha ? old : undefined;
    let bytes: Uint8Array | undefined; const read1 = (): Uint8Array => (bytes ??= new Uint8Array(fs.readFileSync(f)));
    // the names stored under an older rule (every entry of the font table counted) are read again; a copy made under the converter and fonts it was made with stays valid (its key is the one those names gave), so it is only re-labelled, never rendered again for that
    const oldRule = !!stored && stored.fontsRule !== FONT_RULE_VERSION && can;
    const names = stored && !oldRule ? stored.fonts ?? (can ? readFonts(f) : []) : can ? readFonts(f) : stored?.fonts ?? []; const key = keyOf(fileSha, version, can ? fontSignature(names, cenv) : '');
    const known = stored && oldRule && stored.key === keyOf(fileSha, version, fontSignature(stored.fonts ?? [], cenv)) ? { ...stored, key, fonts: names, fontsRule: FONT_RULE_VERSION } : stored;
    // a failed file is tried again by every run until it has failed MAX_ATTEMPTS times (or is permanent); with `force` it starts again from none
    const reuse = known && !o.force && (known.status === 'ok' ? !!known.pdf && fs.existsSync(path.join(dir, known.pdf)) : settled(known) || !can) && (!can || known.key === key) ? known : undefined;
    const tried = known && known.status === 'failed' && known.key === key && !o.force ? known.attempts ?? 1 : 0;
    let permanent: string | undefined; if (!reuse && can) { try { permanent = wordFileProblem(read1()); } catch { permanent = undefined; } }
    plans.set(f, { rel, pdf, fe: fe!, fileSha, names, key, tried, ...(permanent ? { permanent } : {}), ...(reuse ? { reuse } : {}) }); if (!reuse && can && !permanent) todo.push(f);
  }
  // the converter runs over the files that need it, in ONE process per chunk of at most BATCH_MAX; a chunk that fails is tried file by file (pdfCopyConvert.ts convertMany)
  const results = new Map<string, ConvertResult>();
  const ensure = async (f: string): Promise<ConvertResult> => {
    if (!results.has(f)) { const chunk = todo.slice(todo.indexOf(f), todo.indexOf(f) + BATCH_MAX); sum.batches++; const rs = await convertMany(found.ok ? found.path : '', chunk, { timeoutSec: rc.timeoutSec, env: cenv }); chunk.forEach((x, j) => results.set(x, rs[j]!)); }
    return results.get(f)!;
  };

  for (const f of files) {
    const pl = plans.get(f); if (!pl) { done++; continue; }
    const { rel, pdf, fe, fileSha, names, key, tried: tries } = pl; const now = new Date().toISOString(); const copyAbs = pdfCopyPathFor(corpus, store, f);
    let entry: PdfCopyEntry | undefined; let pagesText: string[] | undefined; const t1 = Date.now();
    if (pl.reuse) { entry = pl.reuse; sum.unchanged++; o.onProgress?.({ done: ++done, total: files.length, rel, status: entry.status === 'ok' ? 'unchanged' : 'failed', ms: 0, ...(entry.reason ? { reason: entry.reason } : {}) }); }
    else if (pl.permanent) { drop(rel); entry = { sha: fileSha, key, status: 'failed', reason: pl.permanent, permanent: true, attempts: tries + 1, lastAttempt: now, mapped: 0, passages: fe.chunks.length, fonts: names, fontsRule: FONT_RULE_VERSION }; o.onProgress?.({ done: ++done, total: files.length, rel, status: 'failed', ms: 0, reason: pl.permanent }); }
    else if (!can) { drop(rel); done++; }   // no converter (or no PDF reader): no copy, and the passages keep the pages the Word file gave them
    else {
      const r = await ensure(f);
      let reason = r.reason; let read2: Awaited<ReturnType<typeof readPdfPages>> | undefined;
      if (r.ok && r.pdf) { try { read2 = await readPdfPages(r.pdf, { timeoutSec: Math.max(60, rc.timeoutSec) }); } catch (e) { reason = `the converter wrote a PDF that could not be read (${String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 100)})`; } }
      if (r.ok && r.pdf && read2) {
        writePrivateBytes(copyAbs, r.pdf);
        entry = { sha: fileSha, key, status: 'ok', pdf, pages: read2.total, mapped: 0, passages: 0, fonts: names, fontsRule: FONT_RULE_VERSION, ...(read2.truncated ? { reason: `only the first ${read2.pages.length} of ${read2.total} pages were read for the page map` } : {}) }; pagesText = read2.pages; sum.converted++;
      } else { drop(rel); entry = { sha: fileSha, key, status: 'failed', reason: reason ?? 'the conversion failed', attempts: tries + 1, lastAttempt: now, mapped: 0, passages: fe.chunks.length, fonts: names, fontsRule: FONT_RULE_VERSION }; }
      o.onProgress?.({ done: ++done, total: files.length, rel, status: entry.status === 'ok' ? 'ok' : 'failed', ms: r.ms || Date.now() - t1, ...(entry.status === 'failed' && entry.reason ? { reason: entry.reason } : {}) });
    }
    if (entry && entry.status === 'ok') {
      const want = stampOf(entry, rc.pages);
      if (pagesText || fe.pdfStamp !== want) {
        if (!pagesText) { try { pagesText = (await readPdfPages(new Uint8Array(fs.readFileSync(path.join(dir, entry.pdf!))), { timeoutSec: Math.max(60, rc.timeoutSec) })).pages; } catch (e) { entry = { sha: fileSha, key: entry.key, status: 'failed', reason: `the stored copy could not be read (${String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 100)}); it is made again by the next run`, attempts: tries + 1, lastAttempt: now, mapped: 0, passages: fe.chunks.length, fonts: names, fontsRule: FONT_RULE_VERSION }; drop(rel); } }
        if (entry.status === 'ok' && pagesText) {
          const base = plainChunks(f, fe); const r = mapPassagesToPages(pagesText, base.map((c) => c.text));
          idx.files[f] = { ...fe, chunks: stampChunks(base, r, rc.pages), pdfStamp: want }; indexDirty = true;
          const { approx: _o, ...kept } = entry; void _o; entry = { ...kept, mapped: r.mapped, passages: base.length, ...(r.approx ? { approx: r.approx } : {}) };
        }
      }
    }
    if (entry && entry.status !== 'ok' && fe.pdfStamp) { const { pdfStamp: _s, ...rest } = fe; void _s; idx.files[f] = { ...rest, chunks: plainChunks(f, fe) }; indexDirty = true; }   // a copy that is gone must not leave its pages in the passages
    if (entry) { entries[rel] = entry; if (entry.status === 'ok') { sum.rendered++; sum.mapped += entry.mapped; sum.passages += entry.passages; sum.approx += entry.approx ?? 0; } else { sum.failed++; if (settled(entry)) sum.gaveUp++; } }
    else if (fe.pdfStamp) { const { pdfStamp: _s, ...rest } = fe; void _s; idx.files[f] = { ...rest, chunks: plainChunks(f, fe) }; indexDirty = true; }
  }
  // a file the block no longer covers (its type was taken out) keeps no pages from a copy
  for (const [f, fe] of Object.entries(idx.files)) if (fe.pdfStamp && !files.includes(f)) { const { pdfStamp: _s, ...rest } = fe; void _s; idx.files[f] = { ...rest, chunks: plainChunks(f, fe) }; indexDirty = true; }
  // files that left the library (or no longer match the block's file types): their copies go
  for (const [rel, e] of Object.entries(prev?.entries ?? {})) if (!listed.has(rel) && e.pdf) removeCopyFile(dir, path.join(dir, e.pdf));
  { const left = Math.max(0, files.length - sum.rendered - sum.failed); if (can) sum.pending = left; else sum.absent = left; }
  if (found.ok) { const fr = fontReport(Object.values(entries).flatMap((e) => (e.fonts ? [e.fonts] : [])), cenv); if (fr) sum.fonts = fr; }
  if (indexDirty) { writeIndexFile(ifile, corpus, idx.files); forgetIndex(store, corpus.id); }
  if (Object.keys(entries).length || prev) {
    const sv = found.ok ? version : prev?.sofficeVersion;
    const file: PdfCopyFile = { version: 1, corpus: corpus.id, builtAt: Date.now(), converter: 'libreoffice', ...(sv ? { sofficeVersion: sv } : {}), pages: rc.pages, entries };
    writePdfCopyFile(jfile, file); forgetPdfCopyView(store, corpus.id);
    sweepCopies(dir, new Set(Object.values(entries).flatMap((e) => (e.pdf ? [e.pdf] : []))));
  }
  sum.ms = Date.now() - t0; return sum;
}

/** The line `index` and `refresh` print. */
export function formatPdfCopySummary(s: PdfCopySummary): string {
  const head = `${s.corpus}: pdf copies: ${s.rendered} of ${s.words} Word files rendered (${s.converted} made now, ${s.unchanged} unchanged, ${s.failed} failed${s.gaveUp ? ` (${s.gaveUp} gave up after ${MAX_ATTEMPTS} attempts or cannot be read)` : ''}, ${s.absent} absent converter)`;
  const tail = s.rendered ? `; ${s.mapped} of ${s.passages} passages located${s.approx ? `, ${s.approx} with an approximate page` : ''}` : '';
  const fontLines = formatFontReportLines(s.fonts, { quiet: true });
  const why = s.converter.state === 'absent' ? `\n  ${s.converter.reason ?? 'soffice not found'}: pdf copies are off for this library` : s.converter.reading === 'unsupported' ? `\n  this runtime cannot read PDF files (${s.converter.readingReason ?? 'Node.js 22 or newer is needed'}): nothing was converted` : '';
  return head + tail + (s.pending ? `; ${s.pending} not rendered yet (run nexus-librarian index ${s.corpus} again)` : '') + why + fontLines.map((l) => `\n  ${l}`).join('') + (s.problems?.length ? `\n${s.problems.map((p) => `  pdfCopy: ${p}`).join('\n')}` : '');
}

// ---- what doctor and status say (nothing is converted, nothing is opened) ------------------------------------------------------------------------------------------------------------------------

export interface PdfCopyReport {
  /** the converter: where it is, its version (only when `probe` ran `--version`) or why it is absent */ converter: PdfCopyConverterState;
  /** Word files in the library's index of the types the block names */ words: number; rendered: number; failed: number;
  /** of the failed: the ones that failed MAX_ATTEMPTS (3) times and are left alone until the file changes or `index --force` */ gaveUp: number;
  /** of the failed: the ones whose Word file is certainly unreadable (never tried again) */ unreadable: number;
  /** without a copy because the converter is absent */ absent: number;
  /** without a copy yet, with a converter present: `index` has not reached them */ pending: number;
  /** `prefer` or `fallback` */ pages: 'prefer' | 'fallback';
  /** the fontconfig file the converter and the font check use (the `fontconfig` setting) */ fontconfig?: string;
  /** the fonts the Word files name and whether each has a metric-compatible face here (doctor only: it runs `fc-match`) */ fonts?: FontReport;
  problems?: string[];
}
/** The state of a library's PDF copies from the stored index and `pdfcopy.json`; undefined when no `pdfCopy` block applies. With `probe` the converter is asked `--version` (a short time limit); without it only its place is looked up. */
export function pdfCopyReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, env: NodeJS.ProcessEnv = process.env, probe = false): PdfCopyReport | undefined {
  const rc = resolvePdfCopy(cfg, corpus); if (!rc) return undefined;
  const idx = readIndexFile(indexPath(store, corpus.id)); const dir = pdfCopyDir(store, corpus.id);
  const words = Object.keys(idx?.files ?? {}).filter((f) => rc.extensions.includes(path.extname(f).toLowerCase()) && !isUnderDir(dir, f));
  const have = readPdfCopyFile(pdfCopyJsonPath(store, corpus.id), corpus.id);
  let rendered = 0, failed = 0, gaveUp = 0, unreadable = 0; for (const f of words) { const e = have?.entries[copyNameFor(corpus, f).rel]; if (!e) continue; if (e.status === 'failed') { failed++; if (e.permanent) unreadable++; else if ((e.attempts ?? 1) >= MAX_ATTEMPTS) gaveUp++; } else if (e.pdf && fs.existsSync(path.join(dir, e.pdf))) rendered++; }
  const cenv = converterEnv(env, rc.fontconfig); const found = findSoffice(rc, cenv); const version = found.ok && probe ? sofficeVersion(found.path, cenv) : undefined;
  const fonts = probe && found.ok ? fontReport(Object.values(have?.entries ?? {}).flatMap((e) => (e.fonts ? [e.fonts] : [])), cenv) : undefined;
  const converter: PdfCopyConverterState = found.ok ? { state: 'present', path: found.path, ...(version ? { version } : {}) } : { state: 'absent', reason: found.reason };
  const left = Math.max(0, words.length - rendered - failed);
  return { converter, words: words.length, rendered, failed, gaveUp, unreadable, absent: found.ok ? 0 : left, pending: found.ok ? left : 0, pages: rc.pages, ...(rc.fontconfig ? { fontconfig: rc.fontconfig } : {}), ...(fonts ? { fonts } : {}), ...(rc.problems.length ? { problems: rc.problems.slice(0, 10) } : {}) };
}
/** The lines of a library for `doctor` and `status`: the count line the field asked for, the converter, and a mistake in the block. */
export function formatPdfCopyReport(id: string, r: PdfCopyReport, o: { converter?: boolean } = {}): string[] {
  const why = [...(r.gaveUp ? [`${r.gaveUp} gave up after ${MAX_ATTEMPTS} attempts`] : []), ...(r.unreadable ? [`${r.unreadable} not retried: the Word file cannot be read`] : [])];
  const lines = [`pdf copies: ${r.rendered} of ${r.words} Word files rendered (${r.failed} failed${why.length ? ` (${why.join(', ')})` : ''}, ${r.absent} absent converter)${r.pending ? `; ${r.pending} not rendered yet: run nexus-librarian index ${id}` : ''}`];
  if (o.converter !== false) lines.push(r.converter.state === 'present' ? `soffice: ${r.converter.path}${r.converter.version ? ` (${r.converter.version})` : ''}` : `soffice not found: pdf copies are off for this library (${r.converter.reason ?? 'not installed'})`);
  lines.push(...formatFontReportLines(r.fonts));
  for (const p of r.problems ?? []) lines.push(`pdfCopy: ${p}`);
  return lines;
}
