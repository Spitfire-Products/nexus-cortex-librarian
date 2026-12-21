// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The dedupe step of a search: `dedupe: 'document' | 'stem'` and `perDocument: n` (facade `search` / `answer`, CLI `--dedupe` / `--per-document`). The candidates arrive best first (by score); the step keeps up to `n` of them for each DOCUMENT and returns them in the same order.
 *  A document is one original file (`document`, and `none` when only `perDocument` is given) or, with `stem`, one file-name stem within a library: `Manual.docx` and `Manual.pdf` are twin copies of ONE document. The copy of the document's best passage is the one that is kept: its
 *  passages (up to `n`) are returned, the passages of its twins are folded away, and the twins are named in `alsoIn` of every kept hit. `n` defaults to 1 whenever a mode is given (the behaviour before `perDocument` existed). Pure: no file is read. */
import path from 'node:path';
import type { Hit } from './retrieve.js';

export type DedupeMode = 'none' | 'document' | 'stem';
/** The key of a document's twin copies: the path inside the library without its extension (`manuals/Manual.docx` and `manuals/Manual.pdf` share `manuals/Manual`). Also the key by which the entity graph merges copies of one document. */
export const docStem = (rel: string): string => { const x = path.extname(rel); return x ? rel.slice(0, -x.length) : rel; };
const stemOf = docStem;

/** The step to hand to the search as `refine`, or undefined when neither a mode nor `perDocument` asks for one (the result is then the ranked passages as they are). */
export function refineBy(mode: DedupeMode, perDocument?: number): ((hits: Hit[]) => Hit[]) | undefined {
  if (mode === 'none' && perDocument === undefined) return undefined;
  const n = Math.max(1, Math.floor(perDocument ?? 1)); const byStem = mode === 'stem';
  return (hits) => {
    const primary = new Map<string, string>(); const taken = new Map<string, number>(); const siblings = new Map<string, string[]>(); const kept: Array<{ h: Hit; key: string }> = [];
    for (const h of hits) {
      const key = `${h.corpus}\u0000${byStem ? stemOf(h.rel) : h.rel}`; const first = primary.get(key) ?? (primary.set(key, h.rel), h.rel);
      if (h.rel !== first) { const l = siblings.get(key) ?? []; if (!l.includes(h.rel)) l.push(h.rel); siblings.set(key, l); continue; }   // (a twin copy of the document: folded into it)
      const c = taken.get(key) ?? 0; if (c >= n) continue; taken.set(key, c + 1); kept.push({ h, key });
    }
    return kept.map(({ h, key }) => { const also = siblings.get(key); return also?.length ? { ...h, alsoIn: [...also] } : h; });
  };
}

/** How many candidates per library the search should offer the step: a wider list than `k` (up to three times `k`, and `n` times that when `perDocument` asks for more passages of a document), at most 60 (the retrieval itself offers about 20 per library). */
export const poolFor = (k: number, perDocument?: number): number => Math.min(Math.max(k, 1) * 3 * Math.max(1, perDocument ?? 1), 60);
