import {
  isSecretLike,
  textToBlocks
} from "./chunk-GWO4SI2K.js";
import {
  bytesToText,
  decodeEntities,
  makeParser,
  parseXml
} from "./chunk-7KO66BL4.js";
import "./chunk-5BM2ABLE.js";
import {
  readZipSafe
} from "./chunk-XWAT7PTQ.js";

// src/metaSource.ts
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
var MAX_CELL = 400;
var MAX_ROWS = 60;
var MAX_BLOCKS = 80;
var MAX_LINES = 60;
var MAX_BODY_XML = 2 * 1024 * 1024;
var PDF_TIMEOUT_MS = 2e4;
var WORD_EXT = /* @__PURE__ */ new Set([".docx", ".docm", ".dotx", ".dotm"]);
var TEXT_EXT = /* @__PURE__ */ new Set([".md", ".mdx", ".txt", ".rst", ".adoc", ".html", ".htm"]);
var TAB = "";
var clip = (s) => {
  const t = s.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
  return t.length > MAX_CELL ? t.slice(0, MAX_CELL) : t;
};
var keyOf = (n) => {
  for (const k in n) if (k !== ":@") return k;
  return "";
};
var kidsOf = (n) => {
  const k = keyOf(n);
  return Array.isArray(n[k]) ? n[k] : [];
};
var attr = (n, name) => {
  const v = n?.[":@"]?.["@_" + name];
  return typeof v === "string" ? v : void 0;
};
function paraText(kids, boxes) {
  let out = "";
  for (const n of kids) {
    const k = keyOf(n);
    const ks = kidsOf(n);
    switch (k) {
      case "t":
        out += decodeEntities(ks.map((x) => typeof x["#text"] === "string" ? x["#text"] : "").join(""));
        break;
      case "tab":
      case "ptab":
        out += TAB;
        break;
      // (`ptab`: an absolute-position tab, how a header with a left and a right part is made)   // (a tab stop between two texts is a column of a header written without a table: `blocksOf` splits there)
      case "br":
      case "cr":
        out += " ";
        break;
      case "sdt":
        out += " " + paraText(ks, boxes) + " ";
        break;
      // (a content control: two of them side by side are two values, not one word)
      case "noBreakHyphen":
        out += "-";
        break;
      case "pPr":
      case "rPr":
      case "instrText":
      case "delText":
      case "Fallback":
        break;
      case "txbxContent":
        for (const p of ks) if (keyOf(p) === "p") {
          const inner = [];
          const t = paraText(kidsOf(p), inner).trim();
          if (t) boxes.push(t);
          boxes.push(...inner);
        }
        break;
      case "AlternateContent":
        for (const c of ks) if (keyOf(c) === "Choice") out += paraText(kidsOf(c), boxes);
        break;
      default:
        out += paraText(ks, boxes);
    }
  }
  return out;
}
function tableOf(kids) {
  const rows = [];
  for (const tr of kids) {
    if (keyOf(tr) !== "tr" || rows.length >= MAX_ROWS) continue;
    const cells = [];
    for (const tc of kidsOf(tr)) {
      if (keyOf(tc) !== "tc") continue;
      const ks = kidsOf(tc);
      let span = 1;
      let cont = false;
      for (const x of ks) if (keyOf(x) === "tcPr") for (const y of kidsOf(x)) {
        const k = keyOf(y);
        if (k === "gridSpan") span = Math.max(1, Math.min(20, parseInt(attr(y, "val") ?? "1", 10) || 1));
        else if (k === "vMerge") cont = (attr(y, "val") ?? "continue") !== "restart";
      }
      const lines = [];
      collect(ks, lines);
      cells.push(cont ? "" : clip(lines.join("\n")));
      for (let i = 1; i < span; i++) cells.push("");
    }
    rows.push(cells);
  }
  return rows;
}
function collect(kids, lines) {
  for (const n of kids) {
    const k = keyOf(n);
    const ks = kidsOf(n);
    if (k === "p") {
      const boxes = [];
      const t = paraText(ks, boxes).split(TAB).join(" ").trim();
      if (t) lines.push(t);
      lines.push(...boxes.map((b) => b.split(TAB).join(" ")));
    } else if (k === "tbl") {
      for (const r of tableOf(ks)) {
        const t = r.filter(Boolean).join(" | ");
        if (t) lines.push(t);
      }
    } else if (k === "sdt") {
      for (const c of ks) if (keyOf(c) === "sdtContent") collect(kidsOf(c), lines);
    }
  }
}
function blocksOf(kids, out, limit) {
  for (const n of kids) {
    if (limit && (out.length >= limit.blocks || out.filter((b) => typeof b === "string").length >= limit.lines)) return;
    const k = keyOf(n);
    const ks = kidsOf(n);
    if (k === "p") {
      const boxes = [];
      const raw = paraText(ks, boxes);
      const cells = raw.includes(TAB) ? raw.split(TAB).map((x) => clip(x)).filter(Boolean) : [];
      if (cells.length >= 2) out.push([cells]);
      else {
        const t = clip(raw.split(TAB).join(" "));
        if (t) out.push(t);
      }
      for (const b of boxes) {
        const c = clip(b.split(TAB).join(" "));
        if (c) out.push(c);
      }
    } else if (k === "tbl") {
      const t = tableOf(ks);
      if (t.length) out.push(t);
    } else if (k === "sdt") {
      for (const c of ks) if (keyOf(c) === "sdtContent") blocksOf(kidsOf(c), out, limit);
    }
  }
}
function readDocxBlocks(bytes, want) {
  const entries = readZipSafe(bytes, { only: (n) => want.header && /^word\/(?:header|footer)\d*\.xml$/i.test(n) || want.page1 && n === "word/document.xml" });
  const out = {};
  const parser = makeParser({ preserveOrder: true });
  if (want.header) {
    const names = [...entries.keys()].filter((n) => /^word\/(?:header|footer)\d*\.xml$/i.test(n)).sort((a, b) => /header/i.test(a) === /header/i.test(b) ? a < b ? -1 : 1 : /header/i.test(a) ? -1 : 1);
    const blocks = [];
    const seen = /* @__PURE__ */ new Set();
    for (const n of names) {
      let root;
      try {
        root = parseXml(bytesToText(entries.get(n)), parser);
      } catch {
        continue;
      }
      const part = [];
      for (const r of root) if (keyOf(r) === "hdr" || keyOf(r) === "ftr") blocksOf(kidsOf(r), part);
      for (const b of part) {
        const key = JSON.stringify(b);
        if (!seen.has(key)) {
          seen.add(key);
          blocks.push(b);
        }
      }
    }
    out.header = blocks;
  }
  if (want.page1) {
    const doc = entries.get("word/document.xml");
    const blocks = [];
    if (doc && doc.length <= MAX_BODY_XML) {
      try {
        const root = parseXml(bytesToText(doc), parser);
        for (const r of root) if (keyOf(r) === "document") {
          for (const b of kidsOf(r)) if (keyOf(b) === "body") blocksOf(kidsOf(b), blocks, { blocks: MAX_BLOCKS, lines: MAX_LINES });
        }
      } catch {
      }
    }
    out.page1 = blocks;
  }
  return out;
}
function pdfRows(items) {
  const real = items.filter((i) => i.str.trim() !== "").sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of real) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - it.y) <= Math.max(1.5, 0.4 * Math.max(row.size, it.size))) {
      row.items.push(it);
      row.size = Math.max(row.size, it.size);
    } else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  const out = [];
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    const cells = [];
    let cur = "";
    let prevEnd = NaN;
    for (const it of r.items) {
      const gap = it.x - prevEnd;
      if (cur.trim() && Number.isFinite(gap) && gap > Math.max(8, 1 * Math.max(it.size, 1))) {
        cells.push(clip(cur));
        cur = "";
      } else if (cur && !cur.endsWith(" ") && !it.str.startsWith(" ") && Number.isFinite(gap) && gap > 0.15 * Math.max(it.size, 1)) cur += " ";
      cur += it.str;
      prevEnd = it.x + it.w;
    }
    if (cur.trim()) cells.push(clip(cur));
    if (cells.length) out.push(cells);
    if (out.length >= 150) break;
  }
  return out;
}
async function readPdfPage1(bytes) {
  const { pdfHasEncrypt } = await import("./pdf-YLNJO6T6.js");
  if (pdfHasEncrypt(bytes)) return null;
  const { getDocumentProxy } = await import("unpdf");
  let timer;
  const work = (async () => {
    const pdf = await getDocumentProxy(bytes.slice(), { isEvalSupported: false, disableAutoFetch: true, disableStream: true, disableRange: true, verbosity: 0 });
    try {
      const page = await pdf.getPage(1);
      const tc = await page.getTextContent();
      const items = [];
      for (const it of tc.items) {
        if (typeof it.str !== "string") continue;
        const t = it.transform ?? [1, 0, 0, 1, 0, 0];
        items.push({ str: it.str, x: t[4] ?? 0, y: t[5] ?? 0, w: Number(it.width) || 0, size: Math.hypot(t[2] ?? 0, t[3] ?? 0) || Number(it.height) || 10 });
      }
      page.cleanup();
      const rows = pdfRows(items);
      return rows.length ? [rows] : [];
    } finally {
      try {
        await pdf.destroy?.();
      } catch {
      }
    }
  })();
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), PDF_TIMEOUT_MS);
    timer.unref?.();
  });
  try {
    return await Promise.race([work.catch(() => null), limit]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function readTextBlocks(file, ext) {
  let fd;
  let text = "";
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    text = buf.toString("utf8", 0, n);
  } catch {
    return [];
  } finally {
    if (fd !== void 0) try {
      fs.closeSync(fd);
    } catch {
    }
  }
  if (ext === ".html" || ext === ".htm") text = text.replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, " ").replace(/<\/t[dh]>/gi, " | ").replace(/<\/(?:p|div|tr|li|br|h\d)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const lines = text.split(/\r?\n/).slice(0, 120).map((l) => l.length > MAX_CELL ? l.slice(0, MAX_CELL) : l);
  return textToBlocks(lines.join("\n")).slice(0, MAX_BLOCKS);
}
async function readSource(file, rm, maxBytes) {
  const want = { header: rm.sources.includes("header"), page1: rm.sources.includes("page1") };
  if (!want.header && !want.page1) return {};
  const ext = path.extname(file).toLowerCase();
  try {
    if (WORD_EXT.has(ext)) {
      const st = fs.statSync(file);
      if (st.size > maxBytes) return {};
      return readDocxBlocks(new Uint8Array(fs.readFileSync(file)), want);
    }
    if (ext === ".pdf") {
      if (!want.page1) return {};
      const st = fs.statSync(file);
      if (st.size > maxBytes) return {};
      const b = await readPdfPage1(new Uint8Array(fs.readFileSync(file)));
      return b ? { page1: b } : {};
    }
    if (TEXT_EXT.has(ext)) return want.page1 ? { page1: readTextBlocks(file, ext) } : {};
  } catch {
  }
  return {};
}
var MAX_SIDECAR = 1024 * 1024;
var isObj = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
var slash = (p) => p.split(path.sep).join("/");
var SidecarReader = class {
  constructor(roots) {
    this.roots = roots;
  }
  problems = [];
  libs = /* @__PURE__ */ new Map();
  readJson(file, label) {
    let st;
    try {
      st = fs.lstatSync(file);
    } catch {
      return void 0;
    }
    if (!st.isFile() || isSecretLike(path.basename(file))) {
      if (st.isSymbolicLink()) this.problems.push(`${label}: a symbolic link is never followed`);
      return void 0;
    }
    if (st.size > MAX_SIDECAR) {
      this.problems.push(`${label}: larger than 1 MB, not read`);
      return void 0;
    }
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      this.problems.push(`${label}: not valid JSON, not used`);
      return void 0;
    }
  }
  library(root) {
    if (this.libs.has(root)) return this.libs.get(root);
    const j = this.readJson(path.join(root, "library.meta.json"), "library.meta.json");
    let m = null;
    if (j !== void 0) {
      if (isObj(j)) m = j;
      else this.problems.push("library.meta.json: must be an object that maps relative paths to fields, not used");
    }
    this.libs.set(root, m);
    return m;
  }
  /** The sidecar data of one file (an empty result when it has none). */
  for(file) {
    let obj;
    for (const root of this.roots) {
      const rel = path.relative(root, file);
      if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
      const lib = this.library(root);
      const own = lib?.[slash(rel)];
      if (isObj(own)) {
        obj = { ...own };
        break;
      }
      if (own !== void 0) this.problems.push(`library.meta.json: the entry for ${slash(rel).slice(0, 80)} must be an object (ignored)`);
    }
    const j = this.readJson(file + ".meta.json", `${path.basename(file)}.meta.json`);
    if (j !== void 0) {
      if (isObj(j)) obj = { ...obj, ...j };
      else this.problems.push(`${path.basename(file)}.meta.json: must be an object (ignored)`);
    }
    if (!obj) return { sig: "" };
    for (const k of Object.keys(obj)) if (k.startsWith("$") || k.startsWith("_")) delete obj[k];
    return { obj, sig: createHash("sha1").update(JSON.stringify(Object.keys(obj).sort().map((k) => [k, obj[k]]))).digest("hex").slice(0, 16) };
  }
};
export {
  SidecarReader,
  pdfRows,
  readDocxBlocks,
  readPdfPage1,
  readSource,
  readTextBlocks
};
//# sourceMappingURL=metaSource-3SJIXGCX.js.map
