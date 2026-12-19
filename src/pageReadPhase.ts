// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The page-reading step of `nexus-librarian index` and `refresh` (and of the programmatic `refresh()`): it runs AFTER the extraction, the index build and the PDF-copy step, for a library with an enabled `vision` block (README: "Reading scanned pages (optional)").
 *
 *  For each PDF whose extraction found pages with NO text layer at all (a scan), it draws each such page to a PNG with `pdftoppm`, sends it to the one OpenAI-compatible endpoint the block names, and takes the text back. The text is written into the file's
 *  extracted text (`<store>/<library>/mirror/<path>.md`) under the page marker `<!-- p:N ocr -->`, so the passages of that page carry `loc.ocr`, `loc.readBy` (the model) and the citation says `(OCR)`; the file's passages in the index are made again from it.
 *  Every page tried is kept in the store (pageReadStore.ts) by the file's hash, the page, the model, the prompt and the resolution: a page already read is never sent again, a changed file reads only its own pages again, a failed page is tried again by the next
 *  runs (3 attempts in all), and a stopped run loses nothing. Limits: `maxPages` per file, `maxPagesPerRun` per run (the rest wait, and are counted). A failure is per page and never stops the run, except that three failures in a row, or a refused key, stop it.
 *  OFF unless `vision.enabled` is true: with the block off or absent nothing is read, nothing is sent, and any text this step once put into the index is taken out again (the stored pages stay on disk, so switching it on again costs no page).
 *  A search never does any of this. The privacy rules live in pageReadConfig.ts: a refused or invalid block sends nothing. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chunkText, type Chunk } from './chunk.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import { mirrorPathFor } from './extractPhase.js';
import { resolveExtractConfig } from './extractFormats.js';
import { normalize } from './extract/normalize.js';
import { askPage, isConnectionLevel, PageReadError, probeEndpoint, type ProbeResult } from './pageReadClient.js';
import { pageKeyOf, resolveVision, type VisionSettings } from './pageReadConfig.js';
import { findPdftoppm, NO_RASTERISER, pdfNoTextPages, pdftoppmVersion, renderPage, RenderError } from './pageReadRender.js';
import { failedPagesOf, pageReadDir, PAGE_MAX_ATTEMPTS, readPageFile, readPagesOf, sweepPageFiles, writePageFile, type PageEntry, type PageFile } from './pageReadStore.js';
import { forgetIndex, indexPath, readIndexFile, writeIndexFile, type FileEntry } from './store.js';

const sha16 = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);
const MAX_PAGE_CHARS = 60_000;
const STOP_AFTER_FAILURES = 3;
/** What the run says when the reader did not answer at all (a connection-level failure): no page is counted as an attempt. */
export const NO_REPLY = 'the reader did not answer; no page was counted as an attempt';

// ---- the text of a read page, and where it goes in the extracted text -------------------------------------------------------------------------------------------------------------------------------

