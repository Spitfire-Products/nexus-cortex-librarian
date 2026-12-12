import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { chunkText } from '../src/chunk.js';
import { loadConfig, type CorpusConfig, type LibrarianConfig } from '../src/config.js';
import { openLibrary, resolveScope } from '../src/library.js';
import { createLibrarianMCP } from '../src/mcp.js';
import { compileGitignore, ignoredBy, isSecretLike, scanDirectory, MAX_CANDIDATE_FILES, MAX_FILE_BYTES } from '../src/scan.js';
import { addCorpus, deriveId, describeScope, kebab, refreshCorpus, registryPath, removeCorpus, SetupError, validateRoot } from '../src/setup.js';
import { resetCaches } from '../src/store.js';

let tmp: string; let home: string; let env: NodeJS.ProcessEnv;
const w = (p: string, s: string | Buffer = '') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p; };
const doc = (title: string, body: string) => `# ${title}\n\n${body}\n`;
const LOTO = doc('Lockout tagout', 'Before servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.');
const FIRE = doc('Fire drill', 'When the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.');
const tree = (dir: string): string[] => { const out: string[] = []; const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); out.push(p); if (e.isDirectory()) walk(p); } }; if (fs.existsSync(dir)) walk(dir); return out.sort(); };
const code = async (p: Promise<unknown>): Promise<string> => { try { await p; return 'ok'; } catch (e) { return e instanceof SetupError ? e.code : 'other:' + (e as Error).message; } };

beforeEach(() => { resetCaches(); tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'libsetup-'))); home = path.join(tmp, 'home'); fs.mkdirSync(home, { recursive: true }); env = { HOME: home } as NodeJS.ProcessEnv; });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const add = (o: Partial<Parameters<typeof addCorpus>[0]> & { path: string }) => addCorpus({ env, builtinDir: null, cwd: tmp, ...o });

describe('path validation: every refusal', () => {
  it('missing, not a directory, NUL byte, empty', () => {
    const f = w(path.join(tmp, 'file.md'), 'x');
    expect(() => validateRoot(path.join(tmp, 'nope'), { env })).toThrow(/does not exist/);
    expect(() => validateRoot(f, { env })).toThrow(/not a directory/);
    expect(() => validateRoot('a\0b', { env })).toThrow(SetupError);
    expect(() => validateRoot('  ', { env })).toThrow(/required/);
    expect(() => validateRoot(undefined, { env })).toThrow(SetupError);
  });
  it('the filesystem root, the home directory itself, a directory containing home', () => {
    expect(() => validateRoot(path.parse(tmp).root, { env })).toThrow(/filesystem root/);
    expect(() => validateRoot(home, { env })).toThrow(/home directory itself/);
    expect(() => validateRoot('~', { env })).toThrow(/home directory itself/);
    expect(() => validateRoot(tmp, { env })).toThrow(/contains your home directory/);   // tmp is the ancestor of the fake home
  });
  it('credential directories and the harness own data under home, and anything inside them', () => {
    for (const d of ['.ssh', '.gnupg', '.aws', '.cortex', '.config/gcloud', '.cortex/librarian/x']) { fs.mkdirSync(path.join(home, d), { recursive: true }); expect(() => validateRoot(path.join(home, d), { env }), d).toThrow(/credentials|harness/); }
  });
  it('system directories', () => {
    for (const d of ['/etc', '/proc', '/usr', '/var', '/tmp', '/home']) if (fs.existsSync(d)) expect(() => validateRoot(d, { env }), d).toThrow(SetupError);
    if (fs.existsSync('/usr/bin')) expect(() => validateRoot('/usr/bin', { env })).toThrow(/system directory/);
  });
  it('accepts a normal folder (also relative and ~/ forms), returns the real path', () => {
    const docs = path.join(home, 'docs'); fs.mkdirSync(docs);
    expect(validateRoot(docs, { env })).toBe(docs); expect(validateRoot('~/docs', { env })).toBe(docs); expect(validateRoot('docs', { env, cwd: home })).toBe(docs);
    const link = path.join(tmp, 'link'); fs.symlinkSync(docs, link); expect(validateRoot(link, { env })).toBe(docs);   // symlinks are resolved first
  });
  it('a symlink that points at a refused place is refused (checked after resolution)', () => {
    const l = path.join(tmp, 'sshlink'); fs.mkdirSync(path.join(home, '.ssh'), { recursive: true }); fs.symlinkSync(path.join(home, '.ssh'), l);
    expect(() => validateRoot(l, { env })).toThrow(/credentials/);
  });
});

