// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Extractor registry: extension first, then a magic-byte sniff (a .docx that is a PDF, an .xlsx that is old OLE2, a .pdf that is saved HTML). Unknown extensions return null (the 0.1 text path keeps them). */
import path from 'node:path';
import { csvExtractor } from './csv.js';
import { docxExtractor } from './docx.js';
import { pdfExtractor } from './pdf.js';
import { xlsxExtractor } from './xlsx.js';
import type { Extractor } from './types.js';

export const EXTRACTORS: Extractor[] = [docxExtractor, xlsxExtractor, pdfExtractor, csvExtractor];

export type SniffedFormat = 'ooxml' | 'zip' | 'pdf' | 'ole2' | 'html' | 'unknown';

const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const startsWith = (b: Uint8Array, sig: number[], at = 0): boolean => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
function indexOfBytes(b: Uint8Array, needle: number[]): number {
  outer: for (let i = 0; i + needle.length <= b.length; i++) { for (let j = 0; j < needle.length; j++) if (b[i + j] !== needle[j]) continue outer; return i; }
  return -1;
}

/** Classify a file from its first bytes. `ooxml` = ZIP whose head names `[Content_Types].xml`; `pdf` = `%PDF-` within the first 1024 bytes (the spec allows junk before it). */
export function sniffFormat(head: Uint8Array): SniffedFormat {
  if (startsWith(head, OLE2)) return 'ole2';
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) return indexOfBytes(head, ascii('[Content_Types].xml')) >= 0 ? 'ooxml' : 'zip';
  if (indexOfBytes(head.subarray(0, 1024), ascii('%PDF-')) >= 0) return 'pdf';
  const s = new TextDecoder('utf-8').decode(head.subarray(0, 256)).replace(/^﻿/, '').trimStart().toLowerCase();
  if (s.startsWith('<!doctype html') || s.startsWith('<html')) return 'html';
  return 'unknown';
}

/** Legacy / not-yet-supported types that are reported by name instead of being silently skipped. */
const KNOWN_UNSUPPORTED: Record<string, string> = {
  '.doc': 'legacy binary Word format; convert to .docx (for example with LibreOffice)',
  '.xls': 'legacy binary Excel format; convert to .xlsx (for example with LibreOffice)',
  '.ppt': 'legacy binary PowerPoint format; convert to .pptx (for example with LibreOffice)',
  '.pptx': 'PowerPoint is not extracted yet (planned for 0.2.1)',
};
const OOXML_EXT = new Set(['.docx', '.docm', '.dotx', '.dotm', '.xlsx', '.xlsm', '.xltx', '.xltm', '.pptx']);

export type Resolution =
  | { kind: 'extractor'; extractor: Extractor; sniffed: SniffedFormat; notes: string[] }
  | { kind: 'unsupported'; reason: string; sniffed: SniffedFormat }
  | { kind: 'protected'; reason: string; sniffed: SniffedFormat };

export function extractorForExtension(ext: string): Extractor | undefined {
  const e = ext.toLowerCase();
  return EXTRACTORS.find((x) => x.extensions.includes(e));
}

/** True when an OLE2 file holds an `EncryptedPackage` stream (an encrypted OOXML document is an OLE2 container around the ZIP). Looks for the UTF-16LE directory name. */
export function hasEncryptedPackage(bytes: Uint8Array): boolean {
  const needle: number[] = []; for (const c of 'EncryptedPackage') { needle.push(c.charCodeAt(0), 0); }
  return indexOfBytes(bytes, needle) >= 0;
}

/**
 * Pick the extractor for a file. `head` = the first bytes; `full` (optional) = the whole file, used only to tell an encrypted OOXML container from a legacy OLE2 file.
 * Returns null for an unknown extension: the caller keeps the plain-text path.
 */
export function resolveExtractor(file: string, head: Uint8Array, full?: Uint8Array): Resolution | null {
  const ext = path.extname(file).toLowerCase();
  const sniffed = sniffFormat(head);
  const byExt = extractorForExtension(ext);
  const legacy = KNOWN_UNSUPPORTED[ext];
  if (!byExt && !legacy) return null;
  if (sniffed === 'ole2') {
    if (OOXML_EXT.has(ext) && hasEncryptedPackage(full ?? head)) return { kind: 'protected', reason: 'password-protected Office document (encrypted OOXML container); never opened', sniffed };
    return { kind: 'unsupported', reason: 'legacy binary Office format (OLE2); convert to the OOXML format (for example with LibreOffice)', sniffed };
  }
  if (legacy) return { kind: 'unsupported', reason: legacy, sniffed };
  const x = byExt!;
  const notes: string[] = [];
  if (sniffed === 'pdf' && x.id !== 'pdf-pdfjs') {
    const pdf = EXTRACTORS.find((e) => e.id === 'pdf-pdfjs')!;
    return { kind: 'extractor', extractor: pdf, sniffed, notes: [`content is a PDF although the extension is ${ext}`] };
  }
  if ((sniffed === 'ooxml' || sniffed === 'zip') && (x.id === 'pdf-pdfjs' || x.id === 'csv')) return { kind: 'unsupported', reason: `a ZIP container with the extension ${ext}`, sniffed };
  if (sniffed === 'html' && x.id === 'pdf-pdfjs') return { kind: 'unsupported', reason: 'saved HTML with a .pdf extension, not a PDF', sniffed };
  return { kind: 'extractor', extractor: x, sniffed, notes };
}
