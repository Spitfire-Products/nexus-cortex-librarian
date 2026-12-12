// The docs step of the build in the package's OWN repo (no monorepo around it): verify the committed snapshot, never regenerate, fail loudly.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SnapshotError, findMonorepoRoot, runBuild, verifySnapshot } from '../scripts/build-cortex-docs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const haveRepo = fs.existsSync(path.join(repoRoot, 'docs', 'user-guide.md')) && fs.existsSync(path.join(repoRoot, '.env.defaults')) && findMonorepoRoot(pkgRoot) !== null;
const realCorpus = path.join(pkgRoot, 'corpus', 'cortex-docs');
const j = (...p: string[]) => p.join('');
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');

let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapmode-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

const FILES: Record<string, string> = {
  'README.md': '# nexus-cortex\n\nOverview.\n', 'docs/hooks.md': '# Hooks\n\nHooks run at lifecycle points.\n',
  'levers.md': '# Settings\n\n### CORTEX_X\n\nDoes x.\n', 'commands.md': '# Commands\n\n### /help\n\nShows help.\n',
};
/** A synthetic but well-formed snapshot (same MANIFEST shape the generator writes) inside a fresh skeleton package that has the real script. */
function skeleton(files: Record<string, string> = FILES, manifestOver: Record<string, unknown> = {}): { pkg: string; corpus: string; script: string } {
  const pkg = path.join(tmp, `pkg${++n}`); const corpus = path.join(pkg, 'corpus', 'cortex-docs');
  fs.mkdirSync(path.join(pkg, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(pkgRoot, 'scripts', 'build-cortex-docs.mjs'), path.join(pkg, 'scripts', 'build-cortex-docs.mjs'));
  for (const [f, t] of Object.entries(files)) w(path.join(corpus, f), t);
  const manifest = { corpus: 'cortex-docs', generator: 'build-cortex-docs', generatorVersion: 1, nexusCortexVersion: '9.9.9', counts: {}, sources: [],
    files: Object.entries(files).map(([f, t]) => ({ path: f, sha256: sha(t), bytes: Buffer.byteLength(t) })).sort((a, b) => a.path.localeCompare(b.path)), ...manifestOver };
  w(path.join(corpus, 'MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { pkg, corpus, script: path.join(pkg, 'scripts', 'build-cortex-docs.mjs') };
}
const run = (pkg: string, ...args: string[]) => {
  try { return { code: 0, out: execFileSync(process.execPath, ['scripts/build-cortex-docs.mjs', ...args], { cwd: pkg, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), err: '' }; }
  catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { code: x.status, out: x.stdout ?? '', err: x.stderr ?? '' }; }
};
/** path → sha256 of every file under dir (to prove a directory is byte-unchanged). */
const tree = (d: string, pre = ''): Record<string, string> => Object.fromEntries(fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? Object.entries(tree(path.join(d, e.name), `${pre}${e.name}/`)) : [[`${pre}${e.name}`, sha(fs.readFileSync(path.join(d, e.name)))]]));

describe('where the build runs: monorepo or package repo', () => {
  it('findMonorepoRoot: only <root>/packages/<pkg> under the nexus-cortex monorepo root (name + .env.defaults + docs/) counts', () => {
    const mk = (name: string | null, env: boolean, docs: boolean, under = 'packages') => {
      const root = path.join(tmp, `root${++n}`); const pkg = path.join(root, under, 'librarian'); fs.mkdirSync(pkg, { recursive: true });
      if (name) w(path.join(root, 'package.json'), JSON.stringify({ name })); if (env) w(path.join(root, '.env.defaults'), ''); if (docs) fs.mkdirSync(path.join(root, 'docs'));
      return { root, pkg };
    };
    const ok = mk('nexus-cortex-monorepo', true, true); expect(findMonorepoRoot(ok.pkg)).toBe(ok.root);
    expect(findMonorepoRoot(mk('other-repo', true, true).pkg)).toBeNull();
    expect(findMonorepoRoot(mk('nexus-cortex-monorepo', false, true).pkg)).toBeNull();
    expect(findMonorepoRoot(mk('nexus-cortex-monorepo', true, false).pkg)).toBeNull();
    expect(findMonorepoRoot(mk('nexus-cortex-monorepo', true, true, 'apps').pkg)).toBeNull();
    expect(findMonorepoRoot(mk(null, true, true).pkg)).toBeNull();
    expect(findMonorepoRoot(skeleton().pkg)).toBeNull();
  });
  it.skipIf(!haveRepo)('monorepo present: GENERATES the snapshot (unchanged behaviour) into the requested directory', async () => {
    expect(findMonorepoRoot(pkgRoot)).toBe(repoRoot);
    const out = path.join(tmp, 'gen', 'cortex-docs');
    const r = await runBuild({ pkgDir: pkgRoot, outDir: out });
    expect(r.mode).toBe('generate'); expect(fs.existsSync(path.join(out, 'MANIFEST.json'))).toBe(true);
    expect(r.manifest.counts.settings).toBeGreaterThan(300); expect(verifySnapshot(out).fileCount).toBe(r.manifest.files.length + 1);
  }, 60_000);
  it.skipIf(!fs.existsSync(path.join(realCorpus, 'MANIFEST.json')))('the real corpus (generated in the monorepo, committed in the package repo) verifies clean', () => {
    const r = verifySnapshot(realCorpus); expect(r.fileCount).toBeGreaterThan(20);
  });
});

describe('no monorepo: the committed snapshot is verified, never regenerated', () => {
  it('valid snapshot -> build succeeds, says so, and the snapshot is byte-unchanged (also after the real CLI run)', () => {
    const s = skeleton(); const before = tree(s.corpus);
    const r = run(s.pkg);
    expect(r.code, r.err).toBe(0); expect(r.out).toMatch(/monorepo not found — using the committed snapshot \(5 files verified/);
    expect(tree(s.corpus)).toEqual(before);
    expect(fs.readdirSync(path.join(s.pkg, 'corpus'))).toEqual(['cortex-docs']);   // no .tmp sibling left behind either
  });
  it('--verify checks the same thing explicitly', () => {
    const s = skeleton(); const r = run(s.pkg, '--verify'); expect(r.code, r.err).toBe(0); expect(r.out).toMatch(/verified 5 snapshot files/);
    fs.appendFileSync(path.join(s.corpus, 'levers.md'), 'x'); expect(run(s.pkg, '--verify').code).toBe(1);
  });
  it('no snapshot at all -> exit 1 with a clear message (nothing is created)', () => {
    const s = skeleton(); fs.rmSync(path.join(s.pkg, 'corpus'), { recursive: true, force: true });
    const r = run(s.pkg); expect(r.code).toBe(1); expect(r.err).toMatch(/monorepo is not around this package and there is no committed snapshot/);
    expect(fs.existsSync(path.join(s.pkg, 'corpus'))).toBe(false);
  });
  it('a directory without MANIFEST.json is "no snapshot", not a pass', () => {
    const s = skeleton(); fs.rmSync(path.join(s.corpus, 'MANIFEST.json')); const r = run(s.pkg); expect(r.code).toBe(1); expect(r.err).toMatch(/no committed snapshot/);
  });
  it('a file changed after the MANIFEST was written -> exit 1 naming the file; nothing is touched', () => {
    const s = skeleton(); fs.appendFileSync(path.join(s.corpus, 'docs', 'hooks.md'), '\nan extra line\n'); const before = tree(s.corpus);
    const r = run(s.pkg); expect(r.code).toBe(1); expect(r.err).toContain('docs/hooks.md [changed after MANIFEST.json was written');
    expect(tree(s.corpus)).toEqual(before);
  });
  it('a leak string planted in a file whose MANIFEST entry was rewritten to match is still caught by the leak gate (file:line + class, text not echoed)', () => {
    const planted = `# Hooks\n\nsee ${j('/ho', 'me/', 'run', 'ner')}/project/x\n`;
    const s = skeleton({ ...FILES, 'docs/hooks.md': planted });
    const r = run(s.pkg); expect(r.code).toBe(1); expect(r.err).toContain('docs/hooks.md:3 [developer-machine-path]'); expect(r.err).not.toContain('project/x');
  });
  it('a customer name and a live database name planted in a doc are caught too', () => {
    const s = skeleton({ ...FILES, 'README.md': `# R\n\n${j('CR', 'D')} plant\n${j('nexus', '-shop', '-floor')}\n` });
    const r = run(s.pkg); expect(r.code).toBe(1); expect(r.err).toContain('README.md:3 [customer-name]'); expect(r.err).toContain('README.md:4 [live-database]');
  });
  it('a file the MANIFEST does not list (planted or stale) fails, and is leak-scanned', () => {
    const s = skeleton(); w(path.join(s.corpus, 'docs', 'extra.md'), `note ${j('sk-', 'ant-', 'Z'.repeat(30))}\n`);
    const r = run(s.pkg); expect(r.code).toBe(1); expect(r.err).toContain('docs/extra.md [file not listed in MANIFEST.json'); expect(r.err).toContain('docs/extra.md:1 [secret-token]');
  });
  it('a listed file that is missing, a symlink, a bad manifest and an unsafe manifest path all fail', () => {
    let s = skeleton(); fs.rmSync(path.join(s.corpus, 'commands.md')); expect(run(s.pkg).err).toContain('commands.md [listed in MANIFEST.json but missing]');
    s = skeleton(); fs.symlinkSync('/etc/hostname', path.join(s.corpus, 'link.md')); expect(run(s.pkg).err).toContain('link.md [symlink not listed');
    s = skeleton(); w(path.join(s.corpus, 'MANIFEST.json'), '{not json'); expect(run(s.pkg).err).toContain('MANIFEST.json [not valid JSON]');
    s = skeleton(FILES, { files: [{ path: '../escape.md', sha256: 'x', bytes: 1 }] }); expect(run(s.pkg).err).toContain('MANIFEST.json [unsafe path entry]');
    s = skeleton(FILES, { generatorVersion: 99 }); expect(run(s.pkg).err).toContain('generatorVersion 99');
    s = skeleton(FILES, { corpus: 'something-else' }); expect(run(s.pkg).err).toContain('not a cortex-docs manifest');
  });
  it('SnapshotError carries every problem and never the matched text', () => {
    const s = skeleton({ ...FILES, 'levers.md': `x ${j('sk-', 'ant-', 'Q'.repeat(30))}\n` });
    let err: unknown; try { verifySnapshot(s.corpus); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(SnapshotError); expect((err as SnapshotError).problems).toContain('levers.md:1 [secret-token]'); expect((err as SnapshotError).message).not.toContain('QQQQ');
  });
});
