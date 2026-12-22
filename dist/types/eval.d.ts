import type { Hit } from './retrieve.js';
export interface EvalCase {
    query: string;
    expected: string[];
}
export interface EvalResult {
    cases: number;
    positives: number;
    negatives: number;
    hitAtK: number;
    hitAt1: number;
    negFire: number;
    misses: Array<{
        query: string;
        expected: string[];
        got: string[];
    }>;
}
export declare function parseCases(tsv: string): EvalCase[];
export declare function evaluate(cases: EvalCase[], run: (q: string) => Hit[], k: number, minScore?: number): EvalResult;
/** `evaluate` for a search that is asynchronous (the neural leg embeds the question over the network): the questions are asked first, one at a time, then scored by the same code. */
export declare function evaluateAsync(cases: EvalCase[], run: (q: string) => Promise<Hit[]>, k: number, minScore?: number): Promise<EvalResult>;
/** 0.12.2: the one line `eval` prints when some of its cases ran without a leg the configuration asks for (null when every case had them). The maps are keyed by the question and hold the reason; the reason of the first such case is printed once. */
export declare function missedLegsNote(cases: EvalCase[], neural: ReadonlyMap<string, string>, rerank: ReadonlyMap<string, string>): string | null;
export declare const loadCases: (file: string) => EvalCase[];
