import {
  tick
} from "./chunk-ZDURI5JS.js";
import {
  arr,
  bytesToText,
  decodeEntities,
  makeParser,
  parseXml,
  textOf
} from "./chunk-HW6NPM6W.js";
import {
  ExtractError,
  oneLine,
  readZipSafe
} from "./chunk-T4LME6UV.js";
import {
  a1,
  parseA1,
  parseRange,
  rangeText,
  renderTable
} from "./chunk-VSX3GLC6.js";
import "./chunk-KH45J4DC.js";

// src/extract/xlsx.ts
var XLSX_EXTENSIONS = [".xlsx", ".xlsm", ".xltx", ".xltm"];
var MAX_MERGE_CELLS = 2e4;
var BUILTIN_DATE_IDS = /* @__PURE__ */ new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
var isDateFormat = (code) => /[ymdhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\.|_.|\*./g, ""));
function serialToIso(n) {
  if (!Number.isFinite(n) || n < 0 || n > 2958465) return String(n);
  const ms = Math.round((n - 25569) * 864e5);
  const d = new Date(ms);
  const iso = d.toISOString();
  return Number.isInteger(n) ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
}
function sharedStrings(raw, warn) {
  if (!raw) return [];
  const doc = parseXml(bytesToText(raw), makeParser(), warn);
  return arr(doc?.sst?.si).map((si) => {
    const parts = [];
    if (si?.t !== void 0) parts.push(textOf(si.t));
    for (const r of arr(si?.r)) parts.push(textOf(r?.t));
    return parts.join("");
  });
}
function dateStyles(raw, warn) {
  const out = /* @__PURE__ */ new Set();
  if (!raw) return out;
  const doc = parseXml(bytesToText(raw), makeParser(), warn);
  const st = doc?.styleSheet;
  const custom = /* @__PURE__ */ new Map();
  for (const nf of arr(st?.numFmts?.numFmt)) custom.set(Number(nf["@_numFmtId"]), decodeEntities(String(nf["@_formatCode"] ?? "")));
  arr(st?.cellXfs?.xf).forEach((xf, i) => {
    const id = Number(xf["@_numFmtId"] ?? 0);
    if (BUILTIN_DATE_IDS.has(id) || custom.has(id) && isDateFormat(custom.get(id))) out.add(i);
  });
  return out;
}
function capRows(xml, maxRows) {
  const re = /<row[\s>/]/g;
  let n = 0;
  let m;
  while (m = re.exec(xml)) {
    if (++n > maxRows) return { xml: xml.slice(0, m.index) + "</sheetData></worksheet>", cut: true };
  }
  return { xml, cut: false };
}
var xlsxExtractor = {
  id: "xlsx-own",
  version: "1",
  tier: 0,
  extensions: XLSX_EXTENSIONS,
  sniff: (head) => head[0] === 80 && head[1] === 75,
  available: () => ({ ok: true }),
  async extract(ctx) {
    const warnings = [];
    const warn = (m) => {
      if (!warnings.includes(m)) warnings.push(m);
    };
    const entries = readZipSafe(ctx.bytes, { only: (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$|^\[Content_Types\]\.xml$|vbaProject\.bin$|^docProps\/core\.xml$/i.test(n) });
    if (!entries.has("[Content_Types].xml")) throw new ExtractError("corrupt", "not an OOXML package (no [Content_Types].xml)");
    const wbRaw = entries.get("xl/workbook.xml");
    if (!wbRaw) throw new ExtractError("corrupt", "no xl/workbook.xml (not an Excel workbook)");
    if ([...entries.keys()].some((n) => /vbaProject\.bin$/i.test(n))) warn("macro project (vbaProject.bin) present: read as data only, never parsed or run");
    const parser = makeParser();
    let wb;
    let rels;
    let strings;
    let dateXf;
    try {
      wb = parseXml(bytesToText(wbRaw), parser, warn);
      rels = entries.has("xl/_rels/workbook.xml.rels") ? parseXml(bytesToText(entries.get("xl/_rels/workbook.xml.rels")), parser, warn) : {};
      strings = sharedStrings(entries.get("xl/sharedStrings.xml"), warn);
      dateXf = dateStyles(entries.get("xl/styles.xml"), warn);
    } catch (e) {
      throw new ExtractError("corrupt", "workbook could not be read: " + oneLine(e));
    }
    const target = /* @__PURE__ */ new Map();
    for (const r of arr(rels?.Relationships?.Relationship)) {
      let t = String(r["@_Target"] ?? "");
      t = t.startsWith("/") ? t.slice(1) : "xl/" + t;
      target.set(String(r["@_Id"]), t.replace(/\/\.\//g, "/"));
    }
    const blocks = [];
    const sheetNames = [];
    let truncated;
    let noCache = 0;
    let firstNoCache = "";
    const sheets = arr(wb?.workbook?.sheets?.sheet);
    for (const sh of sheets) {
      await tick();
      if (ctx.signal.aborted) {
        truncated = "timeout";
        warn("stopped at the per-file time limit: later sheets not read");
        break;
      }
      const name = decodeEntities(String(sh["@_name"] ?? "Sheet"));
      sheetNames.push(name);
      const hidden = sh["@_state"] === "hidden" || sh["@_state"] === "veryHidden";
      const part = target.get(String(sh["@_id"] ?? ""));
      const raw = part ? entries.get(part) : void 0;
      if (!raw) {
        warn(`sheet ${JSON.stringify(name)}: worksheet part missing`);
        continue;
      }
      if (hidden) warn(`sheet ${JSON.stringify(name)} is hidden (indexed, flagged)`);
      let xml = bytesToText(raw);
      const mergeText = /<mergeCells[\s\S]*?<\/mergeCells>/.exec(xml)?.[0] ?? "";
      const capped = capRows(xml, ctx.config.maxRows);
      xml = capped.xml;
      if (capped.cut) {
        truncated = truncated ?? "maxRows";
        warn(`sheet ${JSON.stringify(name)} cut at ${ctx.config.maxRows} rows`);
      }
      let doc;
      try {
        doc = parseXml(xml, parser, warn);
      } catch (e) {
        warn(`sheet ${JSON.stringify(name)} unreadable: ${oneLine(e)}`);
        continue;
      }
      const cells = /* @__PURE__ */ new Map();
      const put = (r, c, v) => {
        let row = cells.get(r);
        if (!row) cells.set(r, row = /* @__PURE__ */ new Map());
        row.set(c, v);
      };
      for (const row of arr(doc?.worksheet?.sheetData?.row)) {
        let nextCol = 1;
        const rn = Number(row["@_r"] ?? 0);
        for (const c of arr(row?.c)) {
          const ref = parseA1(String(c["@_r"] ?? ""));
          const col = ref?.col ?? nextCol;
          const r = ref?.row ?? rn;
          nextCol = col + 1;
          if (!r) continue;
          const t = String(c["@_t"] ?? "n");
          const vRaw = c.v === void 0 ? void 0 : textOf(c.v);
          let val = "";
          if (t === "inlineStr") val = arr(c.is?.t).map(textOf).join("") + arr(c.is?.r).map((x) => textOf(x?.t)).join("");
          else if (vRaw !== void 0 && vRaw !== "") {
            if (t === "s") val = strings[Number(vRaw)] ?? "";
            else if (t === "b") val = vRaw === "1" ? "TRUE" : "FALSE";
            else if (t === "n" && dateXf.has(Number(c["@_s"] ?? -1)) && Number.isFinite(Number(vRaw))) val = serialToIso(Number(vRaw));
            else val = vRaw;
          } else if (c.f !== void 0) {
            const f = textOf(c.f);
            val = f ? "=" + f : "(formula)";
            noCache++;
            if (!firstNoCache) firstNoCache = `${name}!${ref ? a1(ref.row, ref.col) : "?"}`;
          }
          if (val !== "") put(r, col, val);
        }
      }
      for (const mc of arr(mergeText ? parseXml(mergeText, parser, warn)?.mergeCells?.mergeCell : [])) {
        const box = parseRange(String(mc["@_ref"] ?? ""));
        if (!box) continue;
        const v = cells.get(box.r1)?.get(box.c1);
        if (v === void 0) continue;
        if ((box.r2 - box.r1 + 1) * (box.c2 - box.c1 + 1) > MAX_MERGE_CELLS) {
          warn(`sheet ${JSON.stringify(name)}: merged range ${mc["@_ref"]} too large to expand`);
          continue;
        }
        for (let r = box.r1; r <= box.r2; r++) for (let c = box.c1; c <= box.c2; c++) if (!(r === box.r1 && c === box.c1)) put(r, c, v);
      }
      const rowNums = [...cells.keys()].filter((r) => cells.get(r).size).sort((x, y) => x - y);
      if (!rowNums.length) {
        blocks.push({ kind: "heading", level: 1, text: name + (hidden ? " (hidden sheet)" : ""), anchor: { sheet: name } });
        continue;
      }
      let c1 = Infinity, c2 = 0;
      for (const r of rowNums) for (const c of cells.get(r).keys()) {
        c1 = Math.min(c1, c);
        c2 = Math.max(c2, c);
      }
      const grid = rowNums.map((r) => Array.from({ length: c2 - c1 + 1 }, (_, i) => cells.get(r).get(c1 + i) ?? ""));
      const range = rangeText(rowNums[0], c1, rowNums[rowNums.length - 1], c2);
      blocks.push({ kind: "heading", level: 1, text: name + (hidden ? " (hidden sheet)" : ""), anchor: { sheet: name, range } });
      blocks.push({ kind: "table", markdown: renderTable(grid, true), rows: grid.length, cols: c2 - c1 + 1, grid, header: true, origin: { row: rowNums[0], col: c1 }, rowNums, anchor: { sheet: name, range } });
    }
    if (noCache) warn(`${noCache} formula cell(s) have no cached value (the file was never recalculated by a spreadsheet program); formula text is shown instead, first at ${firstNoCache}`);
    const meta = { format: "xlsx", sheets: sheetNames };
    const core = entries.get("docProps/core.xml");
    if (core) {
      const x = bytesToText(core);
      const g = (t2) => {
        const m = new RegExp(`<${t2}[^>]*>([\\s\\S]*?)</${t2}>`).exec(x);
        const v = m ? decodeEntities(m[1]).trim() : "";
        return v || void 0;
      };
      const t = g("dc:title"), a = g("dc:creator"), cr = g("dcterms:created");
      if (t) meta.title = t;
      if (a) meta.author = a;
      if (cr) meta.created = cr;
    }
    const hasTable = blocks.some((b) => b.kind === "table");
    const out = { meta, blocks, quality: !hasTable ? "empty" : truncated ? "partial" : "native", warnings, extractor: { id: xlsxExtractor.id, version: xlsxExtractor.version } };
    if (truncated) out.truncated = truncated;
    return out;
  }
};
export {
  XLSX_EXTENSIONS,
  xlsxExtractor
};
