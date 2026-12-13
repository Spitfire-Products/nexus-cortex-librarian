import {
  a1,
  formatOfExt,
  parseA1,
  parseRange,
  rangeText,
  renderTable
} from "./chunk-XLPLZCPL.js";

// src/extract/util.ts
var tick = () => new Promise((resolve) => {
  if (typeof setImmediate === "function") setImmediate(resolve);
  else setTimeout(resolve, 0);
});
function basename(p) {
  let end = p.length;
  while (end > 0 && (p[end - 1] === "/" || p[end - 1] === "\\")) end--;
  const s = p.slice(0, end);
  const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  return s.slice(i + 1);
}
function extname(p) {
  const b = basename(p);
  if (b === "..") return "";
  const i = b.lastIndexOf(".");
  return i <= 0 ? "" : b.slice(i);
}
function utf8Length(s) {
  return new TextEncoder().encode(s).length;
}

// src/extract/xmlUtil.ts
import { XMLParser } from "fast-xml-parser";
function bytesToText(b) {
  if (b.length >= 2 && b[0] === 255 && b[1] === 254) return new TextDecoder("utf-16le").decode(b.subarray(2));
  return new TextDecoder("utf-8").decode(b).replace(/^﻿/, "");
}
function stripDoctype(xml) {
  const i = xml.search(/<!DOCTYPE/i);
  if (i < 0) return { xml, stripped: /<!ENTITY/i.test(xml) ? true : false };
  let j = i + 9;
  let depth = 0;
  let quote = "";
  for (; j < xml.length; j++) {
    const c = xml[j];
    if (quote) {
      if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === ">" && depth <= 0) break;
  }
  const out = xml.slice(0, i) + xml.slice(j + 1);
  return { xml: out, stripped: true };
}
var NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeEntities(s) {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (m, g) => {
    if (g[0] === "#") {
      const cp = g[1] === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 1114111 || cp >= 55296 && cp <= 57343) return m;
      return String.fromCodePoint(cp);
    }
    return NAMED[g] ?? m;
  });
}
function makeParser(opts = {}) {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    removeNSPrefix: true,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    processEntities: false,
    htmlEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    textNodeName: "#text",
    preserveOrder: opts.preserveOrder ?? false
  });
}
function parseXml(xml, parser, warn) {
  const s = stripDoctype(xml);
  if (s.stripped && warn) warn("a DOCTYPE/ENTITY declaration in an XML part was ignored (entities are never expanded)");
  return parser.parse(s.xml);
}
function arr(v) {
  return v === void 0 || v === null ? [] : Array.isArray(v) ? v : [v];
}
function textOf(v) {
  if (v === void 0 || v === null) return "";
  if (typeof v === "string") return decodeEntities(v);
  if (typeof v === "object") return typeof v["#text"] === "string" ? decodeEntities(v["#text"]) : "";
  return String(v);
}

