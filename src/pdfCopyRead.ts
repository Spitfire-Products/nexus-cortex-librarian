// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Reading a PDF copy: the text of every page, through the package's own PDF extractor (the one `.pdf` files in a library go through). The extractor is loaded when it is first needed, so a library without PDF copies never loads the PDF reader. */
import { sha256Hex } from './extract/sha256.js';
import { DEFAULT_EXTRACT_CONFIG } from './extract/core.js';

export interface CopyPages {
  /** the text of page 1, 2, ... (an empty string for a page with no text layer) */ pages: string[];
  /** pages the PDF has */ total: number;
  /** true = the reading stopped before the last page (the page limit or the time limit) */ truncated: boolean;
}
/** More pages than any document is expected to have; a longer copy is read up to here and `truncated` says so. */
export const COPY_MAX_PAGES = 5000;

/** The text of each page of a PDF. Throws an `ExtractError` (`corrupt`, `protected`, `unsupported` ...) when the PDF cannot be read. */
export async function readPdfPages(bytes: Uint8Array, o: { timeoutSec?: number; maxPages?: number } = {}): Promise<CopyPages> {
  const { pdfExtractor } = await import('./extract/pdf.js');
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), Math.max(1, o.timeoutSec ?? 300) * 1000); (timer as { unref?: () => void }).unref?.();
  try {
    const doc = await pdfExtractor.extract({ file: 'copy.pdf', size: bytes.length, sha256: await sha256Hex(bytes), bytes, config: { ...DEFAULT_EXTRACT_CONFIG, maxPages: o.maxPages ?? COPY_MAX_PAGES, timeoutSec: o.timeoutSec ?? 300, keepRepeatedLines: true }, signal: ac.signal, tools: {}, log: () => undefined });
    const total = doc.meta.pages ?? doc.pageStatus?.length ?? 0; const parts: string[][] = Array.from({ length: Math.max(total, doc.pageStatus?.length ?? 0) }, () => []);
    for (const b of doc.blocks) {
      if ((b.kind !== 'para' && b.kind !== 'heading') || b.anchor.page === undefined) continue;   // (the repeated header / footer lines come as `note` blocks: they are not text of any passage)
      const p = b.anchor.page - 1; if (p >= 0) (parts[p] ??= []).push(b.text);
    }
    return { pages: parts.map((x) => x.join('\n')), total, truncated: doc.truncated !== undefined };
  } finally { clearTimeout(timer); }
}

/** A one-page PDF with a few words on it (the probe below). */
function tinyPdf(): Uint8Array {
  const stream = 'BT /F1 12 Tf 72 700 Td (probe page with a few words on it) Tj ET'; const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let out = '%PDF-1.4\n'; const offs: number[] = []; objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((x) => String(x).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}
let probe: Promise<{ ok: boolean; reason?: string }> | undefined;
/** Can this runtime read a PDF at all? (Node.js 20 cannot: the PDF library needs `Iterator`; Node.js 22 and newer can.) Asked once per process, before any file is converted, so a runtime that cannot read the copies does not spend the converter's time for nothing. */
export function canReadPdf(): Promise<{ ok: boolean; reason?: string }> {
  probe ??= readPdfPages(tinyPdf(), { timeoutSec: 20 }).then((r) => (r.pages.some((p) => /probe page/.test(p)) ? { ok: true } : { ok: false, reason: 'the PDF reader returned no text for a test page' }), (e) => ({ ok: false, reason: String((e as Error)?.message ?? e).slice(0, 160) }));
  return probe;
}
export const resetCanReadPdf = (): void => { probe = undefined; };
