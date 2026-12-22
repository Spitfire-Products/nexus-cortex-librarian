// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// 0.12.3 Markdown hygiene: a leading front matter block is metadata only, HTML comments and empty anchors are not passage text, line numbers stay those of the file, and a library with none of these keeps the passages and the
// vector keys it had. tests/fixtures/md-hygiene/plain-keys-0122.json was taken with the 0.12.2 code before any change. Every name and sentence is invented.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLibrarian } from '../src/api.js';
import { chunkText } from '../src/chunk.js';
import type { CorpusConfig, LibrarianConfig } from '../src/config.js';
import { doctorReport, formatDoctor } from '../src/doctor.js';
import { openLibrary } from '../src/library.js';
import { frontMatterLines, markdownLines, MD_HYGIENE_VERSION } from '../src/mdHygiene.js';
import { metaCorpus } from '../src/metaPhase.js';
import { formatStatus, libraryStatus } from '../src/status.js';
import { buildIndex, indexPath, perf, readIndexFile, resetCaches, writeIndexFile, type FileEntry } from '../src/store.js';
import { chunkKeys } from '../src/vectors.js';

const golden = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./fixtures/md-hygiene/plain-keys-0122.json', import.meta.url)), 'utf8')) as { docs: Record<string, string>; passages: Array<{ rel: string; start: number; end: number; key: string }> };

const yaml = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./fixtures/md-hygiene/yaml-forms-0123.json', import.meta.url)), 'utf8')) as { docs: Record<string, string>; entries: Record<string, { chunks: Array<{ heading: string; start: number; end: number; text: string }>; mdv?: number }> };

