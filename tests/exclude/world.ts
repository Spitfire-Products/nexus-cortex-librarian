// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Two small invented libraries for the `exclude` tests, in a temporary folder. `shop`: Manual.md (four sections), its twin Manual.txt, Other.md, Short.md. `annex`: its own Manual.md and Extra.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LibrarianConfig } from '../../src/config.js';

export const Q = 'zqpd torque wrench calibration interval';
const section = (n: number, who: string, mark: string): string => `## ${who} section ${n}\nThe ${who} says the torque wrench calibration interval is checked in step ${n} of the zqpd routine (${mark}), and the result is written into the log.\n\n`;
const sheet = (title: string, who: string, count: number, mark: string): string => `# ${title}\n\n` + Array.from({ length: count }, (_, i) => section(i + 1, who, mark)).join('');
export const SHOP: Record<string, string> = {
  'Manual.md': sheet('Manual', 'manual', 4, 'MARKMANUAL'),
  'Manual.txt': 'Manual, plain text copy (MARKTWIN). The torque wrench calibration interval is checked in every step of the zqpd routine, and the result is written into the log.\n',
  'Other.md': sheet('Other', 'other', 3, 'MARKOTHER'),
  'Short.md': '# Short\n\nThe torque wrench calibration interval of the zqpd routine is one line long (MARKSHORT).\n',
};
export const ANNEX: Record<string, string> = { 'Manual.md': sheet('Annex manual', 'annex', 3, 'MARKANNEX'), 'Extra.md': sheet('Extra', 'extra', 2, 'MARKEXTRA') };

export interface World { tmp: string; store: string; home: string; dirs: Record<string, string>; env: NodeJS.ProcessEnv; cfg: LibrarianConfig; write(extra?: Record<string, unknown>): void; cleanup(): void }
export function makeWorld(libs: Record<string, Record<string, string>>, extra: Record<string, unknown> = {}): World {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-exclude-'))); const store = path.join(tmp, 'store'); const home = path.join(tmp, 'home'); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
  const dirs: Record<string, string> = {};
  for (const [id, files] of Object.entries(libs)) {
    dirs[id] = path.join(tmp, 'docs', id);
    for (const [name, body] of Object.entries(files)) { const f = path.join(dirs[id]!, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); }
  }
  const corpora = Object.entries(dirs).map(([id, dir]) => ({ id, title: id, paths: [dir], root: dir, everywhere: true, extensions: ['.md', '.txt'], semantic: false }));
  const cfg = { corpora, storeDir: store, builtin: false, ...extra } as LibrarianConfig;
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1', FAKE_EMBED_KEY: 'k-' + 'fake', RERANK_KEY: 'k-' + 'fake' } as NodeJS.ProcessEnv;
  const w: World = { tmp, store, home, dirs, env, cfg, write: (more = {}) => fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ ...cfg, ...more })), cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
  w.write();
  return w;
}
