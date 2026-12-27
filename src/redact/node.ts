// COPIED from packages/redact/src/node.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** Reading the policy files (Node only). `NEXUS_REDACTION_POLICY` (a path) > `<home>/.cortex/redaction.policy.json` > the built-in defaults; `<cwd>/.cortex/redaction.policy.json` is read too and may only tighten.
 *  The home directory is a PARAMETER: this module never asks the system for it. A file that cannot be read or used gives a policy that refuses hosted requests; no message holds text of the file. */
import fs from 'node:fs';
import path from 'node:path';
import { buildPolicy, invalidPolicy, policyProblems, usesExtensions, type Policy, type PolicyFile } from './policy.js';

export const POLICY_ENV = 'NEXUS_REDACTION_POLICY';
export const POLICY_FILE_NAME = 'redaction.policy.json';
const MAX_BYTES = 1_000_000;

export interface LoadPolicyOptions { home: string; /** the project folder whose `.cortex/` file may tighten */ cwd?: string; env?: Readonly<Record<string, string | undefined>> }
export interface LoadedPolicy extends Policy { /** the files that were read */ files: string[] }

type Read = { file: PolicyFile; path: string } | { problem: string; extended?: true } | null;
function readPolicy(file: string, name: string, required: boolean): Read {
  let text: string;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { problem: `${name} is not a file` };
    if (st.size > MAX_BYTES) return { problem: `${name} is larger than 1 MB` };
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return required ? { problem: `${name} does not exist` } : null;
    return { problem: `${name} cannot be read (${code ?? 'error'})` };
  }
  let doc: unknown; try { doc = JSON.parse(text); } catch { return { problem: `${name} is not valid JSON` }; }   // (the parser's own message quotes the file: it is not kept)
  const problems = policyProblems(doc);
  return problems.length ? { problem: `${name}: ${problems.slice(0, 3).join('; ')}`, ...(usesExtensions(doc) ? { extended: true as const } : {}) } : { file: doc as PolicyFile, path: file };
}

export function loadPolicy(o: LoadPolicyOptions): LoadedPolicy {
  const env = o.env ?? {}; const named = env[POLICY_ENV]?.trim();
  const userPath = named ? path.resolve(o.cwd ?? '.', named) : o.home ? path.join(o.home, '.cortex', POLICY_FILE_NAME) : undefined;
  const user = userPath ? readPolicy(userPath, named ? `the file named by ${POLICY_ENV}` : 'the user policy file', !!named) : null;
  const projectPath = o.cwd ? path.join(o.cwd, '.cortex', POLICY_FILE_NAME) : undefined;
  const project = projectPath && (!userPath || path.resolve(projectPath) !== path.resolve(userPath)) ? readPolicy(projectPath, 'the project policy file', false) : null;
  for (const r of [user, project]) if (r && 'problem' in r) return { ...invalidPolicy(r.problem), ...(r.extended ? { extended: true as const } : {}), files: [] };
  const u = user as { file: PolicyFile; path: string } | null; const p = project as { file: PolicyFile; path: string } | null;
  return { ...buildPolicy(u?.file, p?.file), files: [...(u ? [u.path] : []), ...(p ? [p.path] : [])] };
}