const made: string[] = [];
afterEach(() => { resetCaches(); for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function world(docs: Record<string, string>, extra: Partial<CorpusConfig> = {}) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-md-'))); made.push(tmp);
  const root = path.join(tmp, 'docs'); const store = path.join(tmp, 'store'); const home = path.join(tmp, 'home'); fs.mkdirSync(home, { recursive: true });
  const write = (rel: string, text: string): string => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  for (const [rel, text] of Object.entries(docs)) write(rel, text);
  const corpus: CorpusConfig = { id: 'shop', paths: [root], semantic: false, extensions: ['.md', '.txt', '.html'], ...extra };
  const cfg: LibrarianConfig = { corpora: [corpus], storeDir: store, builtin: false };
  const env = { HOME: home, PATH: process.env.PATH ?? '', SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1' } as NodeJS.ProcessEnv;
  return { tmp, root, store, home, corpus, cfg, env, write };
}
type World = ReturnType<typeof world>;
const passages = (w: World) => { const idx = buildIndex(w.corpus, w.store); const keys = chunkKeys(w.corpus, w.store, idx.chunks); return idx.chunks.map((c, i) => ({ rel: path.relative(w.root, c.file).split(path.sep).join('/'), start: c.start, end: c.end, key: keys[i]!, heading: c.heading, text: c.text })); };
const bare = (p: ReturnType<typeof passages>) => p.map(({ rel, start, end, key }) => ({ rel, start, end, key }));
/** The index a 0.12.2 install would have stored: every file cut without the hygiene rules. */
function writeOldIndex(w: World, rels: string[]): void {
  const files: Record<string, FileEntry> = {};
  for (const rel of rels) { const f = path.join(w.root, rel); const st = fs.statSync(f); files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: chunkText(f, fs.readFileSync(f, 'utf8'), path.extname(f)), chunkv: 2 }; }
  writeIndexFile(indexPath(w.store, w.corpus.id), w.corpus, files);
}

const ENTRY = (n: string, title: string, body: string): string => `---
doc_id: WI-${n}
title: ${title}
revision: B
status: released
released_by: Pat Example
tags:
  - bench
  - shop
---

# ${title}

${body}
`;
const BENCH = `# Bench vice

<a id="s_0a1b2c3d"></a>

Open the vice until the jaws clear the work piece by a finger.
<!-- reviewer: check the figure -->
Close it by hand and give the handle one firm pull.

## Step 2 <a id="s_4e5f"></a> Clean the jaws

<a name="clean"></a> Brush the swarf from the jaws <!-- inline note --> and wipe them with an oily rag.

<!--
# A section that was taken out
The old method used compressed air on the jaws.
-->

## Step 3

Leave the jaws a little apart so the thread is not under load.
`;

describe('a library without front matter, comments or anchors is as it was', () => {
  it('has the passages, line ranges and vector keys of 0.12.2', () => {
    const w = world(golden.docs);
    expect(bare(passages(w))).toEqual(golden.passages);
  });
  it('an index stored by 0.12.2 is used as it is: only entries whose passages show such text are read once more, with the same passages, and the next build writes nothing', () => {
    const w = world(golden.docs); writeOldIndex(w, Object.keys(golden.docs));
    const before = readIndexFile(indexPath(w.store, 'shop'))!.files;
    const first = buildIndex(w.corpus, w.store); const after = readIndexFile(indexPath(w.store, 'shop'))!.files;
    for (const rel of ['press.md', 'sub/crlf.md', 'plain.txt', 'page.html']) { const f = path.join(w.root, rel); expect(after[f], rel).toEqual(before[f]); expect(Object.keys(after[f]!).sort()).toEqual(['chunks', 'chunkv', 'mtimeMs', 'size']); }
    for (const f of Object.keys(before)) expect(after[f]!.chunks, f).toEqual(before[f]!.chunks);
    expect(first.reparsed).toBeGreaterThan(0);
    resetCaches(); const second = buildIndex(w.corpus, w.store); expect(second.reparsed).toBe(0); expect(perf.indexWrites).toBe(0);
  });
  it('an index of plain files is not written at all', () => {
    const w = world({ 'a.md': golden.docs['press.md']!, 'b.md': golden.docs['sub/crlf.md']! }); writeOldIndex(w, ['a.md', 'b.md']);
    resetCaches(); expect(buildIndex(w.corpus, w.store).reparsed).toBe(0); expect(perf.indexWrites).toBe(0);
  });
  it('an index stored by 0.12.2 with front matter and anchors is cut again, and only the passages that held them get new keys', () => {
    const w = world({ 'press.md': golden.docs['press.md']!, 'vice.md': BENCH, 'entry.md': ENTRY('1', 'Sharpen the chisel', 'Hold the bevel flat on the stone and draw it towards you in long strokes.\n\n## Afterwards\n\nWipe the stone and put the chisel back in the roll.') });
    writeOldIndex(w, ['press.md', 'vice.md', 'entry.md']);
    const old = readIndexFile(indexPath(w.store, 'shop'))!.files; const oldChunks = Object.values(old).flatMap((e) => e.chunks); const oldKeys = new Set(chunkKeys(w.corpus, w.store, oldChunks));
    const now = passages(w);
    expect(now.filter((p) => p.rel === 'press.md').every((p) => oldKeys.has(p.key))).toBe(true);
    expect(now.some((p) => p.text.includes('<!--') || p.text.includes('<a ') || p.text.includes('doc_id'))).toBe(false);
    expect(oldKeys.has(now.find((p) => p.heading.endsWith('Afterwards'))!.key)).toBe(true);   // the section of the same file that held none of it
    expect(oldKeys.has(now.find((p) => p.heading.endsWith('Sharpen the chisel'))!.key)).toBe(true);
    expect(oldKeys.has(now.find((p) => p.rel === 'vice.md' && p.heading === 'Bench vice')!.key)).toBe(false);
    expect(readIndexFile(indexPath(w.store, 'shop'))!.files[path.join(w.root, 'press.md')]).toEqual(old[path.join(w.root, 'press.md')]);
  });
});

describe('front matter', () => {
  it('is recognised only as a block of key lines at the very start', () => {
    expect(frontMatterLines(['---', 'status: released', '---', 'text'])).toBe(3);
    expect(frontMatterLines(['\uFEFF---', 'Effective Date: 2027-01-01', 'tags:', '- a', '', '  more', '---'])).toBe(7);
    expect(frontMatterLines(['---', '', 'status: released', '---'])).toBe(0);
    expect(frontMatterLines(['---', 'This page starts with a rule.', '---'])).toBe(0);
    expect(frontMatterLines(['---', 'status: released', 'and then prose', '---'])).toBe(0);
    expect(frontMatterLines(['', '---', 'status: released', '---'])).toBe(0);
    expect(frontMatterLines(['---', 'status: released'])).toBe(0);
    expect(frontMatterLines(['---', ...Array.from({ length: 200 }, (_, i) => `k${i}: v`), '---'])).toBe(0);
  });
  it('is also a block with comment lines, a quoted key, a namespace or an apostrophe in a key, or `...` as its last line (0.12.4)', () => {
    expect(frontMatterLines(['---', '# written by the register', 'status: released', '---'])).toBe(4);
    expect(frontMatterLines(['---', '# one', '# two', 'status: released', '# three', 'revision: B', '---'])).toBe(7);
    expect(frontMatterLines(['---', '"doc id": WI-1', "'released by': Pat Example", '"a \\" b" : x', '---'])).toBe(5);
    expect(frontMatterLines(['---', 'dc:title: A', 'xmp:dc:creator: B', '---'])).toBe(4);
    expect(frontMatterLines(['---', "owner's name: Pat", 'owner’s role: lead', '---'])).toBe(4);
    expect(frontMatterLines(['---', 'status: released', '...', 'text'])).toBe(3);
    // and these stay text: a blank line before the first key, a heading set apart from what follows, comment lines alone, no closing line
    expect(frontMatterLines(['---', '# A slide', '', 'Note: speak slowly', '---'])).toBe(0);
    expect(frontMatterLines(['---', '# only a comment', '---'])).toBe(0);
    expect(frontMatterLines(['---', '', 'status: released', '...'])).toBe(0);
    expect(frontMatterLines(['---', '...', 'status: released', '---'])).toBe(0);
    expect(frontMatterLines(['---', 'see http://example.invalid/a and b', '---'])).toBe(0);
    expect(frontMatterLines(['...', 'status: released', '---'])).toBe(0);
  });
  it('an index stored by 0.12.3 with those forms is cut again; every other entry is used as it is, and only passages that held front matter change their keys', () => {
    const w = world(yaml.docs); const rels = Object.keys(yaml.docs); const files: Record<string, FileEntry> = {};
    for (const rel of rels) { const f = path.join(w.root, rel); const st = fs.statSync(f); const e = yaml.entries[rel]!; files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: e.chunks.map((c, i) => ({ id: `${f}#${i}`, file: f, ...c })), chunkv: 2, ...(e.mdv ? { mdv: e.mdv } : {}) }; }
    writeIndexFile(indexPath(w.store, 'shop'), w.corpus, files);
    const oldKeys = new Set(chunkKeys(w.corpus, w.store, Object.values(files).flatMap((e) => e.chunks)));
    const first = buildIndex(w.corpus, w.store); const after = readIndexFile(indexPath(w.store, 'shop'))!.files;
    const again = ['apostrophe-key.md', 'blank-first.md', 'comment-first.md', 'comment-inside.md', 'dots-close.md', 'namespace-key.md', 'quoted-key.md'];
    expect(first.reparsed).toBe(again.length);
    // the others are not cut again: their entries are the stored ones (0.13.0: one that opens with front matter is looked at once and stamped `fmv`, nothing else of it changes)
    for (const rel of rels) { const f = path.join(w.root, rel); if (!again.includes(rel)) { const { fmv: _fmv, ...rest } = after[f]!; expect(rest, rel).toEqual(files[f]); } }
    // of those read again only the blank-first file still shows a leading `---`: it is stamped, so that it is not read a third time
    for (const rel of again) expect(after[path.join(w.root, rel)]!.mdv, rel).toBe(rel === 'blank-first.md' ? MD_HYGIENE_VERSION : undefined);
    const now = passages(w);
    expect(now.filter((p) => p.rel !== 'blank-first.md').map((p) => p.text).join('\n')).not.toMatch(/WI-2[1-68]|---|Pat Example|written by the register|checked by/);
    expect(now.map((p) => p.heading).join('\n')).not.toMatch(/register|checked by/);
    // a blank first line stays text, and a body passage keeps its key, so its stored vector is used again
    expect(after[path.join(w.root, 'blank-first.md')]!.chunks).toEqual(files[path.join(w.root, 'blank-first.md')]!.chunks);
    for (const p of now) if (p.heading.endsWith('Sharpen the chisel') && !/comment/.test(p.rel)) expect(oldKeys.has(p.key), p.rel).toBe(true);
    resetCaches(); expect(buildIndex(w.corpus, w.store).reparsed).toBe(0); expect(perf.indexWrites).toBe(0);
  });
  it('is never passage text: its words are not found, a hit and an answer do not show it, and line numbers are those of the file', async () => {
    const w = world({ 'chisel.md': ENTRY('1', 'Sharpen the chisel', 'Hold the bevel flat on the stone and draw it towards you in long strokes.'), 'saw.md': ENTRY('2', 'Set the saw', 'Set every second tooth to one side with the saw set and check by sighting along the blade.') });
    const lib = openLibrary(w.cfg, w.env);
    expect(lib.search('status released')).toEqual([]);
    expect(lib.search('released_by Pat Example')).toEqual([]);
    const hit = lib.search('bevel flat on the stone')[0]!;
    expect(hit.text).not.toMatch(/doc_id|status|---/);
    const file = fs.readFileSync(path.join(w.root, 'chisel.md'), 'utf8').split('\n');
    expect(file[hit.start - 1]).toBe('# Sharpen the chisel'); expect(file[hit.end - 1]).toBe('Hold the bevel flat on the stone and draw it towards you in long strokes.');
    const asked = await lib.ask('how do I hold the bevel on the stone'); expect(asked.answer.text).not.toMatch(/doc_id|released/);
  });
  it('still gives its values to the metadata of a library that has a metadata block', async () => {
    const w = world({ 'chisel.md': ENTRY('1', 'Sharpen the chisel', 'Hold the bevel flat on the stone and draw it towards you in long strokes.') }, { metadata: { fields: { released_by: {} } } });
    buildIndex(w.corpus, w.store); await metaCorpus(w.corpus, w.cfg, w.store);
    const hit = openLibrary(w.cfg, w.env).search('bevel flat on the stone')[0]!;
    expect(hit.meta).toMatchObject({ doc_id: 'WI-1', revision: 'B', status: 'effective', released_by: 'Pat Example' });
  });
  it('a file that is only front matter has no passage, and a file that merely starts with a rule keeps its text', () => {
    const w = world({ 'only.md': '---\nstatus: released\nowner: Workshop lead\n---\n', 'rule.md': golden.docs['rule-first.md']! });
    const p = passages(w);
    expect(p.map((x) => x.rel)).toEqual(['rule.md']); expect(p[0]!.text).toContain('This page starts with a horizontal rule'); expect(p[0]!.text.startsWith('---')).toBe(true);
  });
  it('a text file and a plain chunkText call are left as they are', () => {
    const w = world({ 'note.txt': golden.docs['plain.txt']! });
    expect(passages(w)[0]!.text).toContain('status: released');
    expect(chunkText('/x/a.md', ENTRY('3', 'Title', 'A body sentence that is long enough to be kept.')).map((c) => c.text).join('\n')).toContain('doc_id');
  });
});

