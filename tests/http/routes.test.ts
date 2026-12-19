// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `nexus-librarian serve`: the routes (every happy path), the keys (401 is one answer whatever is wrong with the key), the allow-list (a library a key may not read does not exist for it), the open tokens, the search page, and what never leaves the server.
// The server runs on 127.0.0.1, on an ephemeral port, over the synthetic libraries of the facade tests, with keys REQUIRED; it is closed by afterAll.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { createLibrarian } from '../../src/api.js';
import { KeyStore, revokeKey, listKeys } from '../../src/http/keys.js';
import { PAGE_CSP, PAGE_SCRIPT } from '../../src/http/page.js';
import { VERSION } from '../../src/version.js';
import { Q, raw, serve, type Served } from './fixture.js';

let s: Served; let all: string; let salesKey: string; let engKey: string;
beforeAll(async () => {
  s = await serve({ world: { docx: true } });
  await createLibrarian({ config: s.world.cfg, env: s.world.env }).refresh('policies');   // the Word library is extracted before anything searches it
  all = s.key(['engineering', 'sales', 'support', 'policies'], { label: 'all' }); salesKey = s.key(['sales']); engKey = s.key(['engineering', 'support']);
});
afterAll(async () => { await s.stop(); });

const noPath = (text: string): void => { expect(text).not.toContain(s.world.tmp); expect(text).not.toMatch(/\/home\/|\/Users\/|\/tmp\/|\\\\/); };

describe('GET /health and GET /: no key', () => {
  it('/health: only that it runs, the version and the contract version: no count, no level, no model endpoint, no library name, no path', async () => {
    const r = await s.call('GET', '/health'); expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, version: VERSION, contractVersion: 1 }); expect(Object.keys(r.json).sort()).toEqual(['contractVersion', 'ok', 'version']);
    for (const w of ['engineering', 'sales', 'support', 'policies', 'handbook', 'level', 'atLevel', 'answers', 'model', 'extractive']) expect(r.text).not.toContain(w); noPath(r.text);
  });
  it('/health says the same on a server with a model endpoint and a sensitive library (nothing of the install is visible to a stranger)', async () => {
    const m = await serve({ config: (c) => ({ ...c, answer: { provider: 'openai-compatible', baseUrl: 'http://203.0.113.9/v1', model: 'chat-small' }, corpora: c.corpora.map((x) => (x.id === 'sales' ? { ...x, sensitive: true } : x)) }) });
    try { const r = await m.call('GET', '/health'); expect(r.json).toEqual({ ok: true, version: VERSION, contractVersion: 1 }); expect(r.text).not.toMatch(/203\.0\.113|chat-small|modelOutsidePrivate|sensitive/); }
    finally { await m.stop(); }
  });
  it('GET /v1/status: the level summary, behind a key and limited to the libraries of that key', async () => {
    expect((await s.call('GET', '/v1/status')).status).toBe(401);
    const one = await s.call('GET', '/v1/status', { key: salesKey }); expect(one.status).toBe(200); expect(one.json).toEqual({ level: { level: 1, atLevel: { '1': 1, '2': 0 }, answers: { extractive: 1, model: 0, modelOutsidePrivate: 0 } } });
    const every = await s.call('GET', '/v1/status', { key: all }); expect(every.json.level).toMatchObject({ level: 1, atLevel: { '1': 4, '2': 0 }, answers: { extractive: 4, model: 0, modelOutsidePrivate: 0 } });
    for (const r of [one, every]) { for (const w of ['sales', 'engineering', 'handbook']) expect(r.text).not.toContain(w); noPath(r.text); }
    expect((await s.call('POST', '/v1/status', { key: all, body: {} })).status).toBe(405);
  });
  it('/v1/status with a model endpoint: a key sees the answer counts of ITS libraries only (a sensitive library of another key does not show)', async () => {
    const m = await serve({ config: (c) => ({ ...c, answer: { provider: 'openai-compatible', baseUrl: 'http://203.0.113.9/v1', model: 'chat-small' }, corpora: c.corpora.map((x) => (x.id === 'sales' ? { ...x, sensitive: true } : x)) }) });
    try {
      const eng = m.key(['engineering']); const r = await m.call('GET', '/v1/status', { key: eng }); expect(r.json.level.atLevel).toEqual({ '1': 1, '2': 0 }); expect(r.json.level.answers.extractive).toBe(0);   // (the engineering library alone: no sensitive library in sight)
      const both = m.key(['engineering', 'sales']); expect((await m.call('GET', '/v1/status', { key: both })).json.level.atLevel).toEqual({ '1': 2, '2': 0 });
    } finally { await m.stop(); }
  });
  it('/ serves the search page without a key; /v1 routes do not', async () => {
    expect((await s.call('GET', '/')).status).toBe(200);
    for (const [m, p] of [['GET', '/v1/libraries'], ['GET', '/v1/corpora'], ['POST', '/v1/search'], ['GET', '/v1/answer'], ['GET', '/v1/open?hit=ot_x']] as const) expect((await s.call(m, p)).status, `${m} ${p}`).toBe(401);
  });
});

