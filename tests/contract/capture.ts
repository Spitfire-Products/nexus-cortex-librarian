// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Runs the programmatic API (contract v1) over a synthetic setup and returns every shape the contract names, as plain JSON with the temporary directory replaced by <TMP>. The golden files in golden/v1/ were written from this;
// tests/contract/contract.v1.test.ts compares the live output to them, key by key. Used by regenerate.mjs too.
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, LibrarianError, type LibrarianConfig } from '../../src/index.js';
import { resetCaches } from '../../src/store.js';
import { docxFixture, wp } from '../extract/helpers.js';
import { makeWorld, Q, type World } from '../api/world.js';

export const SHAPES = ['list', 'search', 'searchPaged', 'searchStem', 'answer', 'open', 'refresh', 'doctor', 'doctorSgrep', 'error'] as const;
export type ShapeName = (typeof SHAPES)[number];

export async function captureContract(): Promise<{ shapes: Record<ShapeName, unknown>; world: World; norm: (x: unknown) => unknown }> {
  resetCaches(); const wd = makeWorld({ docx: true }); wd.writeRegistry();
  const norm = (x: unknown): unknown => JSON.parse(JSON.stringify(x).split(wd.tmp).join('<TMP>'));
  const lib = createLibrarian({ env: wd.env, cwd: wd.tmp, config: wd.cfg });
  const refresh = await lib.refresh('policies'); for (const id of ['engineering', 'sales', 'support']) await lib.refresh(id);
  const list = await lib.list();
  const search = await lib.search(Q.policy); if (search.hits[0]?.rel !== 'Quality Policy.docx') throw new Error('the fixture must put the Word passage first');
  const answer = await lib.answer(Q.policy);
  const docHit = search.hits[0]!; const textHit = (await lib.search(Q.sales)).hits[0]!;
  const open = { word: lib.open(docHit), text: lib.open(textHit) };
  const doctor = await lib.doctor();
  // a Word file whose saved layout puts one passage across a page break: loc.page and loc.pageEnd
  fs.writeFileSync(path.join(wd.dirs['policies']!, 'Record.docx'), docxFixture({ body: wp('First paragraph about ZQPAGESPAN verification of every gauge on the shop floor.') + wp('Second paragraph continues the ZQPAGESPAN verification record on the next page.', { lr: true }) })); await lib.refresh('policies');
  const searchPaged = await lib.search('ZQPAGESPAN verification record'); if (searchPaged.hits[0]?.loc?.pageEnd === undefined) throw new Error('the fixture must span two pages');
  // a twin of the Word file (same name, another extension): dedupe by file-name stem folds it
  fs.writeFileSync(path.join(wd.dirs['policies']!, 'Quality Policy.md'), '# Calibration\n\n## Gauges\n\nPin gauges follow the twelve month calibration interval and are tagged after every check.\n'); await lib.refresh('policies');
  const searchStem = await lib.search(Q.policy, { dedupe: 'stem', k: 4 }); if (!searchStem.hits.some((h) => h.alsoIn)) throw new Error('the fixture must fold a twin');
  // a fake sgrep named by the option: doctor says which one answered
  const bin = path.join(wd.tmp, 'tools', 'sgrep'); fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.writeFileSync(bin, '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  const semantic: LibrarianConfig = { ...wd.cfg, corpora: wd.cfg.corpora.filter((c) => c.id === 'sales').map(({ semantic: _s, ...c }) => c) };
  const doctorSgrep = await createLibrarian({ env: { HOME: wd.home, PATH: process.env.PATH ?? '' } as NodeJS.ProcessEnv, cwd: wd.tmp, config: semantic, sgrepPath: bin }).doctor();
  let error: unknown; try { await lib.search(Q.sales, { corpus: 'no-such-library' }); } catch (e) { if (!(e instanceof LibrarianError)) throw e; error = e.toJSON(); }
  const shapes = { list, search, searchPaged, searchStem, answer, open, refresh, doctor, doctorSgrep, error } as Record<ShapeName, unknown>;
  return { shapes: Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k, norm(v)])) as Record<ShapeName, unknown>, world: wd, norm };
}
