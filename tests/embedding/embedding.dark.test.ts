// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.6.1: the two `help` entries of the golden were updated, once, because `--help` did not list the `documents` verb and its flags (the `notes` of the golden file say so); nothing else in the golden was touched.
// DARK IDENTITY. With no `embedding` block, every output of the package is byte-identical to 0.2.8 except the one new `level:` line per library in `status` and `doctor` (S0): the CLI verbs (help, list, status,
// doctor, index, search, ask, eval, text and --json), and the MCP tools (the catalogue with every description and input schema, and one call of each read tool). The golden file was captured from the 0.2.8
// sources BEFORE any embedding code existed; the capture (darkCapture.ts) runs the same commands on the current sources.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../../src/version.js';
import { captureDark, withoutLevel, type Capture } from './darkCapture.js';
import { withoutPolicy } from '../redaction/withoutPolicy.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let now: Capture; let golden: Capture;
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-dark-'));
  golden = (JSON.parse(fs.readFileSync(path.join(pkg, 'tests/golden/dark-identity-0.2.8.json'), 'utf8')) as { output: Capture }).output;
  now = withoutPolicy(await captureDark(pkg, scratch, VERSION));
}, 120000);
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

describe('no embedding block: byte-identical to 0.2.8', () => {
  it('covers every verb and tool the golden covers', () => { expect(Object.keys(now)).toEqual(Object.keys(golden)); expect(Object.keys(golden).length).toBeGreaterThanOrEqual(36); });
  it('every output equals the golden once the S0 level line is taken out', () => {
    const stripped = withoutLevel(now);
    for (const k of Object.keys(golden)) expect(stripped[k], k).toBe(golden[k]);
  });
  it('the outputs that were NOT touched by S0 are equal as they are (no stripping needed)', () => {
    for (const k of Object.keys(golden)) if (!/: (status|doctor)/.test(k)) expect(now[k], k).toBe(golden[k]);
  });
  it('the MCP catalogue (names, descriptions, input schemas) is byte-identical: the harness pins these three tools', () => {
    expect(now['mcp: tools']).toBe(golden['mcp: tools']);
    const tools = (JSON.parse(now['mcp: tools']!) as { tools: Array<{ name: string }> }).tools.map((t) => t.name); expect(tools).toContain('corpus_list'); expect(tools).toContain('corpus_search'); expect(tools).toContain('corpus_answer');
  });
  it('search --json has no `note` and no new key without an embedding block', () => {
    for (const k of ['sgrep: search --json', 'nosgrep: search --json', 'sgrep: ask --json']) { const j = JSON.parse(now[k]!.split('--- stdout\n')[1]!.split('\n--- stderr')[0]!) as Record<string, unknown>; expect(j).not.toHaveProperty('note'); }
  });
});

describe('S0: one `level:` line per library in status and doctor', () => {
  it('status says level 1 with sgrep installed / absent, and "semantic search off" for a library that has it off', () => {
    expect(now['sgrep: status']).toContain('level: 1 (word matching + sgrep installed)');
    expect(now['sgrep: status']).toContain('level: 1 (word matching only: semantic search off for this library)');
    expect(now['nosgrep: status']).toContain('level: 1 (word matching only: sgrep absent)');
    const lines = (t: string) => t.split('\n').filter((l) => /^\s*level: /.test(l)); expect(lines(now['sgrep: status']!)).toHaveLength(2);   // one per library
  });
  it('doctor says level 1 with the probe result: sgrep ok, or word matching only because sgrep is absent', () => {
    expect(now['sgrep: doctor']).toContain('level: 1 (word matching + sgrep ok)');
    expect(now['nosgrep: doctor']).toContain('level: 1 (word matching only: sgrep absent)');
    expect(now['nosgrep: doctor']).toContain('level: 1 (word matching only: semantic search off for this library)');
  });
  it('the JSON of status and doctor carries level and levelNote per library, and nothing else is new', () => {
    const body = (k: string) => JSON.parse(now[k]!.split('--- stdout\n')[1]!.split('\n--- stderr')[0]!) as { libraries?: Array<Record<string, unknown>>; corpora?: Array<Record<string, unknown>> };
    for (const l of body('sgrep: status --json').libraries!) { expect(l['level']).toBe(1); expect(typeof l['levelNote']).toBe('string'); expect(l).not.toHaveProperty('neural'); }
    for (const c of body('sgrep: doctor --json').corpora!) { expect(c['level']).toBe(1); expect(typeof c['levelNote']).toBe('string'); expect(c).not.toHaveProperty('neural'); }
  });
});
