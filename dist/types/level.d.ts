/** The "level" of a library, from the real state of its search legs. Level 1 = finding passages: word matching (BM25) plus, when it works, sgrep's local semantic ranking. Level 2 = the neural embedding leg is
 *  answering too (an `embedding` block, vectors that match it, an endpoint that responds). `status` shows what can be known without running anything ("installed", "ready"); `doctor` runs the probes ("ok").
 *  One line per library: `level: 1 (word matching + sgrep ok)`, `level: 1 (word matching only: sgrep absent)`, `level: 2 (word matching + neural embeddings ok)`. */
import type { SemanticEngine } from './config.js';
/** unextracted | empty: a library of Word / Excel / PDF / CSV files only, with no extracted text to ask sgrep about (not extracted yet / read, but no text in them): not an sgrep failure */
export type SgrepLeg = 'ok' | 'installed' | 'absent' | 'timeout' | 'error' | 'unextracted' | 'empty';
export type NeuralLeg = 'ok' | 'ready' | 'stale' | 'absent' | 'reindex' | 'timeout' | 'error' | 'invalid';
export interface LevelInput {
    /** `"semantic": false` on the library: no semantic leg of any kind */ semanticOff: boolean;
    engine: SemanticEngine;
    sgrep: SgrepLeg;
    /** absent = no embedding block applies to this library (none configured, switched off, or the engine is sgrep) */ neural?: {
        state: NeuralLeg;
        embedded?: number;
        total?: number;
    };
}
export interface Level {
    level: 1 | 2;
    note: string;
}
export declare function levelOf(i: LevelInput): Level;
export declare const formatLevel: (l: Level) => string;
