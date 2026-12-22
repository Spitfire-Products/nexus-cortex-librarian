// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** 0.13.0: the title of the document a passage is from, sent with it by `provider: "gemini"`: the title the library's `metadata` block read, else the `title:` of the file's front matter, else the file's name without its
 *  ending. A title is not part of a passage's key: one that changes while the passage does not is sent again only by `index --force`. Read at `index` time only. */
import fs from 'node:fs';
import path from 'node:path';
import type { Chunk } from './chunk.js';
import { frontMatterLines, isMarkdownExt } from './mdHygiene.js';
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

/** A function from a passage to the title of its document, for one `index` run. */
export function documentTitles(storeDir: string, corpusId: string): (c: Chunk) => string {
  const docs = metaView(storeDir, corpusId)?.docs; const seen = new Map<string, string>();
  return (c) => {
    const file = c.loc?.src ?? c.file; let t = seen.get(file);
    if (t === undefined) { t = docs?.get(file)?.title?.trim() || frontMatterTitle(file) || path.basename(file, path.extname(file)); seen.set(file, t); }
    return t;
  };
}
