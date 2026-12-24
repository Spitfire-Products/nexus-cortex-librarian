// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Picture type and pixel size from the first bytes of an image file: plain typed-array code, no decoding, no `node:` module (it runs in the browser entry). PNG, JPEG, GIF, WebP, BMP and SVG are recognised; the size is read from the header for all but SVG. */

export interface ImageInfo { mediaType?: string; width?: number; height?: number }

/** Media types a browser shows in an <img>: the only ones the extractors return as pictures. */
export const DISPLAYABLE_IMAGE_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/svg+xml']);

const eq = (b: Uint8Array, at: number, s: string): boolean => { if (b.length < at + s.length) return false; for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false; return true; };
const u16le = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const u16be = (b: Uint8Array, o: number): number => (b[o]! << 8) | b[o + 1]!;
const u32be = (b: Uint8Array, o: number): number => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const i32le = (b: Uint8Array, o: number): number => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) | 0;
const size = (width: number, height: number): { width?: number; height?: number } => (width > 0 && height > 0 && width < 1e6 && height < 1e6 ? { width, height } : {});

export function sniffImage(b: Uint8Array): ImageInfo {
  if (b.length >= 24 && b[0] === 0x89 && eq(b, 1, 'PNG') && eq(b, 12, 'IHDR')) return { mediaType: 'image/png', ...size(u32be(b, 16), u32be(b, 20)) };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1]!;
      if (m === 0xff) { i++; continue; }                                   // fill byte
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }   // markers without a length
      if (m === 0xd9 || m === 0xda) break;                                 // end of image / start of scan: no frame header before it
      const len = u16be(b, i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { mediaType: 'image/jpeg', ...size(u16be(b, i + 7), u16be(b, i + 5)) };
      i += 2 + Math.max(2, len);
    }
    return { mediaType: 'image/jpeg' };
  }
  if (b.length >= 10 && (eq(b, 0, 'GIF87a') || eq(b, 0, 'GIF89a'))) return { mediaType: 'image/gif', ...size(u16le(b, 6), u16le(b, 8)) };
  if (b.length >= 16 && eq(b, 0, 'RIFF') && eq(b, 8, 'WEBP')) {
    if (eq(b, 12, 'VP8X') && b.length >= 30) return { mediaType: 'image/webp', ...size(1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16))) };
    if (eq(b, 12, 'VP8L') && b.length >= 25 && b[20] === 0x2f) { const v = (b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)) >>> 0; return { mediaType: 'image/webp', ...size(1 + (v & 0x3fff), 1 + ((v >>> 14) & 0x3fff)) }; }
    if (eq(b, 12, 'VP8 ') && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { mediaType: 'image/webp', ...size(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff) };
    return { mediaType: 'image/webp' };
  }
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) return { mediaType: 'image/bmp', ...size(Math.abs(i32le(b, 18)), Math.abs(i32le(b, 22))) };
  const head = new TextDecoder('utf-8').decode(b.subarray(0, 512)).replace(/^\uFEFF/, '');
  if (/<svg[\s>]/i.test(head)) return { mediaType: 'image/svg+xml' };
  return {};
}
