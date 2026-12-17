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

export {
  formatOfExt,
  isExtractExt,
  cleanExtractSettings,
  resolveExtractConfig,
  formatSwitchedOff
};
//# sourceMappingURL=chunk-5BM2ABLE.js.map