describe('a page that opens with a rule and speaks to its reader keeps its text (0.13.0)', () => {
  const PAGES: Record<string, string> = {
    'warning-list.md': '---\nWarning: amberlock isolate the supply first.\n# Steps\n\n- amberstep close the inlet valve\n- hang the lock\n\n---\n\nAfter the work, remove the lock.\n',
    'warning-heading.md': '---\n# Safety notice\nWarning: amberheat hot surface, wear gloves.\n---\n\nWait ten minutes before touching the housing.\n',
    'note-dots.md': '---\nNote: ambernote read this before starting.\n...\n\nThen open the drain.\n',
    'plain-list.md': '---\nBefore you begin: amberbegin check the guard.\n\n- close the inlet\n---\n\nThen start the motor and watch the gauge.\n',
  };
  const WORDS: Record<string, string> = { 'warning-list.md': 'amberlock', 'warning-heading.md': 'amberheat', 'note-dots.md': 'ambernote', 'plain-list.md': 'amberbegin' };

  it('is not front matter: a first key that speaks to the reader, or a list at the left edge under a key with a value', () => {
    for (const [rel, text] of Object.entries(PAGES)) expect(frontMatterLines(text.split('\n')), rel).toBe(0);
    for (const k of ['Note', 'NOTE', 'Warning', 'WARNING', 'Caution', 'Danger', 'Important', 'Attention', 'Notice', 'Tip', 'Hint', 'Remember', 'NB', 'Note 2']) expect(frontMatterLines(['---', `${k}: read on`, '---']), k).toBe(0);
    expect(frontMatterLines(['---', 'status: released', '- a step', '---'])).toBe(0);
  });
  it('and these stay front matter: the same words as keys in small letters or further down, and lists that are values', () => {
    expect(frontMatterLines(['---', 'note: internal', '---'])).toBe(3);
    expect(frontMatterLines(['---', 'title: A', 'Note: internal', '---'])).toBe(4);
    expect(frontMatterLines(['---', 'Notes: internal', '---'])).toBe(3);
    expect(frontMatterLines(['---', 'tags:', '- a', '', '- b', 'owner: x', '---'])).toBe(7);
    expect(frontMatterLines(['---', 'tags: # the labels', '# one', '- a', '---'])).toBe(5);
    expect(frontMatterLines(['---', 'tags: &all', '- a', '---'])).toBe(4);
    expect(frontMatterLines(['---', 'title: a long title', '  that goes on', 'tags:', '  - a', '---'])).toBe(6);
  });
  it('its words are found', () => {
    const w = world(PAGES); const lib = openLibrary(w.cfg, w.env);
    for (const [rel, word] of Object.entries(WORDS)) expect(lib.search(word)[0]?.rel, rel).toBe(rel);
  });
  it('an index stored by 0.12.4, which hid these blocks: they are cut again, other front matter is looked at once and kept, and the next build writes nothing', () => {
    const entry = ENTRY('7', 'Sharpen the chisel', 'Hold the bevel flat on the stone and draw it towards you in long strokes.');
    const body = '# Bench\n\n## Vice\n\nOpen the vice until the jaws clear the work piece by a finger.\n';
    // late.md opens with a rule, is no front matter and has its first passage far down: it must not be read again and again
    const w = world({ ...PAGES, 'entry.md': entry, 'plain.md': body, 'late.md': `---\n\n\n\n${body}` });
    // what 0.12.4 stored: the passages after the block it took for front matter
    const hidden: Record<string, number> = { 'warning-list.md': 8, 'warning-heading.md': 4, 'note-dots.md': 3, 'plain-list.md': 5, 'entry.md': entry.split('\n').indexOf('---', 1) + 1, 'plain.md': 0, 'late.md': 1 };
    const files: Record<string, FileEntry> = {};
    for (const [rel, n] of Object.entries(hidden)) { const f = path.join(w.root, rel); const st = fs.statSync(f); const lines = fs.readFileSync(f, 'utf8').split('\n'); const rest = chunkText(f, [...Array.from({ length: n }, () => ''), ...lines.slice(n)].join('\n'), '.md'); files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: rest, chunkv: 2 }; }
    writeIndexFile(indexPath(w.store, 'shop'), w.corpus, files);
    const first = buildIndex(w.corpus, w.store); const after = readIndexFile(indexPath(w.store, 'shop'))!.files;
    expect(first.reparsed).toBe(Object.keys(PAGES).length + 1);   // the four hidden pages and late.md
    for (const [rel, word] of Object.entries(WORDS)) expect(after[path.join(w.root, rel)]!.chunks.map((c) => c.text).join('\n'), rel).toContain(word);
    expect(after[path.join(w.root, 'entry.md')]).toEqual({ ...files[path.join(w.root, 'entry.md')], fmv: MD_HYGIENE_VERSION });
    expect(after[path.join(w.root, 'plain.md')]).toEqual(files[path.join(w.root, 'plain.md')]);
    resetCaches(); expect(buildIndex(w.corpus, w.store).reparsed).toBe(0); expect(perf.indexWrites).toBe(0);
  });
});

