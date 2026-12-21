// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The files of the built-in embedder: the model folder (the weights file and `tokenizer.json`), their hashes, and the lookup of the ONNX runtime. Nothing here downloads anything, and nothing here loads the runtime:
 *  it only looks at what is on the disk, so `status` can say what is missing without paying for a model load. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalEmbedError } from './localBackend.js';

export const DEFAULT_MODEL_FILE = 'model_optimized.onnx';
export const TOKENIZER_FILE = 'tokenizer.json';
/** The runtime package, and the range the package was tested with (the peer dependency says the same). */
export const RUNTIME_PACKAGE = 'onnxruntime-node';
export const RUNTIME_RANGE = '~1.31.0';
/** The install line for the runtime: the variable stops the package from downloading a large GPU library this embedder never uses. */
export const runtimeInstallLine = (runtimeDir?: string): string => `ONNXRUNTIME_NODE_INSTALL=skip npm install ${runtimeDir ? `--prefix ${/\s/.test(runtimeDir) ? `"${runtimeDir}"` : runtimeDir} ` : ''}${RUNTIME_PACKAGE}@${RUNTIME_RANGE}`;

export interface FileFact { path: string; exists: boolean; bytes?: number }
export interface ModelFacts { modelDir: string; dirExists: boolean; model: FileFact; tokenizer: FileFact }
const fact = (p: string): FileFact => { try { const st = fs.statSync(p); return st.isFile() ? { path: p, exists: true, bytes: st.size } : { path: p, exists: false }; } catch { return { path: p, exists: false }; } };

/** What is in the model folder (a stat of two files). */
export function modelFacts(modelDir: string, modelFile: string): ModelFacts {
  let dirExists = false; try { dirExists = fs.statSync(modelDir).isDirectory(); } catch { /* not there */ }
  return { modelDir, dirExists, model: fact(path.join(modelDir, modelFile)), tokenizer: fact(path.join(modelDir, TOKENIZER_FILE)) };
}

/** The first thing wrong with the model folder, as an error with its one-line fix; null when both files are there. */
export function modelProblem(f: ModelFacts): LocalEmbedError | null {
  const modelFile = path.basename(f.model.path);
  if (!f.dirExists) return new LocalEmbedError('model-dir', `the model folder ${f.modelDir} does not exist`, `create ${f.modelDir} and copy ${modelFile} and ${TOKENIZER_FILE} into it`);
  const missing = [...(f.model.exists ? [] : [modelFile]), ...(f.tokenizer.exists ? [] : [TOKENIZER_FILE])];
  if (!missing.length) return null;
  return new LocalEmbedError(f.model.exists ? 'tokenizer' : 'model-file', `${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} missing from the model folder ${f.modelDir}`, `copy ${missing.join(' and ')} into ${f.modelDir}`);
}

// ---- hashes -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const memo = new Map<string, string>();
/** The sha256 of a file, read as a stream (a 200 MB model never sits in memory); remembered for the life of the process by path, size and change time. */
export async function sha256File(file: string): Promise<string> {
  const st = fs.statSync(file); const key = `${file}|${st.size}|${st.mtimeMs}`; const hit = memo.get(key); if (hit) return hit;
  const h = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => { const s = fs.createReadStream(file); s.on('data', (c) => h.update(c)); s.on('error', reject); s.on('end', () => resolve()); });
  const hex = h.digest('hex'); memo.set(key, hex); return hex;
}

// ---- the runtime ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export type RuntimeLocation =
  | { found: true; entry: string; packageDir: string; version: string; via: 'runtimeDir' | 'install' | 'cwd'; looked: string[] }
  | { found: false; looked: string[] };

function readPackage(dir: string): { entry: string; version: string } | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string; main?: string };
    if (j.name !== RUNTIME_PACKAGE || typeof j.version !== 'string') return null;
    const entry = path.join(dir, j.main ?? 'dist/index.js'); return fs.statSync(entry).isFile() ? { entry, version: j.version } : null;
  } catch { return null; }
}
/** Every `node_modules/<runtime>` from `start` up to the root of the file system (the way Node looks for a package). */
function ancestors(start: string): string[] { const out: string[] = []; let d = path.resolve(start); for (;;) { out.push(path.join(d, 'node_modules', RUNTIME_PACKAGE)); const up = path.dirname(d); if (up === d) break; d = up; } return out; }
const fromPath = (u: string): string => { try { return u.startsWith('file:') ? fileURLToPath(u) : u; } catch { return u; } };

/** Where the runtime package is, without loading it: in `<runtimeDir>/node_modules` (or `runtimeDir` itself when it is a node_modules folder), else on the way up from where the librarian is installed (`runtimeFrom`, default the
 *  folder of this file), else on the way up from the working folder. `looked` lists what was examined, for a message. */
export function locateRuntime(o: { runtimeDir?: string; cwd: string; runtimeFrom?: string }): RuntimeLocation {
  const looked: string[] = [];
  const tries: Array<{ via: 'runtimeDir' | 'install' | 'cwd'; dirs: string[]; label: string }> = [];
  if (o.runtimeDir) tries.push({ via: 'runtimeDir', dirs: [path.join(o.runtimeDir, 'node_modules', RUNTIME_PACKAGE), path.join(o.runtimeDir, RUNTIME_PACKAGE)], label: `runtimeDir ${o.runtimeDir}` });
  const installFrom = path.dirname(fromPath(o.runtimeFrom ?? import.meta.url)); tries.push({ via: 'install', dirs: ancestors(installFrom), label: `the librarian's own install (node_modules from ${installFrom} upward)` });
  tries.push({ via: 'cwd', dirs: ancestors(o.cwd), label: `the current project (node_modules from ${o.cwd} upward)` });
  for (const t of tries) {
    looked.push(t.label);
    for (const d of t.dirs) { const p = readPackage(d); if (p) return { found: true, entry: p.entry, packageDir: d, version: p.version, via: t.via, looked }; }
  }
  return { found: false, looked };
}

/** The error for a missing runtime, with the exact install line. */
export function runtimeMissing(loc: Extract<RuntimeLocation, { found: false }>, runtimeDir?: string): LocalEmbedError {
  return new LocalEmbedError('runtime', `the ONNX runtime (${RUNTIME_PACKAGE}) was not found; looked in: ${loc.looked.join('; ')}`, `run ${runtimeInstallLine(runtimeDir)}${runtimeDir ? '' : ' in the folder of your application, or set embedding.runtimeDir'}`);
}
