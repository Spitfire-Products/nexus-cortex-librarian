/** The honest report of which level an install runs at (`status`, `doctor`, the facade's `list()` and the HTTP `/health`). `level.ts` says which RETRIEVAL level a library is at (1 = word matching, plus sgrep when it works;
 *  2 = neural embeddings answer too). This file adds the other half: which ANSWER mode a library gets (extractive, or a model answer through a configured endpoint, and whether that endpoint is private), what is NOT configured,
 *  and one line on how to reach the next level, per library and for the install as a whole. It only READS the configuration and the facts `status` / `doctor` already hold: no search, no answer, no network, and no change of behaviour.
 *  The answer rule is the one `Library.ask` applies (library.ts): a model answer needs an `answer` block with provider openai-compatible, a baseUrl and a model; a library marked `sensitive` never sends a passage to an endpoint that is
 *  not on this machine or a private network. Hosts are shown, never full URLs and never a key. */
import { type AnswerReads } from './answer.js';
import { type CorpusConfig, type LibrarianConfig, type SemanticEngine } from './config.js';
import type { Level, NeuralLeg, SgrepLeg } from './level.js';
/** How a library's answers are made. `extractive`: the best sentences of the passages, no model, nothing leaves the machine. `model`: a model writes the answer from the passages through `host`. */
export interface AnswerLeg {
    mode: 'extractive' | 'model';
    /** only `model`: the model name and the host of its endpoint (no port, no path, no key), and whether that host is this machine or a private network */ model?: string;
    host?: string;
    private?: boolean;
    /** only `extractive`: why no model is used: `not-configured` (no `answer` block), `incomplete` (the block lacks a baseUrl or a model), `invalid` (0.11.1: its `temperature` or `params` cannot be used; `problem` says why), `sensitive` (the library is marked sensitive and the endpoint is not private) */ why?: 'not-configured' | 'incomplete' | 'invalid' | 'sensitive'; /** only `invalid`: the sentence that says what to change */
    problem?: string;
    /** only with `model` and an `apiKeyEnv` that is not set in the environment */ keyMissing?: true;
    /** the sentence the `answer:` line shows */ note: string;
    /** 0.13.0, only with an `answer` block: what an answer reads (the effective values) */ reads?: AnswerReads;
}
/** 0.13.1: the candidate pool of one library, only when a depth is configured for it (`wordDepth`, `fusedDepth`, `embedding.depth`): the values in effect. */
export interface PoolReport {
    wordDepth: number; /** only when an `embedding` block applies to the library and can be used */
    neuralDepth?: number; /** null = no cut: each library hands on what the search takes */
    fusedDepth: number | null; /** the environment variables that replaced a depth */
    env?: string[]; /** settings that cannot be used (the default applies to each) */
    problems?: string[];
}
export declare function poolReport(cfg: LibrarianConfig, corpus: CorpusConfig, env?: NodeJS.ProcessEnv): PoolReport | undefined;
/** The `candidate pool:` line. */
export declare function poolLine(p: PoolReport): string;
/** The answer mode `ask` would use for this library (the same decision as library.ts), with the reason when it is extractive. */
export declare function answerLegOf(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'sensitive'>, env?: NodeJS.ProcessEnv): AnswerLeg;
/** The `answer reads:` line: the effective values. The two character limits are said only where a model is sent the passages. */
export declare function readsLine(a: AnswerLeg): string | null;
export interface LevelDetails {
    /** how answers are made for this library */ answerLeg: AnswerLeg;
    /** what is not set up, one short phrase each: sgrep missing, no `embedding` block (or it is switched off), no answer model */ notConfigured: string[];
    /** one line: what to do for the next retrieval level; at level 2, the next answer step; or that this package has nothing further */ nextLevel: string;
}
export interface LevelDetailInput {
    id: string;
    level: Level;
    semanticOff: boolean;
    engine: SemanticEngine;
    sgrep: SgrepLeg;
    /** the neural leg: absent = no `embedding` block applies; `off` = a block exists and is switched off (reason in `reason`) */ neural?: {
        state: NeuralLeg | 'off';
        reason?: string; /** the built-in embedder only: the one thing to do about it */
        fix?: string; /** the leg is the built-in embedder: there is no endpoint to check */
        local?: true;
    };
    /** a top-level or library `embedding` block exists at all (a switched-off block still counts) */ hasEmbeddingBlock: boolean;
    /** absent = no top-level `rerank` block (the sentence is the one it always was); `on` = a `rerank` block with valid settings (and, in `doctor`, an endpoint that answered); `not-working` = a block that is switched off, invalid or does not answer */ rerank?: 'on' | 'not-working';
    /** absent = no `graph` block applies (the sentence is the one it always was); `on` = a `graph` block that is valid and not switched off; `not-working` = a block that is switched off or invalid */ graph?: 'on' | 'not-working';
}
/** The three extra facts about one library, from the facts `levelOf` was given. */
export declare function levelDetails(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'sensitive'>, i: LevelDetailInput, env?: NodeJS.ProcessEnv): LevelDetails;
/** The install as a whole: the lowest level over its libraries, how many are at each, how answers are made, what is not configured anywhere, and the next step. No library name, path or host is in it (the HTTP `/health` returns it as it is). */
export interface LevelSummary {
    /** how many libraries the summary covers */ libraries: number;
    /** the lowest retrieval level over them (1 = word matching, plus sgrep when it works; 2 = neural embeddings answer too) */ level: 1 | 2;
    /** libraries at each level */ atLevel: {
        '1': number;
        '2': number;
    };
    /** libraries by answer mode; `model` counts libraries whose answer goes to a model, `modelOutsidePrivate` those of them whose endpoint is NOT a private network */ answers: {
        extractive: number;
        model: number;
        modelOutsidePrivate: number;
    };
    /** what is not configured for at least one library, without repeats */ notConfigured: string[];
    /** the next step (of the lowest-level library) */ nextLevel: string;
    /** the one-line statement `status` and `doctor` print */ text: string;
}
export interface LevelRow {
    id: string;
    level: 1 | 2;
    levelNote: string;
    answerLeg: AnswerLeg;
    notConfigured: string[];
    nextLevel: string;
}
/** The summary over the libraries of one report; undefined when there is none. */
export declare function summarizeLevels(rows: readonly LevelRow[]): LevelSummary | undefined;
/** The lines `status` and `doctor` print for one library (after its `level:` line). */
export declare function formatLevelDetails(d: LevelDetails, indent: string): string[];
/** The lines for the whole install, printed once at the end. */
export declare function formatLevelSummary(s: LevelSummary | undefined): string[];
