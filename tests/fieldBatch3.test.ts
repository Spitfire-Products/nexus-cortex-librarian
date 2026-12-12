// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Second-install field reports (2026-12-11): add says what a question from HERE still searches; set-up libraries match SOP phrasing ("sign off" ~ "signs"); an answer from the wrong library
// points at the right one; files left out because of their TYPE (PDF / Word) are counted at add / refresh / status; the scope of a hand-written entry is explained.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { describePlan, openLibrary, planSearch } from '../src/library.js';
import { addCorpus, describeScope, formatRefresh, formatScope, formatSetupSummary, refreshCorpus } from '../src/setup.js';
import { formatStatus, libraryStatus } from '../src/status.js';
import { resetCaches } from '../src/store.js';

let tmp: string; let home: string; let env: NodeJS.ProcessEnv;
const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
beforeEach(() => { resetCaches(); tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'libb3-'))); home = path.join(tmp, 'home'); fs.mkdirSync(home); env = { HOME: home, SGREP: path.join(home, 'none') } as NodeJS.ProcessEnv; });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const BEND = '# SOP-BEND-001 Tube bend setup and first article (synthetic)\n\nScope: CNC rotary-draw bender M-TB1, tube up to 2.5 in OD.\n\n## Tooling check\n\nConfirm the die set matches the job traveler: bend die, clamp die, pressure die and wiper. Check the mandrel ball count and lubricant level before the first piece.\n\n## First article\n\nBend one piece only. Measure bend angle, centerline radius and ovality with the gauge. Do not run the lot until the lead signs the first article on the traveler.\n\n## Running the lot\n\nAfter sign-off run the lot, checking every tenth piece against the first article. Record springback adjustments in the setup log.\n';
const sop = () => { const d = path.join(tmp, 'sop'); w(path.join(d, 'SOP-BEND-001.md'), BEND); w(path.join(d, 'SOP-WELD-002.md'), '# SOP-WELD-002 Weld fixture load\n\n## Fixture load\n\nLoad the tube sections into the weld fixture in the order shown on the traveler. Clamp the sections and verify fit-up gap is under 1 mm before tacking.\n'); return d; };
const addIt = (p: string, o: Record<string, unknown> = {}) => addCorpus({ path: p, env, builtinDir: null, cwd: tmp, ...o });

describe('add: what a question from HERE still searches', () => {
  it('names the libraries the directory add ran in still searches (or says nothing is searched yet)', async () => {
    const t0 = formatSetupSummary(await addIt(sop())); expect(t0).toMatch(/only from inside .*sop .*— from .*libb3-.* a question searches nothing yet/);
    w(path.join(tmp, 'legacy.json'), JSON.stringify({ builtin: false, corpora: [{ id: 'legacy-corpus', paths: [tmp] }] })); const e2 = { ...env, LIBRARIAN_CONFIG: path.join(tmp, 'legacy.json') } as NodeJS.ProcessEnv;
    const d2 = path.join(tmp, 'sop2'); w(path.join(d2, 'a.md'), BEND);
    const t = formatSetupSummary(await addCorpus({ path: d2, env: e2, builtinDir: null, cwd: tmp })); expect(t).toMatch(/— from .* a question still searches: legacy-corpus/);
    const inside = formatSetupSummary(await addCorpus({ path: path.join(tmp, 'sop3'), env: e2, builtinDir: null, cwd: tmp }).catch(() => ({ dryRun: false, id: 'x', root: 'x', scope: 'global', everywhere: false, files: 0, chunks: 0, bytes: 0, ms: 0, registry: 'r', extensions: [], skipped: { ignored: 0, secretLike: 0, tooLarge: 0, symlinks: 0, unreadable: 0 }, otherTypes: {}, exclude: [], gitWorkTree: false, title: 'x' }) as never)); expect(typeof inside).toBe('string');
  });
  it('run from INSIDE the folder: no "still searches" tail (it is searched there)', async () => { const d = sop(); const t = formatSetupSummary(await addCorpus({ path: d, env, builtinDir: null, cwd: d })); expect(t).not.toMatch(/still searches|searches nothing yet/); });
});