describe('comments and empty anchors', () => {
  it('are not passage text, the lines still point into the file, and open() names those lines', () => {
    const w = world({ 'vice.md': BENCH }); const file = BENCH.split('\n'); const lineOf = (s: string): number => file.findIndex((l) => l.includes(s)) + 1;
    const p = passages(w);
    expect(p.map((x) => x.text).join('\n')).not.toMatch(/<!--|-->|<a |reviewer|inline note|compressed air|taken out/);
    expect(p.map((x) => x.heading)).toEqual(['Bench vice', 'Bench vice › Step 2 Clean the jaws', 'Bench vice › Step 3']);
    expect(p[0]).toMatchObject({ start: 1, end: lineOf('Close it by hand'), text: '# Bench vice\n\nOpen the vice until the jaws clear the work piece by a finger.\nClose it by hand and give the handle one firm pull.' });
    expect(p[1]).toMatchObject({ start: lineOf('## Step 2'), end: lineOf('Brush the swarf'), text: '## Step 2 Clean the jaws\n\nBrush the swarf from the jaws and wipe them with an oily rag.' });
    expect(p[2]).toMatchObject({ start: lineOf('## Step 3'), end: lineOf('Leave the jaws') });
    const lib = createLibrarian({ config: w.cfg, env: w.env, cwd: w.root });
    return lib.search('brush the swarf from the jaws').then((r) => {
      const hit = r.hits[0]!; expect(hit.text).not.toContain('<'); expect(lib.open(hit).hint).toContain(`(lines ${lineOf('## Step 2')}-${lineOf('Brush the swarf')})`);
      expect(openLibrary(w.cfg, w.env).search('compressed air')).toEqual([]);
    });
  });
  it('a short step that had an anchor is still a passage; a section that held only an anchor or a comment is not', () => {
    const w = world({ 'jig.md': '# Jig\n\nThe jig holds the board square while it is drilled.\n\n## Step 1\n\n<a id="s_11aa22bb"></a>\n\nWipe.\n\n## Step 2\n\n<a id="s_33cc44dd"></a>\n\n## Step 3\n\n<!-- to be written by the workshop lead -->\n' });
    const p = passages(w);
    expect(p.map((x) => x.heading)).toEqual(['Jig', 'Jig › Step 1']);
    expect(p[1]).toMatchObject({ text: '## Step 1\n\nWipe.', start: 5, end: 9 });
  });
  it('stay where they are shown as code, and where they cannot be read for certain', () => {
    for (const rel of ['code.md', 'indented.md', 'open-comment.md', 'links.md']) { const lines = golden.docs[rel]!.split('\n'); expect(markdownLines(lines), rel).toEqual(lines); }
  });
  it('covers the small forms: a one-line comment block, a comment over blank lines, a self-closing anchor, a list item, an unpaired backtick, an arrow', () => {
    const run = (s: string): Array<string | null> => markdownLines(s.split('\n'));
    expect(run('a\n<!-- x -->\nb')).toEqual(['a', null, 'b']);
    expect(run('a\n\n<!-- x\n\ny -->\n\nb')).toEqual(['a', '', null, null, null, '', 'b']);
    expect(run('<a id="k"/> Title')).toEqual(['Title']);
    expect(run('- <a id="k"></a> item\n- <!-- y --> other')).toEqual(['- item', '- other']);
    expect(run('a lone ` tick <!-- gone --> here')).toEqual(['a lone ` tick here']);
    expect(run('x <!-- never\n\nclosed in this paragraph --> y')).toEqual(['x <!-- never', '', 'closed in this paragraph --> y']);
    expect(run('text <!-- ```\n``` --> after')).toEqual(['text <!-- ```', '``` --> after']);
    expect(run('<!--\n```\ncode that is commented out\n```\n-->\nkept <!-- z -->')).toEqual([null, null, null, null, null, 'kept']);
    expect(run('<a href="#t" id="k"></a> a link stays')).toEqual(['<a href="#t" id="k"></a> a link stays']);
    expect(run('<a id="k">words</a>')).toEqual(['<a id="k">words</a>']);
    expect(run('\\<!-- escaped --> stays')).toEqual(['\\<!-- escaped --> stays']);
    expect(run('`<!-- a -->` then <!-- b --> end')).toEqual(['`<!-- a -->` then end']);
  });
  it('many openers that are never closed, and many code spans and comments on one line, are read quickly', () => {
    const t = Date.now();
    for (const s of [`${'<!-- ` '.repeat(40_000)}\n<a id="q"></a>`, `${'`x` <!-- y --> '.repeat(40_000)}`, `${'`x` and a line\n'.repeat(40_000)}<!-- z -->`]) markdownLines(s.split('\n'));
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

describe('the sgrep leg reads the raw file', () => {
  it('a match wholly inside the front matter is no match; a match in the body still is', () => {
    const w = world({ 'chisel.md': ENTRY('1', 'Sharpen the chisel', 'Hold the bevel flat on the stone and draw it towards you in long strokes.') }, { semantic: true });
    const bin = path.join(w.tmp, 'fake-sgrep'); const f = path.join(w.root, 'chisel.md');
    const fake = (start: number, end: number): void => { fs.writeFileSync(bin, `#!/bin/sh\nprintf '%s' '[{"path":"${f}","start":${start},"end":${end},"content":"x","scores":{"semantic":0.9}}]'\n`); fs.chmodSync(bin, 0o755); };
    const env = { ...w.env, SGREP: bin };
    fake(2, 9); expect(openLibrary(w.cfg, env).search('zzzz qqqq')).toEqual([]);
    fake(12, 14); expect(openLibrary(w.cfg, env).search('zzzz qqqq').map((h) => h.via)).toEqual([['semantic']]);
  });
});

describe('metadata: files not read yet, and sidecar keys that are not declared', () => {
  const body = 'Hold the bevel flat on the stone and draw it towards you in long strokes.';
  it('doctor and status say how many found files have no metadata yet, until index reads them', async () => {
    const w = world({ 'one.md': `# One\n\n${body}\n` }, { metadata: {} });
    const doctor = (): string => formatDoctor(doctorReport(w.cfg, { env: w.env, cwd: w.root, all: true }));
    const status = (): string => formatStatus(libraryStatus(w.root, { env: w.env }, w.cfg));
    buildIndex(w.corpus, w.store); await metaCorpus(w.corpus, w.cfg, w.store);
    expect(doctor()).not.toContain('not read yet'); expect(status()).not.toContain('not read yet');
    w.write('two.md', `# Two\n\n${body}\n`); resetCaches(); openLibrary(w.cfg, w.env).search('bevel stone');
    expect(status()).toContain('1 file is found but its metadata is not read yet: run nexus-librarian index shop');
    expect(doctor()).toContain('1 file is found but its metadata is not read yet: run nexus-librarian index shop');
    await metaCorpus(w.corpus, w.cfg, w.store);
    expect(doctor()).not.toContain('not read yet'); expect(status()).not.toContain('not read yet');
  });
  it('status counts a new file at once, before any search (0.12.4); a new file with nothing to find is not counted', async () => {
    const w = world({ 'one.md': `# One\n\n${body}\n` }, { metadata: {} });
    const status = (): string => formatStatus(libraryStatus(w.root, { env: w.env }, w.cfg));
    w.write('early.md', `# Early\n\n${body}\n`); expect(status()).not.toContain('not read yet');   // (no index yet: the line says "not indexed yet")
    buildIndex(w.corpus, w.store); await metaCorpus(w.corpus, w.cfg, w.store); expect(status()).not.toContain('not read yet');
    w.write('two.md', `# Two\n\n${body}\n`); w.write('only-front.md', '---\nstatus: released\n---\n'); w.write('empty.md', '');
    expect(status()).toContain('1 file is found but its metadata is not read yet: run nexus-librarian index shop');
    openLibrary(w.cfg, w.env).search('bevel stone'); expect(status()).toContain('1 file is found but its metadata is not read yet');
    await metaCorpus(w.corpus, w.cfg, w.store); expect(status()).not.toContain('not read yet');
  });
  it('sidecar keys that hold lists or objects are reported as such, once, and nobody is told to declare them (0.12.4)', async () => {
    const side = (extra: object): string => JSON.stringify({ doc_id: 'WI-9', pages: [1, 2], steps: ['a'], sources: ['x.docx'], ...extra });
    const w = world({ 'one.md': `# One\n\n${body}\n`, 'one.md.meta.json': side({ released_by: 'Pat Example' }), 'two.md': `# Two\n\n${body}\n`, 'two.md.meta.json': side({ released_by: 'Pat Example' }) }, { metadata: {} });
    const run = async (): Promise<string> => { resetCaches(); buildIndex(w.corpus, w.store); await metaCorpus(w.corpus, w.cfg, w.store); return formatDoctor(doctorReport(w.cfg, { env: w.env, cwd: w.root, all: true })); };
    let text = await run();
    expect(text).toContain('1 sidecar key is not declared and was ignored: released_by (declare a field under metadata.fields to read it)');
    expect(text).toContain('3 keys hold lists and are not read as fields: pages, sources, steps'); expect(text.match(/are not read as fields/g)).toHaveLength(1);
    w.write('one.md.meta.json', side({ approval: { by: 'Pat' } })); w.write('two.md.meta.json', side({})); text = await run();
    expect(text).toContain('4 keys hold lists or objects and are not read as fields: approval, pages, sources, steps'); expect(text).not.toContain('not declared and');
    w.write('one.md.meta.json', '{"doc_id":"WI-9","pages":[3]}'); w.write('two.md.meta.json', '{"doc_id":"WI-10"}'); text = await run();
    expect(text).toContain('1 key holds a list and is not read as a field: pages');
  });
  it('doctor names the sidecar keys that were ignored, also for readings stored before, and stops when they are declared', async () => {
    const w = world({ 'one.md': `# One\n\n${body}\n`, 'one.md.meta.json': JSON.stringify({ doc_id: 'WI-9', released_by: 'Pat Example', pages: 2, _note: 'x', $schema: 'y' }) }, { metadata: {} });
    const run = async (cfg: LibrarianConfig): Promise<string> => { resetCaches(); buildIndex(cfg.corpora[0]!, w.store); await metaCorpus(cfg.corpora[0]!, cfg, w.store); return formatDoctor(doctorReport(cfg, { env: w.env, cwd: w.root, all: true })); };
    expect(await run(w.cfg)).toContain('2 sidecar keys are not declared and were ignored: pages, released_by');
    const file = path.join(w.store, 'shop', 'meta.json'); const stored = JSON.parse(fs.readFileSync(file, 'utf8')) as { undeclared?: string[] }; delete stored.undeclared; fs.writeFileSync(file, JSON.stringify(stored));
    expect(await run(w.cfg)).toContain('2 sidecar keys are not declared');
    expect(await run({ ...w.cfg, corpora: [{ ...w.corpus, metadata: { fields: { released_by: {}, Pages: {} } } }] })).not.toContain('not declared');
    expect((JSON.parse(fs.readFileSync(file, 'utf8')) as object)).not.toHaveProperty('undeclared');
  });
});
