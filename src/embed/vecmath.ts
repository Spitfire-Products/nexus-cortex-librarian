// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The one piece of vector arithmetic that the HTTP client (embed.ts) and the built-in embedder (embed/localEngine.ts) share. It lives here so neither imports the other. */

/** A copy of `v` scaled to length 1 (a zero vector stays zero). The sum of squares is taken in double precision over the single-precision values, as the service the stored vectors were compared with does. */
export function l2normalize(v: ArrayLike<number>): Float32Array {
  const out = new Float32Array(v.length); let n = 0; for (let i = 0; i < v.length; i++) { out[i] = v[i]!; n += out[i]! * out[i]!; }
  n = Math.sqrt(n); if (n > 0) for (let i = 0; i < out.length; i++) out[i] = out[i]! / n;
  return out;
}
