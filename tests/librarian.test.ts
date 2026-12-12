import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chunkText } from '../src/chunk.js';
import { Bm25, tokenize } from '../src/bm25.js';
import { loadConfig } from '../src/config.js';
import { buildIndex, perf, resetCaches } from '../src/store.js';
import { openLibrary } from '../src/library.js';
import { answer, extractiveAnswer } from '../src/answer.js';
import { evaluate, parseCases } from '../src/eval.js';

let dir: string; const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const SOP = '# Fire drill\n\n## Evacuation route\nWhen the alarm sounds every employee must leave through the nearest marked exit and gather at assembly point B in the north car park.\n\n## Roll call\nThe floor warden counts everyone at the assembly point and reports to the safety officer.\n';
const LOTO = '# Lockout tagout\n\n## Isolating energy\nBefore servicing the press, isolate the electrical supply, apply your personal lock and tag, and verify zero energy with the test meter.\n';
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-')); w(path.join(dir, 'sops/fire-drill.md'), SOP); w(path.join(dir, 'sops/loto.md'), LOTO); w(path.join(dir, 'sops/node_modules/skip.md'), '# skip\nshould never be indexed at all, really'); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const cfg = () => ({ corpora: [{ id: 'sops', paths: [path.join(dir, 'sops')], semantic: false }], storeDir: path.join(dir, 'store') });

describe('chunk', () => {
  it('splits on headings, keeps the heading path and line ranges, drops tiny sections', () => {
    const c = chunkText('/x.md', SOP);
    expect(c.map((x) => x.heading)).toEqual(['Fire drill › Evacuation route', 'Fire drill › Roll call']);
    expect(c[0]!.start).toBeGreaterThan(0); expect(c[0]!.text).toContain('assembly point B');
  });
  it('splits a long section on paragraph boundaries under the cap', () => {
    const para = 'word '.repeat(150).trim(); const c = chunkText('/y.md', `# T\n\n${para}\n\n${para}\n\n${para}\n`, '.md', 1000);
    expect(c.length).toBeGreaterThan(1); for (const x of c) expect(x.text.length).toBeLessThanOrEqual(1000 + 5);
  });
  it('html: headings become sections and tags are removed', () => {
    const c = chunkText('/z.html', '<h1>Safety</h1><p>Always wear <b>eye protection</b> near the grinder, no exceptions allowed.</p>', '.html');
    expect(c[0]!.heading).toBe('Safety'); expect(c[0]!.text).not.toContain('<');
  });
});

describe('bm25', () => {
  it('ranks the section that names the terms first; stopwords never score', () => {
    const chunks = [...chunkText('/a.md', SOP), ...chunkText('/b.md', LOTO)];
    const r = new Bm25(chunks).search('where do employees gather when the alarm sounds', 3);
    expect(r[0]!.chunk.heading).toContain('Evacuation'); expect(tokenize('what is the')).toEqual([]);
  });
});

describe('config', () => {
  it('project config wins by id over user config; relative paths resolve against the config file', () => {
    const home = path.join(dir, 'home'); const proj = path.join(dir, 'proj');
    w(path.join(home, '.cortex/corpora.json'), JSON.stringify({ corpora: [{ id: 'a', paths: ['./x'] }, { id: 'b', paths: ['/b'] }] }));
    w(path.join(proj, '.cortex/corpora.json'), JSON.stringify({ corpora: [{ id: 'a', paths: ['./y'] }], answer: { provider: 'extractive' } }));
    const c = loadConfig({ HOME: home } as NodeJS.ProcessEnv, proj, null);   // null = no built-in corpus: this test is about the user/project merge
    expect(c.corpora.map((x) => x.id).sort()).toEqual(['a', 'b']); expect(c.corpora.find((x) => x.id === 'a')!.paths[0]).toBe(path.join(proj, '.cortex', 'y'));
  });
});

