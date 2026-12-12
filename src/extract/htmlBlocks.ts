// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** Turns the semantic HTML mammoth produces (h1-h6, p, ul/ol/li, table, footnote list) into blocks. A tiny tolerant tree builder, not a general HTML parser: the input is machine-generated and is never executed or fetched. */
import type { Block } from './types.js';
import { decodeEntities } from './xmlUtil.js';
import { renderTable } from './tableRender.js';

interface El { tag: string; attrs: Record<string, string>; kids: Array<El | string> }
const VOID = new Set(['br', 'img', 'hr', 'meta', 'link', 'input']);

function parse(html: string): El {
  const root: El = { tag: '#root', attrs: {}, kids: [] }; const stack: El[] = [root];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<!--[\s\S]*?-->|([^<]+|<)/g; let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { stack[stack.length - 1]!.kids.push(decodeEntities(m[4])); continue; }
    if (m[2] === undefined) continue;   // comment
    const tag = m[2].toLowerCase();
    if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i]!.tag === tag) { stack.length = i; break; } continue; }
    const attrs: Record<string, string> = {}; const ar = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let a: RegExpExecArray | null;
    while ((a = ar.exec(m[3] ?? ''))) attrs[a[1]!.toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? '');
    const el: El = { tag, attrs, kids: [] }; stack[stack.length - 1]!.kids.push(el);
    if (!VOID.has(tag) && !(m[3] ?? '').trimEnd().endsWith('/')) stack.push(el);
  }
  return root;
}

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
function inline(el: El | string, skipLists = false): string {
  if (typeof el === 'string') return el;
  if (el.tag === 'br') return ' ';
  if (skipLists && (el.tag === 'ul' || el.tag === 'ol')) return '';
  const sep = ['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(el.tag) ? ' ' : '';
  return sep + el.kids.map((k) => inline(k, skipLists)).join('') + sep;
}
const text = (el: El, skipLists = false): string => clean(inline(el, skipLists));

export interface HtmlItem { block: Block; /** First words of the block, used to find the matching paragraph in word/document.xml. */ key: string }

/** Convert mammoth HTML to blocks (anchors carry the running heading path). */
export function htmlToBlocks(html: string): HtmlItem[] {
  const items: HtmlItem[] = []; const trail: string[] = [];
  const path = (): string[] => trail.filter(Boolean);
  const add = (block: Block, key = ''): void => { items.push({ block, key }); };

  const listItems = (list: El, depth: number, ordered: boolean, out: string[]): void => {
    for (const li of list.kids) {
      if (typeof li === 'string' || li.tag !== 'li') continue;
      const t = text(li, true); if (t) out.push('  '.repeat(depth) + t);
      for (const k of li.kids) if (typeof k !== 'string' && (k.tag === 'ul' || k.tag === 'ol')) listItems(k, depth + 1, k.tag === 'ol', out);
    }
    void ordered;
  };
  const isFootnoteList = (el: El): boolean => el.kids.some((k) => typeof k !== 'string' && k.tag === 'li' && /footnote|endnote/i.test(k.attrs['id'] ?? ''));

  const visit = (el: El): void => {
    for (const k of el.kids) {
      if (typeof k === 'string') { const t = clean(k); if (t) add({ kind: 'para', text: t, anchor: { headingPath: path() } }, t); continue; }
      const m = /^h([1-6])$/.exec(k.tag);
      if (m) {
        const level = Number(m[1]) as 1 | 2 | 3 | 4 | 5 | 6; const t = text(k); if (!t) continue;
        trail.length = level - 1; trail[level - 1] = t;
        add({ kind: 'heading', level, text: t, anchor: { headingPath: path() } }, t); continue;
      }
      if (k.tag === 'p') { const t = text(k); if (t) add({ kind: 'para', text: t, anchor: { headingPath: path() } }, t); continue; }
      if (k.tag === 'ul' || k.tag === 'ol') {
        if (isFootnoteList(k)) {
          for (const li of k.kids) if (typeof li !== 'string' && li.tag === 'li') { const t = clean(text(li).replace(/↑/g, '')); if (t) add({ kind: 'note', text: 'Footnote: ' + t, anchor: { headingPath: path() } }); }
          continue;
        }
        const out: string[] = []; listItems(k, 0, k.tag === 'ol', out);
        if (out.length) add({ kind: 'list', items: out, ordered: k.tag === 'ol', anchor: { headingPath: path() } }, out[0]!.trim());
        continue;
      }
      if (k.tag === 'table') {
        const grid: string[][] = [];
        const rows: El[] = []; const collect = (e: El): void => { for (const c of e.kids) if (typeof c !== 'string') { if (c.tag === 'tr') rows.push(c); else if (['thead', 'tbody', 'tfoot'].includes(c.tag)) collect(c); } };
        collect(k);
        rows.forEach((r) => {
          const cells = r.kids.filter((c): c is El => typeof c !== 'string' && (c.tag === 'td' || c.tag === 'th'));
          grid.push(cells.map((c) => text(c)));
        });
        if (!grid.length) continue;
        const cols = Math.max(...grid.map((r) => r.length));
        // a Word table's first row is treated as its header (mammoth marks real header rows with <th>, many tables have none)
        const first = grid.flat().find((c) => c) ?? '';
        add({ kind: 'table', markdown: renderTable(grid, true), rows: grid.length, cols, grid, header: true, anchor: { headingPath: path() } }, first);
        continue;
      }
      visit(k);   // div, blockquote, section ...
    }
  };
  visit(parse(html));
  return items;
}
