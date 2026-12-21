// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The command line with the built-in embedder: `index` builds the vectors, `index --verify-adopt` hands an index over, `doctor` and `status` say what is there and what is missing. The CLI runs as a child process
// (a bundle made here) and loads the REAL onnxruntime adapter against a stub `onnxruntime-node` package in the configured runtimeDir: no model file, no native code, no network.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { VECTORS_META } from '../../src/vectors.js';
import { wordsOf, writeModelDir, writeOrtStub } from './fakeLocal.js';
import { FIRE, LEXICAL, LOTO, makeFx, PARAPHRASE, PAYROLL, type Fx } from './fixture.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let scratch: string; let cliFile: string; let n = 0;
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-lcli-')); cliFile = path.join(scratch, 'cli.mjs');
  await esbuild.build({ entryPoints: [path.join(pkg, 'src/cli.ts')], outfile: cliFile, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent', banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
}, 60000);
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

const WORDS = wordsOf(FIRE, LOTO, PAYROLL, PARAPHRASE, LEXICAL);
function setup(runtime: 'stub' | 'none' = 'stub'): { f: Fx; modelDir: string } {
  const id = ++n; const modelDir = writeModelDir(path.join(scratch, `model-${id}`), WORDS, { staff: 'employee', muster: 'gather', siren: 'alarm' }); const rt = path.join(scratch, `rt-${id}`); fs.mkdirSync(rt, { recursive: true }); if (runtime === 'stub') writeOrtStub(rt);
  const f = makeFx(scratch, 'http://127.0.0.1:1/v1', { embedding: { provider: 'local', baseUrl: undefined, apiKeyEnv: undefined, model: 'fake-local', modelDir, modelFile: 'model.onnx', runtimeDir: rt, threads: 1, batch: 3, maxTokens: 64, semanticMin: 0 } });
  return { f, modelDir };
}
const cli = (f: Fx, args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> => new Promise((resolve) => {
  const p = spawn(process.execPath, [cliFile, ...args], { cwd: f.home, env: f.env }); let stdout = ''; let stderr = '';
  p.stdout.on('data', (d: Buffer) => { stdout += d; }); p.stderr.on('data', (d: Buffer) => { stderr += d; }); p.on('close', (status) => resolve({ status, stdout, stderr }));
});
const metaFile = (f: Fx): string => path.join(f.store, 'handbook', VECTORS_META);
const asService = (f: Fx): void => { const m = JSON.parse(fs.readFileSync(metaFile(f), 'utf8')) as Record<string, unknown>; for (const k of ['provider', 'runtime', 'modelFile', 'modelSha256', 'tokenizerSha256', 'pooling', 'maxTokens', 'precision']) delete m[k]; m['endpointHost'] = '127.0.0.1:9'; fs.writeFileSync(metaFile(f), JSON.stringify(m)); };

describe('nexus-librarian with the built-in embedder', () => {
  it('index builds the vectors in this process; search finds the paraphrase; status and doctor say what is there', async () => {
    const { f } = setup(); const a = await cli(f, ['index', 'handbook']); expect(a.status).toBe(0); expect(a.stdout).toMatch(/handbook: embedded 4 passages \(0 reused\) with fake-local, 4-d int8, \d+ ms/); expect(a.stderr).toMatch(/embedding \[3\/4\] passages/);
    const s = await cli(f, ['search', PARAPHRASE, '--json']); const j = JSON.parse(s.stdout) as { hits: Array<{ rel: string; via: string[] }>; note?: string }; expect(j.hits[0]).toMatchObject({ rel: 'fire.md', via: ['semantic'] }); expect(j.note).toBeUndefined();
    const st = await cli(f, ['status']); expect(st.stdout).toMatch(/neural embeddings ready: 4 of 4 passages \(fake-local, 4-d int8, in-process\); the model is not loaded here \(nexus-librarian doctor\)/);
    const d = await cli(f, ['doctor']); expect(d.status).toBe(0); expect(d.stdout).toMatch(/neural ok .*4 of 4 passages embedded \(fake-local, 4-d int8, in-process\)/); expect(d.stdout).toMatch(/runtime onnxruntime-node 1\.31\.1 at .*node_modules\/onnxruntime-node \(runtimeDir\)/); expect(d.stdout).toMatch(/level: 2/);
  });
  it('index --verify-adopt: adopted (exit 0) when the rows are the same, and the next search uses them', async () => {
    const { f } = setup(); await cli(f, ['index', 'handbook']); asService(f); const r = await cli(f, ['index', 'handbook', '--verify-adopt']);
    expect(r.status).toBe(0); expect(r.stdout).toBe('handbook: adopted 4 stored rows: all 4 sampled rows are identical to the ones the service made (lowest cosine 1). Only vectors.meta.json was rewritten; the vectors are as they were. Questions are now embedded inside this process.\n');
    expect(JSON.parse(fs.readFileSync(metaFile(f), 'utf8'))).toMatchObject({ provider: 'local', endpointHost: 'in-process', adoptedFrom: { endpointHost: '127.0.0.1:9' } }); const again = await cli(f, ['index', 'handbook', '--verify-adopt']); expect(again.stdout).toMatch(/already built by the built-in embedder \(adopted from 127\.0\.0\.1:9 on \d{4}-\d\d-\d\d\)/);
  });
  it('index --verify-adopt on a changed row: exit 1, nothing changed, the rebuild command named; without a library it asks for one (exit 3)', async () => {
    const { f } = setup(); await cli(f, ['index', 'handbook']); asService(f); const bin = path.join(f.store, 'handbook', 'vectors.bin'); const b = fs.readFileSync(bin); b[17] = (b[17]! + 30) & 0xff; fs.writeFileSync(bin, b); const before = fs.readFileSync(metaFile(f));
    const r = await cli(f, ['index', 'handbook', '--verify-adopt']); expect(r.status).toBe(1); expect(r.stdout).toMatch(/^handbook: 3 of 4 sampled rows are identical .* Nothing was changed\. Rebuild with nexus-librarian index handbook --force\.\n$/); expect(Buffer.compare(fs.readFileSync(metaFile(f)), before)).toBe(0);
    const none = await cli(f, ['index', '--verify-adopt']); expect(none.status).toBe(3); expect(none.stderr).toContain('--verify-adopt needs a library');
  });
  it('with no runtime installed, index and doctor name what is missing, where it looked, and the one fix line; search still answers on words with the fix in its note', async () => {
    const { f } = setup('stub'); await cli(f, ['index', 'handbook']); const rt = path.join(scratch, `rt-${n}`); fs.rmSync(path.join(rt, 'node_modules'), { recursive: true });   // (a folder this test made)
    const i = await cli(f, ['index', 'handbook', '--force']); expect(i.status).toBe(1); expect(i.stdout).toMatch(/handbook: neural embeddings not built: the ONNX runtime \(onnxruntime-node\) was not found; looked in: runtimeDir /); expect(i.stdout).toContain(`  Fix: run ONNXRUNTIME_NODE_INSTALL=skip npm install --prefix ${rt} onnxruntime-node@~1.31.0.`);
    const d = await cli(f, ['doctor']); expect(d.status).toBe(1); expect(d.stdout).toMatch(/neural error .*the ONNX runtime/); expect(d.stdout).toContain(`  fix: run ONNXRUNTIME_NODE_INSTALL=skip npm install --prefix ${rt} onnxruntime-node@~1.31.0`);
    const s = JSON.parse((await cli(f, ['search', LEXICAL, '--json'])).stdout) as { hits: Array<{ rel: string; via: string[] }>; note: string }; expect(s.hits[0]).toMatchObject({ rel: 'fire.md', via: ['bm25'] }); expect(s.note).toMatch(/the built-in embedder could not run: the ONNX runtime .* Fix: run ONNXRUNTIME_NODE_INSTALL=skip npm install --prefix /);
  });
  it('the help of a configuration with an embedding block lists --verify-adopt', async () => {
    const { f } = setup(); const h = await cli(f, ['--help']); expect(h.stdout).toMatch(/index <id> --verify-adopt\s+with "provider": "local": keep an index that was built through an embedding service/);
  });
});