// src/extract/csv.ts
function parseDelimited(text2, delim, maxRows = Infinity) {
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
  for (let i = 0; i < text2.length; i++) {
    const c = text2[i];
    if (inQ) {
      if (c === '"') {
        if (text2[i + 1] === '"') {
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
      if (c === "\r" && text2[i + 1] === "\n") i++;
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
    const text2 = bytesToText(ctx.bytes);
    let delim = ext === ".tsv" ? "	" : ",";
    if (ext === ".csv") {
      const first = text2.split(/\r?\n/, 1)[0] ?? "";
      if ((first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)) delim = ";";
    }
    const { rows, cut } = parseDelimited(text2, delim, ctx.config.maxRows);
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

// src/extract/docx.ts
import { zipSync } from "fflate";
import mammoth from "mammoth";

// src/extract/htmlBlocks.ts
var VOID = /* @__PURE__ */ new Set(["br", "img", "hr", "meta", "link", "input"]);
function parse(html) {
  const root = { tag: "#root", attrs: {}, kids: [] };
  const stack = [root];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<!--[\s\S]*?-->|([^<]+|<)/g;
  let m;
  while (m = re.exec(html)) {
    if (m[4] !== void 0) {
      stack[stack.length - 1].kids.push(decodeEntities(m[4]));
      continue;
    }
    if (m[2] === void 0) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) {
        stack.length = i;
        break;
      }
      continue;
    }
    const attrs = {};
    const ar = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while (a = ar.exec(m[3] ?? "")) attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? "");
    const el = { tag, attrs, kids: [] };
    stack[stack.length - 1].kids.push(el);
    if (!VOID.has(tag) && !(m[3] ?? "").trimEnd().endsWith("/")) stack.push(el);
  }
  return root;
}
var clean = (s) => s.replace(/\s+/g, " ").trim();
function inline(el, skipLists = false) {
  if (typeof el === "string") return el;
  if (el.tag === "br") return " ";
  if (skipLists && (el.tag === "ul" || el.tag === "ol")) return "";
  const sep = ["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6"].includes(el.tag) ? " " : "";
  return sep + el.kids.map((k) => inline(k, skipLists)).join("") + sep;
}
var text = (el, skipLists = false) => clean(inline(el, skipLists));
function htmlToBlocks(html) {
  const items = [];
  const trail = [];
  const path = () => trail.filter(Boolean);
  const add = (block, key = "") => {
    items.push({ block, key });
  };
  const listItems = (list, depth, ordered, out) => {
    for (const li of list.kids) {
      if (typeof li === "string" || li.tag !== "li") continue;
      const t = text(li, true);
      if (t) out.push("  ".repeat(depth) + t);
      for (const k of li.kids) if (typeof k !== "string" && (k.tag === "ul" || k.tag === "ol")) listItems(k, depth + 1, k.tag === "ol", out);
    }
    void ordered;
  };
  const isFootnoteList = (el) => el.kids.some((k) => typeof k !== "string" && k.tag === "li" && /footnote|endnote/i.test(k.attrs["id"] ?? ""));
  const visit = (el) => {
    for (const k of el.kids) {
      if (typeof k === "string") {
        const t = clean(k);
        if (t) add({ kind: "para", text: t, anchor: { headingPath: path() } }, t);
        continue;
      }
      const m = /^h([1-6])$/.exec(k.tag);
      if (m) {
        const level = Number(m[1]);
        const t = text(k);
        if (!t) continue;
        trail.length = level - 1;
        trail[level - 1] = t;
        add({ kind: "heading", level, text: t, anchor: { headingPath: path() } }, t);
        continue;
      }
      if (k.tag === "p") {
        const t = text(k);
        if (t) add({ kind: "para", text: t, anchor: { headingPath: path() } }, t);
        continue;
      }
      if (k.tag === "ul" || k.tag === "ol") {
        if (isFootnoteList(k)) {
          for (const li of k.kids) if (typeof li !== "string" && li.tag === "li") {
            const t = clean(text(li).replace(/↑/g, ""));
            if (t) add({ kind: "note", text: "Footnote: " + t, anchor: { headingPath: path() } });
          }
          continue;
        }
        const out = [];
        listItems(k, 0, k.tag === "ol", out);
        if (out.length) add({ kind: "list", items: out, ordered: k.tag === "ol", anchor: { headingPath: path() } }, out[0].trim());
        continue;
      }
      if (k.tag === "table") {
        const grid = [];
        const rows = [];
        const collect = (e) => {
          for (const c of e.kids) if (typeof c !== "string") {
            if (c.tag === "tr") rows.push(c);
            else if (["thead", "tbody", "tfoot"].includes(c.tag)) collect(c);
          }
        };
        collect(k);
        rows.forEach((r) => {
          const cells = r.kids.filter((c) => typeof c !== "string" && (c.tag === "td" || c.tag === "th"));
          grid.push(cells.map((c) => text(c)));
        });
        if (!grid.length) continue;
        const cols = Math.max(...grid.map((r) => r.length));
        const first = grid.flat().find((c) => c) ?? "";
        add({ kind: "table", markdown: renderTable(grid, true), rows: grid.length, cols, grid, header: true, anchor: { headingPath: path() } }, first);
        continue;
      }
      visit(k);
    }
  };
  visit(parse(html));
  return items;
}

// src/extract/types.ts
var ExtractError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.name = "ExtractError";
    this.code = code;
  }
};