describe('GET /v1/libraries', () => {
  it('lists the key\'s libraries with id, title, files, passages, level and answer mode; no path, no root', async () => {
    await s.call('POST', '/v1/search', { key: all, body: { query: Q.sales } });   // (a library is indexed on its first search)
    for (const q of [Q.eng, Q.support, Q.policy]) await s.call('POST', '/v1/search', { key: all, body: { query: q } });
    const r = await s.call('GET', '/v1/libraries', { key: all }); expect(r.status).toBe(200);
    expect(r.json.libraries.map((l: { id: string }) => l.id)).toEqual(['engineering', 'sales', 'support', 'policies']); expect(r.json.default).toBe('engineering'); expect(r.json.corpora).toEqual(['engineering', 'sales', 'support', 'policies']);
    for (const l of r.json.libraries) { expect(Object.keys(l).sort()).toEqual(['answer', 'files', 'id', 'lastIndexed', 'level', 'passages', 'title']); expect(l.files).toBeGreaterThan(0); expect(l.passages).toBeGreaterThan(0); expect(l).toMatchObject({ level: 1, answer: 'extractive' }); }
    noPath(r.text); expect((await s.call('GET', '/v1/corpora', { key: all })).json).toEqual(r.json);   // the hosted name for the same route
  });
});

