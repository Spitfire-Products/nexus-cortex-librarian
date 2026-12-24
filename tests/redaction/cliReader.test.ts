// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Who the command line takes its reader to be. Every run here is PIPED (no terminal). A pipe alone decides nothing: it is a person, as before the upgrade. An agent is one only on evidence: the harness's stamp on tool
// processes (which nothing overrides), `--reader agent`, or NEXUS_LIBRARIAN_READER=agent. The model is a capture server on 127.0.0.1; all values are invented. With nothing to find, stdout and stderr are byte-identical
// to a build of the same command line with the guard switched off.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SECRET = 'Vq7-harbor-lamp'; const PHONE = '020 7946 0583';
const ACCESS = `# Control room access\n\n## Getting in\nThe press shop control room is locked outside the shift. Password: ${SECRET}\nCall the duty engineer, Tel: ${PHONE}.\n`;
const CLEAN = '# Lockout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and verify zero energy with the test meter. Torque 165 Nm, part 104-22-3310, PIN 104.\n';
const Q = 'press shop control room password';

let tmp: string; let port = 0; let chats: string[] = []; let cli: string; let unguarded: string; let secretHome: string; let cleanHome: string; let cleanSensitiveHome: string;
const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { chats.push(b); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'Ask the duty engineer [1].' } }] })); }); });

