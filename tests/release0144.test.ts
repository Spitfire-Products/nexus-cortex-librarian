// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// 0.14.4: inline metadata values are read as in 0.14.3; a text file and its PDF copy are listed once; the `_` spellings of the opener words open a list; long runs of blanks and wide sheets are read in time.
// Every name, number and value here is invented.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLibrarian } from '../src/api.js';
import type { LibrarianConfig } from '../src/config.js';
import { comparedText } from '../src/copies.js';
import { readHeaderBlock, redactText } from '../src/index.js';
import { OPENER_FORMS } from '../src/redact/lists.js';
import { pdfFixture, type PdfLine } from './extract/helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
let tmp = ''; const env0 = { HOME: process.env['HOME'], CORTEX_HOME: process.env['CORTEX_HOME'], POLICY: process.env['NEXUS_REDACTION_POLICY'] };
beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib0144-'))); process.env['HOME'] = tmp; process.env['CORTEX_HOME'] = tmp; delete process.env['NEXUS_REDACTION_POLICY']; });
afterAll(() => { for (const [k, v] of [['HOME', env0.HOME], ['CORTEX_HOME', env0.CORTEX_HOME], ['NEXUS_REDACTION_POLICY', env0.POLICY]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

const agent = (text: string): string => redactText(text, { reader: { point: 'agent' } }).text;
const VALUES = ['Zq7#kilo', 'Rv9!lima', 'Tm4$mike'];
const rows = VALUES.map((v) => `| ${v} | a |`).join('\n');

describe('the `_` spellings of the opener words', () => {
  const spellings = (form: string): string[] => [...new Set([form, form.replace(/ /g, '-'), form.replace(/ /g, '_'), ...(form.startsWith('log-in') ? [form.replace(/[ -]/g, '_')] : [])])];
  it('every line form, each spelling, on a bare line, a bold line and a heading', () => {
    const open: string[] = [];
    for (const { form, line } of OPENER_FORMS.filter((f) => f.line)) for (const w of spellings(form)) for (const [where, l] of [['bare', w], ['bold', `**${w}**`], ['heading', `## ${w}`], ['capital', w[0]!.toUpperCase() + w.slice(1)]] as const) {
      const out = agent(`${l}\n${VALUES.join('\n')}\n`); if (line && VALUES.some((v) => out.includes(v))) open.push(`${where} ${w}`);
    }
    expect(open).toEqual([]);
  });
  it('every form, each spelling, in a sheet cell', () => {
    const open: string[] = [];
    for (const { form } of OPENER_FORMS) for (const w of spellings(form)) { const out = agent(`| ${w} | note |\n| --- | --- |\n${rows}\n`); if (VALUES.some((v) => out.includes(v))) open.push(w); }
    expect(open).toEqual([]);
  });
  it('a line with `_` inside an opened list takes nothing from that list', () => {
    const out = agent(`Panel passwords\n${VALUES[0]}\n${VALUES[1]}\npassword_list\nplainword\n${VALUES[2]}\n`);
    for (const v of [...VALUES, 'plainword']) expect(out).not.toContain(v);
  });
  it('both READMEs say it, and no longer say the form opens nothing', () => {
    for (const file of ['../README.md', '../../redact/README.md']) {
      const p = path.join(here, file); if (!fs.existsSync(p)) continue; const readme = fs.readFileSync(p, 'utf8');
      expect(readme).toContain('a space may also be `-` or `_`'); expect(readme).not.toContain('A form written with `_`');
    }
  });
});

describe('long runs of blanks and wide sheets', () => {
  it('100,000 blanks between two words under an opener', () => {
    const text = `Notes on passwords\nx${' '.repeat(100_000)}y\n`; const t = performance.now(); agent(text); expect(performance.now() - t).toBeLessThan(2000);
  });
  it('1,000 password columns by 100 rows: in time, and every cell masked', () => {
    const row = (c: string[]): string => `|${c.join('|')}|`;
    const text = [row(Array(1000).fill(' Passwords ')), row(Array(1000).fill(' --- ')), ...Array.from({ length: 100 }, (_, r) => row(Array.from({ length: 1000 }, (_x, c) => ` a${r}b${c}Q `)))].join('\n');
    const t = performance.now(); const out = agent(text); expect(performance.now() - t).toBeLessThan(8000); expect(out).not.toMatch(/a\d+b\d+Q/);
  });
});

describe('inline metadata values are read as 0.14.3 read them', () => {
  it.each<[string, Record<string, string>]>([
    ['Owner: The Rev. J. Smith', { owner: 'The Rev. J. Smith' }],
    ['Department: Engine Rev 2, Test Cell', { department: 'Engine Rev 2, Test Cell' }],
    ['Owner: Acme Inc. Status: Draft', { owner: 'Acme Inc.', status: 'draft' }],
    ['Department: Lab. Services', { department: 'Lab. Services' }],
    ['Owner: Dipl. Ing. Weber', { owner: 'Dipl. Ing. Weber' }],
    ['Owner: Wm. Jones', { owner: 'Wm. Jones' }],
    ['Owner: Saw Cell Lead. Revision A.', { owner: 'Saw Cell Lead. Revision A.' }],
    ['Owner: Press Lead. Keep this sheet at the cell.', { owner: 'Press Lead. Keep this sheet at the cell.' }],
  ])('%s', (line, want) => { expect(readHeaderBlock(`Saw guide\n${line}\n`).fields).toEqual(want); });
});

describe('one document, one hit', () => {
  const Q = 'cold saw blade guard gap';
  const body = (gap: string, rev = 'A', id = 'SOP-7'): string[] => ['Cold saw guide', `Document No: ${id}`, `Revision: ${rev}`, `Set the blade guard gap of the cold saw to ${gap} before the first cut.`, 'Stop the cold saw and lock it out before the blade guard is opened.'];
  const md = (l: string[]): string => `# ${l[0]}\n\n${l.slice(1).join('\n\n')}\n`;
  const pdf = (l: string[], extra: PdfLine[] = []): Uint8Array => pdfFixture([{ lines: [{ text: l[0]!, y: 760, size: 18 }, ...l.slice(1).map((text, i) => ({ text, y: 710 - i * 40, size: 11 })), ...extra] }]);
  let n = 0;
  const library = async (files: Record<string, string | Uint8Array>) => {
    const root = path.join(tmp, `w${++n}`); const docs = path.join(root, 'docs'); fs.mkdirSync(docs, { recursive: true }); for (const [f, data] of Object.entries(files)) fs.writeFileSync(path.join(docs, f), data);
    const config: LibrarianConfig = { corpora: [{ id: 'shop', title: 'Shop', paths: [docs], root: docs, everywhere: true, extensions: ['.md', '.txt', '.pdf'], semantic: false, metadata: true }], storeDir: path.join(root, 'store'), builtin: false };
    const lib = createLibrarian({ config, env: { HOME: tmp, PATH: process.env['PATH'] ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' }, cwd: root }); await lib.refresh('shop'); return lib;
  };
  const names = (hits: Array<{ rel: string }>): string[] => [...new Set(hits.map((h) => h.rel))].sort();

  it('a text file and its PDF copy: the text file, with `copies`; `allCopies` lists both; the answer reads both as before', async () => {
    const lib = await library({ 'guide.md': md(body('3 mm')), 'guide copy.pdf': pdf(body('3 mm')) });
    const all = await lib.search(Q, { allCopies: true }); expect(names(all.hits)).toEqual(['guide copy.pdf', 'guide.md']); expect(all.hits.every((h) => h.copies === undefined)).toBe(true);
    const one = await lib.search(Q); expect(names(one.hits)).toEqual(['guide.md']); expect(one.hits[0]!.copies).toEqual(['guide copy.pdf']); expect(one.hits.map((h) => h.n)).toEqual(one.hits.map((_h, i) => i + 1));
    expect(names((await lib.answer(Q)).hits)).toEqual(['guide copy.pdf', 'guide.md']);
    expect(names((await lib.search(Q, { dedupe: 'document' })).hits)).toEqual(['guide.md']);
  });
  it.each<[string, () => Record<string, string | Uint8Array>]>([
    ['one changed limit', () => ({ 'a.md': md(body('3 mm')), 'a.pdf': pdf(body('5 mm')) })],
    ['a decimal point', () => ({ 'a.md': md(body('1.5 mm')), 'a.pdf': pdf(body('15 mm')) })],
    ['a sign', () => ({ 'a.md': md(body('-3 mm')), 'a.pdf': pdf(body('3 mm')) })],
    ['revision A and revision B', () => ({ 'a.md': md(body('3 mm', 'A')), 'a.pdf': pdf(body('3 mm', 'B')) })],
    ['two different documents with one number', () => ({ 'a.md': md(body('3 mm')), 'b.pdf': pdf(['Cold saw cleaning', 'Document No: SOP-7', 'Revision: A', 'Brush the chips off the cold saw blade guard gap after every shift.']) })],
    ['two different documents with one title', () => ({ 'a.md': md(body('3 mm')), 'b.pdf': pdf(body('3 mm', 'A', 'SOP-8')) })],
    ['a translation', () => ({ 'a.md': md(body('3 mm')), 'b.pdf': pdf(['Cold saw guide', 'Document No: SOP-7', 'Revision: A', 'Stel de spleet van de cold saw blade guard gap in op 3 mm.']) })],
    ['a step the PDF has and the text file has not', () => ({ 'a.md': md(body('3 mm')), 'a.pdf': pdf(body('3 mm'), [{ text: 'Wear eye protection at the cold saw.', y: 300, size: 11 }]) })],
    ['no document number', () => ({ 'a.md': md(body('3 mm').filter((l) => !l.startsWith('Document No'))), 'a.pdf': pdf(body('3 mm').filter((l) => !l.startsWith('Document No'))) })],
    ['two PDF files and no text file', () => ({ 'a.pdf': pdf(body('3 mm')), 'b.pdf': pdf(body('3 mm')) })],
  ])('both stay listed: %s', async (_what, files) => {
    const lib = await library(files()); const one = await lib.search(Q); const all = await lib.search(Q, { allCopies: true });
    expect(names(one.hits)).toEqual(names(all.hits)); expect(names(one.hits)).toHaveLength(2); expect(one.hits.some((h) => h.copies)).toBe(false);
  });
  it('a PDF with a running header is left alone', async () => {
    const page = (k: number) => ({ lines: [{ text: `Shop sheet limit ${k} bar`, y: 770, size: 11 }, ...body('3 mm').slice(1).map((text, i) => ({ text: k === 1 ? text : `page ${k} ${text}`, y: 700 - i * 40, size: 11 }))] });
    const lib = await library({ 'a.md': md(body('3 mm')), 'a.pdf': pdfFixture([page(1), page(2), page(3)]) });
    expect(names((await lib.search(Q)).hits)).toEqual(['a.md', 'a.pdf']);
  });
  it('the comparison sets layout aside and nothing else', () => {
    expect(comparedText('# Guide\n\n- **Set** the gap.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')).toBe(comparedText('Guide\nSet the\ngap.\na b\n1 2', true));
    for (const [a, b] of [['10² Pa', '102 Pa'], ['| a |  | 5 |', '| a | 5 |  |'], ['- 5 mm', '5 mm'], ['> 5 bar', '5 bar'], ['5 MA', '5 mA'], ['1. Stop', '2. Stop']]) expect(comparedText(a!)).not.toBe(comparedText(b!));
  });
});
