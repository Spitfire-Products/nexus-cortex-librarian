// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** XLSX / XLSM / XLTX / XLTM (Tier 0): an own reader over fflate (guarded) + fast-xml-parser (entities off). Cached values only; a formula without a cached value is emitted as formula text with a warning. Merged cells expand the top-left value, hidden sheets are indexed but flagged, rows are capped. vbaProject.bin is never parsed. */
import { ExtractError, type Block, type ExtractContext, type ExtractedDocument, type Extractor } from './types.js';
import { tick } from './util.js';
import { oneLine, readZipSafe } from './zipGuard.js';
import { arr, bytesToText, decodeEntities, makeParser, parseXml, textOf } from './xmlUtil.js';
import { a1, parseA1, parseRange, rangeText, renderTable } from './tableRender.js';

export const XLSX_EXTENSIONS = ['.xlsx', '.xlsm', '.xltx', '.xltm'];
const MAX_MERGE_CELLS = 20_000;

/** Excel's built-in date number formats, plus a test for custom ones. */
const BUILTIN_DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const isDateFormat = (code: string): boolean => /[ymdhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\.|_.|\*./g, ''));
function serialToIso(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 2958465) return String(n);
  const ms = Math.round((n - 25569) * 86400000); const d = new Date(ms);
  const iso = d.toISOString(); return Number.isInteger(n) ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
}

function sharedStrings(raw: Uint8Array | undefined, warn: (m: string) => void): string[] {
  if (!raw) return [];
  const doc = parseXml(bytesToText(raw), makeParser(), warn);
  return arr(doc?.sst?.si).map((si: any) => {
    const parts: string[] = [];
    if (si?.t !== undefined) parts.push(textOf(si.t));
    for (const r of arr(si?.r)) parts.push(textOf(r?.t));
    return parts.join('');
  });
}

function dateStyles(raw: Uint8Array | undefined, warn: (m: string) => void): Set<number> {
  const out = new Set<number>(); if (!raw) return out;
  const doc = parseXml(bytesToText(raw), makeParser(), warn); const st = doc?.styleSheet;
  const custom = new Map<number, string>(); for (const nf of arr(st?.numFmts?.numFmt)) custom.set(Number(nf['@_numFmtId']), decodeEntities(String(nf['@_formatCode'] ?? '')));
  arr(st?.cellXfs?.xf).forEach((xf: any, i: number) => {
    const id = Number(xf['@_numFmtId'] ?? 0);
    if (BUILTIN_DATE_IDS.has(id) || (custom.has(id) && isDateFormat(custom.get(id)!))) out.add(i);
  });
  return out;
}

/** Keep only the first `maxRows` rows of the sheetData text (a 64 MB sheet is not turned into a tree). Merged ranges are read from the untruncated text by the caller. */
function capRows(xml: string, maxRows: number): { xml: string; cut: boolean } {
  const re = /<row[\s>/]/g; let n = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) { if (++n > maxRows) return { xml: xml.slice(0, m.index) + '</sheetData></worksheet>', cut: true }; }
  return { xml, cut: false };
}