describe('POST|GET /v1/search', () => {
  it('POST: hits with cite, score, location and an open token; the question is echoed; nothing names a path on the server', async () => {
    const r = await s.call('POST', '/v1/search', { key: all, body: { query: Q.sales, k: 3 } }); expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ query: Q.sales, library: null, corpus: null, corpora: ['engineering', 'sales', 'support', 'policies'] }); expect(r.json.searched).toContain('sales'); expect(typeof r.json.took).toBe('number');
    const h = r.json.hits[0]; expect(h).toMatchObject({ n: 1, library: 'sales', rel: 'pricing.md', docKey: 'pricing.md', heading: 'Pricing rules › Discount approval' });
    expect(typeof h.score).toBe('number'); expect(h.cite).toBe('pricing.md › Pricing rules › Discount approval'); expect(h.text).toContain('regional director'); expect(h.open.token).toMatch(/^ot_[A-Za-z0-9_-]{24}$/); expect(h.open.hint).toBe('Open pricing.md and find the heading "Discount approval" (lines 1-4).'.replace('(lines 1-4)', `(lines ${h.start}-${h.end})`));
    expect(h).not.toHaveProperty('file'); expect(h).not.toHaveProperty('loc'); expect(r.json.hits.length).toBeLessThanOrEqual(3); noPath(r.text);
  });
  it('GET with the hosted names (q, corpus, k, answer=1, lexical=1) answers the same way', async () => {
    const r = await s.call('GET', `/v1/search?q=${encodeURIComponent(Q.eng)}&corpus=engineering&k=2&lexical=1&answer=1`, { key: all }); expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ library: 'engineering', corpus: 'engineering', searched: ['engineering'] }); expect(r.json.hits[0].rel).toBe('deploy.md'); expect(r.json.answer).toMatchObject({ mode: 'extractive' }); expect(r.json.answer.text).toContain('[1]');
  });
  it('library, dedupe, perDocument and shape=hosted: one library, the folded passages, and the hosted service\'s result fields beside the hits', async () => {
    const r = await s.call('POST', '/v1/search', { key: all, body: { query: Q.eng, library: 'engineering', dedupe: 'document', perDocument: 1, shape: 'hosted' } }); expect(r.status).toBe(200);
    expect(r.json.searched).toEqual(['engineering']); const docs = r.json.hits.map((h: { rel: string }) => h.rel); expect(new Set(docs).size).toBe(docs.length);
    expect(r.json.results[0]).toMatchObject({ chunkId: expect.stringMatching(/^engineering:deploy\.md:\d+-\d+$/), documentId: 'engineering:deploy.md', title: 'deploy', kind: 'md', drivePath: 'deploy.md', cite: r.json.hits[0].cite }); expect(r.json.results[0].passage).toBe(r.json.hits[0].text); expect(typeof r.json.results[0].score).toBe('number');
  });
  it('a Word passage carries its place in the original (page / heading trail) but not the path of the file', async () => {
    const r = await s.call('POST', '/v1/search', { key: all, body: { query: Q.policy, library: 'policies' } }); expect(r.status).toBe(200);
    const h = r.json.hits[0]; expect(h.cite).toBe('Quality Policy.docx › Calibration › Gauges'); expect(h.loc).toMatchObject({ headingPath: ['Calibration', 'Gauges'] }); expect(h.loc).not.toHaveProperty('src'); expect(h.open.hint).toBe('Open Quality Policy.docx and find the heading "Gauges".'); expect(h.open).not.toHaveProperty('path'); noPath(r.text);
  });
  it('a question that matches nothing is 200 with no hits', async () => {
    const r = await s.call('POST', '/v1/search', { key: all, body: { query: 'recipe for sourdough bread with rye flour' } }); expect(r.status).toBe(200); expect(r.json.hits).toEqual([]);
  });
});

describe('POST|GET /v1/answer', () => {
  it('a cited extractive answer with its numbered sources (no model is configured)', async () => {
    const r = await s.call('POST', '/v1/answer', { key: all, body: { question: Q.sales, library: 'sales' } }); expect(r.status).toBe(200);
    expect(r.json.answer.mode).toBe('extractive'); expect(r.json.answer.text).toMatch(/regional director.*\[1\]/s); expect(r.json.answer.sources[0]).toMatchObject({ n: 1, rel: 'pricing.md', cite: 'pricing.md › Pricing rules › Discount approval' }); expect(r.json.answer.sources[0].open.token).toBe(r.json.hits[0].open.token);
    expect(r.json.answer).not.toHaveProperty('model'); noPath(r.text);
    const g = await s.call('GET', `/v1/answer?question=${encodeURIComponent(Q.sales)}&library=sales`, { key: all }); expect(g.json.answer.text).toBe(r.json.answer.text);
  });
  it('mode must be auto or extractive', async () => {
    expect((await s.call('POST', '/v1/answer', { key: all, body: { question: Q.sales, mode: 'model' } })).status).toBe(400);
    expect((await s.call('POST', '/v1/answer', { key: all, body: { question: Q.sales, mode: 'auto' } })).status).toBe(200);
  });
});

