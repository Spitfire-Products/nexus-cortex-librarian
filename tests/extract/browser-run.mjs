#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// REAL BROWSER RUN of the browser entry (not part of the default vitest run). Bundles src/extract/browser.ts for a browser, serves the bundle and the sample documents from a local http server, opens the page in headless Chromium and calls `extractBytes` IN THE PAGE for a Word, an Excel and a PDF file (plus a CSV and two typed failures), then compares every result with what the Node `extractFile` returns for the same bytes.
//
//   PUPPETEER_CORE=<dir that holds node_modules/puppeteer-core, or the package dir itself> CHROME_PATH=<chromium binary> [FIXTURE_DIR=<dir of real .docx/.xlsx/.pdf/.csv files>] [PORT=4300] node tests/extract/browser-run.mjs
//
// NO_ITERATOR=1 removes the global Iterator before the page loads, to show what a browser without it reports for a PDF.
// Exit code 0 only when every sample document extracted as expected in the page, with no console error, and matched the Node result.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '../..');
const PORT = Number(process.env.PORT || 4300);
const CHROME = process.env.CHROME_PATH;
const PUP = process.env.PUPPETEER_CORE;
if (!CHROME || !PUP) { console.error('set CHROME_PATH (chromium binary) and PUPPETEER_CORE (where puppeteer-core can be resolved from)'); process.exit(2); }
const puppeteer = createRequire(path.join(PUP, 'noop.js'))('puppeteer-core');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-browser-run-'));
const cleanup = () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } };

