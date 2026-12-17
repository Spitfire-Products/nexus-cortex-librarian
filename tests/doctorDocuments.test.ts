// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `doctor` on a library of Word files. sgrep cannot read a .docx: probing the raw folder answered "semantic error" in milliseconds although `search` finds the documents through the extracted-text copy
// (`<store>/<library>/mirror/`, one more sgrep root). doctor now probes the roots a search uses: folders that hold text files, plus the copy when it exists; a folder of documents only is "not probed",
// and a library whose documents are not extracted yet says so. The fake sgrep behaves like the real one on this point: it answers for a folder with text files in it and fails for a folder without.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CorpusConfig, LibrarianConfig } from '../src/config.js';
import { doctorExitCode, doctorReport, formatDoctor, PROBE_QUERY } from '../src/doctor.js';
import { extractCorpus } from '../src/extractPhase.js';
import { openLibrary } from '../src/library.js';
import { resetSemanticHealth, semanticHealth, sgrepSearch } from '../src/sgrep.js';
import { formatStatus, libraryStatus } from '../src/status.js';
import { resetCaches } from '../src/store.js';
import { docxFixture, wp } from './extract/helpers.js';

let tmp: string; let docs: string; let store: string; let calls: string; let env: NodeJS.ProcessEnv; let n = 0;
const para = (s: string) => wp(s + ' This sentence is here so that the extracted passage is long enough to be kept as a passage of its own.');
const put = (name: string, data: Uint8Array | string) => fs.writeFileSync(path.join(docs, name), data);
const cfg = (): LibrarianConfig => ({ corpora: [{ id: 'docs', title: 'Docs', paths: [docs], root: docs, extensions: ['.md', '.docx'] } satisfies CorpusConfig], storeDir: store });
const mirror = () => path.join(store, 'docs', 'mirror');
const probed = (): string[] => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter(Boolean) : []);
const report = () => doctorReport(cfg(), { env, cwd: docs, corpus: 'docs' });

beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-docdoc-'))); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
beforeEach(() => {
  n++; const home = path.join(tmp, `h${n}`); docs = path.join(home, 'docs'); store = path.join(home, 'store'); calls = path.join(home, 'sgrep.calls'); fs.mkdirSync(docs, { recursive: true });
  const sgrep = path.join(home, 'sgrep');   // the last argument is the folder: answer when it holds text files, fail (as sgrep does for a folder of Word files) when it does not
  fs.writeFileSync(sgrep, `#!/bin/sh\nfor a; do root=$a; done\necho "$root" >> '${calls}'\nf=$(find "$root" -type f \\( -name '*.md' -o -name '*.txt' \\) 2>/dev/null | sort | head -1)\nif [ -n "$f" ]; then p=\${f#$root/}; echo "[{\\"path\\":\\"$p\\",\\"start\\":1,\\"end\\":3,\\"scores\\":{\\"semantic\\":0.337}}]"; else echo "sgrep: no readable files" >&2; exit 1; fi\n`); fs.chmodSync(sgrep, 0o755);
  env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: sgrep } as NodeJS.ProcessEnv; resetCaches(); resetSemanticHealth();
  put('Manual.docx', docxFixture({ body: wp('Shop manual', { style: 'Heading1' }) + para('The press brake must be locked out before any die change.') }));
  put('Safety.docx', docxFixture({ body: wp('Safety rules', { style: 'Heading1' }) + para('Eye protection is required in every area of the machine shop.') }));
  put('Parts.docx', docxFixture({ body: wp('Spare parts', { style: 'Heading1' }) + para('Spare pins are kept in bin A1 beside the main tool crib.') }));
});

