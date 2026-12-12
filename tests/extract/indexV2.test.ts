// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// IndexFile.version 1 -> 2: a version 1 index (0.1.x) is rebuilt, never crashed on; the new file records the version.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildIndex, indexPath, resetCaches } from '../../src/store.js';

let tmp: string; let docs: string; let store: string;
beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-ixv2-'))); docs = path.join(tmp, 'docs'); store = path.join(tmp, 'store'); fs.mkdirSync(docs); fs.writeFileSync(path.join(docs, 'a.md'), '# Alpha\n\nThe alpha section holds a long enough paragraph of text.\n'); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const corpus = () => ({ id: 'v', paths: [docs], extensions: ['.md'] });

describe('index version', () => {
  it('writes version 2, and rebuilds a version 1 index instead of reading it', () => {
    resetCaches();
    const file = indexPath(store, 'v'); fs.mkdirSync(path.dirname(file), { recursive: true });
    const a = path.join(docs, 'a.md'); const st = fs.statSync(a);
    fs.writeFileSync(file, JSON.stringify({ version: 1, corpus: 'v', builtAt: 1, files: { [a]: { mtimeMs: st.mtimeMs, size: st.size, chunks: [{ id: 'old#0', file: a, heading: 'OLD', start: 1, end: 2, text: 'stale chunk from a version 1 index' }] } } }));
    const r = buildIndex(corpus(), store);
    expect(r.reparsed).toBe(1); expect(r.reused).toBe(0); expect(r.chunks.map((c) => c.heading)).toEqual(['Alpha']);
    const j = JSON.parse(fs.readFileSync(file, 'utf8')); expect(j.version).toBe(2);
    resetCaches(); const again = buildIndex(corpus(), store); expect(again.reparsed).toBe(0); expect(again.reused).toBe(1);   // the version 2 file is used
  });
  it('an unreadable or foreign index file is a first build, not an error', () => {
    resetCaches(); const file = indexPath(store, 'v'); fs.writeFileSync(file, '{ not json');
    expect(buildIndex(corpus(), store).chunks.length).toBe(1);
    resetCaches(); fs.writeFileSync(file, JSON.stringify({ version: 2, files: 'nope' })); expect(buildIndex(corpus(), store).chunks.length).toBe(1);
  });
});
