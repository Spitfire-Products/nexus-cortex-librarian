// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A small library for the perDocument tests: `Manual.md` (four sections that all hold the question's words), its twin `Manual.txt` (same file-name stem, one passage), `Other.md` (three sections) and `Short.md` (one). Every name and sentence is invented.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LibrarianConfig } from '../../src/config.js';

export const PDQ = 'zqpd torque wrench calibration interval';
const section = (n: number, who: string): string => `## ${who} section ${n}\nThe ${who} says the torque wrench calibration interval is checked in step ${n} of the zqpd routine, and the result is written into the log.\n\n`;
export interface PerDocWorld { tmp: string; store: string; dir: string; env: NodeJS.ProcessEnv; cfg: LibrarianConfig; cleanup(): void }
export function makePerDocWorld(): PerDocWorld {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-perdoc-'))); const store = path.join(tmp, 'store'); const dir = path.join(tmp, 'docs', 'shop'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Manual.md'), '# Manual\n\n' + [1, 2, 3, 4].map((n) => section(n, 'manual')).join(''));
  fs.writeFileSync(path.join(dir, 'Manual.txt'), 'Manual, plain text copy. The torque wrench calibration interval is checked in every step of the zqpd routine, and the result is written into the log.\n');
  fs.writeFileSync(path.join(dir, 'Other.md'), '# Other\n\n' + [1, 2, 3].map((n) => section(n, 'other')).join(''));
  fs.writeFileSync(path.join(dir, 'Short.md'), '# Short\n\nThe torque wrench calibration interval of the zqpd routine is one line long.\n');
  const cfg: LibrarianConfig = { corpora: [{ id: 'shop', title: 'Shop', paths: [dir], root: dir, everywhere: true, extensions: ['.md', '.txt'], semantic: false }], storeDir: store, builtin: false };
  const env = { HOME: path.join(tmp, 'home'), PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  return { tmp, store, dir, env, cfg, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
