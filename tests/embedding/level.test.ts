// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The level of a library: every combination of the real state of its search legs.
import { describe, expect, it } from 'vitest';
import { formatLevel, levelOf, type LevelInput } from '../../src/level.js';

const L = (i: Partial<LevelInput> & Pick<LevelInput, 'sgrep'>) => formatLevel(levelOf({ semanticOff: false, engine: 'auto', ...i }));

describe('level 1: word matching, plus sgrep when it answers (no embedding block)', () => {
  it('names the sgrep state: ok / installed (status does not run it) / absent / timeout / error', () => {
    expect(L({ sgrep: 'ok' })).toBe('level: 1 (word matching + sgrep ok)');
    expect(L({ sgrep: 'installed' })).toBe('level: 1 (word matching + sgrep installed)');
    expect(L({ sgrep: 'absent' })).toBe('level: 1 (word matching only: sgrep absent)');
    expect(L({ sgrep: 'timeout' })).toBe('level: 1 (word matching only: sgrep timeout)');
    expect(L({ sgrep: 'error' })).toBe('level: 1 (word matching only: sgrep error)');
  });
  it('a library with semantic search off is word matching only whatever else is configured', () => {
    expect(L({ sgrep: 'ok', semanticOff: true })).toBe('level: 1 (word matching only: semantic search off for this library)');
    expect(L({ sgrep: 'ok', semanticOff: true, neural: { state: 'ok' } })).toBe('level: 1 (word matching only: semantic search off for this library)');
  });
});

describe('level 2: the neural embedding leg answers', () => {
  it('engine auto: it replaces sgrep, so sgrep is not mentioned (absent or not)', () => {
    expect(L({ sgrep: 'absent', neural: { state: 'ok' } })).toBe('level: 2 (word matching + neural embeddings ok)');
    expect(L({ sgrep: 'ok', neural: { state: 'ready' } })).toBe('level: 2 (word matching + neural embeddings ready)');
  });
  it('stale n of m: still level 2, and it says how many passages wait', () => {
    expect(L({ sgrep: 'ok', neural: { state: 'stale', embedded: 37, total: 40 } })).toBe('level: 2 (word matching + neural embeddings ok (3 of 40 passages not embedded yet))');
  });
  it('engine both: the two semantic legs, each with its state', () => {
    expect(L({ sgrep: 'ok', engine: 'both', neural: { state: 'ok' } })).toBe('level: 2 (word matching + neural embeddings ok + sgrep ok)');
    expect(L({ sgrep: 'absent', engine: 'both', neural: { state: 'ok' } })).toBe('level: 2 (word matching + neural embeddings ok; sgrep absent)');
  });
  it('engine embedding: sgrep is never mentioned', () => { expect(L({ sgrep: 'absent', engine: 'embedding', neural: { state: 'ok' } })).toBe('level: 2 (word matching + neural embeddings ok)'); });
});

describe('a neural leg that does not answer drops the library to level 1, and the line says what answers instead', () => {
  it('auto: sgrep (or words alone) takes over', () => {
    for (const state of ['absent', 'reindex', 'timeout', 'error', 'invalid'] as const) {
      expect(L({ sgrep: 'ok', neural: { state } })).toBe(`level: 1 (word matching + sgrep ok; neural embeddings ${state})`);
      expect(L({ sgrep: 'absent', neural: { state } })).toBe(`level: 1 (word matching only: neural embeddings ${state}; sgrep absent)`);
    }
  });
  it('embedding: words alone, whatever sgrep does', () => { expect(L({ sgrep: 'ok', engine: 'embedding', neural: { state: 'timeout' } })).toBe('level: 1 (word matching only: neural embeddings timeout)'); });
  it('both: each failing leg is named', () => { expect(L({ sgrep: 'absent', engine: 'both', neural: { state: 'error' } })).toBe('level: 1 (word matching only: neural embeddings error; sgrep absent)'); });
  it('the level is a number, 1 or 2, and the note is the text inside the brackets', () => {
    const l = levelOf({ semanticOff: false, engine: 'auto', sgrep: 'ok' }); expect(l).toEqual({ level: 1, note: 'word matching + sgrep ok' }); expect(formatLevel(l)).toBe(`level: ${l.level} (${l.note})`);
  });
});
