import type { Chunk } from './chunk.js';
import type { CorpusConfig } from './config.js';
import type { GraphEdge, GraphFile, GraphRelation } from './graphTypes.js';
import { type Viewer } from './redaction.js';
/** The form of an opaque id; a stored id has three parts (`<library>:<kind>:<name>`). */
export declare const OPAQUE_ID: RegExp;
export declare const WITHHELD_ENTITY = "This entity is withheld from this reader: its name holds something that is masked here, so neither its id nor what it names is shown.";
export interface ShieldedGraph {
    c: CorpusConfig;
    g: GraphFile;
    adj: Map<string, GraphRelation[]>;
}
export interface Shield {
    hidden(id: string): boolean;
    id(id: string): string;
    name(id: string, name: string): string;
    /** An excerpt of source text (an edge's evidence line, a passage's heading) as this reader may see it: guarded as part of the passage it was cut from, never on its own. */
    excerpt(piece: string, passageKey: string | undefined, source: string, heading?: boolean): string;
    edges(edges: GraphEdge[]): GraphEdge[];
}
/** `known`: the library's passages when the caller has built them (else they are read from the stored index). */
export declare function shieldOf(L: ShieldedGraph, store: string, viewer: Viewer, known?: Chunk[]): Shield;