/** What a model returned for one page, made safe to store: line ends unified, control characters out, an enclosing code fence taken off, trimmed, cut at 60 000 characters. */
export function cleanPageText(raw: string): string {
  // eslint-disable-next-line no-control-regex
  let t = raw.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  const fence = /^```[A-Za-z0-9_-]*\n([\s\S]*?)\n?```$/.exec(t); if (fence) t = fence[1]!.trim();
  return t.length > MAX_PAGE_CHARS ? t.slice(0, MAX_PAGE_CHARS) : t;
}
/** The lines one read page adds to the extracted text: its marker `<!-- p:N ocr -->`, the text (through the package's own normaliser: a line that looks like a heading or a marker is escaped), and a blank line. Empty when the page holds no text. */
export function ocrSection(page: number, text: string): string[] {
  const paras = text.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean); if (!paras.length) return [];
  const md = normalize({ blocks: paras.map((t) => ({ kind: 'para' as const, text: t, anchor: { page, ocr: true } })) });
  return md ? [...md.replace(/\n$/, '').split('\n'), ''] : [];
}
const P_MARK = /^<!-- p:(\d+|-)(?: ocr)? -->$/;
/** The extracted text of a PDF with the read pages put in, each before the first page marker of a later page (at the end when there is none; before the truncation marker when the text was cut). `plain` must hold no read page (see stripOcrPages). */
export function mergeOcrPages(plain: string, pages: ReadonlyArray<{ page: number; text: string }>): string {
  let lines = plain.trim() === '' ? [] : plain.replace(/\n+$/, '').split('\n');
  for (const { page, text } of [...pages].sort((a, b) => a.page - b.page)) {
    const sec = ocrSection(page, text); if (!sec.length) continue;
    let at = lines.findIndex((l) => { const m = P_MARK.exec(l); return !!m && m[1] !== '-' && Number(m[1]) > page; });
    if (at < 0) at = lines.findIndex((l) => /^<!-- truncated:/.test(l));
    if (at >= 0) lines.splice(at, 0, ...sec);
    else { if (lines.length && lines[lines.length - 1] !== '') lines.push(''); lines = lines.concat(sec.slice(0, -1)); }
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}
/** The inverse of mergeOcrPages: the extracted text without the read pages (a read page runs from its marker to the next page marker, the truncation marker or the end). */
export function stripOcrPages(md: string): string {
  const out: string[] = []; let skipping = false;
  for (const l of md.split('\n')) {
    if (/^<!-- p:\d+ ocr -->$/.test(l)) { skipping = true; continue; }
    if (skipping && (/^<!-- p:/.test(l) || /^<!-- truncated:/.test(l))) skipping = false;
    if (!skipping) out.push(l);
  }
  const t = out.join('\n'); return t.trim() === '' ? '' : t;
}

// ---- the summaries -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface PageReadProgress { done: number; total: number; rel: string; page: number; status: 'read' | 'failed'; ms: number; reason?: string }
export interface PageReadOptions { /** the time limit of the one status check made after a no-byte timeout (default 5000 ms) */ probeTimeoutMs?: number; env?: NodeJS.ProcessEnv; /** try the pages that gave up after 3 attempts again */ force?: boolean; fetchFn?: typeof fetch; onProgress?: (p: PageReadProgress) => void }
export interface PageReadSummary {
  corpus: string;
  /** `on` = the step ran; `refused` = the privacy rules refused the endpoint; `invalid` = the block has mistakes; in both of those nothing was sent */ state: 'on' | 'refused' | 'invalid';
  host?: string; model?: string; /** the host is this machine or a private network */ private?: boolean;
  /** why `refused` / `invalid`, or why the run could not go on (no rasteriser) */ reason?: string; problems?: string[];
  /** PDF files with pages that have no text layer */ files: number;
  /** pages with no text layer in them */ pagesNoText: number;
  /** pages sent to the endpoint in this run (requests made) */ sent: number;
  /** of those, the ones the reader ACCEPTED (it answered, with a text or an error): 0 with `sent` above 0 means the reader did not answer at all, and no page was counted as an attempt */ accepted: number;
  /** of those, answered */ read: number;
  /** pages already read earlier: not sent again */ cached: number;
  /** of the sent pages, failed now (tried again by the next run, up to 3 attempts in all) */ failed: number;
  /** pages that failed 3 times and are left alone (until the file changes, `--force`, or another model or prompt) */ gaveUp: number;
  /** pages left unread because their file has more than `maxPages` pages without a text layer */ skipped: number;
  /** pages that wait for the next run: beyond `maxPagesPerRun`, or the run stopped */ deferred: number;
  /** of the pages read, those the reader found nothing on (blank pages) */ blank: number;
  /** of the pages read now, those with `[?]` marks (words the reader could not make out) */ unsure: number;
  /** files whose page could not be looked at (unreadable PDF, or changed since it was extracted) */ unreadable: number;
  rasteriser: 'present' | 'absent';
  /** why the run stopped early */ stopped?: string;
  seconds: number;
}
const zero = (corpus: string, state: PageReadSummary['state']): PageReadSummary => ({ corpus, state, files: 0, pagesNoText: 0, sent: 0, accepted: 0, read: 0, cached: 0, failed: 0, gaveUp: 0, skipped: 0, deferred: 0, blank: 0, unsure: 0, unreadable: 0, rasteriser: 'present', seconds: 0 });

interface FilePlan { f: string; rel: string; fe: FileEntry; pf: PageFile; eligible: number[]; cached: number[]; gaveUp: number[]; send: number[]; over: number }
const isPdf = (f: string): boolean => path.extname(f).toLowerCase() === '.pdf';
const relOf = (corpus: CorpusConfig, f: string): string => { for (const r of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) { const x = path.relative(r, f); if (x && !x.startsWith('..') && !path.isAbsolute(x)) return x; } return path.basename(f); };

/** What each PDF with pages that have no text layer needs. `write` keeps the list of such pages in the store (a count never writes). */
async function planFiles(corpus: CorpusConfig, idx: NonNullable<ReturnType<typeof readIndexFile>>, vs: VisionSettings, dir: string, o: { write: boolean; force: boolean; unreadable: { n: number } }): Promise<FilePlan[]> {
  const key = pageKeyOf(vs); const maxPages = resolveExtractConfig(corpus).maxPages; const plans: FilePlan[] = [];
  for (const [f, fe] of Object.entries(idx.files).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (!isPdf(f) || !fe.hash || !fe.pages || fe.pages.noText <= 0 || !['ok', 'partial', 'empty'].includes(fe.status ?? '')) continue;
    let st: fs.Stats; try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs !== fe.mtimeMs || st.size !== fe.size) continue;   // changed since it was extracted: `index` reads it first
    let pf = readPageFile(dir, fe.hash);
    if (!pf || !pf.noText.length) {
      let found: { total: number; noText: number[] };
      try { found = await pdfNoTextPages(new Uint8Array(fs.readFileSync(f)), { maxPages }); } catch { o.unreadable.n++; continue; }
      pf = { version: 1, hash: fe.hash, total: found.total, noText: found.noText, pages: pf?.pages ?? {} };
      if (o.write && found.noText.length) writePageFile(dir, pf);
    }
    if (!pf.noText.length) continue;
    const eligible = pf.noText.slice(0, vs.maxPages); const read = readPagesOf(pf, key); const failed = failedPagesOf(pf, key);
    const cached: number[] = []; const gaveUp: number[] = []; const send: number[] = [];
    for (const p of eligible) { if (read.has(p)) cached.push(p); else if (!o.force && (failed.get(p)?.attempts ?? 0) >= PAGE_MAX_ATTEMPTS) gaveUp.push(p); else send.push(p); }
    plans.push({ f, rel: relOf(corpus, f), fe, pf, eligible, cached, gaveUp, send, over: pf.noText.length - eligible.length });
  }
  return plans;
}