describe('index + library', () => {
  it('is incremental: a second build reuses unchanged files and re-parses only the edited one; node_modules is skipped', () => {
    const c = cfg().corpora[0]!; const store = cfg().storeDir;
    const a = buildIndex(c, store); expect(a.reparsed).toBe(2); expect(a.chunks.some((x) => x.file.includes('node_modules'))).toBe(false);
    const b = buildIndex(c, store); expect(b.reused).toBe(2); expect(b.reparsed).toBe(0);
    fs.appendFileSync(path.join(dir, 'sops/loto.md'), '\n## Release\nRemove locks only after the job is signed off by the supervisor.\n');
    const d = buildIndex(c, store); expect(d.reparsed).toBe(1); expect(d.reused).toBe(1);
  });
  it('search + extractive ask return cited, correctly numbered sources', async () => {
    const lib = openLibrary(cfg(), { HOME: dir } as NodeJS.ProcessEnv);
    const hits = lib.search('how do I isolate energy before servicing the press'); expect(hits[0]!.rel).toBe('loto.md');
    const r = await lib.ask('where do employees gather when the alarm sounds'); expect(r.answer.mode).toBe('extractive');
    expect(r.answer.text).toContain('assembly point B'); expect(r.answer.text).toMatch(/\[1\]/); expect(r.answer.sources[0]!.rel).toBe('fire-drill.md');
  });
  it('no match → an honest empty answer, never an invented one', async () => {
    const lib = openLibrary(cfg(), { HOME: dir } as NodeJS.ProcessEnv); const r = await lib.ask('quarterly revenue forecast for europe');
    expect(r.hits).toEqual([]); expect(r.answer.sources).toEqual([]);
  });
});

describe('answer providers', () => {
  const hits = () => openLibrary(cfg(), { HOME: dir } as NodeJS.ProcessEnv).search('assembly point alarm');
  it('openai-compatible: sends only the numbered passages and returns the model text', async () => {
    let body: any; const f = (async (_u: any, init: any) => { body = JSON.parse(init.body); return new Response(JSON.stringify({ choices: [{ message: { content: 'Gather at point B [1].' } }] }), { status: 200 }); }) as unknown as typeof fetch;
    const a = await answer('where to gather', hits(), { provider: 'openai-compatible', baseUrl: 'http://x/v1', model: 'm' }, {} as NodeJS.ProcessEnv, f);
    expect(a.mode).toBe('model'); expect(a.text).toContain('[1]'); expect(body.messages[1].content).toContain('assembly point B'); expect(body.messages[0].content).toMatch(/ONLY the numbered passages/);
  });
  it('provider failure falls back to the extractive answer with a note', async () => {
    const f = (async () => { throw new Error('connect ECONNREFUSED'); }) as unknown as typeof fetch;
    const a = await answer('where to gather', hits(), { provider: 'openai-compatible', baseUrl: 'http://x/v1', model: 'm' }, {} as NodeJS.ProcessEnv, f);
    expect(a.mode).toBe('extractive'); expect(a.note).toContain('unreachable'); expect(a.text).toBe(extractiveAnswer('where to gather', hits()).text);
  });
});

describe('eval', () => {
  it('reports hit@k, hit@1 and negatives that fire', () => {
    const lib = openLibrary(cfg(), { HOME: dir } as NodeJS.ProcessEnv);
    const cases = parseCases('where do employees gather when the alarm sounds\tfire-drill.md\nhow do I lock out the press\tloto.md\nstock price of nothing in particular zzz\t-\n');
    const r = evaluate(cases, (q) => lib.search(q), 3);
    expect(r.positives).toBe(2); expect(r.hitAtK).toBe(2); expect(r.negFire).toBe(0);
  });
});

describe('semantic floor', () => {
  it('a fake sgrep returning only weak neighbours adds nothing; a strong one is fused', () => {
    const bin = path.join(dir, 'sgrep'); const fire = path.join(dir, 'sops/fire-drill.md');
    const mk = (score: number) => `#!/bin/sh\nprintf '%s' '[{"path":"${fire}","start":3,"end":6,"content":"x","scores":{"semantic":${score}}}]'\n`;
    const c = { ...cfg().corpora[0]!, semantic: true }; const lib = (sc: number) => { fs.writeFileSync(bin, mk(sc)); fs.chmodSync(bin, 0o755); return openLibrary({ ...cfg(), corpora: [c] }, { HOME: dir, SGREP: bin } as NodeJS.ProcessEnv); };
    expect(lib(0.2).search('zzz qqq nothing relevant here at all')).toEqual([]);
    const strong = lib(0.5).search('zzz qqq nothing relevant here at all'); expect(strong[0]!.via).toEqual(['semantic']); expect(strong[0]!.rel).toBe('fire-drill.md');
  });
});

