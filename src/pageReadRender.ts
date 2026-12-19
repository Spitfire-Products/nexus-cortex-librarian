// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Drawing a page of a PDF to a picture, and finding which pages have no text layer.
 *
 *  The picture is drawn by `pdftoppm` (poppler-utils), a program the user installs; the package has no canvas library and adds no native dependency. It is found on the PATH of the environment the step runs in (like the converter of the PDF copies);
 *  when it is missing the step says `no rasteriser: install poppler-utils` and reads nothing. The program is started with an argument list (no shell), with a time limit, into a private temporary folder that is removed afterwards.
 *  The pages WITHOUT a text layer are found with the package's own PDF reader (the one that read the file the first time): a page with no characters at all. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { onPath } from './pdfCopyConvert.js';

export type RasteriserFound = { ok: true; path: string } | { ok: false; reason: string };
export const NO_RASTERISER = 'no rasteriser: install poppler-utils (it provides pdftoppm; on Debian or Ubuntu: apt install poppler-utils, on macOS: brew install poppler)';
/** The largest picture sent (bytes of PNG); a page that draws larger is not sent. */
export const MAX_PNG_BYTES = 25 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

export function findPdftoppm(env: NodeJS.ProcessEnv = process.env): RasteriserFound {
  const p = onPath('pdftoppm', env);
  return p ? { ok: true, path: p } : { ok: false, reason: NO_RASTERISER };
}
const versions = new Map<string, string | undefined>();
/** The program's own version line (`pdftoppm version 24.02.0`), asked with `-v` and a short time limit; cached per binary. */
export function pdftoppmVersion(bin: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  let mt = 0; try { mt = fs.statSync(bin).mtimeMs; } catch { return undefined; }
  const k = `${bin}|${mt}`; if (versions.has(k)) return versions.get(k);
  const r = spawnSync(bin, ['-v'], { encoding: 'utf8', timeout: 5000, env, windowsHide: true });
  const line = `${r.stderr ?? ''}\n${r.stdout ?? ''}`.split(/\r?\n/).find((l) => /version/i.test(l)); const v = line ? line.replace(/\s+/g, ' ').trim().slice(0, 80) : undefined;
  versions.set(k, v); return v;
}
export const resetPdftoppmVersions = (): void => { versions.clear(); };

export class RenderError extends Error { constructor(message: string) { super(message); this.name = 'RenderError'; } }
const oneLine = (s: string, n = 120): string => { const t = s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

/** Run `pdftoppm` once for one page into `prefix`.png; `size` is `{ dpi }` or `{ scaleTo }` (longest side in pixels). */
function draw(bin: string, pdf: string, page: number, size: { dpi: number } | { scaleTo: number }, prefix: string, o: { env?: NodeJS.ProcessEnv; timeoutSec?: number }): Promise<void> {
  const scale = 'dpi' in size ? ['-r', String(size.dpi)] : ['-scale-to', String(size.scaleTo)];
  return new Promise<void>((resolve, reject) => {
    const child = spawn(bin, ['-png', ...scale, '-f', String(page), '-l', String(page), '-singlefile', pdf, prefix], { env: o.env ?? process.env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = ''; let done = false; child.stderr?.on('data', (d: Buffer) => { if (err.length < 400) err += d.toString('utf8'); });
    const timer = setTimeout(() => { if (done) return; done = true; child.kill('SIGKILL'); reject(new RenderError(`drawing page ${page} took longer than ${o.timeoutSec ?? 120} s and was stopped`)); }, Math.max(1, o.timeoutSec ?? 120) * 1000); timer.unref();
    child.on('error', (e) => { if (done) return; done = true; clearTimeout(timer); reject(new RenderError(`the rasteriser could not be started (${oneLine(String((e as Error).message))})`)); });
    child.on('close', (code) => { if (done) return; done = true; clearTimeout(timer); if (code === 0) resolve(); else reject(new RenderError(`the rasteriser failed on page ${page} (exit ${code}${err ? ': ' + oneLine(err) : ''})`)); });
  });
}
/** Width and height from the header of a PNG, or null when the bytes are not a PNG with a header. */
export function pngSize(b: Uint8Array): [number, number] | null {
  if (b.length < 24 || !PNG_SIGNATURE.every((x, i) => b[i] === x) || String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!) !== 'IHDR') return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); return [dv.getUint32(16), dv.getUint32(20)];
}

/** Page `page` (1-based) of the PDF at `pdf` as PNG bytes, drawn at `dpi` (the upper bound). When the picture is larger than `maxPixels` on its longest side (a big sheet: 1875 x 2790 pt is 4255 x 6015 px at 150 dpi, a 10 MB PNG), the page is drawn again with pdftoppm's own
 *  `-scale-to maxPixels`, so the cap lowers the resolution of THAT page only. Throws RenderError (the reason is one line). */
export async function renderPage(bin: string, pdf: string, page: number, dpi: number, o: { env?: NodeJS.ProcessEnv; timeoutSec?: number; maxPixels?: number } = {}): Promise<Uint8Array> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-page-')); fs.chmodSync(tmp, 0o700);
  try {
    const prefix = path.join(tmp, 'p'); const file = path.join(tmp, 'p.png');
    const read = (): Buffer => { let b: Buffer; try { b = fs.readFileSync(file); } catch { throw new RenderError(`the rasteriser wrote no picture for page ${page}`); } if (!PNG_SIGNATURE.every((x, i) => b[i] === x)) throw new RenderError(`the rasteriser wrote something that is not a PNG picture for page ${page}`); return b; };
    await draw(bin, pdf, page, { dpi }, prefix, o); let bytes = read();
    const sz = pngSize(bytes);
    if (o.maxPixels && sz && Math.max(sz[0], sz[1]) > o.maxPixels) { fs.unlinkSync(file); await draw(bin, pdf, page, { scaleTo: o.maxPixels }, prefix, o); bytes = read(); }
    if (bytes.length > MAX_PNG_BYTES) throw new RenderError(`page ${page} drawn at ${dpi} dpi is larger than ${Math.round(MAX_PNG_BYTES / 1024 / 1024)} MB: lower "dpi" or "maxPixels"`);
    return new Uint8Array(bytes);
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } }
}

/** The pages (ascending) of a PDF that have no text layer at all, and the pages it has. Only the first `maxPages` pages are looked at (the extraction's own page limit). Throws when the PDF cannot be read. */
export async function pdfNoTextPages(bytes: Uint8Array, o: { maxPages?: number; timeoutSec?: number } = {}): Promise<{ total: number; noText: number[] }> {
  const { pdfExtractor } = await import('./extract/pdf.js'); const { DEFAULT_EXTRACT_CONFIG } = await import('./extract/core.js'); const { sha256Hex } = await import('./extract/sha256.js');
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), Math.max(1, o.timeoutSec ?? 300) * 1000); (timer as { unref?: () => void }).unref?.();
  try {
    const doc = await pdfExtractor.extract({ file: 'pages.pdf', size: bytes.length, sha256: await sha256Hex(bytes), bytes, config: { ...DEFAULT_EXTRACT_CONFIG, maxPages: o.maxPages ?? DEFAULT_EXTRACT_CONFIG.maxPages, timeoutSec: o.timeoutSec ?? 300 }, signal: ac.signal, tools: {}, log: () => undefined });
    return { total: doc.meta.pages ?? doc.pageStatus?.length ?? 0, noText: (doc.pageStatus ?? []).filter((p) => p.status === 'empty').map((p) => p.page).sort((a, b) => a - b) };
  } finally { clearTimeout(timer); }
}
