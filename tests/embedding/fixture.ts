// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Shared fixture of the embedding tests: a synthetic library on disk, a configuration that points at the fake embedding server, a fake sgrep that records its calls.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, type CorpusConfig, type LibrarianConfig } from '../../src/config.js';
import { openLibrary, type Library } from '../../src/library.js';
import { buildIndex, resetCaches } from '../../src/store.js';
import { resetNeuralHealth } from '../../src/neural.js';
import { resetSemanticHealth } from '../../src/sgrep.js';

export const KEY = 'sekret-embed-key-4242-xyz';
export const FIRE = '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.\n\n## Roll call\nThe floor warden counts everyone at the assembly point and reports missing names to the incident controller.\n';
export const LOTO = '# Lockout tagout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.\n';
export const PAYROLL = '# Payroll\n\n## Overtime approval\nOvertime beyond ten hours a week needs the written approval of the department head before the payroll cut-off on Thursday.\n';
/** shares NO content word with the fire-drill passage (the fake server maps staff -> employee, muster -> gather, siren -> alarm) */
export const PARAPHRASE = 'where should staff muster after a siren';
/** shares its words with the fire-drill passage */
export const LEXICAL = 'where do employees gather when the alarm sounds';

export const w = (p: string, s: string): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

export interface Fx { home: string; docs: string; store: string; env: NodeJS.ProcessEnv; sgrepCalls: string; write(): void; cfg(): LibrarianConfig; corpus(): CorpusConfig; lib(): Library; chunks(): number; spec: Spec }
export interface Spec { embedding?: Record<string, unknown> | null; corpus?: Record<string, unknown>; semantic?: Record<string, unknown>; /** a fake sgrep that answers with the fire-drill passage */ sgrep?: boolean; env?: Record<string, string> }

export function makeFx(scratch: string, baseUrl: string, spec: Spec = {}): Fx {
  const home = fs.mkdtempSync(path.join(scratch, 'home-')); const docs = path.join(home, 'handbook'); const store = path.join(home, 'store');
  w(path.join(docs, 'fire.md'), FIRE); w(path.join(docs, 'loto.md'), LOTO); w(path.join(docs, 'payroll.md'), PAYROLL);
  const sgrepCalls = path.join(home, 'sgrep.calls'); let sgrep = path.join(home, 'no-such-sgrep');
  if (spec.sgrep) { sgrep = path.join(home, 'sgrep'); w(sgrep, `#!/bin/sh\necho call >> '${sgrepCalls}'\necho '[{"path":"fire.md","start":1,"end":6,"scores":{"semantic":0.9}}]'\n`); fs.chmodSync(sgrep, 0o755); }
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: sgrep, FAKE_EMBED_KEY: KEY, ...(spec.env ?? {}) } as NodeJS.ProcessEnv;
  const fx: Fx = {
    home, docs, store, env, sgrepCalls, spec,
    write: () => w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ builtin: false, storeDir: store, ...(spec.embedding === null ? {} : { embedding: { baseUrl, model: 'fake-a', apiKeyEnv: 'FAKE_EMBED_KEY', ...(spec.embedding ?? {}) } }), ...(spec.semantic ? { semantic: spec.semantic } : {}), corpora: [{ id: 'handbook', title: 'Handbook', paths: [docs], ...(spec.corpus ?? {}) }] })),
    cfg: () => loadConfig(env, home, null), corpus: () => fx.cfg().corpora[0]!, lib: () => openLibrary(fx.cfg(), env), chunks: () => buildIndex(fx.corpus(), store).chunks.length,
  };
  fx.write(); resetCaches(); resetNeuralHealth(); resetSemanticHealth();
  return fx;
}
export const calls = (fx: Fx): number => { try { return fs.readFileSync(fx.sgrepCalls, 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