/** A library whose block is off or absent: the text an earlier run put into its PDFs is taken out again (the stored pages stay). */
function restorePlain(corpus: CorpusConfig, store: string): void {
  const dir = pageReadDir(store, corpus.id); if (!fs.existsSync(dir)) return;
  const ifile = indexPath(store, corpus.id); const idx = readIndexFile(ifile); if (!idx) return; let dirty = false;
  for (const [f, fe] of Object.entries(idx.files)) if (fe.pageRead) { idx.files[f] = withoutRead(corpus, store, f, fe); dirty = true; }
  if (dirty) { writeIndexFile(ifile, corpus, idx.files); forgetIndex(store, corpus.id); }
}
function writePrivate(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, data, { mode: 0o600 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}
const readMirror = (fe: FileEntry): string => { if (!fe.mirror) return ''; try { return fs.readFileSync(fe.mirror, 'utf8'); } catch { return ''; } };
/** The entry as the extraction made it: the read pages out of the text, its passages made again, its status and reason as they were. */
function withoutRead(corpus: CorpusConfig, store: string, f: string, fe: FileEntry): FileEntry {
  const { pageRead, mirror, reason: _r, status: _s, ...rest } = fe; void _r; void _s; const plain = stripOcrPages(readMirror(fe)); const was = pageRead?.plain;
  const status = was?.status ?? fe.status; const base: FileEntry = { ...rest, ...(status ? { status } : {}), ...(was?.reason ? { reason: was.reason } : {}) };
  if (!plain.trim()) {   // nothing but read pages was in the text: the extraction had made none
    if (mirror) { const rel = path.relative(path.join(path.dirname(indexPath(store, corpus.id)), 'mirror'), mirror); if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) { try { fs.unlinkSync(mirror); } catch { /* already gone */ } } }
    return { ...base, chunks: [] };
  }
  const target = mirror ?? mirrorPathFor(corpus, store, f); writePrivate(target, plain);
  return { ...base, mirror: target, chunks: chunkText(target, plain, '.md', undefined, { src: f }) };
}
/** The entry with the read pages in its text and its passages made again from it. */
function withRead(corpus: CorpusConfig, store: string, f: string, fe: FileEntry, pages: Array<{ page: number; text: string }>, covered: number, noText: number, vs: VisionSettings, stamp: string): FileEntry {
  const plain = stripOcrPages(readMirror(fe)); const was = fe.pageRead?.plain ?? { status: fe.status ?? 'ok', ...(fe.reason ? { reason: fe.reason } : {}) };
  const { reason: _r, status: _s, mirror: oldMirror, ...rest } = fe; void _r; void _s;
  const mark = { stamp, model: vs.model, done: covered, pages: pages.map((p) => p.page).sort((a, b) => a - b), plain: was };
  const merged = mergeOcrPages(plain, pages);
  if (!merged.trim()) return { ...rest, ...(oldMirror ? { mirror: oldMirror } : {}), chunks: [], status: was.status, ...(was.reason ? { reason: was.reason } : {}), pageRead: mark };   // every page read was blank
  const target = oldMirror ?? mirrorPathFor(corpus, store, f); writePrivate(target, merged);
  const chunks: Chunk[] = chunkText(target, merged, '.md', undefined, { src: f }).map((c) => (c.loc?.ocr ? { ...c, loc: { ...c.loc, readBy: vs.model } } : c));
  const unread = Math.max(0, noText - covered); const keepsPartial = (fe.pages?.cut ?? 0) > 0 || fe.textTruncated === true;
  const status = unread > 0 || keepsPartial ? 'partial' : 'ok';
  const reason = unread > 0 ? `${unread} of ${noText} pages without a text layer were not read` : keepsPartial ? was.reason : undefined;
  return { ...rest, chunks, mirror: target, status, ...(reason ? { reason } : {}), pageRead: mark };
}

