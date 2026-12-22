// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.12.1: a relative `modelDir` (embedding and rerank blocks) is taken from the folder of the CONFIGURATION FILE that names it, not from the directory the process runs in. An absolute path is left as written and
// `~/` is the home directory. A configuration built by a program (no file) still has to give an absolute path.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, loadConfigFile, type LibrarianConfig } from '../../src/config.js';
import { resolveEmbedding } from '../../src/embed.js';
import { resolveRerank } from '../../src/rerank.js';

let scratch: string; let home: string; let project: string; let elsewhere: string; let n = 0;
beforeAll(() => {
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-mdir-'))); home = path.join(scratch, 'home'); project = path.join(scratch, 'project'); elsewhere = path.join(scratch, 'elsewhere');
  for (const d of [path.join(home, '.cortex'), path.join(project, '.cortex'), elsewhere]) fs.mkdirSync(d, { recursive: true });
});
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({ HOME: home, ...extra });
const emb = (modelDir: string) => ({ provider: 'local', model: 'm', modelDir });
const file = (doc: Record<string, unknown>, at = path.join(scratch, `cfg${++n}`, 'corpora.json')): string => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(doc)); return at; };
const lib = (extra: Record<string, unknown> = {}) => ({ id: 'docs', paths: ['docs'], ...extra });
const embDir = (cfg: LibrarianConfig): string => { const r = resolveEmbedding(cfg, cfg.corpora.find((c) => c.id === 'docs')!, env()); return r.kind === 'on' ? r.s.local!.modelDir : `${r.kind}: ${'reason' in r ? r.reason : ''}`; };
const rrDir = (cfg: LibrarianConfig): string => { const r = resolveRerank(cfg, cfg.corpora, env()); return r.kind === 'on' ? r.s.local!.modelDir : `${r.kind}: ${'reason' in r ? r.reason : ''}`; };

describe('modelDir in a configuration file', () => {
  it('relative: from the folder of the file, in the embedding block, a library\'s own block and the rerank block', () => {
    const f = file({ builtin: false, corpora: [lib()], embedding: emb('models/embed'), rerank: emb('../models/rerank') }); const cfg = loadConfigFile(f, env());
    expect(embDir(cfg)).toBe(path.join(path.dirname(f), 'models', 'embed')); expect(rrDir(cfg)).toBe(path.join(path.dirname(path.dirname(f)), 'models', 'rerank'));
    const own = file({ builtin: false, corpora: [lib({ embedding: emb('./own') })] }); expect(embDir(loadConfigFile(own, env()))).toBe(path.join(path.dirname(own), 'own'));
  });
  it('each file for its own paths: a user file and a project file, loaded from somewhere else (the process directory plays no part)', () => {
    file({ builtin: false, corpora: [lib()], embedding: emb('user-models'), rerank: emb('user-rerank') }, path.join(home, '.cortex', 'corpora.json')); const p = file({ embedding: { modelDir: 'proj-models' } }, path.join(project, '.cortex', 'corpora.json'));
    const cfg = loadConfig(env(), project, null); expect(embDir(cfg)).toBe(path.join(path.dirname(p), 'proj-models')); expect(rrDir(cfg)).toBe(path.join(home, '.cortex', 'user-rerank'));
    const explicit = file({ rerank: { modelDir: 'mine' } }); const c2 = loadConfig(env({ LIBRARIAN_CONFIG: explicit }), elsewhere, null); expect(rrDir(c2)).toBe(path.join(path.dirname(explicit), 'mine')); expect(embDir(c2)).toBe(path.join(home, '.cortex', 'user-models'));
  });
  it('absolute: as written; `~/`: the home directory', () => {
    const abs = path.join(scratch, 'abs', 'model'); const cfg = loadConfigFile(file({ builtin: false, corpora: [lib()], embedding: emb(abs), rerank: emb('~/models/rr') }), env());
    expect(embDir(cfg)).toBe(abs); expect(cfg.embedding!.modelDir).toBe(abs); expect(rrDir(cfg)).toBe(path.join(home, 'models', 'rr'));
  });
  it('an empty or non-text value is still reported; a configuration with no file behind it still needs an absolute path', () => {
    expect(embDir(loadConfigFile(file({ builtin: false, corpora: [lib()], embedding: emb('  ') }), env()))).toMatch(/^invalid: modelDir is required/);
    expect(rrDir(loadConfigFile(file({ builtin: false, corpora: [lib()], rerank: { ...emb('x'), modelDir: 5 } }), env()))).toMatch(/^invalid: modelDir is required/);
    const byHand: LibrarianConfig = { corpora: [{ id: 'docs', paths: [scratch] }], embedding: emb('rel') as LibrarianConfig['embedding'], rerank: emb('rel') as LibrarianConfig['rerank'] };
    expect(embDir(byHand)).toBe('invalid: modelDir must be an absolute path'); expect(rrDir(byHand)).toBe('invalid: modelDir must be an absolute path');
  });
});