function world(name: string, text: string, sensitive: boolean): string {
  const home = path.join(tmp, name); const docs = path.join(home, 'docs');
  fs.mkdirSync(docs, { recursive: true }); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(docs, 'a.md'), text);
  fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: path.join(home, 'store'), answer: { provider: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'fake-chat' }, corpora: [{ id: 'handbook', title: 'Handbook', paths: [docs], ...(sensitive ? { sensitive: true } : {}) }] }));
  return home;
}
const run = (file: string, home: string, args: string[], env: Record<string, string> = {}): Promise<{ status: number | null; out: string; err: string }> => new Promise((resolve) => {
  const p = spawn(process.execPath, [file, ...args], { cwd: home, env: { HOME: home, PATH: process.env['PATH'] ?? '', SGREP: path.join(home, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1', ...env } });
  let out = ''; let err = ''; p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err += c; }); p.on('close', (status) => resolve({ status, out, err }));
});
const banner = { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' };
const common = { bundle: true, platform: 'node' as const, format: 'esm' as const, target: 'node20', logLevel: 'silent' as const, absWorkingDir: pkg, banner };

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-reader-'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())); port = (server.address() as { port: number }).port;
  cli = path.join(tmp, 'cli.mjs'); unguarded = path.join(tmp, 'unguarded.mjs');
  await esbuild.build({ ...common, entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cli });
  // the same command line with the guard off (the test-only seam): what the package printed before the guard existed
  const off = path.join(tmp, 'off.mjs'); fs.writeFileSync(off, `import { redactionOffForTests } from ${JSON.stringify(path.join(pkg, 'src/redaction.ts'))};\nredactionOffForTests(true);\n`);
  const entry = path.join(tmp, 'entry.mjs'); fs.writeFileSync(entry, `import ${JSON.stringify(off)};\nimport ${JSON.stringify(path.join(pkg, 'src/cli.ts'))};\n`);
  await esbuild.build({ ...common, entryPoints: [entry], outfile: unguarded, nodePaths: [path.join(pkg, '../../node_modules')] });
  secretHome = world('secret', ACCESS, true); cleanHome = world('clean', CLEAN, false); cleanSensitiveHome = world('clean-sensitive', CLEAN, true);
}, 120000);
afterAll(async () => { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('a piped run with no evidence of an agent: a person, as before', () => {
  it('a sensitive library answers: passages printed, the model asked under the old rule; secrets masked, personal details shown', async () => {
    chats = [];
    const s = await run(cli, secretHome, ['search', Q]); const a = await run(cli, secretHome, ['ask', Q, '--json']);
    expect(s.status, s.err).toBe(0); expect(a.status, a.err).toBe(0);
    expect(s.out).toContain('locked outside the shift'); expect(s.out).toContain(PHONE); expect(s.out).not.toContain(SECRET); expect(s.out).toContain('[SECRET:password]');
    const j = JSON.parse(a.out) as { answer: { mode: string }; hits: unknown[]; redaction: { sentence: string } };
    expect(j.answer.mode).toBe('model'); expect(j.hits.length).toBeGreaterThan(0); expect(a.out).toContain(PHONE); expect(a.out).not.toContain(SECRET);
    expect(chats).toHaveLength(1); expect(chats[0]).not.toContain(SECRET); expect(chats[0]).not.toContain(PHONE);   // (the unlisted endpoint is masked like a hosted model)
    expect(j.redaction.sentence).toMatch(/masked/); expect(s.out).toMatch(/masked \(built-in policy\)/);
  });
});

describe('where a sensitive library lies', () => {
  it('`list`, `status`, `scope` and `doctor` tell an agent the id and that it is sensitive, never the folder; a person sees it as before', async () => {
    // a set-up library (it has a `root`): that is what `status` and `scope` print
    const home = world('rooted', ACCESS, true); const docs = path.join(home, 'docs'); const file = path.join(home, '.cortex', 'corpora.json');
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8')) as { corpora: Array<Record<string, unknown>> }; cfg.corpora[0]!['root'] = docs; fs.writeFileSync(file, JSON.stringify(cfg));
    for (const cmd of [['list'], ['status'], ['status', '--json'], ['scope'], ['scope', '--json'], ['doctor'], ['doctor', '--json']]) {
      for (const [args, env] of [[[], { CORTEX_TOOL_PARENT_DEPTH: '1' }], [['--reader=agent'], {}], [[], { NEXUS_LIBRARIAN_READER: 'agent' }]] as Array<[string[], Record<string, string>]>) {
        const r = await run(cli, home, [...cmd, '--all', ...args], env);
        expect(r.out + r.err, cmd.join(' ')).not.toContain(docs); expect(r.out, cmd.join(' ')).toContain('handbook'); expect(r.out, cmd.join(' ')).toContain('sensitive');
      }
    }
    for (const cmd of [['list'], ['status'], ['scope'], ['doctor']]) expect((await run(cli, home, [...cmd, '--all'])).out, cmd.join(' ')).toContain(docs);
    // the same for a search from outside the library: what was not searched is named without its folder
    const outside = await run(cli, home, ['search', Q, '--json', '--reader=agent']); const person = await run(cli, home, ['search', Q, '--json']);
    expect((JSON.parse(outside.out) as { notSearched: unknown[] }).notSearched).toEqual([{ id: 'handbook', sensitive: true }]); expect(outside.out + outside.err).not.toContain(docs); expect(person.out).toContain(docs);
  }, 120000);
});

describe('an agent, on evidence', () => {
  const nothing = async (args: string[], env: Record<string, string>): Promise<void> => {
    chats = [];
    const s = await run(cli, secretHome, ['search', Q, ...args], env); const a = await run(cli, secretHome, ['ask', Q, ...args], env); const j = await run(cli, secretHome, ['search', Q, '--json', ...args], env);
    expect(s.status, s.err).toBe(0); expect(a.status, a.err).toBe(0); expect(j.status, j.err).toBe(0);
    for (const out of [s.out, a.out]) { expect(out).not.toContain('locked outside the shift'); expect(out).not.toContain(SECRET); expect(out).not.toContain(PHONE); expect(out).toMatch(/withheld from this reader .*an agent does not get them/); }
    expect((JSON.parse(j.out) as { hits: unknown[] }).hits).toEqual([]); expect(j.out).not.toContain(PHONE);
    expect(chats).toEqual([]);
  };
  it('the harness stamp (any value, also 0)', async () => { await nothing([], { CORTEX_TOOL_PARENT_DEPTH: '0' }); await nothing([], { CORTEX_TOOL_PARENT_DEPTH: '2' }); });
  it('--reader agent', async () => { await nothing(['--reader', 'agent'], {}); });
  it('NEXUS_LIBRARIAN_READER=agent', async () => { await nothing([], { NEXUS_LIBRARIAN_READER: 'agent' }); });
  it('the stamp wins over --reader person and over NEXUS_LIBRARIAN_READER=person', async () => {
    await nothing(['--reader', 'person'], { CORTEX_TOOL_PARENT_DEPTH: '0' }); await nothing([], { CORTEX_TOOL_PARENT_DEPTH: '1', NEXUS_LIBRARIAN_READER: 'person' });
  });
  it('without the stamp --reader person wins over the variable; a value that is neither is a usage error that prints nothing', async () => {
    const p = await run(cli, secretHome, ['search', Q, '--reader', 'person'], { NEXUS_LIBRARIAN_READER: 'agent' }); expect(p.out).toContain(PHONE);
    for (const [args, env] of [[['--reader', 'robot'], {}], [['--reader'], {}], [[], { NEXUS_LIBRARIAN_READER: 'robot' }]] as Array<[string[], Record<string, string>]>) {
      const r = await run(cli, secretHome, ['search', Q, ...args], env); expect(r.status).toBe(2); expect(r.err).toMatch(/must be agent or person/); expect(r.out).toBe('');
    }
  });
});

describe('nothing to find: the output of a piped run is what it was', () => {
  it('stdout and stderr are byte-identical with the guard off, for search and ask, text and --json, a sensitive library too', async () => {
    const dark = await run(unguarded, secretHome, ['search', Q, '--reader', 'agent']); expect(dark.out).toContain(SECRET);   // the comparison build really has no guard
    let compared = 0;
    for (const home of [cleanHome, cleanSensitiveHome]) for (const args of [['search', 'isolate the press'], ['search', 'isolate the press', '--json'], ['ask', 'isolate the press before servicing'], ['ask', 'isolate the press before servicing', '--json']]) {
      await run(unguarded, home, args);   // (the first run of a library also builds its index)
      chats = []; const before = await run(unguarded, home, args); const sentBefore = [...chats];
      chats = []; const after = await run(cli, home, args);
      expect(before.status, before.err).toBe(0); expect(after).toEqual(before); expect(chats).toEqual(sentBefore); expect(after.out).not.toContain('redaction'); expect(after.out).toContain('Isolating energy'); compared++;
    }
    expect(compared).toBe(8);
  }, 120000);
});
