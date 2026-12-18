// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A synthetic world for the PDF-copy tests: a Word library (made of generated .docx files), a store, a home, and the fake soffice. Every name and sentence is invented; the world lives in a fresh temporary directory that `cleanup` removes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from '../../src/config.js';
import type { PdfCopyConfig } from '../../src/pdfCopyConfig.js';
import { docxFixture, wp } from '../extract/helpers.js';
import { installFakeFcMatch, installFakeSoffice, type FakeFc, type FakeOptions, type FakeSoffice } from './fakeSoffice.js';
import { para } from './synth.js';

export interface DocSpec { /** the font names the file is set in: each is the font of at least one paragraph's run (and is listed in the font table) */ fonts?: string[]; /** font names that are ONLY listed in the font table (as Word lists the East Asian defaults): no run uses them */ unused?: string[]; /** raw WordprocessingML appended after the paragraphs (a run in another script, say) */ extraBody?: string; /** paragraphs (a heading is one of them) */ paras: string[]; /** indexes of paragraphs written as a Heading 1 */ headings?: number[]; /** indexes of paragraphs that carry a last-rendered-page-break mark (the page the Word file itself recorded) */ lr?: number[] }
/** A paragraph that holds a word nobody else has, so a search finds exactly it. */
export const marked = (tag: string, n: number, sentences = 2): string => `${para(n, sentences)} Marker zq${tag}${n}x.`;
const fontTable = (names: string[]): string => `<?xml version="1.0" encoding="UTF-8"?><w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${names.map((n) => `<w:font w:name="${n}"/>`).join('')}</w:fonts>`;
const inFont = (xml: string, f: string): string => xml.replace('<w:r>', `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}"/></w:rPr>`);
export const docxOf = (d: DocSpec): Uint8Array => {
  if (d.fonts && d.fonts.length > d.paras.length) throw new Error('a DocSpec needs at least one paragraph per font');
  const table = [...(d.fonts ?? []), ...(d.unused ?? [])];
  return docxFixture({ ...(table.length ? { extra: { 'word/fontTable.xml': fontTable(table) } } : {}), body: d.paras.map((t, i) => { const p = wp(t, { ...(d.headings?.includes(i) ? { style: 'Heading1' } : {}), ...(d.lr?.includes(i) ? { lr: true } : {}) }); return d.fonts?.length ? inFont(p, d.fonts[i % d.fonts.length]!) : p; }).join('') + (d.extraBody ?? '') });
};

export interface PdfWorld {
  tmp: string; home: string; store: string; dir: string; fake: FakeSoffice; /** the fake fc-match (answers `Carlito` for Calibri ... unless a test says otherwise) */ fc: FakeFc | undefined; env: NodeJS.ProcessEnv; cfg: LibrarianConfig; corpus: CorpusConfig;
  write(name: string, d: DocSpec): string; remove(name: string): void; file(name: string): string;
  /** the config with another `pdfCopy` block (top level) and / or library block */ with(o: { top?: PdfCopyConfig | false; own?: PdfCopyConfig | false }): LibrarianConfig;
  cleanup(): void;
}
export interface PdfWorldOptions { docs?: Record<string, DocSpec>; fake?: FakeOptions; /** false = no fc-match on the PATH at all (the font check is then not possible) */ fc?: boolean; fcMap?: Record<string, string>; /** the top-level block (default: soffice = the fake); `false` = no block at all */ block?: PdfCopyConfig | false; id?: string; extra?: Partial<CorpusConfig> }

export function makePdfWorld(o: PdfWorldOptions = {}): PdfWorld {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pdfcopy-'))); const home = path.join(tmp, 'home'); const store = path.join(tmp, 'store'); const id = o.id ?? 'policies'; const dir = path.join(tmp, 'docs', id); const tools = path.join(tmp, 'tools');
  fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(dir, { recursive: true });
  const fake = installFakeSoffice(tools, o.fake ?? { perPage: 4 }); const fcDir = path.join(tmp, 'fc'); const fc = o.fc === false ? undefined : installFakeFcMatch(fcDir, o.fcMap ?? { Calibri: 'Carlito', Cambria: 'Caladea', Arial: 'Liberation Sans', 'Times New Roman': 'Liberation Serif' });
  const write = (name: string, d: DocSpec): string => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, docxOf(d)); return f; };
  for (const [n, d] of Object.entries(o.docs ?? {})) write(n, d);
  const corpus: CorpusConfig = { id, title: id[0]!.toUpperCase() + id.slice(1), paths: [dir], root: dir, everywhere: true, extensions: ['.md', '.docx'], semantic: false, stem: true, minMass: 0.35, ...(o.extra ?? {}) };
  const top: PdfCopyConfig | undefined = o.block === false ? undefined : (o.block ?? { soffice: fake.bin });
  const cfg: LibrarianConfig = { corpora: [corpus], storeDir: store, builtin: false, ...(top ? { pdfCopy: top } : {}) };
  const env = { HOME: home, PATH: fc ? `${fcDir}${path.delimiter}${tools}${path.delimiter}${process.env.PATH ?? ''}` : tools, SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  return { tmp, home, store, dir, fake, fc, env, cfg, corpus, write, file: (n) => path.join(dir, n), remove: (n) => fs.rmSync(path.join(dir, n), { force: true }),
    with: ({ top: t, own }) => ({ corpora: [{ ...corpus, ...(own !== undefined ? { pdfCopy: own } : {}) }], storeDir: store, builtin: false, ...(t ? { pdfCopy: t } : {}) }),
    cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
