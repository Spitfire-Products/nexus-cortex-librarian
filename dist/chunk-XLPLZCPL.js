// src/extractFormats.ts
var EXTRACT_EXTENSIONS = [".docx", ".docm", ".dotx", ".dotm", ".xlsx", ".xlsm", ".xltx", ".xltm", ".pdf", ".csv", ".tsv"];
var REPORT_ONLY_EXTENSIONS = [".doc", ".xls", ".ppt", ".pptx"];
function formatOfExt(ext) {
  const e = ext.toLowerCase();
  if ([".docx", ".docm", ".dotx", ".dotm"].includes(e)) return "docx";
  if ([".xlsx", ".xlsm", ".xltx", ".xltm"].includes(e)) return "xlsx";
  if (e === ".pdf") return "pdf";
  if (e === ".csv" || e === ".tsv") return "csv";
  return null;
}
function isExtractExt(ext) {
  const e = ext.toLowerCase();
  return EXTRACT_EXTENSIONS.includes(e) || REPORT_ONLY_EXTENSIONS.includes(e);
}
var DEFAULT_EXTRACT_SETTINGS = { maxFileMB: 100, maxPages: 400, maxTextKB: 2e3, timeoutSec: 120, concurrency: 2 };
var posNum = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : void 0;
function cleanExtractSettings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const r = raw;
  const out = {};
  for (const f of ["docx", "xlsx", "pdf", "csv"]) if (typeof r[f] === "boolean") out[f] = r[f];
  for (const n of ["maxFileMB", "maxPages", "maxTextKB", "timeoutSec", "concurrency"]) {
    const v = posNum(r[n]);
    if (v !== void 0) out[n] = v;
  }
  return out;
}
function resolveExtractConfig(corpus) {
  const s = corpus.extract ?? {};
  return {
    maxFileMB: s.maxFileMB ?? DEFAULT_EXTRACT_SETTINGS.maxFileMB,
    maxPages: s.maxPages ?? DEFAULT_EXTRACT_SETTINGS.maxPages,
    maxTextKB: s.maxTextKB ?? DEFAULT_EXTRACT_SETTINGS.maxTextKB,
    timeoutSec: s.timeoutSec ?? DEFAULT_EXTRACT_SETTINGS.timeoutSec,
    maxRows: 5e4,
    maxGroupChars: 1e3,
    concurrency: s.concurrency ?? DEFAULT_EXTRACT_SETTINGS.concurrency,
    ...s.docx !== void 0 ? { docx: s.docx } : {},
    ...s.xlsx !== void 0 ? { xlsx: s.xlsx } : {},
    ...s.pdf !== void 0 ? { pdf: s.pdf } : {},
    ...s.csv !== void 0 ? { csv: s.csv } : {}
  };
}
function formatSwitchedOff(ext, corpus) {
  const f = formatOfExt(ext);
  return f !== null && corpus.extract?.[f] === false;
}

// src/extract/tableRender.ts
function escCell(s) {
  return s.replace(/\r?\n|\r/g, " ").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}
function renderRow(r, cols) {
  return "| " + Array.from({ length: cols }, (_, i) => escCell(r[i] ?? "")).join(" | ") + " |";
}
function separatorRow(cols) {
  return "|" + " --- |".repeat(cols);
}
function renderTable(grid, header = true) {
  const cols = Math.max(1, ...grid.map((r) => r.length));
  const lines = [];
  if (header && grid.length) {
    lines.push(renderRow(grid[0], cols), separatorRow(cols));
    for (const r of grid.slice(1)) lines.push(renderRow(r, cols));
  } else {
    lines.push(renderRow([], cols), separatorRow(cols));
    for (const r of grid) lines.push(renderRow(r, cols));
  }
  return lines.join("\n");
}
function colLetters(n) {
  let s = "";
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s || "A";
}
function colNumber(letters) {
  let n = 0;
  for (const c of letters.toUpperCase()) {
    const v = c.charCodeAt(0) - 64;
    if (v < 1 || v > 26) return 0;
    n = n * 26 + v;
  }
  return n;
}
function a1(row, col) {
  return colLetters(col) + row;
}
function parseA1(ref) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref.trim());
  if (!m) return null;
  const col = colNumber(m[1]);
  const row = parseInt(m[2], 10);
  return col && row ? { row, col } : null;
}
function parseRange(range) {
  const [x, y] = range.split(":");
  const a = parseA1(x ?? "");
  const b = parseA1(y ?? x ?? "");
  if (!a || !b) return null;
  return { r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) };
}
function rangeText(r1, c1, r2, c2) {
  return `${a1(r1, c1)}:${a1(r2, c2)}`;
}

export {
  formatOfExt,
  isExtractExt,
  cleanExtractSettings,
  resolveExtractConfig,
  formatSwitchedOff,
  renderRow,
  separatorRow,
  renderTable,
  a1,
  parseA1,
  parseRange,
  rangeText
};
//# sourceMappingURL=chunk-XLPLZCPL.js.map
