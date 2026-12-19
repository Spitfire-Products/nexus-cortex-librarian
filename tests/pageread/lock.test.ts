// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Page reading runs under the library's index lock (src/lock.ts), like every other step that writes the index: a refresh of a library another process is indexing waits or is refused, sends nothing while it waits, and two refreshes at once
// send each page once.
import { afterEach, describe, expect, it } from 'vitest';
import { LibrarianError } from '../../src/errors.js';
import { acquireLibraryLock } from '../../src/lock.js';
import { resetCaches } from '../../src/store.js';
import { makeScanWorld, type ScanWorld } from './world.js';

const worlds: ScanWorld[] = [];
afterEach(async () => { for (const w of worlds.splice(0)) await w.cleanup(); resetCaches(); });
const world = async (o: Parameters<typeof makeScanWorld>[0] = {}): Promise<ScanWorld> => { const w = await makeScanWorld({ pdfs: { 'Manual.pdf': ['text', 'scan', 'scan', 'scan'] }, ...o }); worlds.push(w); return w; };

describe('the index lock', () => {
  it('a refresh of a library that is being indexed is refused when it may not wait, and sends and draws nothing; when the lock is released it reads the pages', async () => {
    const w = await world(); const held = await acquireLibraryLock(w.store, w.id, { env: w.env }); expect(held).not.toBeNull();
    const env = { ...w.env, LIBRARIAN_LOCK_WAIT_SEC: '0' } as NodeJS.ProcessEnv; const { createLibrarian } = await import('../../src/index.js');
    const err = await createLibrarian({ env, cwd: w.tmp, config: w.cfg }).refresh(w.id).then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(LibrarianError); expect((err as LibrarianError).code).toBe('failed'); expect((err as LibrarianError).message).toMatch(/is being indexed by pid \d+/);
    expect(w.server.requests).toHaveLength(0); expect(w.raster.calls()).toHaveLength(0);
    held!.release(); const r = await w.lib().refresh(w.id); expect(r.pageRead).toMatchObject({ sent: 3, read: 3 });
  });

  it('a refresh that waits for the lock goes on when it is released', async () => {
    const w = await world(); const held = await acquireLibraryLock(w.store, w.id, { env: w.env }); const t0 = Date.now();
    const pending = w.lib().refresh(w.id); setTimeout(() => held!.release(), 600); const r = await pending;
    expect(Date.now() - t0).toBeGreaterThanOrEqual(500); expect(r.pageRead).toMatchObject({ sent: 3, read: 3 });
  });

  it('two refreshes of one library at once send each page once: the second finds the pages in the store', async () => {
    const w = await world(); const [a, b] = await Promise.all([w.lib().refresh(w.id), w.lib().refresh(w.id)]);
    expect(w.server.requests).toHaveLength(3); expect(w.raster.calls()).toHaveLength(3); expect([a.pageRead!.sent, b.pageRead!.sent].sort()).toEqual([0, 3]); expect([a.pageRead!.cached, b.pageRead!.cached].sort()).toEqual([0, 3]);
    expect((await w.lib().search('zqscan3x')).hits[0]!.cite).toBe('Manual.pdf, p.3 (OCR)');
  });
});
