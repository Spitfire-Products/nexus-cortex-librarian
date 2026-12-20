// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Shared fixture of the rerank tests: a synthetic library of eight short notes that all match one question (so the fused list is long enough to rerank), one of them a table, and a configuration that points at the fake
// reranker. Everything lives in a folder made with mkdtempSync under os.tmpdir(); the tests remove only that folder.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, type CorpusConfig, type LibrarianConfig } from '../../src/config.js';
import { openLibrary, type Library, type OpenLibraryOptions } from '../../src/library.js';
import { resetCaches } from '../../src/store.js';
import { resetSemanticHealth } from '../../src/sgrep.js';

export const KEY = 'rk' + '-' + 'test' + '-' + '4242' + '-' + 'xyz';
export const Q = 'calibration interval for the pin gauge';
export const w = (p: string, s: string): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

/** note i holds all the words of Q, more of them the smaller i is, so the fused order is note1, note2, ... (the tests read the real order from a search without a rerank block, they do not rely on this) */
export const note = (i: number): string => `# Gauge note ${i}\n\n## Calibration interval ${i}\nThe calibration interval for the pin gauge is set by the quality department. ${'Calibration interval pin gauge. '.repeat(Math.max(0, 9 - i))}Marker${i}.\n`;
export const TABLE = '# Gauge table\n\n## Calibration interval table pin gauge\n| Gauge | Calibration interval |\n|---|---|\n' + '| pin gauge | calibration interval for the pin gauge is 12 months |\n'.repeat(14);

export interface Rx { home: string; docs: string; store: string; env: NodeJS.ProcessEnv; write(): void; cfg(): LibrarianConfig; corpus(): CorpusConfig; lib(o?: OpenLibraryOptions): Library; spec: Spec }
export interface Spec { /** the `rerank` block (null = none) */ rerank?: Record<string, unknown> | null; corpus?: Record<string, unknown>; extra?: Record<string, unknown>; env?: Record<string, string>; table?: boolean }

export function makeRx(scratch: string, baseUrl: string, spec: Spec = {}): Rx {
  const home = fs.mkdtempSync(path.join(scratch, 'home-')); const docs = path.join(home, 'handbook'); const store = path.join(home, 'store');
  for (let i = 1; i <= 8; i++) w(path.join(docs, `note${i}.md`), note(i));
  if (spec.table) w(path.join(docs, 'table.md'), TABLE);
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(home, 'no-such-sgrep'), RERANK_KEY: KEY, ...(spec.env ?? {}) } as NodeJS.ProcessEnv;
  const rx: Rx = {
    home, docs, store, env, spec,
    write: () => w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: store, ...(spec.rerank === null ? {} : { rerank: { provider: 'cohere-compatible', baseUrl, model: 'fake-rr', apiKeyEnv: 'RERANK_KEY', ...(spec.rerank ?? {}) } }), ...(spec.extra ?? {}), corpora: [{ id: 'handbook', title: 'Handbook', paths: [docs], semantic: false, ...(spec.corpus ?? {}) }] })),
    cfg: () => loadConfig(env, home, null), corpus: () => rx.cfg().corpora[0]!, lib: (o) => openLibrary(rx.cfg(), env, o),
  };
  rx.write(); resetCaches(); resetSemanticHealth();
  return rx;
}
/** the files of a result, in order */
export const rels = (hits: Array<{ rel: string }>): string[] => hits.map((h) => h.rel);