// ---- the step ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export async function pageReadCorpus(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o: PageReadOptions = {}): Promise<PageReadSummary | null> {
  const t0 = Date.now(); const env = o.env ?? process.env; const rv = resolveVision(cfg, corpus);
  if (rv.kind === 'none' || rv.kind === 'off') { restorePlain(corpus, store); return null; }
  if (rv.kind === 'refused') return { ...zero(corpus.id, 'refused'), reason: rv.reason, host: rv.host, private: rv.private, ...(rv.model ? { model: rv.model } : {}) };
  if (rv.kind === 'invalid') return { ...zero(corpus.id, 'invalid'), reason: rv.reason, problems: rv.problems };
  const vs = rv.s; const key = pageKeyOf(vs); const dir = pageReadDir(store, corpus.id); const ifile = indexPath(store, corpus.id);
  const sum: PageReadSummary = { ...zero(corpus.id, 'on'), host: vs.host, model: vs.model, private: vs.private };
  const idx = readIndexFile(ifile); if (!idx) { sum.seconds = Math.round((Date.now() - t0) / 100) / 10; return sum; }
  const bin = findPdftoppm(env); sum.rasteriser = bin.ok ? 'present' : 'absent';
  const unreadable = { n: 0 }; const plans = await planFiles(corpus, idx, vs, dir, { write: true, force: o.force === true, unreadable });
  sum.unreadable = unreadable.n; sum.files = plans.length;
  for (const p of plans) { sum.pagesNoText += p.pf.noText.length; sum.cached += p.cached.length; sum.gaveUp += p.gaveUp.length; sum.skipped += p.over; }

  // the pages to send: in file order, up to maxPagesPerRun; with no rasteriser none (the pages already read are still put into the index below)
  interface Job { plan: FilePlan; page: number }
  let queue: Job[] = []; for (const p of plans) for (const page of p.send) queue.push({ plan: p, page });
  if (queue.length > vs.maxPagesPerRun) { sum.deferred += queue.length - vs.maxPagesPerRun; queue = queue.slice(0, vs.maxPagesPerRun); }
  if (queue.length && !bin.ok) { sum.reason = bin.reason; sum.deferred += queue.length; queue = []; }
  const total = queue.length; let next = 0; let consecutive = 0; let stop: string | undefined; let done = 0;
  const attemptOf = (pf: PageFile, page: number): number => { const e = pf.pages[String(page)]; return e && e.key === key && e.status === 'failed' ? e.attempts ?? 1 : 0; };
  const run = async (j: Job): Promise<void> => {
    const { plan, page } = j; const t1 = Date.now(); let entry: PageEntry;
    try {
      const png = await renderPage(bin.ok ? bin.path : '', plan.f, page, vs.dpi, { env, timeoutSec: Math.max(60, vs.timeoutSec), maxPixels: vs.maxPixels });
      sum.sent++;
      let raw: string;
      try { raw = await askPage(vs, png, { env, ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}) }); sum.accepted++; }
      catch (e) { if (!isConnectionLevel(e)) sum.accepted++; throw e; }
      const text = cleanPageText(raw);
      const unsure = (text.match(/\[\?\]/g) ?? []).length;
      entry = { key, status: 'read', text, at: new Date().toISOString(), ms: Date.now() - t1, ...(unsure ? { unsure } : {}) };
      sum.read++; if (!text) sum.blank++; if (unsure) sum.unsure++; consecutive = 0;
    } catch (e) {
      // the reader did not answer at all (refused, unknown host, no reply byte in time): the page is NOT counted as an attempt and stays waiting; the run stops after this first failure.
      // EXCEPT a no-byte TIMEOUT: a reader that is still working sends no byte until the whole page is done, so a slow page looks like a dead reader. One status check tells them apart: when ANY HTTP reply
      // arrives the reader is there and the page simply needs longer, so it counts as an attempt (and the run goes on to the next page).
      let slow = false;
      if (isConnectionLevel(e) && (e as PageReadError).timedOut) { const pr = await probeEndpoint(vs, { env, ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), timeoutMs: o.probeTimeoutMs ?? 5000 }); slow = pr.answered; }
      if (isConnectionLevel(e) && !slow) { stop ??= NO_REPLY; sum.deferred++; o.onProgress?.({ done: ++done, total, rel: plan.rel, page, status: 'failed', ms: Date.now() - t1, reason: (e as Error).message }); return; }
      if (slow) { sum.accepted++; }
      const reason = slow ? `no answer within ${vs.timeoutSec} s while the reader is running: the page needs longer than "timeoutSec" (raise it)` : e instanceof PageReadError || e instanceof RenderError ? e.message : `could not be read (${String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 80)})`;
      entry = { key, status: 'failed', reason, attempts: attemptOf(plan.pf, page) + 1, at: new Date().toISOString(), ms: Date.now() - t1 };
      sum.failed++; consecutive++;
      if (e instanceof PageReadError && e.kind === 'auth') stop = reason;
      else if (consecutive >= STOP_AFTER_FAILURES) stop = `stopped after ${STOP_AFTER_FAILURES} failures in a row (the last: ${reason})`;
    }
    plan.pf.pages[String(page)] = entry; try { writePageFile(dir, plan.pf); } catch { /* the page is kept in memory for the index below */ }
    o.onProgress?.({ done: ++done, total, rel: plan.rel, page, status: entry.status, ms: entry.ms ?? 0, ...(entry.reason ? { reason: entry.reason } : {}) });
  };
  if (queue.length) {
    await run(queue[next++]!);   // the first page alone: an endpoint that is not working costs one request, not a burst
    const worker = async (): Promise<void> => { for (;;) { if (stop) return; const j = queue[next++]; if (!j) return; await run(j); } };
    await Promise.all(Array.from({ length: vs.concurrency }, worker));
    if (stop) { sum.stopped = stop; sum.deferred += Math.max(0, queue.length - next); }
  }

  // the index: every file with read pages gets them in its text (or loses them when none is left)
  let dirty = false;
  for (const p of plans) {
    const read = readPagesOf(p.pf, key); const use = p.eligible.filter((n) => read.has(n)); const pages = use.map((n) => ({ page: n, text: read.get(n)!.text ?? '' })).filter((x) => x.text.trim());
    const stamp = sha16(`${key}|${use.join(',')}|${pages.map((x) => `${x.page}:${sha16(x.text)}`).join(',')}`);
    const cur = idx.files[p.f]!;
    if (!use.length) { if (cur.pageRead) { idx.files[p.f] = withoutRead(corpus, store, p.f, cur); dirty = true; } continue; }
    if (cur.pageRead?.stamp === stamp && (!pages.length || (cur.mirror && fs.existsSync(cur.mirror)))) continue;
    idx.files[p.f] = withRead(corpus, store, p.f, cur, pages, use.length, p.pf.noText.length, vs, stamp); dirty = true;
  }
  if (dirty) { writeIndexFile(ifile, corpus, idx.files); forgetIndex(store, corpus.id); }
  sweepPageFiles(dir, new Set(Object.values(idx.files).flatMap((fe) => (fe.hash && fe.pages && fe.pages.noText > 0 ? [fe.hash] : []))));
  sum.seconds = Math.round((Date.now() - t0) / 100) / 10; return sum;
}

