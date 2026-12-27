// COPIED from packages/redact/src/items.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** ONE ITEM PER MASKED PLACE, for a person at a page or for a text that is printed, and the approval of one item by two named people. */
import { sha256 } from './openers.js';
import type { DataClass } from './types.js';

export interface Item {
  /** made from the MASKED text, the place and the rule: never from what is hidden */ id: string;
  /** 1-based line of `start` */ line: number;
  /** offsets in the text given, in UTF-16 code units (JavaScript string indices) */ start: number; end: number;
  class: DataClass; kind: string;
  rule: { id: string; title: string; origin: 'default' | 'site' };
  /** can two named people approve it for printing? Never where the rules are sure it is a credential */ approvable: boolean;
  /** the lead-in that made this line read as a list: its line and what it is */ opener?: { line: number; kind: 'label' | 'heading' | 'sentence' };
}
export interface Approval { item: string; by_writer: string; by_publisher: string }
export interface Printed { item: string; line: number; start: number; end: number; by_writer: string; by_publisher: string }
export type NotAppliedReason = 'name_missing' | 'same_name' | 'unknown_item' | 'not_approvable' | 'malformed' | 'not_a_person' | 'withheld' | 'policy_not_usable';
export interface NotApplied { item: string; reason: NotAppliedReason }
export interface Approvals { printed: Printed[]; notApplied: NotApplied[] }

/** The id of the item at a place of a text whose masked form (before any approval) has this digest. `places` = every masked place with its rule, so that a text which only spells a placeholder where another hides a value has other ids. */
export const itemDigest = (masked: string, places: ReadonlyArray<readonly [number, number, string]>): string => sha256(JSON.stringify(['nexus.redaction-item/1', masked, places]));
export const itemId = (digest: string, line: number, start: number, end: number, rule: string): string => `it-${sha256(JSON.stringify([digest, line, start, end, rule])).slice(0, 32)}`;

const ITEM = /^it-[0-9a-f]{32}$/;
/** A name a reader can see: at least one letter or digit that is shown. */
const nameOf = (v: unknown): string | undefined => (typeof v === 'string' && v.length <= 500 && /[\p{L}\p{N}]/u.test(v.replace(/\p{Default_Ignorable_Code_Point}/gu, '')) ? v.trim() : undefined);
/** Two names are the same person's when their letters and digits are the same: case, spacing, punctuation, character width and every character that is neither a letter nor a digit do not count. */
const same = (a: string, b: string): boolean => { const n = (s: string): string => s.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase(); return n(a) === n(b); };
/** Only an id of this form is ever repeated back: anything else a caller puts there is not. */
const echo = (v: unknown): string => (typeof v === 'string' && ITEM.test(v) ? v : '');

/** What of a caller's `approved` can be applied: two non-empty names of two different people for one item. Everything else is reported with its reason. */
export function readApprovals(given: unknown): { usable: Approval[]; notApplied: NotApplied[] } {
  if (given === undefined) return { usable: [], notApplied: [] };
  if (!Array.isArray(given)) return { usable: [], notApplied: [{ item: '', reason: 'malformed' }] };
  const usable: Approval[] = []; const notApplied: NotApplied[] = [];
  for (const a of given as unknown[]) {
    const o = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>; const item = o['item'];
    if (typeof item !== 'string' || !item) { notApplied.push({ item: '', reason: 'malformed' }); continue; }
    const by_writer = nameOf(o['by_writer']); const by_publisher = nameOf(o['by_publisher']);
    if (by_writer === undefined || by_publisher === undefined) notApplied.push({ item: echo(item), reason: 'name_missing' });
    else if (same(by_writer, by_publisher)) notApplied.push({ item: echo(item), reason: 'same_name' });
    else if (!ITEM.test(item)) notApplied.push({ item: '', reason: 'unknown_item' });
    else usable.push({ item, by_writer, by_publisher });
  }
  return { usable, notApplied };
}
