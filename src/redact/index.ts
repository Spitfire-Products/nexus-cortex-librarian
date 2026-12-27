// COPIED from packages/redact/src/index.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** The redaction module: one definition of what is secret, personal or sensitive and of what happens to it at each point. Pure functions with no `node:` import (they run in a browser and in a Worker);
 *  reading the policy FILES is the `node` entry (node.ts). It does not promise to find everything: see the README. */
export { scan, AS_RELEASED, type ScanOptions } from './scan.js';
export { guard, resolvePoint, notice, createTokenMap, Tally, emptyCounts, isQuiet, type GuardOptions, type GuardResult, type TokenMap, type RedactionNotice } from './guard.js';
export {
  POLICY_SCHEMA, CLASSES, POINTS, STRICTNESS, DEFAULT_ACTIONS, stricter, defaultPolicy, invalidPolicy, policyProblems, usesExtensions, buildPolicy, isLocalDestination, hostedAllowed, actionFor,
  type Policy, type PolicyFile, type Label, type LabelMatch, type Exception, type ActionTable,
} from './policy.js';
export type { Opener, OpenerKind, Clearance, Cleared } from './openers.js';
export { listRules, ruleIdOf, ruleNamed, canDisableRule, DEFAULT_RULE_IDS, type RuleInfo } from './catalogue.js';
export { readApprovals, type Item, type Approval, type Approvals, type Printed, type NotApplied, type NotAppliedReason } from './items.js';
export { siteRuleProblem, SITE_LIMITS, type SiteRule, type DisabledDefault } from './site.js';
export { RULES_VERSION, luhnOk, ibanOk, headingLabel, keyLabel, leadLabel, leadInLine, endsBlock, CUT, firstWord, setextDepth, type Allow, type Block, type LabelTier } from './rules.js';
export { normalizeHeader, headerClass, dataRow, delimitedHeader, type HeaderClass } from './structure.js';
export type { Action, ClassCounts, Counts, DataClass, Destination, Finding, Point, PointName, ScanContext, Within } from './types.js';
