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
export declare function answer(query: string, hits: Hit[], cfg: AnswerConfig | undefined, env?: NodeJS.ProcessEnv, fetchFn?: typeof fetch, searched?: string[]): Promise<Answer>;