describe('extractive answer uses only comparable passages', () => {
  it('a weak third hit (score < 50% of the best) is not quoted in the answer, but stays in the sources list', () => {
    const mk = (n: number, score: number, text: string) => ({ n, corpus: 'c', file: `/x/${n}.md`, rel: `${n}.md`, heading: 'H', start: 1, end: 3, text, score, via: ['bm25' as const] });
    const hits = [mk(1, 0.03, 'Dross builds up on aluminium edges when the assist gas pressure is too low.'), mk(2, 0.028, 'Raise the assist gas pressure to reduce dross on thick walls.'), mk(3, 0.01, 'Clear communication with suppliers eliminates ambiguity about tolerances.')];
    const a = extractiveAnswer('how do I reduce dross', hits);
    expect(a.text).toContain('[1]'); expect(a.text).toContain('[2]'); expect(a.text).not.toContain('[3]'); expect(a.sources.length).toBe(3);
  });
});

describe('per-corpus coverage floor', () => {
  it('a lower minMass lets a question with one out-of-corpus word still match; the default keeps the strict floor', () => {
    const chunks = chunkText('/a.md', '# Bend maintenance\n\nCNC tube bender maintenance keeps the part quality high and tolerances stable over a production run.\n');
    const q = 'when does the bender beat manual tube maintenance';
    const strict = new Bm25(chunks, 1.2, 0.75, 0.9).search(q, 3); const loose = new Bm25(chunks, 1.2, 0.75, 0.2).search(q, 3);
    expect(strict.length).toBe(0); expect(loose.length).toBe(1);
  });
});

describe('identifier splitting + one slot per file (knowledge-loop 12-06)', () => {
  it('tokenize keeps the whole identifier and also its words (snake and camel)', () => {
    const t = tokenize('CORTEX_COMPACTION_HANDOFF_QA_MAX_QUESTIONS and getUserName');
    expect(t).toContain('cortex_compaction_handoff_qa_max_questions');
    expect(t).toEqual(expect.arrayContaining(['compaction', 'handoff', 'questions', 'max', 'get', 'user', 'name']));
    expect(tokenize('plain words only')).toEqual(['plain', 'words', 'only']);
  });
  it('a concept query finds the sub-lever whose NAME holds the words (no word of the query is in the name as a whole token)', () => {
    const chunks = [
      { id: 'a#0', file: '/a/CORTEX_QA_MAX_QUESTIONS.md', heading: 'CORTEX_QA_MAX_QUESTIONS', start: 1, end: 3, text: 'Default 6.' },
      { id: 'b#0', file: '/b/CORTEX_QA.md', heading: 'CORTEX_QA', start: 1, end: 3, text: 'Controls the handoff summary round.' },
    ];
    const top = new Bm25(chunks, 1.2, 0.75, 0).search('max questions asked', 2);
    expect(top[0]!.chunk.file).toContain('CORTEX_QA_MAX_QUESTIONS');
  });
  it('library.search can collapse to one hit per file so top-k are k distinct files', () => {
    const lib = openLibrary(cfg(), process.env);
    const q = 'assembly point';
    const many = lib.search(q, { k: 6 });
    expect(many.length).toBeGreaterThan(new Set(many.map((h) => h.file)).size);   // two sections of the same file both match
    const one = lib.search(q, { k: 6, perFile: 1 });
    expect(new Set(one.map((h) => h.file)).size).toBe(one.length);
    expect(one[0]!.file).toBe(many[0]!.file);
  });
});

describe('rank stability (knowledge-loop 12-06: the fused ranking changed with k, so a bigger k could lower hit@1)', () => {
  it('the top results for k=2 are exactly the first two of k=8', () => {
    const lib = openLibrary(cfg(), process.env);
    for (const q of ['assembly point', 'lock tag energy', 'alarm exit employee']) {
      const small = lib.search(q, { k: 2 }).map((h) => h.file + ':' + h.start); const big = lib.search(q, { k: 8 }).map((h) => h.file + ':' + h.start);
      expect(big.slice(0, small.length)).toEqual(small);
    }
  });
});

