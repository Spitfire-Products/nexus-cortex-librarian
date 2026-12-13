// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Extractor registry (Node path): extension first, then a magic-byte sniff (a .docx that is a PDF, an .xlsx that is old OLE2, a .pdf that is saved HTML). Unknown extensions return null (the 0.1 text path keeps them). The decision itself lives in formats.ts (no extractor code loaded); this file maps it to the extractor objects. */
import { csvExtractor } from './csv.js';
import { docxExtractor } from './docx.js';
import { hasEncryptedPackage, resolveFormat, sniffFormat, type SniffedFormat } from './formats.js';
import { pdfExtractor } from './pdf.js';
import type { Extractor } from './types.js';
import { xlsxExtractor } from './xlsx.js';

export { hasEncryptedPackage, sniffFormat, type SniffedFormat };

export const EXTRACTORS: Extractor[] = [docxExtractor, xlsxExtractor, pdfExtractor, csvExtractor];

export type Resolution =
  | { kind: 'extractor'; extractor: Extractor; sniffed: SniffedFormat; notes: string[] }
  | { kind: 'unsupported'; reason: string; sniffed: SniffedFormat }
  | { kind: 'protected'; reason: string; sniffed: SniffedFormat };

export function extractorForExtension(ext: string): Extractor | undefined {
  const e = ext.toLowerCase();
  return EXTRACTORS.find((x) => x.extensions.includes(e));
}

/** Pick the extractor for a file. `head` = the first bytes; `full` (optional) = the whole file, used only to tell an encrypted OOXML container from a legacy OLE2 file. Returns null for an unknown extension: the caller keeps the plain-text path. */
export function resolveExtractor(file: string, head: Uint8Array, full?: Uint8Array): Resolution | null {
  const r = resolveFormat(file, head, full);
  if (!r) return null;
  if (r.kind !== 'extractor') return r;
  return { kind: 'extractor', extractor: EXTRACTORS.find((e) => e.id === r.id)!, sniffed: r.sniffed, notes: r.notes };
}