describe('GET /v1/open', () => {
  it('a token issued with a hit returns the passage and where it is, for the key it was issued to', async () => {
    const h = (await s.call('POST', '/v1/search', { key: all, body: { query: Q.sales, library: 'sales' } })).json.hits[0];
    const r = await s.call('GET', `/v1/open?hit=${encodeURIComponent(h.open.token)}`, { key: all }); expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ library: 'sales', rel: 'pricing.md', cite: h.cite, heading: h.heading, start: h.start, end: h.end, hint: h.open.hint, text: h.text }); noPath(r.text);
    expect((await s.call('GET', `/v1/open?hit=${encodeURIComponent(h.open.token)}`, { key: all })).status).toBe(200);   // (it can be read again while it lives)
  });
  it('a Word passage opens with its heading trail', async () => {
    const h = (await s.call('POST', '/v1/search', { key: all, body: { query: Q.policy, library: 'policies' } })).json.hits[0];
    const r = await s.call('GET', `/v1/open?hit=${h.open.token}`, { key: all }); expect(r.json).toMatchObject({ library: 'policies', rel: 'Quality Policy.docx', headingPath: ['Calibration', 'Gauges'] }); noPath(r.text);
  });
  it('an unknown, malformed or empty token is 404 with one body', async () => {
    const bodies = new Set<string>();
    for (const t of ['', 'ot_' + 'A'.repeat(24), 'ot_short', '../../etc/passwd', '/etc/passwd', 'C:\\x', 'ot_' + 'A'.repeat(25), encodeURIComponent('ot_%00')]) { const r = await s.call('GET', `/v1/open?hit=${t}`, { key: all }); expect(r.status, t).toBe(404); bodies.add(r.text); }
    expect(bodies.size).toBe(1); expect((await s.call('GET', '/v1/open', { key: all })).text).toBe([...bodies][0]);
  });
});

describe('the key: one 401 whatever is wrong with it', () => {
  const rawKey = (): { id: string; secret: string } => ({ id: crypto.randomBytes(5).toString('hex'), secret: crypto.randomBytes(32).toString('base64url') });
  it('no header, another scheme, a malformed key, an unknown id, a wrong secret for a real id: the same status, body and headers', async () => {
    const real = listKeys(s.keysFile)[0]!.id; const u = rawKey(); const out: Array<{ status: number; text: string; www: string | null; len: string | null }> = [];
    const heads: Array<Record<string, string> | undefined> = [undefined, { authorization: 'Basic dXNlcjpwYXNz' }, { authorization: 'Bearer' }, { authorization: 'Bearer not-a-key' }, { authorization: `Bearer nlk_${u.id}_${u.secret}` }, { authorization: `Bearer nlk_${real}_${u.secret}` }, { authorization: `Bearer nlk_${real}_${u.secret}x` }, { authorization: 'Bearer ' + 'x'.repeat(5000) }];
    for (const h of heads) { const r = await s.call('GET', '/v1/libraries', { ...(h ? { headers: h } : {}) }); out.push({ status: r.status, text: r.text, www: r.headers.get('www-authenticate'), len: r.headers.get('content-length') }); }
    expect(out.every((o) => o.status === 401)).toBe(true); expect(new Set(out.map((o) => o.text)).size).toBe(1); expect(new Set(out.map((o) => o.www)).size).toBe(1); expect(out[0]!.www).toBe('Bearer realm="librarian"'); expect(JSON.parse(out[0]!.text)).toEqual({ error: 'unauthorized', message: 'A valid API key is required (Authorization: Bearer <key>).' });
  });
  it('a revoked key and an expired key get that same 401', async () => {
    const good = (await s.call('GET', '/v1/libraries', { key: all })); expect(good.status).toBe(200);
    const k1 = s.key(['sales']); const id1 = k1.split('_')[1]!; expect((await s.call('GET', '/v1/libraries', { key: k1 })).status).toBe(200); expect(revokeKey(s.keysFile, id1)).toBe(true);
    const k2 = s.key(['sales'], { expiresDays: 1 }); const id2 = k2.split('_')[1]!; expect((await s.call('GET', '/v1/libraries', { key: k2 })).status).toBe(200);
    const file = JSON.parse(fs.readFileSync(s.keysFile, 'utf8')) as { keys: Array<{ id: string; expires: string | null }> }; file.keys.find((k) => k.id === id2)!.expires = new Date(Date.now() - 1000).toISOString(); fs.writeFileSync(s.keysFile, JSON.stringify(file), { mode: 0o600 });
    const none = await s.call('GET', '/v1/libraries'); for (const k of [k1, k2]) { const r = await s.call('GET', '/v1/libraries', { key: k }); expect(r.status).toBe(401); expect(r.text).toBe(none.text); }
    expect((await s.call('GET', '/v1/libraries', { key: all })).status).toBe(200);   // (the other keys still work: the file was read again, nothing else changed)
    expect(listKeys(s.keysFile).find((k) => k.id === id1)!.status).toBe('revoked'); expect(listKeys(s.keysFile).find((k) => k.id === id2)!.status).toBe('expired');
  });
  it('every way of failing takes the same steps: one hash and one constant-time compare', () => {
    const store = new KeyStore(s.keysFile); const real = s.key(['sales']); const [, id] = real.split('_');
    const eq = vi.spyOn(crypto, 'timingSafeEqual'); const hash = vi.spyOn(crypto, 'createHash');
    try {
      const cases: Array<string | undefined> = [undefined, '', 'garbage', `nlk_${'0'.repeat(10)}_${'A'.repeat(43)}`, `nlk_${id}_${'A'.repeat(43)}`, real];
      for (const c of cases) { eq.mockClear(); hash.mockClear(); const r = store.check(c); expect(r === null, String(c).slice(0, 12)).toBe(c !== real); expect(eq).toHaveBeenCalledTimes(1); expect(hash).toHaveBeenCalledTimes(1); }
    } finally { eq.mockRestore(); hash.mockRestore(); }
  });
  it('the key is accepted only in the Authorization header, never in the address', async () => {
    expect((await s.call('GET', `/v1/libraries?key=${all}`)).status).toBe(401); expect((await s.call('GET', `/v1/libraries?authorization=Bearer%20${all}`)).status).toBe(401);
  });
});