// src/extract/zipGuard.ts
import { Unzip, UnzipInflate, unzipSync } from "fflate";
var DEFAULT_ZIP_LIMITS = {
  maxEntries: 2e4,
  maxEntryBytes: 64 * 1024 * 1024,
  maxTotalBytes: 512 * 1024 * 1024,
  maxRatio: 200,
  /** The ratio test applies only to entries that inflate past this size, so a 1 KB part that compresses to 4 bytes is not a "bomb". */
  ratioFloorBytes: 1024 * 1024
};
function unsafeEntryName(name) {
  if (name.includes("\0")) return "NUL in entry name";
  const n = name.replace(/\\/g, "/");
  if (n.startsWith("/")) return "absolute path";
  if (/^[A-Za-z]:/.test(n)) return "drive letter";
  if (n.split("/").includes("..")) return "parent-directory segment";
  return null;
}
function inspectZip(bytes, limits = DEFAULT_ZIP_LIMITS) {
  const out = [];
  let total = 0;
  try {
    unzipSync(bytes, {
      filter: (f) => {
        if (out.length + 1 > limits.maxEntries) throw new ExtractError("unsafe", `zip guard: more than ${limits.maxEntries} entries`);
        const bad = unsafeEntryName(f.name);
        if (bad) throw new ExtractError("unsafe", `zip guard: unsafe entry name (${bad}): ${JSON.stringify(f.name.slice(0, 80))}`);
        if (f.originalSize > limits.maxEntryBytes) throw new ExtractError("unsafe", `zip guard: entry larger than ${limits.maxEntryBytes} bytes uncompressed`);
        total += f.originalSize;
        if (total > limits.maxTotalBytes) throw new ExtractError("unsafe", `zip guard: more than ${limits.maxTotalBytes} bytes uncompressed in total`);
        if (f.originalSize > limits.ratioFloorBytes && f.originalSize / Math.max(1, f.size) > limits.maxRatio) throw new ExtractError("unsafe", `zip guard: compression ratio above ${limits.maxRatio}:1`);
        out.push({ name: f.name, compressed: f.size, original: f.originalSize });
        return false;
      }
    });
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    throw new ExtractError("corrupt", "not a readable ZIP container: " + oneLine(e));
  }
  return out;
}
function oneLine(e) {
  return String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 160);
}
function readZipSafe(bytes, opts = {}) {
  const limits = { ...DEFAULT_ZIP_LIMITS, ...opts.limits };
  const declared = inspectZip(bytes, limits);
  const compressedOf = /* @__PURE__ */ new Map();
  for (const d of declared) if (!compressedOf.has(d.name)) compressedOf.set(d.name, d.compressed);
  const result = /* @__PURE__ */ new Map();
  let total = 0;
  let guardErr = null;
  const uz = new Unzip();
  uz.register(UnzipInflate);
  uz.onfile = (file) => {
    const bad = unsafeEntryName(file.name);
    if (bad) {
      guardErr = guardErr ?? new ExtractError("unsafe", `zip guard: unsafe entry name (${bad}): ${JSON.stringify(file.name.slice(0, 80))}`);
      return;
    }
    if (guardErr || file.name.endsWith("/") || opts.only && !opts.only(file.name) || result.has(file.name)) return;
    const comp = Math.max(1, compressedOf.get(file.name) ?? file.size ?? 1);
    const parts = [];
    let size = 0;
    file.ondata = (err, chunk, final) => {
      if (guardErr) return;
      if (err) {
        guardErr = new ExtractError("corrupt", "corrupt ZIP entry " + JSON.stringify(file.name.slice(0, 80)) + ": " + oneLine(err));
        return;
      }
      size += chunk.length;
      total += chunk.length;
      const stop = (m) => {
        guardErr = new ExtractError("unsafe", "zip guard: " + m);
        parts.length = 0;
        file.terminate();
      };
      if (size > limits.maxEntryBytes) return stop(`entry exceeds ${limits.maxEntryBytes} bytes while inflating`);
      if (total > limits.maxTotalBytes) return stop(`total exceeds ${limits.maxTotalBytes} bytes while inflating`);
      if (size > limits.ratioFloorBytes && size / comp > limits.maxRatio) return stop(`compression ratio above ${limits.maxRatio}:1 while inflating`);
      parts.push(chunk);
      if (final) result.set(file.name, parts.length === 1 ? parts[0] : concat(parts, size));
    };
    file.start();
  };
  try {
    uz.push(bytes, true);
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    throw new ExtractError("corrupt", "not a readable ZIP container: " + oneLine(e));
  }
  if (guardErr) throw guardErr;
  return result;
}
function concat(parts, size) {
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// src/extract/docx.ts
var DOCX_EXTENSIONS = [".docx", ".docm", ".dotx", ".dotm"];
function keyOf(n) {
  for (const k in n) if (k !== ":@") return k;
  return "";
}
function collectParas(nodes, c, out, inBox = false) {
  for (const n of nodes) {
    const k = keyOf(n);
    const kids = Array.isArray(n[k]) ? n[k] : [];
    if (k === "p") {
      const rec = { text: "", lr: 0, br: 0, boxes: [] };
      let seen = false;
      paraInline(kids, rec, c, () => {
        if (!seen) {
          seen = true;
          rec.lr = c.lr;
          rec.br = c.br;
        }
      }, inBox);
      if (!seen) {
        rec.lr = c.lr;
        rec.br = c.br;
      }
      if (rec.text.trim() || rec.boxes.length) out.push(rec);
      continue;
    }
    if (k === "AlternateContent") {
      for (const ch of kids) if (keyOf(ch) === "Choice") collectParas(ch[keyOf(ch)] ?? [], c, out, inBox);
      continue;
    }
    collectParas(kids, c, out, inBox);
  }
}
function paraInline(nodes, rec, c, onText, inBox) {
  for (const n of nodes) {
    const k = keyOf(n);
    const kids = Array.isArray(n[k]) ? n[k] : [];
    const attrs = n[":@"] ?? {};
    switch (k) {
      case "t": {
        const s = decodeEntities(kids.map((x) => typeof x["#text"] === "string" ? x["#text"] : "").join(""));
        if (s.trim()) onText();
        rec.text += s;
        break;
      }
      case "tab":
        rec.text += " ";
        break;
      case "br":
        if (attrs["@_type"] === "page") {
          if (!inBox) c.br++;
        } else rec.text += " ";
        break;
      case "lastRenderedPageBreak":
        if (!inBox) c.lr++;
        break;
      case "pageBreakBefore":
        if (!inBox && attrs["@_val"] !== "0" && attrs["@_val"] !== "false") c.br++;
        break;
      case "Fallback":
        break;
      // the same text box drawn a second time for old readers
      case "txbxContent": {
        const boxes = [];
        collectParas(kids, { lr: 0, br: 0 }, boxes, true);
        const t = boxes.map((b) => b.text.trim()).filter(Boolean).join(" ");
        if (t) rec.boxes.push(t);
        break;
      }
      case "AlternateContent":
        for (const ch of kids) if (keyOf(ch) === "Choice") paraInline(ch[keyOf(ch)] ?? [], rec, c, onText, inBox);
        break;
      default:
        paraInline(kids, rec, c, onText, inBox);
    }
  }
}
function mammothInput(zipped) {
  const ab = zipped.byteOffset === 0 && zipped.byteLength === zipped.buffer.byteLength ? zipped.buffer : zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength);
  return { buffer: zipped, arrayBuffer: ab };
}
var norm = (s) => s.replace(/\s+/g, " ").trim();
function headerFooterNotes(entries, warn) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const parser = makeParser({ preserveOrder: true });
  const names = [...entries.keys()].filter((n) => /^word\/(header|footer)\d*\.xml$/i.test(n)).sort();
  for (const n of names) {
    const recs = [];
    try {
      collectParas(parseXml(bytesToText(entries.get(n)), parser, warn), { lr: 0, br: 0 }, recs, true);
    } catch {
      warn(`could not read ${n}`);
      continue;
    }
    const t = norm(recs.map((r) => r.text).join(" "));
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push((/header/i.test(n) ? "Header: " : "Footer: ") + t);
  }
  return out;
}
function coreMeta(entries) {
  const meta = { format: "docx" };
  const raw = entries.get("docProps/core.xml");
  if (!raw) return meta;
  const x = stripDoctype(bytesToText(raw)).xml;
  const pick = (tag) => {
    const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(x);
    const v = m ? norm(decodeEntities(m[1])) : "";
    return v || void 0;
  };
  const title = pick("dc:title"), author = pick("dc:creator"), created = pick("dcterms:created");
  if (title) meta.title = title;
  if (author) meta.author = author;
  if (created) meta.created = created;
  return meta;
}
var docxExtractor = {
  id: "docx-mammoth",
  version: "1",
  tier: 0,
  extensions: DOCX_EXTENSIONS,
  sniff: (head) => head[0] === 80 && head[1] === 75,
  available: () => ({ ok: true }),
  async extract(ctx) {
    const warnings = [];
    const warn = (m) => {
      if (!warnings.includes(m)) warnings.push(m);
    };
    const entries = readZipSafe(ctx.bytes);
    if (!entries.has("[Content_Types].xml")) throw new ExtractError("corrupt", "not an OOXML package (no [Content_Types].xml)");
    const docXml = entries.get("word/document.xml");
    if (!docXml) throw new ExtractError("corrupt", "no word/document.xml (not a Word document)");
    if ([...entries.keys()].some((n) => /vbaProject\.bin$/i.test(n))) warn("macro project (vbaProject.bin) present: read as data only, never parsed or run");
    const images = [...entries.keys()].filter((n) => /^word\/media\//i.test(n)).length;
    if (images) warn(`${images} embedded image(s) not extracted (no OCR in this release)`);
    const clean2 = {};
    for (const [name, data] of entries) {
      if (/\.(xml|rels)$/i.test(name)) {
        const s = stripDoctype(bytesToText(data));
        if (s.stripped) {
          warn("a DOCTYPE/ENTITY declaration in an XML part was ignored (entities are never expanded)");
          clean2[name] = new TextEncoder().encode(s.xml);
          continue;
        }
      }
      clean2[name] = data;
    }
    let html = "";
    let messages = 0;
    let firstMessage = "";
    try {
      const r = await mammoth.convertToHtml(mammothInput(zipSync(clean2, { level: 1 })), { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: "" })), ignoreEmptyParagraphs: true });
      html = r.value;
      messages = r.messages.length;
      firstMessage = r.messages[0]?.message ?? "";
    } catch (e) {
      throw new ExtractError("corrupt", "Word document could not be converted: " + oneLine(e));
    }
    if (messages) warn(`mammoth reported ${messages} conversion message(s); first: ${oneLine(firstMessage)}`);
    const items = htmlToBlocks(html);
    const paras = [];
    const counters = { lr: 0, br: 0 };
    try {
      collectParas(parseXml(bytesToText(docXml), makeParser({ preserveOrder: true }), warn), counters, paras);
    } catch (e) {
      warn("page hints unavailable: " + oneLine(e));
    }
    const mode = counters.lr > 0 ? "lr" : counters.br > 0 ? "br" : null;
    const pageOf = (p) => mode === "lr" ? 1 + p.lr : mode === "br" ? 1 + p.br : void 0;
    if (mode === "br") warn("page numbers are hints from hard page breaks only (this file carries no layout page marks)");
    if (mode === "lr") warn("page numbers are hints from the last saved layout (approximate)");
    const blocks = [];
    let ptr = 0;
    let page;
    let path = [];
    const emitBoxes = (p, at) => {
      for (const t of p.boxes) {
        const anchor = { headingPath: [...path] };
        if (at !== void 0) anchor.page = at;
        blocks.push({ kind: "note", text: "Text box: " + norm(t), anchor });
      }
    };
    for (const it of items) {
      let hostBoxes = null;
      const k = norm(it.key).slice(0, 40);
      if (k && ptr < paras.length) {
        let j = -1;
        for (let q = ptr; q < Math.min(paras.length, ptr + 80); q++) if (norm(paras[q].text).startsWith(k)) {
          j = q;
          break;
        }
        if (j >= 0) {
          for (let q = ptr; q < j; q++) emitBoxes(paras[q], pageOf(paras[q]) ?? page);
          page = pageOf(paras[j]) ?? page;
          hostBoxes = paras[j];
          ptr = j + 1;
        }
      }
      if (page !== void 0) it.block.anchor.page = page;
      if (it.block.anchor.headingPath) path = it.block.anchor.headingPath;
      blocks.push(it.block);
      if (hostBoxes) emitBoxes(hostBoxes, page);
    }
    for (; ptr < paras.length; ptr++) emitBoxes(paras[ptr], pageOf(paras[ptr]) ?? page);
    for (const t of headerFooterNotes(entries, warn)) blocks.push({ kind: "note", text: t, anchor: {} });
    const meta = coreMeta(entries);
    if (mode && page !== void 0) meta.pages = 1 + (mode === "lr" ? counters.lr : counters.br);
    return { meta, blocks, quality: blocks.length ? "native" : "empty", warnings, extractor: { id: docxExtractor.id, version: docxExtractor.version } };
  }
};