/** The line(s) `index` and `refresh` print. */
export function formatPageReadSummary(s: PageReadSummary): string {
  if (s.state === 'refused') return `${s.corpus}: page reading REFUSED: ${s.reason}. Nothing was sent.`;
  if (s.state === 'invalid') return `${s.corpus}: page reading: the vision settings are invalid (${s.reason}). Nothing was sent.`;
  if (!s.files) return `${s.corpus}: page reading: no PDF with pages that have no text layer`;
  const bits = [`${s.read} read now`, `${s.cached} already read`, ...(s.failed ? [`${s.failed} failed`] : []), ...(s.gaveUp ? [`${s.gaveUp} gave up after ${PAGE_MAX_ATTEMPTS} attempts`] : []), ...(s.skipped ? [`${s.skipped} over the page limit`] : []), ...(s.deferred ? [`${s.deferred} wait for the next run`] : [])];
  const head = `${s.corpus}: page reading: ${s.pagesNoText} pages without a text layer in ${s.files} ${s.files === 1 ? 'file' : 'files'}: ${bits.join(', ')} (${s.sent > 0 && s.accepted === 0 ? `${s.sent} ${s.sent === 1 ? 'request' : 'requests'} to ${s.host}${s.private ? '' : ' (a PUBLIC host)'} got no answer` : `${s.sent} sent to ${s.host}${s.private ? '' : ' (a PUBLIC host)'}`}, ${s.seconds} s)`;
  const tail = [...(s.read - s.blank > 0 ? [`  read by a model (${s.model}): about 5 percent of words can be wrong${s.unsure ? `; ${s.unsure} pages have [?] marks` : ''}; check the pages cited (OCR)`] : []), ...(s.reason ? [`  ${s.reason}`] : []), ...(s.stopped ? [`  ${s.stopped}`] : []), ...(s.unreadable ? [`  ${s.unreadable} file(s) could not be looked at (unreadable PDF)`] : [])];
  return [head, ...tail].join('\n');
}

