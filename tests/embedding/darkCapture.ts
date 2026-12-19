// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Dark-identity capture: the complete output of the CLI verbs and the MCP tools for a fixed synthetic fixture, with timings, temporary paths, time stamps and the version
// normalised. `tests/golden/dark-identity-0.2.8.json` was captured from the 0.2.8 sources BEFORE the embedding work; embedding.dark.test.ts runs the same capture on the
// current sources and requires the identical result apart from the `level` line / key that `status` and `doctor` gained (S0).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const w = (p: string, s: string): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const FIRE = '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.\n\n## Roll call\nThe floor warden counts everyone at the assembly point and reports missing names to the incident controller.\n';
const LOTO = '# Lockout tagout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.\n';
const PAYROLL = '# Payroll\n\n## Overtime approval\nOvertime beyond ten hours a week needs the written approval of the department head before the payroll cut-off on Thursday.\n';
const CASES = 'where do employees gather when the alarm sounds\tfire.md\nisolate the electrical supply before servicing the press\tloto.md\nrecipe for sourdough bread with rye flour\t-\n';

export interface Capture { [name: string]: string }

/** Build the CLI bundle of `pkg` (src/cli.ts) into `scratch`, create the fixture and capture every verb. `version` is replaced by <VERSION> in the output. */
export async function captureDark(pkg: string, scratch: string, version: string): Promise<Capture> {
  const real = fs.realpathSync(scratch);
  const cliFile = path.join(real, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
  const home = path.join(real, 'home'); const handbook = path.join(home, 'handbook'); const notes = path.join(home, 'notes');
  w(path.join(handbook, 'fire.md'), FIRE); w(path.join(handbook, 'loto.md'), LOTO); w(path.join(notes, 'payroll.md'), PAYROLL); w(path.join(home, 'cases.tsv'), CASES);
  w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), corpora: [{ id: 'handbook', title: 'Handbook', paths: [handbook] }, { id: 'notes', paths: [notes], semantic: false }] }));
  const sgrepOk = path.join(real, 'sgrep-ok'); w(sgrepOk, `#!/bin/sh\necho '[{"path":"fire.md","start":1,"end":6,"scores":{"semantic":0.9}},{"path":"loto.md","start":1,"end":3,"scores":{"semantic":0.8}}]'\n`); fs.chmodSync(sgrepOk, 0o755);
  const envOk = { HOME: home, PATH: process.env.PATH ?? '', SGREP: sgrepOk } as NodeJS.ProcessEnv;
  const envNone = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(real, 'no-such-sgrep') } as NodeJS.ProcessEnv;
  const norm = (s: string): string => s.split(real).join('<TMP>').split(version).join('<VERSION>')
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z/g, '<ISO>').replace(/\s+\d+ ms\b/g, ' <N> ms').replace(/"ms": \d+/g, '"ms": 0');
  const out: Capture = {};
  const run = (name: string, env: NodeJS.ProcessEnv, args: string[]): void => {
    const r = spawnSync(process.execPath, [cliFile, ...args], { cwd: home, env, encoding: 'utf8', timeout: 30000 });
    out[name] = norm(`exit ${r.status}\n--- stdout\n${r.stdout}\n--- stderr\n${r.stderr}`);
  };
  const Q = 'where do employees gather when the alarm sounds';
  for (const [tag, env] of [['sgrep', envOk], ['nosgrep', envNone]] as Array<[string, NodeJS.ProcessEnv]>) {
    run(`${tag}: help`, env, ['--help']);
    run(`${tag}: list`, env, ['list']);
    run(`${tag}: status`, env, ['status']);
    run(`${tag}: status --json`, env, ['status', '--json']);
    run(`${tag}: doctor`, env, ['doctor', '--all']);
    run(`${tag}: doctor --json`, env, ['doctor', '--all', '--json']);
    run(`${tag}: doctor handbook`, env, ['doctor', '--corpus', 'handbook']);
    run(`${tag}: index`, env, ['index']);
    run(`${tag}: search --json`, env, ['search', Q, '--json']);
    run(`${tag}: search`, env, ['search', Q]);
    run(`${tag}: search -k 2 --all --json`, env, ['search', 'overtime approval department head', '-k', '2', '--all', '--json']);
    run(`${tag}: search nothing --json`, env, ['search', 'recipe for sourdough bread with rye flour', '--json']);
    run(`${tag}: ask --json`, env, ['ask', Q, '--json']);
    run(`${tag}: ask`, env, ['ask', Q]);
    run(`${tag}: eval`, env, ['eval', path.join(home, 'cases.tsv'), '-k', '4']);
  }
  // the MCP tools, in process (no worker thread): the tool catalogue (names, descriptions, input schemas) and one call of each read tool
  const { createLibrarianMCP } = await import('../../src/mcp.js');
  const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(undefined, { env: { ...envOk, LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv, workerFile: null }); const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    out['mcp: tools'] = JSON.stringify(await client.listTools(), null, 2);
    const text = async (name: string, args: Record<string, unknown>): Promise<string> => { const r = await client.callTool({ name, arguments: args }) as { content: Array<{ text: string }> }; return norm(r.content[0]!.text); };
    out['mcp: corpus_list'] = await text('corpus_list', { cwd: home });
    out['mcp: corpus_search'] = await text('corpus_search', { query: Q, cwd: home });
    out['mcp: corpus_search all lexical'] = await text('corpus_search', { query: 'overtime approval department head', all: true, lexical: true, k: 3, cwd: home });
    out['mcp: corpus_answer'] = await text('corpus_answer', { query: Q, cwd: home });
    out['mcp: corpus_answer nothing'] = await text('corpus_answer', { query: 'recipe for sourdough bread with rye flour', cwd: home });
  } finally { await client.close(); await server.close(); }
  return out;
}

/** The keys and lines the level report adds to `status` and `doctor`: the retrieval level (0.3.0) and, from 0.8.0, how answers are made, what is not configured and the next step, per library and for the install. */
const LEVEL_KEYS = ['level', 'levelNote', 'answerLeg', 'notConfigured', 'nextLevel', 'levelSummary'];
const LEVEL_LINE = /^\s*(level: \d |answer: |not configured: |next level: |This install: )/;
/** The output of the current sources with the level-report additions removed: `level: ...` lines in the text of status / doctor, the keys listed above in their JSON. */
export function withoutLevel(c: Capture): Capture {
  const o: Capture = {};
  for (const [k, v] of Object.entries(c)) {
    if (!/: (status|doctor)/.test(k)) { o[k] = v; continue; }
    if (/--json/.test(k)) {
      const i = v.indexOf('--- stdout\n') + '--- stdout\n'.length; const j = v.indexOf('\n--- stderr\n'); const body = v.slice(i, j);
      const strip = (x: unknown): unknown => Array.isArray(x) ? x.map(strip) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([key]) => !LEVEL_KEYS.includes(key)).map(([key, val]) => [key, strip(val)])) : x;
      o[k] = v.slice(0, i) + JSON.stringify(strip(JSON.parse(body)), null, 2) + '\n' + v.slice(j); continue;
    }
    o[k] = v.split('\n').filter((l) => !LEVEL_LINE.test(l)).join('\n');
  }
  return o;
}
