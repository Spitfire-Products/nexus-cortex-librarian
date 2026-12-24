import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ALLOW_LIST, LEAK_PATTERNS, LeakGateError, assertCommandCoverage, buildCortexDocs, excludeReason, flattenCli, listExcluded, loadBinHelp, loadCliProgram,
  loadSlashCommands, parseEnvDefaults, renderCommands, renderLevers, scanLeaks,
} from '../scripts/build-cortex-docs.mjs';
import { BUILTIN_CORPUS_ID, builtinCorpus, builtinCorpusDir, loadConfig, packageDir } from '../src/config.js';
import { openLibrary } from '../src/library.js';
import { buildIndex, resetCaches } from '../src/store.js';
import { createLibrarianMCP } from '../src/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const haveRepo = fs.existsSync(path.join(repoRoot, 'docs', 'user-guide.md')) && fs.existsSync(path.join(repoRoot, '.env.defaults'));

let tmp: string; const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cortexdocs-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Leak-gate fixtures are assembled at runtime so this source file never carries the strings the gate looks for.
const j = (...p: string[]) => p.join('');
const FIX = {
  'developer-machine-path': `see ${j('/ho', 'me/', 'run', 'ner')}/project/file`,
  'private-store-or-host': `fetch from ${j('storage.', 'spitfire', '-products.com')}/files`,
  'internal-name': `kept in ${j('agent', '-', 'home')} scripts`,
  'secret-token': `key ${j('sk-', 'ant-', 'A'.repeat(30))}`,
  'email-address': `ask ${j('someone', '@', 'example', '.com')}`,
  'customer-name': `for the ${j('C', 'R', 'D')} plant`,
  'live-database': `database ${j('nexus', '-shop', '-floor')} rows`,
} as const;