// ---- counting (nothing is sent, nothing is written) -------------------------------------------------------------------------------------------------------------------------------------------------

export interface PageReadPlan {
  corpus: string; state: 'none' | 'off' | 'refused' | 'invalid' | 'on'; reason?: string; host?: string; model?: string; private?: boolean;
  files: number; pagesNoText: number; /** already read: not sent again */ cached: number; gaveUp: number; /** over `maxPages` of their file */ skipped: number;
  /** pages a run would send (at most `maxPagesPerRun`) */ wouldSend: number; /** pages beyond `maxPagesPerRun`: they wait for the next run */ deferred: number;
  maxPages?: number; maxPagesPerRun?: number; rasteriser?: 'present' | 'absent'; unreadable: number;
  /** false = the library has no stored index yet: the pages are found when its PDFs are extracted (`index`) */ indexed?: false;
}
/** How many pages `index` would send now. Opens the PDFs that have pages without a text layer (to find which pages), writes nothing, sends nothing. */
export async function pageReadPlan(corpus: CorpusConfig, cfg: LibrarianConfig, store: string, o: { env?: NodeJS.ProcessEnv; force?: boolean } = {}): Promise<PageReadPlan> {
  const rv = resolveVision(cfg, corpus); const base = { corpus: corpus.id, files: 0, pagesNoText: 0, cached: 0, gaveUp: 0, skipped: 0, wouldSend: 0, deferred: 0, unreadable: 0 };
  if (rv.kind === 'none') return { ...base, state: 'none' };
  if (rv.kind === 'off') return { ...base, state: 'off', reason: rv.reason };
  if (rv.kind === 'invalid') return { ...base, state: 'invalid', reason: rv.reason };
  if (rv.kind === 'refused') return { ...base, state: 'refused', reason: rv.reason, host: rv.host, private: rv.private };
  const vs = rv.s; const idx = readIndexFile(indexPath(store, corpus.id)); const bin = findPdftoppm(o.env ?? process.env);
  const out: PageReadPlan = { ...base, state: 'on', host: vs.host, model: vs.model, private: vs.private, maxPages: vs.maxPages, maxPagesPerRun: vs.maxPagesPerRun, rasteriser: bin.ok ? 'present' : 'absent' };
  if (!idx) return { ...out, indexed: false };
  const unreadable = { n: 0 }; const plans = await planFiles(corpus, idx, vs, pageReadDir(store, corpus.id), { write: false, force: o.force === true, unreadable });
  let send = 0; for (const p of plans) { out.pagesNoText += p.pf.noText.length; out.cached += p.cached.length; out.gaveUp += p.gaveUp.length; out.skipped += p.over; send += p.send.length; }
  out.files = plans.length; out.unreadable = unreadable.n; out.wouldSend = Math.min(send, vs.maxPagesPerRun); out.deferred = Math.max(0, send - vs.maxPagesPerRun);
  return out;
}
export function formatPageReadPlan(p: PageReadPlan): string {
  if (p.state === 'none') return `${p.corpus}: page reading is not configured for this library (no "vision" block): 0 pages would be sent`;
  if (p.state === 'off') return `${p.corpus}: page reading is off (${p.reason}): 0 pages would be sent`;
  if (p.state === 'invalid') return `${p.corpus}: page reading: the vision settings are invalid (${p.reason}): 0 pages would be sent`;
  if (p.state === 'refused') return `${p.corpus}: page reading REFUSED: ${p.reason}: 0 pages would be sent`;
  if (p.indexed === false) return `${p.corpus}: not indexed yet: run nexus-librarian index ${p.corpus} (the pages without a text layer are found when its PDF files are extracted). Nothing was sent.`;
  const why = [...(p.cached ? [`${p.cached} already read`] : []), ...(p.gaveUp ? [`${p.gaveUp} gave up after ${PAGE_MAX_ATTEMPTS} attempts`] : []), ...(p.skipped ? [`${p.skipped} over the limit of ${p.maxPages} per file`] : []), ...(p.deferred ? [`${p.deferred} wait for the next run (at most ${p.maxPagesPerRun} per run)`] : [])];
  return `${p.corpus}: ${p.wouldSend} pages would be sent to ${p.host}${p.private ? '' : ' (a PUBLIC host)'} (model ${p.model}); ${p.pagesNoText} pages without a text layer in ${p.files} ${p.files === 1 ? 'file' : 'files'}${why.length ? `: ${why.join(', ')}` : ''}. Nothing was sent.${p.rasteriser === 'absent' ? ` ${NO_RASTERISER}.` : ''}${p.unreadable ? ` ${p.unreadable} file(s) could not be looked at.` : ''}`;
}