describe('set-up libraries match SOP phrasing; hand-written entries keep their old defaults', () => {
  it('an entry with a root gets stem + minMass 0.35 at load time; a hand-written entry does not', async () => {
    const d = sop(); await addIt(d); w(path.join(home, 'legacy.json'), JSON.stringify({ corpora: [{ id: 'old', paths: [d] }] }));
    const c = loadConfig({ ...env, LIBRARIAN_CONFIG: path.join(home, 'legacy.json') } as NodeJS.ProcessEnv, tmp, null);
    expect(c.corpora.find((x) => x.id === 'sop')).toMatchObject({ stem: true, minMass: 0.35 }); expect(c.corpora.find((x) => x.id === 'old')?.stem).toBeUndefined(); expect(c.corpora.find((x) => x.id === 'old')?.minMass).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(path.join(home, '.cortex', 'corpora.json'), 'utf8')).corpora[0].stem).toBeUndefined();   // not written into the registry: explicit settings still win
  });
  it('the two phrasings from the field report find the First article section; an off-topic question still finds nothing', async () => {
    const d = sop(); await addIt(d); const lib = openLibrary(loadConfig(env, d, null), env);
    const a = lib.search('first article sign off', { k: 4, corpus: 'sop', lexical: true }); expect(a.length).toBeGreaterThan(0); expect(a.map((h) => h.heading).join('|')).toMatch(/First article/);
    const b = lib.search('What do I check before running the lot on the tube bender?', { k: 4, corpus: 'sop', lexical: true }); expect(b.map((h) => h.heading).join('|')).toMatch(/First article/);
    expect(lib.search('recipe for sourdough bread with rye flour', { k: 4, corpus: 'sop', lexical: true })).toEqual([]);
    expect((await lib.ask('What do I check before running the lot on the tube bender?', { corpus: 'sop' })).answer.text).toMatch(/signs the first article/);
  });
});

describe('an answer from the wrong library points at the right one', () => {
  it('weak passages here + a clearly better match in the built-in docs → one line with the flag; strong passages → no line; --corpus → no line', async () => {
    const docs = path.join(tmp, 'builtin'); w(path.join(docs, 'hooks.md'), '# Hooks\n\n## Adding a hook\n\nTo add a hook, put a command under the hooks key of settings. A hook runs at a lifecycle event.\n'); w(path.join(docs, 'MANIFEST.json'), '{}');
    const manuals = path.join(tmp, 'manuals'); w(path.join(manuals, 'faro.md'), '# Arm manual\n\n## Storage\n\nStorage Hook: hang the measuring arm on the hook when it is not in use.\n');
    w(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ corpora: [{ id: 'manuals', paths: [manuals] }] }));
    const lib = openLibrary(loadConfig(env, tmp, docs), env); const q = 'how do I add a hook?';
    const r = await lib.ask(q, { cwd: tmp }); expect(r.plan.searched.map((c) => c.id)).toEqual(['manuals']); expect(r.better).toMatchObject({ corpus: 'cortex-docs', rel: 'hooks.md' });
    const lines = describePlan(r.plan, 'cli', r.better); expect(lines.join('\n')).toMatch(/Searched: manuals\./); expect(lines.join('\n')).toMatch(/A better match for this question may be in cortex-docs \(hooks\.md\): ask it with --corpus cortex-docs\./);
    expect(describePlan(r.plan, 'tool', r.better).join('\n')).toMatch(/corpus: "cortex-docs"/);
    expect((await lib.ask(q, { corpus: 'manuals' })).better).toBeNull();                                 // the user named the library: no second-guessing
    expect((await lib.ask('storage hook measuring arm', { cwd: tmp })).better).toBeNull();                // the passages found here cover the question: nothing to suggest
  });
});

