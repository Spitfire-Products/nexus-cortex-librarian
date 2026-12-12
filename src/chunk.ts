// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Heading-aware chunking: a section is a chunk; a long section splits on paragraph boundaries (≤ maxChars). Keeps file line ranges so a citation can point at the lines. */
export interface Chunk { id: string; file: string; heading: string; start: number; end: number; text: string; }

const MAX = 1200;
const MD_HEADING = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;
const ADOC_HEADING = /^(={1,6})\s+(.*\S)\s*$/;   // AsciiDoc `= Title`, `== Section` (a set-up corpus can hold .adoc files)

function stripHtml(src: string): string {
  return src.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, l, t) => '\n' + '#'.repeat(Number(l)) + ' ' + String(t).replace(/<[^>]+>/g, '') + '\n')
    .replace(/<\/(p|div|li|tr|br)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ');
}

export function chunkText(file: string, raw: string, ext = '.md', maxChars = MAX): Chunk[] {
  const src = ext === '.html' || ext === '.htm' ? stripHtml(raw) : raw;
  const lines = src.split(/\r?\n/); const out: Chunk[] = []; const trail: string[] = [];
  let buf: string[] = []; let start = 1; let heading = '';
  const flush = (endLine: number): void => {
    const text = buf.join('\n').trim(); buf = [];
    if (text.length < 20) { start = endLine + 1; return; }
    // long section → paragraph packs
    const paras = text.split(/\n{2,}/); let cur = ''; let curStart = start; let used = 0;
    const push = (): void => { if (cur.trim()) out.push({ id: '', file, heading, start: curStart, end: Math.min(endLine, curStart + cur.split('\n').length - 1 + used), text: cur.trim() }); };
    for (const p of paras) {
      if (cur && cur.length + p.length + 2 > maxChars) { push(); used += cur.split('\n').length + 1; curStart = start + used; cur = ''; }
      cur = cur ? cur + '\n\n' + p : p;
    }
    push(); start = endLine + 1;
  };
  lines.forEach((line, i) => {
    const m = (ext === '.adoc' ? ADOC_HEADING : MD_HEADING).exec(line);
    if (m) { flush(i); const depth = m[1]!.length; trail.length = depth - 1; trail[depth - 1] = m[2]!.trim(); heading = trail.filter(Boolean).join(' › '); }
    buf.push(line);
  });
  flush(lines.length);
  return out.map((c, n) => ({ ...c, id: file + '#' + n }));
}
