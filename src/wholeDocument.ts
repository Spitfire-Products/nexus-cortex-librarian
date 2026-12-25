// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** THE WHOLE DOCUMENT OF A PASSAGE, for the redaction rules: what they mask in a passage is what they mask in it on its own AND what they mask in its lines when the whole document is read (redact/within.ts). Two forms of
 *  the document are used, both as needed: the file the passages were cut from (the source file, or the text copy of an extracted document), read again; and the stored passages put together, when the file is gone or no
 *  longer holds every one of them. No index format of its own: an index of an earlier version is covered as it is. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { stripHtml, type Chunk } from './chunk.js';
import type { Within } from './redact/index.js';

/** a hit carries where its passage came from, for the redaction rules */
export const WHOLE = Symbol.for('nexus-librarian.whole');
export interface PassageOf { chunks: Chunk[]; chunk: Chunk }

interface Doc { readonly text: string; toJSON(): { sha: string } }
const doc = (text: string): Doc => { let sha: string | undefined; return { text, toJSON: () => ({ sha: (sha ??= crypto.createHash('sha1').update(text).digest('hex')) }) }; };
interface File { passages: Chunk[]; read?: Map<Chunk, Within[]> }
const libraries = new WeakMap<Chunk[], Map<string, File>>();

/** The file of the passages as it is on disk now, read as the splitter read it; undefined when it cannot be read. */
function onDisk(file: string): string | undefined {
  try {
    const raw = fs.readFileSync(file, 'utf8'); const ext = path.extname(file).toLowerCase();
    return (ext === '.html' || ext === '.htm' ? stripHtml(raw) : raw).replace(/\r\n/g, '\n');
  } catch { return undefined; }
}

function read(passages: Chunk[]): Map<Chunk, Within[]> {
  const out = new Map<Chunk, Within[]>();
  const file = onDisk(passages[0]!.file);
  // (one passage that is the whole file: the passage's own reading is the whole reading)
  if (file !== undefined && passages.length === 1 && file.trim() === passages[0]!.text) return out;
  const froms = new Map<Chunk, number>(); let complete = file !== undefined;
  if (file !== undefined) {
    const starts = [0]; for (let i = file.indexOf('\n'); i >= 0; i = file.indexOf('\n', i + 1)) starts.push(i + 1);
    for (const c of passages) { const from = starts[c.start - 1] ?? 0; froms.set(c, from); if (complete && !file.slice(from, from + 2 * c.text.length + 4096).includes(c.text)) complete = false; }
    const whole = doc(file); for (const c of passages) out.set(c, [{ document: whole, from: froms.get(c)! }]);
  }
  // the file is gone, or does not hold every passage as it is (changed since the index was built; lines the splitter left out): the passages put together are read too
  if (!complete && passages.length > 1) {
    const together = doc(passages.map((c) => c.text).join('\n\n')); let at = 0;
    for (const c of passages) { const have = out.get(c); const own: Within = { document: together, from: at, rebuilt: true }; if (have) have.push(own); else out.set(c, [own]); at += c.text.length + 2; }
  }
  return out;
}

/** `chunks`: the library's passages in the order the index holds them. undefined = the passage is all there is to read. */
export function withinOf(chunks: Chunk[], chunk: Chunk): Within[] | undefined {
  let files = libraries.get(chunks);
  if (!files) {
    libraries.set(chunks, (files = new Map()));
    for (const c of chunks) { const f = files.get(c.file); if (f) f.passages.push(c); else files.set(c.file, { passages: [c] }); }
  }
  const f = files.get(chunk.file); if (!f) return undefined;
  return (f.read ??= read(f.passages)).get(chunk);
}
