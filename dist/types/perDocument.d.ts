import type { Hit } from './retrieve.js';
export type DedupeMode = 'none' | 'document' | 'stem';
/** The key of a document's twin copies: the path inside the library without its extension (`manuals/Manual.docx` and `manuals/Manual.pdf` share `manuals/Manual`). Also the key by which the entity graph merges copies of one document. */
export declare const docStem: (rel: string) => string;
/** The step to hand to the search as `refine`, or undefined when neither a mode nor `perDocument` asks for one (the result is then the ranked passages as they are). */
export declare function refineBy(mode: DedupeMode, perDocument?: number): ((hits: Hit[]) => Hit[]) | undefined;
/** How many candidates per library the search should offer the step: a wider list than `k` (up to three times `k`, and `n` times that when `perDocument` asks for more passages of a document), at most 60 (the retrieval itself offers about 20 per library). */
export declare const poolFor: (k: number, perDocument?: number) => number;