describe('the allow-list: a library the key may not read does not exist for it', () => {
  it('a key for sales lists, searches and answers only sales; the others are not in any field', async () => {
    const l = await s.call('GET', '/v1/libraries', { key: salesKey }); expect(l.json.libraries.map((x: { id: string }) => x.id)).toEqual(['sales']); expect(l.json.corpora).toEqual(['sales']);
    const r = await s.call('POST', '/v1/search', { key: salesKey, body: { query: Q.eng } }); expect(r.status).toBe(200); expect(r.json.searched).toEqual(['sales']); expect(r.json.corpora).toEqual(['sales']); for (const h of r.json.hits) expect(h.library).toBe('sales');
    const a = await s.call('POST', '/v1/answer', { key: salesKey, body: { question: Q.eng } }); expect(a.json.searched).toEqual(['sales']);
    for (const text of [l.text, r.text, a.text]) for (const w of ['engineering', 'support', 'policies', 'quarterly', 'duty manager']) expect(text, w).not.toContain(w);
  });
  it('naming a library the key may not read is the same 404 as naming one that does not exist (search, answer, GET and POST)', async () => {
    const norm = (t: string, id: string): string => t.split(id).join('<id>');
    for (const [route, body] of [['/v1/search', { query: Q.eng }], ['/v1/answer', { question: Q.eng }]] as const) {
      const exists = await s.call('POST', route, { key: salesKey, body: { ...body, library: 'engineering' } }); const nope = await s.call('POST', route, { key: salesKey, body: { ...body, library: 'finance' } });
      expect(exists.status, route).toBe(404); expect(nope.status, route).toBe(404); expect(norm(exists.text, 'engineering')).toBe(norm(nope.text, 'finance')); expect(exists.json.error).toBe('unknown_library'); expect(exists.json.message).toBe('No library "engineering". Known: sales.');
    }
    const g1 = await s.call('GET', `/v1/search?q=${encodeURIComponent(Q.eng)}&corpus=engineering`, { key: salesKey }); const g2 = await s.call('GET', `/v1/search?q=${encodeURIComponent(Q.eng)}&corpus=finance`, { key: salesKey }); expect(g1.status).toBe(404); expect(g1.text.split('engineering').join('<id>')).toBe(g2.text.split('finance').join('<id>'));
  });
  it('the allow-list is the facade\'s: a request for several libraries gets exactly the key\'s ones', async () => {
    const r = await s.call('POST', '/v1/search', { key: engKey, body: { query: Q.support } }); expect(r.json.searched).toEqual(['engineering', 'support']); for (const h of r.json.hits) expect(['engineering', 'support']).toContain(h.library);
    const sales = await s.call('POST', '/v1/search', { key: engKey, body: { query: Q.sales, library: 'sales' } }); expect(sales.status).toBe(404);
  });
  it('an open token cannot be used by another key, for another library, forged, or after its key is gone', async () => {
    const eng = (await s.call('POST', '/v1/search', { key: engKey, body: { query: Q.eng, library: 'engineering' } })).json.hits[0]; const tok = eng.open.token as string;
    expect((await s.call('GET', `/v1/open?hit=${tok}`, { key: engKey })).status).toBe(200);
    const nope = await s.call('GET', '/v1/open?hit=ot_' + 'A'.repeat(24), { key: salesKey });
    for (const k of [salesKey, all]) { const r = await s.call('GET', `/v1/open?hit=${tok}`, { key: k }); expect(r.status).toBe(404); expect(r.text).toBe(nope.text); }   // (another key: even one that may read the library, and one that may not)
    const swapped = tok.slice(0, -1) + (tok.endsWith('A') ? 'B' : 'A'); expect((await s.call('GET', `/v1/open?hit=${swapped}`, { key: engKey })).text).toBe(nope.text);
    const own = (await s.call('POST', '/v1/search', { key: salesKey, body: { query: Q.sales } })).json.hits[0].open.token as string; expect((await s.call('GET', `/v1/open?hit=${own}`, { key: engKey })).status).toBe(404);   // (a sales token in an engineering key's hands)
    const k = s.key(['engineering']); const t2 = (await s.call('POST', '/v1/search', { key: k, body: { query: Q.eng } })).json.hits[0].open.token as string; revokeKey(s.keysFile, k.split('_')[1]!);
    expect((await s.call('GET', `/v1/open?hit=${t2}`, { key: k })).status).toBe(401);
  });
  it('a token expires', async () => {
    let t = 1_000_000; const s2 = await serve({ server: { now: () => t } }); try {
      const key = s2.key(['sales']); const h = (await s2.call('POST', '/v1/search', { key, body: { query: Q.sales } })).json.hits[0];
      expect((await s2.call('GET', `/v1/open?hit=${h.open.token}`, { key })).status).toBe(200); t += 15 * 60_000 + 1; expect((await s2.call('GET', `/v1/open?hit=${h.open.token}`, { key })).status).toBe(404);
    } finally { await s2.stop(); }
  });
});

