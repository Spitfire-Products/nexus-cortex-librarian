// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The facade side of the PDF copies: `open()` and the allow-list (a library's own copies are openable for its hits, another library's are refused), every hit has a `cite`, doctor / status say how many Word files have a copy, `documents()` rows,
// and a caller limited to one library never sees another library's copies, counts or file names anywhere.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createLibrarian, LibrarianError, type Librarian, type LibrarianHit, type LibrarianConfig } from '../../src/index.js';
import { formatDoctor } from '../../src/doctor.js';
import { formatStatus, libraryStatus } from '../../src/status.js';
import { resetCaches } from '../../src/store.js';
import { resetSofficeVersions } from '../../src/pdfCopyConvert.js';
import { makeWorld, type World } from '../api/world.js';
import { makePdfWorld, marked, docxOf, type PdfWorld } from './world.js';

const worlds: PdfWorld[] = []; const plain: World[] = [];
afterEach(() => { for (const w of worlds.splice(0)) w.cleanup(); for (const w of plain.splice(0)) w.cleanup(); resetCaches(); resetSofficeVersions(); });
const lib = (w: PdfWorld, cfg: LibrarianConfig = w.cfg, allowed?: string[]): Librarian => createLibrarian({ env: w.env, cwd: w.tmp, config: cfg, ...(allowed ? { allowedCorpora: allowed } : {}) });
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'no error'; } catch (e) { return e instanceof LibrarianError ? e.code : 'other:' + String(e); } };

/** Two Word libraries (`policies`, `secret-plans`) in one store, each with its own copies. */
async function twoLibraries(): Promise<{ w: PdfWorld; cfg: LibrarianConfig; other: string }> {
  const w = makePdfWorld({ docs: { 'Control of Documents.docx': { paras: Array.from({ length: 12 }, (_, i) => marked('a', i)) } }, fake: { perPage: 4 } }); worlds.push(w);
  const other = path.join(w.tmp, 'docs', 'secret-plans'); fs.mkdirSync(other, { recursive: true }); fs.writeFileSync(path.join(other, 'Hidden Roadmap.docx'), docxOf({ paras: Array.from({ length: 12 }, (_, i) => marked('s', i)) }));
  const cfg: LibrarianConfig = { ...w.cfg, corpora: [...w.cfg.corpora, { id: 'secret-plans', title: 'Secret plans', paths: [other], root: other, everywhere: true, extensions: ['.docx'], semantic: false }] };
  const L = lib(w, cfg); await L.refresh('policies'); await L.refresh('secret-plans'); return { w, cfg, other };
}

describe('open(): the library\'s own copies are openable, nothing else is', () => {
  it('a hit of another library\'s copy, forged into a hit of this library, is refused; the same hit for its own library is fine; a forged open.path is never read', async () => {
    const { w, cfg } = await twoLibraries(); const L = lib(w, cfg);
    const mine = (await L.search('zqa6x', { corpus: 'policies' })).hits[0]!; const theirs = (await L.search('zqs6x', { corpus: 'secret-plans' })).hits[0]!;
    expect(mine.open!.path).toBe(path.join(w.store, 'policies', 'pdfcopy', 'Control of Documents.docx.pdf')); expect(theirs.open!.path).toBe(path.join(w.store, 'secret-plans', 'pdfcopy', 'Hidden Roadmap.docx.pdf'));
    expect(L.open(theirs)).toMatchObject({ kind: 'pdf-copy', page: theirs.loc!.page });
    // a hit for `policies` whose file / loc.src is the copy of ANOTHER library
    const forged = JSON.parse(JSON.stringify(mine)) as LibrarianHit; forged.file = theirs.open!.path; forged.loc!.src = theirs.open!.path;
    expect(await code(() => L.open(forged))).toBe('invalid_argument'); expect(() => L.open(forged)).toThrow(/does not belong to library "policies"/);
    const forgedDoc = JSON.parse(JSON.stringify(mine)) as LibrarianHit; forgedDoc.file = theirs.file; forgedDoc.loc!.src = theirs.file; expect(await code(() => L.open(forgedDoc))).toBe('invalid_argument');   // (the other library's WORD file is refused as before)
    const lying = JSON.parse(JSON.stringify(mine)) as LibrarianHit; lying.open = { path: theirs.open!.path, page: 9, hint: 'x', kind: 'pdf-copy' }; expect(L.open(lying)).toEqual(mine.open);   // the path comes from the file and the library, not from the hit
    // a hit that names this library's OWN copy is accepted, and says which Word file it is a copy of
    const own = JSON.parse(JSON.stringify(mine)) as LibrarianHit; own.file = mine.open!.path; own.loc!.src = mine.open!.path;
    expect(L.open(own)).toEqual({ path: mine.open!.path, page: mine.loc!.page, kind: 'pdf-copy', hint: mine.open!.hint, original: mine.file });
    const outside = JSON.parse(JSON.stringify(mine)) as LibrarianHit; outside.file = path.join(w.store, 'policies', 'index.json'); outside.loc!.src = outside.file; expect(await code(() => L.open(outside))).toBe('invalid_argument');   // the rest of the store is not openable
    const sibling = JSON.parse(JSON.stringify(mine)) as LibrarianHit; sibling.file = path.join(w.store, 'policies', 'pdfcopy-evil', 'x.pdf'); sibling.loc!.src = sibling.file; expect(await code(() => L.open(sibling))).toBe('invalid_argument');   // (a folder whose name only starts the same)
  });
  it('a Librarian limited to `policies` cannot open a hit of `secret-plans` at all (unknown_corpus), whichever way the hit was made', async () => {
    const { w, cfg } = await twoLibraries(); const all = lib(w, cfg); const theirs = (await all.search('zqs6x', { corpus: 'secret-plans' })).hits[0]!; const mine = (await all.search('zqa6x', { corpus: 'policies' })).hits[0]!;
    const limited = lib(w, cfg, ['policies']); expect(await code(() => limited.open(theirs))).toBe('unknown_corpus'); expect(limited.open(mine)).toEqual(all.open(mine));
    const relabelled = JSON.parse(JSON.stringify(theirs)) as LibrarianHit; relabelled.corpus = 'policies'; expect(await code(() => limited.open(relabelled))).toBe('invalid_argument');
  });
});

