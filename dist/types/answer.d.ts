import type { ChunkLoc } from './chunk.js';
import type { AnswerConfig } from './config.js';
import type { Hit } from './retrieve.js';
/** loopback, link-local or private-network host (RFC 1918 / ULA): the only endpoints a `sensitive` library may send passages to. */
export declare function isPrivateEndpoint(baseUrl: string | undefined): boolean;
export interface Answer {
    text: string;
    mode: 'extractive' | 'model';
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
    note?: string;
}
export declare function extractiveAnswer(query: string, hits: Hit[], searched?: string[]): Answer;
export interface AnswerSettings {
    temperature?: number;
    params: Record<string, string | number | boolean>; /** the first mistake in `temperature` or `params`, as a sentence; the block is not used while there is one */
    problem?: string;
}
/** The optional request settings of an `answer` block (0.11.1), checked. Nothing is sent that was not set: with neither key the request carries no temperature. */
export declare function answerSettings(cfg: Pick<AnswerConfig, 'temperature' | 'params'> | undefined): AnswerSettings;
/** Names only, never values: what the doctor and status lines say about the optional settings, ` (temperature 0.2; extra settings: reasoning_effort)`, or nothing. */
export declare function settingsLabel(s: AnswerSettings): string;
export declare function answer(query: string, hits: Hit[], cfg: AnswerConfig | undefined, env?: NodeJS.ProcessEnv, fetchFn?: typeof fetch, searched?: string[]): Promise<Answer>;