describe('the search page', () => {
  it('is one self-contained document: no external reference, one inline style and one inline script, each allowed by its hash', async () => {
    const r = await s.call('GET', '/'); expect(r.status).toBe(200); expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(r.text).not.toMatch(/https?:\/\//i); expect(r.text).not.toMatch(/\bsrc\s*=|\bhref\s*=|@import|url\(|<link|<iframe|<img|<object|<embed/i);
    const scripts = [...r.text.matchAll(/<script>([\s\S]*?)<\/script>/g)]; const styles = [...r.text.matchAll(/<style>([\s\S]*?)<\/style>/g)]; expect(scripts).toHaveLength(1); expect(styles).toHaveLength(1); expect((r.text.match(/<script/g) ?? []).length).toBe(1);
    const csp = r.headers.get('content-security-policy')!; expect(csp).toBe(PAGE_CSP); const hash = (x: string): string => `'sha256-${crypto.createHash('sha256').update(x, 'utf8').digest('base64')}'`;
    expect(csp).toContain(`script-src ${hash(scripts[0]![1]!)}`); expect(csp).toContain(`style-src ${hash(styles[0]![1]!)}`); expect(scripts[0]![1]).toBe(PAGE_SCRIPT);
    expect(csp).toContain("connect-src 'self'"); expect(csp).toContain("default-src 'none'"); expect(csp).toContain("frame-ancestors 'none'"); expect(csp).toContain("base-uri 'none'"); expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*|data:|blob:/);
    expect(() => new vm.Script(PAGE_SCRIPT)).not.toThrow();
  });
  it('keeps the key in memory only, sends it as a header, and never writes document text as HTML', () => {
    expect(PAGE_SCRIPT).not.toMatch(/localStorage|sessionStorage|document\.cookie|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/); expect(PAGE_SCRIPT).toContain('"Authorization": "Bearer " + key'); expect(PAGE_SCRIPT).toContain('credentials: "omit"');
    expect(PAGE_SCRIPT).not.toMatch(/location\.(search|hash)|\?key=/);
  });
  it('GET / only; the page is not served to a POST', async () => { expect((await s.call('POST', '/', { body: {} })).status).toBe(405); });
});

