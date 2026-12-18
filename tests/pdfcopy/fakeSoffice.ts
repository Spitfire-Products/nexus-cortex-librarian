// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A FAKE `soffice` for the PDF-copy tests (the real LibreOffice is not installed where the tests run). It is a small Node script written into a temporary folder; it answers `--version`, and for `--convert-to pdf` it reads the .docx it is
// given (a zip, with the same fflate the package uses), takes the text of its paragraphs (a table row is one unit), PAGINATES BY A FIXED NUMBER OF UNITS PER PAGE (so the page every passage lands on is known to the test, which does not use the code
// under test to find out), and writes a real multi-page PDF (Helvetica, one content stream per page, classic xref table: the PDF reader of the package reads it). Behaviour is switched by `fake-soffice.json` beside the script, which a test rewrites
// between runs: `mode` (ok | exit1 | hang | nofile | corrupt | notpdf), `perPage`, `header` / `footer` (printed on every page), `hyphen` (long words broken with a hyphen at the end of a line), `reverseRows` (table cells in the other order),
// `failWhen` (a text that makes this one document fail with exit 1). Every conversion appends one line to `calls.log` (the arguments), so a test can count how often the converter ran.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export interface FakeOptions {
  mode?: 'ok' | 'exit1' | 'hang' | 'nofile' | 'corrupt' | 'notpdf';
  /** paragraphs (or table rows) per page, default 4 */ perPage?: number;
  /** a line printed at the top of every page */ header?: string;
  /** print `Page k of N` at the bottom of every page */ footer?: boolean;
  hyphen?: boolean; reverseRows?: boolean; failWhen?: string;
  /** a batch (more than one input) fails as a whole with exit 1 while single files work */ batchFail?: boolean;
  /** wait this long before converting (a test that needs two runs to overlap) */ delayMs?: number;
  /** print the `header` line only from this page on (a header that is different on the first page) */ headerFromPage?: number;
  /** a cell merged over several rows (vMerge) is printed beside its middle row, not its first */ vMergeMiddle?: boolean;
  /** a text box is printed at the foot of its page, out of reading order (a floating box) */ floatBoxes?: boolean;
  /** font names the PDF names (embedded faces), for the font check */ fonts?: string[];
  /** the `--version` line */ version?: string;
}
export interface FakeCall { args: string[]; inputs: number; env: Record<string, string | null> }
export interface FakeSoffice { bin: string; dir: string; /** one entry per converter process started (not per file) */ calls(): FakeCall[]; /** files converted in all (the inputs of every call) */ files(): number; set(o: FakeOptions): void; pidFile: string; pids(): number[] }
export interface FakeFc { bin: string; set(map: Record<string, string>, fallback?: string): void; calls(): Array<{ name: string; FONTCONFIG_FILE: string | null }> }

