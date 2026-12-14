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
var IMG_SRC_PREFIX = "nxi:";
function htmlToBlocks(html, opts = {}) {
  const items = [];
  const trail = [];
  let pidx = 0;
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
  const hitsIn = (e, skipLists = false) => {
    const o = [];
    const w = (x) => {
      if (typeof x === "string") return;
      if (x.tag === "img") {
        const src = x.attrs["src"] ?? "";
        if (src.startsWith(IMG_SRC_PREFIX)) {
          const n = Number(src.slice(IMG_SRC_PREFIX.length));
          if (Number.isInteger(n)) o.push(n);
        }
        return;
      }
      if (skipLists && (x.tag === "ul" || x.tag === "ol")) return;
      x.kids.forEach(w);
    };
    w(e);
    return o;
  };
  const rowsOf = (t) => {
    const rows = [];
    const collect = (e) => {
      for (const c of e.kids) if (typeof c !== "string") {
        if (c.tag === "tr") rows.push(c);
        else if (["thead", "tbody", "tfoot"].includes(c.tag)) collect(c);
      }
    };
    collect(t);
    return rows;
  };
  const listHits = (list, p, out, counter = { n: 0 }) => {
    for (const li of list.kids) {
      if (typeof li === "string" || li.tag !== "li") continue;
      if (text(li, true)) counter.n++;
      for (const n of hitsIn(li, true)) out.push({ n, row: Math.max(0, counter.n - 1), pidx: p });
      for (const k of li.kids) if (typeof k !== "string" && (k.tag === "ul" || k.tag === "ol")) listHits(k, p, out, counter);
    }
  };
  const collectHits = (k, before) => {
    const p = pidx++;
    const hits = [];
    if (k.tag === "table") rowsOf(k).forEach((r, ri) => {
      for (const n of hitsIn(r)) hits.push({ n, row: ri, pidx: p });
    });
    else if (k.tag === "ul" || k.tag === "ol") listHits(k, p, hits);
    else for (const n of hitsIn(k)) hits.push({ n, pidx: p });
    if (!hits.length) return;
    if (items.length > before) items[items.length - 1].imgs = hits;
    else items.push({ block: null, key: "", imgs: hits });
  };
  const visit = (el) => {
    for (const k of el.kids) {
      const before = items.length;
      one(k);
      if (opts.images && typeof k !== "string" && /^(h[1-6]|p|ul|ol|table)$/.test(k.tag)) collectHits(k, before);
    }
  };
  const one = (k) => {
    {
      if (typeof k === "string") {
        const t = clean(k);
        if (t) add({ kind: "para", text: t, anchor: { headingPath: path() } }, t);
        return;
      }
      const m = /^h([1-6])$/.exec(k.tag);
      if (m) {
        const level = Number(m[1]);
        const t = text(k);
        if (!t) return;
        trail.length = level - 1;
        trail[level - 1] = t;
        add({ kind: "heading", level, text: t, anchor: { headingPath: path() } }, t);
        return;
      }
      if (k.tag === "p") {
        const t = text(k);
        if (t) add({ kind: "para", text: t, anchor: { headingPath: path() } }, t);
        return;
      }
      if (k.tag === "ul" || k.tag === "ol") {
        if (isFootnoteList(k)) {
          for (const li of k.kids) if (typeof li !== "string" && li.tag === "li") {
            const t = clean(text(li).replace(/↑/g, ""));
            if (t) add({ kind: "note", text: "Footnote: " + t, anchor: { headingPath: path() } });
          }
          return;
        }
        const out = [];
        listItems(k, 0, k.tag === "ol", out);
        if (out.length) add({ kind: "list", items: out, ordered: k.tag === "ol", anchor: { headingPath: path() } }, out[0].trim());
        return;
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
        if (!grid.length) return;
        const cols = Math.max(...grid.map((r) => r.length));
        const first = grid.flat().find((c) => c) ?? "";
        add({ kind: "table", markdown: renderTable(grid, true), rows: grid.length, cols, grid, header: true, anchor: { headingPath: path() } }, first);
        return;
      }
      visit(k);
    }
  };
  visit(parse(html));
  return items;
}

