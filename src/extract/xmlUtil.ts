// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** XML helpers for untrusted OOXML parts: DOCTYPE/ENTITY declarations are removed before any parser sees them (OOXML never needs them), entity processing stays OFF, and the five predefined entities plus numeric references are decoded in one non-recursive pass. */
import { XMLParser } from 'fast-xml-parser';

export function bytesToText(b: Uint8Array): string {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  return new TextDecoder('utf-8').decode(b).replace(/^\uFEFF/, '');
}

/** Remove a DOCTYPE declaration (with any internal subset). Returns the text and whether something was removed. */
export function stripDoctype(xml: string): { xml: string; stripped: boolean } {
  const i = xml.search(/<!DOCTYPE/i);
  if (i < 0) return { xml, stripped: /<!ENTITY/i.test(xml) ? true : false };
  let j = i + 9; let depth = 0; let quote = '';
  for (; j < xml.length; j++) {
    const c = xml[j]!;
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '[') depth++; else if (c === ']') depth--; else if (c === '>' && depth <= 0) break;
  }
  const out = xml.slice(0, i) + xml.slice(j + 1);
  return { xml: out, stripped: true };
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** One pass, no recursion: `&amp;lt;` becomes the text `&lt;`, never `<`. Unknown entities stay literal. */
export function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (m, g: string) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return m;
      return String.fromCodePoint(cp);
    }
    return NAMED[g] ?? m;
  });
}

/** Parser for unordered access (workbook, sheet, shared strings). Values stay strings; entity processing is off (call decodeEntities on text). */
export function makeParser(opts: { preserveOrder?: boolean } = {}): XMLParser {
  return new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false,
    trimValues: false, processEntities: false, htmlEntities: false, ignoreDeclaration: true, ignorePiTags: true,
    textNodeName: '#text', preserveOrder: opts.preserveOrder ?? false,
  });
}

/** Parse an untrusted OOXML part. `warn` receives a message when a DOCTYPE was removed. */
export function parseXml(xml: string, parser: XMLParser, warn?: (m: string) => void): any {
  const s = stripDoctype(xml);
  if (s.stripped && warn) warn('a DOCTYPE/ENTITY declaration in an XML part was ignored (entities are never expanded)');
  return parser.parse(s.xml);
}

/** Array-ify a parser value (absent -> [], single -> [x]). */
export function arr<T = any>(v: unknown): T[] { return v === undefined || v === null ? [] : Array.isArray(v) ? (v as T[]) : [v as T]; }

/** Text of a parsed element that may be a string, `{ '#text': ... }` or absent. */
export function textOf(v: any): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return decodeEntities(v);
  if (typeof v === 'object') return typeof v['#text'] === 'string' ? decodeEntities(v['#text']) : '';
  return String(v);
}