describe('a library of Word files only', () => {
  it('the fixture reproduces the report: sgrep on the raw folder fails in milliseconds', () => {
    sgrepSearch(PROBE_QUERY, docs, 5, path.join(store, '.sgrep-cache'), env); expect(semanticHealth()[docs]).toMatchObject({ state: 'error', hits: 0 });
  });
  it('after index: the raw folder is not probed (it holds only documents), the extracted-text copy is, and the library is ok (exit 0, level 1 with sgrep ok)', async () => {
    const c = cfg().corpora[0]!; await extractCorpus(c, store); expect(fs.readdirSync(mirror()).sort()).toEqual(['Manual.docx.md', 'Parts.docx.md', 'Safety.docx.md']);
    const r = report(); const d = r.corpora[0]!;
    expect(d.folders).toEqual([{ path: mirror(), state: 'ok', ms: expect.any(Number), hits: 1, kind: 'extracted-text' }]); expect(d).toMatchObject({ status: 'ok', level: 1, levelNote: 'word matching + sgrep ok' }); expect(d.degraded).toBeUndefined(); expect(d.extractedText).toBeUndefined();
    expect(d.notProbed).toEqual([{ path: docs, reason: 'only Word, Excel, PDF or CSV files, which sgrep cannot read: they are searched through the extracted-text copy' }]);
    expect(r.ok).toBe(true); expect(doctorExitCode(r)).toBe(0); expect(probed()).toEqual([mirror()]);   // the raw folder never reached sgrep
    const t = formatDoctor(r); expect(t).toMatch(/\n {2}semantic ok +\d+ ms +1 hits +.*\/mirror {2}\(extracted-text copy\)\n/); expect(t).toContain(`  not probed: ${docs}  (only Word, Excel, PDF or CSV files, which sgrep cannot read: they are searched through the extracted-text copy)`);
    expect(t).not.toMatch(/semantic error|returned an error/); expect(t).toContain('  level: 1 (word matching + sgrep ok)'); expect(t).toContain('Semantic search is working (or off by choice) for all 1 registered library (docs).');
  });
  it('doctor probes roots that a search also asks sgrep about, and the copy is the one that answers', async () => {
    await extractCorpus(cfg().corpora[0]!, store); report(); const byDoctor = probed(); fs.rmSync(calls);
    const lib = openLibrary({ ...cfg(), corpora: [{ ...cfg().corpora[0]!, semanticOnlyMin: 0.3 }] }, env); const hits = lib.search('overview of the main topics', { corpus: 'docs' });
    const bySearch = probed(); for (const root of byDoctor) expect(bySearch).toContain(root); expect(bySearch).toContain(mirror());
    expect(hits.some((h) => h.via.includes('semantic') && h.file.endsWith('Manual.docx'))).toBe(true);   // the semantic hit came through the copy, cited as the original document
  });
  it('before index (documents not extracted yet): nothing is probed, nothing reads as an error, and the line says to run index', () => {
    const r = report(); const d = r.corpora[0]!;
    expect(d.folders).toEqual([]); expect(d).toMatchObject({ status: 'ok', extractedText: 'unextracted', level: 1, levelNote: 'word matching only: no extracted text yet: run index' }); expect(d.degraded).toBeUndefined(); expect(d.notProbed).toHaveLength(1);
    expect(doctorExitCode(r)).toBe(0); expect(probed()).toEqual([]);
    const t = formatDoctor(r); expect(t).toContain('  no extracted text yet: run nexus-librarian index docs (until then semantic search has nothing to read in its document files)'); expect(t).toContain('  level: 1 (word matching only: no extracted text yet: run index)'); expect(t).not.toMatch(/semantic error|returned an error/);
  });
  it('documents that were read and hold no text (here: files that are not Word files) say so instead of asking for another index', async () => {
    for (const f of fs.readdirSync(docs)) fs.writeFileSync(path.join(docs, f), 'this is not a Word file at all');
    await extractCorpus(cfg().corpora[0]!, store); expect(fs.existsSync(mirror())).toBe(false);
    const d = report().corpora[0]!; expect(d).toMatchObject({ status: 'ok', extractedText: 'empty', folders: [], levelNote: 'word matching only: no extracted text: its document files hold no text' });
    expect(formatDoctor(report())).toContain('  no extracted text: its document files were read and hold no text (see the extraction lines above)');
  });
});

describe('a library of text and Word files', () => {
  it('probes the folder (it holds text files) AND the copy; both are reported', async () => {
    put('notes.md', '# Shop notes\n\nThe notes board by the door lists the shift handover items for the whole week.\n'); await extractCorpus(cfg().corpora[0]!, store);
    const d = report().corpora[0]!; expect(d.folders.map((f) => [f.path, f.state, f.kind])).toEqual([[docs, 'ok', undefined], [mirror(), 'ok', 'extracted-text']]); expect(d.notProbed).toBeUndefined(); expect(d.status).toBe('ok'); expect(probed()).toEqual([docs, mirror()]);
  });
  it('a real failure is still a failure: the copy answers with an error, the library is degraded and the sentence is the old one', async () => {
    put('notes.md', '# Shop notes\n\nThe notes board by the door lists the shift handover items for the whole week.\n'); await extractCorpus(cfg().corpora[0]!, store);
    fs.writeFileSync(env['SGREP']!, '#!/bin/sh\necho nope >&2\nexit 1\n'); const r = report(); expect(r.corpora[0]).toMatchObject({ status: 'degraded', degraded: 'error' }); expect(doctorExitCode(r)).toBe(1); expect(formatDoctor(r)).toContain('semantic search failed for this library (sgrep returned an error)');
  });
  it('status is unchanged: it runs nothing and says sgrep is installed', async () => {
    await extractCorpus(cfg().corpora[0]!, store); const t = formatStatus(libraryStatus(docs, { env, builtinDir: null }, cfg())); expect(t).toContain('level: 1 (word matching + sgrep installed)'); expect(probed()).toEqual([]);
  });
});