// ---- what doctor and status say (nothing is read or sent; doctor asks the endpoint's model list) -------------------------------------------------------------------------------------------------

export interface VisionReport {
  /** `off` = a block with `enabled` false (or "vision": false); `configured` = on (status does not ask the endpoint); `ready` / `unreachable` = doctor asked `<endpoint>/models`; `refused` = the privacy rules refuse the endpoint; `invalid` = mistakes in the block */
  state: 'off' | 'configured' | 'ready' | 'unreachable' | 'refused' | 'invalid';
  host?: string; /** the host is this machine or a private network */ private?: boolean; model?: string; sensitive?: boolean;
  reason?: string; problems?: string[];
  /** doctor only, state `ready` / `unreachable` */ probe?: { ok: boolean; ms: number; message?: string };
  /** only when the step is on */ rasteriser?: { state: 'present' | 'absent'; path?: string; version?: string; reason?: string };
  limits?: { maxPages: number; maxPagesPerRun: number; dpi: number; maxPixels: number; imageFirst: boolean; timeoutSec: number; concurrency: number };
  pages: {
    /** PDF files with pages that have no text layer */ files: number;
    /** pages with no text layer */ noText: number;
    /** of them read from the page image (and in the index) */ read: number;
    /** failed, tried again by the next run; and gave up */ failed: number; gaveUp: number;
    /** over `maxPages` of their file: not read */ overLimit: number;
    /** pages a refresh would send now (at most `maxPagesPerRun`) and pages that would wait for the next run */ wouldSend: number; deferred: number;
  };
}
/** The state of a library's page reading from the stored index and the stored pages; undefined when no `vision` block applies. Nothing is drawn, opened or sent. With `probe` the rasteriser is asked its version; without `counts` the stored index is not read (the page counts are 0: `list()` only needs the state). */
export function pageReadReport(cfg: LibrarianConfig, corpus: CorpusConfig, store: string, env: NodeJS.ProcessEnv = process.env, probe = false, counts = true): VisionReport | undefined {
  const rv = resolveVision(cfg, corpus); if (rv.kind === 'none') return undefined;
  const idx = counts ? readIndexFile(indexPath(store, corpus.id)) : null; const dir = pageReadDir(store, corpus.id);
  const vs = rv.kind === 'on' ? rv.s : undefined; const key = vs ? pageKeyOf(vs) : undefined;
  const pages = { files: 0, noText: 0, read: 0, failed: 0, gaveUp: 0, overLimit: 0, wouldSend: 0, deferred: 0 };
  for (const [f, fe] of Object.entries(idx?.files ?? {})) {
    if (!isPdf(f) || !fe.pages || fe.pages.noText <= 0) continue;
    pages.files++; pages.noText += fe.pages.noText;
    const pf = vs && fe.hash ? readPageFile(dir, fe.hash) : null; const have = fe.pageRead?.done ?? 0;
    const read = pf && key ? readPagesOf(pf, key).size : have; const failedMap = pf && key ? failedPagesOf(pf, key) : new Map<number, PageEntry>();
    const gave = [...failedMap.values()].filter((e) => (e.attempts ?? 1) >= PAGE_MAX_ATTEMPTS).length;
    pages.read += Math.min(read, fe.pages.noText); pages.failed += failedMap.size - gave; pages.gaveUp += gave;
    if (vs) { const elig = Math.min(fe.pages.noText, vs.maxPages); pages.overLimit += fe.pages.noText - elig; pages.wouldSend += Math.max(0, elig - read - gave); }
  }
  if (vs) { pages.deferred = Math.max(0, pages.wouldSend - vs.maxPagesPerRun); pages.wouldSend = Math.min(pages.wouldSend, vs.maxPagesPerRun); }
  if (rv.kind === 'invalid') return { state: 'invalid', reason: rv.reason, problems: rv.problems, pages };
  if (rv.kind === 'refused') return { state: 'refused', reason: rv.reason, host: rv.host, private: rv.private, ...(rv.model ? { model: rv.model } : {}), pages };
  if (rv.kind === 'off') return { state: 'off', reason: rv.reason, ...(rv.host ? { host: rv.host, private: rv.private } : {}), ...(rv.model ? { model: rv.model } : {}), pages };
  const bin = findPdftoppm(env); const version = bin.ok && probe ? pdftoppmVersion(bin.path, env) : undefined;
  return { state: 'configured', host: vs!.host, private: vs!.private, model: vs!.model, sensitive: vs!.sensitive, limits: { maxPages: vs!.maxPages, maxPagesPerRun: vs!.maxPagesPerRun, dpi: vs!.dpi, maxPixels: vs!.maxPixels, imageFirst: vs!.imageFirst, timeoutSec: vs!.timeoutSec, concurrency: vs!.concurrency }, rasteriser: bin.ok ? { state: 'present', path: bin.path, ...(version ? { version } : {}) } : { state: 'absent', reason: bin.reason }, pages };
}
/** doctor: ask the endpoint of a `configured` report whether it answers (`GET <endpoint>/models`, a short time limit; no page is sent). */
export async function probeVisionReport(cfg: LibrarianConfig, corpus: CorpusConfig, r: VisionReport, o: { env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch; timeoutMs?: number } = {}): Promise<VisionReport> {
  if (r.state !== 'configured') return r; const rv = resolveVision(cfg, corpus); if (rv.kind !== 'on') return r;
  const p: ProbeResult = await probeEndpoint(rv.s, { ...(o.env ? { env: o.env } : {}), ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
  return { ...r, state: p.ok ? 'ready' : 'unreachable', probe: { ok: p.ok, ms: p.ms, ...(p.message ? { message: p.message } : {}) } };
}
/** The lines of a library for `doctor` and `status`. */
export function formatVisionReport(id: string, r: VisionReport, o: { rasteriser?: boolean } = {}): string[] {
  const lines: string[] = []; const pg = r.pages; const where = r.host ? `${r.host}${r.private ? ' (this machine or a private network)' : ' (a PUBLIC host: page images are sent there)'}` : '';
  if (pg.noText) lines.push(`scanned pages: ${pg.noText} with no text layer in ${pg.files} PDF ${pg.files === 1 ? 'file' : 'files'}; ${pg.read} read from the page image${pg.failed ? `, ${pg.failed} failed (tried again by the next run)` : ''}${pg.gaveUp ? `, ${pg.gaveUp} gave up after ${PAGE_MAX_ATTEMPTS} attempts` : ''}${pg.overLimit ? `, ${pg.overLimit} over the page limit` : ''}`);
  switch (r.state) {
    case 'off': lines.push(`page reading: off (${r.reason ?? 'vision.enabled is not true'}); nothing is read or sent`); break;
    case 'invalid': lines.push(`page reading: the vision settings are invalid (${r.reason}); nothing is sent`); break;
    case 'refused': lines.push(`page reading: REFUSED: ${r.reason}; nothing is sent`); break;
    case 'configured': lines.push(`page reading: on, endpoint ${where}, model ${r.model}; the endpoint is not asked here (nexus-librarian doctor)`); break;
    case 'ready': lines.push(`page reading: ready, ${where} answered in ${r.probe?.ms ?? 0} ms${r.probe?.message ? ` (${r.probe.message})` : ''}, model ${r.model}`); break;
    case 'unreachable': lines.push(`page reading: NOT REACHABLE: ${where}: ${r.probe?.message ?? 'no answer'}; pages wait, nothing is sent until it answers (model ${r.model})`); break;
  }
  if (r.state === 'configured' || r.state === 'ready' || r.state === 'unreachable') {
    if (o.rasteriser !== false && r.rasteriser) lines.push(r.rasteriser.state === 'present' ? `rasteriser: pdftoppm ${r.rasteriser.path}${r.rasteriser.version ? ` (${r.rasteriser.version})` : ''}` : `rasteriser: ${r.rasteriser.reason ?? NO_RASTERISER}`);
    if (r.limits) lines.push(`a refresh would send ${pg.wouldSend} ${pg.wouldSend === 1 ? 'page' : 'pages'} (at most ${r.limits.maxPagesPerRun} per run and ${r.limits.maxPages} per file)${pg.deferred ? `; ${pg.deferred} more wait for the next run` : ''}${pg.wouldSend ? `: run nexus-librarian index ${id}` : ''}`);
  }
  for (const p of r.problems ?? []) lines.push(`vision: ${p}`);
  return lines;
}