describe('a caller limited to one library never sees another library\'s copies, counts or names', () => {
  it('list, search, answer, documents, refresh, doctor and open say nothing of the denied library', async () => {
    const { w, cfg } = await twoLibraries(); const L = lib(w, cfg, ['policies']);
    const outs: unknown[] = [await L.list(), await L.search('Marker roadmap plans', { k: 20 }), await L.answer('Marker roadmap plans'), await L.documents(), await L.documents('policies'), await L.refresh('policies'), await L.doctor()];
    const text = JSON.stringify(outs); for (const t of ['secret-plans', 'Hidden Roadmap', 'zqs6x', 'secret']) expect(text, t).not.toContain(t);
    expect((await L.search('zqs6x')).hits).toEqual([]); expect(await code(() => L.refresh('secret-plans'))).toBe('unknown_corpus'); expect(await code(() => L.documents('secret-plans'))).toBe('unknown_corpus'); expect(await code(() => L.doctor('secret-plans'))).toBe('unknown_corpus');
    const st = JSON.stringify(libraryStatus(w.tmp, { env: w.env, allowedCorpora: ['policies'] }, cfg)); expect(st).not.toContain('secret'); expect(st).toContain('policies');
    const d = await L.doctor(); expect(d.corpora.map((c) => c.id)).toEqual(['policies']); expect(d.corpora[0]!.pdfCopy).toMatchObject({ words: 1, rendered: 1 });
  });
});

describe('every hit has a cite (the facade only)', () => {
  it('a text passage with a heading cites `file › heading trail`, one without cites `file, lines a-b`; Word and answer sources too; none is empty', async () => {
    const w = makeWorld({ docx: true }); plain.push(w); fs.writeFileSync(path.join(w.dirs['engineering']!, 'flat.md'), 'The kiln temperature log is signed by the shift lead every morning before the first firing starts.\nA second line about the kiln.\n');
    const L = createLibrarian({ env: w.env, cwd: w.tmp, config: w.cfg }); await L.refresh('policies');
    const eng = (await L.search('rollback procedure restores previous container image', { corpus: 'engineering' })).hits[0]!; expect(eng.loc).toBeUndefined(); expect(eng.cite).toBe('deploy.md › Deployment runbook › Rollback');
    const flat = (await L.search('kiln temperature log signed shift lead', { corpus: 'engineering' })).hits[0]!; expect(flat.cite).toBe(`flat.md, lines ${flat.start}-${flat.end}`); expect(flat.heading).toBe('');
    const word = (await L.search('pin gauges calibration interval twelve months', { corpus: 'policies' })).hits[0]!; expect(word.cite).toBe('Quality Policy.docx › Calibration › Gauges');
    const ans = await L.answer('rollback procedure restores previous container image', { corpus: 'engineering' }); expect(ans.sources.length).toBeGreaterThan(0); for (const s of ans.sources) expect(typeof s.cite === 'string' && s.cite.length > 0).toBe(true); for (const h of ans.hits) expect(h.cite.length).toBeGreaterThan(0);
    for (const h of (await L.search('rollback kiln calibration quote ticket', { all: true, k: 20 })).hits) expect(h.cite.length, h.rel).toBeGreaterThan(0);
  });
});

