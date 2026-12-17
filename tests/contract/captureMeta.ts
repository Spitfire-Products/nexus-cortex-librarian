// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The document-metadata shapes of the programmatic API, as plain JSON with the temporary directory replaced by <TMP> and time stamps by <ISO>: list() of a library with a block, refresh() with its summary, a search hit with `meta`, a search with `filter.meta`,
// documents() and a filtered documents(), doctor() with the metadata counts, and the error of a bad filter. The golden files in golden/v1-meta/ were written from this; tests/contract/contract.meta.test.ts compares the live output to them, key by key.
// ADDITIVE to contract v1: the ten files of golden/v1/ and their test are untouched.
import { createLibrarian, LibrarianError } from '../../src/index.js';
import { resetCaches } from '../../src/store.js';
import { makeMetaWorld, type MetaWorld } from '../meta/metaWorld.js';

export const META_SHAPES = ['metaList', 'metaRefresh', 'metaSearch', 'metaSearchFiltered', 'metaDocuments', 'metaDocumentsFiltered', 'metaDoctor', 'metaError'] as const;
export type MetaShapeName = (typeof META_SHAPES)[number];

export async function captureMetaContract(): Promise<{ shapes: Record<MetaShapeName, unknown>; world: MetaWorld }> {
  resetCaches(); const wd = makeMetaWorld({ metadata: { fields: { doc_id: { pattern: '[A-Z]{2,5}-\\d{2,6}' } } } });
  const norm = (x: unknown): unknown => JSON.parse(JSON.stringify(x).split(wd.tmp).join('<TMP>').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, '<ISO>'));
  const lib = createLibrarian({ config: wd.cfg, env: wd.env, cwd: wd.tmp });
  const metaRefresh = await lib.refresh('sops'); await lib.refresh('notes');
  const metaList = (await lib.list()).filter((l) => l.id === 'sops');
  const metaSearch = await lib.search('torque wrench wheel bolts card', { corpus: 'sops' }); if (!metaSearch.hits[0]?.meta) throw new Error('the fixture must put a hit with meta first');
  const metaSearchFiltered = await lib.search('calibration interval gauges', { corpus: 'sops', filter: { meta: { revision: 'B', effective_date: { from: '2025-01-01' } } } }); if (!metaSearchFiltered.hits.length) throw new Error('the filtered search must find the revision B document');
  const metaDocuments = await lib.documents('sops', { sort: 'rel' });
  const metaDocumentsFiltered = await lib.documents('sops', { filter: { meta: { status: ['effective', 'draft'] } }, sort: '-effective_date' });
  const metaDoctor = await lib.doctor('sops');
  let metaError: unknown; try { await lib.search('torque', { filter: { meta: { no_such_field: 'x' } } }); } catch (e) { if (!(e instanceof LibrarianError)) throw e; metaError = e.toJSON(); }
  const shapes = { metaList, metaRefresh, metaSearch, metaSearchFiltered, metaDocuments, metaDocumentsFiltered, metaDoctor, metaError } as Record<MetaShapeName, unknown>;
  return { shapes: Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k, norm(v)])) as Record<MetaShapeName, unknown>, world: wd };
}