// src/extract/formats.ts
var FORMAT_IDS = { docx: "docx-mammoth", xlsx: "xlsx-own", pdf: "pdf-pdfjs", csv: "csv-table" };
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

// src/extract/pdf.ts
import { getDocumentProxy } from "unpdf";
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
    let text2 = "";
    let prevEnd = NaN;
    for (const it of r.items) {
      if (text2 && !text2.endsWith(" ") && !it.str.startsWith(" ") && it.x - prevEnd > 0.15 * Math.max(it.size, 1)) text2 += " ";
      text2 += it.str;
      prevEnd = it.x + it.w;
    }
    text2 = text2.replace(/\s+/g, " ").trim();
    if (text2) lines.push({ text: text2, y: r.y, size: r.size });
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

// src/extract/registry.ts
var EXTRACTORS = [docxExtractor, xlsxExtractor, pdfExtractor, csvExtractor];
function extractorForExtension(ext) {
  const e = ext.toLowerCase();
  return EXTRACTORS.find((x) => x.extensions.includes(e));
}
function resolveExtractor(file, head, full) {
  const r = resolveFormat(file, head, full);
  if (!r) return null;
  if (r.kind !== "extractor") return r;
  return { kind: "extractor", extractor: EXTRACTORS.find((e) => e.id === r.id), sniffed: r.sniffed, notes: r.notes };
}

export {
  extname,
  utf8Length,
  ExtractError,
  DEFAULT_ZIP_LIMITS,
  inspectZip,
  oneLine,
  readZipSafe,
  sniffFormat,
  hasEncryptedPackage,
  resolveFormat,
  EXTRACTORS,
  extractorForExtension,
  resolveExtractor
};
//# sourceMappingURL=chunk-Q6ZYYIGK.js.map
