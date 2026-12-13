import {
  extname,
  utf8Length
} from "./chunks/chunk-ZDURI5JS.js";
import {
  ExtractError,
  oneLine
} from "./chunks/chunk-B7WZJ7DY.js";
import {
  parseRange,
  rangeText,
  renderRow,
  renderTable,
  separatorRow
} from "./chunks/chunk-VSX3GLC6.js";
import "./chunks/chunk-KH45J4DC.js";

// src/extract/normalize.ts
var NORMALIZE_VERSION = "1";
var DEFAULT_GROUP_CHARS = 1e3;
var oneLine2 = (s) => s.replace(/\s+/g, " ").trim();
var safeName = (s) => oneLine2(s).replace(/-->/g, "--&gt;");
var guard = (line) => /^(#|<!--)/.test(line) ? "\\" + line : line;
function groupTable(b, maxChars) {
  const grid = b.grid;
  if (!grid || !grid.length) return [{ text: b.markdown }];
  const cols = Math.max(1, ...grid.map((r) => r.length));
  const hasHeader = b.header !== false;
  const headRows = hasHeader ? [grid[0]] : [];
  const data = hasHeader ? grid.slice(1) : grid;
  const dataStart = hasHeader ? 1 : 0;
  const head = renderRow(headRows[0] ?? [], cols) + "\n" + separatorRow(cols);
  const rowNo = (i) => b.rowNums ? b.rowNums[i] : b.origin ? b.origin.row + i : void 0;
  const rangeOf = (from, to) => {
    const r1 = rowNo(from), r2 = rowNo(to);
    if (r1 === void 0 || r2 === void 0 || !b.origin) return void 0;
    return rangeText(r1, b.origin.col, r2, b.origin.col + cols - 1);
  };
  if (!data.length) {
    const r = rangeOf(0, 0);
    return [{ text: renderTable(grid, hasHeader), ...r ? { range: r } : {} }];
  }
  const out = [];
  let lines = [];
  let size = head.length;
  let first = 0;
  const flush = (end) => {
    if (!lines.length) return;
    const r = rangeOf(dataStart + first, dataStart + end);
    out.push({ text: head + "\n" + lines.join("\n"), ...r ? { range: r } : {} });
    lines = [];
  };
  data.forEach((row, i) => {
    const line = renderRow(row, cols);
    if (lines.length && size + line.length + 1 > maxChars) {
      flush(i - 1);
      size = head.length;
      first = i;
    }
    lines.push(line);
    size += line.length + 1;
  });
  flush(data.length - 1);
  return out;
}
function normalize(doc, opts = {}) {
  const maxChars = opts.maxGroupChars ?? DEFAULT_GROUP_CHARS;
  const out = [];
  let lastPage;
  let lastSheet = "";
  const mark = (page) => {
    if (page !== void 0 && page !== lastPage) {
      out.push(`<!-- p:${page} -->`);
      lastPage = page;
    } else if (page === void 0 && lastPage !== void 0) {
      out.push("<!-- p:- -->");
      lastPage = void 0;
    }
  };
  const sheetMark = (sheet, range) => {
    const k = sheet + "\0" + (range ?? "");
    if (k === lastSheet) return;
    lastSheet = k;
    out.push(`<!-- sheet:${safeName(sheet)} range:${range ?? "A1"} -->`);
  };
  const para = (lines) => {
    out.push(...lines);
    out.push("");
  };
  for (const b of doc.blocks) {
    if (b.kind === "heading") {
      mark(b.anchor.page);
      if (b.anchor.sheet) sheetMark(b.anchor.sheet, b.anchor.range);
      para(["#".repeat(b.level) + " " + oneLine2(b.text)]);
    } else if (b.kind === "para") {
      mark(b.anchor.page);
      para(b.text.split(/\r?\n+/).map((l) => guard(l.trimEnd())).filter(Boolean));
    } else if (b.kind === "note") {
      mark(b.anchor.page);
      para(b.text.split(/\r?\n+/).map((l) => "> " + l.trimEnd()).filter((l) => l !== "> "));
    } else if (b.kind === "list") {
      mark(b.anchor.page);
      const counters = [];
      const lines = [];
      for (const raw of b.items) {
        const lead = raw.length - raw.trimStart().length;
        const depth = Math.floor(lead / 2);
        counters.length = depth + 1;
        counters[depth] = (counters[depth] ?? 0) + 1;
        lines.push(" ".repeat(depth * 2) + (b.ordered ? `${counters[depth]}. ` : "- ") + oneLine2(raw));
      }
      para(lines);
    } else if (b.kind === "table") {
      for (const g of groupTable(b, maxChars)) {
        mark(b.anchor.page);
        if (b.anchor.sheet) {
          lastSheet = "";
          sheetMark(b.anchor.sheet, g.range ?? b.anchor.range);
        }
        out.push(g.text, "");
      }
    }
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out.join("\n") + (out.length ? "\n" : "");
}
var P_MARK = /^<!-- p:(\d+|-)(?: ocr)? -->$/;
var S_MARK = /^<!-- sheet:(.*) range:([A-Za-z]+\d+(?::[A-Za-z]+\d+)?) -->$/;
var MD_HEADING = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;
function locForLine(markdown) {
  const lines = markdown.split(/\r?\n/);
  const locs = [];
  let page;
  let sheet;
  let range;
  let ocr = false;
  const trail = [];
  let cur = {};
  const rebuild = () => {
    const l = {};
    if (page !== void 0) l.page = page;
    const hp = trail.filter(Boolean);
    if (hp.length) l.headingPath = hp;
    if (sheet !== void 0) {
      l.sheet = sheet;
      if (range) l.range = range;
    }
    if (ocr) l.ocr = true;
    return l;
  };
  for (const line of lines) {
    let m;
    let changed = false;
    let isMarker = false;
    if (m = P_MARK.exec(line)) {
      page = m[1] === "-" ? void 0 : Number(m[1]);
      ocr = / ocr -->$/.test(line);
      changed = true;
      isMarker = true;
    } else if (m = S_MARK.exec(line)) {
      sheet = m[1];
      range = m[2];
      changed = true;
      isMarker = true;
    } else if (m = MD_HEADING.exec(line)) {
      const depth = m[1].length;
      trail.length = depth - 1;
      trail[depth - 1] = m[2].trim();
      changed = true;
    }
    if (changed) cur = rebuild();
    locs.push(isMarker ? { ...cur, marker: true } : line.trim() === "" ? { ...cur, blank: true } : cur);
  }
  return locs;
}
function locForRange(locs, start, end) {
  let s = Math.max(0, start - 1);
  let e = Math.min(locs.length, end);
  const noText = (l) => !!l.marker || !!l.blank;
  while (s < e && noText(locs[s])) s++;
  while (e > s && noText(locs[e - 1])) e--;
  if (s >= e) {
    s = Math.max(0, start - 1);
    e = Math.min(locs.length, end);
  }
  const { marker: _m, blank: _b, ...first } = locs[s] ?? {};
  void _m;
  void _b;
  const out = { ...first };
  let maxPage = first.page;
  let box = first.range ? parseRange(first.range) : null;
  for (let i = s; i < e; i++) {
    const l = locs[i];
    if (noText(l)) continue;
    if (l.page !== void 0 && (maxPage === void 0 || l.page > maxPage)) maxPage = l.page;
    if (l.sheet === first.sheet && l.range) {
      const r = parseRange(l.range);
      if (r) box = box ? { r1: Math.min(box.r1, r.r1), c1: Math.min(box.c1, r.c1), r2: Math.max(box.r2, r.r2), c2: Math.max(box.c2, r.c2) } : r;
    }
  }
  if (first.page !== void 0 && maxPage !== void 0 && maxPage > first.page) out.pageEnd = maxPage;
  if (box && first.sheet !== void 0) out.range = rangeText(box.r1, box.c1, box.r2, box.c2);
  return out;
}

// src/chunk.ts
var MARKER_LINE = /^<!-- (?:p:(?:\d+|-)(?: ocr)?|sheet:.* range:[A-Za-z]+\d+(?::[A-Za-z]+\d+)?|truncated:.*) -->$/;
var MAX = 1200;
var MD_HEADING2 = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;
var ADOC_HEADING = /^(={1,6})\s+(.*\S)\s*$/;
function stripHtml(src) {
  return src.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, l, t) => "\n" + "#".repeat(Number(l)) + " " + String(t).replace(/<[^>]+>/g, "") + "\n").replace(/<\/(p|div|li|tr|br)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ");
}
function chunkText(file, raw, ext = ".md", maxChars = MAX, opts = {}) {
  const src = ext === ".html" || ext === ".htm" ? stripHtml(raw) : raw;
  const lines = src.split(/\r?\n/);
  const out = [];
  const trail = [];
  let buf = [];
  let start = 1;
  let heading = "";
  const flush = (endLine) => {
    const text = buf.join("\n").trim();
    buf = [];
    if (text.length < 20) {
      start = endLine + 1;
      return;
    }
    const paras = text.split(/\n{2,}/);
    let cur = "";
    let curStart = start;
    let used = 0;
    const push = () => {
      if (cur.trim()) out.push({ id: "", file, heading, start: curStart, end: Math.min(endLine, curStart + cur.split("\n").length - 1 + (opts.src === void 0 ? used : 0)), text: cur.trim() });
    };
    for (const p of paras) {
      if (cur && cur.length + p.length + 2 > maxChars) {
        push();
        used += cur.split("\n").length + 1;
        curStart = start + used;
        cur = "";
      }
      cur = cur ? cur + "\n\n" + p : p;
    }
    push();
    start = endLine + 1;
  };
  lines.forEach((line, i) => {
    const m = (ext === ".adoc" ? ADOC_HEADING : MD_HEADING2).exec(line);
    if (m) {
      flush(i);
      const depth = m[1].length;
      trail.length = depth - 1;
      trail[depth - 1] = m[2].trim();
      heading = trail.filter(Boolean).join(" \u203A ");
    }
    buf.push(line);
  });
  flush(lines.length);
  if (opts.src === void 0) return out.map((c, n) => ({ ...c, id: file + "#" + n }));
  const locs = locForLine(src);
  const srcFile = opts.src;
  const stamped = [];
  for (const c of out) {
    const text = c.text.split("\n").filter((l2) => !MARKER_LINE.test(l2)).join("\n").trim();
    if (text.length < 20) continue;
    const l = locForRange(locs, c.start, c.end);
    const loc = { ...l.page !== void 0 ? { page: l.page } : {}, ...l.pageEnd !== void 0 ? { pageEnd: l.pageEnd } : {}, ...l.headingPath?.length ? { headingPath: l.headingPath } : {}, ...l.sheet !== void 0 ? { sheet: l.sheet } : {}, ...l.range ? { range: l.range } : {}, ...l.ocr ? { ocr: true } : {}, src: srcFile };
    stamped.push({ ...c, text, loc });
  }
  return stamped.map((c, n) => ({ ...c, id: file + "#" + n }));
}

// src/extractFormats.ts
function formatOfExt(ext) {
  const e = ext.toLowerCase();
  if ([".docx", ".docm", ".dotx", ".dotm"].includes(e)) return "docx";
  if ([".xlsx", ".xlsm", ".xltx", ".xltm"].includes(e)) return "xlsx";
  if (e === ".pdf") return "pdf";
  if (e === ".csv" || e === ".tsv") return "csv";
  return null;
}

// src/extract/formats.ts
var FORMAT_IDS = { docx: "docx-mammoth", xlsx: "xlsx-own", pdf: "pdf-pdfjs", csv: "csv-table" };
var EXTRACTOR_VERSIONS = { "docx-mammoth": "1", "xlsx-own": "1", "pdf-pdfjs": "2", "csv-table": "1" };
var OLE2 = [208, 207, 17, 224, 161, 177, 26, 225];
var startsWith = (b, sig, at = 0) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);
var ascii = (s) => [...s].map((c) => c.charCodeAt(0));
function indexOfBytes(b, needle) {
  outer: for (let i = 0; i + needle.length <= b.length; i++) {
    for (let j = 0; j < needle.length; j++) if (b[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
function sniffFormat(head) {
  if (startsWith(head, OLE2)) return "ole2";
  if (startsWith(head, [80, 75, 3, 4])) return indexOfBytes(head, ascii("[Content_Types].xml")) >= 0 ? "ooxml" : "zip";
  if (indexOfBytes(head.subarray(0, 1024), ascii("%PDF-")) >= 0) return "pdf";
  const s = new TextDecoder("utf-8").decode(head.subarray(0, 256)).replace(/^﻿/, "").trimStart().toLowerCase();
  if (s.startsWith("<!doctype html") || s.startsWith("<html")) return "html";
  return "unknown";
}
var KNOWN_UNSUPPORTED = {
  ".doc": "legacy binary Word format; convert to .docx (for example with LibreOffice)",
  ".xls": "legacy binary Excel format; convert to .xlsx (for example with LibreOffice)",
  ".ppt": "legacy binary PowerPoint format; convert to .pptx (for example with LibreOffice)",
  ".pptx": "PowerPoint is not extracted yet (planned for 0.2.1)"
};
var OOXML_EXT = /* @__PURE__ */ new Set([".docx", ".docm", ".dotx", ".dotm", ".xlsx", ".xlsm", ".xltx", ".xltm", ".pptx"]);
function hasEncryptedPackage(bytes) {
  const needle = [];
  for (const c of "EncryptedPackage") {
    needle.push(c.charCodeAt(0), 0);
  }
  return indexOfBytes(bytes, needle) >= 0;
}
function resolveFormat(file, head, full) {
  const ext = extname(file).toLowerCase();
  const sniffed = sniffFormat(head);
  const fmt = formatOfExt(ext);
  const legacy = KNOWN_UNSUPPORTED[ext];
  if (!fmt && !legacy) return null;
  if (sniffed === "ole2") {
    if (OOXML_EXT.has(ext) && hasEncryptedPackage(full ?? head)) return { kind: "protected", reason: "password-protected Office document (encrypted OOXML container); never opened", sniffed };
    return { kind: "unsupported", reason: "legacy binary Office format (OLE2); convert to the OOXML format (for example with LibreOffice)", sniffed };
  }
  if (legacy) return { kind: "unsupported", reason: legacy, sniffed };
  const id = FORMAT_IDS[fmt];
  if (sniffed === "pdf" && id !== "pdf-pdfjs") return { kind: "extractor", id: "pdf-pdfjs", sniffed, notes: [`content is a PDF although the extension is ${ext}`] };
  if ((sniffed === "ooxml" || sniffed === "zip") && (id === "pdf-pdfjs" || id === "csv-table")) return { kind: "unsupported", reason: `a ZIP container with the extension ${ext}`, sniffed };
  if (sniffed === "html" && id === "pdf-pdfjs") return { kind: "unsupported", reason: "saved HTML with a .pdf extension, not a PDF", sniffed };
  return { kind: "extractor", id, sniffed, notes: [] };
}

// src/extract/core.ts
var TIMEOUT_GRACE_MS = 3e3;
var DEFAULT_EXTRACT_CONFIG = { maxFileMB: 100, maxPages: 400, maxTextKB: 2e3, timeoutSec: 120, maxRows: 5e4, maxGroupChars: 1e3 };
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
  let markdown = normalize(doc, { maxGroupChars: cfg.maxGroupChars });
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
  return { ...base, ...known, status, ...reason ? { reason } : {}, extractor: doc.extractor, markdown, meta: doc.meta, quality: doc.quality, warnings, ...doc.pageStatus ? { pageStatus: doc.pageStatus } : {}, ...cut.cut ? { textTruncated: true } : {} };
}

// src/extract/sha256.ts
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
function sha256Plain(data) {
  const h = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
  const n = data.length;
  const padded = new Uint8Array(n + 9 + 63 >> 6 << 6);
  padded.set(data);
  padded[n] = 128;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(n / 536870912), false);
  view.setUint32(padded.length - 4, n << 3 >>> 0, false);
  const w = new Uint32Array(64);
  const rotr = (x, r) => x >>> r | x << 32 - r;
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const a2 = w[i - 15], b2 = w[i - 2];
      w[i] = w[i - 16] + (rotr(a2, 7) ^ rotr(a2, 18) ^ a2 >>> 3) + w[i - 7] + (rotr(b2, 17) ^ rotr(b2, 19) ^ b2 >>> 10) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]];
    for (let i = 0; i < 64; i++) {
      const t1 = hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] >>> 0;
      const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (a & b ^ a & c ^ b & c) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = d + t1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 >>> 0;
    }
    h[0] = h[0] + a >>> 0;
    h[1] = h[1] + b >>> 0;
    h[2] = h[2] + c >>> 0;
    h[3] = h[3] + d >>> 0;
    h[4] = h[4] + e >>> 0;
    h[5] = h[5] + f >>> 0;
    h[6] = h[6] + g >>> 0;
    h[7] = h[7] + hh >>> 0;
  }
  return [...h].map((x) => x.toString(16).padStart(8, "0")).join("");
}
async function sha256Hex(data) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const d = await subtle.digest("SHA-256", data.slice().buffer);
      return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
    } catch {
    }
  }
  return sha256Plain(data);
}

