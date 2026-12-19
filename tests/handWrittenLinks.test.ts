// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A library written by hand (`paths` only, no `root`) follows a link that stays inside its own folders but never one whose real path leaves them: the text of a file outside the library is not indexed, so no face can search, answer from or open it.
// The link is named in the index notes and in `doctor`. A library set up with `add` was never walked through links. Every name and sentence is invented; every folder is a fresh temporary one.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLibrarian } from '../src/api.js';
import type { LibrarianConfig } from '../src/config.js';
import { doctorReport, formatDoctor } from '../src/doctor.js';
import { buildIndex, listFiles, resetCaches } from '../src/store.js';
import { serve, type Served } from './http/fixture.js';

let tmp: string; let lib: string; let outside: string; let cfg: LibrarianConfig; let env: NodeJS.ProcessEnv;
const w = (p: string, t: string): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-links-'))); lib = path.join(tmp, 'shared', 'handbook'); outside = path.join(tmp, 'private');
  w(path.join(lib, 'real.md'), '# Handbook\n\n## Gloves\nThe insidemarker rule: wear cut resistant gloves when handling sheet metal at the shear.\n');
  w(path.join(lib, 'sub', 'inner.md'), '# Inner\n\n## Hoist\nThe hoistmarker note: inspect the chain of the hoist before every shift.\n');
  w(path.join(outside, 'secret.md'), '# Salary bands\n\n## Bands\nThe outsidesecret phrase lives here and must never be served to anyone.\n');
  w(path.join(outside, 'dir', 'd.md'), '# Board\n\n## Minutes\nThe outsidedir phrase lives here and must never be served either.\n');
  fs.symlinkSync(path.join(outside, 'secret.md'), path.join(lib, 'link.md'));            // a link to a file outside
  fs.symlinkSync(path.join(outside, 'dir'), path.join(lib, 'linkdir'));                  // a link to a folder outside
  fs.symlinkSync(path.join(lib, 'sub', 'inner.md'), path.join(lib, 'inlink.md'));        // a link that stays inside: followed, as before
  fs.symlinkSync('..', path.join(lib, 'sub', 'loop'));                                    // a link back to a folder it is inside: no endless walk
  fs.symlinkSync(path.join(tmp, 'does-not-exist.md'), path.join(lib, 'dangling.md'));    // a link to nothing
  cfg = { corpora: [{ id: 'handbook', title: 'Handbook', paths: [lib], semantic: false }], storeDir: path.join(tmp, 'store'), builtin: false };
  env = { HOME: path.join(tmp, 'home'), PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv; fs.mkdirSync(env.HOME!, { recursive: true });
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const rels = (files: string[]): string[] => files.map((f) => path.relative(lib, f).split(path.sep).join('/')).sort();

describe('a hand-written library and the links that leave it', () => {
  it('the list of files: the real files and the link that stays inside; not the link to a file outside, not the link to a folder outside, no endless loop', () => {
    expect(rels(listFiles(cfg.corpora[0]!))).toEqual(['inlink.md', 'real.md', 'sub/inner.md']);
  });
  it('the index names each skipped link (by its path inside the library) and its passages hold no text of the outside files', () => {
    resetCaches(); const idx = buildIndex(cfg.corpora[0]!, cfg.storeDir!); expect(idx.skippedLinks).toEqual(['link.md', 'linkdir']);
    const text = idx.chunks.map((c) => c.text).join('\n'); expect(text).toContain('insidemarker'); expect(text).toContain('hoistmarker'); expect(text).not.toMatch(/outsidesecret|outsidedir/);
  });
  it('the programmatic API (and so the CLI and the MCP tools, which call it): the outside words match nothing, the inside ones are found', async () => {
    resetCaches(); const l = createLibrarian({ config: cfg, env });
    for (const q of ['outsidesecret phrase salary bands', 'outsidedir phrase board minutes']) { const r = await l.search(q, { lexical: true }); expect(JSON.stringify(r.hits), q).not.toMatch(/outsidesecret|outsidedir|Salary|Board/); }
    const a = await l.answer('outsidesecret phrase lives here', { lexical: true }); expect(JSON.stringify(a)).not.toMatch(/must never be served/);
    const ok = await l.search('insidemarker wear cut resistant gloves', { lexical: true }); expect(ok.hits[0]!.rel).toBe('real.md');
  });
  it('doctor names the skipped links, and prints one plain line', () => {
    resetCaches(); const r = doctorReport(cfg, { env, cwd: tmp }); expect(r.corpora[0]!.skippedLinks).toEqual(['link.md', 'linkdir']);
    const text = formatDoctor(r); expect(text).toContain('skipped: a link that leaves the library (2): link.md, linkdir.'); expect(text).not.toMatch(/outsidesecret/);
  });
  it('over HTTP: /v1/search and /v1/open never return the outside text', async () => {
    resetCaches(); const s: Served = await serve({ config: () => cfg, world: {} }); try {
      const k = s.key(['handbook']); const bad = await s.call('POST', '/v1/search', { key: k, body: { query: 'outsidesecret phrase lives here salary bands', lexical: true } }); expect(bad.status).toBe(200); expect(bad.json.hits).toEqual([]); expect(bad.text).not.toMatch(/must never be served|Salary bands/);
      const good = await s.call('POST', '/v1/search', { key: k, body: { query: 'insidemarker wear cut resistant gloves', lexical: true } }); expect(good.json.hits[0].rel).toBe('real.md');
      const open = await s.call('GET', `/v1/open?hit=${good.json.hits[0].open.token}`, { key: k }); expect(open.status).toBe(200); expect(open.text).not.toMatch(/outsidesecret|must never be served/);
    } finally { await s.stop(); }
  });
  it('a library without such links has no `skippedLinks` and no doctor line (nothing moves for it)', () => {
    const clean = path.join(tmp, 'clean'); w(path.join(clean, 'a.md'), '# A\n\n## B\nA cleanmarker sentence long enough to be a passage of its own here.\n');
    const c: LibrarianConfig = { corpora: [{ id: 'clean', paths: [clean], semantic: false }], storeDir: path.join(tmp, 'store2'), builtin: false };
    const idx = buildIndex(c.corpora[0]!, c.storeDir!); expect(idx).not.toHaveProperty('skippedLinks'); expect(doctorReport(c, { env, cwd: tmp }).corpora[0]).not.toHaveProperty('skippedLinks'); expect(formatDoctor(doctorReport(c, { env, cwd: tmp }))).not.toMatch(/skipped: a link/);
  });
  it('a library set up with `add` (it has a root) is still walked by the safe scanner: no link is followed, even one that stays inside', () => {
    const root = path.join(tmp, 'rooted'); w(path.join(root, 'a.md'), '# A\n\n## B\nA rootedmarker sentence long enough to be a passage of its own here.\n'); fs.symlinkSync(path.join(root, 'a.md'), path.join(root, 'b.md'));
    expect(rels2(listFiles({ id: 'r', paths: [root], root, semantic: false }), root)).toEqual(['a.md']);
  });
});
const rels2 = (files: string[], base: string): string[] => files.map((f) => path.relative(base, f)).sort();