describe('every response', () => {
  it('carries nosniff and no-store: the page, JSON, errors, 401, 404, 405, 413 and 429 alike', async () => {
    const small = await serve({ server: { limits: { ratePerAddress: 40 } } }); try {
      const k = small.key(['sales']); const rs = [await small.call('GET', '/'), await small.call('GET', '/health'), await small.call('GET', '/v1/libraries', { key: k }), await small.call('GET', '/v1/libraries'), await small.call('GET', '/nope'), await small.call('DELETE', '/health'), await small.call('POST', '/v1/search', { key: k, rawBody: 'x'.repeat(70_000) }), await small.call('POST', '/v1/search', { key: k, body: { query: '' } })];
      expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 401, 404, 405, 413, 400]);
      for (const r of rs) { expect(r.headers.get('x-content-type-options')).toBe('nosniff'); expect(r.headers.get('cache-control')).toBe('no-store'); expect(r.headers.get('referrer-policy')).toBe('no-referrer'); expect(r.headers.get('x-frame-options')).toBe('DENY'); expect(r.headers.get('vary')).toContain('Authorization'); expect(r.headers.get('content-security-policy')).toBeTruthy(); }
    } finally { await small.stop(); }
    const lim = await serve({ server: { limits: { ratePerAddress: 1 } } }); try { await lim.call('GET', '/health'); const r = await lim.call('GET', '/health'); expect(r.status).toBe(429); expect(r.headers.get('x-content-type-options')).toBe('nosniff'); expect(r.headers.get('cache-control')).toBe('no-store'); } finally { await lim.stop(); }
  });
});

describe('what never leaves the server', () => {
  it('no response and no log line names a path on the server, whatever fails (a library folder gone, a bad request, an unknown route)', async () => {
    const w = await serve(); try {
      const k = w.key(['engineering', 'sales']); await w.call('POST', '/v1/search', { key: k, body: { query: Q.eng } });
      fs.rmSync(w.world.dirs['engineering']!, { recursive: true, force: true }); fs.rmSync(w.world.store, { recursive: true, force: true });
      const rs = [await w.call('POST', '/v1/search', { key: k, body: { query: Q.eng } }), await w.call('POST', '/v1/answer', { key: k, body: { question: Q.eng, library: 'engineering' } }), await w.call('GET', '/v1/libraries', { key: k }), await w.call('POST', '/v1/search', { key: k, rawBody: '{"query":' }), await w.call('GET', '/v1/search?q=' + encodeURIComponent('x'.repeat(600)), { key: k }), await w.call('GET', '/etc/passwd'), await w.call('GET', '/v1/open?hit=' + encodeURIComponent(w.world.dirs['sales']!), { key: k })];
      for (const r of rs) { expect(r.text).not.toContain(w.world.tmp); expect(r.text).not.toMatch(/\/home\/|\/tmp\/|node_modules|\.ts:\d|at .*\(.*\)/); }
      expect(rs[3]!.status).toBe(400); expect(rs[4]!.status).toBe(400); expect(rs[5]!.status).toBe(404);
      for (const l of w.logs) { expect(l).not.toContain(w.world.tmp); expect(() => JSON.parse(l)).not.toThrow(); }
    } finally { await w.stop(); }
  });
  it('a 500 says nothing but that it failed, and its log line has the error code only (not the message, which may hold a path)', async () => {
    const w = await serve({ config: (c) => { const x = { ...c }; Object.defineProperty(x, 'storeDir', { enumerable: true, get() { throw new Error('boom at /srv/secret/place/xyz'); } }); return x; } }); try {
      const k = w.key(['sales']); const r = await w.call('POST', '/v1/search', { key: k, body: { query: Q.sales } });
      expect(r.status).toBe(500); expect(r.json).toEqual({ error: 'internal_error', message: 'The request failed on the server.' }); expect(r.text).not.toMatch(/boom|secret|xyz/);
      const errs = w.logs.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l['level'] === 'error'); expect(errs).toHaveLength(1); expect(errs[0]).toMatchObject({ route: '/v1/search', error: 'failed' }); expect(w.logs.join('\n')).not.toMatch(/boom|secret|xyz/);
      expect((await w.call('GET', '/v1/libraries', { key: k })).status).toBe(500);   // (and the server is still up)
    } finally { await w.stop(); }
  });
});

