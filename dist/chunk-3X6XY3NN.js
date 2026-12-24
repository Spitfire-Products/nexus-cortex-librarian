import {
  NORMALIZE_VERSION,
  normalize
} from "./chunk-RRHMZRWC.js";
import {
  resolveFormat
} from "./chunk-6AC6YFER.js";
import {
  extname,
  utf8Length
} from "./chunk-KZNICVLK.js";
import {
  ExtractError,
  oneLine
} from "./chunk-KMMJQDIJ.js";

// src/extract/core.ts
var TIMEOUT_GRACE_MS = 3e3;
var DEFAULT_EXTRACT_CONFIG = { maxFileMB: 100, maxPages: 400, maxTextKB: 2e3, timeoutSec: 120, maxRows: 5e4, maxGroupChars: 1e3 };
var lineCountOf = (md) => md ? md.split("\n").length - (md.endsWith("\n") ? 1 : 0) : 0;
function placeImages(images, lines, markdown, warnings) {
  const total = lineCountOf(markdown);
  const mdLines = markdown.split("\n");
  const pageLine = /* @__PURE__ */ new Map();
  mdLines.forEach((l, i) => {
    const m = /^<!-- p:(\d+)(?: ocr)? -->$/.exec(l);
    if (m && !pageLine.has(Number(m[1]))) pageLine.set(Number(m[1]), i + 1);
  });
  const seen = /* @__PURE__ */ new Map();
  const out = [];
  let cut = 0;
  for (const im of images) {
    const pl = im.place;
    const anchor = { line: 0 };
    if (pl.page !== void 0 && pl.blockIndex === void 0) {
      const mk = pageLine.get(pl.page);
      const first = mk !== void 0 && mk + 1 <= total ? mk + 1 : 0;
      anchor.line = first;
    } else if (pl.blockIndex !== void 0 && pl.blockIndex >= 0) {
      const b = lines[pl.blockIndex];
      if (!b) {
        cut++;
        continue;
      }
      const at = pl.row !== void 0 ? b.rows?.[pl.row] : void 0;
      anchor.line = at ?? b.last;
      if (pl.nextBlockIndex !== void 0) {
        const nb = lines[pl.nextBlockIndex];
        if (nb && nb.first <= total) anchor.nextLine = nb.first;
      }
      if (anchor.line > total) {
        cut++;
        continue;
      }
    } else {
      const nb = pl.nextBlockIndex !== void 0 ? lines[pl.nextBlockIndex] : lines.find((x) => x !== void 0);
      if (nb && nb.first <= total) anchor.nextLine = nb.first;
    }
    if (pl.paragraphIndex !== void 0) anchor.paragraphIndex = pl.paragraphIndex;
    if (pl.page !== void 0) anchor.page = pl.page;
    if (pl.bbox) anchor.bbox = pl.bbox;
    const n = (seen.get(im.sha256) ?? 0) + 1;
    seen.set(im.sha256, n);
    const { place: _p, ...rest } = im;
    void _p;
    out.push({ id: `img-${im.sha256.slice(0, 12)}${n > 1 ? "-" + n : ""}`, index: out.length, ...rest, anchor });
  }
  if (cut) warnings.push(`${cut} image(s) lie beyond the extracted text that was cut (maxTextKB) and are not returned`);
  return out;
}
function configSlice(c) {
  return { maxPages: c.maxPages, maxTextKB: c.maxTextKB, maxRows: c.maxRows, maxGroupChars: c.maxGroupChars, normalize: NORMALIZE_VERSION };
}
function truncateText(md, maxTextKB) {
  const limit = Math.max(1, maxTextKB) * 1024;
  if (utf8Length(md) <= limit) return { text: md, cut: false };
  let end = Math.min(md.length, limit);
  while (end > 0 && utf8Length(md.slice(0, end)) > limit) end = Math.floor(end * 0.95);
  const nl = md.lastIndexOf("\n", end);
  const text = md.slice(0, nl > 0 ? nl : end);
  return { text: text + `

<!-- truncated: extracted text limit of ${maxTextKB} KB reached -->
`, cut: true };
}
var formatFlag = (id, c) => (id.startsWith("docx") ? c.docx : id.startsWith("xlsx") ? c.xlsx : id.startsWith("pdf") ? c.pdf : id.startsWith("csv") ? c.csv : true) !== false;
var failure = (base, status, reason, extra = {}) => ({ ...base, ...extra, status, reason });
function planExtraction(file, bytes, cfg) {
  const res = resolveFormat(file, bytes.subarray(0, 4096), bytes);
  if (!res) return { kind: "fail", status: "unsupported", reason: "unknown file type (no extractor); the plain-text path applies" };
  if (res.kind === "unsupported") return { kind: "fail", status: "unsupported", reason: res.reason };
  if (res.kind === "protected") return { kind: "fail", status: "protected", reason: res.reason };
  if (!formatFlag(res.id, cfg)) return { kind: "fail", status: "unsupported", reason: `${extname(file).toLowerCase()} extraction is switched off in the configuration` };
  return { kind: "run", id: res.id, notes: res.notes };
}
async function runExtractor(x, notes, file, bytes, sha256, cfg, base, known) {
  const fail = (status2, reason2, extra2 = {}) => failure(base, status2, reason2, extra2);
  const ac = new AbortController();
  const timers = [];
  const unref = (t) => {
    t.unref?.();
  };
  const timedOut = new Promise((_, rej) => {
    const t1 = setTimeout(() => {
      ac.abort();
      const t2 = setTimeout(() => rej(new ExtractError("timeout", `exceeded the per-file time limit of ${cfg.timeoutSec}s`)), TIMEOUT_GRACE_MS);
      unref(t2);
      timers.push(t2);
    }, Math.max(1e-3, cfg.timeoutSec) * 1e3);
    unref(t1);
    timers.push(t1);
  });
  timedOut.catch(() => void 0);
  const extra = [...notes];
  let doc;
  try {
    doc = await Promise.race([x.extract({ file, size: bytes.length, sha256, bytes, config: cfg, signal: ac.signal, tools: {}, log: (e) => {
      if (e.type === "warn") extra.push(e.message);
    } }), timedOut]);
  } catch (e) {
    if (e instanceof ExtractError) {
      const map = { corrupt: "failed:corrupt", protected: "protected", unsafe: "failed:unsafe", unsupported: "unsupported", timeout: "timeout" };
      return fail(map[e.code] ?? "failed:error", e.message, { ...known, extractor: { id: x.id, version: x.version } });
    }
    return fail("failed:corrupt", `${x.id} could not read the file: ${oneLine(e)}`, { ...known, extractor: { id: x.id, version: x.version } });
  } finally {
    for (const t of timers) clearTimeout(t);
  }
  const warnings = [...extra, ...doc.warnings];
  const blockLines = [];
  let markdown = normalize(doc, { maxGroupChars: cfg.maxGroupChars, ...doc.images ? { lines: blockLines } : {} });
  const cut = truncateText(markdown, cfg.maxTextKB);
  markdown = cut.text;
  if (cut.cut) warnings.push(`extracted text cut at ${cfg.maxTextKB} KB (maxTextKB)`);
  let status = doc.quality === "empty" || !markdown.trim() ? "empty" : doc.quality === "partial" || doc.truncated || cut.cut ? "partial" : "ok";
  let reason;
  if (doc.truncated === "timeout") {
    status = "timeout";
    reason = `stopped at the per-file time limit of ${cfg.timeoutSec}s; the pages done are kept`;
  } else if (status === "empty") reason = "no extractable text";
  else if (status === "partial") reason = doc.truncated === "maxPages" ? `first ${cfg.maxPages} pages only (maxPages)` : doc.truncated === "maxRows" ? `rows cut at ${cfg.maxRows}` : cut.cut ? `text cut at ${cfg.maxTextKB} KB` : "some pages have no text layer";
  const images = cfg.images === true ? placeImages(doc.images ?? [], blockLines, markdown, warnings) : void 0;
  return { ...base, ...known, status, ...reason ? { reason } : {}, extractor: doc.extractor, markdown, meta: doc.meta, quality: doc.quality, warnings, ...doc.pageStatus ? { pageStatus: doc.pageStatus } : {}, ...cut.cut ? { textTruncated: true } : {}, ...images ? { images } : {}, ...cfg.images === true && doc.headerFooterImages ? { headerFooterImages: doc.headerFooterImages } : {} };
}

export {
  TIMEOUT_GRACE_MS,
  DEFAULT_EXTRACT_CONFIG,
  configSlice,
  truncateText,
  failure,
  planExtraction,
  runExtractor
};
//# sourceMappingURL=chunk-3X6XY3NN.js.map