describe('id derivation and uniqueness', () => {
  it('kebab-cases the directory name and never returns empty', () => {
    expect(kebab('My Company SOPs (2026)!')).toBe('my-company-sops-2026'); expect(kebab('Café Docs')).toBe('cafe-docs'); expect(kebab('日本語')).toBe('docs'); expect(kebab('x'.repeat(80)).length).toBe(40);
  });
  it('suffixes -2, -3 against taken ids (case-insensitive) and never hands out the built-in id', () => {
    expect(deriveId('/a/Docs', ['docs'])).toBe('docs-2'); expect(deriveId('/a/docs', ['DOCS', 'docs-2'])).toBe('docs-3'); expect(deriveId('/a/cortex-docs', [])).toBe('cortex-docs-2');
  });
  it('two same-named folders get docs and docs-2; an explicit id that is taken, invalid or built-in is refused', async () => {
    const a = w(path.join(tmp, 'a/docs/one.md'), FIRE); const b = w(path.join(tmp, 'b/docs/two.md'), FIRE.replace('Fire', 'Flood'));
    expect((await add({ path: path.dirname(a) })).id).toBe('docs'); expect((await add({ path: path.dirname(b) })).id).toBe('docs-2');
    const c = path.dirname(w(path.join(tmp, 'c/x/three.md'), FIRE));
    expect(await code(add({ path: c, id: 'docs' }))).toBe('id-in-use'); expect(await code(add({ path: c, id: 'cortex-docs' }))).toBe('id-in-use'); expect(await code(add({ path: c, id: 'Bad Id!' }))).toBe('bad-argument');
    expect((await add({ path: c, id: 'Mine' })).id).toBe('mine');
    expect(await code(add({ path: c, id: 'other' }))).toBe('already-added');   // the same directory twice
  });
});

