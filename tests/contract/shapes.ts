// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The comparison the contract tests use (the same rule as `shapeProblems` of contract.v1.test.ts, kept here so a second test file can use it without importing a test file): what is wrong with `actual` compared with `golden`.
// A key of the golden missing, or a value of another JSON type. Keys only in `actual` are fine. Arrays: not empty when the golden's is not, and the elements the golden has are compared one by one.
export function shapeProblems(g: unknown, a: unknown, at = '$'): string[] {
  const kind = (x: unknown): string => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
  if (kind(g) !== kind(a)) return [`${at}: was ${kind(g)}, is ${kind(a)}`];
  if (Array.isArray(g)) { const b = a as unknown[]; const out: string[] = []; if (g.length && !b.length) return [`${at}: was a list with elements, is empty`]; for (let i = 0; i < Math.min(g.length, b.length); i++) out.push(...shapeProblems(g[i], b[i], `${at}[${i}]`)); return out; }
  if (g && typeof g === 'object') { const o = a as Record<string, unknown>; return Object.keys(g as object).flatMap((k) => (k in o ? shapeProblems((g as Record<string, unknown>)[k], o[k], `${at}.${k}`) : [`${at}.${k}: missing`])); }
  return [];
}
