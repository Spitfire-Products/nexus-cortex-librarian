/** The shapes of the optional entity graph (README: "Optional entity graph (rules)"): what is stored on disk (`graph.json`), what a search, `entity` and `related` return.
 *  The graph of a library is made by RULES from its passages (no model, no network); nothing here exists unless a `graph` block is configured. */
/** Written into `graph.json`. A graph whose `version` differs is ignored (and made again by the next `index`). */
export declare const GRAPH_VERSION = 1;
/** Bump when a rule changes what it extracts (a new default pattern, a different merge): the next `index` makes the graph again, whatever the documents did. */
export declare const GRAPH_RULES_VERSION = 1;
export declare const GRAPH_FILE = "graph.json";
/** The cache of what the rules found in each document (so a refresh reads only the documents that changed). Safe to delete: the next `index` makes it again. */
export declare const GRAPH_DOCS_FILE = "graph.docs.json";
/** A node of the graph a search shows. `kind` is one of: `topic` (a heading), `term` (a defined term), `standard`, `document` (a document number, or a document of the library), `part`, or a kind named by a configured pattern. `hit` is true for a node found in a passage the search returned. */
export interface GraphNode {
    id: string;
    kind: string;
    name: string;
    mentions?: number;
    hit?: boolean;
}
/** An edge: `part_of` (a heading inside a heading or a document), `references` (a link, "see Section 4.2", a document number that names another document), `related_to` (two things named in the same passage; `weight` = how many passages). */
export interface GraphEdge {
    src: string;
    dst: string;
    kind: string;
    weight?: number;
    evidence?: string;
}
/** A document of the library: `id` is `<library>:<path inside the library>`, `title` the file name without its extension, `kind` the extension, `drivePath` the path inside the library, `shared` how many things it has in common. */
export interface RelatedDoc {
    id: string;
    title: string;
    kind: string;
    drivePath?: string;
    shared?: number;
}
/** The small graph and the related documents of one result (a search, an answer, or a document / passage given to `related`). */
export interface GraphView {
    graph: {
        nodes: GraphNode[];
        edges: GraphEdge[];
    };
    related: RelatedDoc[]; /** only when a searched library has a graph block but no usable graph yet (not built, made by older rules, unreadable): what to do */
    note?: string;
}
/** What `entity` returns. `entity` is absent when nothing matched (or `matches` lists several candidates for a name). */
export interface EntityResult {
    entity?: GraphNode & {
        aliases?: string[];
        library: string;
    };
    /** the entity's neighbours, and the edges between them and the entity */ nodes: GraphNode[];
    edges: GraphEdge[];
    /** the documents that mention it, most mentions first */ documents: RelatedDoc[];
    /** the passages that mention it (at most 20), without their text: the document, the heading trail and the lines */ passages?: Array<{
        documentId: string;
        heading: string;
        lines: string;
    }>;
    /** only when a name matched several entities: the candidates (give one id) */ matches?: Array<{
        id: string;
        kind: string;
        name: string;
    }>;
    /** only when the graph of the library is older than its documents or made by other rules */ note?: string;
}
/** What `related` returns for a document or a passage. */
export interface RelatedResult {
    found: boolean;
    target?: {
        library: string;
        documentId: string;
        passage?: string;
    };
    graph: {
        nodes: GraphNode[];
        edges: GraphEdge[];
    };
    related: RelatedDoc[];
    note?: string;
}
export interface GraphEntity {
    kind: string;
    name: string;
    aliases?: string[]; /** passages that mention it (the true number, even when `mentions[id]` was cut) */
    n: number; /** only a `document` node that IS a document of the library: its index in `documents` */
    doc?: number;
}
export interface GraphRelation {
    id: string;
    src: string;
    dst: string;
    kind: string;
    weight: number;
    evidence?: string;
    chunkKey?: string;
}
/** What a cap did: how many were kept, how many there were. Present only for a cap that was hit. */
export interface GraphTruncation {
    entities?: {
        kept: number;
        total: number;
    };
    mentions?: {
        entities: number;
    };
    relations?: {
        kept: number;
        total: number;
    };
}
export interface GraphFile {
    version: typeof GRAPH_VERSION;
    corpus: string;
    builtAt: number;
    mode: 'rules';
    rulesVersion: number;
    /** a key of everything the graph was made from (the rules, the settings, the passages): the same key = nothing to do */ inputKey: string;
    /** a key of the settings alone (patterns, kinds, caps): a change makes the graph out of date */ settingsKey: string;
    kinds: string[];
    counts: {
        entities: number;
        relations: number;
        documents: number;
        mentions: number;
    };
    /** true when a cap dropped something; `dropped` says what */ truncated: boolean;
    dropped?: GraphTruncation;
    /** patterns that could not be used and what happened to them */ problems?: string[];
    /** the documents that appear in the graph, by index */ documents: Array<{
        rel: string;
        title: string;
        ext: string;
    }>;
    entities: Record<string, GraphEntity>;
    /** entity id -> the content keys of the passages that mention it (file, heading trail and text: never the position, which shifts when a heading is inserted above) */ mentions: Record<string, string[]>;
    /** content key -> [document index, first line, last line, heading trail], for the passages that have at least one mention */ chunks: Record<string, [number, number, number, string]>;
    relations: GraphRelation[];
}
/** The report of one library's graph for `status` and `doctor`. */
export interface GraphReport {
    /** built = a graph made by the current rules and settings; absent = none yet (run index); stale = made by other rules or settings (run index); off = the block is switched off (reason); invalid = the block cannot be used (reason) */
    state: 'built' | 'absent' | 'stale' | 'off' | 'invalid';
    mode: 'rules';
    reason?: string;
    entities?: number;
    relations?: number;
    documents?: number;
    mentions?: number;
    builtAt?: string;
    rulesVersion?: number;
    truncated?: boolean;
    dropped?: GraphTruncation;
    /** only `doctor`: the passages changed since the graph was made (run index) */ outOfDate?: boolean;
    /** configured patterns (not counting the built-in ones) */ patterns: number;
    problems?: string[];
}
