/** The one piece of vector arithmetic that the HTTP client (embed.ts) and the built-in embedder (embed/localEngine.ts) share. It lives here so neither imports the other. */
/** A copy of `v` scaled to length 1 (a zero vector stays zero). The sum of squares is taken in double precision over the single-precision values, as the service the stored vectors were compared with does. */
export declare function l2normalize(v: ArrayLike<number>): Float32Array;