describe('the scan: what is indexed, what is skipped', () => {
  const build = () => {
    const r = path.join(tmp, 'proj'); fs.mkdirSync(path.join(r, '.git'), { recursive: true });
    w(path.join(r, 'README.md'), doc('Readme', 'The readme of the project explains how to start it.')); w(path.join(r, 'guide/a.md'), FIRE); w(path.join(r, 'guide/notes.txt'), 'plain text notes that are long enough to be a chunk of their own.'); w(path.join(r, 'guide/page.html'), '<h1>Page</h1><p>an html page with enough text to become a passage.</p>'); w(path.join(r, 'guide/ref.adoc'), '= Title\n\n== Section one\n\nasciidoc body text that is long enough to chunk.\n');
    w(path.join(r, 'guide/image.png'), 'not text');
    w(path.join(r, '.env'), 'API_KEY=1'); w(path.join(r, 'guide/secrets.md'), doc('Secrets', 'passwords live here and must never be indexed by anything.')); w(path.join(r, 'guide/credentials.txt'), 'user=x pass=y and more words'); w(path.join(r, 'guide/id_rsa'), 'PRIVATE'); w(path.join(r, 'guide/server.pem'), 'PEM'); w(path.join(r, 'guide/prod.env'), 'A=B');
    w(path.join(r, 'node_modules/pkg/readme.md'), doc('Dep', 'dependency documentation that should be skipped completely')); w(path.join(r, '.hidden/x.md'), doc('Hidden', 'a dot directory is skipped even though it holds markdown text')); w(path.join(r, 'dist/out.md'), doc('Out', 'build output that should be skipped by the default excludes'));
    w(path.join(r, 'drafts/wip.md'), doc('Draft', 'work in progress ignored through the git ignore file of the repository')); w(path.join(r, 'guide/x.tmp.md'), doc('Tmp', 'a temporary file matched by a glob pattern in the git ignore file')); w(path.join(r, 'guide/keep.tmp.md'), doc('Keep', 'this temporary file is re-included by a negation rule in gitignore'));
    w(path.join(r, 'guide/sub/.gitignore'), 'local.md\n'); w(path.join(r, 'guide/sub/local.md'), doc('Local', 'ignored by a nested gitignore file that only covers its own folder')); w(path.join(r, 'guide/sub/shown.md'), doc('Shown', 'a sibling file that the nested gitignore does not mention at all'));
    w(path.join(r, '.gitignore'), '# comment\ndrafts/\n*.tmp.md\n!keep.tmp.md\n/never-here.md\n'); w(path.join(r, 'never-here.md'), doc('Never', 'anchored to the root of the repository by the leading slash')); w(path.join(r, 'guide/never-here.md'), doc('Here', 'the anchored pattern does not reach a file with the same name deeper down'));
    w(path.join(r, 'big/huge.md'), Buffer.alloc(MAX_FILE_BYTES + 1, 'a'));
    return r;
  };
  const rel = (r: string, fs_: string[]) => fs_.map((f) => path.relative(r, f).split(path.sep).join('/')).sort();
  it('indexes the documents; skips secret-looking files, dot-directories, build output, git-ignored files and oversize files, and counts them', () => {
    const r = build(); const s = scanDirectory(r, { extensions: ['.md', '.txt', '.html', '.adoc'] });
    expect(rel(r, s.files)).toEqual(['README.md', 'guide/a.md', 'guide/keep.tmp.md', 'guide/never-here.md', 'guide/notes.txt', 'guide/page.html', 'guide/ref.adoc', 'guide/sub/shown.md']);
    expect(s.gitWorkTree).toBe(true);
    expect(s.skipped.secretLike).toBe(6);   // .env, secrets.md, credentials.txt, id_rsa, server.pem, prod.env
    expect(s.skipped.tooLarge).toBe(1);
    expect(s.skipped.ignored).toBeGreaterThanOrEqual(7);   // node_modules, .hidden, dist, drafts, x.tmp.md, sub/local.md, never-here.md (+ .git)
  });
  it('secret-looking names are skipped whatever the extension list says', () => {
    for (const n of ['.env', '.env.local', 'prod.env', 'server.key', 'id_rsa', 'id_ed25519.pub', 'credentials.json', 'Credentials.md', 'secrets.yaml', 'secret.txt', 'api.secret', 'cert.pem', 'store.p12', '.npmrc']) expect(isSecretLike(n), n).toBe(true);
    for (const n of ['readme.md', 'secretary-notes.md', 'environment.md', 'keys.md', 'monkey.txt']) expect(isSecretLike(n), n).toBe(false);
    const r = path.join(tmp, 'x'); w(path.join(r, '.env.md'), doc('Env', 'a markdown file named like an env file must still be skipped')); w(path.join(r, 'secrets-policy.txt'), 'the secrets policy text which is long enough'); w(path.join(r, 'ok.md'), FIRE);
    expect(rel(r, scanDirectory(r, { extensions: ['.md', '.txt', '.env'] }).files)).toEqual(['ok.md']);
  });
  it('git is read in pure Node: no .git marker means a .gitignore is NOT applied; the user excludes (names, paths, globs) always are', () => {
    const r = path.join(tmp, 'nogit'); w(path.join(r, '.gitignore'), 'a.md\n'); w(path.join(r, 'a.md'), FIRE); w(path.join(r, 'b/c.md'), FIRE); w(path.join(r, 'b/d.draft.md'), FIRE); w(path.join(r, 'private/e.md'), FIRE);
    const s = scanDirectory(r, { extensions: ['.md'], exclude: ['private', '*.draft.md'] });
    expect(s.gitWorkTree).toBe(false); expect(rel(r, s.files)).toEqual(['a.md', 'b/c.md']); expect(s.skipped.ignored).toBe(2);
  });
  it('a subdirectory of a work tree still gets the ancestors .gitignore', () => {
    const top = path.join(tmp, 'wt'); fs.mkdirSync(path.join(top, '.git'), { recursive: true }); w(path.join(top, '.gitignore'), 'generated/\n*.bak.md\n'); w(path.join(top, 'docs/a.md'), FIRE); w(path.join(top, 'docs/generated/b.md'), FIRE); w(path.join(top, 'docs/c.bak.md'), FIRE);
    expect(rel(path.join(top, 'docs'), scanDirectory(path.join(top, 'docs'), { extensions: ['.md'] }).files)).toEqual(['a.md']);
  });
  it('gitignore patterns: anchoring, dir-only, negation, **, ?, [] classes, escapes; last match wins', () => {
    const L = (text: string) => [{ base: '/r', rules: compileGitignore(text) }]; const ig = (t: string, p: string, d = false) => ignoredBy(L(t), '/r/' + p, d);
    expect(ig('build', 'a/build', true)).toBe(true); expect(ig('/build', 'a/build', true)).toBe(false); expect(ig('/build', 'build', true)).toBe(true);
    expect(ig('docs/', 'docs', false)).toBe(false); expect(ig('docs/', 'docs', true)).toBe(true);
    expect(ig('a/b', 'a/b')).toBe(true); expect(ig('a/b', 'x/a/b')).toBe(false);
    expect(ig('**/gen', 'x/y/gen', true)).toBe(true); expect(ig('a/**', 'a/b/c.md')).toBe(true); expect(ig('a/**/c.md', 'a/c.md')).toBe(true); expect(ig('a/**/c.md', 'a/x/y/c.md')).toBe(true);
    expect(ig('*.md\n!keep.md', 'keep.md')).toBe(false); expect(ig('*.md\n!keep.md', 'other.md')).toBe(true); expect(ig('!keep.md\n*.md', 'keep.md')).toBe(true);
    expect(ig('file?.md', 'file1.md')).toBe(true); expect(ig('file?.md', 'file12.md')).toBe(false); expect(ig('[ab].md', 'a.md')).toBe(true); expect(ig('[!ab].md', 'a.md')).toBe(false);
    expect(ig('\\#hash.md', '#hash.md')).toBe(true); expect(ig('# comment', '# comment')).toBe(false);
  });
  it('never follows a symlink out of the root (directory links and file links are skipped and counted); a link-root is refused', () => {
    const out = path.join(tmp, 'outside'); w(path.join(out, 'private.md'), doc('Private', 'ZEBRA-OUTSIDE secret text that must never be read or indexed'));
    const r = path.join(tmp, 'root'); w(path.join(r, 'ok.md'), FIRE); fs.symlinkSync(out, path.join(r, 'linkdir')); fs.symlinkSync(path.join(out, 'private.md'), path.join(r, 'linkfile.md'));
    const s = scanDirectory(r, { extensions: ['.md'] }); expect(rel(r, s.files)).toEqual(['ok.md']); expect(s.skipped.symlinks).toBe(2);
    const l = path.join(tmp, 'rootlink'); fs.symlinkSync(r, l); const sl = scanDirectory(l, { extensions: ['.md'] }); expect(sl.files).toEqual([]); expect(sl.skipped.symlinks).toBe(1);
  });
  it('the caps: more than 5,000 files stops the walk (overCap); force lifts it; the byte cap too', () => {
    const r = path.join(tmp, 'many'); fs.mkdirSync(r); for (let i = 0; i <= MAX_CANDIDATE_FILES; i++) fs.writeFileSync(path.join(r, `f${i}.md`), `# T${i}\n\nsome body text for file number ${i} to make a chunk`);
    const s = scanDirectory(r, { extensions: ['.md'] }); expect(s.overCap).toMatch(/5,000 files/); expect(s.files.length).toBe(MAX_CANDIDATE_FILES + 1);
    expect(scanDirectory(r, { extensions: ['.md'], enforceCaps: false }).overCap).toBeUndefined();
    const b = path.join(tmp, 'bytes'); fs.mkdirSync(b); for (let i = 0; i < 106; i++) { const f = path.join(b, `s${i}.md`); fs.closeSync(fs.openSync(f, 'w')); fs.truncateSync(f, 1_990_000); }   // sparse: 210 MB apparent
    expect(scanDirectory(b, { extensions: ['.md'] }).overCap).toMatch(/200 MB/);
  });
  it('chunker: .adoc headings become sections; markdown chunking is unchanged', () => {
    const c = chunkText('/x.adoc', '= Title\n\n== Section one\n\nasciidoc body text that is long enough to chunk.\n', '.adoc'); expect(c.map((x) => x.heading)).toEqual(['Title › Section one']);
    expect(chunkText('/x.md', '# A\n\n## B\ntext that is long enough to be kept as a chunk.\n').map((x) => x.heading)).toEqual(['A › B']);
  });
});

