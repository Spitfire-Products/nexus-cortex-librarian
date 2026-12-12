// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Registry: extension lookup, magic-byte sniff, legacy / encrypted OLE2, unknown types return null.
import { describe, expect, it } from 'vitest';
import { resolveExtractor, sniffFormat } from '../../src/extract/registry.js';
import { docxFixture, ole2Fixture, pdfFixture, wp, xlsxFixture, zipOf } from './helpers.js';

const head = (b: Uint8Array): Uint8Array => b.subarray(0, 4096);

describe('registry', () => {
  it('sniffs the container from the first bytes', () => {
    expect(sniffFormat(head(docxFixture({ body: wp('x') })))).toBe('ooxml');
    expect(sniffFormat(head(zipOf({ 'readme.txt': 'hi' })))).toBe('zip');
    expect(sniffFormat(head(pdfFixture([{ lines: [{ text: 'x', y: 700 }] }])))).toBe('pdf');
    expect(sniffFormat(ole2Fixture())).toBe('ole2');
    expect(sniffFormat(new TextEncoder().encode('<!DOCTYPE html><html></html>'))).toBe('html');
    expect(sniffFormat(new TextEncoder().encode('a,b\n1,2\n'))).toBe('unknown');
    expect(sniffFormat(new Uint8Array(0))).toBe('unknown');
  });

  it('maps extensions to extractors', () => {
    const d = docxFixture({ body: wp('x') }); const x = xlsxFixture([{ name: 'S', rows: [['a']] }]); const p = pdfFixture([{ lines: [{ text: 'x', y: 700 }] }]);
    for (const [f, b, id] of [['a.docx', d, 'docx-mammoth'], ['a.DOCM', d, 'docx-mammoth'], ['a.dotx', d, 'docx-mammoth'], ['a.xlsx', x, 'xlsx-own'], ['a.xlsm', x, 'xlsx-own'], ['a.pdf', p, 'pdf-pdfjs'], ['a.csv', new TextEncoder().encode('a,b'), 'csv-table'], ['a.tsv', new TextEncoder().encode('a\tb'), 'csv-table']] as const) {
      const r = resolveExtractor(f, head(b)); expect(r?.kind, f).toBe('extractor'); if (r?.kind === 'extractor') expect(r.extractor.id, f).toBe(id);
    }
  });

  it('returns null for unknown types (the text path keeps them)', () => {
    expect(resolveExtractor('notes.md', new TextEncoder().encode('# hi'))).toBeNull();
    expect(resolveExtractor('notes.txt', new Uint8Array(0))).toBeNull();
    expect(resolveExtractor('archive.zip', head(zipOf({ 'a.txt': 'x' })))).toBeNull();
    expect(resolveExtractor('noextension', new Uint8Array(0))).toBeNull();
  });

  it('reports an OLE2 file as an unsupported legacy format', () => {
    for (const f of ['old.doc', 'old.xls', 'old.ppt']) { const r = resolveExtractor(f, ole2Fixture()); expect(r?.kind).toBe('unsupported'); expect((r as any).reason).toMatch(/legacy|convert/i); }
    const renamed = resolveExtractor('renamed.docx', ole2Fixture()); expect(renamed?.kind).toBe('unsupported');   // OLE2 without an encrypted package is a legacy file
  });

  it('reports an encrypted OOXML container as protected (needs the whole file)', () => {
    const enc = ole2Fixture(true);
    expect(resolveExtractor('locked.docx', head(enc), enc)?.kind).toBe('protected');
    expect(resolveExtractor('locked.xlsx', head(enc), enc)?.kind).toBe('protected');
  });

  it('follows the content when the extension lies', () => {
    const p = pdfFixture([{ lines: [{ text: 'x', y: 700 }] }]);
    const r = resolveExtractor('really-a-pdf.docx', head(p)); expect(r?.kind).toBe('extractor'); if (r?.kind === 'extractor') { expect(r.extractor.id).toBe('pdf-pdfjs'); expect(r.notes[0]).toMatch(/PDF/); }
    expect(resolveExtractor('zip.pdf', head(docxFixture({ body: wp('x') })))?.kind).toBe('unsupported');
    expect(resolveExtractor('page.pdf', new TextEncoder().encode('<html><body>saved</body></html>'))?.kind).toBe('unsupported');
  });

  it('names pptx as not yet supported instead of skipping it silently', () => {
    const r = resolveExtractor('deck.pptx', head(docxFixture({ body: wp('x') }))); expect(r?.kind).toBe('unsupported'); expect((r as any).reason).toMatch(/0\.2\.1/);
  });
});