describe('weighted fusion (knowledge-loop 12-06)', () => {
  it('LIBRARIAN_LEX_W scales the lexical leg: high = exact words win, low = the semantic neighbour wins', () => {
    const bin = path.join(dir, 'sgrep'); const loto = path.join(dir, 'sops/loto.md');
    fs.writeFileSync(bin, `#!/bin/sh\nprintf '%s' '[{"path":"${loto}","start":3,"end":6,"content":"x","scores":{"semantic":0.6}}]'\n`); fs.chmodSync(bin, 0o755);
    const c = { ...cfg().corpora[0]!, semantic: true };
    const top = (w: string) => openLibrary({ ...cfg(), corpora: [c] }, { HOME: dir, SGREP: bin, LIBRARIAN_LEX_W: w } as NodeJS.ProcessEnv).search('assembly point')[0]!.rel;
    expect(top('3')).toBe('fire-drill.md'); expect(top('0.2')).toBe('loto.md'); expect(top('2')).toBe('fire-drill.md');
  });
});

describe('semantic-only evidence bar (knowledge-loop 12-06)', () => {
  it('a neighbour with no lexical support needs a stronger score (default 0.50) than one the words also support', () => {
    const bin = path.join(dir, 'sgrep'); const fire = path.join(dir, 'sops/fire-drill.md');
    const mk = (score: number) => `#!/bin/sh\nprintf '%s' '[{"path":"${fire}","start":3,"end":6,"content":"x","scores":{"semantic":${score}}}]'\n`;
    const c = { ...cfg().corpora[0]!, semantic: true }; const lib = (sc: number) => { fs.writeFileSync(bin, mk(sc)); fs.chmodSync(bin, 0o755); return openLibrary({ ...cfg(), corpora: [c] }, { HOME: dir, SGREP: bin } as NodeJS.ProcessEnv); };
    expect(lib(0.35).search('zzz qqq nothing relevant here at all')).toEqual([]);      // semantic-only, above the 0.30 floor but below 0.50
    expect(lib(0.45).search('zzz qqq nothing relevant here at all')).toEqual([]);
    expect(lib(0.55).search('zzz qqq nothing relevant here at all')[0]!.via).toEqual(['semantic']);
    expect(lib(0.35).search('assembly point')[0]!.via).toEqual(expect.arrayContaining(['bm25', 'semantic']));   // words agree: the weaker bar applies
  });
});

describe('two-term queries obey the rarity-mass floor (knowledge-loop 12-06)', () => {
  it('a two-word question whose only shared word is common is not an answer; a real two-word query still is', () => {
    const chunks = ['alpha beta gamma delta form', 'epsilon zeta eta theta form', 'iota kappa form lambda mu', 'assembly point is north car park'].map((t, i) => ({ id: 'c#' + i, file: '/c/' + i + '.md', heading: 'h' + i, start: 1, end: 2, text: t }));
    const b = new Bm25(chunks, 1.2, 0.75, 0.5);
    expect(b.search('volcanoes form', 5)).toEqual([]);
    expect(b.search('assembly point', 5)[0]!.chunk.file).toBe('/c/3.md');
  });
});

describe('opt-in light stemming per corpus (knowledge-loop 12-06)', () => {
  it('stem=true folds plural/-ing/-ed on plain words; identifiers and numbers stay exact; default is off', () => {
    expect(tokenize('configures timeouts', true)).toEqual(expect.arrayContaining(['configure', 'timeout']));
    expect(tokenize('CORTEX_TIMEOUT_MS gpt4', true)).toEqual(expect.arrayContaining(['cortex_timeout_ms', 'gpt4']));
    expect(tokenize('timeouts')).toEqual(['timeouts']);
  });
  it('a corpus with stem on reaches model_versions from "version"; off does not', () => {
    const chunks = [{ id: 'a#0', file: '/model_versions.md', heading: 'model_versions', start: 1, end: 2, text: 'Registry of model versions with an active flag.' }];
    expect(new Bm25(chunks, 1.2, 0.75, 0, true).search('activate a version flag', 2).length).toBe(1);
    expect(new Bm25(chunks, 1.2, 0.75, 0, false).search('activate a version flag', 2).length).toBe(0);
  });
});