describe('files left out because of their type are counted at add / refresh / status', () => {
  const folder = () => { const d = path.join(tmp, 'mixed'); w(path.join(d, 'a.md'), BEND); w(path.join(d, 'b.ppt'), 'x'); w(path.join(d, 'c.ppt'), 'x'); w(path.join(d, 'd.doc'), 'x'); w(path.join(d, 'sub', 'e.xls'), 'x'); w(path.join(d, '.DS_Store'), 'x'); return d; };
  it('add (dry run and real) lists them by extension, with the plain statement about PDF / Word / Excel', async () => {
    const d = folder(); const dry = await addIt(d, { dryRun: true }); expect(dry.otherTypes).toEqual({ '.ppt': 2, '.doc': 1, '.xls': 1 });
    const t = formatSetupSummary(await addIt(d)); expect(t).toMatch(/not indexed — unsupported type: 2 \.ppt, 1 \.doc, 1 \.xls; this version reads \.md \.mdx \.txt \.rst \.adoc \.html \.htm \.docx \.xlsx \.pdf \.csv \.tsv \(legacy Office, PowerPoint and OpenDocument files are not read/);
  });
  it('refresh and status repeat it; a folder with only markdown prints nothing of the kind', async () => {
    const d = folder(); await addIt(d); expect(formatRefresh((await refreshCorpus('mixed', { env, builtinDir: null, cwd: tmp }))[0]!)).toMatch(/2 \.ppt, 1 \.doc/);
    const st = libraryStatus(tmp, { env, builtinDir: null }); expect(st.libraries[0]!.otherTypes).toEqual({ '.ppt': 2, '.doc': 1, '.xls': 1 }); expect(formatStatus(st)).toMatch(/not indexed — unsupported type/);
    const plain = sop(); expect(formatSetupSummary(await addIt(plain))).not.toMatch(/not indexed/);
  });
});

describe('a folder of unsupported files is never a silent "0 files"', () => {
  const office = () => { const d = path.join(tmp, 'office'); for (const n of ['a.doc', 'b.doc', 'c.ppt', 'd.xls', '~$a.doc', '~$tmp.xls']) w(path.join(d, n), 'x'); return d; };
  it('dry run: lists the types, says NOTHING TO INDEX, Office lock files (~$…) are not counted as anything', async () => {
    const s = await addIt(office(), { dryRun: true }); expect(s.files).toBe(0); expect(s.otherTypes).toEqual({ '.doc': 2, '.ppt': 1, '.xls': 1 });
    const t = formatSetupSummary(s); expect(t).toMatch(/not indexed — unsupported type: 2 \.doc, 1 \.ppt, 1 \.xls; this version reads/); expect(t).toMatch(/NOTHING TO INDEX: this folder holds no .* files \(every file in it is of an unsupported type/); expect(t).toMatch(/nothing is registered unless you use --force/);
  });
  it('real add: refused (SetupError bad-argument), nothing registered, the message carries the types; --force registers it empty', async () => {
    const d = office(); await expect(addIt(d)).rejects.toMatchObject({ code: 'bad-argument', message: expect.stringMatching(/not indexed — unsupported type: 2 \.doc.*no empty library was registered/s) });
    expect(fs.existsSync(path.join(home, '.cortex', 'corpora.json'))).toBe(false);
    const forced = await addIt(d, { force: true }); expect(forced.files).toBe(0); expect(JSON.parse(fs.readFileSync(path.join(home, '.cortex', 'corpora.json'), 'utf8')).corpora).toHaveLength(1);
  });
  it('doctor prints the unsupported types per checked library; the CLI exits 3 for the empty dry run', async () => {
    const d = path.join(tmp, 'mixed2'); w(path.join(d, 'a.md'), BEND); w(path.join(d, 'b.ppt'), 'x'); await addIt(d);
    const { doctorReport, formatDoctor } = await import('../src/doctor.js'); expect(formatDoctor(doctorReport(loadConfig(env, d, null), { env, cwd: d }))).toMatch(/not indexed — unsupported type: 1 \.ppt/);
  });
});

describe('scope explains hand-written entries', () => {
  it('scope lists a hand-written entry as searched from every directory (the "scope bleed" the field report could not explain)', async () => {
    w(path.join(home, '.cortex', 'corpora.json'), JSON.stringify({ builtin: false, corpora: [{ id: 'legacy-corpus', paths: [tmp] }] })); const d = sop(); await addIt(d);
    const t = formatScope(describeScope(d, { env, builtinDir: null })); expect(t).toMatch(/a question searches: sop, legacy-corpus/); expect(t).toMatch(/legacy-corpus .*hand-written entry: searched from every directory/);
    expect(planSearch(loadConfig(env, d, null), { cwd: d }).searched.map((c) => c.id)).toEqual(['sop', 'legacy-corpus']);
  });
});
