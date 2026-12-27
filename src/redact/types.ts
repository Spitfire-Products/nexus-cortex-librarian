// COPIED from packages/redact/src/types.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** The shared shapes. No shape that leaves `scan` or `guard` as a report ever holds a matched value. */

/** secret = something that opens a door; personal = about a particular person; sensitive = business information the deployment says must be limited (declared, never guessed). */
export type DataClass = 'secret' | 'personal' | 'sensitive';

/** What happens to a finding at a point, from the loosest to the strictest. */
export type Action = 'allow' | 'tokenise' | 'mask' | 'block' | 'refuse';

/** The rows of the actions table (README "Where each action applies"). `model` is not a row: it becomes `hosted` or `local` from the destination. */
export type PointName = 'ingest' | 'index' | 'hosted' | 'local' | 'person' | 'published' | 'log' | 'agent' | 'terminal' | 'fixture';
export type Point = PointName | 'model';

/** Where a model request goes. LOCAL only when `inProcess`, or the url's host:port is listed in the policy's `localModels`. A loopback or private address alone is NOT local. */
export interface Destination { url?: string; inProcess?: boolean }

/** A document a text was cut from. `document` is kept as long as the object is (its reading is done once and remembered on it); `from` = a place in it at or before which the text does not begin. */
export interface Within { document: { readonly text: string }; from: number; /** this document is a reconstruction, not the file itself: it is not read for a person at the command line */ rebuilt?: true }

/** What is known about the text being looked at. */
export interface ScanContext {
  /** the library it is from */ library?: string;
  /** its path inside the library */ path?: string;
  /** its folder inside the library (default: from `path`) */ folder?: string;
  /** the headings above it */ headings?: readonly string[];
  /** the document this text was cut from, to be read WHOLE: what that reading masks in the lines of this text is masked here too. A passage then never masks less than its whole document. Nothing of the document is returned */ within?: readonly Within[];
  /** what stood ABOVE this text in its document and was cut from it: a lead-in line, a table's header row. Read with the text, never part of it */ above?: string;
  department?: string;
  documentClass?: string;
  /** the text is ONE cell or value under this column header */ column?: string;
  /** the library itself says nothing of it may go to a hosted model (`"sensitive": true`): the whole text is blocked there, and no exception lifts it */ librarySensitive?: boolean;
}

/** One thing found: where it is and which rule found it. Never the value. */
export interface Finding {
  class: DataClass;
  kind: string;
  rule: string;
  start: number;
  end: number;
  /** only for a finding of a policy label */ label?: string;
  /** only for a label that a PROJECT file added: no exception applies to it */ fromProject?: true;
  /** only for a span kept because 0.14.0 masked it (guard.ts): it is acted on, whatever `actionFor` would say of its rule */ released?: true;
  /** only for a span of a site rule: it is masked for every reader, whatever `actionFor` would say of its class */ site?: true;
}

/** Counts by class and kind. */
export type ClassCounts = Partial<Record<DataClass, Record<string, number>>>;
export interface Counts { masked: ClassCounts; blocked: number }
