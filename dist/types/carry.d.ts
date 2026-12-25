/** WHAT STOOD ABOVE A PASSAGE. The splitter cuts a long section at paragraph breaks (chunk.ts), so a list can be parted from its "Passwords:" line and rows from their table's header. The redaction rules must not judge such
 *  a passage on its own: this reads the passages before it in the same file, back to the nearest heading, and gives the lead-in (while the block it introduces is still open, by the rules' own `endsBlock`), the shape of that
 *  block, whether a label's reach goes on beyond its block, and the table header it was cut from. It works on the stored passages (no re-index: a library indexed by an earlier version is covered), once per passage per process, and only for a passage that does not begin with
 *  a heading or a lead-in of its own. The heading path is in the passage's context already. */
import type { Chunk } from './chunk.js';
/** The symbol under which a hit carries it (a symbol: no output, no JSON and no comparison of the public fields changes). */
export declare const ABOVE: unique symbol;
/** `chunks`: the library's passages in the order the index holds them (file by file, top to bottom). undefined = nothing above matters. Where 0.14.0 put something else above the passage (releasedCarry.ts), that follows
 *  the mark `AS_RELEASED`, so that what it masked for a model stays masked (the rules' guard.ts). */
export declare function aboveOf(chunks: Chunk[], chunk: Chunk): string | undefined;
