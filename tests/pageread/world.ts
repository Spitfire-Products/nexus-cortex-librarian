// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A synthetic world for the page-reading tests. Everything is invented and lives in a fresh temporary folder that `cleanup` removes:
//  - PDFs built in the test (a page is `text` = a page with a text layer, or `scan` = a page with no text layer at all, which is what a scanned page looks like to the text reader);
//  - a FAKE `pdftoppm` (a small Node script on the PATH of the test's environment: it writes a PNG-signed file that names the page and the PDF, and logs every call);
//  - a FAKE vision endpoint (a tiny HTTP server on 127.0.0.1: it reads the image of a chat-completions request, finds the page the fake rasteriser named, and answers with fixed text; it records every request and can be told to fail, hang, answer nothing ...).
// No real model and no real scan is involved: what a "scan" says is decided by the test.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { CorpusConfig, LibrarianConfig } from '../../src/config.js';
import type { VisionConfig } from '../../src/pageReadConfig.js';
import { createLibrarian, type Librarian } from '../../src/index.js';
import { pdfFixture, type PdfPage } from '../extract/helpers.js';

export type PageKind = 'text' | 'scan';
export interface ServerRequest { /** `<pdf name>:<page>` the fake rasteriser wrote into the picture, or `real` when the picture is not one of its */ key: string; model: string; prompt: string; authorization: string | undefined; imageBytes: number; png: boolean; /** the types of the parts of the message, in order: `image_url,text` or `text,image_url` */ order: string; /** width and height from the PNG header, when it is a real PNG */ size?: [number, number]; at: number }
export interface ServerOptions {
  /** what a page says: by `<pdf name>:<page>`; a page not listed says `Scanned text of <name> page <n> marker zqscan<n>x` */ text?: Record<string, string>;
  /** an HTTP status for the pages named (`<pdf name>:<page>`), or for every page with `*` */ status?: Record<string, number>;
  /** pages that never get an answer (the connection stays open) */ hang?: string[];
  /** pages whose reply stops at the output limit */ cut?: string[];
  /** pages whose reply STARTS (the headers and a piece of the body arrive) and never finishes */ stall?: string[];
  /** every page waits this long before the answer */ delayMs?: number;
  /** the model list answers this status (default 200) */ modelsStatus?: number;
  /** the model list never answers (the request is counted) */ modelsHang?: boolean;
}
export interface FakeServer { url: string; origin: string; requests: ServerRequest[]; modelCalls: () => number; set(o: ServerOptions): void; close(): Promise<void> }

export async function startFakeServer(o: ServerOptions = {}): Promise<FakeServer> {
  let opt = o; const requests: ServerRequest[] = []; let models = 0; const sockets = new Set<import('node:net').Socket>();
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url?.endsWith('/models')) { models++; if (opt.modelsHang) return; res.writeHead(opt.modelsStatus ?? 200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'fake-ocr' }] })); return; }
    if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) { res.writeHead(404); res.end('no'); return; }
    const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      let body: { model?: string; messages?: Array<{ content?: Array<{ type: string; text?: string; image_url?: { url: string } }> }> } = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* answered below */ }
      const parts = body.messages?.[0]?.content ?? []; const prompt = parts.find((p) => p.type === 'text')?.text ?? ''; const url = parts.find((p) => p.type === 'image_url')?.image_url?.url ?? '';
      const img = Buffer.from(url.replace(/^data:image\/png;base64,/, ''), 'base64'); const m = /FAKEPAGE:(\d+):([^:]+):END/.exec(img.toString('latin1')); const key = m ? `${m[2]}:${m[1]}` : 'real';
      requests.push({ key, model: body.model ?? '', prompt, authorization: req.headers['authorization'], imageBytes: img.length, order: parts.map((p) => p.type).join(','), png: img[0] === 0x89 && img[1] === 0x50, ...(img.length > 24 && img[0] === 0x89 && img.subarray(12, 16).toString('latin1') === 'IHDR' ? { size: [img.readUInt32BE(16), img.readUInt32BE(20)] as [number, number] } : {}), at: Date.now() });
      const answer = (): void => {
        const st = opt.status?.[key] ?? opt.status?.['*'];
        if (st) { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'a body that must never be shown' } })); return; }
        const text = opt.text?.[key] ?? (m ? `Scanned text of ${m[2]} page ${m[1]} marker zqscan${m[1]}x.${' The rest of the page goes on in ordinary words so that a page is a passage of its own.'.repeat(14)}` : 'Real render text zqreal');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text }, finish_reason: opt.cut?.includes(key) ? 'length' : 'stop' }] }));
      };
      if (opt.stall?.includes(key)) { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"choices":'); return; }
      if (opt.hang?.includes(key)) return;   // (the socket is destroyed when the server closes)
      if (opt.delayMs) setTimeout(answer, opt.delayMs); else answer();
    });
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); const port = (server.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}/v1`, origin: `http://127.0.0.1:${port}`, requests, modelCalls: () => models, set: (n) => { opt = n; }, close: () => new Promise<void>((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); }) };
}