describe('the access log (stderr, one JSON line per request)', () => {
  it('time, key id (never the key), method, route (never the query string), status and ms; no question text by default', async () => {
    const w = await serve(); try {
      const k = w.key(['sales']); const id = k.split('_')[1]!; await w.call('POST', '/v1/search', { key: k, body: { query: 'secret question about discount approval' } }); await w.call('GET', `/v1/search?q=${encodeURIComponent('another secret question about quotes')}`, { key: k }); await w.call('GET', '/v1/libraries'); await w.call('GET', '/nope');
      const lines = w.logs.map((l) => JSON.parse(l) as Record<string, unknown>); expect(lines).toHaveLength(4);
      expect(lines[0]).toMatchObject({ key: id, method: 'POST', route: '/v1/search', status: 200 }); expect(typeof lines[0]!['ms']).toBe('number'); expect(new Date(lines[0]!['time'] as string).toISOString()).toBe(lines[0]!['time']);
      expect(lines[1]).toMatchObject({ key: id, method: 'GET', route: '/v1/search', status: 200 }); expect(lines[2]).toMatchObject({ key: null, route: '/v1/libraries', status: 401 }); expect(lines[3]).toMatchObject({ key: null, route: '/nope', status: 404 });
      const all = w.logs.join('\n'); expect(all).not.toContain(k); expect(all).not.toMatch(/secret question|another secret|discount approval|quotes/); expect(lines.every((l) => !('query' in l))).toBe(true);
    } finally { await w.stop(); }
  });
  it('--log-queries puts the (cut) question text in the line, and nothing else changes', async () => {
    const w = await serve({ server: { logQueries: true } }); try {
      const k = w.key(['sales']); await w.call('POST', '/v1/search', { key: k, body: { query: Q.sales } }); const l = JSON.parse(w.logs[0]!) as Record<string, unknown>; expect(l['query']).toBe(Q.sales); expect(w.logs[0]).not.toContain(k);
    } finally { await w.stop(); }
  });
});

describe('the server never writes to a library', () => {
  it('no route changes a library: refresh, add, remove and scope are not routes, and a request leaves the library folders and the index as they were', async () => {
    for (const [m, p] of [['POST', '/v1/refresh'], ['POST', '/v1/add'], ['POST', '/v1/remove'], ['POST', '/v1/scope'], ['DELETE', '/v1/libraries'], ['PUT', '/v1/libraries'], ['POST', '/v1/libraries']] as const) { const r = await s.call(m, p, { key: all, body: {} }); expect([404, 405], `${m} ${p}`).toContain(r.status); }
    const snap = (d: string): string => fs.readdirSync(d).sort().map((f) => `${f}:${fs.statSync(`${d}/${f}`).mtimeMs}:${fs.statSync(`${d}/${f}`).size}`).join('|'); const before = snap(s.world.dirs['sales']!);
    await s.call('POST', '/v1/search', { key: all, body: { query: Q.sales } }); await s.call('POST', '/v1/answer', { key: all, body: { question: Q.sales } }); expect(snap(s.world.dirs['sales']!)).toBe(before);
    expect((await raw(s.base, { method: 'PUT', path: '/v1/search', headers: { authorization: `Bearer ${all}` } })).status).toBe(405);
  });
});
