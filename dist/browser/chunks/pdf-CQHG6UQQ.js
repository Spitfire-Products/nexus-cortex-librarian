import {
  sha256Hex
} from "./chunk-L4HUR2IH.js";
import {
  tick
} from "./chunk-ZDURI5JS.js";
import {
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
  ExtractError,
  oneLine
} from "./chunk-T4LME6UV.js";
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
async function withDocument(source, operation, options) {
  const pdf = isPDFDocumentProxy(source) ? source : await getDocumentProxy(source, options);
  try {
    return await operation(pdf);
  } finally {
    if (pdf !== source) await pdf.loadingTask.destroy();
  }
}
function getResolvedPDFJS() {
  resolvedModule ??= loadPDFJS(pdfjsLoader).catch((error) => {
    resolvedModule = void 0;
    throw error;
  });
  return resolvedModule;
}
function isPDFDocumentProxy(source) {
  return typeof source === "object" && source !== null && "_pdfInfo" in source;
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
var IDENTITY_MATRIX = [
  1,
  0,
  0,
  1,
  0,
  0
];
function* walkOperatorList(operatorList, ops, optionalContentConfig) {
  const stateStack = [];
  let state = {
    transform: IDENTITY_MATRIX,
    textRenderingMode: 0
  };
  const softMaskGroupFlags = [];
  let softMaskGroupCount = 0;
  const contentVisibilityFlags = [];
  let hiddenContentCount = 0;
  for (let i = 0; i < operatorList.fnArray.length; i++) {
    const fn = operatorList.fnArray[i];
    const args = operatorList.argsArray[i];
    if (fn === ops.save) stateStack.push(state);
    else if (fn === ops.restore || fn === ops.paintFormXObjectEnd || fn === ops.endAnnotation) state = stateStack.pop() ?? state;
    else if (fn === ops.transform) state = {
      ...state,
      transform: multiplyMatrices(state.transform, args)
    };
    else if (fn === ops.paintFormXObjectBegin) {
      stateStack.push(state);
      const [formMatrix] = args;
      if (formMatrix) state = {
        ...state,
        transform: multiplyMatrices(state.transform, formMatrix)
      };
    } else if (fn === ops.beginAnnotation) {
      stateStack.push(state);
      const [, , annotationTransform, appearanceMatrix] = args;
      state = {
        transform: multiplyMatrices(Array.from(annotationTransform), appearanceMatrix),
        textRenderingMode: 0
      };
    } else if (fn === ops.setTextRenderingMode) state = {
      ...state,
      textRenderingMode: args[0]
    };
    else if (fn === ops.beginGroup) {
      const isSoftMask = Boolean(args[0]?.smask);
      softMaskGroupFlags.push(isSoftMask);
      softMaskGroupCount += Number(isSoftMask);
    } else if (fn === ops.endGroup) softMaskGroupCount -= Number(softMaskGroupFlags.pop() ?? false);
    else if (fn === ops.beginMarkedContent) contentVisibilityFlags.push(true);
    else if (fn === ops.beginMarkedContentProps) {
      const [tag, properties] = args;
      const isVisible = tag !== "OC" || optionalContentConfig.isVisible(properties);
      contentVisibilityFlags.push(isVisible);
      hiddenContentCount += Number(!isVisible);
    } else if (fn === ops.endMarkedContent) hiddenContentCount -= Number(!(contentVisibilityFlags.pop() ?? true));
    if (softMaskGroupCount > 0) continue;
    yield {
      fn,
      args,
      ...state,
      isVisible: hiddenContentCount === 0
    };
  }
}
function getUnitSquareBounds(transform) {
  const [a, b, c, d, e, f] = transform;
  const xs = [
    e,
    a + e,
    c + e,
    a + c + e
  ];
  const ys = [
    f,
    b + f,
    d + f,
    b + d + f
  ];
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY
  };
}
function multiplyMatrices(outer, inner) {
  const [a, b, c, d, e, f] = outer;
  const [a2, b2, c2, d2, e2, f2] = Array.from(inner);
  return [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f
  ];
}
var PNG_SIGNATURE = [
  137,
  80,
  78,
  71,
  13,
  10,
  26,
  10
];
var crcTable;
async function encodePNG(rgba, width, height) {
  const rowLength = width * 4;
  const scanlines = new Uint8Array((rowLength + 1) * height);
  for (let y = 0; y < height; y++) scanlines.set(rgba.subarray(y * rowLength, (y + 1) * rowLength), y * (rowLength + 1) + 1);
  const header = /* @__PURE__ */ new Uint8Array(13);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(0, width);
  headerView.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;
  const chunks = [
    createChunk("IHDR", header),
    createChunk("IDAT", await deflate(scanlines)),
    createChunk("IEND", /* @__PURE__ */ new Uint8Array(0))
  ];
  const png = new Uint8Array(PNG_SIGNATURE.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  png.set(PNG_SIGNATURE);
  let offset = PNG_SIGNATURE.length;
  for (const chunk of chunks) {
    png.set(chunk, offset);
    offset += chunk.length;
  }
  return png;
}
async function deflate(data) {
  const stream = new CompressionStream("deflate");
  const writer = stream.writable.getWriter();
  const [compressed] = await Promise.all([
    new Response(stream.readable).arrayBuffer(),
    writer.write(data),
    writer.close()
  ]);
  return new Uint8Array(compressed);
}
function createChunk(type, data) {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}
function crc32(bytes) {
  crcTable ??= createCRCTable();
  let crc = 4294967295;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ crc >>> 8;
  return (crc ^ 4294967295) >>> 0;
}
function createCRCTable() {
  const table = /* @__PURE__ */ new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let crc = n;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 3988292384 ^ crc >>> 1 : crc >>> 1;
    table[n] = crc;
  }
  return table;
}
function registerImageDecoders() {
  globalThis[Symbol.for("unpdf.loadImageDecoder")] ??= async (fileName) => {
    const { loadDecoder } = await import("./pdfjs-decoders-UJJIGHOU.js");
    return await loadDecoder(fileName);
  };
}
var DEFAULT_MAX_CANVAS_PIXELS = 2 ** 25;
async function extractImages(source, pageNumber, options = {}) {
  registerImageDecoders();
  return await withDocument(source, async (pdf) => {
    if (pageNumber < 1 || pageNumber > pdf.numPages) throw new Error(`Invalid page number. Must be between 1 and ${pdf.numPages}.`);
    const page = await pdf.getPage(pageNumber);
    const [operatorList, optionalContentConfig] = await Promise.all([page.getOperatorList(), pdf.getOptionalContentConfig()]);
    const { ImageKind, OPS } = await getResolvedPDFJS();
    const images = [];
    const dataByKey = /* @__PURE__ */ new Map();
    for (const { fn, args, transform, isVisible } of walkOperatorList(operatorList, OPS, optionalContentConfig)) {
      if (!isVisible) continue;
      let key = null;
      let image;
      if (fn === OPS.paintImageXObject) {
        key = args[0];
        image = await getPageObject(page, key);
      } else if (fn === OPS.paintInlineImageXObject) image = args[0];
      else if (fn === OPS.paintImageMaskXObject) {
        key = args[0].data;
        image = await getPageObject(page, key);
      } else continue;
      if (!image) continue;
      let data = key === null ? void 0 : dataByKey.get(key);
      if (!data) {
        const pixels = toRGBA(image, fn === OPS.paintImageMaskXObject, ImageKind);
        if (!pixels) continue;
        data = options.format === "png" ? await encodePNG(pixels, image.width, image.height) : pixels;
        if (key !== null) dataByKey.set(key, data);
      }
      images.push({
        data,
        width: image.width,
        height: image.height,
        key,
        bounds: getUnitSquareBounds(transform)
      });
    }
    return images;
  }, {
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false
  });
}
function getPageObject(page, objectId) {
  const objects = objectId.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => objects.get(objectId, resolve));
}
function toRGBA(image, isMask, imageKind) {
  const { data, width, height, kind } = image;
  if (!data) return;
  const rgba = new Uint8Array(width * height * 4);
  if (kind === imageKind.RGBA_32BPP) {
    rgba.set(data.subarray(0, rgba.length));
    return rgba;
  }
  if (kind === imageKind.RGB_24BPP) {
    for (let source = 0, target = 0; target < rgba.length; source += 3, target += 4) {
      rgba[target] = data[source];
      rgba[target + 1] = data[source + 1];
      rgba[target + 2] = data[source + 2];
      rgba[target + 3] = 255;
    }
    return rgba;
  }
  if (!isMask && kind !== imageKind.GRAYSCALE_1BPP) return;
  const bytesPerRow = Math.ceil(width / 8);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const bit = data[y * bytesPerRow + (x >> 3)] >> 7 - (x & 7) & 1;
    const target = (y * width + x) * 4;
    if (isMask) rgba[target + 3] = bit === 0 ? 255 : 0;
    else {
      rgba.fill(bit === 0 ? 0 : 255, target, target + 3);
      rgba[target + 3] = 255;
    }
  }
  return rgba;
}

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
var PDF_MIN_IMAGE_SIDE = 24;
async function pagePictures(pdf, pageNo, ctx, out, skip) {
  const maxImages = Math.max(0, ctx.config.maxImages ?? DEFAULT_MAX_IMAGES);
  const maxBytes = Math.max(1, ctx.config.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES);
  let found;
  try {
    found = await extractImages(pdf, pageNo, { format: "png" });
  } catch {
    skip.failed++;
    return 0;
  }
  let added = 0;
  const keys = /* @__PURE__ */ new Set();
  for (const im of found) {
    if (im.key) {
      if (keys.has(im.key)) continue;
      keys.add(im.key);
    }
    if (Math.min(im.width, im.height) < PDF_MIN_IMAGE_SIDE) {
      skip.small++;
      continue;
    }
    if (im.data.length > maxBytes) {
      skip.big++;
      continue;
    }
    if (out.length >= maxImages) {
      skip.beyond++;
      continue;
    }
    const b = im.bounds;
    const r2 = (v) => Math.round(v * 100) / 100;
    const bbox = b && [b.x, b.y, b.width, b.height].every((v) => Number.isFinite(v)) ? [r2(b.x), r2(b.y), r2(b.x + b.width), r2(b.y + b.height)] : void 0;
    out.push({ mediaType: "image/png", bytes: im.data, sha256: await sha256Hex(im.data), width: im.width, height: im.height, place: { page: pageNo, ...bbox ? { bbox } : {} } });
    added++;
  }
  return added;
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
    const wantImages = ctx.config.images === true;
    try {
      pdf = await getDocumentProxy(ctx.bytes.slice(), { isEvalSupported: false, disableAutoFetch: true, disableStream: true, disableRange: true, verbosity: 0, ...wantImages ? { isOffscreenCanvasSupported: false, isImageDecoderSupported: false } : {} });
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
      const docImages = [];
      const imgSkip = { small: 0, big: 0, beyond: 0, failed: 0 };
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
        if (wantImages && !ctx.signal.aborted) await pagePictures(pdf, p, ctx, docImages, imgSkip);
        const chars = lines.reduce((n, l) => n + l.text.replace(/\s/g, "").length, 0);
        status.push({ page: p, chars, status: chars === 0 ? "empty" : chars < PDF_EMPTY_PAGE_CHARS ? "sparse" : "text" });
      }
      const done = pageLines.length;
      const demote = /* @__PURE__ */ new Set();
      const firstSeen = /* @__PURE__ */ new Map();
      if (done >= 2 && ctx.config.keepRepeatedLines !== true) {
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
      if (wantImages) {
        if (imgSkip.small) warn(`${imgSkip.small} picture(s) smaller than ${PDF_MIN_IMAGE_SIDE} px on a side (icons, rules, bullets) not extracted`);
        if (imgSkip.big) warn(`${imgSkip.big} picture(s) larger than ${ctx.config.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES} bytes (maxImageBytes) as PNG not extracted`);
        if (imgSkip.beyond) warn(`${imgSkip.beyond} picture(s) beyond the limit of ${ctx.config.maxImages ?? DEFAULT_MAX_IMAGES} (maxImages) not extracted`);
        if (imgSkip.failed) warn(`${imgSkip.failed} page(s) could not be read for pictures`);
      }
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
      if (wantImages) out.images = docImages;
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
  PDF_MIN_IMAGE_SIDE,
  buildLines,
  pdfExtractor,
  pdfHasEncrypt
};
