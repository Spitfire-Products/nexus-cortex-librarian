// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `documents()` and `nexus-librarian documents`: one row per ORIGINAL document of a library (a Word, PDF, Excel, CSV or text file), with its size, its change time and, when a `metadata` block applies, its metadata: the register view of a library. The rows come from the stored index
 *  and the stored metadata; no document is opened. Also the sorting of the rows and their CSV and text forms. */
import path from 'node:path';
import fs from 'node:fs';
import { storeRoot, type CorpusConfig, type LibrarianConfig } from './config.js';
import { isExtractExt } from './extractFormats.js';
import { LibrarianError } from './errors.js';
import { resolveMetadata, DEFAULT_FIELD_NAMES } from './metaConfig.js';
import { compileMetaFilter } from './metaFilter.js';
import { metaView } from './metaStore.js';
import { relTo } from './retrieve.js';
import { resolvePdfCopy } from './pdfCopyConfig.js';
import { copyNameFor, pdfCopyDir, pdfCopyView } from './pdfCopyStore.js';
import { buildIndex, indexPath, listFiles, readIndexFile } from './store.js';
import type { DocumentInfo, DocumentMeta, MetaFilter } from './metaTypes.js';

export interface ListDocumentsOptions {
  /** only documents whose metadata matches (a library without a `metadata` block has none that match) */ filter?: { meta?: MetaFilter };
  /** the order: a field name (`'effective_date'`, `'rel'`, `'size'`, `'mtime'`, `'corpus'` or any metadata field) or `{ by, dir }`; `'-revised_date'` is descending. Rows with no value come last. Default: library, then path. */ sort?: string | { by: string; dir?: 'asc' | 'desc' };
}
const BASE_SORT = ['corpus', 'rel', 'file', 'size', 'mtime'];
/** The flags of a reading (not fields of the header): `--json` and the API carry them; the CSV and the text table keep the columns they always had. */
const FLAGS = ['blank_template', 'revisionIsDefault', 'patternMiss'];

/** The metadata of a hit or a row copied with only what the contract names (nothing shared with the stored data). */
export function copyMeta(m: DocumentMeta): DocumentMeta {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(m)) { if (k === 'provenance' || k === 'raw') out[k] = { ...(v as Record<string, string>) }; else if (k === 'placeholders' || k === 'patternMiss') out[k] = [...(v as string[])]; else if (typeof v === 'string') out[k] = v; else if (v === true) out[k] = true; }
  return out as DocumentMeta;
}

/** Every field name the libraries read (the built-in ones first), for checking a filter or a sort. */
export function metaFieldsOf(cfg: LibrarianConfig, corpora: readonly CorpusConfig[]): { names: string[]; dates: string[] } {
  const names = new Set<string>(); const dates = new Set<string>(); let any = false;
  for (const c of corpora) { const rm = resolveMetadata(cfg, c); if (!rm) continue; any = true; for (const f of rm.fields) { names.add(f.name); if (f.type === 'date') dates.add(f.name); } }
  const ordered = [...DEFAULT_FIELD_NAMES.filter((n) => names.has(n)), ...[...names].filter((n) => !DEFAULT_FIELD_NAMES.includes(n)).sort()];
  return { names: any ? ordered : [], dates: [...dates] };
}

const iso = (ms: number): string => new Date(ms).toISOString();
/** The `pdfCopy` of a row from the stored entry of that Word file. */
function pdfCopyOf(e: { status: 'ok' | 'failed'; pdf?: string; pages?: number; reason?: string } | undefined, dir: string): NonNullable<DocumentInfo['pdfCopy']> {
  if (!e) return { status: 'pending' };
  if (e.status === 'failed') return { status: 'failed', ...(e.reason ? { reason: e.reason } : {}) };
  return { status: 'ok', ...(e.pdf ? { path: path.join(dir, e.pdf) } : {}), ...(e.pages !== undefined ? { pages: e.pages } : {}) };
}

/** The documents of these libraries, filtered and sorted. `corpora` must already be the libraries this caller may read (the allow-list is applied before this, by `restrictConfig`). */
export function listDocuments(cfg: LibrarianConfig, corpora: readonly CorpusConfig[], env: NodeJS.ProcessEnv, o: ListDocumentsOptions = {}): DocumentInfo[] {
  const store = storeRoot(cfg, env); const rows: DocumentInfo[] = []; const filter = o.filter?.meta;
  for (const c of corpora) {
    const rm = resolveMetadata(cfg, c); const pc = resolvePdfCopy(cfg, c); const pcView = pc ? pdfCopyView(store, c.id) : null; buildIndex(c, store);   // (the same as a search does first: text files are indexed, a changed document file is noted as pending)
    const idx = readIndexFile(indexPath(store, c.id)); const view = rm ? metaView(store, c.id) : null; const test = filter ? (rm ? compileMetaFilter(filter, rm) : () => false) : null;
    for (const f of listFiles(c)) {
      let st: fs.Stats; try { st = fs.lstatSync(f); } catch { continue; }
      const e = idx?.files[f]; const current = !!e && e.mtimeMs === st.mtimeMs && e.size === st.size; const meta = rm ? view?.docs.get(f) : undefined;
      if (test && !test(meta)) continue;
      const rel = relTo(c.paths, f);
      rows.push({ corpus: c.id, file: f, rel, docKey: rel, size: st.size, mtime: iso(st.mtimeMs), ...(isExtractExt(path.extname(f)) ? { extraction: current ? (e!.status ?? 'ok') : 'pending' } : {}), ...(meta ? { meta: copyMeta(meta) } : {}), ...(pc && pc.extensions.includes(path.extname(f).toLowerCase()) ? { pdfCopy: pdfCopyOf(pcView?.entries[copyNameFor(c, f).rel], pdfCopyDir(store, c.id)) } : {}) });
    }
  }
  return o.sort !== undefined ? sortDocuments(rows, o.sort, metaFieldsOf(cfg, corpora).names) : rows;
}