// src/extract/docxGroups.ts
var GROUP_TOKEN = /^nxg:(\d+):(\d+)\|/;
var docxTestHooks = { plainOnly: false, undeclaredNs: false };
function rangesOf(s, name) {
  const out = [];
  const re = new RegExp(`<${name}(?=[\\s>/])`, "g");
  let m;
  while (m = re.exec(s)) {
    const e = findClose(s, name, m.index);
    if (e < 0) break;
    out.push([m.index, e]);
    re.lastIndex = e;
  }
  return out;
}
function stripEmitted(s, emitted) {
  let out = s.replace(/<v:imagedata(?=[\s/>])[^>]*?(?:\/>|>\s*<\/v:imagedata>|>)/g, (t) => {
    const rid = attrOf(t, "r:id");
    return rid !== void 0 && emitted.has(rid) ? "" : t;
  });
  const ds = rangesOf(out, "w:drawing").filter(([a, b]) => {
    const seg = out.slice(a, b);
    if (!seg.includes("<pic:pic")) return false;
    const rids = [...seg.matchAll(/<a:blip\b[^>]*>/g)].map((m) => attrOf(m[0], "r:embed"));
    return rids.length > 0 && rids.every((r) => r !== void 0 && emitted.has(r));
  });
  for (let i = ds.length - 1; i >= 0; i--) out = out.slice(0, ds[i][0]) + out.slice(ds[i][1]);
  return out;
}
var escAttr = (s) => s.replace(/"/g, "&quot;");
var attrOf = (tag, name) => {
  const m = new RegExp(`(?<![\\w:.-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? m[1] ?? m[2] : void 0;
};
var DRAWING_NS = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
var num = (v) => {
  if (v === void 0) return void 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : void 0;
};
var round = (n) => Math.round(n * 1e6) / 1e6;
function findClose(s, name, open) {
  const re = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*?(/?)>`, "g");
  re.lastIndex = open;
  let depth = 0;
  let m;
  while (m = re.exec(s)) {
    if (m[1]) {
      depth--;
      if (depth === 0) return m.index + m[0].length;
    } else if (m[2]) {
      if (depth === 0) return m.index + m[0].length;
    } else depth++;
  }
  return -1;
}
function box(pic, space) {
  if (!space) return void 0;
  const sp = /<pic:spPr\b[\s\S]*?<\/pic:spPr>/.exec(pic)?.[0];
  if (!sp) return void 0;
  const off = /<a:off\b[^>]*>/.exec(sp)?.[0];
  const ext = /<a:ext\b[^>]*>/.exec(sp)?.[0];
  if (!off || !ext) return void 0;
  const x = num(attrOf(off, "x")), y = num(attrOf(off, "y")), w = num(attrOf(ext, "cx")), h = num(attrOf(ext, "cy"));
  if (x === void 0 || y === void 0 || w === void 0 || h === void 0) return void 0;
  return { x: round((x - space.ox) / space.cx), y: round((y - space.oy) / space.cy), w: round(w / space.cx), h: round(h / space.cy) };
}
var PIC_NS = "http://schemas.openxmlformats.org/drawingml/2006/picture";
function withPicNs(t) {
  return /^<pic:pic\b[^>]*\bxmlns:pic=/.test(t) ? t : t.replace(/^<pic:pic/, `<pic:pic xmlns:pic="${PIC_NS}"`);
}
function shapeFill(wsp) {
  const so = /<wps:spPr(?=[\s>])(?![^>]*\/>)[^>]*>/.exec(wsp);
  if (!so) return void 0;
  const se = findClose(wsp, "wps:spPr", so.index);
  if (se < 0) return void 0;
  const sp = wsp.slice(so.index, se);
  const bf = /<a:blipFill(?=[\s>])[\s\S]*?<\/a:blipFill>/.exec(sp)?.[0];
  if (!bf) return void 0;
  const rid = attrOf(/<a:blip\b[^>]*>/.exec(bf)?.[0] ?? "", "r:embed");
  if (!rid) return void 0;
  const np = /<wps:cNvPr\b[^>]*>/.exec(wsp)?.[0] ?? "";
  const alt = attrOf(np, "descr")?.trim() ? attrOf(np, "descr") : attrOf(np, "title")?.trim() ? attrOf(np, "title") : void 0;
  const spPic = sp.replace(/<(\/?)wps:spPr(?=[\s/>])/g, "<$1pic:spPr").replace(/<a:blipFill[\s\S]*?<\/a:blipFill>/, "");
  return { pic: `<pic:pic xmlns:pic="${PIC_NS}"><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill>${spPic}</pic:pic>`, rid, ...alt ? { alt } : {} };
}
function asPicPic(xml, name) {
  if (name === "pic:pic") return xml;
  const t = xml.replace(/<(\/?)wpg:(pic|nvPicPr|cNvPr|cNvPicPr|blipFill|spPr)(?=[\s/>])/g, "<$1pic:$2");
  return withPicNs(t);
}
function flattenDrawing(d, id) {
  const docPr = /<wp:docPr\b[^>]*>/.exec(d)?.[0] ?? "";
  const groupAlt = attrOf(docPr, "descr")?.trim() ? attrOf(docPr, "descr") : attrOf(docPr, "title") ?? "";
  const grp = /<wpg:grpSpPr\b[\s\S]*?<\/wpg:grpSpPr>/.exec(d)?.[0] ?? "";
  const chOff = /<a:chOff\b[^>]*>/.exec(grp)?.[0];
  const chExt = /<a:chExt\b[^>]*>/.exec(grp)?.[0];
  let space;
  if (chOff && chExt) {
    const ox = num(attrOf(chOff, "x")), oy = num(attrOf(chOff, "y")), cx = num(attrOf(chExt, "cx")), cy = num(attrOf(chExt, "cy"));
    if (ox !== void 0 && oy !== void 0 && cx && cy && cx > 0 && cy > 0) space = { ox, oy, cx, cy };
  }
  const boxes = rangesOf(d, "w:txbxContent");
  const inBox = (i) => boxes.some(([a, b]) => i > a && i < b);
  const pics = [];
  const re = /<(\/?)(wpg:wgp|wpg:grpSp|pic:pic|wpg:pic|wps:wsp)(?=[\s/>])[^>]*?(\/?)>/g;
  let depth = 0;
  let m;
  while (m = re.exec(d)) {
    if (m[2] === "wpg:wgp" || m[2] === "wpg:grpSp") {
      if (m[1]) depth--;
      else if (!m[3]) depth++;
      continue;
    }
    if (m[1] || m[3]) continue;
    const end = findClose(d, m[2], m.index);
    if (end < 0) break;
    const seg = d.slice(m.index, end);
    if (m[2] === "wps:wsp") {
      const sp = shapeFill(seg);
      if (sp && !inBox(m.index)) pics.push({ xml: sp.pic, depth, boxXml: sp.pic, shape: true, ...sp.alt ? { alt: sp.alt } : {} });
      continue;
    }
    re.lastIndex = end;
    if (m[2] === "wpg:pic") {
      const is = /<pic:pic(?=[\s/>])/.exec(seg);
      const ie = is ? findClose(seg, "pic:pic", is.index) : -1;
      if (is && ie > 0) {
        const inner = withPicNs(seg.slice(is.index, ie));
        const own = /<pic:spPr\b[\s\S]*?<\/pic:spPr>/.exec(inner)?.[0];
        const outerSp = /<wpg:spPr(?=[\s>])(?![^>]*\/>)[^>]*>[\s\S]*?<\/wpg:spPr>/.exec(seg)?.[0];
        const outerAlt = attrOf(/<wpg:cNvPr\b[^>]*>/.exec(seg)?.[0] ?? "", "descr");
        pics.push({ xml: inner, depth, boxXml: own && /<a:off\b/.test(own) ? inner : outerSp ? outerSp.replace(/wpg:spPr/g, "pic:spPr") : inner, ...outerAlt?.trim() ? { alt: outerAlt } : {} });
        continue;
      }
    }
    const x = asPicPic(seg, m[2]);
    pics.push({ xml: x, depth, boxXml: x, ...inBox(m.index) ? { tb: true } : {} });
  }
  if (!pics.length) return void 0;
  const rec = { id, count: pics.length, boxes: [] };
  const drawings = pics.map((p, i) => {
    rec.boxes.push(p.depth === 1 && !p.tb ? box(p.boxXml, space) : void 0);
    const own = /<pic:cNvPr\b[^>]*>/.exec(p.xml)?.[0] ?? "";
    const alt = attrOf(own, "descr")?.trim() ? attrOf(own, "descr") : attrOf(own, "title")?.trim() ? attrOf(own, "title") : p.alt ?? groupAlt;
    return `<w:drawing><wp:inline ${DRAWING_NS}><wp:docPr id="0" name="nxg" descr="nxg:${id}:${i}|${p.shape || p.tb ? `nxm:${p.shape ? "s" : ""}${p.tb ? "t" : ""}|` : ""}${escAttr(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${p.xml}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  });
  return { drawings, rec };
}
function flattenGroups(xml) {
  if (!xml.includes("<wpg:wgp")) return { xml, groups: [], unread: 0, unreadRids: [] };
  const groups = [];
  let out = "";
  let pos = 0;
  let unread = 0;
  const unreadRids = [];
  const ridsOf = (seg) => [...seg.matchAll(/(?<![\w:.-])r:embed\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((x) => x[1] ?? x[2]);
  const embeds = (seg) => (seg.match(/(?<![\w:.-])r:embed\s*=/g) ?? []).length;
  const re = /<(w:drawing|mc:AlternateContent)(?=[\s>])/g;
  let m;
  while (m = re.exec(xml)) {
    const name = m[1];
    const end = findClose(xml, name, m.index);
    if (end < 0) break;
    const seg = xml.slice(m.index, end);
    if (!seg.includes("<wpg:wgp")) {
      if (name === "w:drawing") re.lastIndex = end;
      continue;
    }
    if (name === "w:drawing") {
      const f = flattenDrawing(seg, groups.length + 1);
      re.lastIndex = end;
      if (!f) {
        unread += embeds(seg);
        unreadRids.push(...ridsOf(seg));
        continue;
      }
      groups.push(f.rec);
      out += xml.slice(pos, m.index) + f.drawings.join("");
      pos = end;
      continue;
    }
    const cs = seg.indexOf("<mc:Choice");
    const ce = cs >= 0 ? findClose(seg, "mc:Choice", cs) : -1;
    const choice = cs >= 0 && ce > cs ? seg.slice(cs, ce) : "";
    if (!choice.includes("<wpg:wgp")) continue;
    re.lastIndex = end;
    const drawings = [];
    const dre = /<w:drawing(?=[\s>])/g;
    let dm;
    while (dm = dre.exec(choice)) {
      const de = findClose(choice, "w:drawing", dm.index);
      if (de < 0) break;
      dre.lastIndex = de;
      const dseg = choice.slice(dm.index, de);
      if (!dseg.includes("<wpg:wgp")) continue;
      const f = flattenDrawing(dseg, groups.length + 1);
      if (!f) {
        unread += embeds(dseg);
        unreadRids.push(...ridsOf(dseg));
        continue;
      }
      groups.push(f.rec);
      drawings.push(...f.drawings);
    }
    if (!drawings.length) continue;
    const fs = seg.indexOf("<mc:Fallback");
    const fe = fs >= 0 ? findClose(seg, "mc:Fallback", fs) : -1;
    const emitted = new Set(drawings.flatMap((x) => [...x.matchAll(/<a:blip\b[^>]*>/g)].map((b) => attrOf(b[0], "r:embed")).filter((r) => r !== void 0)));
    const kept = fs >= 0 && fe > fs ? seg.slice(0, fs) + stripEmitted(seg.slice(fs, fe), emitted) + seg.slice(fe) : seg;
    out += xml.slice(pos, m.index) + drawings.join("") + kept;
    pos = end;
  }
  return { xml: out + xml.slice(pos), groups, unread, unreadRids };
}

// src/extract/docxShapes.ts
var MARK_TOKEN = /^nxm:([ts]+)\|/;
var PIC_NS2 = "http://schemas.openxmlformats.org/drawingml/2006/picture";
function relationshipIds(relsXml) {
  const ids = /* @__PURE__ */ new Set();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attrOf(m[0], "Id");
    if (id !== void 0) ids.add(id);
  }
  return ids;
}
function dropDanglingPictures(xml, ok) {
  const missing = /* @__PURE__ */ new Set();
  if (!/<(a:blip|v:imagedata)(?=[\s/>])/.test(xml)) return { xml, missing };
  let out = "";
  let pos = 0;
  const re = /<(a:blip|v:imagedata)(?=[\s/>])[^>]*>/g;
  let m;
  while (m = re.exec(xml)) {
    const rid = attrOf(m[0], m[1] === "a:blip" ? "r:embed" : "r:id");
    if (!rid || ok.has(rid)) continue;
    missing.add(rid);
    const end = m[0].endsWith("/>") ? m.index + m[0].length : findClose(xml, m[1], m.index);
    const cut = end > 0 ? end : m.index + m[0].length;
    out += xml.slice(pos, m.index);
    pos = cut;
    re.lastIndex = cut;
  }
  return { xml: out + xml.slice(pos), missing };
}
var docPrAlt = (s) => {
  const t = /<wp:docPr\b[^>]*>/.exec(s)?.[0] ?? "";
  return attrOf(t, "descr")?.trim() ? attrOf(t, "descr") : attrOf(t, "title") ?? "";
};
var partOf = (seg, name) => {
  const i = seg.search(new RegExp(`<${name}(?=[\\s>/])`));
  if (i < 0) return "";
  const e = findClose(seg, name, i);
  return e > i ? seg.slice(i, e) : "";
};
function drawingPics(seg, at, kinds) {
  if (!seg.includes("<pic:pic")) return [];
  const alt = docPrAlt(seg);
  const out = [];
  for (const b of seg.matchAll(/<a:blip\b[^>]*>/g)) {
    const rid = attrOf(b[0], "r:embed");
    if (rid) out.push({ rid, alt, at, kinds });
  }
  return out;
}
var vmlPics = (seg, at, kinds) => [...seg.matchAll(/<v:imagedata\b[^>]*>/g)].flatMap((b) => {
  const rid = attrOf(b[0], "r:id");
  return rid ? [{ rid, alt: attrOf(b[0], "o:title") ?? "", at, kinds }] : [];
});
function picturesIn(c, at) {
  const out = [];
  const re = /<(mc:AlternateContent|w:drawing|w:pict)(?=[\s/>])/g;
  let m;
  while (m = re.exec(c)) {
    const end = findClose(c, m[1], m.index);
    if (end < 0) break;
    const seg = c.slice(m.index, end);
    re.lastIndex = end;
    if (m[1] === "w:drawing") out.push(...drawingPics(seg, at, "t"));
    else if (m[1] === "w:pict") out.push(...vmlPics(seg, at, "t"));
    else {
      const d = rangesOf(partOf(seg, "mc:Choice"), "w:drawing").flatMap(([s, e]) => drawingPics(partOf(seg, "mc:Choice").slice(s, e), at, "t"));
      out.push(...d.length ? d : vmlPics(partOf(seg, "mc:Fallback"), at, "t"));
    }
  }
  return out;
}
var inline2 = (p) => `<w:drawing><wp:inline${docxTestHooks.undeclaredNs ? "" : " " + DRAWING_NS}><wp:docPr id="0" name="nxm" descr="${p.kinds ? `nxm:${p.kinds}|` : ""}${escAttr(p.alt)}"/><a:graphic><a:graphicData uri="${PIC_NS2}"><pic:pic xmlns:pic="${PIC_NS2}"><pic:blipFill><a:blip r:embed="${p.rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
function liftHost(seg, kind) {
  if (kind === "w:pict") {
    const boxes2 = rangesOf(seg, "w:txbxContent");
    const pics2 = [];
    for (const b of seg.matchAll(/<v:imagedata\b[^>]*>/g)) {
      const rid = attrOf(b[0], "r:id");
      if (rid) pics2.push({ rid, alt: attrOf(b[0], "o:title") ?? "", at: b.index, kinds: boxes2.some(([s, e]) => b.index > s && b.index < e) ? "t" : "" });
    }
    for (const d of rangesOf(seg, "w:drawing")) if (boxes2.some(([s, e]) => d[0] > s && d[0] < e)) pics2.push(...drawingPics(seg.slice(d[0], d[1]), d[0], "t"));
    return pics2.length ? { pics: pics2.sort((a, b) => a.at - b.at), text: stripEmitted(seg, new Set(pics2.map((p) => p.rid))) } : void 0;
  }
  let src = seg;
  let isAc = false;
  if (kind === "mc:AlternateContent") {
    isAc = true;
    src = partOf(seg, "mc:Choice");
    if (!src) {
      const fb = partOf(seg, "mc:Fallback");
      if (seg.includes("<mc:Choice") || !fb.includes("<w:txbxContent")) return void 0;
      const r = liftHost(fb, "w:pict");
      return r && { pics: r.pics, text: seg.replace(fb, () => r.text) };
    }
  }
  const boxes = rangesOf(src, "w:txbxContent");
  const inBox = (i) => boxes.some(([s, e]) => i > s && i < e);
  const pics = [];
  for (const [s, e] of rangesOf(src, "wps:wsp")) {
    if (inBox(s)) continue;
    const f = shapeFill(src.slice(s, e));
    if (f) pics.push({ rid: f.rid, alt: docPrAlt(src) || f.alt || "", at: s, kinds: "s" });
  }
  for (const [s, e] of boxes) pics.push(...picturesIn(src.slice(s, e), s));
  if (isAc && !pics.length) {
    for (const [s, e] of rangesOf(src, "w:drawing")) if (!inBox(s)) pics.push(...drawingPics(src.slice(s, e), s, ""));
  }
  if (!pics.length) return void 0;
  pics.sort((a, b) => a.at - b.at);
  if (!isAc) return { pics, text: seg };
  const fs = seg.indexOf("<mc:Fallback");
  const fe = fs >= 0 ? findClose(seg, "mc:Fallback", fs) : -1;
  return { pics, text: fe > fs && fs >= 0 ? seg.slice(0, fs) + stripEmitted(seg.slice(fs, fe), new Set(pics.map((p) => p.rid))) + seg.slice(fe) : seg };
}
function liftPictures(xml) {
  if (!/<(w:txbxContent|wps:wsp|v:imagedata|mc:AlternateContent)/.test(xml)) return { xml, lifted: 0 };
  let out = "";
  let pos = 0;
  let lifted = 0;
  const re = /<(mc:AlternateContent|w:drawing|w:pict)(?=[\s/>])/g;
  let m;
  while (m = re.exec(xml)) {
    const end = findClose(xml, m[1], m.index);
    if (end < 0) break;
    const seg = xml.slice(m.index, end);
    re.lastIndex = end;
    if (seg.includes("<wpg:wgp")) continue;
    const r = liftHost(seg, m[1]);
    if (!r) continue;
    out += xml.slice(pos, m.index) + r.text + r.pics.map(inline2).join("");
    pos = end;
    lifted += r.pics.length;
  }
  return lifted ? { xml: out + xml.slice(pos), lifted } : { xml, lifted: 0 };
}

// src/extract/imageInfo.ts
var DISPLAYABLE_IMAGE_TYPES = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp", "image/svg+xml"]);
var eq = (b, at, s) => {
  if (b.length < at + s.length) return false;
  for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
  return true;
};
var u16le = (b, o) => b[o] | b[o + 1] << 8;
var u16be = (b, o) => b[o] << 8 | b[o + 1];
var u32be = (b, o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0;
var i32le = (b, o) => b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24 | 0;
var size = (width, height) => width > 0 && height > 0 && width < 1e6 && height < 1e6 ? { width, height } : {};
function sniffImage(b) {
  if (b.length >= 24 && b[0] === 137 && eq(b, 1, "PNG") && eq(b, 12, "IHDR")) return { mediaType: "image/png", ...size(u32be(b, 16), u32be(b, 20)) };
  if (b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 255) {
        i++;
        continue;
      }
      const m = b[i + 1];
      if (m === 255) {
        i++;
        continue;
      }
      if (m === 216 || m === 1 || m >= 208 && m <= 215) {
        i += 2;
        continue;
      }
      if (m === 217 || m === 218) break;
      const len = u16be(b, i + 2);
      if (m >= 192 && m <= 207 && m !== 196 && m !== 200 && m !== 204) return { mediaType: "image/jpeg", ...size(u16be(b, i + 7), u16be(b, i + 5)) };
      i += 2 + Math.max(2, len);
    }
    return { mediaType: "image/jpeg" };
  }
  if (b.length >= 10 && (eq(b, 0, "GIF87a") || eq(b, 0, "GIF89a"))) return { mediaType: "image/gif", ...size(u16le(b, 6), u16le(b, 8)) };
  if (b.length >= 16 && eq(b, 0, "RIFF") && eq(b, 8, "WEBP")) {
    if (eq(b, 12, "VP8X") && b.length >= 30) return { mediaType: "image/webp", ...size(1 + (b[24] | b[25] << 8 | b[26] << 16), 1 + (b[27] | b[28] << 8 | b[29] << 16)) };
    if (eq(b, 12, "VP8L") && b.length >= 25 && b[20] === 47) {
      const v = (b[21] | b[22] << 8 | b[23] << 16 | b[24] << 24) >>> 0;
      return { mediaType: "image/webp", ...size(1 + (v & 16383), 1 + (v >>> 14 & 16383)) };
    }
    if (eq(b, 12, "VP8 ") && b.length >= 30 && b[23] === 157 && b[24] === 1 && b[25] === 42) return { mediaType: "image/webp", ...size(u16le(b, 26) & 16383, u16le(b, 28) & 16383) };
    return { mediaType: "image/webp" };
  }
  if (b.length >= 26 && b[0] === 66 && b[1] === 77) return { mediaType: "image/bmp", ...size(Math.abs(i32le(b, 18)), Math.abs(i32le(b, 22))) };
  const head = new TextDecoder("utf-8").decode(b.subarray(0, 512)).replace(/^﻿/, "");
  if (/<svg[\s>]/i.test(head)) return { mediaType: "image/svg+xml" };
  return {};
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

// src/extract/types.ts
var DEFAULT_MAX_IMAGES = 100;
var DEFAULT_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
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
    let size2 = 0;
    file.ondata = (err, chunk, final) => {
      if (guardErr) return;
      if (err) {
        guardErr = new ExtractError("corrupt", "corrupt ZIP entry " + JSON.stringify(file.name.slice(0, 80)) + ": " + oneLine(err));
        return;
      }
      size2 += chunk.length;
      total += chunk.length;
      const stop = (m) => {
        guardErr = new ExtractError("unsafe", "zip guard: " + m);
        parts.length = 0;
        file.terminate();
      };
      if (size2 > limits.maxEntryBytes) return stop(`entry exceeds ${limits.maxEntryBytes} bytes while inflating`);
      if (total > limits.maxTotalBytes) return stop(`total exceeds ${limits.maxTotalBytes} bytes while inflating`);
      if (size2 > limits.ratioFloorBytes && size2 / comp > limits.maxRatio) return stop(`compression ratio above ${limits.maxRatio}:1 while inflating`);
      parts.push(chunk);
      if (final) result.set(file.name, parts.length === 1 ? parts[0] : concat(parts, size2));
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
function concat(parts, size2) {
  const out = new Uint8Array(size2);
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
async function collectImages(ctx, entries, mediaNames, docXml, grabbed, placed, bodyCount, groups, unreadRids, warn) {
  const maxImages = Math.max(0, ctx.config.maxImages ?? DEFAULT_MAX_IMAGES);
  const maxBytes = Math.max(1, ctx.config.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES);
  const nameBySha = /* @__PURE__ */ new Map();
  const mediaShas = /* @__PURE__ */ new Set();
  for (const n of mediaNames) {
    const sha = await sha256Hex(entries.get(n));
    mediaShas.add(sha);
    if (!nameBySha.has(sha)) nameBySha.set(sha, n.replace(/^.*\//, ""));
  }
  const xml = bytesToText(docXml);
  let linked = 0;
  for (const m of xml.matchAll(/<a:blip\b[^>]*>/g)) if (/(?<![\w:.-])r:link\s*=/.test(m[0]) && !/(?<![\w:.-])r:embed\s*=/.test(m[0])) linked++;
  if (linked) warn(`${linked} linked (external) image(s) are not stored in the document: no bytes to extract`);
  const out = [];
  const unsupported = /* @__PURE__ */ new Map();
  let tooBig = 0;
  let beyond = 0;
  let unread = 0;
  const returned = /* @__PURE__ */ new Set();
  for (const p of placed) {
    const rec = grabbed.get(p.n);
    if (!rec) continue;
    if (!rec.bytes || !rec.bytes.length) {
      unread++;
      continue;
    }
    const sha = await sha256Hex(rec.bytes);
    const info = sniffImage(rec.bytes);
    const mediaType = info.mediaType ?? (rec.contentType || "application/octet-stream");
    if (!DISPLAYABLE_IMAGE_TYPES.has(mediaType)) {
      unsupported.set(mediaType, (unsupported.get(mediaType) ?? 0) + 1);
      continue;
    }
    if (rec.bytes.length > maxBytes) {
      tooBig++;
      continue;
    }
    if (out.length >= maxImages) {
      beyond++;
      continue;
    }
    const nextBlockIndex = p.blockIndex + 1 < bodyCount ? p.blockIndex + 1 : void 0;
    const name = nameBySha.get(sha);
    const place = { blockIndex: p.blockIndex, paragraphIndex: p.pidx };
    if (p.row !== void 0) place.row = p.row;
    if (nextBlockIndex !== void 0) place.nextBlockIndex = nextBlockIndex;
    if (p.page !== void 0) place.page = p.page;
    let group;
    if (rec.group) {
      const g = groups.find((x) => x.id === rec.group.id);
      if (g) {
        const b = g.boxes[rec.group.index];
        group = { id: g.id, index: rec.group.index, count: g.count, ...b ? { box: b } : {} };
        returned.add(g.id);
      }
    }
    out.push({ mediaType, bytes: rec.bytes, sha256: sha, ...info.width ? { width: info.width, height: info.height } : {}, ...name ? { name } : {}, ...rec.alt ? { alt: rec.alt } : {}, place, ...group ? { group } : {}, ...rec.inTextBox ? { inTextBox: true } : {}, ...rec.shapeFill ? { shapeFill: true } : {} });
  }
  const lost = groups.filter((g) => !returned.has(g.id)).reduce((a, g) => a + g.count, 0);
  if (lost) warn(`${lost} picture(s) inside a drawing group not extracted`);
  for (const [t, n] of unsupported) warn(`${n} image(s) of type ${t} not extracted (a browser cannot display this type; convert the picture to PNG or JPEG in the document)`);
  if (tooBig) warn(`${tooBig} image(s) larger than ${maxBytes} bytes (maxImageBytes) not extracted`);
  if (beyond) warn(`${beyond} image(s) beyond the limit of ${maxImages} (maxImages) not extracted`);
  if (unread) warn(`${unread} image(s) could not be read from the document`);
  const grabbedShas = /* @__PURE__ */ new Set();
  for (const r of grabbed.values()) if (r.bytes) grabbedShas.add(await sha256Hex(r.bytes));
  const shaOfRid = /* @__PURE__ */ new Map();
  const relsRaw = entries.get("word/_rels/document.xml.rels");
  if (relsRaw) for (const m of bytesToText(relsRaw).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attrOf(m[0], "Id");
    const target = attrOf(m[0], "Target");
    if (!id || !target || /\bTargetMode\s*=\s*["']External["']/i.test(m[0])) continue;
    const e = entries.get(target.startsWith("/") ? target.slice(1) : "word/" + target);
    if (e && mediaNames.includes(target.startsWith("/") ? target.slice(1) : "word/" + target)) shaOfRid.set(id, await sha256Hex(e));
  }
  const referenced = /* @__PURE__ */ new Set();
  for (const m of xml.matchAll(/(?<![\w:.-])r:(?:embed|id|link)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const h = shaOfRid.get(m[1] ?? m[2]);
    if (h) referenced.add(h);
  }
  const unreadShas = /* @__PURE__ */ new Set();
  for (const id of unreadRids) {
    const h = shaOfRid.get(id);
    if (h) unreadShas.add(h);
  }
  const notFollowed = [...referenced].filter((h) => !grabbedShas.has(h) && !unreadShas.has(h)).length;
  if (notFollowed) warn(`${notFollowed} picture(s) in the document body are in a place this reader does not follow and are not extracted`);
  const notInBody = [...mediaShas].filter((h) => !grabbedShas.has(h) && !referenced.has(h)).length;
  if (notInBody) warn(`${notInBody} picture file(s) in the package are not in the document body (header, footer, text box or unused) and are not extracted`);
  return out;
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
    const wantImages = ctx.config.images === true;
    const mediaNames = [...entries.keys()].filter((n) => /^word\/media\//i.test(n));
    if (mediaNames.length && !wantImages) warn(`${mediaNames.length} embedded image(s) not extracted (no OCR in this release)`);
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
    let groups = [];
    let unreadRids = [];
    const cd = clean2["word/document.xml"];
    let plainDoc;
    if (wantImages && cd) {
      const before = bytesToText(cd);
      let x = before;
      const dang = dropDanglingPictures(x, relationshipIds(clean2["word/_rels/document.xml.rels"] ? bytesToText(clean2["word/_rels/document.xml.rels"]) : ""));
      x = dang.xml;
      if (dang.missing.size) warn(`${dang.missing.size} picture reference(s) point at a part that is not in the file`);
      const plainXml = x;
      if (!docxTestHooks.plainOnly) {
        const f = flattenGroups(x);
        x = f.xml;
        if (f.groups.length) groups = f.groups;
        unreadRids = f.unreadRids;
        if (f.unread) warn(`${f.unread} picture(s) in a drawing group could not be read (the group's layout is not one this reader knows)`);
        x = liftPictures(x).xml;
        if (x !== plainXml) plainDoc = new TextEncoder().encode(plainXml);
      }
      if (x !== before) clean2["word/document.xml"] = new TextEncoder().encode(x);
    }
    let html = "";
    let messages = 0;
    let firstMessage = "";
    const grabbed = /* @__PURE__ */ new Map();
    let seq = 0;
    const convertImage = wantImages ? mammoth.images.imgElement(async (image) => {
      const n = seq++;
      const rec = { contentType: String(image.contentType ?? "") };
      if (typeof image.altText === "string") {
        let alt = image.altText;
        const t = GROUP_TOKEN.exec(alt);
        if (t) {
          rec.group = { id: Number(t[1]), index: Number(t[2]) };
          alt = alt.slice(t[0].length);
        }
        const k = MARK_TOKEN.exec(alt);
        if (k) {
          if (k[1].includes("t")) rec.inTextBox = true;
          if (k[1].includes("s")) rec.shapeFill = true;
          alt = alt.slice(k[0].length);
        }
        alt = alt.trim();
        if (alt) rec.alt = alt;
      }
      try {
        rec.bytes = new Uint8Array(await image.readAsArrayBuffer());
      } catch {
        rec.failed = true;
      }
      grabbed.set(n, rec);
      return { src: IMG_SRC_PREFIX + n };
    }) : mammoth.images.imgElement(() => Promise.resolve({ src: "" }));
    const convert = async (doc) => {
      try {
        const r = await mammoth.convertToHtml(mammothInput(zipSync(doc, { level: 1 })), { convertImage, ignoreEmptyParagraphs: true });
        return { html: r.value, messages: r.messages.length, first: r.messages[0]?.message ?? "" };
      } catch (e) {
        throw new ExtractError("corrupt", "Word document could not be converted: " + oneLine(e));
      }
    };
    {
      const r = await convert(clean2);
      html = r.html;
      messages = r.messages;
      firstMessage = r.first;
    }
    if (messages) warn(`mammoth reported ${messages} conversion message(s); first: ${oneLine(firstMessage)}`);
    let plainHtml;
    if (plainDoc) {
      try {
        plainHtml = (await convert({ ...clean2, "word/document.xml": plainDoc })).html;
      } catch {
        plainHtml = void 0;
      }
    }
    const items = htmlToBlocks(html, wantImages ? { images: true } : {});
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
    const lay = (its) => {
      const blocks2 = [];
      let ptr = 0;
      let page2;
      let path = [];
      const placed2 = [];
      const emitBoxes = (p, at) => {
        for (const t of p.boxes) {
          const anchor = { headingPath: [...path] };
          if (at !== void 0) anchor.page = at;
          blocks2.push({ kind: "note", text: "Text box: " + norm(t), anchor });
        }
      };
      for (const it of its) {
        if (!it.block) {
          for (const h of it.imgs ?? []) placed2.push({ n: h.n, blockIndex: blocks2.length - 1, pidx: h.pidx, ...page2 !== void 0 ? { page: page2 } : {} });
          continue;
        }
        let hostBoxes = null;
        const k = norm(it.key).slice(0, 40);
        if (k && ptr < paras.length) {
          let j = -1;
          for (let q = ptr; q < Math.min(paras.length, ptr + 80); q++) if (norm(paras[q].text).startsWith(k)) {
            j = q;
            break;
          }
          if (j >= 0) {
            for (let q = ptr; q < j; q++) emitBoxes(paras[q], pageOf(paras[q]) ?? page2);
            page2 = pageOf(paras[j]) ?? page2;
            hostBoxes = paras[j];
            ptr = j + 1;
          }
        }
        if (page2 !== void 0) it.block.anchor.page = page2;
        if (it.block.anchor.headingPath) path = it.block.anchor.headingPath;
        blocks2.push(it.block);
        for (const h of it.imgs ?? []) placed2.push({ n: h.n, blockIndex: blocks2.length - 1, ...h.row !== void 0 ? { row: h.row } : {}, pidx: h.pidx, ...page2 !== void 0 ? { page: page2 } : {} });
        if (hostBoxes) emitBoxes(hostBoxes, page2);
      }
      for (; ptr < paras.length; ptr++) emitBoxes(paras[ptr], pageOf(paras[ptr]) ?? page2);
      return { blocks: blocks2, placed: placed2, page: page2 };
    };
    const main = lay(items);
    const blocks = main.blocks;
    let placed = main.placed;
    const page = main.page;
    const bodyCount = blocks.length;
    if (plainHtml !== void 0) {
      const have = /* @__PURE__ */ new Set();
      for (const p of placed) {
        const b = grabbed.get(p.n)?.bytes;
        if (b?.length) have.add(await sha256Hex(b));
      }
      const extra = [];
      const seenPlain = /* @__PURE__ */ new Set();
      for (const p of lay(htmlToBlocks(plainHtml, { images: true })).placed) {
        const b = grabbed.get(p.n)?.bytes;
        if (!b?.length) continue;
        const h = await sha256Hex(b);
        if (have.has(h) || seenPlain.has(h)) continue;
        seenPlain.add(h);
        extra.push({ ...p, blockIndex: Math.min(p.blockIndex, bodyCount - 1) });
      }
      if (extra.length) {
        const keyLess = (a, b) => a.blockIndex < b.blockIndex || a.blockIndex === b.blockIndex && a.pidx < b.pidx;
        const merged = [...placed];
        for (const e of extra) {
          let i = merged.findIndex((m) => keyLess(e, m));
          if (i < 0) i = merged.length;
          merged.splice(i, 0, e);
        }
        placed = merged;
        warn(`${extra.length} picture(s) were read the plain way because the shape reader missed them`);
      }
    }
    for (const t of headerFooterNotes(entries, warn)) blocks.push({ kind: "note", text: t, anchor: {} });
    const meta = coreMeta(entries);
    if (mode && page !== void 0) meta.pages = 1 + (mode === "lr" ? counters.lr : counters.br);
    const out = { meta, blocks, quality: blocks.length ? "native" : "empty", warnings, extractor: { id: docxExtractor.id, version: docxExtractor.version } };
    if (wantImages) out.images = await collectImages(ctx, entries, mediaNames, docXml, grabbed, placed, bodyCount, groups, unreadRids, warn);
    return out;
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
import { extractImages, getDocumentProxy } from "unpdf";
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
        const box2 = parseRange(String(mc["@_ref"] ?? ""));
        if (!box2) continue;
        const v = cells.get(box2.r1)?.get(box2.c1);
        if (v === void 0) continue;
        if ((box2.r2 - box2.r1 + 1) * (box2.c2 - box2.c1 + 1) > MAX_MERGE_CELLS) {
          warn(`sheet ${JSON.stringify(name)}: merged range ${mc["@_ref"]} too large to expand`);
          continue;
        }
        for (let r = box2.r1; r <= box2.r2; r++) for (let c = box2.c1; c <= box2.c2; c++) if (!(r === box2.r1 && c === box2.c1)) put(r, c, v);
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
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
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
//# sourceMappingURL=chunk-QY745WIR.js.map