export interface FakeRaster { bin: string; dir: string; /** the arguments of every call that drew a page */ calls(): string[][]; /** pages drawn, as `<pdf name>:<page>` */ pages(): string[]; mode(m: 'ok' | 'fail' | 'nopng' | 'notpng', pts?: [number, number]): void }
const RASTER = (node: string): string => `#!${node}
const fs = require('fs'), path = require('path');
const a = process.argv.slice(2);
if (a.includes('-v')) { console.error('pdftoppm version 0.0.0 FAKE'); process.exit(0); }
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'fake-pdftoppm.json'), 'utf8')); const mode = cfg.mode;
fs.appendFileSync(path.join(__dirname, 'calls.log'), JSON.stringify(a) + '\\n');
const page = Number(a[a.indexOf('-f') + 1]); const pdf = a[a.length - 2]; const prefix = a[a.length - 1];
if (mode === 'fail') { console.error('Syntax Error: Couldn\\'t read page'); process.exit(1); }
if (mode === 'nopng') process.exit(0);
const sig = mode === 'notpng' ? Buffer.from('GIF89a  ') : Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
let head = Buffer.alloc(0);
if (cfg.pts && mode !== 'notpng') {   // a page of this size in points: the picture has a real PNG header with the size the arguments ask for
  const [pw, ph] = cfg.pts; const si = a.indexOf('-scale-to'); let w, h;
  if (si >= 0) { const n = Number(a[si + 1]); const k = n / Math.max(pw, ph); w = Math.round(pw * k); h = Math.round(ph * k); } else { const k = Number(a[a.indexOf('-r') + 1]) / 72; w = Math.round(pw * k); h = Math.round(ph * k); }
  const ihdr = Buffer.alloc(25); ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4, 'latin1'); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12); head = ihdr;
}
fs.writeFileSync(prefix + '.png', Buffer.concat([sig, head, Buffer.from('FAKEPAGE:' + page + ':' + path.basename(pdf) + ':END')]));
`;
export function installFakeRaster(dir: string): FakeRaster {
  const bin = path.join(dir, 'pdftoppm'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(bin, RASTER(process.execPath), { mode: 0o755 }); fs.chmodSync(bin, 0o755);
  const mode = (m: 'ok' | 'fail' | 'nopng' | 'notpng', pts?: [number, number]): void => { fs.writeFileSync(path.join(dir, 'fake-pdftoppm.json'), JSON.stringify({ mode: m, ...(pts ? { pts } : {}) })); }; mode('ok');
  const calls = (): string[][] => { try { return fs.readFileSync(path.join(dir, 'calls.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as string[]); } catch { return []; } };
  return { bin, dir, calls, mode, pages: () => calls().map((a) => `${path.basename(a[a.length - 2]!)}:${a[a.indexOf('-f') + 1]}`) };
}

const WORDS = ['calibration', 'lubrication', 'inspection', 'storage', 'dispatch', 'assembly', 'training', 'recording', 'approval', 'disposal'];
/** A typed page: its words differ from page to page (a line that repeats on most pages is taken for a header and moved out of the text), and `zqtyped<n>x` is found by a search. */
const FILL = ' The rest of the page goes on in ordinary words so that a page is a passage of its own.';
export const typedLine = (n: number, tag: string): string => `Typed ${WORDS[n % WORDS.length]} page ${n} of ${tag} marker zqtyped${n}x with ${WORDS[(n * 3 + 1) % WORDS.length]} words enough to count as a page of text.${FILL.repeat(14)}`;
/** What the fake endpoint says for a page by default: long enough to be a passage of its own (a short page is chunked together with its neighbours, as in any document). */
export const scanText = (name: string, n: number): string => `Scanned text of ${name} page ${n} marker zqscan${n}x.${FILL.repeat(14)}`;
/** The words of a line cut into rows of about 80 characters (a long text item is not read whole by the PDF reader); the rows join back into the line with single spaces. */
const rows = (t: string): string[] => { const out: string[] = []; let cur = ''; for (const w of t.split(' ')) { if (cur && cur.length + 1 + w.length > 80) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; } if (cur) out.push(cur); return out; };
const textPage = (n: number, tag: string): PdfPage => ({ lines: rows(typedLine(n, tag)).map((text, i) => ({ text, y: 700 - 14 * i })) });
/** A PDF whose pages are typed (`text`) or scanned (`scan`: no text layer). */
export const pdfOf = (kinds: PageKind[], tag = 'doc'): Uint8Array => pdfFixture(kinds.map((k, i) => (k === 'text' ? textPage(i + 1, tag) : { lines: [] })));

export interface ScanWorld {
  tmp: string; home: string; store: string; dir: string; id: string; env: NodeJS.ProcessEnv; server: FakeServer; raster: FakeRaster; cfg: LibrarianConfig; corpus: CorpusConfig;
  /** write (or replace) a PDF in the library; returns its path */ pdf(name: string, kinds: PageKind[]): string;
  file(name: string): string;
  /** the vision block of the library with the server's address in it (and these changes) */ vision(over?: Partial<VisionConfig>): VisionConfig;
  /** the library's configuration with this block (a top-level one with `top`) */ config(v: VisionConfig | false | undefined, top?: VisionConfig): LibrarianConfig;
  lib(cfg?: LibrarianConfig): Librarian;
  cleanup(): Promise<void>;
}
export interface ScanWorldOptions { id?: string; server?: ServerOptions; /** false = no rasteriser on the PATH at all */ raster?: boolean; /** the PATH is the system's as well (the real pdftoppm, when there is one) */ systemPath?: boolean; pdfs?: Record<string, PageKind[]>; block?: VisionConfig | false | 'none'; sensitive?: boolean; extra?: Partial<CorpusConfig> }

export async function makeScanWorld(o: ScanWorldOptions = {}): Promise<ScanWorld> {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-pageread-'))); const home = path.join(tmp, 'home'); const store = path.join(tmp, 'store'); const id = o.id ?? 'scans'; const dir = path.join(tmp, 'docs', id); const tools = path.join(tmp, 'tools');
  fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(dir, { recursive: true });
  const server = await startFakeServer(o.server); const raster = installFakeRaster(tools);
  const env = { HOME: home, PATH: [...(o.raster === false ? [] : [tools]), ...(o.systemPath ? [process.env.PATH ?? ''] : [])].join(path.delimiter), SGREP: path.join(tmp, 'no-such-sgrep'), LIBRARIAN_NO_WORKER: '1', FAKE_VISION_KEY: 'test-secret-key-12345' } as NodeJS.ProcessEnv;
  const pdf = (name: string, kinds: PageKind[]): string => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, pdfOf(kinds, name)); return f; };
  for (const [n, k] of Object.entries(o.pdfs ?? {})) pdf(n, k);
  const vision = (over: Partial<VisionConfig> = {}): VisionConfig => ({ enabled: true, endpoint: server.url, model: 'fake-ocr', ...over });
  const corpus: CorpusConfig = { id, title: id, paths: [dir], root: dir, everywhere: true, extensions: ['.pdf'], semantic: false, stem: true, minMass: 0.35, ...(o.sensitive ? { sensitive: true } : {}), ...(o.extra ?? {}) };
  const config = (v: VisionConfig | false | undefined, top?: VisionConfig): LibrarianConfig => ({ corpora: [{ ...corpus, ...(v !== undefined ? { vision: v } : {}) }], storeDir: store, builtin: false, ...(top ? { vision: top } : {}) });
  const cfg = config(o.block === 'none' ? undefined : o.block ?? vision());
  return { tmp, home, store, dir, id, env, server, raster, cfg, corpus, pdf, file: (n) => path.join(dir, n), vision, config, lib: (c) => createLibrarian({ env, cwd: tmp, config: c ?? cfg }), cleanup: async () => { await server.close(); fs.rmSync(tmp, { recursive: true, force: true }); } };
}
