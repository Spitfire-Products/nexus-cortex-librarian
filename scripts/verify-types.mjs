#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `npm run verify:types`: proves the declarations really ship and really work. It (1) packs the package WITHOUT running its scripts (so the dist/ you built is what is packed) and checks `npm pack --json` lists the .d.ts files the
// `types` field and the `exports` map point at, and none of the tests; (2) makes a scratch TypeScript project in a temporary directory, installs the tarball into it (`npm init -y`, then `npm install --prefix <that directory>`; npm
// reads the registry for the package's dependencies and the peers, nothing is sent anywhere) together with TypeScript and @types/node, and (3) compiles a small consumer with `tsc --noEmit` under `strict`, for three resolution
// modes (nodenext, bundler, and the old "node" that only reads the `types` field), with and without skipLibCheck. The consumer also carries `@ts-expect-error` lines: they fail the compile if a type is really `any`.
// Run `npm run build` first. Exit code 0 = everything passed. Nothing is written inside the package.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const fail = (m) => { console.error(`[verify:types] FAIL: ${m}`); process.exitCode = 1; throw new Error(m); };
const run = (cmd, args, cwd, label) => { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); if (r.status !== 0) fail(`${label}: exit ${r.status}\n${(r.stdout || '').slice(-3000)}\n${(r.stderr || '').slice(-3000)}`); return r.stdout; };
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-types-'));
try {
  // 1. what npm would publish
  if (!fs.existsSync(path.join(pkgDir, 'dist', 'types', 'index.d.ts'))) fail('dist/types/index.d.ts is missing: run `npm run build` first');
  const packDir = path.join(scratch, 'pack'); fs.mkdirSync(packDir);
  const listed = JSON.parse(run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', packDir], pkgDir, 'npm pack'))[0];
  const files = listed.files.map((f) => f.path); const dts = files.filter((f) => f.endsWith('.d.ts'));
  const need = [...new Set([pkg.types, pkg.exports['.'].types, pkg.exports['./extract'].types])].map((f) => f.replace(/^\.\//, ''));
  for (const f of need) if (!files.includes(f)) fail(`npm pack does not list ${f}`);
  for (const f of ['dist/types/api.d.ts', 'dist/types/errors.d.ts', 'dist/types/allow.d.ts']) if (!files.includes(f)) fail(`npm pack does not list ${f}`);
  if (files.some((f) => /(^|\/)tests?\//.test(f) || /\.test\./.test(f))) fail('the tarball contains tests');
  console.log(`[verify:types] npm pack lists ${dts.length} .d.ts files (${need.join(', ')} among them), ${files.length} files in all`);
  const tarball = path.join(packDir, listed.filename);

  // 2. a scratch consumer
  const app = path.join(scratch, 'app'); fs.mkdirSync(app);
  run('npm', ['init', '-y'], app, 'npm init');
  const pj = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')); pj.type = 'module'; fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));
  run('npm', ['install', '--prefix', app, tarball, 'typescript@5', '@types/node@22', '--no-audit', '--no-fund', '--loglevel', 'error'], app, 'npm install');
  const consumer = `import { createLibrarian, CONTRACT_VERSION, LibrarianError, type LibrarianHit, type SearchResult, type LibraryInfo, type OpenTarget, type RefreshResult, type DoctorResult, type LibrarianErrorCode, type LibrarianOptions } from '@nexus-cortex/librarian';
const v: 1 = CONTRACT_VERSION; void v;
const options: LibrarianOptions = { allowedCorpora: ['sales'], configFile: '/srv/libraries.json', sgrepPath: '/srv/bin/sgrep', isolated: true };
const librarian = createLibrarian(options);
export async function main(): Promise<string[]> {
  const found: SearchResult = await librarian.search('discount approval', { k: 3, dedupe: 'stem', filter: { corpora: ['sales'] } });
  const hit: LibrarianHit | undefined = found.hits[0];
  const out: string[] = found.searched.concat(found.notSearched);
  if (hit) {
    const target: OpenTarget = librarian.open(hit); out.push(target.path, target.hint, hit.docKey, hit.rel, hit.text, hit.heading);
    const page: number | undefined = hit.loc?.page; const end: number | undefined = hit.loc?.pageEnd; const also: string[] | undefined = hit.alsoIn; void page; void end; void also;
    const via: Array<'bm25' | 'semantic'> = hit.via; void via;
    // @ts-expect-error a hit has no such field
    void hit.nonexistent;
    // @ts-expect-error corpus is a string
    const bad: number = hit.corpus; void bad;
  }
  const libs: LibraryInfo[] = await librarian.list(); const r: RefreshResult = await librarian.refresh('sales'); const d: DoctorResult = await librarian.doctor();
  out.push(String(libs.length), String(r.unreadable), String(d.ok), d.sgrep.binary ?? '');
  // reading scanned pages (0.7.0): every field is optional, the contract version stays 1
  const pr = r.pageRead; if (pr) { const st: 'on' | 'refused' | 'invalid' = pr.state; const sent: number = pr.sent; const ras: 'present' | 'absent' = pr.rasteriser; const why: string | undefined = pr.reason; void st; void sent; void ras; void why; }
  const vis = libs[0]?.vision; if (vis) { const vs: 'off' | 'on' | 'refused' | 'invalid' = vis.state; const host: string | undefined = vis.host; const priv: boolean | undefined = vis.private; void vs; void host; void priv; }
  const dv = d.corpora[0]?.vision; if (dv) { const ds: 'off' | 'configured' | 'ready' | 'unreachable' | 'refused' | 'invalid' = dv.state; const would: number = dv.pages.wouldSend; void ds; void would; }
  const readBy: string | undefined = found.hits[0]?.loc?.readBy; const ocr: boolean | undefined = found.hits[0]?.loc?.ocr; void readBy; void ocr;
  const a = await librarian.answer('x'); const mode: 'extractive' | 'model' = a.answer.mode; void mode;
  try { await librarian.search('x'); } catch (e) { if (e instanceof LibrarianError) { const c: LibrarianErrorCode = e.code; void c; } }
  // @ts-expect-error unknown dedupe mode
  await librarian.search('x', { dedupe: 'folder' });
  // @ts-expect-error refresh needs an id
  await librarian.refresh();
  return out;
}
`;
  fs.writeFileSync(path.join(app, 'index.ts'), consumer);
  fs.writeFileSync(path.join(app, 'extract.ts'), "import { extractBytes, type ExtractResult } from '@nexus-cortex/librarian/extract';\nexport const f = async (b: Uint8Array): Promise<ExtractResult> => extractBytes({ name: 'a.docx', bytes: b });\n");
  const tsc = path.join(app, 'node_modules', '.bin', 'tsc');
  const modes = [
    { name: 'nodenext, skipLibCheck off', c: { module: 'nodenext', moduleResolution: 'nodenext', skipLibCheck: false }, files: ['index.ts', 'extract.ts'] },
    { name: 'nodenext, skipLibCheck on', c: { module: 'nodenext', moduleResolution: 'nodenext', skipLibCheck: true }, files: ['index.ts', 'extract.ts'] },
    { name: 'bundler, skipLibCheck off', c: { module: 'esnext', moduleResolution: 'bundler', skipLibCheck: false }, files: ['index.ts', 'extract.ts'] },
    { name: 'node (types field only), skipLibCheck on', c: { module: 'esnext', moduleResolution: 'node', skipLibCheck: true }, files: ['index.ts'] },
  ];
  for (const m of modes) {
    // with skipLibCheck off the compiler also checks the MCP SDK's own declarations (a peer this package's createLibrarianMCP type refers to), and those use the DOM type HeadersInit: add the DOM lib there, as any project that uses the SDK does
    const lib = m.c.skipLibCheck ? ['es2022'] : ['es2022', 'dom'];
    fs.writeFileSync(path.join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'es2022', lib, types: ['node'], ...m.c }, files: m.files }, null, 2));
    run(tsc, ['--noEmit', '-p', 'tsconfig.json'], app, `tsc (${m.name})`);
    console.log(`[verify:types] consumer compiles under strict: ${m.name}`);
  }
  console.log('[verify:types] OK');
} finally { fs.rmSync(scratch, { recursive: true, force: true }); }
