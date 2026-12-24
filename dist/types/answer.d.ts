/** Answers: extractive (no model, no network — the best sentences with [n] citations) or any OpenAI-compatible /chat/completions endpoint (Ollama, vLLM, llama.cpp, hosted). Provider failure falls back to extractive. */
import { type RedactionNotice, type ScanContext } from './redact/index.js';
import type { ChunkLoc } from './chunk.js';
import type { AnswerConfig } from './config.js';
import { type Guarding, type Reader } from './redaction.js';
import type { Hit } from './retrieve.js';
/** loopback, link-local or private-network host (RFC 1918 / ULA): the only endpoints a `sensitive` library may send passages to. */
export declare function isPrivateEndpoint(baseUrl: string | undefined): boolean;
export interface Answer {
    text: string;
    mode: 'extractive' | 'model'; /** the passages the answer was made from; a model's answer lists only those it was sent (0.13.1) */
    sources: Array<{
        n: number;
        rel: string;
        heading: string;
        start: number;
        end: number; /** only for an extracted document: page / sheet range / heading path, and the citation to show */
        loc?: ChunkLoc;
        cite?: string;
        open?: Hit['open'];
    }>;
    note?: string; /** only when something was masked or withheld */
    redaction?: RedactionNotice;
}
/** True when a passage is mostly a HEADER BLOCK: a document number, a revision, an owner, dates, an approver (`Document no. SOP-101 | Revision B | Owner: Quality office | Issued 2025-01-15 | ...`), with little or no prose.
 *  The title line is not counted. At least three short fields (up to six words, set apart by `|` or by line breaks) that name a label (`Owner: ...`, `Revision`, `Approved`, `Issued`, ...) or hold a digit, and these fields are at
 *  least 60 % of the words of the text. A short list of plain items ("Wear gloves", "Check the guard") is not a header block: its lines name no label and hold no digit. */
export declare function isHeaderBlock(text: string): boolean;
/** The extractive answer: the best sentences of the best passages, each with its [n]. The passages are taken IN THE ORDER THEY ARE GIVEN, which is the order of the result: the order after reranking when a reranker ran, the fused order
 *  otherwise (0.12.0; before, the same, but a header block could lead). So the first line comes from the first passage that can speak, and
 *   - a passage that is mostly a header block (`isHeaderBlock`) is skipped as a source of sentences when a LATER passage of the same document has prose (it stays in `sources`, with its number); when no later passage of its document has prose it speaks as before;
 *   - a header-only fragment (a title with its document number, a heading alone: `sentencesOf`) is never taken while ANY of the passages has a sentence of prose, whatever their order; a passage with nothing else takes no place. When header material is all there is, it speaks (0.12.1);
 *   - at most three passages speak, and one whose fused score is under half of the best fused score among the first three is left out (the first passage that speaks is never left out; without a reranker the first passage has the best score, as before);
 *  inside a passage the sentences are chosen as before (the most words of the question, up to two, in text order; with no shared word the first sentence). */
export declare function extractiveAnswer(query: string, hits: Hit[], searched?: string[]): Answer;
/** `answer.passages` is at most this, as `k` is. */
export declare const MAX_ANSWER_PASSAGES = 20;
/** The smallest `answer.maxPassageChars`: less than this is not a passage any more. */
export declare const MIN_PASSAGE_CHARS = 100;
/** `k` when nobody says otherwise, and `answer.maxContextChars` when it is not set. */
export declare const DEFAULT_ANSWER_PASSAGES = 6;
export declare const DEFAULT_CONTEXT_CHARS = 9000;
/** What an answer reads (0.13.0): the effective values of `answer.passages`, `answer.maxPassageChars` and `answer.maxContextChars`. */
export interface AnswerReads {
    passages: number; /** true = from `answer.passages`; false = the default */
    passagesSet: boolean; /** characters of each passage sent to the answer model; null = no cut */
    maxPassageChars: number | null; /** characters of all passages together sent to the answer model */
    maxContextChars: number; /** settings that cannot be used (the default applies to each), as sentences */
    problems: string[];
}
/** The one place that reads the two 0.13.0 settings: a value that cannot be used is named in `problems` and the default applies. */
export declare function answerReads(cfg: Pick<AnswerConfig, 'passages' | 'maxPassageChars' | 'maxContextChars'> | undefined): AnswerReads;
export interface AnswerSettings {
    temperature?: number;
    params: Record<string, string | number | boolean>; /** the first mistake in `temperature` or `params`, as a sentence; the block is not used while there is one */
    problem?: string;
}
/** The optional request settings of an `answer` block (0.11.1), checked. Nothing is sent that was not set: with neither key the request carries no temperature. */
export declare function answerSettings(cfg: Pick<AnswerConfig, 'temperature' | 'params'> | undefined): AnswerSettings;
/** Names only, never values: what the doctor and status lines say about the optional settings, ` (temperature 0.2; extra settings: reasoning_effort)`, or nothing. */
export declare function settingsLabel(s: AnswerSettings): string;
/** How the request to the answer model is guarded. Without it the policy of `env` applies and the context of a passage is what the passage itself says. */
export interface AnswerGuard {
    guarding: Guarding;
    contextFor?: (h: Hit) => ScanContext; /** when `hits` are a reader's copies: the passage as it is stored (the model's copy is masked from THAT, never from a masked one) and who the reader is */
    storedFor?: (h: Hit) => Hit;
    reader?: Reader; /** the reader may see personal details: they are sent as placeholders with letters and mapped back in the model's answer */
    mapBack?: boolean; /** false = what stands in the question gets no way back (a network caller: its passages were masked for its role already, its question was not) */
    ownQuestion?: boolean;
}
export declare function answer(query: string, hits: Hit[], cfg: AnswerConfig | undefined, env?: NodeJS.ProcessEnv, fetchFn?: typeof fetch, searched?: string[], guard?: AnswerGuard): Promise<Answer>;