describe('levers.md generator (.env.defaults → one section per variable)', () => {
  const ENV = [
    '# GENERATED — header that must not appear', '# Nexus Cortex — Complete Environment Configuration Reference', '# THIS FILE IS THE MASTER CONFIGURATION DOCUMENT.', '',
    '# ============================================', '# FIRST GROUP', '# ============================================', '',
    '# Default model for new sessions.', '# [LEDGER 2026-09-02 @4.89.0] ON — flash is the apprentice; n=1 78.7% on run-name-xyz.',
    '#   continuation line one (indented) with bench history', '# continuation line two (NOT indented) -32001 at 60 s. evidence: .bench/eval/x.log',
    'DEFAULT_MODEL_ID=deepseek-v4-flash', '',
    '# CORTEX_THING — does the thing, default off. [LEDGER 2026-11-03 in tree] DARK — validation pending on cars.com r3', '#   more evidence', '#CORTEX_THING=true',
    '# CORTEX_OTHER — second variable keeps its own text.', '#CORTEX_OTHER=',
    '# (no lever) R187c: changelog-only note that must not attach to the next variable', '#   still the note',
    '# CORTEX_NEXT — described after a no-lever note.', '#CORTEX_NEXT=3',
    '# ── A sub group ─────────', '# # not-a-heading text', 'SUBGROUP_VAR=on', 'OPENAI_API_KEY=', '',
  ].join('\n');
  const groups = parseEnvDefaults(ENV);
  const { markdown, count } = renderLevers(groups);

  it('one H3 per variable, grouped under the file groups; header text is dropped', () => {
    expect(count).toBe(6);
    expect([...markdown.matchAll(/^### (\S+)$/gm)].map((m) => m[1])).toEqual(['DEFAULT_MODEL_ID', 'CORTEX_THING', 'CORTEX_OTHER', 'CORTEX_NEXT', 'SUBGROUP_VAR', 'OPENAI_API_KEY']);
    expect([...markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1])).toEqual(['FIRST GROUP', 'A sub group']);
    expect(markdown).not.toContain('MASTER CONFIGURATION DOCUMENT');
  });
  it('strips [LEDGER] evidence including indented AND non-indented continuation lines and mid-line starts', () => {
    expect(markdown).not.toMatch(/LEDGER|run-name-xyz|78\.7|bench history|-32001|\.bench|cars\.com|validation pending|more evidence/);
    expect(markdown).toContain('Default model for new sessions.');
    expect(markdown).toContain('CORTEX_THING — does the thing, default off.');
  });
  it('a variable keeps its own description (not the neighbour\'s) and "(no lever)" notes never attach to the next variable', () => {
    const sec = (n: string) => markdown.split(/^### /m).find((s) => s.startsWith(n + '\n')) ?? '';
    expect(sec('CORTEX_OTHER')).toContain('second variable keeps its own text'); expect(sec('CORTEX_OTHER')).not.toContain('does the thing');
    expect(sec('CORTEX_NEXT')).toContain('described after a no-lever note'); expect(markdown).not.toMatch(/changelog-only|still the note/);
  });
  it('states the shipped default for active, empty and commented variables; a line starting with # in prose cannot become a heading', () => {
    expect(markdown).toContain('**Shipped default:** `deepseek-v4-flash`');
    expect(markdown).toContain('**Shipped default:** empty (unset)');
    expect(markdown).toMatch(/CORTEX_THING[\s\S]*?\*\*Shipped default:\*\* not set \(commented out in the defaults file\); the documented value is `true`/);
    expect(markdown).not.toMatch(/^# not-a-heading/m); expect(markdown).toContain('\\# not-a-heading text');
  });
  it('refuses a secret-looking variable that carries a value', () => {
    expect(() => parseEnvDefaults('# ====================\n# G\n# ====================\nSOME_API_KEY=abc\n')).toThrow(/SOME_API_KEY/);
  });
  it.skipIf(!haveRepo)('the real .env.defaults: every variable has a section and no LEDGER evidence line survives', () => {
    const text = fs.readFileSync(path.join(repoRoot, '.env.defaults'), 'utf8');
    const real = renderLevers(parseEnvDefaults(text));
    const names = new Set([...text.matchAll(/^#?([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]!));
    const have = new Set([...real.markdown.matchAll(/^### (\S+)$/gm)].map((m) => m[1]!));
    expect([...names].filter((n) => !have.has(n))).toEqual([]);
    expect(real.markdown).not.toMatch(/\[LEDGER/);
    expect(real.count).toBe(names.size);
  });
});

describe('leak gate', () => {
  for (const [cls, line] of Object.entries(FIX)) {
    it(`trips on ${cls}, names file:line and the class, and never echoes the matched text`, () => {
      const hits = scanLeaks('docs/x.md', `clean line\nanother clean line\n${line}\n`);
      expect(hits).toEqual(expect.arrayContaining([{ file: 'docs/x.md', line: 3, cls }]));
      expect(JSON.stringify(hits)).not.toContain('AAAA');
    });
  }
  it('also trips on the other internal names and every pattern class is exercised', () => {
    for (const s of [j('c', 'rd', '-modules'), j('nexus', '-erp', '-bridge'), j('AGENT', '_HOME'), j('.agent', '-home'), j('m2', '-cortex'), j('macbook', '-cortex'), j('/logs', '/agent'), j('ghp', '_', 'B'.repeat(36)), j('AIza', 'C'.repeat(35))]) expect(scanLeaks('f', s).length).toBeGreaterThan(0);
    expect(new Set(LEAK_PATTERNS.map((p) => p.cls))).toEqual(new Set(Object.keys(FIX)));
  });
  it('lets ordinary documentation through (scoped package names, versions, placeholders)', () => {
    expect(scanLeaks('f', 'npm i -g @nexus-cortex/core@4.141.29 and nexus-cortex@latest; ANTHROPIC_API_KEY=sk-ant-... ; see https://github.com/x/y')).toEqual([]);
    expect(scanLeaks('f', 'a Kubernetes custom resource (CRDs) or a record such as acrd1 or a base64 run AACRDAAC')).toEqual([]);
    // the hosted browser endpoint is the ONE exempt host (operator decision 2026-12-10); look-alikes and every other host still trip
    const dom = j('spitfire', '-products.com');
    expect(scanLeaks('f', `connect to ${j('browser.', dom)}/mcp`)).toEqual([]);
    for (const host of [j('ai.', dom), dom, j('evilbrowser.', dom), `${j('browser.', dom)} and ${j('storage.', dom)}`]) {
      expect(scanLeaks('f', `see ${host}`).map((h) => h.cls)).toEqual(['private-store-or-host']);
    }
  });
  it.skipIf(!haveRepo)('a poisoned doc fails the whole build with a message that names file:line, and writes nothing', { timeout: 20_000 }, async () => { // builds the whole docs snapshot: over the default 5 s on a loaded machine
    const bad = path.join(tmp, 'poison.md'); w(bad, `# Title\n\nfine\n${FIX['secret-token']}\n`);
    const out = path.join(tmp, 'poison-out');
    const allow = [{ src: path.relative(repoRoot, bad), dest: 'docs/poison.md', why: 'test' }];
    const err = await buildCortexDocs({ repoRoot, outDir: out, allowList: allow }).then(() => null, (e: unknown) => e as Error);
    expect(err).toBeInstanceOf(LeakGateError);
    expect(err!.message).toContain('docs/poison.md:4 [secret-token]'); expect(err!.message).not.toContain('AAAA');
    expect(fs.existsSync(out)).toBe(false);
  });
});

describe('the real allow-list', () => {
  it('is explicit: every entry has a reason, destinations are unique, no internal design/experiment/backlog doc is on it', () => {
    expect(new Set(ALLOW_LIST.map((a) => a.dest)).size).toBe(ALLOW_LIST.length);
    for (const a of ALLOW_LIST) { expect(a.why.length).toBeGreaterThan(5); expect(path.basename(a.src)).not.toMatch(/^(R\d+_|EVIDENCE_|RESULTS_|HB-)|_SPEC|_PLAN|BACKLOG|EXPERIMENT/i); }
    for (const must of ['docs/user-guide.md', 'docs/hooks.md', 'docs/secrets.md', 'docs/configuration.md', 'README.md']) expect(ALLOW_LIST.map((a) => a.src)).toContain(must);
  });
  it('excludeReason classifies internal notes', () => {
    expect(excludeReason('R176_INDEPENDENT_DERIVATION_DESIGN.md')).toMatch(/internal/); expect(excludeReason('HARNESS_IMPROVEMENT_BACKLOG.md')).toMatch(/backlog/);
    expect(excludeReason('LIBRARIAN_PACKAGE_SPEC.md')).toMatch(/internal/); expect(excludeReason('something-new.md')).toMatch(/allow-list/);
  });
  it.skipIf(!haveRepo)('every allow-listed source exists and no docs/ file outside the list sneaks in', () => {
    for (const a of ALLOW_LIST) expect(fs.existsSync(path.join(repoRoot, a.src))).toBe(true);
    expect(listExcluded(repoRoot).every((x) => !ALLOW_LIST.some((a) => a.src === x.file))).toBe(true);
  });
});

describe.skipIf(!haveRepo)('commands.md generator (static compile of the registries, nothing booted)', () => {
  it('every registered slash command and every cortex subcommand (incl. nested) appears; a missing one fails the coverage check', async () => {
    const slash = await loadSlashCommands(repoRoot); const cli = await loadCliProgram(repoRoot); const binHelp = loadBinHelp(repoRoot);
    expect(slash.length).toBeGreaterThanOrEqual(40); expect(slash.map((c) => c.name)).toEqual(expect.arrayContaining(['signins', 'secrets', 'ask', 'data', 'model', 'help']));
    const { markdown } = renderCommands({ slash, cli, binHelp });
    for (const c of slash) expect(markdown).toContain(`### /${c.name}\n`);
    for (const c of flattenCli(cli.commands).filter((x) => !x.hidden)) expect(markdown).toContain(`### cortex ${c.path.join(' ')}\n`);
    expect(() => assertCommandCoverage({ slash, cli }, markdown)).not.toThrow();
    expect(() => assertCommandCoverage({ slash, cli }, markdown.replace('### /signins\n', '### removed\n'))).toThrow(/\/signins/);
    expect(() => assertCommandCoverage({ slash, cli }, markdown.replace('### cortex secrets\n', '### removed\n'))).toThrow(/cortex secrets/);
    expect(() => assertCommandCoverage({ slash: [...slash, { ...slash[0]!, name: 'brand-new-command' }], cli }, markdown)).toThrow(/brand-new-command/);
    expect(markdown).toContain('cortex agent "<task>"');   // the bin's own flags block
  });
  it('covers exactly the subcommand names bin/cortex.js hands to commander (COMMANDER_SUBCOMMANDS)', async () => {
    const bin = fs.readFileSync(path.join(repoRoot, 'packages/cli/bin/cortex.js'), 'utf8');
    const block = /COMMANDER_SUBCOMMANDS = new Set\(\[([\s\S]*?)\]\);/.exec(bin)![1]!;
    const listed = [...block.replace(/\/\/.*$/gm, '').matchAll(/'([a-z-]+)'/g)].map((m) => m[1]!);
    const cli = await loadCliProgram(repoRoot);
    // names AND aliases: the allow-list must carry every word commander answers to (e.g. `skills` and its alias `skill`)
    expect(cli.commands.flatMap((c) => [c.name, ...(c.aliases ?? [])]).sort()).toEqual([...listed].sort());
  });
});

describe('config: the built-in corpus', () => {
  const mkdir = () => { const d = path.join(tmp, 'builtin-' + Math.random().toString(36).slice(2)); w(path.join(d, 'MANIFEST.json'), '{"v":1}\n'); w(path.join(d, 'a.md'), '# A\n\nhooks are configured in a json file under the cortex home directory.\n'); return d; };
  const home = () => { const h = path.join(tmp, 'home-' + Math.random().toString(36).slice(2)); fs.mkdirSync(h, { recursive: true }); return h; };

  it('no config at all → the built-in corpus is the only corpus', () => {
    const dir = mkdir(); const cfg = loadConfig({ HOME: home() } as NodeJS.ProcessEnv, tmp, dir);
    expect(cfg.corpora.map((c) => c.id)).toEqual([BUILTIN_CORPUS_ID]);
    expect(cfg.corpora[0]).toMatchObject({ title: 'nexus-cortex documentation', paths: [dir], extensions: ['.md'], builtin: true });
    expect(cfg.corpora[0]!.indexKey).toMatch(/^[0-9a-f]{64}$/);
  });
  it('default scope: the built-in docs answer only while the user has no corpus of their own; --corpus cortex-docs always reaches them', () => {
    const dir = mkdir(); const h = home(); const sops = path.join(h, 'sops');
    w(path.join(dir, 'guide.md'), '# Zebracorn setup\n\nThe zebracorn switch enables the zebracorn feature of the harness for every session.\n');
    w(path.join(sops, 'forklift.md'), '# Forklift inspection\n\nInspect the forklift mast chains and the forklift horn before every shift.\n');
    const env = { HOME: h } as NodeJS.ProcessEnv;
    const fresh = openLibrary(loadConfig(env, tmp, dir), env);
    expect(fresh.search('zebracorn switch').map((x) => path.basename(x.file))).toContain('guide.md');
    w(path.join(h, '.cortex/corpora.json'), JSON.stringify({ corpora: [{ id: 'sops', paths: [sops], semantic: false }] }));
    const withSops = openLibrary(loadConfig(env, tmp, dir), env);
    expect(withSops.list().map((c) => c.id).sort()).toEqual(['cortex-docs', 'sops']);
    expect(withSops.search('zebracorn switch')).toEqual([]);
    expect(withSops.search('forklift horn').map((x) => path.basename(x.file))).toEqual(['forklift.md']);
    expect(withSops.search('zebracorn switch', { corpus: 'cortex-docs' }).map((x) => path.basename(x.file))).toContain('guide.md');
  });
  it('user corpora are added next to it; a user corpus with the same id wins (and is not marked built-in)', () => {
    const dir = mkdir(); const h = home();
    w(path.join(h, '.cortex/corpora.json'), JSON.stringify({ corpora: [{ id: 'sops', paths: ['/x'] }, { id: 'cortex-docs', title: 'mine', paths: ['/my/docs'] }] }));
    const cfg = loadConfig({ HOME: h } as NodeJS.ProcessEnv, tmp, dir);
    expect(cfg.corpora.map((c) => c.id).sort()).toEqual(['cortex-docs', 'sops']);
    const mine = cfg.corpora.find((c) => c.id === 'cortex-docs')!; expect(mine.title).toBe('mine'); expect(mine.builtin).toBeUndefined(); expect(mine.paths).toEqual(['/my/docs']);
    const lib = openLibrary(cfg, { HOME: h } as NodeJS.ProcessEnv).list();
    expect(lib.find((c) => c.id === 'cortex-docs')!.title).toBe('mine'); expect(lib.find((c) => c.id === 'sops')!.builtin).toBeUndefined();
  });
  it('"builtin": false in any config file switches it off; a later file can switch it back on', () => {
    const dir = mkdir(); const h = home(); const proj = path.join(tmp, 'proj-' + Math.random().toString(36).slice(2));
    w(path.join(h, '.cortex/corpora.json'), JSON.stringify({ builtin: false, corpora: [{ id: 'sops', paths: ['/x'] }] }));
    expect(loadConfig({ HOME: h } as NodeJS.ProcessEnv, proj, dir).corpora.map((c) => c.id)).toEqual(['sops']);
    w(path.join(proj, '.cortex/corpora.json'), JSON.stringify({ builtin: true }));
    expect(loadConfig({ HOME: h } as NodeJS.ProcessEnv, proj, dir).corpora.map((c) => c.id).sort()).toEqual(['cortex-docs', 'sops']);
  });
  it('the MCP corpus_list tool includes the built-in corpus', async () => {
    const dir = mkdir(); const lib = openLibrary(loadConfig({ HOME: home() } as NodeJS.ProcessEnv, tmp, dir));
    const [a, b] = InMemoryTransport.createLinkedPair(); const server = createLibrarianMCP(lib); const client = new Client({ name: 't', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const res = await client.callTool({ name: 'corpus_list', arguments: {} }) as { content: Array<{ text: string }> };
    expect(JSON.parse(res.content[0]!.text)).toEqual([{ id: 'cortex-docs', title: 'nexus-cortex documentation (built-in)', paths: [dir], builtin: true }]);
    await client.close(); await server.close();
  });
  it('an unusable snapshot (null / no MANIFEST.json) adds nothing', () => {
    expect(loadConfig({ HOME: home() } as NodeJS.ProcessEnv, tmp, null).corpora).toEqual([]);
    expect(builtinCorpusDir(path.join(tmp, 'no-such-package'))).toBeNull();
    const pkg = path.join(tmp, 'pkg-no-manifest'); w(path.join(pkg, 'corpus/cortex-docs/a.md'), '# x\n'); expect(builtinCorpusDir(pkg)).toBeNull();
  });
  it('list() marks the built-in corpus (built-in) and the MCP/CLI faces get the same list', () => {
    const dir = mkdir(); const cfg = loadConfig({ HOME: home() } as NodeJS.ProcessEnv, tmp, dir);
    expect(openLibrary(cfg).list()).toEqual([{ id: 'cortex-docs', title: 'nexus-cortex documentation (built-in)', paths: [dir], builtin: true }]);
  });
});

describe('package directory resolution (from the module location, never the cwd)', () => {
  it('walks up from dist/ (or src/) to the package.json named @nexus-cortex/librarian', () => {
    const pkg = path.join(tmp, 'installed', 'node_modules', '@nexus-cortex', 'librarian');
    w(path.join(pkg, 'package.json'), JSON.stringify({ name: '@nexus-cortex/librarian', version: '9.9.9' })); w(path.join(pkg, 'dist', 'chunk-ABC.js'), '//'); w(path.join(pkg, 'corpus/cortex-docs/MANIFEST.json'), '{}');
    expect(packageDir(pathToFileURL(path.join(pkg, 'dist', 'chunk-ABC.js')).href)).toBe(pkg);
    expect(builtinCorpusDir(packageDir(pathToFileURL(path.join(pkg, 'dist', 'chunk-ABC.js')).href))).toBe(path.join(pkg, 'corpus', 'cortex-docs'));
  });
  it('a different package.json name is not taken for it; this checkout resolves to its own package root', () => {
    const other = path.join(tmp, 'other-pkg'); w(path.join(other, 'package.json'), JSON.stringify({ name: 'something-else' })); w(path.join(other, 'dist', 'x.js'), '//');
    expect(packageDir(pathToFileURL(path.join(other, 'dist', 'x.js')).href)).toBeNull();
    expect(packageDir()).toBe(pkgRoot);
  });
});

describe('index of the built-in corpus is keyed on content, not on mtimes (npm resets mtimes; node_modules mtimes are unreliable)', () => {
  it('same files + same mtimes + a NEW manifest hash (new package version) → everything is re-indexed; the same hash → reused', () => {
    resetCaches();
    const dir = path.join(tmp, 'versioned'); const f = path.join(dir, 'a.md'); const store = path.join(tmp, 'versioned-store');
    w(path.join(dir, 'MANIFEST.json'), '{"nexusCortexVersion":"1.0.0"}\n'); w(f, '# Hooks\n\nthe first version of the text about hooks lives here.\n');
    const when = new Date('2020-01-01T00:00:00Z'); fs.utimesSync(f, when, when);
    const a = buildIndex(builtinCorpus(dir), store); expect(a.reparsed).toBe(1);
    resetCaches(); const again = buildIndex(builtinCorpus(dir), store); expect(again.reparsed).toBe(0); expect(again.reused).toBe(1);
    // the "upgrade": identical size and mtime, different bytes, new manifest
    w(f, '# Hooks\n\nthe second version of the text about hooks lives here.\n'); fs.utimesSync(f, when, when);
    w(path.join(dir, 'MANIFEST.json'), '{"nexusCortexVersion":"1.0.1"}\n');
    resetCaches(); const up = buildIndex(builtinCorpus(dir), store);
    expect(up.reparsed).toBe(1); expect(up.chunks.some((c) => c.text.includes('second version'))).toBe(true);
    // and a corpus WITHOUT a key keeps the old mtime/size behaviour (it would have missed the edit)
    resetCaches(); const keyless = { id: 'plain', paths: [dir], extensions: ['.md'] }; buildIndex(keyless, store);
    w(f, '# Hooks\n\nthe fourth version of the text about hooks lives here.\n'); fs.utimesSync(f, when, when);
    resetCaches(); expect(buildIndex(keyless, store).reparsed).toBe(0);
  });
});

describe.skipIf(!haveRepo)('end to end: build the snapshot into a temp dir and ask real questions', () => {
  let out: string; let lib: ReturnType<typeof openLibrary>; let manifest: Awaited<ReturnType<typeof buildCortexDocs>>['manifest'];
  beforeAll(async () => {
    out = path.join(tmp, 'e2e', 'corpus', 'cortex-docs');
    ({ manifest } = await buildCortexDocs({ repoRoot, outDir: out }));
    resetCaches();
    const h = path.join(tmp, 'e2e-home'); fs.mkdirSync(h, { recursive: true });
    const cfg = loadConfig({ HOME: h } as NodeJS.ProcessEnv, path.join(tmp, 'e2e'), out);
    cfg.corpora = cfg.corpora.map((c) => ({ ...c, semantic: false }));   // lexical leg only: the same answer on any machine, with or without sgrep
    lib = openLibrary(cfg, { HOME: h } as NodeJS.ProcessEnv);
  }, 60_000);

  it('the snapshot is complete, provenance-stamped and passes the leak gate on disk too', () => {
    const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
    const onDisk = files(out).map((f) => path.relative(out, f).split(path.sep).join('/')).sort();
    expect(onDisk).toEqual([...ALLOW_LIST.map((a) => a.dest), 'levers.md', 'commands.md', 'MANIFEST.json'].sort());
    for (const f of files(out)) expect(scanLeaks(path.relative(out, f), fs.readFileSync(f, 'utf8'))).toEqual([]);
    expect(manifest.nexusCortexVersion).toBe(JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version);
    expect(manifest.counts.settings).toBeGreaterThan(300); expect(manifest.counts.slashCommands).toBeGreaterThan(30); expect(manifest.counts.cliCommands).toBeGreaterThan(60);
    expect(manifest.sources.find((s) => s.path === 'docs/hooks.md')!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(manifest)).not.toMatch(/\b(R1\d\d_|EVIDENCE_|BACKLOG)/);
  });
  it('the snapshot is deterministic (a second build gives a byte-identical manifest)', { timeout: 20_000 }, async () => { // builds the whole docs snapshot: over the default 5 s on a loaded machine
    const again = path.join(tmp, 'e2e2', 'cortex-docs'); await buildCortexDocs({ repoRoot, outDir: again });
    expect(fs.readFileSync(path.join(again, 'MANIFEST.json'), 'utf8')).toBe(fs.readFileSync(path.join(out, 'MANIFEST.json'), 'utf8'));
  });
  it('contains no internal design / experiment / backlog document', () => {
    for (const n of ['HARNESS_IMPROVEMENT_BACKLOG.md', 'HOOKS_PLAN.md', 'EVIDENCE_2026-09_HARNESS_NOTE.md', 'LIBRARIAN_PACKAGE_SPEC.md']) expect(fs.existsSync(path.join(out, 'docs', n))).toBe(false);
  });
  const top = (q: string, k = 4) => lib.search(q, { k }).map((h) => h.rel);
  it('"how do I add a hook" → hooks.md in the top 4', () => { expect(top('how do I add a hook')).toContain('docs/hooks.md'); });
  it('"where are API keys stored" → secrets.md or configuration.md in the top 4', () => { expect(top('where are API keys stored').some((r) => r === 'docs/secrets.md' || r === 'docs/configuration.md')).toBe(true); });
  it('"what does CORTEX_RECALL do" → levers.md in the top 4, and the hit is the CORTEX_RECALL section', () => {
    expect(top('what does CORTEX_RECALL do')).toContain('levers.md');
    expect(lib.search('what does CORTEX_RECALL do', { k: 4 }).some((h) => h.rel === 'levers.md' && h.heading.endsWith('› CORTEX_RECALL'))).toBe(true);
  });
  it('"what does /signins do" → commands.md in the top 4', () => { expect(top('what does /signins do')).toContain('commands.md'); });
  it('ask() returns a cited extractive answer from the user documentation', async () => {
    const r = await lib.ask('how do I add a hook?');
    expect(r.answer.mode).toBe('extractive'); expect(r.answer.text).toMatch(/\[1\]/); expect(r.answer.sources.map((s) => s.rel)).toContain('docs/hooks.md');
  });
  it('an off-topic question surfaces nothing', () => { expect(lib.search('recipe for sourdough bread with rye flour')).toEqual([]); });
});