describe('index + BM25 are cached across queries (knowledge-loop 12-07: 9 s per query on an 8 MB corpus — the index was re-read, re-written and re-built every call)', () => {
  it('unchanged corpus: one disk read/write at most, one BM25 build, however many queries', () => {
    resetCaches(); const lib = openLibrary(cfg(), process.env);
    for (const q of ['assembly point', 'lock tag energy', 'alarm exit employee', 'warden counts']) lib.search(q);
    expect(perf.indexWrites).toBeLessThanOrEqual(1); expect(perf.indexReads).toBeLessThanOrEqual(1); expect(perf.bm25Builds).toBe(1);
  });
  it('an edited file is picked up on the next query (cache is keyed by file mtime/size)', () => {
    resetCaches(); const lib = openLibrary(cfg(), process.env);
    expect(lib.search('zebra crossing').length).toBe(0);
    const f = path.join(dir, 'sops/loto.md'); const later = new Date(Date.now() + 5000);
    fs.writeFileSync(f, LOTO + '\n## Crossing\nThe zebra crossing by the loading bay must stay clear of pallets at all times.\n'); fs.utimesSync(f, later, later);
    expect(lib.search('zebra crossing')[0]!.rel).toBe('loto.md');
  });
  it('a corpus whose files did not change is not rewritten to disk by a second process-level call', () => {
    resetCaches(); buildIndex(cfg().corpora[0]!, cfg().storeDir); const w = perf.indexWrites; buildIndex(cfg().corpora[0]!, cfg().storeDir);
    expect(perf.indexWrites).toBe(w);
  });
});

describe('per-corpus weights (knowledge-loop 12-07: the plain librarian lost to the recall hook on situational queries because history files flooded the results)', () => {
  const mk = (weights?: Array<{ match: string; w: number }>, demoteHeader?: { pattern: string; w: number }) => {
    w(path.join(dir, 'mem/session-resume-2026-01-01.md'), '---\nname: x\n---\n# Resume\nThe signed in loop needs the admin session for the checks to run on the alarm panel.\n');
    w(path.join(dir, 'mem/feedback-signed-in.md'), '---\nname: y\n---\n# Signed in\nThe signed in loop is doable by the agent: the admin session is stored for the alarm panel checks.\n');
    w(path.join(dir, 'mem/old-note.md'), '---\ndescription: HISTORY ONLY (rolled)\n---\n# Old\nThe signed in loop needs the admin session for the alarm panel checks, retired text.\n');
    return openLibrary({ corpora: [{ id: 'mem', paths: [path.join(dir, 'mem')], semantic: false, ...(weights ? { weights } : {}), ...(demoteHeader ? { demoteHeader } : {}) }], storeDir: path.join(dir, 'store2') }, process.env);
  };
  it('weights multiply the fused score by a basename regex; the order changes accordingly', () => {
    resetCaches(); const plain = mk().search('signed in loop admin session alarm panel checks', { k: 3 }).map((h) => h.rel);
    resetCaches(); const weighted = mk([{ match: '^session-resume-', w: 0.5 }, { match: '^feedback-', w: 1.2 }]).search('signed in loop admin session alarm panel checks', { k: 3 }).map((h) => h.rel);
    expect(weighted[0]).toBe('feedback-signed-in.md'); expect(weighted.indexOf('session-resume-2026-01-01.md')).toBeGreaterThan(weighted.indexOf('feedback-signed-in.md'));
    expect(plain.length).toBe(3);
  });
  it('demoteHeader: a file whose first 1500 chars match the pattern is demoted (retired checkpoints)', () => {
    resetCaches(); const hits = mk(undefined, { pattern: 'HISTORY ONLY|SUPERSEDED', w: 0.45 }).search('signed in loop admin session alarm panel checks', { k: 3 }).map((h) => h.rel);
    expect(hits.indexOf('old-note.md')).toBe(hits.length - 1);
  });
});

describe('per-corpus lexical weight (the best fusion differs: lever reference wants 2, situational memory wants 1)', () => {
  it('corpus.lexWeight overrides the default, and the env still overrides nothing when the corpus sets it', () => {
    const bin = path.join(dir, 'sgrep'); const loto = path.join(dir, 'sops/loto.md');
    fs.writeFileSync(bin, `#!/bin/sh\nprintf '%s' '[{"path":"${loto}","start":3,"end":6,"content":"x","scores":{"semantic":0.6}}]'\n`); fs.chmodSync(bin, 0o755);
    const top = (lw: number) => { resetCaches(); return openLibrary({ corpora: [{ ...cfg().corpora[0]!, semantic: true, lexWeight: lw }], storeDir: cfg().storeDir }, { HOME: dir, SGREP: bin } as NodeJS.ProcessEnv).search('assembly point')[0]!.rel; };
    expect(top(3)).toBe('fire-drill.md'); expect(top(0.2)).toBe('loto.md');
  });
});