describe('doctor, status, list', () => {
  it('doctor and status print `pdf copies: N of M Word files rendered (F failed, X absent converter)`, the converter and its version; the level line is the one it was', async () => {
    const w = makePdfWorld({ docs: { 'A.docx': { paras: Array.from({ length: 8 }, (_, i) => marked('k', i)) }, 'B.docx': { paras: Array.from({ length: 8 }, (_, i) => marked('l', i)) } }, fake: { perPage: 4, failWhen: 'zql3x' } }); worlds.push(w);
    const before = await lib(w, { ...w.cfg, pdfCopy: undefined as never }).doctor('policies'); const L = lib(w); expect((await L.doctor('policies')).corpora[0]!.pdfCopy).toMatchObject({ words: 0 });
    await L.refresh('policies'); const d = await L.doctor('policies'); const c = d.corpora[0]!;
    expect(c.pdfCopy).toMatchObject({ words: 2, rendered: 1, failed: 1, absent: 0, pending: 0, pages: 'prefer', converter: { state: 'present', path: w.fake.bin, version: 'LibreOffice 24.2.0.0 FAKE' } });
    const text = formatDoctor(d); expect(text).toContain('pdf copies: 1 of 2 Word files rendered (1 failed, 0 absent converter)'); expect(text).toContain(`soffice: ${w.fake.bin} (LibreOffice 24.2.0.0 FAKE)`);
    expect(c.level).toBe(before.corpora[0]!.level); expect(c.levelNote).toBe(before.corpora[0]!.levelNote); expect(d.ok).toBe(before.ok);
    const s = libraryStatus(w.tmp, { env: w.env }, w.cfg); expect(s.libraries[0]!.pdfCopy).toMatchObject({ words: 2, rendered: 1, failed: 1 }); expect(formatStatus(s)).toContain('pdf copies: 1 of 2 Word files rendered (1 failed, 0 absent converter)');
    const info = (await L.list())[0]!; expect(Object.keys(info).filter((k) => /pdf/i.test(k))).toEqual([]);   // list() is unchanged
  });
  it('without a converter: `soffice not found: pdf copies are off for this library`, and the count line names the absent converter', async () => {
    const w = makePdfWorld({ docs: { 'A.docx': { paras: Array.from({ length: 8 }, (_, i) => marked('m', i)) } }, block: { soffice: '/nonexistent/soffice' } }); worlds.push(w);
    const L = lib(w); await L.refresh('policies'); const d = await L.doctor('policies'); const text = formatDoctor(d);
    expect(text).toContain('pdf copies: 0 of 1 Word files rendered (0 failed, 1 absent converter)'); expect(text).toContain('soffice not found: pdf copies are off for this library'); expect(d.corpora[0]!.pdfCopy).toMatchObject({ converter: { state: 'absent' }, absent: 1 }); expect(d.ok).toBe(true);
    expect(formatStatus(libraryStatus(w.tmp, { env: w.env }, w.cfg))).toContain('pdf copies: 0 of 1 Word files rendered (0 failed, 1 absent converter)');
  });
  it('a mistake in the block is named by doctor and never throws', async () => {
    const w = makePdfWorld({ docs: { 'A.docx': { paras: Array.from({ length: 6 }, (_, i) => marked('n', i)) } }, block: { soffice: '/nonexistent/soffice', timeoutSec: 0, pages: 'sometimes', extensions: ['.pdf'], converter: 'word', colour: 'red' } as never }); worlds.push(w);
    const d = await lib(w).doctor('policies'); const text = formatDoctor(d); for (const t of ['"timeoutSec" must be a number from 1 to 3600', '"pages" must be "prefer" or "fallback"', '".pdf" is not a Word file type', '"converter" must be "libreoffice"', 'unknown key "colour"']) expect(text, t).toContain(t.replace('".pdf"', '.pdf'));
  });
});
