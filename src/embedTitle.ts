// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** 0.13.0: the title of the document a passage is from, sent with it by `provider: "gemini"`: the title the library's `metadata` block read, else the `title:` of the file's front matter, else (0.13.1) the document's first
 *  heading (a Markdown file's first `# ` heading, else the first heading the chunker recorded for the file; not for a spreadsheet, whose headings are sheet names), else the file's name without its ending and without a
 *  trailing hash-like part. A title is not part of a passage's key: one that changes while the passage does not is sent again only by `index --force`. Read at `index` time only. */
import fs from 'node:fs';
import path from 'node:path';
import type { Chunk } from './chunk.js';
import { frontMatterLines, isMarkdownExt, markdownLines } from './mdHygiene.js';
import { metaView } from './metaStore.js';

/** The `title:` of a Markdown file's front matter, without its quotes; undefined = none (or one written over several lines). */
export function frontMatterTitle(file: string): string | undefined {
  if (!isMarkdownExt(path.extname(file).toLowerCase())) return undefined;
  let lines: string[]; try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { return undefined; }
  for (const l of lines.slice(1, frontMatterLines(lines))) {
    const m = /^title[ \t]*:[ \t]*(.*?)[ \t]*$/i.exec(l); if (!m) continue;
    const v = m[1]!.replace(/^(["'])(.*)\1$/, '$2').trim(); return v && !/^[|>][+-]?$/.test(v) ? v : undefined;
  }
  return undefined;
}

/** The first level-1 (`# `) heading of a Markdown file as a reader sees it: not in front matter, a comment or a fenced block. */
export function firstMarkdownHeading(file: string): string | undefined {
  if (!isMarkdownExt(path.extname(file).toLowerCase())) return undefined;
  let lines: string[]; try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { return undefined; }
  let fence: string | null = null;
  for (const l of markdownLines(lines)) {
    if (l === null) continue;
    if (fence !== null) { if (l.trim().startsWith(fence) && /^(`+|~+)$/.test(l.trim())) fence = null; continue; }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(l); if (open) { fence = open[1]!; continue; }
    const h = /^#[ \t]+(.*)$/.exec(l); if (h) { const t = plainHeading(h[1]!); if (t) return t; }
  }
  return undefined;
}

/** A heading as words: no closing `#`s, anchors, `{#id}`, link addresses, emphasis or code marks. */
function plainHeading(h: string): string {
  return h.replace(/[ \t]+#+[ \t]*$/, '').replace(/<\/?[a-z][^<>]*>/gi, '').replace(/\{#[^{}]*\}/g, '').replace(/!?\[([^\[\]]*)\]\([^()]*\)/g, '$1').replace(/\*\*|`/g, '').replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$)/g, '$1$2').replace(/\s+/g, ' ').trim();
}

const UUID_TAIL = /(?:[ \t._-]+|[ \t]*[(\[])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[)\]]?$/i;
/** A run of 8 or more hex digits that holds both a digit and a letter, set off from the name: a date (`20250131`) and a word (`deadbeef`) are not one. */
const HEX_TAIL = /(?:[ \t._-]+|[ \t]*[(\[])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}[)\]]?$/i;
/** A file's name without its ending and without one trailing hash-like part (an id an export or a copy put there). A name that would be left empty stays. */
export function titleFromName(file: string): string {
  const stem = path.basename(file, path.extname(file));
  const cut = (UUID_TAIL.test(stem) ? stem.replace(UUID_TAIL, '') : stem.replace(HEX_TAIL, '')).trim();
  return cut || stem;
}

/** A function from a passage to the title of its document, for one `index` run. `chunks`: the library's passages, for the first heading recorded per file. */
export function documentTitles(storeDir: string, corpusId: string, chunks: readonly Chunk[] = []): (c: Chunk) => string {
  const docs = metaView(storeDir, corpusId)?.docs; const seen = new Map<string, string>(); const headings = new Map<string, string>();
  for (const c of chunks) {
    const file = c.loc?.src ?? c.file; if (headings.has(file) || c.loc?.sheet !== undefined) continue;
    const h = plainHeading(c.loc?.headingPath?.[0] ?? c.heading.split(' › ')[0] ?? ''); if (h) headings.set(file, h);
  }
  return (c) => {
    const file = c.loc?.src ?? c.file; let t = seen.get(file);
    if (t === undefined) { t = docs?.get(file)?.title?.trim() || frontMatterTitle(file) || firstMarkdownHeading(file) || headings.get(file) || titleFromName(file); seen.set(file, t); }
    return t;
  };
}
