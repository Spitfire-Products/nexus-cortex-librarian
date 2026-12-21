// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Shared fixture of the entity-graph tests: a small invented maintenance manual set (headings, a glossary, document numbers that name each other, standards numbers, tables), a second library for the allow-list tests, and
// helpers to make a configuration with a `graph` block. Everything lives in a folder made with mkdtempSync under os.tmpdir(); a test removes only that folder, and every path (HOME, the store) points inside it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, type GraphConfig, type LibrarianConfig } from '../../src/config.js';
import { graphCorpus, type GraphSummary } from '../../src/graphBuild.js';
import { openLibrary, type Library } from '../../src/library.js';
import { resetGraphCaches } from '../../src/graphStore.js';
import { resetCaches } from '../../src/store.js';
import { resetSemanticHealth } from '../../src/sgrep.js';

export const SOP114 = `# SOP-114 Lockout Tagout

Document No: SOP-114
Revision: B

## Purpose
This procedure keeps maintenance staff safe while a press is serviced. It follows ISO 45001:2018 and the plant rules in ISO-9001:2015 clause 7.

## Definitions
| Term | Definition |
|---|---|
| Energy Isolating Device | A mechanical device that physically prevents the transmission of energy. |
| Lockout Device | A device that holds an energy isolating device in the safe position. |

## 4 Procedure
Before servicing the press, isolate the electrical supply and apply your personal lock and tag. Verify zero energy with the test meter. See also the press manual: [Hydraulic Press Manual](../manuals/press-manual.md).

### 4.1 Preparation
Collect the lockout devices from the cage. Check the gauge with Pin Gauges as described in SOP-201.

### 4.2 Verification
Per Section 4.1 the devices are collected first. Verify zero energy with the test meter and record it on form WI-0021.
`;

export const SOP201 = `# SOP-201 Press Maintenance

Document No: SOP-201

## Purpose
Monthly maintenance of the hydraulic press. The lockout rules of SOP-114 apply before any work starts, and the measurement uses ASTM E8 test pieces.

## Terms
**Pin Gauge**: a cylindrical gauge used to check the diameter of a hole against a tolerance.

Statistical Process Control (SPC) is used to follow the ram speed. The ram bearing is order P/N 4411-203-A and the seal kit is Part Number: 7782-110-B.

## Steps
Check the pin gauges before each shift. Record the ram speed for SPC.
`;

export const MANUAL = `# Hydraulic Press Manual

The press is built to ISO 12100 and tested to EN 693. Operators must follow SOP-114 and SOP-201.

## Glossary
**Hydraulic Ram**: the piston that moves inside the cylinder and applies the force to the tool.

"Pin Gauge" means a go / no-go gauge for round holes.

First Article Inspection (FAI) is the check of the first part of a production run.

## Specifications
| Item | Value |
|---|---|
| Maximum pressure | 250 bar |
| Standard | ISO 9001:2015 |
`;

export const GLOSSARY = `# Abbreviations

| Abbreviation | Meaning |
|---|---|
| FAI | First Article Inspection |
| NCR | Non-Conformance Report |
| SPC | Statistical Process Control |

Every NCR is reviewed with SPC data before a First Article Inspection is repeated.
`;

/** A document full of personal names: no entity may be a person. */
export const PEOPLE = `# Team and approvals

## Contacts
**Maria Gonzalez**: quality lead for the press line and the first contact for questions about the gauges.
**Thomas Becker**: maintenance supervisor, approves every lockout plan.

## Approval
Approved by: Robert Chen. Reviewed by Dr. Anna Schmidt and Mr. James Wilson. Prepared by Olivia Martin (OM).

## Notes
James Wilson and Maria Gonzalez signed the plan on Monday.
`;

/** Names and headings that carry markup and control characters. */
export const HOSTILE = `# Notes <script>alert(1)</script> \u001b[31mred

## Terms
**Bad\u202eTerm\u001b[0m**: a defined term whose name holds a bidirectional mark and an escape sequence, to see that it stays text.

**<img src=x onerror=alert(1)>**: a defined term that looks like markup and must come back as literal text only.
`;