// 1. the browser bundle (platform browser, split chunks) and the Node-side reader + sample generator
const webDir = path.join(tmp, 'web');
await esbuild.build({ entryPoints: { index: path.join(pkgRoot, 'src/extract/browser.ts') }, outdir: webDir, bundle: true, platform: 'browser', format: 'esm', target: 'es2022', splitting: true, chunkNames: 'chunks/[name]-[hash]', logLevel: 'error', legalComments: 'none' });
const nodeOut = path.join(tmp, 'node.mjs');
await esbuild.build({
  stdin: { contents: "export { sampleDocuments } from './browserSamples.ts'; export { extractFile } from '../../src/extract/index.ts'; export { docxWithPictures, picPara, picTable, pdfWithPictures, pngOf, jpegOf, wp } from './imageFixtures.ts';", resolveDir: here, loader: 'ts' },
  outfile: nodeOut, bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'error', banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
const { sampleDocuments, extractFile, docxWithPictures, picPara, picTable, pdfWithPictures, pngOf, jpegOf, wp } = await import(pathToFileURL(nodeOut).href);

// 2. the documents: generated samples, two typed failures, and (optional) real files
const docs = [...sampleDocuments().map((s) => ({ name: s.name, bytes: s.bytes, expect: s.name.endsWith('.pdf') ? 'partial' : 'ok' })),
  { name: 'corrupt.docx', bytes: new TextEncoder().encode('this is not a zip at all'), expect: 'failed:corrupt' },
  { name: 'notes.md', bytes: new TextEncoder().encode('# plain text\n'), expect: 'unsupported' }];
if (process.env.FIXTURE_DIR) for (const f of fs.readdirSync(process.env.FIXTURE_DIR).sort()) if (/\.(docx|xlsx|pdf|csv)$/i.test(f)) docs.push({ name: f, bytes: new Uint8Array(fs.readFileSync(path.join(process.env.FIXTURE_DIR, f))), expect: 'any' });
// (a real file may share a name with a sample: the server hands out bytes by position, the page reports the name)
// picture documents (generated): read with the `images` option in the page and on Node, compared byte for byte
const picDocs = [
  { name: 'pictures.docx', bytes: docxWithPictures(wp('Intro') + picPara('rIdImg0', { alt: 'First' }) + wp('Step') + picPara('rIdImg1') + picTable('rIdImg2', 'Row'), [{ name: 'a.png', bytes: pngOf(40, 30, [200, 30, 30]) }, { name: 'b.jpeg', bytes: jpegOf(64, 48) }, { name: 'c.png', bytes: pngOf(20, 10, [30, 30, 200]) }]), expectImages: 3 },
  { name: 'pictures.pdf', bytes: pdfWithPictures('Page text', [{ w: 40, h: 30, rgb: [10, 200, 10], y: 400 }]), expectImages: 1 },
];
for (const d of picDocs) docs.push({ ...d, expect: 'any' });
// order: Word first, then Excel, then PDF, so the requests show the lazy chunks arriving in turn
const rank = (n) => (/\.docx$/i.test(n) ? 0 : /\.xlsx$/i.test(n) ? 1 : /\.pdf$/i.test(n) ? 2 : 3);
docs.sort((a, b) => rank(a.name) - rank(b.name));

// 3. local server
const html = `<!doctype html><meta charset="utf-8"><title>librarian browser run</title><script type="module">
import * as lib from '/web/index.js';
window.__run = async (name, id) => { const bytes = new Uint8Array(await (await fetch('/files/' + id)).arrayBuffer()); const t = performance.now(); const result = await lib.extractBytes({ name, bytes }); return { result, ms: Math.round(performance.now() - t) }; };
const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
window.__runImages = async (name, id) => { const bytes = new Uint8Array(await (await fetch('/files/' + id)).arrayBuffer()); const result = await lib.extractBytes({ name, bytes }, { images: true }); return { ...result, images: result.images?.map((im) => ({ ...im, bytes: b64(im.bytes) })) }; };
window.__env = { iterator: typeof Iterator, subtle: typeof crypto?.subtle, secure: window.isSecureContext, ua: navigator.userAgent };
window.__ready = true;
</script>`;
const MIME = { '.js': 'text/javascript', '.html': 'text/html' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u === '/favicon.ico') { res.statusCode = 204; res.end(); return; }
  if (u === '/') { res.setHeader('content-type', 'text/html'); res.end(html); return; }
  if (u.startsWith('/files/')) { const d = docs[Number(u.slice(7))]; if (!d) { res.statusCode = 404; res.end(); return; } res.end(Buffer.from(d.bytes)); return; }
  if (u.startsWith('/web/')) { const p = path.join(webDir, u.slice(5)); if (!p.startsWith(webDir) || !fs.existsSync(p)) { res.statusCode = 404; res.end(); return; } res.setHeader('content-type', MIME[path.extname(p)] || 'application/octet-stream'); res.end(fs.readFileSync(p)); return; }
  res.statusCode = 404; res.end();
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

// 4. drive the page
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
let failed = 0; const consoleErrors = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('console.error: ' + m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + (e?.message || e)));
  page.on('requestfailed', (r) => consoleErrors.push('requestfailed: ' + r.url()));
  const requested = [];
  page.on('requestfinished', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/web/')) requested.push(u.pathname.slice(5)); });
  if (process.env.NO_ITERATOR === '1') await page.evaluateOnNewDocument('try { delete globalThis.Iterator; } catch {}');   // simulate a browser without the global Iterator (the PDF reader needs it)
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForFunction('window.__ready === true', { timeout: 30000 });
  console.log('page env:', JSON.stringify(await page.evaluate('window.__env')));
  console.log('loaded at start:', JSON.stringify(requested.splice(0)));
  for (const d of docs) {
    const out = await page.evaluate((n, id) => window.__run(n, id), d.name, docs.indexOf(d));
    const r = out.result; const node = { ...(await extractFile(writeTmp(d))), file: d.name };
    const same = JSON.stringify(r) === JSON.stringify(node);
    const okExpect = d.expect === 'any' ? ['ok', 'partial'].includes(r.status) : r.status === d.expect;
    const good = okExpect && same; if (!good) failed++;
    const md = r.markdown ?? '';
    console.log(`\n${good ? 'ok  ' : 'FAIL'} ${d.name}  status=${r.status}${r.reason ? ` (${r.reason.slice(0, 90)})` : ''}  chars=${md.length}  ${out.ms} ms  same-as-node=${same}`);
    console.log(`     first80=${JSON.stringify(md.slice(0, 80))}`);
    if (r.pageStatus) console.log(`     pages=${r.pageStatus.map((p) => `${p.page}:${p.status}`).join(' ')}`);
    const loaded = requested.splice(0); console.log(`     chunks fetched for this file: ${loaded.length ? loaded.join(', ') : '(none new)'}`);
  }
  for (const d of picDocs) {
    const id = docs.findIndex((x) => x.name === d.name);
    const web = await page.evaluate((n, i) => window.__runImages(n, i), d.name, id);
    const node = await extractFile(writeTmp(docs[id]), { images: true }); node.file = d.name; if (node.images) node.images = node.images.map((im) => ({ ...im, bytes: Buffer.from(im.bytes).toString('base64') }));
    const same = JSON.stringify(web) === JSON.stringify(node); const count = web.images?.length ?? -1; const good = same && count === d.expectImages; if (!good) failed++;
    console.log(`\n${good ? 'ok  ' : 'FAIL'} ${d.name} with images:true  pictures=${count} (expected ${d.expectImages})  same-as-node=${same}  anchors=${JSON.stringify(web.images?.map((im) => im.anchor.line))}`);
  }
  console.log('\nconsole errors:', consoleErrors.length ? '\n  ' + consoleErrors.join('\n  ') : 'none');
  if (consoleErrors.length) failed++;
} finally { await browser.close(); server.close(); cleanup(); }
function writeTmp(d) { const dir = fs.mkdtempSync(path.join(tmp, 'n-')); const p = path.join(dir, d.name); fs.writeFileSync(p, d.bytes); return p; }   // same file NAME as the page gets (a CSV's sheet name is its file name)
console.log(failed ? `\nRESULT: ${failed} problem(s)` : '\nRESULT: all good');
process.exit(failed ? 1 : 0);