describe('addCorpus: preview, registry, atomic write', () => {
  const docs = () => { const d = path.join(tmp, 'sops'); w(path.join(d, 'fire.md'), FIRE); w(path.join(d, 'loto.md'), doc('Lockout tagout', 'Before servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy.')); w(path.join(d, '.env'), 'K=V'); return d; };
  it('dry run returns the same summary and writes NOTHING (no registry, no index, no directory)', async () => {
    const d = docs(); const before = tree(tmp);
    const s = await add({ path: d, dryRun: true });
    expect(s).toMatchObject({ id: 'sops', root: d, dryRun: true, files: 2, scope: 'global' }); expect(s.chunks).toBeGreaterThan(1); expect(s.skipped.secretLike).toBe(1); expect(s.bytes).toBeGreaterThan(0);
    expect(tree(tmp)).toEqual(before); expect(fs.existsSync(path.join(home, '.cortex'))).toBe(false);
  });
  it('real add: registers root + addedAt + extensions + excludes in the GLOBAL registry, builds the index, returns the summary', async () => {
    const d = docs(); const s = await add({ path: d, title: 'Company SOPs', exclude: 'archive,*.draft.md' });
    expect(s).toMatchObject({ id: 'sops', title: 'Company SOPs', dryRun: false, files: 2, root: d }); expect(s.registry).toBe(path.join(home, '.cortex', 'corpora.json')); expect(s.ms).toBeGreaterThanOrEqual(0);
    const reg = JSON.parse(fs.readFileSync(s.registry, 'utf8')); const e = reg.corpora[0];
    expect(e).toMatchObject({ id: 'sops', title: 'Company SOPs', paths: [d], root: d }); expect(e.extensions).toEqual(['.md', '.mdx', '.txt', '.rst', '.adoc', '.html', '.htm', '.docx', '.xlsx', '.pdf', '.csv', '.tsv']);   // 0.2.0: new corpora also list the extracted types expect(e.exclude).toEqual(expect.arrayContaining(['node_modules', '.git', 'dist', 'build', '.venv', 'venv', '__pycache__', '.cortex', 'archive', '*.draft.md'])); expect(Date.parse(e.addedAt)).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(home, '.cortex', 'librarian', 'sops', 'index.json'))).toBe(true);
    expect(fs.readFileSync(path.join(d, '.env'), 'utf8')).toBe('K=V'); expect(tree(d).length).toBe(3);   // the documents folder is untouched
  });
  it('scope "project" writes <root>/.cortex/corpora.json instead (and never the global file)', async () => {
    const d = docs(); const s = await add({ path: d, scope: 'project' });
    expect(s.registry).toBe(path.join(d, '.cortex', 'corpora.json')); expect(fs.existsSync(path.join(home, '.cortex', 'corpora.json'))).toBe(false);
    expect(loadConfig(env, d, null).corpora.map((c) => c.id)).toEqual(['sops']);   // read when you work from that directory
  });
  it('atomic write keeps unknown top-level keys, entries it does not touch (even odd ones) and leaves no temp or lock files', async () => {
    const reg = registryPath('global', '', env); const old = { builtin: false, answer: { provider: 'extractive' }, futureKey: { a: [1, 2] }, corpora: [{ id: 'hand', paths: ['/x'], semantic: false, weights: [{ match: 'a', w: 2 }], custom: 'kept' }, 'odd-entry', 7] };
    w(reg, JSON.stringify(old)); await add({ path: docs() });
    const now = JSON.parse(fs.readFileSync(reg, 'utf8')); expect(now.builtin).toBe(false); expect(now.answer).toEqual(old.answer); expect(now.futureKey).toEqual(old.futureKey);
    expect(now.corpora.slice(0, 3)).toEqual(old.corpora); expect(now.corpora.length).toBe(4); expect(now.corpora[3].id).toBe('sops');
    expect(fs.readdirSync(path.dirname(reg)).filter((n) => n !== 'corpora.json' && n !== 'librarian')).toEqual([]);
  });
  it('a corrupt registry is never overwritten: clear message, file byte-identical, nothing indexed', async () => {
    const reg = registryPath('global', '', env); for (const bad of ['{ not json', '', '[1,2]', '{"corpora": "x"}', 'null']) {
      w(reg, bad); expect(await code(add({ path: docs() })), bad).toBe('corrupt-registry'); expect(fs.readFileSync(reg, 'utf8')).toBe(bad);
      expect(fs.existsSync(path.join(home, '.cortex', 'librarian'))).toBe(false);
    }
    w(reg, '{ not json'); await expect(add({ path: docs() })).rejects.toThrow(/not valid JSON.*left untouched/);
  });
  it('a symlinked registry (dotfile manager) is written THROUGH, the link stays', async () => {
    const real = w(path.join(tmp, 'dotfiles/corpora.json'), '{"corpora":[]}'); const reg = registryPath('global', '', env); fs.mkdirSync(path.dirname(reg), { recursive: true }); fs.symlinkSync(real, reg);
    await add({ path: docs() }); expect(fs.lstatSync(reg).isSymbolicLink()).toBe(true); expect(JSON.parse(fs.readFileSync(real, 'utf8')).corpora[0].id).toBe('sops');
  });
  it('over the caps: dry run reports it (lower bounds); a real add refuses without force; nothing is written; force indexes it', async () => {
    const r = path.join(tmp, 'many'); fs.mkdirSync(r); for (let i = 0; i <= MAX_CANDIDATE_FILES; i++) fs.writeFileSync(path.join(r, `f${i}.md`), `# T${i}\n\nsome body text for file number ${i} to make a chunk`);
    const p = await add({ path: r, dryRun: true }); expect(p.overCap).toMatch(/5,000 files.*needs force/); expect(fs.existsSync(path.join(home, '.cortex'))).toBe(false);
    expect(await code(add({ path: r }))).toBe('too-large'); expect(fs.existsSync(path.join(home, '.cortex'))).toBe(false);
    const f = await add({ path: r, force: true }); expect(f.files).toBe(MAX_CANDIDATE_FILES + 1); expect(f.overCap).toBeUndefined();
  }, 60_000);
  it('a directory with nothing indexable is refused, not registered empty', async () => {
    const d = path.join(tmp, 'empty'); w(path.join(d, 'image.png'), 'x'); expect(await code(add({ path: d }))).toBe('bad-argument'); expect(fs.existsSync(path.join(home, '.cortex'))).toBe(false);
  });
  it('--ext narrows the types; a bad extension is refused', async () => {
    const d = docs(); w(path.join(d, 'n.txt'), 'plain text notes long enough to be a passage of their own');
    expect((await add({ path: d, extensions: 'md', dryRun: true })).files).toBe(2); expect((await add({ path: d, extensions: ['.md', '.txt'], dryRun: true })).files).toBe(3);
    expect(await code(add({ path: d, extensions: '.m d', dryRun: true }))).toBe('bad-argument');
  });
});

