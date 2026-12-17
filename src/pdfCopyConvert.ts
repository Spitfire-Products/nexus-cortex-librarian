// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The converter side of the PDF copies: find LibreOffice, ask its version, and render ONE Word file to a PDF.
 *
 *  How a file is rendered (the same call the client check script `scripts/check-soffice.mjs` makes):
 *    soffice --headless --norestore --nologo --nodefault --nofirststartwizard -env:UserInstallation=file://<fresh profile> --convert-to pdf --outdir <fresh out> <copy of file 1> <copy of file 2> ...
 *  - a BATCH: the changed Word files of a library go through ONE soffice process in chunks of at most 25 (a cold start of LibreOffice costs seconds; a batch pays it once). If the batch process fails or times out, the files of that chunk are tried ONE BY ONE, so a single bad document cannot take down the rest; a file whose output is missing after a batch that ended well is retried alone too;
 *  - an argument list, never a shell; the converter runs in its OWN PROCESS GROUP, killed as a whole when the time limit passes (the `soffice` command is a wrapper around `soffice.bin`: killing only the wrapper would leave the real process running);
 *  - the Word file is COPIED into a fresh temporary folder first and converted from the copy: the library's folder is never written to (LibreOffice drops a lock file beside the file it opens) and an odd file name cannot confuse the command line;
 *  - a fresh profile folder for every file (a shared profile makes the second start wait on the first one's lock), removed afterwards together with the rest of the temporary folder;
 *  - macros are never run (a headless conversion does not run document macros by default);
 *  - the package makes no network call; the converter gets the caller's environment (PATH, HOME, LANG, TMPDIR, FONTCONFIG_FILE, FONTCONFIG_PATH ... all kept) minus the variables `converterEnv` strips.
 *  What the converter printed is kept (the end of it, shortened) for the one-line reason of a failure. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type SofficeFound = { ok: true; path: string; via: 'configured' | 'PATH' | 'install place' } | { ok: false; reason: string };

const isRunnable = (p: string): boolean => { try { if (!fs.statSync(p).isFile()) return false; fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } };
/** The first runnable file called `name` on the PATH of `env`. */
export function onPath(name: string, env: NodeJS.ProcessEnv): string | undefined {
  const dirs = String(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
  const names = process.platform === 'win32' ? [name + '.exe', name + '.com', name + '.cmd', name] : [name];
  for (const d of dirs) for (const n of names) { const p = path.join(d, n); if (isRunnable(p)) return p; }
  return undefined;
}
/** The usual places LibreOffice installs to when it is not on PATH (macOS, Windows, Linux packages and the vendor's /opt folders). */
export function installPlaces(): string[] {
  const out: string[] = [];
  if (process.platform === 'darwin') out.push('/Applications/LibreOffice.app/Contents/MacOS/soffice');
  else if (process.platform === 'win32') for (const base of [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)']) if (base) out.push(path.join(base, 'LibreOffice', 'program', 'soffice.exe'));
  else {
    out.push('/usr/bin/soffice', '/usr/local/bin/soffice', '/usr/lib/libreoffice/program/soffice', '/usr/lib64/libreoffice/program/soffice', '/snap/bin/libreoffice', '/var/lib/flatpak/exports/bin/org.libreoffice.LibreOffice');
    try { for (const e of fs.readdirSync('/opt').sort().reverse()) if (/^libreoffice/i.test(e)) out.push(path.join('/opt', e, 'program', 'soffice')); } catch { /* no /opt */ }
  }
  return out;
}
/** Where the converter is: the configured path (or command name), else `soffice` then `libreoffice` on PATH, else the usual install places. Nothing is run. */
export function findSoffice(settings: { soffice?: string }, env: NodeJS.ProcessEnv = process.env): SofficeFound {
  if (settings.soffice) {
    const s = settings.soffice;
    if (/[\\/]/.test(s)) return isRunnable(s) ? { ok: true, path: s, via: 'configured' } : { ok: false, reason: 'the soffice path in the configuration does not exist or is not runnable' };
    const p = onPath(s, env); return p ? { ok: true, path: p, via: 'configured' } : { ok: false, reason: `"${s.slice(0, 40)}" (the soffice setting) is not on PATH` };
  }
  for (const n of ['soffice', 'libreoffice']) { const p = onPath(n, env); if (p) return { ok: true, path: p, via: 'PATH' }; }
  for (const p of installPlaces()) if (isRunnable(p)) return { ok: true, path: p, via: 'install place' };
  return { ok: false, reason: 'soffice (LibreOffice) was not found on PATH or in the usual install places' };
}

const oneLine = (s: string, n = 160): string => { const t = s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const versions = new Map<string, string | undefined>();
/** The converter's own version line (`LibreOffice 7.6.4.1 ...`), asked with `--version` and a short time limit; cached per binary (and its change time). Undefined when it did not answer. */
export function sofficeVersion(bin: string, env: NodeJS.ProcessEnv = process.env, timeoutMs = 5000): string | undefined {
  let mt = 0; try { mt = fs.statSync(bin).mtimeMs; } catch { return undefined; }
  const k = `${bin}|${mt}`; if (versions.has(k)) return versions.get(k);
  let profile: string | undefined;
  try {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-ver-'));
    const r = spawnSync(bin, ['--headless', '--norestore', '--nologo', '--nodefault', `-env:UserInstallation=${pathToFileURL(path.join(profile, 'profile')).href}`, '--version'], { encoding: 'utf8', timeout: timeoutMs, env, windowsHide: true, killSignal: 'SIGKILL' });
    const line = r.status === 0 ? oneLine(String(r.stdout ?? '').split(/\r?\n/).find((l) => l.trim()) ?? '', 100) : ''; const v = line || undefined;
    versions.set(k, v); return v;
  } catch { return undefined; } finally { if (profile) try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* temporary */ } }
}
export const resetSofficeVersions = (): void => { versions.clear(); };


/** Variables the converter does not get: proxy settings (the package and the converter make no network call) and anything whose name says it holds a secret (`KEY`, `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `CREDENTIAL`, `AUTH`). Everything else is passed through unchanged: PATH, HOME, LANG, LC_*, TMPDIR, XDG_*, FONTCONFIG_FILE, FONTCONFIG_PATH ... */
const PROXY_VAR = /^(?:https?_proxy|all_proxy|ftp_proxy|socks_proxy|no_proxy)$/i;
const SECRET_VAR = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;
/** The environment the converter and the font check run in: the caller's, without the stripped variables, and with FONTCONFIG_FILE set from the `fontconfig` setting when there is one. */
export function converterEnv(env: NodeJS.ProcessEnv, fontconfig?: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) { if (v === undefined || PROXY_VAR.test(k) || SECRET_VAR.test(k)) continue; out[k] = v; }
  if (fontconfig) out['FONTCONFIG_FILE'] = fontconfig;
  return out;
}

export interface ConvertResult { ok: boolean; /** the PDF (ok only) */ pdf?: Uint8Array; /** one line (failure only) */ reason?: string; ms: number; timedOut?: boolean; /** how it was made: in a batch, or alone (a batch that failed is retried one by one) */ via?: 'batch' | 'single' }
export const MAX_COPY_BYTES = 300 * 1024 * 1024;
/** Most files in one soffice process, and the longest a batch may run (the per-file limit summed, capped). */
export const BATCH_MAX = 25; export const BATCH_CAP_SEC = 30 * 60;

interface Proc { code: number | null; signal: NodeJS.Signals | null; timedOut: boolean; out: string; error?: string }
/** Run the converter once over `inputs`; the whole process group is killed when `seconds` pass. */
function runProc(bin: string, args: string[], seconds: number, env: NodeJS.ProcessEnv): Promise<Proc> {
  return new Promise<Proc>((resolve) => {
    let out = ''; let timedOut = false; let done = false;
    const add = (b: Buffer): void => { if (out.length < 4000) out += b.toString('utf8'); };
    let child: ReturnType<typeof spawn>;
    try { child = spawn(bin, args, { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], env, windowsHide: true, shell: false }); }
    catch (e) { resolve({ code: null, signal: null, timedOut: false, out, error: (e as Error).message }); return; }
    const kill = (): void => {
      const pid = child.pid; if (!pid) return;
      try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }); else process.kill(-pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
    };
    const finish = (code: number | null, signal: NodeJS.Signals | null, error?: string): void => { if (done) return; done = true; clearTimeout(timer); resolve({ code, signal, timedOut, out, ...(error ? { error } : {}) }); };
    // the time limit: the whole process group is killed; if the pipes still do not close (a process that left the group), the run is given up on a few seconds later
    const timer = setTimeout(() => { timedOut = true; kill(); setTimeout(() => finish(null, 'SIGKILL'), 3000).unref?.(); }, Math.max(1, seconds) * 1000);
    child.stdout?.on('data', add); child.stderr?.on('data', add);
    child.on('error', (e) => finish(null, null, e.message));
    child.on('close', (code, signal) => finish(code, signal));
  });
}