const SCRIPT = (nodePath: string, fflate: string): string => `#!${nodePath}
const fs = require('fs'), path = require('path'), cp = require('child_process');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'fake-soffice.json'), 'utf8'));
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log(cfg.version || 'LibreOffice 24.2.0.0 FAKE'); process.exit(0); }
const out = args[args.indexOf('--outdir') + 1]; const inputs = args.slice(args.indexOf('--outdir') + 2);
const E = process.env; fs.appendFileSync(path.join(__dirname, 'calls.log'), JSON.stringify({ args, inputs: inputs.length, env: { FONTCONFIG_FILE: E.FONTCONFIG_FILE || null, HTTP_PROXY: E.HTTP_PROXY || E.http_proxy || null, TOKEN: E.FAKE_API_TOKEN || null, SECRETISH: E.MY_SECRET || null, HOME: E.HOME || null, LANG: E.LANG || null, KEEP: E.KEEP_ME || null } }) + '\\n');
const { unzipSync } = require(${JSON.stringify(fflate)});
const run = () => {
  if (cfg.mode === 'exit1') { console.error('Error: this document cannot be converted'); process.exit(1); }
  if (cfg.batchFail && inputs.length > 1) { console.error('Error: the batch failed'); process.exit(1); }
  if (cfg.mode === 'hang') { const c = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' }); fs.appendFileSync(path.join(__dirname, 'hang.pid'), c.pid + '\\n'); setInterval(() => {}, 1000); return; }
  for (const input of inputs) {
    const target = path.join(out, path.basename(input).replace(/\\.[^.]+$/, '') + '.pdf');
    if (cfg.mode === 'nofile') continue;
    if (cfg.mode === 'corrupt') { fs.writeFileSync(target, '%PDF-1.4\\n1 0 obj\\n<< /Type /Broken\\nthis is not a real pdf\\n'); continue; }
    if (cfg.mode === 'notpdf') { fs.writeFileSync(target, 'hello, this is not a pdf at all'); continue; }
    const xml = Buffer.from(unzipSync(fs.readFileSync(input))['word/document.xml']).toString('utf8').replace(/<mc:Fallback>[\\s\\S]*?<\\/mc:Fallback>/g, '');   // (a converter prints the Choice, not the old-reader copy)
    const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const textOf = (x) => dec([...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\\/w:t>/g)].map((m) => m[1]).join(''));
    const units = []; const boxes = new Set();
    for (const m of xml.matchAll(/<w:tbl>[\\s\\S]*?<\\/w:tbl>|<w:p[ >][\\s\\S]*?<\\/w:p>/g)) {
      if (m[0].startsWith('<w:tbl>')) {
        const rows = [...m[0].matchAll(/<w:tr>[\\s\\S]*?<\\/w:tr>/g)].map((r) => [...r[0].matchAll(/<w:tc>[\\s\\S]*?<\\/w:tc>/g)].map((c) => ({ t: textOf(c[0]), vm: /<w:vMerge w:val="restart"/.test(c[0]) ? 'r' : /<w:vMerge\\/>/.test(c[0]) ? 'c' : '', first: false })));
        if (cfg.vMergeMiddle) rows.forEach((row, i) => row.forEach((c, j) => { if (c.vm !== 'r') return; let k = 0; while (rows[i + 1 + k] && rows[i + 1 + k][j] && rows[i + 1 + k][j].vm === 'c') k++; const to = i + Math.floor(k / 2); if (to > i) { rows[to].unshift({ t: c.t, vm: '', first: true }); c.t = ''; } }));   // (a cell merged over several rows is printed beside its middle row)
        for (const cells of rows) { const ts = cells.map((c) => c.t); if (cfg.reverseRows) ts.reverse(); units.push(ts.join(' ')); }
      }
      else { const t = textOf(m[0]); if (t.trim()) { if (cfg.floatBoxes && m[0].includes('<w:txbxContent')) boxes.add(units.length); units.push(t); } }
    }
    if (cfg.failWhen && units.some((u) => u.includes(cfg.failWhen))) { console.error('Error: refusing this document'); if (inputs.length === 1) process.exit(1); continue; }   // (a real batch goes on to the next file; alone it fails)
    fs.writeFileSync(target, Buffer.from(pdfOf(units, boxes), 'latin1'));
  }
};
const pdfOf = (units, boxes) => {
  const per = cfg.perPage || 4; const pages = []; for (let i = 0; i < units.length; i += per) { const idx = units.slice(i, i + per).map((u, k) => i + k); pages.push([...idx.filter((x) => !boxes.has(x)), ...idx.filter((x) => boxes.has(x))].map((x) => units[x])); }
  if (!pages.length) pages.push([]);
  const wrap = (text) => {
    const words = text.split(/\\s+/); const lines = []; let cur = '';
    for (let w = 0; w < words.length; w++) {
      let word = words[w];
      if (cfg.hyphen && word.length >= 9 && cur.length > 40 && cur.length + 5 < 66) { const cut = 4; lines.push(cur + ' ' + word.slice(0, cut) + '-'); cur = word.slice(cut); continue; }
      if ((cur + ' ' + word).trim().length > 66) { lines.push(cur); cur = word; } else cur = (cur + ' ' + word).trim();
    }
    if (cur) lines.push(cur); return lines;
  };
  const esc = (s) => s.replace(/\\\\/g, '\\\\\\\\').replace(/\\(/g, '\\\\(').replace(/\\)/g, '\\\\)');
  const contents = pages.map((units, p) => {
    const ops = []; if (cfg.header && p + 1 >= (cfg.headerFromPage || 1)) ops.push('BT /F1 10 Tf 72 770 Td (' + esc(cfg.header) + ') Tj ET');
    let y = 720; for (const u of units) for (const line of wrap(u)) { ops.push('BT /F1 12 Tf 72 ' + y + ' Td (' + esc(line) + ') Tj ET'); y -= 14; }
    if (cfg.footer) ops.push('BT /F1 10 Tf 72 40 Td (' + esc('Page ' + (p + 1) + ' of ' + pages.length) + ') Tj ET');
    return ops.join('\\n');
  });
  const objs = []; objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'; objs[2] = '<< /Type /Pages /Kids [' + contents.map((_, i) => (4 + i * 2) + ' 0 R').join(' ') + '] /Count ' + contents.length + ' >>'; objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /' + ((cfg.fonts && cfg.fonts[0]) || 'Helvetica') + ' >>';
  contents.forEach((s, i) => { objs[4 + i * 2] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (5 + i * 2) + ' 0 R >>'; objs[5 + i * 2] = '<< /Length ' + s.length + ' >>\\nstream\\n' + s + '\\nendstream'; });
  for (const f of (cfg.fonts || []).slice(1)) objs.push('<< /Type /Font /Subtype /TrueType /BaseFont /' + f + ' >>');   // (fonts a real converter would embed, named only: the font check reads the names)
  let pdf = '%PDF-1.4\\n'; const offs = []; for (let i = 1; i < objs.length; i++) { offs[i] = pdf.length; pdf += i + ' 0 obj\\n' + objs[i] + '\\nendobj\\n'; }
  const xref = pdf.length; pdf += 'xref\\n0 ' + objs.length + '\\n0000000000 65535 f \\n' + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \\n').join('');
  return pdf + 'trailer\\n<< /Size ' + objs.length + ' /Root 1 0 R >>\\nstartxref\\n' + xref + '\\n%%EOF\\n';
};
if (cfg.delayMs) setTimeout(run, cfg.delayMs); else run();
`;

