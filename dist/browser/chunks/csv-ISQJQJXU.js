import {
  basename,
  extname
} from "./chunk-ZDURI5JS.js";
import {
  bytesToText
} from "./chunk-HW6NPM6W.js";
import {
  rangeText,
  renderTable
} from "./chunk-VSX3GLC6.js";
import "./chunk-KH45J4DC.js";

// src/extract/csv.ts
function parseDelimited(text, delim, maxRows = Infinity) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQ = false;
  let cut = false;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQ = false;
      } else cell += c;
      continue;
    }
    if (c === '"' && cell === "") inQ = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
      if (rows.length >= maxRows) {
        cut = true;
        return { rows, cut };
      }
    } else cell += c;
  }
  if (cell !== "" || row.length) endRow();
  return { rows, cut };
}
var csvExtractor = {
  id: "csv-table",
  version: "1",
  tier: 0,
  extensions: [".csv", ".tsv"],
  available: () => ({ ok: true }),
  async extract(ctx) {
    const warnings = [];
    const ext = extname(ctx.file).toLowerCase();
    const name = basename(ctx.file);
    const text = bytesToText(ctx.bytes);
    let delim = ext === ".tsv" ? "	" : ",";
    if (ext === ".csv") {
      const first = text.split(/\r?\n/, 1)[0] ?? "";
      if ((first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)) delim = ";";
    }
    const { rows, cut } = parseDelimited(text, delim, ctx.config.maxRows);
    const out = { meta: { format: ext.slice(1) }, blocks: [], quality: rows.length ? "native" : "empty", warnings, extractor: { id: csvExtractor.id, version: csvExtractor.version } };
    if (!rows.length) return out;
    if (cut) {
      warnings.push(`cut at ${ctx.config.maxRows} rows`);
      out.truncated = "maxRows";
      out.quality = "partial";
    }
    const cols = Math.max(...rows.map((r) => r.length));
    const grid = rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ""));
    const range = rangeText(1, 1, grid.length, cols);
    const blocks = [
      { kind: "heading", level: 1, text: name, anchor: { sheet: name, range } },
      { kind: "table", markdown: renderTable(grid, true), rows: grid.length, cols, grid, header: true, origin: { row: 1, col: 1 }, anchor: { sheet: name, range } }
    ];
    out.blocks = blocks;
    return out;
  }
};
export {
  csvExtractor,
  parseDelimited
};