/** One soffice process over these files; per file the PDF it wrote or why there is none. `proc` says how the process ended. */
async function runOnce(bin: string, files: string[], o: { timeoutSec: number; env?: NodeJS.ProcessEnv }): Promise<{ proc: Proc; results: ConvertResult[] }> {
  const t0 = Date.now(); const env = o.env ?? process.env; let work: string | undefined; const n = files.length;
  const mk = (reason: string, extra: Partial<ConvertResult> = {}): ConvertResult => ({ ok: false, reason: oneLine(work ? reason.split(work).join('<tmp>') : reason, 220), ms: Date.now() - t0, ...extra });
  const dead = (proc: Proc, reason: string, extra: Partial<ConvertResult> = {}): { proc: Proc; results: ConvertResult[] } => ({ proc, results: files.map(() => mk(reason, extra)) });
  const empty: Proc = { code: null, signal: null, timedOut: false, out: '' };
  try {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-pdf-')); const inDir = path.join(work, 'in'); const outDir = path.join(work, 'out'); const profile = path.join(work, 'profile');   // (a fresh profile for every process: two runs, in this process or two, never share one)
    fs.mkdirSync(inDir); fs.mkdirSync(outDir);
    const inputs: string[] = [];
    for (let i = 0; i < n; i++) {
      const ext = path.extname(files[i]!).toLowerCase() || '.docx'; const input = path.join(inDir, `document-${i + 1}${ext}`);
      try { fs.copyFileSync(files[i]!, input); } catch (e) { return dead(empty, 'the Word file could not be copied for the converter: ' + ((e as NodeJS.ErrnoException).code ?? 'error')); }
      inputs.push(input);
    }
    const args = ['--headless', '--norestore', '--nologo', '--nodefault', '--nofirststartwizard', `-env:UserInstallation=${pathToFileURL(profile).href}`, '--convert-to', 'pdf', '--outdir', outDir, ...inputs];
    const seconds = Math.min(BATCH_CAP_SEC, Math.max(1, o.timeoutSec) * n);
    const proc = await runProc(bin, args, seconds, env);
    const why = proc.error ? `the converter could not be started: ${proc.error}` : proc.timedOut ? `the converter did not finish in ${seconds} s and was stopped` : proc.code !== 0 ? `the converter exited with ${proc.signal ? 'signal ' + proc.signal : 'code ' + proc.code}${proc.out.trim() ? ': ' + oneLine(proc.out.split(/\r?\n/).filter((l) => l.trim()).slice(-2).join(' / '), 120) : ''}` : '';
    const results = inputs.map((input): ConvertResult => {
      const produced = path.join(outDir, path.basename(input).replace(/\.[^.]+$/, '') + '.pdf');
      if (!fs.existsSync(produced)) return mk(why || 'the converter finished but wrote no PDF', proc.timedOut ? { timedOut: true } : {});
      const size = fs.statSync(produced).size;
      if (size < 8) return mk('the converter wrote an empty file'); if (size > MAX_COPY_BYTES) return mk(`the PDF is larger than ${Math.round(MAX_COPY_BYTES / 1024 / 1024)} MB`);
      const pdf = new Uint8Array(fs.readFileSync(produced));
      if (!(pdf[0] === 0x25 && pdf[1] === 0x50 && pdf[2] === 0x44 && pdf[3] === 0x46)) return mk('the converter wrote a file that is not a PDF');
      return { ok: true, pdf, ms: Math.round((Date.now() - t0) / n), via: n > 1 ? 'batch' : 'single' };
    });
    return { proc, results };
  } catch (e) { return dead(empty, 'the conversion failed: ' + ((e as Error).message ?? String(e))); }
  finally { if (work) try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* temporary */ } }
}

/** Render one Word file to a PDF. Never throws: the result says what happened. */
export async function convertToPdf(bin: string, file: string, o: { timeoutSec: number; env?: NodeJS.ProcessEnv }): Promise<ConvertResult> {
  const r = await runOnce(bin, [file], o); return { ...r.results[0]!, via: 'single' };
}

/** Render these Word files (at most BATCH_MAX) in ONE soffice process. Per file: the PDF, or why there is none. If the process fails or times out, every file is tried alone; if it ended well but left a file without a PDF, that file is tried alone (so its own reason is the one recorded).
 *  Never throws; the results are in the order of `files`. */
export async function convertMany(bin: string, files: string[], o: { timeoutSec: number; env?: NodeJS.ProcessEnv }): Promise<ConvertResult[]> {
  if (files.length === 0) return [];
  if (files.length === 1) return [await convertToPdf(bin, files[0]!, o)];
  const first = await runOnce(bin, files, o); const ended = !first.proc.error && !first.proc.timedOut && first.proc.code === 0;
  const out: ConvertResult[] = [];
  for (let i = 0; i < files.length; i++) { const r = first.results[i]!; out.push(ended && r.ok ? r : await convertToPdf(bin, files[i]!, o)); }
  return out;
}