const FC_SCRIPT = (nodePath: string): string => `#!${nodePath}
const fs = require('fs'), path = require('path');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'fake-fc.json'), 'utf8'));
const name = process.argv[process.argv.length - 1];
fs.appendFileSync(path.join(__dirname, 'fc.log'), JSON.stringify({ name, FONTCONFIG_FILE: process.env.FONTCONFIG_FILE || null }) + '\\n');
const hit = Object.keys(cfg.map || {}).find((k) => k.toLowerCase() === name.toLowerCase());
process.stdout.write((hit ? cfg.map[hit] : cfg.default || name) + '\\n');
`;

/** Install the fake into `dir` (an existing temporary folder). The script path is `<dir>/soffice`. */
export function installFakeSoffice(dir: string, o: FakeOptions = {}): FakeSoffice {
  const fflate = createRequire(import.meta.url).resolve('fflate'); const bin = path.join(dir, 'soffice');
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(bin, SCRIPT(process.execPath, fflate), { mode: 0o755 }); fs.chmodSync(bin, 0o755);
  const set = (n: FakeOptions): void => { fs.writeFileSync(path.join(dir, 'fake-soffice.json'), JSON.stringify(n)); };
  set(o);
  const calls = (): FakeCall[] => { try { return fs.readFileSync(path.join(dir, 'calls.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  return { bin, dir, set, pidFile: path.join(dir, 'hang.pid'), calls, files: () => calls().reduce((n, c) => n + c.inputs, 0), pids: () => { try { return fs.readFileSync(path.join(dir, 'hang.pid'), 'utf8').split('\n').filter(Boolean).map(Number); } catch { return []; } } };
}

/** A fake `fc-match` in `dir`: prints the family `map` gives for the name asked (the default for the rest, `DejaVu Sans` unless said otherwise), and logs the name and the FONTCONFIG_FILE it ran with. */
export function installFakeFcMatch(dir: string, map: Record<string, string> = {}, fallback = 'DejaVu Sans'): FakeFc {
  const bin = path.join(dir, 'fc-match'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(bin, FC_SCRIPT(process.execPath), { mode: 0o755 }); fs.chmodSync(bin, 0o755);
  const set = (m: Record<string, string>, f = fallback): void => { fs.writeFileSync(path.join(dir, 'fake-fc.json'), JSON.stringify({ map: m, default: f })); }; set(map);
  return { bin, set, calls: () => { try { return fs.readFileSync(path.join(dir, 'fc.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } } };
}
