// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The "level" of a library, from the real state of its search legs. Level 1 = finding passages: word matching (BM25) plus, when it works, sgrep's local semantic ranking. Level 2 = the neural embedding leg is
 *  answering too (an `embedding` block, vectors that match it, an endpoint that responds). `status` shows what can be known without running anything ("installed", "ready"); `doctor` runs the probes ("ok").
 *  One line per library: `level: 1 (word matching + sgrep ok)`, `level: 1 (word matching only: sgrep absent)`, `level: 2 (word matching + neural embeddings ok)`. */
import type { SemanticEngine } from './config.js';

/** unextracted | empty: a library of Word / Excel / PDF / CSV files only, with no extracted text to ask sgrep about (not extracted yet / read, but no text in them): not an sgrep failure */
export type SgrepLeg = 'ok' | 'installed' | 'absent' | 'timeout' | 'error' | 'unextracted' | 'empty';
export type NeuralLeg = 'ok' | 'ready' | 'stale' | 'absent' | 'reindex' | 'timeout' | 'error' | 'invalid';
export interface LevelInput {
  /** `"semantic": false` on the library: no semantic leg of any kind */ semanticOff: boolean; engine: SemanticEngine; sgrep: SgrepLeg;
  /** absent = no embedding block applies to this library (none configured, switched off, or the engine is sgrep) */ neural?: { state: NeuralLeg; embedded?: number; total?: number };
}
export interface Level { level: 1 | 2; note: string }

export function levelOf(i: LevelInput): Level {
  if (i.semanticOff) return { level: 1, note: 'word matching only: semantic search off for this library' };
  const n = i.neural; const usable = !!n && (n.state === 'ok' || n.state === 'ready' || n.state === 'stale');
  const good: string[] = []; const bad: string[] = [];
  if (n) {
    if (usable) good.push(`neural embeddings ${n.state === 'ready' ? 'ready' : 'ok'}${n.state === 'stale' ? ` (${(n.total ?? 0) - (n.embedded ?? 0)} of ${n.total ?? 0} passages not embedded yet)` : ''}`);
    else bad.push(`neural embeddings ${n.state}`);
  }
  // sgrep only matters when it can be the semantic leg: no embedding block, engine "both", or "auto" while the neural leg is not usable (it replaces sgrep when it is)
  if (!n || i.engine === 'both' || (i.engine === 'auto' && !usable)) (i.sgrep === 'ok' || i.sgrep === 'installed' ? good : bad).push(i.sgrep === 'unextracted' ? 'no extracted text yet: run index' : i.sgrep === 'empty' ? 'no extracted text: its document files hold no text' : `sgrep ${i.sgrep}`);
  return { level: usable ? 2 : 1, note: good.length ? `word matching + ${good.join(' + ')}${bad.length ? `; ${bad.join('; ')}` : ''}` : `word matching only: ${bad.join('; ')}` };
}
export const formatLevel = (l: Level): string => `level: ${l.level} (${l.note})`;
