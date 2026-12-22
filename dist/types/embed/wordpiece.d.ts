/** A tokenizer.json that cannot be used (the message says why in one sentence). */
export declare class TokenizerError extends Error {
    constructor(message: string);
}
/** One (question, passage) pair as the model reads it: `[CLS] question [SEP] passage [SEP]`, the token type ids (0 for the first part and its [SEP], 1 for the rest) beside it. */
export interface PairEncoding {
    ids: number[];
    typeIds: number[]; /** tokens of the question as used (after the cap) and of the passage as used (after the cut) */
    questionTokens: number;
    passageTokens: number; /** the passage was cut to fit */
    cut: boolean;
}
/** A question longer than this many tokens is cut so that the passage always keeps a share of the room. */
export declare const MAX_QUESTION_TOKENS = 128;
/** What a batch needs to go through the model: three int64 tensors of shape [batch, length] (padded to the longest text of the batch) and the real length of each text. */
export interface TokenBatch {
    ids: BigInt64Array;
    mask: BigInt64Array;
    typeIds: BigInt64Array;
    batch: number;
    length: number;
    lengths: number[];
}
export declare class WordPiece {
    readonly maxTokens: number;
    readonly clsId: number;
    readonly sepId: number;
    readonly padId: number;
    readonly unkId: number;
    readonly vocabSize: number;
    private readonly cleanText;
    private readonly chinese;
    private readonly lower;
    private readonly strip;
    private readonly vocab;
    private readonly prefix;
    private readonly maxWordChars;
    private readonly added;
    private readonly addedRe;
    private readonly pairTemplate;
    constructor(json: unknown, o?: {
        maxTokens?: number;
    });
    /** The `pair` template of the file (`[CLS] A [SEP] B [SEP]` with the type id of each part), or null when the file has none or one this class does not know (a pair is then refused, never guessed). */
    private static readPairTemplate;
    /** Read and check a tokenizer.json file. */
    static fromFile(file: string, o?: {
        maxTokens?: number;
    }): WordPiece;
    private normalize;
    private preTokenize;
    private wordpiece;
    /** The ids of one text: [CLS] ... [SEP], at most `maxTokens` of them (the closing [SEP] is kept when the text is cut). An empty text is [CLS] [SEP]. */
    encode(text: string): number[];
    /** The ids of the text without the special tokens around it, at most `keep` of them. */
    private body;
    /** True when the file has a pair template (a cross-encoder reads `[CLS] question [SEP] passage [SEP]`). */
    get hasPair(): boolean;
    /** One (question, passage) pair, at most `maxTokens` ids in all. THE QUESTION IS KEPT WHOLE (up to MAX_QUESTION_TOKENS, and never more than leaves one token for the passage); ONLY THE PASSAGE IS CUT to fit, and the closing special token stays. */
    encodePair(question: string, passage: string): PairEncoding;
    /** Pad already encoded texts into one batch for the model. `types` (one array per text, as `encodePair` gives them) fills the token type ids; without it they are all 0, as for a single text. */
    pad(encoded: number[][], types?: number[][]): TokenBatch;
    /** Already encoded pairs padded into one batch (token type ids and all). */
    padPairs(pairs: PairEncoding[]): TokenBatch;
    /** A padded batch ready for the model. */
    batch(texts: string[]): TokenBatch;
}
