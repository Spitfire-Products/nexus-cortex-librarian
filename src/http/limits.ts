// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** A fixed-window request counter kept in memory: `hit(name)` says whether the caller may go on and, when not, after how many seconds. Used per key, per address and for failed sign-ins per address. */
export class RateLimiter {
  private buckets = new Map<string, { windowStart: number; count: number }>();
  constructor(private readonly limit: number, private readonly windowMs: number, private readonly now: () => number = Date.now, private readonly maxBuckets = 50_000) {}
  /** one request: `{ ok: true }`, or `{ ok: false, retryAfterSec }` (at least 1) when the window is used up */
  hit(name: string): { ok: true } | { ok: false; retryAfterSec: number } {
    const t = this.now(); let b = this.buckets.get(name);
    if (!b || t - b.windowStart >= this.windowMs) { if (this.buckets.size >= this.maxBuckets) this.sweep(t); b = { windowStart: t, count: 0 }; this.buckets.set(name, b); }
    b.count++;
    if (b.count > this.limit) return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.windowStart + this.windowMs - t) / 1000)) };
    return { ok: true };
  }
  /** has the caller already used up the window (without counting a request)? */
  full(name: string): boolean { const b = this.buckets.get(name); return !!b && this.now() - b.windowStart < this.windowMs && b.count >= this.limit; }
  private sweep(t: number): void { for (const [k, b] of this.buckets) if (t - b.windowStart >= this.windowMs) this.buckets.delete(k); if (this.buckets.size >= this.maxBuckets) this.buckets.clear(); }
}
