// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The additive `extract` / `sensitive` keys of corpora.json, the default extension lists, the scanner's limits for extracted types, and the format list staying equal to the extractor registry.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/config.js';
import { EXTRACT_EXTENSIONS, DEFAULT_EXTRACT_SETTINGS, resolveExtractConfig } from '../../src/extractFormats.js';
import { DEFAULT_EXTRACT_CONFIG, EXTRACTORS } from '../../src/extract/index.js';
import { LEGACY_SETUP_EXTENSIONS, SETUP_DEFAULT_EXTENSIONS, scanDirectory } from '../../src/scan.js';
import { normalizeExtensions } from '../../src/setup.js';

let tmp: string;
beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-extcfg-'))); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('format lists and defaults', () => {
  it('the extension list equals what the extractor registry reads, and the defaults equal the extractor defaults', () => {
    expect([...EXTRACT_EXTENSIONS].sort()).toEqual(EXTRACTORS.flatMap((x) => x.extensions).sort());
    const d = resolveExtractConfig({}); expect(d).toMatchObject({ maxFileMB: DEFAULT_EXTRACT_CONFIG.maxFileMB, maxPages: DEFAULT_EXTRACT_CONFIG.maxPages, maxTextKB: DEFAULT_EXTRACT_CONFIG.maxTextKB, timeoutSec: DEFAULT_EXTRACT_CONFIG.timeoutSec, maxRows: DEFAULT_EXTRACT_CONFIG.maxRows, maxGroupChars: DEFAULT_EXTRACT_CONFIG.maxGroupChars, concurrency: DEFAULT_EXTRACT_SETTINGS.concurrency });
  });
  it('new corpora gain .docx .xlsx .pdf .csv .tsv; the legacy list is kept for entries without extensions', () => {
    expect(normalizeExtensions(undefined)).toEqual(SETUP_DEFAULT_EXTENSIONS);
    for (const e of ['.docx', '.xlsx', '.pdf', '.csv', '.tsv']) expect(SETUP_DEFAULT_EXTENSIONS).toContain(e);
    expect(LEGACY_SETUP_EXTENSIONS).toEqual(['.md', '.mdx', '.txt', '.rst', '.adoc', '.html', '.htm']);
  });
});

describe('corpora.json extract / sensitive', () => {
  it('reads the block with the design defaults, keeps `sensitive`, accepts ocr and vision silently, repairs bad values', () => {
    const home = path.join(tmp, 'home'); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true });
    fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ corpora: [
      { id: 'a', paths: [tmp], extensions: ['.pdf'], extract: { pdf: false, maxFileMB: 5, maxPages: -3, bogus: 1, timeoutSec: 'x' }, sensitive: true, ocr: { enabled: true, engine: 'tesseract-wasm' }, vision: { enabled: false } },
      { id: 'b', paths: [tmp] },
    ] }));
    const cfg = loadConfig({ HOME: home } as NodeJS.ProcessEnv, tmp, null);
    const a = cfg.corpora.find((c) => c.id === 'a')!; const b = cfg.corpora.find((c) => c.id === 'b')!;
    expect(a.extract).toEqual({ pdf: false, maxFileMB: 5 }); expect(a.sensitive).toBe(true); expect(b.extract).toBeUndefined(); expect(b.sensitive).toBeUndefined();
    expect(resolveExtractConfig(a)).toMatchObject({ pdf: false, maxFileMB: 5, maxPages: 400, timeoutSec: 120, maxTextKB: 2000 });
  });
});

describe('scanner limits for extracted types', () => {
  it('source limit is extract.maxFileMB (not 2 MB); a text file keeps the 2 MB limit; a switched-off format is reported, not scanned; secret-looking names and symlinks are skipped', () => {
    const d = path.join(tmp, 'scan'); fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'big.pdf'), Buffer.alloc(3_000_000, 1)); fs.writeFileSync(path.join(d, 'huge.docx'), Buffer.alloc(1_500_000, 1));
    fs.writeFileSync(path.join(d, 'long.md'), 'x'.repeat(2_500_000)); fs.writeFileSync(path.join(d, 'credentials.pdf'), 'x'); fs.writeFileSync(path.join(d, 'ok.xlsx'), 'x');
    fs.symlinkSync(path.join(d, 'ok.xlsx'), path.join(d, 'link.xlsx'));
    const exts = ['.md', '.pdf', '.docx', '.xlsx'];
    const r = scanDirectory(d, { extensions: exts, enforceCaps: true });
    expect(r.files.map((f) => path.basename(f)).sort()).toEqual(['big.pdf', 'huge.docx', 'ok.xlsx']);   // 3 MB pdf passes: the document limit is 100 MB
    expect(r.skipped).toMatchObject({ tooLarge: 1, secretLike: 1, symlinks: 1, sourceTooLarge: 0 }); expect(r.extractable).toEqual({ '.pdf': 1, '.docx': 1, '.xlsx': 1 }); expect(r.bytes).toBe(0);   // source bytes of documents are not counted against the text cap
    const small = scanDirectory(d, { extensions: exts, enforceCaps: true, extract: { maxFileMB: 2 } });
    expect(small.skipped.sourceTooLarge).toBe(1); expect(small.files.map((f) => path.basename(f)).sort()).toEqual(['huge.docx', 'ok.xlsx']);
    const off = scanDirectory(d, { extensions: exts, enforceCaps: true, extract: { pdf: false } });
    expect(off.switchedOff).toEqual({ '.pdf': 1 }); expect(off.files.map((f) => path.basename(f))).not.toContain('big.pdf');
  });
});
