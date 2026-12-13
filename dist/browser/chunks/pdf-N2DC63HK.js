import {
  tick
} from "./chunk-ZDURI5JS.js";
import {
  ExtractError,
  oneLine
} from "./chunk-B7WZJ7DY.js";
import "./chunk-KH45J4DC.js";

// ../../node_modules/unpdf/dist/index.mjs
function polyfillDOMMatrix() {
  if (typeof globalThis.DOMMatrix !== "undefined") return;
  globalThis.DOMMatrix = class DOMMatrix {
    constructor(init) {
      if (Array.isArray(init) && init.length === 6) {
        this.a = init[0];
        this.b = init[1];
        this.c = init[2];
        this.d = init[3];
        this.e = init[4];
        this.f = init[5];
      } else {
        this.a = 1;
        this.b = 0;
        this.c = 0;
        this.d = 1;
        this.e = 0;
        this.f = 0;
      }
    }
    translateSelf(tx, ty = 0) {
      this.e = this.a * tx + this.c * ty + this.e;
      this.f = this.b * tx + this.d * ty + this.f;
      return this;
    }
    scaleSelf(sx, sy = sx) {
      this.a *= sx;
      this.b *= sx;
      this.c *= sy;
      this.d *= sy;
      return this;
    }
  };
}
var pdfjsLoader;
var resolvedModule;
var isWasmCompilable;
var isNode = isNodeProcess(globalThis.process);
async function getDocumentProxy(source, options = {}) {
  const { getDocument } = await getResolvedPDFJS();
  const parameters = {
    ...await toDocumentParameters(source),
    ...options
  };
  if (globalThis.Buffer?.isBuffer(parameters.data)) {
    const { buffer, byteOffset, byteLength } = parameters.data;
    parameters.data = new Uint8Array(buffer, byteOffset, byteLength);
  }
  if (isDetached(parameters.data)) throw new Error("PDF.js took ownership of this binary data in an earlier call. Pass a copy, or run several methods on one document proxy from `getDocumentProxy`.");
  let nodeDefaults = {};
  if (isNode) try {
    const nodeProcess = globalThis.process;
    const { dirname, join } = nodeProcess.getBuiltinModule("node:path");
    const { fileURLToPath } = nodeProcess.getBuiltinModule("node:url");
    const pdfjsDir = dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")));
    nodeDefaults = {
      useSystemFonts: false,
      standardFontDataUrl: `${join(pdfjsDir, "standard_fonts")}/`,
      cMapUrl: `${join(pdfjsDir, "cmaps")}/`,
      cMapPacked: true,
      wasmUrl: `${join(pdfjsDir, "wasm")}/`
    };
  } catch {
  }
  const loadingTask = getDocument({
    useSystemFonts: true,
    useWasm: canCompileWasm(),
    ...nodeDefaults,
    ...parameters
  });
  try {
    return await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy();
    throw error;
  }
}
function getResolvedPDFJS() {
  resolvedModule ??= loadPDFJS(pdfjsLoader).catch((error) => {
    resolvedModule = void 0;
    throw error;
  });
  return resolvedModule;
}
async function interopDefault(m) {
  const resolved = await m;
  return resolved.default || resolved;
}
function isNodeProcess(nodeProcess) {
  return typeof nodeProcess === "object" && `${nodeProcess}` === "[object process]" && !nodeProcess.versions.nw && !(nodeProcess.versions.electron && nodeProcess.type && nodeProcess.type !== "browser");
}
async function toDocumentParameters(source) {
  if (source instanceof URL) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Failed to fetch the PDF: the server responded with status ${response.status}.`);
    return { data: new Uint8Array(await response.arrayBuffer()) };
  }
  if (source instanceof Blob) return { data: new Uint8Array(await source.arrayBuffer()) };
  if (typeof source === "string" || Array.isArray(source) || ArrayBuffer.isView(source) || source instanceof ArrayBuffer) return { data: source };
  return source;
}
function isDetached(data) {
  const buffer = ArrayBuffer.isView(data) ? data.buffer : data;
  return buffer instanceof ArrayBuffer && buffer.detached;
}
function canCompileWasm() {
  if (isWasmCompilable === void 0) try {
    new WebAssembly.Module(new Uint8Array([
      0,
      97,
      115,
      109,
      1,
      0,
      0,
      0
    ]));
    isWasmCompilable = true;
  } catch {
    isWasmCompilable = false;
  }
  return isWasmCompilable;
}
async function loadPDFJS(loader) {
  try {
    const pdfjs = await interopDefault(loader ? loader() : import("./pdfjs-JREDHNLS.js"));
    polyfillDOMMatrix();
    return pdfjs;
  } catch (error) {
    throw new Error(`PDF.js could not be resolved: ${error}`, { cause: error });
  }
}
var DEFAULT_MAX_CANVAS_PIXELS = 2 ** 25;

// src/extract/pdf.ts
var PDF_EMPTY_PAGE_CHARS = 25;
var latin1 = (b) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(b.length, i + 8192)));
  return s;
};
function pdfHasEncrypt(bytes) {
  const head = latin1(bytes.subarray(0, 4096));
  const tail = bytes.length > 4096 ? latin1(bytes.subarray(Math.max(4096, bytes.length - 16384))) : "";
  return /\/Encrypt\b/.test(head) || /\/Encrypt\b/.test(tail);
}
function buildLines(items) {
  const real = items.filter((i) => i.str.trim() !== "" || i.w > 0);
  const sorted = [...real].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - it.y) <= Math.max(1.5, 0.4 * Math.max(row.size, it.size))) {
      row.items.push(it);
      row.size = Math.max(row.size, it.size);
    } else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  const lines = [];
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    let text = "";
    let prevEnd = NaN;
    for (const it of r.items) {
      if (text && !text.endsWith(" ") && !it.str.startsWith(" ") && it.x - prevEnd > 0.15 * Math.max(it.size, 1)) text += " ";
      text += it.str;
      prevEnd = it.x + it.w;
    }
    text = text.replace(/\s+/g, " ").trim();
    if (text) lines.push({ text, y: r.y, size: r.size });
  }
  return lines;
}
var keyOfLine = (t) => t.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
function weightedMedianSize(pages) {
  const all = pages.flat().map((l) => ({ s: l.size, n: l.text.length })).sort((a, b) => a.s - b.s);
  const total = all.reduce((n, x) => n + x.n, 0);
  let acc = 0;
  for (const x of all) {
    acc += x.n;
    if (acc >= total / 2) return x.s;
  }
  return 0;
}
var pdfExtractor = {
  id: "pdf-pdfjs",
  version: "2",
  tier: 0,
  extensions: [".pdf"],
  sniff: (head) => latin1(head.subarray(0, 1024)).includes("%PDF-"),
  available: () => ({ ok: true }),
  async extract(ctx) {
    const warnings = [];
    const warn = (m) => {
      if (!warnings.includes(m)) warnings.push(m);
    };
    if (pdfHasEncrypt(ctx.bytes)) throw new ExtractError("protected", "encrypted PDF (/Encrypt in the trailer); never opened");
    let pdf;
    try {
      pdf = await getDocumentProxy(ctx.bytes.slice(), { isEvalSupported: false, disableAutoFetch: true, disableStream: true, disableRange: true, verbosity: 0 });
    } catch (e) {
      const name = String(e?.name ?? "");
      if (name === "PasswordException") throw new ExtractError("protected", "password-protected PDF; never opened");
      if (/could not be resolved|Iterator is not defined/.test(String(e?.message ?? e))) {
        const nodeVersion = typeof process !== "undefined" && process?.versions?.node ? process.version : "";
        throw new ExtractError("unsupported", nodeVersion ? `PDF reading needs Node.js 22 or newer (this is ${nodeVersion}); Word, Excel and text files are read on Node.js 20` : "PDF reading needs a browser that has the global Iterator (Chrome 122, Edge 122, Firefox 131, Safari 18.4 or newer); Word, Excel and text files do not need it");
      }
      throw new ExtractError("corrupt", "PDF could not be read: " + oneLine(e));
    }
    try {
      const total = pdf.numPages;
      const limit = Math.min(total, Math.max(1, ctx.config.maxPages));
      let truncated;
      if (limit < total) {
        truncated = "maxPages";
        warn(`only the first ${limit} of ${total} pages were extracted (maxPages)`);
      }
      const pageLines = [];
      const status = [];
      for (let p = 1; p <= limit; p++) {
        await tick();
        if (ctx.signal.aborted) {
          truncated = "timeout";
          warn(`stopped at the per-file time limit after ${p - 1} of ${limit} pages`);
          break;
        }
        let lines = [];
        try {
          const page = await pdf.getPage(p);
          const tc = await page.getTextContent();
          const items = [];
          for (const it of tc.items) {
            if (typeof it.str !== "string") continue;
            const t = it.transform ?? [1, 0, 0, 1, 0, 0];
            items.push({ str: it.str, x: t[4] ?? 0, y: t[5] ?? 0, w: Number(it.width) || 0, size: Math.hypot(t[2] ?? 0, t[3] ?? 0) || Number(it.height) || 10 });
          }
          lines = buildLines(items);
          page.cleanup();
        } catch (e) {
          warn(`page ${p} could not be read: ${oneLine(e)}`);
        }
        pageLines.push(lines);
        const chars = lines.reduce((n, l) => n + l.text.replace(/\s/g, "").length, 0);
        status.push({ page: p, chars, status: chars === 0 ? "empty" : chars < PDF_EMPTY_PAGE_CHARS ? "sparse" : "text" });
      }
      const done = pageLines.length;
      const demote = /* @__PURE__ */ new Set();
      const firstSeen = /* @__PURE__ */ new Map();
      if (done >= 2) {
        const counts = /* @__PURE__ */ new Map();
        pageLines.forEach((ls, i) => {
          const edge = /* @__PURE__ */ new Set();
          for (const l of [...ls.slice(0, 2), ...ls.slice(-2)]) {
            const k = keyOfLine(l.text);
            if (k.length >= 3) edge.add(k);
          }
          for (const k of edge) {
            counts.set(k, (counts.get(k) ?? 0) + 1);
            const f = firstSeen.get(k);
            if (!f) firstSeen.set(k, { text: ls.find((l) => keyOfLine(l.text) === k).text, first: i + 1, last: i + 1 });
            else f.last = i + 1;
          }
        });
        for (const [k, n] of counts) if (n > done / 2) demote.add(k);
      }
      const median = weightedMedianSize(pageLines);
      const blocks = [];
      const trail = [];
      const path = () => trail.filter(Boolean);
      pageLines.forEach((ls, i) => {
        const page = i + 1;
        const body = ls.filter((l, idx) => !(demote.size && (idx < 2 || idx >= ls.length - 2) && demote.has(keyOfLine(l.text))));
        let cur = [];
        let prev = null;
        const flush = () => {
          if (cur.length) {
            const anchor = { page, headingPath: path() };
            blocks.push({ kind: "para", text: cur.join(" "), anchor });
            cur = [];
          }
        };
        for (const l of body) {
          const ratio = median > 0 ? l.size / median : 1;
          if (ratio >= 1.25 && l.text.length <= 120 && l.text.length >= 2) {
            flush();
            const level = ratio >= 1.8 ? 1 : ratio >= 1.5 ? 2 : 3;
            trail.length = level - 1;
            trail[level - 1] = l.text;
            blocks.push({ kind: "heading", level, text: l.text, anchor: { page, headingPath: path() } });
            prev = null;
            continue;
          }
          if (prev && (prev.y - l.y > 1.6 * Math.max(prev.size, l.size) || Math.abs(prev.size - l.size) > 0.2 * prev.size)) flush();
          cur.push(l.text);
          prev = l;
        }
        flush();
      });
      for (const [k, f] of firstSeen) if (demote.has(k)) {
        const anchor = { page: f.first };
        if (f.last !== f.first) anchor.pageEnd = f.last;
        blocks.push({ kind: "note", text: "Header/footer: " + f.text, anchor });
      }
      const empties = status.filter((s) => s.status === "empty").length;
      if (empties) warn(`${empties} of ${done} page(s) have no usable text layer (scanned or image-only; OCR is not part of this release): ${status.filter((s) => s.status === "empty").slice(0, 20).map((s) => s.page).join(", ")}${empties > 20 ? ", ..." : ""}`);
      const sparse = status.filter((s) => s.status === "sparse");
      if (sparse.length) warn(`${sparse.length} of ${done} page(s) have very little text (under ${PDF_EMPTY_PAGE_CHARS} characters; it is indexed; a scanned page that carries only a page number looks like this): ${sparse.slice(0, 20).map((s) => s.page).join(", ")}${sparse.length > 20 ? ", ..." : ""}`);
      const meta = { format: "pdf", pages: total };
      try {
        const md = await pdf.getMetadata();
        const info = md?.info ?? {};
        if (typeof info.Title === "string" && info.Title.trim()) meta.title = info.Title.trim();
        if (typeof info.Author === "string" && info.Author.trim()) meta.author = info.Author.trim();
        if (typeof info.CreationDate === "string" && info.CreationDate.trim()) meta.created = info.CreationDate.trim();
      } catch {
      }
      const quality = done > 0 && empties === done ? "empty" : empties || truncated ? "partial" : "native";
      const out = { meta, blocks, quality, warnings, extractor: { id: pdfExtractor.id, version: pdfExtractor.version }, pageStatus: status };
      if (truncated) out.truncated = truncated;
      return out;
    } finally {
      try {
        await pdf.destroy?.();
      } catch {
      }
    }
  }
};
export {
  PDF_EMPTY_PAGE_CHARS,
  buildLines,
  pdfExtractor,
  pdfHasEncrypt
};
