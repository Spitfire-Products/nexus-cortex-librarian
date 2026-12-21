import type { CorpusConfig, GraphConfig, LibrarianConfig } from './config.js';
export declare const DEFAULT_MAX_ENTITIES = 5000;
export declare const DEFAULT_MAX_MENTIONS = 50;
export declare const DEFAULT_MAX_RELATIONS = 20000;
export declare const MAX_PATTERNS = 40;
/** The built-in patterns: standards numbers, document numbers (letters, a hyphen, digits) and labelled part numbers. Linear (no nested repeats), case-sensitive. A pattern with a capture group names the thing by that group. */
export declare const STD_PREFIXES = "ISO|IEC|ASTM|ASME|ANSI|DIN|EN|BS|IEEE|NFPA|SAE|API|AWS|OSHA|UL";
export declare const DEFAULT_PATTERNS: ReadonlyArray<{
    kind: string;
    regex: string;
}>;
/** The known keys of a `graph` block. Scalars are kept as they are; `patterns` and `kinds` keep their entries (an entry that is not the right shape stays, so that `doctor` can name it: validation happens in `resolveGraph`). */
export declare function cleanGraphBlock(raw: unknown): GraphConfig | undefined;
/** `over` laid on `base` key by key (a list is replaced, never joined). */
export declare function mergeGraphBlocks(base: GraphConfig | undefined, over: GraphConfig | undefined): GraphConfig | undefined;
/** LIBRARIAN_NO_GRAPH=1 (also true, yes, on): no graph is built, read or shown. A package-level variable, not a harness lever. */
export declare function graphKilled(env?: NodeJS.ProcessEnv): boolean;
export interface GraphPatternSpec {
    kind: string;
    source: string;
    flags: string;
    builtin: boolean;
}
export interface GraphSettings {
    mode: 'rules';
    patterns: GraphPatternSpec[];
    kinds?: string[];
    maxEntities: number;
    maxMentions: number;
    maxRelations: number;
    topics: boolean;
    defaults: boolean;
    /** configured (not built-in) patterns that are in use */ custom: number;
    /** configured patterns that were refused, with the reason (the graph is made with the others) */ problems: string[];
    /** a key of these settings and of the rules version: a change makes the stored graph out of date */ key: string;
}
/** none = no `graph` block applies to this library; off = a block exists but is not used (`killed` = the package kill switch); invalid = the block cannot be used (reason); on = the graph is made and shown. */
export type ResolvedGraph = {
    kind: 'none';
} | {
    kind: 'off';
    reason: string;
    killed?: true;
} | {
    kind: 'invalid';
    reason: string;
} | {
    kind: 'on';
    s: GraphSettings;
};
/** The block that applies to one library: the library's own over the top-level one; `false` on the library = none. Undefined when none applies. */
export declare function graphBlockOf(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'graph'>): GraphConfig | undefined;
/** Is a `graph` block configured for at least one of these libraries (whether or not it is switched off)? */
export declare const hasGraphBlock: (cfg: LibrarianConfig, corpora?: readonly CorpusConfig[]) => boolean;
export declare function resolveGraph(cfg: LibrarianConfig, c: Pick<CorpusConfig, 'graph'>, env?: NodeJS.ProcessEnv): ResolvedGraph;
