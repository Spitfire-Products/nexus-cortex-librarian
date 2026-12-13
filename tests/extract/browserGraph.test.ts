// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Graph purity of the browser entry: bundling src/extract/browser.ts for a browser must succeed and the output must hold no Node import of any kind; each format's reader must sit behind a dynamic import (a Word-only page never loads the PDF code). Bundling is not running: tests/extract/browser-run.mjs runs the bundle in a real browser.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ENTRY = path.resolve(__dirname, '../../src/extract/browser.ts');
let out: string; let meta: esbuild.Metafile;
beforeAll(async () => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-browser-graph-'));
  const r = await esbuild.build({ entryPoints: { index: ENTRY }, outdir: out, bundle: true, platform: 'browser', format: 'esm', target: 'es2022', splitting: true, chunkNames: 'chunks/[name]-[hash]', metafile: true, write: true, logLevel: 'silent', legalComments: 'none' });
  expect(r.errors).toEqual([]); meta = r.metafile;
}, 60_000);
afterAll(() => { fs.rmSync(out, { recursive: true, force: true }); });

const files = (): string[] => { const o: string[] = []; const walk = (d: string): void => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else o.push(p); } }; walk(out); return o; };

describe('browser entry graph', () => {
  it('bundles for a browser without errors and without a single external or node: import', () => {
    for (const [name, o] of Object.entries(meta.outputs)) for (const i of o.imports) {
      expect(i.external ?? false, `${name} imports ${i.path}`).toBe(false);
      expect(i.path.startsWith('node:'), `${name} imports ${i.path}`).toBe(false);
    }
    for (const input of Object.keys(meta.inputs)) {
      expect(/(^|\/)src\/extract\/(index|cache|registry)\.ts$/.test(input), `${input} is Node-only and must not be in the browser graph`).toBe(false);
      expect(input.startsWith('node:'), input).toBe(false);
    }
  });

  it('the output holds no node: import, no require of a Node built-in, no Buffer / fs / path import', () => {
    const builtins = builtinModules.filter((m) => !m.startsWith('_')).map((m) => m.replace(/[/]/g, '\\/'));
    const builtinRe = new RegExp(`(?:from|import|require)\\s*\\(?\\s*["'](?:node:[a-z_/]+|${builtins.join('|')})["']`);
    const js = files().filter((f) => f.endsWith('.js')); expect(js.length).toBeGreaterThan(5);
    for (const f of js) {
      const text = fs.readFileSync(f, 'utf8');
      expect(builtinRe.test(text), `${path.relative(out, f)} imports a Node built-in`).toBe(false);
      expect(/\bimport\s*\(\s*["']node:/.test(text), path.relative(out, f)).toBe(false);
      expect(/\brequire\s*\(\s*["'](fs|path|crypto|os|stream|buffer|zlib|child_process|util)["']\s*\)/.test(text), `${path.relative(out, f)} requires a Node built-in`).toBe(false);
    }
  });

  it('the package\'s own files in the graph use no Buffer, no node: module and no process outside a typeof guard', () => {
    const own = Object.keys(meta.inputs).filter((i) => !i.includes('node_modules') && /(^|\/)src\//.test(i)); expect(own.length).toBeGreaterThan(10);
    for (const i of own) {
      const code = fs.readFileSync(path.resolve(process.cwd(), i), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(/\bBuffer\b/.test(code), `${i} uses Buffer`).toBe(false);
      expect(/from\s+['"]node:/.test(code), `${i} imports node:`).toBe(false);
      expect(/\bsetImmediate\b/.test(code.replace(/typeof setImmediate === 'function'/g, '').replace(/setImmediate\(resolve\)/g, '')), `${i} uses setImmediate unguarded`).toBe(false);
      for (const m of code.matchAll(/\bprocess\b/g)) expect(code.slice(Math.max(0, m.index! - 8), m.index! + 18), `${i}: process outside a typeof guard`).toMatch(/typeof process|process\?\.versions|process\.version/);
    }
  });

  it('every `node:` string left in the output is a guarded runtime lookup (process.getBuiltinModule behind an isNode test in the PDF library), never an import', () => {
    const hits: string[] = [];
    for (const f of files().filter((x) => x.endsWith('.js'))) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (/["'`]node:[a-z/]+["'`]/.test(l)) hits.push(l.trim());
    for (const l of hits) expect(/getBuiltinModule\(/.test(l), l).toBe(true);
  });

  it('each format reader is reachable only through a dynamic import from the entry', () => {
    const entry = Object.entries(meta.outputs).find(([, o]) => o.entryPoint)![1];
    const dynamic = entry.imports.filter((i) => i.kind === 'dynamic-import').map((i) => i.path);
    const statics = entry.imports.filter((i) => i.kind === 'import-statement').map((i) => i.path);
    expect(dynamic.length).toBeGreaterThanOrEqual(4);   // docx, xlsx, pdf, csv
    const heavy = /node_modules\/(mammoth|unpdf|jszip|bluebird)\//;
    for (const s of statics) {
      const o = meta.outputs[s]!;
      expect(Object.keys(o.inputs).some((i) => heavy.test(i)), `static import ${s} pulls a reader library`).toBe(false);
    }
    const holders = (re: RegExp): number => Object.values(meta.outputs).filter((o) => Object.keys(o.inputs).some((i) => re.test(i))).length;
    expect(holders(/node_modules\/unpdf\//)).toBeGreaterThan(0); expect(holders(/node_modules\/mammoth\//)).toBeGreaterThan(0);
    // mammoth and unpdf live in different outputs: a Word page cannot load the PDF code
    const withBoth = Object.values(meta.outputs).filter((o) => Object.keys(o.inputs).some((i) => /node_modules\/mammoth\//.test(i)) && Object.keys(o.inputs).some((i) => /node_modules\/unpdf\//.test(i)));
    expect(withBoth).toEqual([]);
  });
});
