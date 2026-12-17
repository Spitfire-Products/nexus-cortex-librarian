// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A synthetic world for the programmatic-API tests: three plain-text libraries (engineering, sales, support) and, on request, one Word library (policies) built from a minimal zip.
// Nothing here is real: every name and sentence is invented, and the libraries sit in a fresh temporary directory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from '../../src/config.js';
import { docxFixture, wp } from '../extract/helpers.js';

export const Q = { eng: 'rollback procedure restores previous container image after failed canary release', sales: 'discount approval quote above ten percent needs regional director signature', support: 'ticket unanswered for four hours escalated to the duty manager', policy: 'pin gauges calibration interval twelve months' };
export const TEXT: Record<string, Record<string, string>> = {
  engineering: { 'deploy.md': '# Deployment runbook\n\n## Rollback\nThe rollback procedure for the deployment pipeline restores the previous container image after a failed canary release.\n\n## Freeze\nNo deployment happens during the quarterly release freeze unless the incident commander approves it.\n' },
  sales: { 'pricing.md': '# Pricing rules\n\n## Discount approval\nA quote above ten percent discount needs the signature of the regional director before the contract goes to the customer.\n\n## Renewals\nRenewal quotes are prepared sixty days before the contract end date by the account owner.\n' },
  support: { 'escalation.md': '# Escalation\n\n## Response time\nA ticket that stays unanswered for four hours is escalated to the duty manager, who reassigns it and informs the customer.\n' },
};

export interface World {
  tmp: string; home: string; store: string; dirs: Record<string, string>; env: NodeJS.ProcessEnv; cfg: LibrarianConfig;
  /** write ~/.cortex/corpora.json (builtin off) for these libraries; the facade can then read its configuration from files */ writeRegistry(corpora?: CorpusConfig[]): void;
  cleanup(): void;
}
export interface WorldOptions { /** also create the Word library `policies` (a .docx with headings) */ docx?: boolean; /** text of the library `engineering`: id, title and folder get this word (the canary test hides a unique string there) */ canary?: string; }

const w = (p: string, s: string | Uint8Array): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

export function makeWorld(o: WorldOptions = {}): World {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-api-'))); const home = path.join(tmp, 'home'); const store = path.join(tmp, 'store'); fs.mkdirSync(home, { recursive: true });
  const dirs: Record<string, string> = {}; const corpora: CorpusConfig[] = [];
  const tag = o.canary ? `-${o.canary.toLowerCase()}` : '';
  for (const [name, files] of Object.entries(TEXT)) {
    const id = name === 'engineering' ? `engineering${tag}` : name; const dir = path.join(tmp, 'docs', name === 'engineering' ? `engineering${tag}` : name); dirs[name] = dir;
    for (const [f, text] of Object.entries(files)) w(path.join(dir, f), name === 'engineering' && o.canary ? text.replace('## Rollback', `## Rollback ${o.canary}`) + `\nSecret marker ${o.canary} lives in this library only.\n` : text);
    corpora.push({ id, title: name === 'engineering' && o.canary ? `Engineering ${o.canary} handbook` : `${name[0]!.toUpperCase()}${name.slice(1)} handbook`, paths: [dir], semantic: false });
  }
  if (o.docx) {
    const dir = path.join(tmp, 'docs', 'policies'); dirs['policies'] = dir;
    w(path.join(dir, 'Quality Policy.docx'), docxFixture({ body: wp('Calibration', { style: 'Heading1' }) + wp('Intro to calibration for every shop gauge in use.') + wp('Gauges', { style: 'Heading2' }) + wp('Pin gauges follow the twelve month calibration interval and are tagged after every check.') + wp('Records', { style: 'Heading1' }) + wp('Calibration records are kept for ten years by the quality department.') }));
    w(path.join(dir, 'notes.md'), '# Notes\n\nThe quality department keeps the calibration certificates in the blue binder by the door.\n');
    corpora.push({ id: 'policies', title: 'Policies', paths: [dir], root: dir, everywhere: true, extensions: ['.md', '.docx'], semantic: false, stem: true, minMass: 0.35 });
  }
  const cfg: LibrarianConfig = { corpora, storeDir: store, builtin: false };
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  return { tmp, home, store, dirs, env, cfg,
    writeRegistry: (list = corpora) => w(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, corpora: list })),
    cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