/** Revisions in the order a person reads them: numbers by value (2 before 10, 2.1 after 2), letters by length then alphabet (Z before AA), numbers before letters. */
export function compareRevision(a: string, b: string): number {
  const na = /^\d+(?:\.\d+)*$/.test(a); const nb = /^\d+(?:\.\d+)*$/.test(b);
  if (na && nb) { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d; } return 0; }
  if (na !== nb) return na ? -1 : 1;
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}
const fieldOfRow = (r: DocumentInfo, by: string): string | number | undefined => (by === 'rel' || by === 'file' || by === 'corpus' || by === 'mtime' ? r[by] : by === 'size' ? r.size : typeof r.meta?.[by] === 'string' ? (r.meta![by] as string) : undefined);

/** Stable sort by one key; rows without a value for it come last whatever the direction. Ties fall back to library then path. */
export function sortDocuments(rows: DocumentInfo[], sort: string | { by: string; dir?: 'asc' | 'desc' }, fields: readonly string[]): DocumentInfo[] {
  const spec = typeof sort === 'string' ? { by: sort.replace(/^-/, ''), dir: sort.startsWith('-') ? 'desc' as const : 'asc' as const } : { by: sort?.by, dir: sort?.dir ?? 'asc' };
  if (typeof spec.by !== 'string' || !spec.by) throw new LibrarianError('invalid_argument', 'sort must be a field name or { by, dir }.');
  if (spec.dir !== 'asc' && spec.dir !== 'desc') throw new LibrarianError('invalid_argument', "sort.dir must be 'asc' or 'desc'.");
  if (!BASE_SORT.includes(spec.by) && !fields.includes(spec.by)) throw new LibrarianError('invalid_argument', `sort: unknown field "${spec.by.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 60)}". Known: ${[...BASE_SORT, ...fields].join(', ')}.`);
  const sign = spec.dir === 'desc' ? -1 : 1; const tie = (a: DocumentInfo, b: DocumentInfo): number => (a.corpus < b.corpus ? -1 : a.corpus > b.corpus ? 1 : a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
  return rows.map((r, i) => ({ r, i })).sort((x, y) => {
    const a = fieldOfRow(x.r, spec.by); const b = fieldOfRow(y.r, spec.by);
    if (a === undefined && b === undefined) return tie(x.r, y.r) || x.i - y.i; if (a === undefined) return 1; if (b === undefined) return -1;
    const c = typeof a === 'number' && typeof b === 'number' ? a - b : spec.by === 'revision' ? compareRevision(String(a), String(b)) : String(a).toLowerCase() < String(b).toLowerCase() ? -1 : String(a).toLowerCase() > String(b).toLowerCase() ? 1 : 0;
    return sign * c || tie(x.r, y.r) || x.i - y.i;
  }).map((x) => x.r);
}

/** The rows as CSV (RFC 4180 quoting, `\n` line ends): library, path, size, time, extraction, then every metadata field (the built-in ones first, then yours), then `placeholders` (names joined by `;`). The flags of a reading (`blank_template`, `revisionIsDefault`, `patternMiss`) are in `--json` and the API only. */
export function documentsCsv(rows: readonly DocumentInfo[]): string {
  const extra = new Set<string>(); for (const r of rows) for (const k of Object.keys(r.meta ?? {})) if (!DEFAULT_FIELD_NAMES.includes(k) && !['provenance', 'placeholders', 'raw', ...FLAGS].includes(k)) extra.add(k);
  const fields = [...DEFAULT_FIELD_NAMES, ...[...extra].sort()]; const q = (s: string): string => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [['corpus', 'rel', 'size', 'mtime', 'extraction', ...fields, 'placeholders'].join(',')];
  for (const r of rows) lines.push([r.corpus, r.rel, String(r.size), r.mtime, r.extraction ?? '', ...fields.map((f) => (typeof r.meta?.[f] === 'string' ? (r.meta![f] as string) : '')), (r.meta?.placeholders ?? []).join(';')].map(q).join(','));
  return lines.join('\n') + '\n';
}

/** The rows as plain text for a person: one line per document. */
export function formatDocuments(rows: readonly DocumentInfo[]): string {
  if (!rows.length) return 'No documents.';
  const withMeta = rows.some((r) => r.meta); const cols = withMeta ? ['doc_id', 'revision', 'status', 'effective_date', 'class', 'department'] : [];
  const cell = (r: DocumentInfo, c: string): string => (typeof r.meta?.[c] === 'string' ? (r.meta![c] as string) : '-');
  const head = ['library', 'document', ...(withMeta ? cols : ['size', 'changed'])]; const body = rows.map((r) => [r.corpus, r.rel, ...(withMeta ? cols.map((c) => cell(r, c)) : [String(r.size), r.mtime.slice(0, 10)])]);
  const w = head.map((h, i) => Math.min(60, Math.max(h.length, ...body.map((b) => b[i]!.length))));
  const line = (a: string[]): string => a.map((x, i) => (x.length > w[i]! ? x.slice(0, w[i]! - 1) + '…' : x).padEnd(w[i]!)).join('  ').trimEnd();
  return [line(head), ...body.map(line), `${rows.length} ${rows.length === 1 ? 'document' : 'documents'}${withMeta && rows.some((r) => r.meta?.placeholders.length) ? `; ${rows.filter((r) => r.meta?.placeholders.length).length} with placeholders (template text not filled in; see --json)` : ''}.`].join('\n');
}