describe('removeCorpus / refreshCorpus', () => {
  it('remove unregisters, keeps other entries and the documents, optionally deletes only the index; the built-in cannot be removed', async () => {
    const a = path.join(tmp, 'a'); w(path.join(a, 'fire.md'), FIRE); const b = path.join(tmp, 'b'); w(path.join(b, 'x.md'), doc('Other', 'another corpus entirely with enough words to be indexed'));
    await add({ path: a }); await add({ path: b });
    const r1 = await removeCorpus('a', { env, builtinDir: null, cwd: tmp }); expect(r1).toMatchObject({ id: 'a', indexDeleted: false }); expect(fs.existsSync(path.join(home, '.cortex/librarian/a/index.json'))).toBe(true);
    expect(loadConfig(env, tmp, null).corpora.map((c) => c.id)).toEqual(['b']); expect(fs.existsSync(path.join(a, 'fire.md'))).toBe(true);
    const r2 = await removeCorpus('B', { env, builtinDir: null, cwd: tmp, deleteIndex: true }); expect(r2.indexDeleted).toBe(true); expect(fs.existsSync(path.join(home, '.cortex/librarian/b'))).toBe(false); expect(fs.existsSync(path.join(b, 'x.md'))).toBe(true);
    expect(await code(removeCorpus('nope', { env, builtinDir: null, cwd: tmp }))).toBe('not-found');
    const pkg = path.join(tmp, 'pkg'); w(path.join(pkg, 'MANIFEST.json'), '{}'); w(path.join(pkg, 'x.md'), doc('Built-in', 'built in documentation text long enough to be indexed'));
    const err = await removeCorpus('cortex-docs', { env, builtinDir: pkg, cwd: tmp }).catch((e) => e); expect(err).toBeInstanceOf(SetupError); expect(err.code).toBe('builtin'); expect(err.message).toMatch(/"builtin": false/);
  });
  it('remove deletes the id from every registry file that holds it (global and project)', async () => {
    const d = path.join(tmp, 'p'); w(path.join(d, 'fire.md'), FIRE); await add({ path: d, scope: 'project', cwd: d });
    const g = registryPath('global', '', env); w(g, JSON.stringify({ corpora: [{ id: 'p', paths: [d] }] }));
    const r = await removeCorpus('p', { env, builtinDir: null, cwd: d }); expect(r.removedFrom.length).toBe(2); expect(loadConfig(env, d, null).corpora).toEqual([]);
  });
  it('refresh is incremental: an edit re-reads one file, a deletion is noticed; unknown id and vanished root are reported', async () => {
    const d = path.join(tmp, 'sops'); w(path.join(d, 'fire.md'), FIRE); w(path.join(d, 'loto.md'), doc('Lockout', 'isolate the electrical supply and apply your personal lock and tag before servicing'));
    await add({ path: d }); resetCaches();
    let [r] = await refreshCorpus('sops', { env, builtinDir: null, cwd: tmp }); expect(r).toMatchObject({ id: 'sops', files: 2, reparsed: 0, reused: 2 });
    const later = new Date(Date.now() + 5000); fs.appendFileSync(path.join(d, 'loto.md'), '\n## Release\nRemove locks only after the job is signed off by the supervisor.\n'); fs.utimesSync(path.join(d, 'loto.md'), later, later);
    [r] = await refreshCorpus('sops', { env, builtinDir: null, cwd: tmp }); expect(r).toMatchObject({ reparsed: 1, reused: 1 });
    fs.rmSync(path.join(d, 'fire.md')); [r] = await refreshCorpus('sops', { env, builtinDir: null, cwd: tmp }); expect(r).toMatchObject({ files: 1, removed: 1 });
    expect(await code(refreshCorpus('zzz', { env, builtinDir: null, cwd: tmp }))).toBe('not-found');
    fs.rmSync(d, { recursive: true }); expect(await code(refreshCorpus('sops', { env, builtinDir: null, cwd: tmp }))).toBe('bad-path');
    const all = await refreshCorpus(undefined, { env, builtinDir: null, cwd: tmp }); expect(all[0]!.error).toMatch(/no longer exists/);
  });
  it('LIBRARIAN_READONLY=1: add, remove and refresh all refuse', async () => {
    const ro = { ...env, LIBRARIAN_READONLY: '1' } as NodeJS.ProcessEnv; const d = path.join(tmp, 'sops'); w(path.join(d, 'fire.md'), FIRE);
    expect(await code(addCorpus({ path: d, env: ro, builtinDir: null, cwd: tmp }))).toBe('read-only'); expect(await code(addCorpus({ path: d, env: ro, dryRun: true, builtinDir: null, cwd: tmp }))).toBe('read-only');
    expect(await code(removeCorpus('x', { env: ro }))).toBe('read-only'); expect(await code(refreshCorpus(undefined, { env: ro }))).toBe('read-only');
    expect(fs.existsSync(path.join(home, '.cortex'))).toBe(false);
  });
});

