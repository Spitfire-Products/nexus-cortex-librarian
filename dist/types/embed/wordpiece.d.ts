/** A tokenizer.json that cannot be used (the message says why in one sentence). */
export declare class TokenizerError extends Error {
    constructor(message: string);
}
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
    constructor(json: unknown, o?: {
        maxTokens?: number;
    });
    /** Read and check a tokenizer.json file. */
    static fromFile(file: string, o?: {
        maxTokens?: number;
    }): WordPiece;
    private normalize;
    private preTokenize;
    private wordpiece;
    /** The ids of one text: [CLS] ... [SEP], at most `maxTokens` of them (the closing [SEP] is kept when the text is cut). An empty text is [CLS] [SEP]. */
    encode(text: string): number[];
    /** Pad already encoded texts into one batch for the model. */
    pad(encoded: number[][]): TokenBatch;
    /** A padded batch ready for the model. */
    batch(texts: string[]): TokenBatch;
}