export const xlsxExtractor: Extractor = {
  id: 'xlsx-own', version: '1', tier: 0, extensions: XLSX_EXTENSIONS,
  sniff: (head) => head[0] === 0x50 && head[1] === 0x4b,
  available: () => ({ ok: true }),
  async extract(ctx: ExtractContext): Promise<ExtractedDocument> {
    const warnings: string[] = []; const warn = (m: string): void => { if (!warnings.includes(m)) warnings.push(m); };
    const entries = readZipSafe(ctx.bytes, { only: (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$|^\[Content_Types\]\.xml$|vbaProject\.bin$|^docProps\/core\.xml$/i.test(n) });
    if (!entries.has('[Content_Types].xml')) throw new ExtractError('corrupt', 'not an OOXML package (no [Content_Types].xml)');
    const wbRaw = entries.get('xl/workbook.xml'); if (!wbRaw) throw new ExtractError('corrupt', 'no xl/workbook.xml (not an Excel workbook)');
    if ([...entries.keys()].some((n) => /vbaProject\.bin$/i.test(n))) warn('macro project (vbaProject.bin) present: read as data only, never parsed or run');
    const parser = makeParser();
    let wb: any; let rels: any; let strings: string[]; let dateXf: Set<number>;
    try {
      wb = parseXml(bytesToText(wbRaw), parser, warn);
      rels = entries.has('xl/_rels/workbook.xml.rels') ? parseXml(bytesToText(entries.get('xl/_rels/workbook.xml.rels')!), parser, warn) : {};
      strings = sharedStrings(entries.get('xl/sharedStrings.xml'), warn); dateXf = dateStyles(entries.get('xl/styles.xml'), warn);
    } catch (e) { throw new ExtractError('corrupt', 'workbook could not be read: ' + oneLine(e)); }
    const target = new Map<string, string>();
    for (const r of arr(rels?.Relationships?.Relationship)) { let t = String(r['@_Target'] ?? ''); t = t.startsWith('/') ? t.slice(1) : 'xl/' + t; target.set(String(r['@_Id']), t.replace(/\/\.\//g, '/')); }

    const blocks: Block[] = []; const sheetNames: string[] = []; let truncated: ExtractedDocument['truncated']; let noCache = 0; let firstNoCache = '';
    const sheets = arr(wb?.workbook?.sheets?.sheet);
    for (const sh of sheets) {
      await tick();
      if (ctx.signal.aborted) { truncated = 'timeout'; warn('stopped at the per-file time limit: later sheets not read'); break; }
      const name = decodeEntities(String(sh['@_name'] ?? 'Sheet')); sheetNames.push(name);
      const hidden = sh['@_state'] === 'hidden' || sh['@_state'] === 'veryHidden';
      const part = target.get(String(sh['@_id'] ?? ''));
      const raw = part ? entries.get(part) : undefined;
      if (!raw) { warn(`sheet ${JSON.stringify(name)}: worksheet part missing`); continue; }
      if (hidden) warn(`sheet ${JSON.stringify(name)} is hidden (indexed, flagged)`);
      let xml = bytesToText(raw);
      const mergeText = /<mergeCells[\s\S]*?<\/mergeCells>/.exec(xml)?.[0] ?? '';
      const capped = capRows(xml, ctx.config.maxRows); xml = capped.xml;
      if (capped.cut) { truncated = truncated ?? 'maxRows'; warn(`sheet ${JSON.stringify(name)} cut at ${ctx.config.maxRows} rows`); }
      let doc: any; try { doc = parseXml(xml, parser, warn); } catch (e) { warn(`sheet ${JSON.stringify(name)} unreadable: ${oneLine(e)}`); continue; }

      const cells = new Map<number, Map<number, string>>();   // row -> col -> text
      const put = (r: number, c: number, v: string): void => { let row = cells.get(r); if (!row) cells.set(r, (row = new Map())); row.set(c, v); };
      for (const row of arr(doc?.worksheet?.sheetData?.row)) {
        let nextCol = 1; const rn = Number(row['@_r'] ?? 0);
        for (const c of arr(row?.c)) {
          const ref = parseA1(String(c['@_r'] ?? '')); const col = ref?.col ?? nextCol; const r = ref?.row ?? rn; nextCol = col + 1; if (!r) continue;
          const t = String(c['@_t'] ?? 'n'); const vRaw = c.v === undefined ? undefined : textOf(c.v);
          let val = '';
          if (t === 'inlineStr') val = arr(c.is?.t).map(textOf).join('') + arr(c.is?.r).map((x: any) => textOf(x?.t)).join('');
          else if (vRaw !== undefined && vRaw !== '') {
            if (t === 's') val = strings[Number(vRaw)] ?? '';
            else if (t === 'b') val = vRaw === '1' ? 'TRUE' : 'FALSE';
            else if (t === 'n' && dateXf.has(Number(c['@_s'] ?? -1)) && Number.isFinite(Number(vRaw))) val = serialToIso(Number(vRaw));
            else val = vRaw;   // n, str, e, d: the cached value as written
          } else if (c.f !== undefined) {
            const f = textOf(c.f); val = f ? '=' + f : '(formula)'; noCache++; if (!firstNoCache) firstNoCache = `${name}!${ref ? a1(ref.row, ref.col) : '?'}`;
          }
          if (val !== '') put(r, col, val);
        }
      }
      // merged cells: copy the top-left value into the whole range
      for (const mc of arr(mergeText ? parseXml(mergeText, parser, warn)?.mergeCells?.mergeCell : [])) {
        const box = parseRange(String(mc['@_ref'] ?? '')); if (!box) continue;
        const v = cells.get(box.r1)?.get(box.c1); if (v === undefined) continue;
        if ((box.r2 - box.r1 + 1) * (box.c2 - box.c1 + 1) > MAX_MERGE_CELLS) { warn(`sheet ${JSON.stringify(name)}: merged range ${mc['@_ref']} too large to expand`); continue; }
        for (let r = box.r1; r <= box.r2; r++) for (let c = box.c1; c <= box.c2; c++) if (!(r === box.r1 && c === box.c1)) put(r, c, v);
      }

      const rowNums = [...cells.keys()].filter((r) => cells.get(r)!.size).sort((x, y) => x - y);
      if (!rowNums.length) { blocks.push({ kind: 'heading', level: 1, text: name + (hidden ? ' (hidden sheet)' : ''), anchor: { sheet: name } }); continue; }
      let c1 = Infinity, c2 = 0; for (const r of rowNums) for (const c of cells.get(r)!.keys()) { c1 = Math.min(c1, c); c2 = Math.max(c2, c); }
      const grid = rowNums.map((r) => Array.from({ length: c2 - c1 + 1 }, (_, i) => cells.get(r)!.get(c1 + i) ?? ''));
      const range = rangeText(rowNums[0]!, c1, rowNums[rowNums.length - 1]!, c2);
      blocks.push({ kind: 'heading', level: 1, text: name + (hidden ? ' (hidden sheet)' : ''), anchor: { sheet: name, range } });
      blocks.push({ kind: 'table', markdown: renderTable(grid, true), rows: grid.length, cols: c2 - c1 + 1, grid, header: true, origin: { row: rowNums[0]!, col: c1 }, rowNums, anchor: { sheet: name, range } });
    }
    if (noCache) warn(`${noCache} formula cell(s) have no cached value (the file was never recalculated by a spreadsheet program); formula text is shown instead, first at ${firstNoCache}`);
    const meta: ExtractedDocument['meta'] = { format: 'xlsx', sheets: sheetNames };
    const core = entries.get('docProps/core.xml');
    if (core) { const x = bytesToText(core); const g = (t: string): string | undefined => { const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(x); const v = m ? decodeEntities(m[1]!).trim() : ''; return v || undefined; }; const t = g('dc:title'), a = g('dc:creator'), cr = g('dcterms:created'); if (t) meta.title = t; if (a) meta.author = a; if (cr) meta.created = cr; }
    const hasTable = blocks.some((b) => b.kind === 'table');
    const out: ExtractedDocument = { meta, blocks, quality: !hasTable ? 'empty' : truncated ? 'partial' : 'native', warnings, extractor: { id: xlsxExtractor.id, version: xlsxExtractor.version } };
    if (truncated) out.truncated = truncated;
    return out;
  },
};