describe('scoping: which corpora a question without --corpus searches', () => {
  const c = (id: string, root?: string, builtin = false): CorpusConfig => ({ id, paths: [root ?? '/legacy/' + id], ...(root ? { root } : {}), ...(builtin ? { builtin: true } : {}) });
  const cfg = (...corpora: CorpusConfig[]): LibrarianConfig => ({ corpora });
  const ids = (x: LibrarianConfig, cwd: string, all = false) => resolveScope(x, cwd, all).corpora.map((k) => k.id);
  let A: string; let B: string; let N: string; let X: string;
  beforeEach(() => { A = path.join(tmp, 'A'); B = path.join(tmp, 'B'); N = path.join(A, 'nested'); X = path.join(tmp, 'X'); for (const d of [A, B, N, X, path.join(A, 'sub')]) fs.mkdirSync(d, { recursive: true }); });
  const bi = c('cortex-docs', '/builtin', true);
  it('inside a root: that corpus; from a sub-directory of it too; a sibling root is not in scope', () => {
    const x = cfg(c('a', A), c('b', B), bi); expect(ids(x, A)).toEqual(['a']); expect(ids(x, path.join(A, 'sub'))).toEqual(['a']); expect(ids(x, B)).toEqual(['b']);
  });
  it('a library added as `everywhere` answers from any directory (company-wide, e.g. SOPs), after the directory-scoped ones; addCorpus records the flag', async () => {
    const sops: CorpusConfig = { ...c('sops', B), everywhere: true };
    const x = cfg(c('a', A), sops, bi);
    expect(ids(x, A)).toEqual(['a', 'sops']); expect(ids(x, X)).toEqual(['sops']); expect(ids(x, B)).toEqual(['sops']);
    const h = path.join(tmp, 'home-everywhere'); const docs = path.join(h, 'company-sops'); fs.mkdirSync(docs, { recursive: true });
    fs.writeFileSync(path.join(docs, 'lockout.md'), '# Lockout\n\nApply the lockout tag before servicing the press brake.\n');
    const env = { HOME: h } as NodeJS.ProcessEnv;
    const sum = await addCorpus({ path: docs, everywhere: true, env });
    const saved = JSON.parse(fs.readFileSync(path.join(h, '.cortex', 'corpora.json'), 'utf8')).corpora.find((k: CorpusConfig) => k.id === sum.id);
    expect(saved.everywhere).toBe(true);
    expect(resolveScope(loadConfig(env, X, null), X).corpora.map((k) => k.id)).toEqual([sum.id]);
  });
  it('nested roots: every root containing the cwd, NEAREST (deepest) first', () => {
    const x = cfg(c('outer', A), c('inner', N), bi); expect(ids(x, N)).toEqual(['inner', 'outer']); expect(ids(x, A)).toEqual(['outer']);
  });
  it('outside every root: only the built-in docs (never the user corpora); with no built-in, nothing; --all reaches the user corpora AND (0.1.2) the built-in docs', () => {
    const x = cfg(c('a', A), c('b', B), bi); expect(ids(x, X)).toEqual(['cortex-docs']); expect(resolveScope(x, X).reason).toBe('builtin');
    expect(ids(cfg(c('a', A), c('b', B)), X)).toEqual([]); expect(ids(x, X, true)).toEqual(['a', 'b', 'cortex-docs']); expect(ids(cfg(c('a', A), c('b', B)), X, true)).toEqual(['a', 'b']); expect(resolveScope(x, X, true).reason).toBe('all');
  });
  it('legacy entries (no root) are always in scope, from anywhere, next to rooted ones', () => {
    const x = cfg(c('legacy'), c('a', A), bi); expect(ids(x, X)).toEqual(['legacy']); expect(ids(x, A)).toEqual(['a', 'legacy']);
  });
  it('LEGACY PARITY: a configuration with no root field behaves exactly like the earlier rule, in every directory', () => {
    const before = (x: LibrarianConfig, id?: string) => { const own = x.corpora.filter((k) => !k.builtin); return id ? x.corpora.filter((k) => k.id === id) : own.length ? own : x.corpora; };   // the pre-scoping `pick`, copied
    for (const x of [cfg(c('s1'), c('s2'), bi), cfg(bi), cfg(c('s1')), cfg()]) for (const dir of [tmp, A, X, '/', process.cwd()]) { expect(resolveScope(x, dir).corpora).toEqual(before(x)); expect(resolveScope(x, dir, true).corpora).toEqual(x.corpora); /* 0.1.2: --all = every registered library, the built-in docs included */ }
  });
  it('LEGACY PARITY: list() output has no root / inScope keys and search results are identical to a library built before', () => {
    const d = path.join(tmp, 'sops'); w(path.join(d, 'fire.md'), FIRE); w(path.join(d, 'loto.md'), LOTO); const x: LibrarianConfig = { corpora: [{ id: 'sops', paths: [d], semantic: false }], storeDir: path.join(tmp, 'store') };
    const lib = openLibrary(x, env); expect(lib.list()).toEqual([{ id: 'sops', title: 'sops', paths: [d] }]);
    expect(lib.search('where do employees gather when the alarm sounds', { cwd: X })[0]!.rel).toBe('fire.md'); expect(lib.search('where do employees gather when the alarm sounds', { cwd: X, all: true })[0]!.rel).toBe('fire.md');
  });
  it('list() shows root and inScope once any corpus has a root; describeScope says what is in scope from a directory', async () => {
    const d = path.join(tmp, 'sops'); w(path.join(d, 'fire.md'), FIRE); await add({ path: d });
    const x = loadConfig(env, tmp, null); const lib = openLibrary(x, env);
    expect(lib.list({ cwd: d })).toEqual([expect.objectContaining({ id: 'sops', root: d, inScope: true })]); expect(lib.list({ cwd: X })).toEqual([expect.objectContaining({ id: 'sops', root: d, inScope: false })]);
    expect(describeScope(path.join(d, 'sub'), { env, builtinDir: null })).toMatchObject({ reason: 'directory', corpora: [{ id: 'sops', inScope: true }] }); expect(describeScope(X, { env, builtinDir: null }).message).toMatch(/none of your corpora covers/i);
  });
  it('END TO END: add a docs dir; a question from inside it answers from it; from an unrelated directory it does not (--all does)', async () => {
    const d = path.join(tmp, 'handbook'); w(path.join(d, 'fire.md'), FIRE); w(path.join(d, 'loto.md'), doc('Lockout tagout', 'Before servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.'));
    const s = await add({ path: d }); expect(s.files).toBe(2);
    const open = (cwd: string) => openLibrary(loadConfig(env, cwd, null), env);
    const q = 'where do employees gather when the alarm sounds';
    const inside = await open(d).ask(q, { cwd: d }); expect(inside.answer.text).toContain('assembly point B'); expect(inside.hits[0]!.corpus).toBe('handbook');
    const sub = path.join(d, 'deeper'); fs.mkdirSync(sub); expect((await open(sub).ask(q, { cwd: sub })).hits[0]?.corpus).toBe('handbook');
    const outside = await open(X).ask(q, { cwd: X }); expect(outside.hits).toEqual([]); expect(outside.answer.text).not.toContain('assembly point B');
    expect((await open(X).ask(q, { cwd: X, all: true })).answer.text).toContain('assembly point B');
    expect((await open(X).ask(q, { cwd: X, corpus: 'handbook' })).hits.length).toBeGreaterThan(0);   // --corpus always reaches it
  });
});

