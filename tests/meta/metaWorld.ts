// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A synthetic world for the metadata tests: a library of controlled documents ("sops": Word files with a header table, a Word file whose header block is the first table of its body, a template with only placeholders, a PDF with a block on page 1,
// Markdown files with sidecars, one file with no header block at all), a plain library without a metadata block ("notes") and one with `metadata: false` ("legal"). Every name, number and sentence is invented.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from '../../src/config.js';
import { docxFixture, hdrPart, hdrTable, pdfFixture, wp, wtable } from '../extract/helpers.js';

export interface MetaWorld { tmp: string; home: string; store: string; sops: string; notes: string; legal: string; env: NodeJS.ProcessEnv; cfg: LibrarianConfig; write(rel: string, data: string | Uint8Array): string; writeRegistry(): void; cleanup(): void }

const heading = (t: string): string => wp(t, { style: 'Heading1' });
/** A Word file with a header table of label / value rows (four columns) and a body. */
export const controlled = (rows: string[][], text: string): Uint8Array => docxFixture({ body: heading('Purpose') + wp(text), headerParts: [hdrPart(hdrTable([[{ t: 'Example Co Quality System', span: 4 }], ...rows]) + '<w:p/>')] });

export const SOPS = {
  gaugeB: 'Gauge Calibration.docx', gaugeA: 'Archive/Gauge Calibration Rev A.docx', torque: 'Torque Wrench.docx', template: 'Procedure Template.docx', weld: 'Welding Spec.pdf', notesMd: 'Stockroom Notes.md', plain: 'readme.md',
};

export function makeMetaWorld(o: { metadata?: LibrarianConfig['metadata']; sopsMetadata?: CorpusConfig['metadata']; fillers?: number } = {}): MetaWorld {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-meta-'))); const home = path.join(tmp, 'home'); const store = path.join(tmp, 'store'); fs.mkdirSync(home, { recursive: true });
  const sops = path.join(tmp, 'docs', 'sops'); const notes = path.join(tmp, 'docs', 'notes'); const legal = path.join(tmp, 'docs', 'legal');
  const write = (rel: string, data: string | Uint8Array): string => { const f = path.join(tmp, 'docs', rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
  write('sops/' + SOPS.gaugeB, controlled([['Process No', 'QMS-1042', 'Issued', '01/15/2020'], ['Revision', 'B', 'Effective Date', '03/04/2025'], ['Approved', '2025-03-04 - J. Smith', 'Owner', 'Quality Manager'], ['Department', 'Quality', 'Class', 'SOP'], ['Status', 'Effective', 'Title', 'Gauge Calibration']], 'Pin gauges follow the twelve month calibration interval and are tagged after every check ZQSOPB.'));
  write('sops/' + SOPS.gaugeA, controlled([['Process No', 'QMS-1042', 'Issued', '01/15/2020'], ['Revision', 'A', 'Effective Date', '01/10/2023'], ['Approved', '2023-01-10 - R. Lee', 'Owner', 'Quality Manager'], ['Department', 'Quality', 'Class', 'SOP'], ['Status', 'Obsolete', 'Title', 'Gauge Calibration']], 'Pin gauges follow the calibration interval of six months and are tagged after every check ZQSOPA.'));
  write('sops/' + SOPS.torque, docxFixture({ body: wp('Work Instruction WI-0007') + wtable([['Document No', 'WI-0007'], ['Revision', 'Rev. C'], ['Status', 'Active'], ['Document Type', 'Work Instruction'], ['Department', 'Assembly']]) + heading('Torque') + wp('Tighten the wheel bolts to the torque value on the card with the calibrated wrench ZQTORQUE.') }));
  write('sops/' + SOPS.template, controlled([['Process No', '000', 'Issued', 'MM/DAY/YEAR'], ['Revision', 'XXX', 'Effective Date', 'MM/DD/YYYY'], ['Approved', 'TBD', 'Owner', '[Name]']], 'Template text for a new procedure goes here ZQTEMPLATE.'));
  write('sops/' + SOPS.weld, pdfFixture([{ lines: [{ text: 'Example Co Specification', y: 760, size: 16 }, { text: 'Revision', x: 72, y: 730 }, { text: 'D', x: 190, y: 730 }, { text: 'Effective Date', x: 300, y: 730 }, { text: '04/05/2025', x: 420, y: 730 }, { text: 'Doc ID: SPEC-77', y: 710 }, { text: 'Status: Draft', y: 690 }, { text: 'Welding procedures require a qualified welder and a recorded preheat temperature ZQWELD.', y: 640 }] }]));
  write('sops/' + SOPS.notesMd, '# Stockroom notes\n\nThe stockroom keeps the gauge labels in the grey cabinet ZQNOTESMD.\n'); write('sops/' + SOPS.notesMd + '.meta.json', JSON.stringify({ doc_id: 'NOTE-100', status: 'Draft', revision: 'a', effective_date: '12/31/2024', department: 'Stores' }));
  write('sops/' + SOPS.plain, '# Readme\n\nThis folder holds the procedures of the quality system ZQREADME.\n');
  for (let i = 1; i <= (o.fillers ?? 0); i++) { write(`sops/fill/Calibration note ${i}.md`, `# Calibration note ${i}\n\nCalibration of pin gauges, calibration interval of gauges, calibration records of gauges number ${i}.\n`); write(`sops/fill/Calibration note ${i}.md.meta.json`, JSON.stringify({ doc_id: `NOTE-${200 + i}`, revision: 'A', status: 'draft' })); }
  write('notes/standup.md', '# Standup\n\nThe standup notes mention the calibration interval of the gauges ZQSTANDUP.\n'); write('legal/contract.md', '# Contract\n\nThe contract names a calibration clause for the gauges ZQLEGAL.\n'); write('legal/contract.md.meta.json', JSON.stringify({ doc_id: 'LEGAL-1', status: 'draft' }));
  const corpora: CorpusConfig[] = [
    { id: 'sops', title: 'Controlled documents', paths: [sops], root: sops, everywhere: true, extensions: ['.md', '.docx', '.pdf'], semantic: false, stem: true, minMass: 0.35, ...(o.sopsMetadata !== undefined ? { metadata: o.sopsMetadata } : {}) },
    { id: 'notes', title: 'Notes', paths: [notes], semantic: false },
    { id: 'legal', title: 'Legal', paths: [legal], semantic: false, ...(o.metadata ? { metadata: false as const } : {}) },
  ];
  const cfg: LibrarianConfig = { corpora, storeDir: store, builtin: false, ...(o.metadata ? { metadata: o.metadata } : {}) };
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  return { tmp, home, store, sops, notes, legal, env, cfg, write, writeRegistry: () => { fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, storeDir: store, ...(o.metadata ? { metadata: o.metadata } : {}), corpora: corpora.map((c) => ({ ...c })) })); }, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
export const sopsOnly = (w: MetaWorld): LibrarianConfig => ({ ...w.cfg, corpora: w.cfg.corpora.filter((c) => c.id === 'sops') });
