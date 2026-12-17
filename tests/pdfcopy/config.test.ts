// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The `pdfCopy` block: what a configuration file may hold, how a library's block lays over the top-level one field by field, `false`, the defaults, the mistakes that are named instead of thrown, and the way a file's relative paths are read.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, loadConfigFile, mergeConfigs, restrictConfig, resolvePdfCopy, cleanPdfCopyBlock, mergePdfCopyBlocks, type LibrarianConfig } from '../../src/index.js';

const tmps: string[] = []; afterEach(() => { for (const t of tmps.splice(0)) fs.rmSync(t, { recursive: true, force: true }); });
const tmp = (): string => { const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pdfcfg-'))); tmps.push(t); return t; };

describe('cleaning a block', () => {
  it('absent stays absent, false is off, true and {} are on with the defaults, a non-object is a named mistake', () => {
    expect(cleanPdfCopyBlock(undefined)).toBeUndefined(); expect(cleanPdfCopyBlock(null)).toBeUndefined(); expect(cleanPdfCopyBlock(false)).toBe(false); expect(cleanPdfCopyBlock(true)).toEqual({}); expect(cleanPdfCopyBlock({})).toEqual({});
    expect(cleanPdfCopyBlock('yes')).toEqual({ _problems: ['"pdfCopy" must be an object (or true / false); the defaults are used'] });
  });
  it('keeps good values and names every bad one without throwing', () => {
    const b = cleanPdfCopyBlock({ converter: 'libreoffice', soffice: ' soffice ', timeoutSec: 90.7, extensions: ['DOCX', '.docm', 'docx', '.pdf', 'txt'], pages: 'fallback', colour: 1 }) as Record<string, unknown>;
    expect(b).toMatchObject({ converter: 'libreoffice', soffice: 'soffice', timeoutSec: 90, extensions: ['.docx', '.docm'], pages: 'fallback' }); expect(b['_problems']).toEqual(['unknown key "colour" in the pdfCopy block (ignored)', '"extensions": .pdf is not a Word file type (use .docx .docm .dotx .dotm)', '"extensions": .txt is not a Word file type (use .docx .docm .dotx .dotm)']);
    const bad = cleanPdfCopyBlock({ converter: 'word', soffice: '', timeoutSec: 0, extensions: 'docx', pages: 'sometimes' }) as { _problems: string[] }; expect(bad._problems).toHaveLength(5); expect(bad._problems.join('|')).toMatch(/converter.*libreoffice.*soffice.*timeoutSec.*extensions.*pages/);
    expect(cleanPdfCopyBlock({ timeoutSec: 4000 })).toMatchObject({ _problems: [expect.stringContaining('1 to 3600')] }); expect(cleanPdfCopyBlock({ timeoutSec: 4000 })).not.toHaveProperty('timeoutSec');
  });
  it('is idempotent: a cleaned block cleans to itself', () => { const once = cleanPdfCopyBlock({ pages: 'x', timeoutSec: 30 }); expect(cleanPdfCopyBlock(once)).toEqual(once); });
  it('a path is read from the folder of the file that names it; ~/ is the home folder; a bare command name stays a name', () => {
    const env = { HOME: '/srv/home' } as NodeJS.ProcessEnv; const at = (soffice: string): string | undefined => (cleanPdfCopyBlock({ soffice }, { file: '/etc/lib/corpora.json', env }) as { soffice?: string }).soffice;
    expect(at('./bin/soffice')).toBe(path.resolve('/etc/lib/bin/soffice')); expect(at('~/lo/soffice')).toBe(path.join('/srv/home', 'lo/soffice')); expect(at('libreoffice')).toBe('libreoffice'); expect(at('/opt/lo/program/soffice')).toBe('/opt/lo/program/soffice');
  });
});

describe('merging and resolving', () => {
  it('a library block lays over the top-level block field by field; the other fields come from the top; false on the library is off; a top-level false means nothing', () => {
    expect(mergePdfCopyBlocks({ soffice: '/a', timeoutSec: 60, pages: 'fallback' }, { timeoutSec: 200 })).toEqual({ soffice: '/a', timeoutSec: 200, pages: 'fallback' });
    expect(mergePdfCopyBlocks({ soffice: '/a' }, false)).toBeUndefined(); expect(mergePdfCopyBlocks(false, { pages: 'fallback' })).toEqual({ pages: 'fallback' }); expect(mergePdfCopyBlocks(undefined, undefined)).toBeUndefined();
    const top = cleanPdfCopyBlock({ foo: 1 }), own = cleanPdfCopyBlock({ bar: 2 }); expect((mergePdfCopyBlocks(top, own) as { _problems: string[] })._problems).toHaveLength(2);
  });
  it('resolve: no block = off; the top-level block reaches every library; the defaults; a library can turn it off; the built-in docs never have one', () => {
    const lib = { id: 'a', paths: ['/x'] };
    expect(resolvePdfCopy({}, lib)).toBeNull(); expect(resolvePdfCopy({ pdfCopy: false as never }, lib)).toBeNull();
    expect(resolvePdfCopy({ pdfCopy: {} }, lib)).toEqual({ converter: 'libreoffice', timeoutSec: 180, extensions: ['.docx', '.docm', '.dotx', '.dotm'], pages: 'prefer', problems: [] });
    expect(resolvePdfCopy({ pdfCopy: { soffice: '/s', timeoutSec: 30 } }, { ...lib, pdfCopy: { timeoutSec: 99, pages: 'fallback' } })).toEqual({ converter: 'libreoffice', soffice: '/s', timeoutSec: 99, extensions: ['.docx', '.docm', '.dotx', '.dotm'], pages: 'fallback', problems: [] });
    expect(resolvePdfCopy({ pdfCopy: {} }, { ...lib, pdfCopy: false })).toBeNull(); expect(resolvePdfCopy({}, { ...lib, pdfCopy: true as never })).toMatchObject({ timeoutSec: 180 }); expect(resolvePdfCopy({ pdfCopy: {} }, { ...lib, builtin: true })).toBeNull();
    expect(resolvePdfCopy({ pdfCopy: { pages: 'x' as never } }, lib)!.problems).toHaveLength(1);
  });
  it('a configuration object given in code is cleaned too', () => { expect(resolvePdfCopy({ pdfCopy: { timeoutSec: 'soon' } as never }, { id: 'a', paths: [] })).toMatchObject({ timeoutSec: 180, problems: [expect.stringContaining('timeoutSec')] }); });
});

describe('the configuration files', () => {
  it('loadConfig reads the top-level block and a library block, makes soffice absolute from the file\'s folder, and the library override wins field by field', () => {
    const t = tmp(); const home = path.join(t, 'home'); fs.mkdirSync(path.join(home, '.cortex'), { recursive: true }); fs.mkdirSync(path.join(t, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, pdfCopy: { soffice: './tools/soffice', timeoutSec: 60 }, corpora: [{ id: 'a', paths: [path.join(t, 'docs')], pdfCopy: { pages: 'fallback' } }, { id: 'b', paths: [path.join(t, 'docs')], pdfCopy: false }, { id: 'c', paths: [path.join(t, 'docs')] }] }));
    const cfg = loadConfig({ HOME: home } as NodeJS.ProcessEnv, t); expect(cfg.pdfCopy).toEqual({ soffice: path.join(home, '.cortex', 'tools', 'soffice'), timeoutSec: 60 });
    const by = Object.fromEntries(cfg.corpora.map((c) => [c.id, resolvePdfCopy(cfg, c)])); expect(by['a']).toMatchObject({ pages: 'fallback', timeoutSec: 60, soffice: path.join(home, '.cortex', 'tools', 'soffice') }); expect(by['b']).toBeNull(); expect(by['c']).toMatchObject({ pages: 'prefer', timeoutSec: 60 });
    expect(restrictConfig(cfg, ['a']).pdfCopy).toEqual(cfg.pdfCopy);   // the allow-list removes libraries, not the block
  });
  it('loadConfigFile and mergeConfigs carry the block (the second file lays over the first)', () => {
    const t = tmp(); const f = path.join(t, 'one.json'); fs.writeFileSync(f, JSON.stringify({ pdfCopy: { soffice: 'soffice', pages: 'fallback' }, corpora: [{ id: 'a', paths: [t] }] }));
    const one = loadConfigFile(f); expect(one.pdfCopy).toEqual({ soffice: 'soffice', pages: 'fallback' });
    const merged = mergeConfigs(one, { corpora: [], pdfCopy: { timeoutSec: 20 } } as LibrarianConfig); expect(merged.pdfCopy).toEqual({ soffice: 'soffice', pages: 'fallback', timeoutSec: 20 });
  });
  it('without a block in any file the configuration has no pdfCopy key at all (nothing changes for an existing installation)', () => {
    const t = tmp(); const f = path.join(t, 'one.json'); fs.writeFileSync(f, JSON.stringify({ corpora: [{ id: 'a', paths: [t] }] })); const c = loadConfigFile(f); expect(Object.keys(c)).not.toContain('pdfCopy'); expect(Object.keys(c.corpora[0]!)).not.toContain('pdfCopy');
  });
});