describe('lexical option: a caller on a latency budget skips the semantic leg', () => {
  it('search({lexical:true}) returns only word matches (via bm25) and never the semantic leg, whatever the corpus setting', () => {
    const h = path.join(tmp, 'home-lex'); const docs = path.join(h, 'notes'); fs.mkdirSync(docs, { recursive: true });
    fs.writeFileSync(path.join(docs, 'refunds.md'), '# Refunds\n\nRefunds over 500 dollars need a second approver from finance.\n');
    fs.mkdirSync(path.join(h, '.cortex'), { recursive: true });
    fs.writeFileSync(path.join(h, '.cortex', 'corpora.json'), JSON.stringify({ corpora: [{ id: 'notes', paths: [docs], root: docs }] }));
    const env = { HOME: h } as NodeJS.ProcessEnv; const lib = openLibrary(loadConfig(env, docs, null), env);
    const hits = lib.search('second approver refunds', { cwd: docs, lexical: true });
    expect(hits.length).toBeGreaterThan(0); expect(hits.every((x) => x.via.length === 1 && x.via[0] === 'bm25')).toBe(true);
    expect(lib.search('zzzz qqqq', { cwd: docs, lexical: true })).toEqual([]);
  });
});

describe('MCP configuration tools', () => {
  const connect = async (opts?: Parameters<typeof createLibrarianMCP>[1]) => { const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(undefined, { env, ...opts }); const client = new Client({ name: 't', version: '0' }); await Promise.all([server.connect(a), client.connect(b)]); return { client, server, close: async () => { await client.close(); await server.close(); } }; };
  const call = async (client: Client, name: string, args: Record<string, unknown>) => { const r = await client.callTool({ name, arguments: args }) as { content: Array<{ text: string }>; isError?: boolean }; return { ...r, text: r.content[0]!.text }; };
  it('registers corpus_add / corpus_remove / corpus_refresh next to the three read tools; LIBRARIAN_READONLY=1 leaves them out ENTIRELY', async () => {
    const rw = await connect(); expect((await rw.client.listTools()).tools.map((t) => t.name).sort()).toEqual(['corpus_add', 'corpus_answer', 'corpus_list', 'corpus_refresh', 'corpus_remove', 'corpus_scope', 'corpus_search']); await rw.close();
    const ro = await connect({ env: { ...env, LIBRARIAN_READONLY: '1' } as NodeJS.ProcessEnv }); expect((await ro.client.listTools()).tools.map((t) => t.name).sort()).toEqual(['corpus_answer', 'corpus_list', 'corpus_search']);
    const refused = await ro.client.callTool({ name: 'corpus_add', arguments: { path: tmp } }).catch((e) => ({ isError: true, content: [{ text: String(e) }] })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(refused.isError).toBe(true); expect(refused.content[0]!.text).toMatch(/not found|unknown|corpus_add/i); expect(fs.existsSync(path.join(home, '.cortex'))).toBe(false); await ro.close();
    const forced = await connect({ readOnly: true }); expect((await forced.client.listTools()).tools.length).toBe(3); await forced.close();
  });
  it('descriptions tell the model to dry-run first and that only the librarian\'s own config and index are written', async () => {
    const m = await connect(); const tools = (await m.client.listTools()).tools; const d = (n: string) => tools.find((t) => t.name === n)!.description!;
    expect(d('corpus_add')).toMatch(/dry_run: true/); expect(d('corpus_add')).toMatch(/show the user the counts/i); expect(d('corpus_add')).toMatch(/only reads documents and writes the librarian's own config and index/); expect(d('corpus_remove')).toMatch(/never deletes the user's documents/); expect(d('corpus_refresh')).toMatch(/only reads documents/); await m.close();
  });
  it('add (dry run, then real) → list shows root/inScope → search from that cwd → refresh → remove; errors come back as isError text', async () => {
    const d = path.join(tmp, 'handbook'); w(path.join(d, 'fire.md'), FIRE); w(path.join(d, 'loto.md'), LOTO); const m = await connect();
    const dry = await call(m.client, 'corpus_add', { path: d, dry_run: true }); const ds = JSON.parse(dry.text); expect(ds).toMatchObject({ dryRun: true, files: 2, id: 'handbook' }); expect(ds.next).toMatch(/ask before adding/i); expect(fs.existsSync(path.join(home, '.cortex'))).toBe(false);
    const real = JSON.parse((await call(m.client, 'corpus_add', { path: d })).text); expect(real).toMatchObject({ dryRun: false, files: 2 });
    const listed = JSON.parse((await call(m.client, 'corpus_list', { cwd: d })).text); expect(listed.find((x: { id: string }) => x.id === 'handbook')).toMatchObject({ root: d, inScope: true });   // the server re-reads its config: no reconnect needed
    const hits = JSON.parse((await call(m.client, 'corpus_search', { query: 'where do employees gather when the alarm sounds', cwd: d })).text).hits; expect(hits[0]).toMatchObject({ corpus: 'handbook', file: 'fire.md' });
    expect(JSON.parse((await call(m.client, 'corpus_search', { query: 'where do employees gather when the alarm sounds', cwd: X0() })).text).hits.some((h: { corpus: string }) => h.corpus === 'handbook')).toBe(false);
    expect(JSON.parse((await call(m.client, 'corpus_search', { query: 'where do employees gather when the alarm sounds', cwd: X0(), all: true })).text).hits[0].corpus).toBe('handbook');
    expect(JSON.parse((await call(m.client, 'corpus_refresh', { id: 'handbook' })).text).refreshed[0]).toMatchObject({ id: 'handbook', files: 2 });
    const bad = await call(m.client, 'corpus_add', { path: home }); expect(bad.isError).toBe(true); expect(bad.text).toMatch(/home directory itself/);
    expect(JSON.parse((await call(m.client, 'corpus_remove', { id: 'handbook', delete_index: true })).text)).toMatchObject({ id: 'handbook', indexDeleted: true });
    expect((await call(m.client, 'corpus_remove', { id: 'handbook' })).isError).toBe(true); await m.close();
  });
  const X0 = () => { const x = path.join(tmp, 'unrelated'); fs.mkdirSync(x, { recursive: true }); return x; };
});
