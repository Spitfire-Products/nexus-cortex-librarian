import type { CorpusConfig, LibrarianConfig } from './config.js';
export declare const VISION_DEFAULTS: {
    readonly maxPages: 40;
    readonly maxPagesPerRun: 200;
    readonly timeoutSec: 90;
    readonly dpi: 150;
    readonly concurrency: 1;
    readonly maxPixels: 4000;
    readonly imageFirst: true;
};
/** Bump when what a stored page means changes (the way a page is drawn or the reply is read): every stored page is then read again. */
export declare const PAGE_READ_FORMAT_VERSION = 2;
/** The prompt used when the block names none: a plain transcription, with `[?]` for a word the reader cannot make out. A specialist model with a native prompt sets its own. */
export declare const DEFAULT_VISION_PROMPT = "Transcribe this page exactly as written, in reading order, as plain text. Do not summarise, translate, correct or add anything. Mark a word you cannot read with [?]. If the page has no writing on it, reply with nothing.";
export interface VisionConfig {
    /** false (default): nothing is read or sent */ enabled?: boolean;
    /** an OpenAI-compatible chat-completions server that accepts an image, for example a local llama.cpp server: `http://127.0.0.1:8080/v1` (the path `/chat/completions` is added; a URL that already ends with it is used as it is) */ endpoint?: string;
    /** the model name sent in the request */ model?: string;
    /** the NAME of the environment variable that holds the key (never the key itself) */ apiKeyEnv?: string;
    /** true (default): the endpoint host must be this machine or a private network */ private?: boolean;
    /** true: page images may only go to this machine or a private network, whatever `private` says (the library's own `sensitive` flag counts too) */ sensitive?: boolean;
    /** at most this many pages of ONE file are ever read (default 40); the rest stay unread and are reported */ maxPages?: number;
    /** at most this many pages are sent by one `index` / `refresh` (default 200); the rest wait for the next run */ maxPagesPerRun?: number;
    /** one request is stopped after this many seconds (default 90) */ timeoutSec?: number;
    /** the resolution a page is drawn at (default 150); the upper bound: `maxPixels` can only lower it for a large page */ dpi?: number;
    /** the longest side of a drawn page in pixels (default 4000): a page that would be larger at `dpi` is drawn smaller, so a large sheet never makes a picture too big to send */ maxPixels?: number;
    /** true (default): the message holds the picture first and the prompt after it (a small OCR model reads better so); false: the prompt first. A changed order changes the answer, so it is part of the key of a stored page */ imageFirst?: boolean;
    /** the instruction sent with the picture (default: a plain transcription) */ prompt?: string;
    /** pages sent at the same time (default 1) */ concurrency?: number;
    /** set by the cleaner, never read from a file as such: what was wrong in the block */ _problems?: string[];
}
/** A `vision` value from a configuration file: `false` (off for this library), or a block. Mistakes are collected in `_problems`; a bad value is dropped (and the block is then invalid, see above). */
export declare function cleanVisionBlock(raw: unknown): VisionConfig | false | undefined;
/** A library's block laid over the top-level one, field by field (the library's own value wins; a top-level `false` means nothing). */
export declare function mergeVisionBlocks(base: VisionConfig | false | undefined, over: VisionConfig | false | undefined): VisionConfig | undefined;
/** Is this host this machine or a private network? loopback (127/8, ::1, localhost), 10/8, 172.16/12, 192.168/16, fc00::/7, `*.local`, `*.internal`. A name is NOT looked up: only its spelling decides. Link-local addresses (169.254, where cloud metadata services sit) are not private here. */
export declare function isPrivateHost(hostname: string): boolean;
export interface VisionSettings {
    /** the chat-completions URL pages are sent to */ chatUrl: string;
    /** the URL `doctor` asks (a GET that never carries a page) */ modelsUrl: string;
    /** the host name (no port), as in every message */ host: string;
    /** true = the host is this machine or a private network */ private: boolean;
    /** the `private` setting (default true) */ requirePrivate: boolean;
    /** the library is sensitive (its own flag or `vision.sensitive`) */ sensitive: boolean;
    model: string;
    apiKeyEnv?: string;
    maxPages: number;
    maxPagesPerRun: number;
    timeoutSec: number;
    dpi: number;
    maxPixels: number;
    imageFirst: boolean;
    concurrency: number;
    prompt: string;
    promptIsDefault: boolean;
    /** the first 16 hex digits of the SHA-256 of the prompt (part of the key of a stored page) */ promptHash: string;
}
export type ResolvedVision = {
    kind: 'none';
}
/** a valid block with `enabled` false (or `"vision": false` on the library) */
 | {
    kind: 'off';
    reason: string;
    host?: string;
    private?: boolean;
    model?: string;
}
/** the block has mistakes: nothing is sent */
 | {
    kind: 'invalid';
    reason: string;
    problems: string[];
}
/** the privacy rules refuse the endpoint: nothing is sent */
 | {
    kind: 'refused';
    reason: string;
    host: string;
    private: boolean;
    model?: string;
} | {
    kind: 'on';
    s: VisionSettings;
};
/** The settings that apply to one library: `none` when no `vision` block applies (the built-in docs never have one), else off / invalid / refused / on. */
export declare function resolveVision(cfg: Pick<LibrarianConfig, 'vision'>, corpus: Pick<CorpusConfig, 'vision' | 'builtin' | 'sensitive'>): ResolvedVision;
/** The key of a stored page: the model, the prompt, the resolution, the pixel cap, the order of picture and prompt, and the format of a stored page. A page stored under another key is read again. */
export declare const pageKeyOf: (s: Pick<VisionSettings, "model" | "promptHash" | "dpi" | "maxPixels" | "imageFirst">) => string;
