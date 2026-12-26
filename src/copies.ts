// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** ONE DOCUMENT, ONE HIT (0.14.4): a search result list shows a text file and its PDF copy once. It works on the finished list only: nothing about the ranking, the passages an answer reads or what is embedded changes.
 *  Two files are one document only when the librarian KNOWS it: one library, a text file and a PDF, the same `doc_id` and the same `revision` in their metadata, and the SAME TEXT once layout is set aside (`comparedText`;
 *  the threshold is identity: one character of difference and both are listed). Anything that leaves part of the PDF unread keeps both. */
import fs from 'node:fs';
import path from 'node:path';
import { storeRoot, type LibrarianConfig } from './config.js';
import type { Hit } from './retrieve.js';
import { indexPath, readIndexFile, type IndexFile } from './store.js';

const TEXT_COPIES: ReadonlySet<string> = new Set(['.md', '.mdx', '.markdown', '.txt']);
const MAX_COMPARED = 1024 * 1024;
const LIGATURES: Readonly<Record<string, string>> = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl' };
/** A horizontal rule, the rule row of a table, a line that is only a page number: layout. */
const RULE_LINE = /^[ \t]*(?:[-*_=][ \t]*){3,}$/;
const TABLE_RULE = /^[ \t|:-]+$/;
const PAGE_NUMBER = /^[ \t]*(?:page|pg\.?)[ \t]*\d{1,4}(?:[ \t]*(?:of|\/)[ \t]*\d{1,4})?[ \t]*$/i;
const PAGE_MARK = /^<!-- p:(?:\d+|-) -->$/;

/** The text of a file with its layout set aside, as two copies are compared: heading marks, bullet marks, rules, table pipes (an empty cell stays a cell), bold and code marks, Markdown's backslashes, ligatures, page marks and
 *  page-number lines, and every run of blanks and line breaks as one space. Every letter, figure, sign and punctuation mark of the words stays, and so does upper and lower case. */
export function comparedText(text: string, pdf = false): string {
  const out: string[] = [];
  for (let line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (pdf && (PAGE_MARK.test(line.trim()) || PAGE_NUMBER.test(line.trim()))) continue;
    if (RULE_LINE.test(line) || (line.includes('|') && TABLE_RULE.test(line))) continue;
    line = line.replace(/`/g, '').replace(/(?<![\p{L}\p{N}])(\*\*|__)(?=\S)(.{0,300}?\S)\1(?![\p{L}\p{N}])/gu, '$2').replace(/^[ \t]{0,3}#{1,6}[ \t]+/, '').replace(/^[ \t]*(?:[•▪◦‣][ \t]*|[-*+][ \t]+(?=\p{L}))/u, '')
      .replace(/\|(?=[ \t]*\|)/g, '| ∅ ').replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, '$1').replace(/\|/g, ' ');
    out.push(line);
  }
  return out.join(' ').replace(/[ﬀ-ﬄ]/g, (c) => LIGATURES[c]!).normalize('NFC').replace(/\s+/g, ' ').trim();
}

function fromTextFile(file: string): string | undefined {
  try { return fs.statSync(file).size > MAX_COMPARED ? undefined : comparedText(fs.readFileSync(file, 'utf8')); } catch { return undefined; }
}
/** The extracted text of a PDF, only when ALL of the file was read and it is what the index holds. A PDF with a running header or footer is left alone: the extractor keeps such a line once, so what differs on other pages
 *  is not in the text. */
function fromPdf(index: IndexFile | null, file: string): string | undefined {
  const e = index?.files[file]; if (!e?.mirror || e.status !== 'ok' || e.textTruncated || e.pageRead || e.pages?.noText || e.pages?.sparse || e.pages?.cut) return undefined;
  try {
    const st = fs.statSync(file); if (st.mtimeMs !== e.mtimeMs || st.size !== e.size || fs.statSync(e.mirror).size > MAX_COMPARED) return undefined;
    const text = fs.readFileSync(e.mirror, 'utf8'); return /Header\/footer: /.test(text) ? undefined : comparedText(text, true);
  } catch { return undefined; }
}

const documentOf = (h: Hit): string => `${h.corpus}\u0000${h.rel}`;
/** The list with each PDF copy folded into its text file: the text file's passages stay (the best of them takes the best place either file had) and say `copies`; the PDF's passages leave. A file whose twin is not in the list
 *  stays as it is, so no document leaves a list. */
export function oneHitPerDocument(hits: Hit[], cfg: LibrarianConfig, env: NodeJS.ProcessEnv = process.env): Hit[] {
  // the files of the list that say they are one document: the same library, document number and revision
  const claimed = new Map<string, { texts: Map<string, Hit>; pdfs: Map<string, Hit> }>();
  for (const h of hits) {
    const id = h.meta?.doc_id; const revision = h.meta?.revision; if (typeof id !== 'string' || typeof revision !== 'string' || !id.trim() || !revision) continue;
    const ext = path.extname(h.file).toLowerCase(); const side = ext === '.pdf' ? 'pdfs' as const : TEXT_COPIES.has(ext) ? 'texts' as const : undefined; if (!side) continue;
    const key = JSON.stringify([h.corpus, id.trim().toUpperCase(), revision]);
    const group = claimed.get(key) ?? claimed.set(key, { texts: new Map(), pdfs: new Map() }).get(key)!;
    if (!group[side].has(documentOf(h))) group[side].set(documentOf(h), h);
  }
  const into = new Map<string, string>(); const copies = new Map<string, string[]>(); const indexes = new Map<string, IndexFile | null>(); const read = new Map<string, string | undefined>();
  const textOf = (h: Hit, pdf: boolean): string | undefined => {
    if (!read.has(h.file)) {
      if (pdf && !indexes.has(h.corpus)) indexes.set(h.corpus, readIndexFile(indexPath(storeRoot(cfg, env), h.corpus)));
      read.set(h.file, pdf ? fromPdf(indexes.get(h.corpus)!, h.file) : fromTextFile(h.file));
    }
    return read.get(h.file);
  };
  for (const { texts, pdfs } of claimed.values()) {
    if (!texts.size) continue;
    for (const [pdfKey, pdf] of pdfs) {
      const a = textOf(pdf, true); if (!a) continue;
      for (const [textKey, text] of texts) if (textOf(text, false) === a) { into.set(pdfKey, textKey); const l = copies.get(textKey) ?? copies.set(textKey, []).get(textKey)!; l.push(pdf.rel); break; }
    }
  }
  if (!into.size) return hits;
  const best = new Map<string, Hit>(); for (const h of hits) if (copies.has(documentOf(h)) && !best.has(documentOf(h))) best.set(documentOf(h), h);
  const out: Hit[] = []; const placed = new Set<Hit>();
  const put = (h: Hit): void => { if (placed.has(h)) return; placed.add(h); const also = copies.get(documentOf(h)); out.push(also ? { ...h, copies: [...also] } : h); };
  for (const h of hits) {
    const folded = into.get(documentOf(h)); const target = folded ?? (copies.has(documentOf(h)) ? documentOf(h) : undefined);
    if (target) put(best.get(target)!);
    if (!folded) put(h);
  }
  return out.map((h, i) => ({ ...h, n: i + 1 }));
}