// src/extract/browser.ts
var LOADERS = {
  "docx-mammoth": async () => (await import("./chunks/docx-I5Q3ZBG7.js")).docxExtractor,
  "xlsx-own": async () => (await import("./chunks/xlsx-SDJA5LU5.js")).xlsxExtractor,
  "pdf-pdfjs": async () => (await import("./chunks/pdf-N2DC63HK.js")).pdfExtractor,
  "csv-table": async () => (await import("./chunks/csv-LAZVIS3A.js")).csvExtractor
};
async function extractBytes(input, opts = {}) {
  const cfg = { ...DEFAULT_EXTRACT_CONFIG, ...opts };
  const file = input.name;
  const bytes = input.bytes;
  const base = { status: "failed:error", file, warnings: [], cached: false };
  const fail = (status, reason, extra = {}) => failure(base, status, reason, extra);
  if (!(bytes instanceof Uint8Array)) return fail("failed:error", "the bytes must be a Uint8Array");
  if (bytes.length > cfg.maxFileMB * 1024 * 1024) return fail("sourceTooLarge", `larger than ${cfg.maxFileMB} MB (maxFileMB)`, { size: bytes.length });
  let sha256;
  try {
    sha256 = await sha256Hex(bytes);
  } catch (e) {
    return fail("failed:error", "cannot read the file: " + oneLine(e));
  }
  const known = { sha256, size: bytes.length };
  const plan = planExtraction(file, bytes, cfg);
  if (plan.kind === "fail") return fail(plan.status, plan.reason, known);
  let x;
  try {
    x = await LOADERS[plan.id]();
  } catch (e) {
    return fail("failed:error", `the reader for this format could not be loaded: ${oneLine(e)}`, { ...known, extractor: { id: plan.id, version: EXTRACTOR_VERSIONS[plan.id] ?? "" } });
  }
  return runExtractor(x, plan.notes, file, bytes, sha256, cfg, base, known);
}
function passagesFromMarkdown(markdown, name) {
  return chunkText(name, markdown, ".md", void 0, { src: name });
}
export {
  DEFAULT_EXTRACT_CONFIG,
  EXTRACTOR_VERSIONS,
  ExtractError,
  FORMAT_IDS,
  NORMALIZE_VERSION,
  chunkText,
  extractBytes,
  locForLine,
  locForRange,
  passagesFromMarkdown,
  sniffFormat,
  truncateText
};
