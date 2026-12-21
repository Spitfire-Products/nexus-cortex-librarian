// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// THE ALLOW-LIST, extended for 0.10.1 (graphAllow.test.ts is unchanged): the new ways to name a document (the path as the library shows it, the absolute path, a bare file name) and the merge of copies.
// A caller allowed one library gets, for a path of the other one, exactly what it gets for a path that never existed; a copy in the hidden library (the same file name with another extension, or the same path as a
// visible document) does not merge into a visible document and shows nowhere; and the control caller who may read both finds them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { createLibrarian, type Librarian } from '../../src/api.js';
import { entityOf, relatedOf } from '../../src/graphQuery.js';
import { makeGWorld, type GWorld } from './fixture.js';

let wd: GWorld;
/** words that exist only in `vault` (the copy that must stay hidden and the library's own words) */ const CANARY = /quokka|sop-900|sop-901|d638|zebra|secret-process|companion|vault|hidden-twin/i;
beforeAll(async () => {
  wd = makeGWorld();
  // a copy of a VISIBLE document's path in the hidden library (`manuals/press-manual`), and a twin pair that exists only in the hidden library
  wd.write('manuals/press-manual.txt', 'Hidden-twin of the press manual: the Quokka Coupling is fitted with ASTM D638 pieces, see SOP-900.\n', 'b');
  wd.write('sop-900-secret-process.txt', '# SOP-900 Secret Process\n\nDocument No: SOP-900\n\nThe process follows ASTM D638 and cites SOP-901 and the Quokka Coupling.\n', 'b');
  await wd.build({}); await wd.build({}, 'vault');
});
afterAll(() => wd.cleanup());
const api = (allowed?: string[]): Librarian => createLibrarian({ config: wd.cfg({}), env: wd.env, cwd: wd.home, ...(allowed ? { allowedCorpora: allowed } : {}) });
const vaultAbs = (rel: string): string => path.join(wd.docs2, rel);

describe('a path of a hidden library answers like a path that never existed', () => {
  it('related: the relative path, the absolute path and the bare file name of the other library, with and without the library prefix and a line range', async () => {
    const a = api(['handbook']); const never = await a.related('never-there.md');
    for (const t of ['vault:sop-900-secret-process.md', 'sop-900-secret-process.md', 'sop-900-secret-process.txt', vaultAbs('sop-900-secret-process.md'), vaultAbs('sop-900-secret-process.txt'), 'sop-900-secret-process.md:1-4', `${vaultAbs('sop-901-companion.md')}:2`, 'sop-901-companion.md', 'manuals/press-manual.txt', vaultAbs('manuals/press-manual.txt'), 'vault:manuals/press-manual.txt']) {
      const r = await a.related(t); expect(r, t).toEqual(never); expect(JSON.stringify(r), t).not.toMatch(CANARY);
    }
    expect(await a.related(path.join(wd.tmp, 'nowhere', 'never-there.md'))).toEqual(never);
  });
  it('entity: the same paths give no entity and no list of candidates', async () => {
    const a = api(['handbook']); const none = await a.entity('never-there.md');
    for (const t of ['vault:sop-900-secret-process.md', 'sop-900-secret-process.md', 'sop-900-secret-process.txt', vaultAbs('sop-900-secret-process.md'), vaultAbs('manuals/press-manual.txt'), 'sop-901-companion.md', 'vault:document:sop-900']) { const r = await a.entity(t); expect(r, t).toEqual(none); expect(JSON.stringify(r), t).not.toMatch(CANARY); }
  });
  it('a file name the two libraries share is the visible one for the allowed caller: the hidden library adds no candidate to the list and no copy to the document', async () => {
    const a = api(['handbook']); const r = await a.related('press-manual.md'); expect(r.found).toBe(true); expect(r.target).toEqual({ library: 'handbook', documentId: 'handbook:manuals/press-manual.md' }); expect(r).not.toHaveProperty('matches');
    expect(JSON.stringify(r)).not.toMatch(CANARY); expect(JSON.stringify(await a.entity('manuals/press-manual.md'))).not.toMatch(CANARY);
    const g = JSON.parse(await import('node:fs').then((f) => f.readFileSync(path.join(wd.store, 'handbook', 'graph.json'), 'utf8'))) as { documents: Array<{ rel: string; copies?: string[] }> };
    expect(g.documents.find((d) => d.rel === 'manuals/press-manual.md')).not.toHaveProperty('copies');   // (the hidden library's manuals/press-manual.txt is NOT a copy of it: graphs are per library)
    expect(JSON.stringify(g)).not.toMatch(CANARY);
  });
  it('the functions under the faces, given a configuration that holds one library, reach nothing else by a path', () => {
    const cfg = { ...wd.cfg({}), corpora: wd.cfg({}).corpora.filter((c) => c.id === 'handbook') };
    for (const t of [vaultAbs('sop-900-secret-process.md'), 'sop-900-secret-process.txt', 'vault:manuals/press-manual.txt']) { expect(relatedOf(cfg, wd.store, wd.env, t).found, t).toBe(false); expect(entityOf(cfg, wd.store, wd.env, t).entity, t).toBeUndefined(); expect(entityOf(cfg, wd.store, wd.env, t).matches, t).toBeUndefined(); }
  });
});

describe('the control caller who may read both libraries finds them, with their copies', () => {
  it('the hidden library\'s own copies merge inside it: the twin pair is one document that lists its copy, by any of the paths', async () => {
    const a = api(); const byRel = await a.related('vault:sop-900-secret-process.md'); expect(byRel.found).toBe(true);
    for (const t of ['sop-900-secret-process.txt', vaultAbs('sop-900-secret-process.txt'), vaultAbs('sop-900-secret-process.md'), 'sop-900-secret-process.md']) expect((await a.related(t)).target, t).toMatchObject({ library: 'vault', documentId: 'vault:sop-900-secret-process.md' });
    const e = await a.entity(vaultAbs('sop-900-secret-process.txt')); expect(e.entity).toMatchObject({ id: 'vault:document:sop-900', library: 'vault' });
    const docs = JSON.parse(await import('node:fs').then((f) => f.readFileSync(path.join(wd.store, 'vault', 'graph.json'), 'utf8'))) as { documents: Array<{ rel: string; copies?: string[] }> };
    expect(docs.documents.find((d) => d.rel === 'sop-900-secret-process.md')).toMatchObject({ copies: ['sop-900-secret-process.txt'] });
  });
  it('a bare file name is resolved library by library: the one that holds it answers', async () => {
    const r = await api().related('press-manual.md'); expect(r.found).toBe(true);   // (one library has press-manual.md, the other only press-manual.txt: the name is unique)
    const t = await api().related('press-manual.txt'); expect(t.target).toMatchObject({ library: 'vault' });
  });
});
