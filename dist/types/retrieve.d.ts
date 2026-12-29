import { type OpenAt } from './cite.js';
import type { ChunkLoc } from './chunk.js';
import { type CorpusConfig, type LibrarianConfig } from './config.js';
import { type NeuralCtx } from './neural.js';
import type { DocumentMeta } from './metaTypes.js';
import { ABOVE } from './carry.js';
import { WHOLE, type PassageOf } from './wholeDocument.js';
/** 0.13.1: the meaning similarity the neural leg gave a passage, carried on a hit for a `rerank` block with `blendBy: "similarity"`. A symbol: it is copied with the hit and is in no output. 0 = the leg answered and did not score the passage; absent = no neural leg answered for its library. */
export declare const SIMILARITY: unique symbol;
export interface Hit {
    [SIMILARITY]?: number;
    [ABOVE]?: string;
    [WHOLE]?: PassageOf;
    n: number;
    corpus: string;
    file: string;
    rel: string; /** only in a search result list: the PDF copies of this text file that are not listed again (copies.ts) */
    copies?: string[];
    heading: string;
    start: number;
    end: number;
    text: string;
    score: number;
    via: Array<'bm25' | 'semantic'>; /** share (0..1) of the question's rarity mass the passage's own words cover (0 = found by meaning only) */
    cover: number; /** only a passage of an extracted document (docx, xlsx, pdf, csv): page / sheet range / heading path in the original; `file` is then the original and start/end are lines of its extracted text */
    loc?: ChunkLoc; /** only with `loc`: the citation to show, e.g. `Quality Manual.pdf, p.7` */
    cite?: string; /** only with `loc`: where to open the original (file, page or sheet and range, one sentence for a person) */
    open?: OpenAt; /** only set by the programmatic API's dedupe by file-name stem: the relative paths of the sibling files (X.docx / X.pdf) that were folded into this hit */
    alsoIn?: string[]; /** only when a `metadata` block applies to the library and the document was read by `index` / `refresh`: its document metadata */
    meta?: DocumentMeta; /** only a passage that a reranker let into the list although the 0.11.1 admission rule would not (a neural score under `semanticMin`, or found only by the second word pass): `rerank`. Absent everywhere else. */
    admittedBy?: 'rerank'; /** only when a `rerank` block is configured and the passage was one of the fused top passages the reranker scored: the reranker's own score (its scale is the endpoint's: 0 to 1 or a logit; only the order of the scores means something). `score` stays the fused score. */
    rerankScore?: number;
}
/** The metadata of a library for one search (library.ts builds it, only for a library with a `metadata` block): the stored reading of each document by the path of the original file, and, with a filter, the test a document must pass: the search then looks ONLY at passages of documents that pass (before the cut to k, so a filter never leaves the result short). */
export interface SearchMeta {
    docs: Map<string, DocumentMeta>;
    test?: (m: DocumentMeta | undefined) => boolean;
}
export declare function search(corpus: CorpusConfig, query: string, k: number, storeDir: string, env?: NodeJS.ProcessEnv, mo?: SearchMeta, /** `exclude`: files left out of this call */ drop?: ReadonlySet<string>): Hit[];
/** Semantic hits above the floor, best first, one per (file, line range), cut to `keep`. Exported for tests. */
export declare function rankSemantic<T extends {
    file: string;
    start: number;
    end: number;
    score: number;
}>(hits: T[], floor: number, keep: number): T[];
export declare const relTo: (roots: string[], f: string) => string;
export interface AsyncSearch {
    hits: Hit[]; /** 0.12.0, only with a neural leg that answered: candidates that the admission rule of 0.11.1 does not let into `hits` (a neural score under `semanticMin`, or a passage only the second word pass found), best first. They are for a reranker's window and nowhere else: `hits` never holds one. */
    extra?: Hit[]; /** only when an `embedding` block applies and the neural leg did not (fully) answer, or was switched off: what happened and what answered instead */
    note?: string;
}
/** The search for a caller that can await. When no embedding block applies to the library it IS the synchronous `search` above, untouched (same function, same result, same order). With a block, the neural leg is
 *  added: the question is embedded (one call), the stored vectors are scanned flat, and the hits are fused with BM25 by the same reciprocal-rank fusion. `semantic.engine` decides what the neural leg does to sgrep:
 *  auto (default) = it REPLACES sgrep while it answers, and sgrep (if installed) or words alone take over when it does not; embedding = neural only (words alone when it fails); both = the two semantic legs together;
 *  sgrep = the embedding block is ignored. Every fallback is recorded (neuralHealth) and returned as `note`. This function mirrors `search`: keep the two in step (the test "an empty neural leg gives search's result" guards it). */
export declare function searchAsync(corpus: CorpusConfig, cfg: LibrarianConfig, query: string, k: number, storeDir: string, env?: NodeJS.ProcessEnv, ctx?: NeuralCtx, mo?: SearchMeta, drop?: ReadonlySet<string>): Promise<AsyncSearch>;