export const SECOND_LIB: Record<string, string> = {
  'sop-900-secret-process.md': `# SOP-900 Secret Process

Document No: SOP-900

## Zebra Glossary
**Quokka Coupling**: a fitting that exists only in the second library and must never be seen through the first.

The process follows ASTM D638 and cites SOP-901. Quokka Coupling (QC) is checked twice.
`,
  'sop-901-companion.md': '# SOP-901 Companion\n\nDocument No: SOP-901\n\nThe companion of SOP-900 uses ASTM D638 and the Quokka Coupling in every step.\n',
};

export const FIRST_LIB: Record<string, string> = {
  'procedures/SOP-114-lockout-tagout.md': SOP114,
  'procedures/SOP-201-press-maintenance.md': SOP201,
  'manuals/press-manual.md': MANUAL,
  'manuals/glossary.md': GLOSSARY,
  'people/team.md': PEOPLE,
};

export const w = (p: string, s: string): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

export interface GWorld {
  tmp: string; home: string; store: string; docs: string; docs2: string; env: NodeJS.ProcessEnv;
  /** the configuration with this `graph` block at the top level (null = none) */ cfg(graph?: GraphConfig | null, extra?: Partial<LibrarianConfig>): LibrarianConfig;
  lib(graph?: GraphConfig | null, extra?: Partial<LibrarianConfig>): Library;
  /** make the graph of one library, as `index` does */ build(graph?: GraphConfig | null, id?: string, o?: { force?: boolean }): Promise<GraphSummary | null>;
  write(rel: string, text: string, lib?: 'a' | 'b'): string; storeOf(id: string): string; cleanup(): void;
}
/** Two libraries: `handbook` (the manual set) and `vault` (the second one), in a fresh folder under os.tmpdir(). */
export function makeGWorld(o: { files?: Record<string, string>; second?: boolean; extraFirst?: Record<string, string> } = {}): GWorld {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-graph-'))); const home = path.join(tmp, 'home'); const store = path.join(tmp, 'store'); fs.mkdirSync(home, { recursive: true });
  const docs = path.join(tmp, 'docs', 'handbook'); const docs2 = path.join(tmp, 'docs', 'vault');
  for (const [f, t] of Object.entries({ ...(o.files ?? FIRST_LIB), ...(o.extraFirst ?? {}) })) w(path.join(docs, f), t);
  if (o.second !== false) for (const [f, t] of Object.entries(SECOND_LIB)) w(path.join(docs2, f), t);
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  const corpora = [{ id: 'handbook', title: 'Handbook', paths: [docs], semantic: false }, ...(o.second !== false ? [{ id: 'vault', title: 'Vault', paths: [docs2], semantic: false }] : [])];
  const cfg = (graph?: GraphConfig | null, extra: Partial<LibrarianConfig> = {}): LibrarianConfig => ({ corpora: corpora.map((c) => ({ ...c })), storeDir: store, builtin: false, ...(graph ? { graph } : {}), ...extra });
  const world: GWorld = {
    tmp, home, store, docs, docs2, env, cfg,
    lib: (g, e) => openLibrary(cfg(g, e), env),
    build: async (g, id = 'handbook', bo = {}) => { resetCaches(); const c = cfg(g); return graphCorpus(c.corpora.find((x) => x.id === id)!, c, store, env, bo); },
    write: (rel, text, which = 'a') => { const p = path.join(which === 'a' ? docs : docs2, rel); w(p, text); return p; },
    storeOf: (id) => path.join(store, id),
    cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }),
  };
  resetCaches(); resetGraphCaches(); resetSemanticHealth();
  return world;
}
/** Load the configuration of a world from its registry file (the way the CLI reads it). */
export const loaded = (w2: GWorld, graph: GraphConfig | null): LibrarianConfig => { w(path.join(w2.home, '.cortex', 'corpora.json'), JSON.stringify(w2.cfg(graph))); return loadConfig(w2.env, w2.home, null); };
