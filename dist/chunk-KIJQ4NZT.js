import {
  resolveFormat
} from "./chunk-6AC6YFER.js";
import {
  arr,
  bytesToText,
  decodeEntities,
  makeParser,
  parseXml,
  stripDoctype,
  textOf
} from "./chunk-6L7YXRPE.js";
import {
  a1,
  parseA1,
  parseRange,
  rangeText,
  renderTable
} from "./chunk-B3UDNYKL.js";
import {
  pdfExtractor
} from "./chunk-RXPX2GTB.js";
import {
  basename,
  extname,
  tick
} from "./chunk-KZNICVLK.js";
import {
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
  ExtractError,
  oneLine,
  readZipSafe
} from "./chunk-KMMJQDIJ.js";
import {
  sha256Hex
} from "./chunk-3SYJYB7Y.js";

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

// src/extract/docxXml.ts
var attrOf = (tag, name) => {
  const m = new RegExp(`(?<![\\w:.-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? m[1] ?? m[2] : void 0;
};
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
function altParts(seg) {
  const out = {};
  const open = /^<mc:AlternateContent(?=[\s>/])[^>]*>/.exec(seg);
  if (!open || open[0].endsWith("/>")) return out;
  const re = /<mc:(Choice|Fallback)(?=[\s>/])/g;
  re.lastIndex = open[0].length;
  let m;
  while (m = re.exec(seg)) {
    const e = findClose(seg, `mc:${m[1]}`, m.index);
    if (e < 0) break;
    if (m[1] === "Choice") out.choice ??= [m.index, e];
    else out.fallback ??= [m.index, e];
    re.lastIndex = e;
  }
  return out;
}
var MAX_ALTERNATE_CONTENT_DEPTH = 8;
var MAX_ALTERNATE_CONTENT_COUNT = 1e5;
function alternateContentLimit(xml) {
  if (!xml.includes("<mc:AlternateContent")) return void 0;
  const re = /<(\/?)mc:AlternateContent(?=[\s>/])[^>]*?(\/?)>/g;
  let depth = 0;
  let count = 0;
  let m;
  while (m = re.exec(xml)) {
    if (m[1]) {
      if (depth > 0) depth--;
      continue;
    }
    if (++count > MAX_ALTERNATE_CONTENT_COUNT) return `this file is too complex to read (more than ${MAX_ALTERNATE_CONTENT_COUNT} alternate-content elements in one part)`;
    if (!m[2]) {
      depth++;
      if (depth > MAX_ALTERNATE_CONTENT_DEPTH) return `this file is nested too deeply to read (alternate content inside alternate content more than ${MAX_ALTERNATE_CONTENT_DEPTH} levels)`;
    }
  }
  return void 0;
}

// src/extract/docxView.ts
var VIEW_TOKEN = /^nxv:([^|]*)\|/;
var round4 = (n) => Math.round(n * 1e4) / 1e4;
var round1 = (n) => Math.round(n * 10) / 10;
function cropOf(blipFill) {
  const tag = /<a:srcRect\b[^>]*>/.exec(blipFill)?.[0];
  if (!tag) return { flags: "" };
  let neg = false;
  const v = (k) => {
    const raw = attrOf(tag, k);
    if (raw === void 0) return 0;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    if (n < 0) {
      neg = true;
      return 0;
    }
    return Math.min(1, n / 1e5);
  };
  const c = { l: v("l"), t: v("t"), r: v("r"), b: v("b") };
  const flags = neg ? "n" : "";
  if (c.l + c.r >= 1 || c.t + c.b >= 1) return { flags: flags + "d" };
  if (!c.l && !c.t && !c.r && !c.b) return { flags };
  return { crop: { l: round4(c.l), t: round4(c.t), r: round4(c.r), b: round4(c.b) }, flags };
}
function placedOf(drawing) {
  const tag = /<wp:extent\b[^>]*>/.exec(drawing)?.[0];
  if (!tag) return void 0;
  const cx = Number(attrOf(tag, "cx")), cy = Number(attrOf(tag, "cy"));
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || cx <= 0 || cy <= 0) return void 0;
  const w = round1(cx / 36e3), h = round1(cy / 36e3);
  return w > 0 && h > 0 ? { wMm: w, hMm: h } : void 0;
}
function wrapOf(drawing) {
  const a = drawing.search(/<wp:anchor(?=[\s>/])/), i = drawing.search(/<wp:inline(?=[\s>/])/);
  if (a >= 0 && (i < 0 || a < i)) return "float";
  if (i >= 0) return "inline";
  return void 0;
}
function blipFillAround(seg, at) {
  for (const name of ["pic:blipFill", "a:blipFill", "wpg:blipFill"]) for (const [s, e] of rangesOf(seg, name)) if (at > s && at < e) return seg.slice(s, e);
  return "";
}
function viewToken(v) {
  const crop = v.crop ? `${v.crop.l},${v.crop.t},${v.crop.r},${v.crop.b}` : "-";
  const placed = v.placed ? `${v.placed.wMm},${v.placed.hMm}` : "-";
  const body = [crop, placed, v.wrap ?? "-", v.shapes ? String(v.shapes) : "-", v.flags || "-"].join(";");
  return body === "-;-;-;-;-" ? "" : `nxv:${body}|`;
}
function parseViewToken(body) {
  const [c, p, w, s, f] = body.split(";");
  const v = {};
  if (c && c !== "-") {
    const [l, t, r, b] = c.split(",").map(Number);
    if ([l, t, r, b].every((x) => Number.isFinite(x))) v.crop = { l, t, r, b };
  }
  if (p && p !== "-") {
    const [w2, h2] = p.split(",").map(Number);
    if (Number.isFinite(w2) && Number.isFinite(h2)) v.placed = { wMm: w2, hMm: h2 };
  }
  if (w === "inline" || w === "float") v.wrap = w;
  if (s && s !== "-" && Number.isFinite(Number(s))) v.shapes = Number(s);
  if (f && f !== "-") v.flags = f;
  return v;
}
function viewOfDrawing(drawing) {
  if (!/<wp:extent(?=[\s/>])/.test(drawing)) return {};
  const at = drawing.search(/<a:blip(?=[\s>/])/);
  const fill = at >= 0 ? blipFillAround(drawing, at) : "";
  const c = fill ? cropOf(fill) : { flags: "" };
  const v = {};
  if (c.crop) v.crop = c.crop;
  const p = placedOf(drawing);
  if (p) v.placed = p;
  const w = wrapOf(drawing);
  if (w) v.wrap = w;
  if (c.flags) v.flags = c.flags;
  return v;
}
var wordsIn = (s) => [...s.matchAll(/<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => decodeEntities(m[1])).join("").trim();
var holdsPicture = (s) => /<(a:blip|v:imagedata)\b/.test(s) || /<v:fill\b[^>]*\br:id=/.test(s);
var carried = (seg) => /<(wps:txbx|v:textbox)(?=[\s>/])/.test(seg) || rangesOf(seg, "w:txbxContent").some(([s, e]) => wordsIn(seg.slice(s, e)) || holdsPicture(seg.slice(s, e))) || /<(a:blipFill|v:imagedata)\b/.test(seg) || /<v:fill\b[^>]*\btype\s*=\s*["'](frame|tile)["']/.test(seg);
var INK_URI = /wordprocessingInk|<w14:contentPart\b|<wpi:/;
function withoutFallbacks(p) {
  if (!p.includes("<mc:Fallback")) return p;
  const cuts = [];
  const re = /<mc:AlternateContent(?=[\s>/])/g;
  let m;
  while (m = re.exec(p)) {
    const end = findClose(p, "mc:AlternateContent", m.index);
    if (end < 0) break;
    const parts = altParts(p.slice(m.index, end));
    if (!parts.choice || !parts.fallback) continue;
    cuts.push([m.index + parts.fallback[0], m.index + parts.fallback[1]]);
  }
  if (!cuts.length) return p;
  cuts.sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = 0;
  for (const [s, e] of cuts) {
    if (s < pos) {
      pos = Math.max(pos, e);
      continue;
    }
    out += p.slice(pos, s);
    pos = e;
  }
  return out + p.slice(pos);
}
function drawnShapeAt(p) {
  const at = [];
  if (p.includes("<wps:wsp")) {
    for (const [s, e] of rangesOf(p, "wps:wsp")) if (!carried(p.slice(s, e))) at.push(s);
  }
  for (const m2 of p.matchAll(/<[a-z]+:cxnSp(?=[\s>/])/g)) at.push(m2.index);
  const vml = /<v:(line|polyline|oval|rect|roundrect|curve|arc|shape)(?=[\s>/])/g;
  let m;
  while (m = vml.exec(p)) {
    const end = findClose(p, `v:${m[1]}`, m.index);
    const seg = end > 0 ? p.slice(m.index, end) : p.slice(m.index, m.index + 200);
    if (m[1] === "shape" && /\btype\s*=\s*["']#_x0000_t75["']/.test(seg)) continue;
    if (!carried(seg) && !holdsPicture(seg)) at.push(m.index);
    if (end > 0) vml.lastIndex = m.index + 1;
  }
  const inkBlocks = [];
  for (const [s, e] of rangesOf(p, "mc:AlternateContent")) {
    const c = altParts(p.slice(s, e)).choice;
    const open = c ? /^<mc:Choice[^>]*>/.exec(p.slice(s + c[0], e))?.[0] ?? "" : "";
    if (/\bRequires\s*=\s*["'][^"']*\bwpi\b/.test(open)) {
      at.push(s);
      inkBlocks.push([s, e]);
    }
  }
  for (const [s, e] of rangesOf(p, "w:drawing")) if (INK_URI.test(p.slice(s, e)) && !inkBlocks.some(([a, b]) => s > a && s < b)) at.push(s);
  return at.sort((a, b) => a - b);
}
function pictureAt(p) {
  const at = [];
  for (const m of p.matchAll(/<(a:blip|v:imagedata)(?=[\s/>])/g)) at.push(m.index);
  for (const m of p.matchAll(/<v:fill\b[^>]*>/g)) if (/\br:id=/.test(m[0]) && /\btype\s*=\s*["'](frame|tile)["']/.test(m[0])) at.push(m.index);
  return at.sort((a, b) => a - b);
}
function shapesPerPicture(paragraph) {
  const p = withoutFallbacks(paragraph);
  const marks = drawnShapeAt(p);
  const pics = pictureAt(p);
  const per = pics.map(() => 0);
  if (pics.length) {
    const groups = rangesOf(p, "wpg:wgp");
    for (const q of marks) {
      const g = groups.find(([s, e]) => q > s && q < e);
      let i = -1;
      if (g) i = pics.findIndex((x) => x > g[0] && x < g[1]);
      if (i < 0) {
        for (let k = 0; k < pics.length && pics[k] < q; k++) i = k;
        if (i < 0) i = 0;
      }
      per[i]++;
    }
  }
  return { shapes: marks.length, pictures: pics.length, perPicture: per };
}
function paragraphShapes(xml) {
  return rangesOf(xml, "w:p").map(([s, e]) => {
    const r = shapesPerPicture(xml.slice(s, e));
    return { shapes: r.shapes, pictures: r.pictures > 0, perPicture: r.perPicture };
  });
}
var PIC_DRAWING = /<w:drawing(?=[\s>])/g;
var withShapes = (body, n) => {
  const parts = body.split(";");
  while (parts.length < 5) parts.push("-");
  parts[3] = String(n);
  return parts.join(";");
};
function tagPictureViews(xml, shapes) {
  const paras = rangesOf(xml, "w:p");
  if (shapes && shapes.length !== paras.length) shapes = void 0;
  const parOf = (at) => paras.findIndex(([s, e]) => at >= s && at < e);
  const seen = /* @__PURE__ */ new Map();
  const drawingsIn = /* @__PURE__ */ new Map();
  if (shapes) {
    let q;
    const c = /<w:drawing(?=[\s>])/g;
    while (q = c.exec(xml)) {
      const e = findClose(xml, "w:drawing", q.index);
      if (e < 0) break;
      const sg = xml.slice(q.index, e);
      if (sg.includes("<pic:pic") && !sg.includes("<wpg:wgp") && !sg.includes("<wps:wsp")) {
        const k = parOf(q.index);
        drawingsIn.set(k, (drawingsIn.get(k) ?? 0) + 1);
      }
      c.lastIndex = e;
    }
  }
  let out = "";
  let pos = 0;
  let m;
  PIC_DRAWING.lastIndex = 0;
  while (m = PIC_DRAWING.exec(xml)) {
    const end = findClose(xml, "w:drawing", m.index);
    if (end < 0) break;
    const seg = xml.slice(m.index, end);
    if (!seg.includes("<pic:pic") || seg.includes("<wpg:wgp") || seg.includes("<wps:wsp")) continue;
    const par = shapes ? parOf(m.index) : -1;
    let n = 0;
    if (par >= 0) {
      const share = shapes[par];
      const idx = seen.get(par) ?? 0;
      seen.set(par, idx + 1);
      n = share.length === drawingsIn.get(par) ? share[idx] ?? 0 : idx === 0 ? share.reduce((a, b) => a + b, 0) : 0;
    }
    const dp = /<wp:docPr\b[^>]*>/.exec(seg);
    if (!dp) continue;
    const descr = attrOf(dp[0], "descr");
    const title = attrOf(dp[0], "title");
    const lead = /^((?:nxg:\d+:\d+\|)?(?:nxm:[ts]+\|)?)(nxv:[^|]*\|)?/.exec(descr ?? "");
    let tokenBody;
    if (lead[2]) tokenBody = lead[2].slice(4, -1);
    else {
      const tok = viewToken(viewOfDrawing(seg));
      tokenBody = tok ? tok.slice(4, -1) : "-;-;-;-;-";
    }
    if (n > 0) tokenBody = withShapes(tokenBody, n);
    if (tokenBody === "-;-;-;-;-" || lead[2] && n === 0) continue;
    const after = (descr ?? "").slice(lead[0].length);
    const rest = lead[2] ? after : after.trim() ? after : title ?? "";
    const newDescr = `${lead[1]}nxv:${tokenBody}|${rest}`;
    const tag = descr !== void 0 ? dp[0].replace(/(?<![\w:.-])descr\s*=\s*(?:"[^"]*"|'[^']*')/, () => `descr="${newDescr}"`) : dp[0].replace(/\/?>$/, (e) => ` descr="${newDescr}"${e}`);
    out += xml.slice(pos, m.index) + seg.replace(dp[0], () => tag);
    pos = end;
    PIC_DRAWING.lastIndex = end;
  }
  return pos ? out + xml.slice(pos) : xml;
}

// src/extract/docxGroups.ts
var GROUP_TOKEN = /^nxg:(\d+):(\d+)\|/;
var docxTestHooks = { plainOnly: false, undeclaredNs: false };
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
function stripPictureCopies(s) {
  let out = s.replace(/<v:imagedata(?=[\s/>])[^>]*?(?:\/>|>\s*<\/v:imagedata>|>)/g, "");
  const ds = rangesOf(out, "w:drawing").filter(([a, b]) => out.slice(a, b).includes("<pic:pic"));
  for (let i = ds.length - 1; i >= 0; i--) out = out.slice(0, ds[i][0]) + out.slice(ds[i][1]);
  return out;
}
var escAttr = (s) => s.replace(/"/g, "&quot;");
var DRAWING_NS = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
var num = (v) => {
  if (v === void 0) return void 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : void 0;
};
var round = (n) => Math.round(n * 1e6) / 1e6;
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
  return { pic: `<pic:pic xmlns:pic="${PIC_NS}"><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill>${spPic}</pic:pic>`, rid, blipFill: bf, ...alt ? { alt } : {} };
}
function asPicPic(xml, name) {
  if (name === "pic:pic") return xml;
  const t = xml.replace(/<(\/?)wpg:(pic|nvPicPr|cNvPr|cNvPicPr|blipFill|spPr)(?=[\s/>])/g, "<$1pic:$2");
  return withPicNs(t);
}
function memberView(p, box2, d) {
  const fill = p.fill ?? (() => {
    const at = p.xml.search(/<a:blip(?=[\s>/])/);
    return at >= 0 ? blipFillAround(p.xml, at) : "";
  })();
  const c = fill ? cropOf(fill) : { flags: "" };
  const v = {};
  if (c.crop) v.crop = c.crop;
  if (c.flags) v.flags = c.flags;
  const g = placedOf(d);
  if (g && box2) v.placed = { wMm: Math.round(box2.w * g.wMm * 10) / 10, hMm: Math.round(box2.h * g.hMm * 10) / 10 };
  const w = wrapOf(d);
  if (w) v.wrap = w;
  return viewToken(v);
}
function flattenDrawing(d, id, detail = false) {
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
      if (sp && !inBox(m.index)) pics.push({ xml: sp.pic, depth, boxXml: sp.pic, shape: true, fill: sp.blipFill, ...sp.alt ? { alt: sp.alt } : {} });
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
    return `<w:drawing><wp:inline ${DRAWING_NS}><wp:docPr id="0" name="nxg" descr="nxg:${id}:${i}|${p.shape || p.tb ? `nxm:${p.shape ? "s" : ""}${p.tb ? "t" : ""}|` : ""}${detail ? memberView(p, rec.boxes[i], d) : ""}${escAttr(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${p.xml}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  });
  return { drawings, rec };
}
function flattenGroups(xml, detail = false) {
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
      const f = flattenDrawing(seg, groups.length + 1, detail);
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
    const parts = altParts(seg);
    const choice = parts.choice ? seg.slice(parts.choice[0], parts.choice[1]) : "";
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
      const f = flattenDrawing(dseg, groups.length + 1, detail);
      if (!f) {
        unread += embeds(dseg);
        unreadRids.push(...ridsOf(dseg));
        continue;
      }
      groups.push(f.rec);
      drawings.push(...f.drawings);
    }
    if (!drawings.length) continue;
    const [fs, fe] = parts.fallback ?? [-1, -1];
    const kept = fs >= 0 && fe > fs ? seg.slice(0, fs) + stripPictureCopies(seg.slice(fs, fe)) + seg.slice(fe) : seg;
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
  if (!/<(a:blip|v:imagedata|v:fill)(?=[\s/>])/.test(xml)) return { xml, missing };
  let out = "";
  let pos = 0;
  const re = /<(a:blip|v:imagedata|v:fill)(?=[\s/>])[^>]*>/g;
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
var acPart = (seg, name) => {
  const r = altParts(seg)[name === "mc:Choice" ? "choice" : "fallback"];
  return r ? seg.slice(r[0], r[1]) : "";
};
function drawingPics(seg, at, kinds, detail = false) {
  if (!seg.includes("<pic:pic")) return [];
  const alt = docPrAlt(seg);
  const out = [];
  for (const b of seg.matchAll(/<a:blip\b[^>]*>/g)) {
    const rid = attrOf(b[0], "r:embed");
    if (!rid) continue;
    const p = { rid, alt, at, kinds };
    if (detail) {
      const v = viewOfDrawing(seg);
      const c = cropOf(blipFillAround(seg, b.index));
      if (c.crop) v.crop = c.crop;
      else delete v.crop;
      if (c.flags) v.flags = c.flags;
      else delete v.flags;
      const t = viewToken(v);
      if (t) p.view = t;
    }
    out.push(p);
  }
  return out;
}
var vmlPics = (seg, at, kinds) => [...seg.matchAll(/<v:imagedata\b[^>]*>/g)].flatMap((b) => {
  const rid = attrOf(b[0], "r:id");
  return rid ? [{ rid, alt: attrOf(b[0], "o:title") ?? "", at, kinds }] : [];
});
function picturesIn(c, at, detail = false) {
  const out = [];
  const re = /<(mc:AlternateContent|w:drawing|w:pict)(?=[\s/>])/g;
  let m;
  while (m = re.exec(c)) {
    const end = findClose(c, m[1], m.index);
    if (end < 0) break;
    const seg = c.slice(m.index, end);
    re.lastIndex = end;
    if (m[1] === "w:drawing") out.push(...drawingPics(seg, at, "t", detail));
    else if (m[1] === "w:pict") out.push(...vmlPics(seg, at, "t"));
    else {
      const ch = acPart(seg, "mc:Choice");
      const d = rangesOf(ch, "w:drawing").flatMap(([s, e]) => drawingPics(ch.slice(s, e), at, "t", detail));
      out.push(...d.length ? d : vmlPics(acPart(seg, "mc:Fallback"), at, "t"));
    }
  }
  return out;
}
var inline2 = (p) => `<w:drawing><wp:inline${docxTestHooks.undeclaredNs ? "" : " " + DRAWING_NS}><wp:docPr id="0" name="nxm" descr="${p.kinds ? `nxm:${p.kinds}|` : ""}${p.view ?? ""}${escAttr(p.alt)}"/><a:graphic><a:graphicData uri="${PIC_NS2}"><pic:pic xmlns:pic="${PIC_NS2}"><pic:blipFill><a:blip r:embed="${p.rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
function liftHost(seg, kind, detail = false) {
  if (kind === "w:pict") {
    const boxes2 = rangesOf(seg, "w:txbxContent");
    const pics2 = [];
    for (const b of seg.matchAll(/<v:imagedata\b[^>]*>/g)) {
      const rid = attrOf(b[0], "r:id");
      if (rid) pics2.push({ rid, alt: attrOf(b[0], "o:title") ?? "", at: b.index, kinds: boxes2.some(([s, e]) => b.index > s && b.index < e) ? "t" : "" });
    }
    for (const d of rangesOf(seg, "w:drawing")) if (boxes2.some(([s, e]) => d[0] > s && d[0] < e)) pics2.push(...drawingPics(seg.slice(d[0], d[1]), d[0], "t", detail));
    for (const f of seg.matchAll(/<v:fill\b[^>]*>/g)) {
      const rid = attrOf(f[0], "r:id");
      const type = attrOf(f[0], "type");
      if (!rid || type !== "frame" && type !== "tile" || pics2.some((x) => x.rid === rid)) continue;
      const title = attrOf(f[0], "o:title")?.trim();
      pics2.push({ rid, alt: title ?? "", at: f.index, kinds: boxes2.some(([s, e]) => f.index > s && f.index < e) ? "ts" : "s" });
    }
    return pics2.length ? { pics: pics2.sort((a, b) => a.at - b.at), text: stripEmitted(seg, new Set(pics2.map((p) => p.rid))) } : void 0;
  }
  let src = seg;
  let isAc = false;
  if (kind === "mc:AlternateContent") {
    isAc = true;
    src = acPart(seg, "mc:Choice");
    if (!src) {
      const fb = acPart(seg, "mc:Fallback");
      if (seg.includes("<mc:Choice") || !fb.includes("<w:txbxContent")) return void 0;
      const r = liftHost(fb, "w:pict", detail);
      return r && { pics: r.pics, text: seg.replace(fb, () => r.text) };
    }
  }
  const boxes = rangesOf(src, "w:txbxContent");
  const inBox = (i) => boxes.some(([s, e]) => i > s && i < e);
  const pics = [];
  for (const [s, e] of rangesOf(src, "wps:wsp")) {
    if (inBox(s)) continue;
    const f = shapeFill(src.slice(s, e));
    if (f) {
      const p = { rid: f.rid, alt: docPrAlt(src) || f.alt || "", at: s, kinds: "s" };
      if (detail) {
        const c = cropOf(f.blipFill);
        const v = {};
        if (c.crop) v.crop = c.crop;
        if (c.flags) v.flags = c.flags;
        const pl = placedOf(src);
        if (pl) v.placed = pl;
        const w = wrapOf(src);
        if (w) v.wrap = w;
        const t = viewToken(v);
        if (t) p.view = t;
      }
      pics.push(p);
    }
  }
  for (const [s, e] of boxes) pics.push(...picturesIn(src.slice(s, e), s, detail));
  if (isAc && !pics.length) {
    for (const [s, e] of rangesOf(src, "w:drawing")) if (!inBox(s)) pics.push(...drawingPics(src.slice(s, e), s, "", detail));
  }
  if (!pics.length) return void 0;
  pics.sort((a, b) => a.at - b.at);
  if (!isAc) return { pics, text: seg };
  const [fs, fe] = altParts(seg).fallback ?? [-1, -1];
  return { pics, text: fe > fs && fs >= 0 ? seg.slice(0, fs) + stripPictureCopies(seg.slice(fs, fe)) + seg.slice(fe) : seg };
}
function dropInkFallbackPictures(xml) {
  if (!/Requires\s*=\s*["'][^"']*\bwpi\b/.test(xml)) return xml;
  let out = "";
  let pos = 0;
  const re = /<mc:AlternateContent(?=[\s>/])/g;
  let m;
  while (m = re.exec(xml)) {
    const end = findClose(xml, "mc:AlternateContent", m.index);
    if (end < 0) break;
    const seg = xml.slice(m.index, end);
    const parts = altParts(seg);
    if (!parts.choice || !parts.fallback) continue;
    if (!/\bRequires\s*=\s*["'][^"']*\bwpi\b/.test(/^<mc:Choice[^>]*>/.exec(seg.slice(parts.choice[0]))?.[0] ?? "")) continue;
    out += xml.slice(pos, m.index) + seg.slice(0, parts.fallback[0]) + stripPictureCopies(seg.slice(...parts.fallback)) + seg.slice(parts.fallback[1]);
    pos = end;
    re.lastIndex = end;
  }
  return pos ? out + xml.slice(pos) : xml;
}
function liftPictures(xml, detail = false) {
  if (!/<(w:txbxContent|wps:wsp|v:imagedata|v:fill|mc:AlternateContent)/.test(xml)) return { xml, lifted: 0 };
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
    const r = liftHost(seg, m[1], detail);
    if (!r) continue;
    out += xml.slice(pos, m.index) + r.text + r.pics.map(inline2).join("");
    pos = end;
    lifted += r.pics.length;
  }
  return lifted ? { xml: out + xml.slice(pos), lifted } : { xml, lifted: 0 };
}

// src/extract/docxTextBoxes.ts
var norm = (s) => s.replace(/\s+/g, " ").trim();
var wordsOf = (content) => norm([...content.matchAll(/<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => decodeEntities(m[1])).join(" "));
var boxesOf = (part) => rangesOf(part, "w:txbxContent").map(([s, e]) => ({ s, e, words: wordsOf(part.slice(s, e)) }));
function readTwiceBoxes(xml, blank) {
  if (!xml.includes("<mc:Fallback") || !xml.includes("w:txbxContent")) return { xml, twice: 0 };
  let out = "";
  let pos = 0;
  let twice = 0;
  const re = /<mc:AlternateContent(?=[\s>])/g;
  let m;
  while (m = re.exec(xml)) {
    const end = findClose(xml, "mc:AlternateContent", m.index);
    if (end < 0) break;
    const seg = xml.slice(m.index, end);
    re.lastIndex = end;
    const cs = seg.indexOf("<mc:Choice");
    const ce = cs >= 0 ? findClose(seg, "mc:Choice", cs) : -1;
    const fs = seg.indexOf("<mc:Fallback");
    const fe = fs >= 0 ? findClose(seg, "mc:Fallback", fs) : -1;
    if (cs < 0 || ce <= cs || fs < 0 || fe <= fs) continue;
    const choice = boxesOf(seg.slice(cs, ce));
    const fb = seg.slice(fs, fe);
    const fbox = boxesOf(fb);
    if (!choice.length || choice.length !== fbox.length || choice.some((b, i) => !b.words || b.words !== fbox[i].words)) continue;
    twice += choice.length;
    if (!blank) continue;
    let nf = "";
    let at = 0;
    for (const b of fbox) {
      nf += fb.slice(at, b.s) + fb.slice(b.s, b.e).replace(/<w:t(?=[\s>])[^>]*>[\s\S]*?<\/w:t>/g, "");
      at = b.e;
    }
    nf += fb.slice(at);
    out += xml.slice(pos, m.index) + seg.slice(0, fs) + nf + seg.slice(fe);
    pos = end;
  }
  return { xml: pos ? out + xml.slice(pos) : xml, twice };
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
  const head = new TextDecoder("utf-8").decode(b.subarray(0, 512)).replace(/^\uFEFF/, "");
  if (/<svg[\s>]/i.test(head)) return { mediaType: "image/svg+xml" };
  return {};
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
var norm2 = (s) => s.replace(/\s+/g, " ").trim();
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
    const t = norm2(recs.map((r) => r.text).join(" "));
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
    const v = m ? norm2(decodeEntities(m[1])) : "";
    return v || void 0;
  };
  const title = pick("dc:title"), author = pick("dc:creator"), created = pick("dcterms:created");
  if (title) meta.title = title;
  if (author) meta.author = author;
  if (created) meta.created = created;
  return meta;
}
async function collectImages(ctx, entries, mediaNames, docXml, grabbed, placed, bodyCount, groups, unreadRids, warn) {
  const detail = ctx.config.imageDetail === true;
  let headerFooterImages = 0;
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
    const v = detail ? rec.view : void 0;
    out.push({
      mediaType,
      bytes: rec.bytes,
      sha256: sha,
      ...info.width ? { width: info.width, height: info.height } : {},
      ...name ? { name } : {},
      ...rec.alt ? { alt: rec.alt } : {},
      place,
      ...group ? { group } : {},
      ...rec.inTextBox ? { inTextBox: true } : {},
      ...rec.shapeFill ? { shapeFill: true } : {},
      ...v?.crop ? { crop: v.crop } : {},
      ...v?.placed ? { placed: v.placed } : {},
      ...v?.wrap ? { wrap: v.wrap } : {},
      ...v?.shapes ? { drawnShapes: v.shapes } : {}
    });
    {
      const label = (rec.alt ?? name ?? "no name").slice(0, 40);
      if (v?.flags?.includes("n")) warn(`picture ${out.length} (${label}): a negative crop value (padding around the picture in Word) is read as no crop on that side`);
      if (v?.flags?.includes("d")) warn(`picture ${out.length} (${label}): its crop leaves nothing of the picture, the crop is ignored`);
    }
    if (v?.shapes) {
      const label = (rec.alt ?? name ?? "no name").slice(0, 40);
      warn(`picture ${out.length} (${label}): ${v.shapes} drawn shape(s) or ink mark(s) (arrows, lines, outline boxes, pen strokes) in its paragraph are not carried`);
    }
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
  const refsOf = (text2) => {
    const set = /* @__PURE__ */ new Set();
    for (const m of text2.matchAll(/(?<![\w:.-])r:(?:embed|id|link)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const h = shaOfRid.get(m[1] ?? m[2]);
      if (h) set.add(h);
    }
    return set;
  };
  const referenced = refsOf(dropInkFallbackPictures(xml));
  const inkOnly = new Set([...refsOf(xml)].filter((h) => !referenced.has(h)));
  const unreadShas = /* @__PURE__ */ new Set();
  for (const id of unreadRids) {
    const h = shaOfRid.get(id);
    if (h) unreadShas.add(h);
  }
  const notFollowed = [...referenced].filter((h) => !grabbedShas.has(h) && !unreadShas.has(h)).length;
  if (notFollowed) warn(`${notFollowed} picture(s) in the document body are in a place this reader does not follow and are not extracted`);
  const headerShas = /* @__PURE__ */ new Set();
  for (const part of [...entries.keys()].filter((n) => /^word\/(header|footer)\d*\.xml$/i.test(n))) {
    const rels = entries.get(`word/_rels/${part.slice(5)}.rels`);
    if (!rels) continue;
    const partXml = bytesToText(entries.get(part));
    const used = /* @__PURE__ */ new Set();
    for (const m of partXml.matchAll(/(?<![\w:.-])r:(?:embed|id|link)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) used.add(m[1] ?? m[2]);
    for (const m of bytesToText(rels).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attrOf(m[0], "Id");
      const target = attrOf(m[0], "Target");
      if (!id || !target || !used.has(id) || /\bTargetMode\s*=\s*["']External["']/i.test(m[0])) continue;
      const path = target.startsWith("/") ? target.slice(1) : "word/" + target;
      const e = entries.get(path);
      if (e && mediaNames.includes(path)) headerShas.add(await sha256Hex(e));
    }
  }
  const onlyHeader = [...mediaShas].filter((h) => !grabbedShas.has(h) && !referenced.has(h) && headerShas.has(h)).length;
  if (detail && onlyHeader) headerFooterImages = onlyHeader;
  const notInBody = [...mediaShas].filter((h) => !grabbedShas.has(h) && !referenced.has(h) && !headerShas.has(h) && !inkOnly.has(h)).length;
  if (notInBody) warn(`${notInBody} picture file(s) in the package are not in the document body (header, footer, text box or unused) and are not extracted`);
  return { images: out, ...headerFooterImages ? { headerFooterImages } : {} };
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
    for (const [name, data] of entries) if (/^word\/[^/]+\.xml$/i.test(name)) {
      const why = alternateContentLimit(bytesToText(data));
      if (why) throw new ExtractError("unsafe", why);
    }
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
    if (ctx.config.dedupeTextBoxes === true || wantImages && ctx.config.imageDetail === true) {
      const dd = ctx.config.dedupeTextBoxes === true;
      const cur = clean2["word/document.xml"];
      if (cur) {
        const text2 = bytesToText(cur);
        const r = readTwiceBoxes(text2, dd);
        if (dd && r.twice) {
          clean2["word/document.xml"] = new TextEncoder().encode(r.xml);
          warn(`${r.twice} text box(es) were read once instead of twice (dedupeTextBoxes): the words of each are in the text once, and the passages after a box start earlier than without the option`);
        } else if (!dd && r.twice) warn(`${r.twice} text box(es) are read twice: the words of each come twice in the text (as a "Text box:" note and as a paragraph); dedupeTextBoxes: true reads each once`);
      }
    }
    const detail = wantImages && ctx.config.imageDetail === true;
    const shapesByPara = detail ? paragraphShapes(bytesToText(docXml)) : [];
    let groups = [];
    let unreadRids = [];
    const cd = clean2["word/document.xml"];
    let plainDoc;
    if (wantImages && cd) {
      const before = bytesToText(cd);
      let x = before;
      const dang = dropDanglingPictures(x, relationshipIds(clean2["word/_rels/document.xml.rels"] ? bytesToText(clean2["word/_rels/document.xml.rels"]) : ""));
      x = dropInkFallbackPictures(dang.xml);
      if (dang.missing.size) warn(`${dang.missing.size} picture reference(s) point at a part that is not in the file`);
      const plainXml = x;
      if (!docxTestHooks.plainOnly) {
        const f = flattenGroups(x, detail);
        x = f.xml;
        if (f.groups.length) groups = f.groups;
        unreadRids = f.unreadRids;
        if (f.unread) warn(`${f.unread} picture(s) in a drawing group could not be read (the group's layout is not one this reader knows)`);
        x = liftPictures(x, detail).xml;
        if (x !== plainXml) plainDoc = new TextEncoder().encode(detail ? tagPictureViews(plainXml, shapesByPara.map((q) => q.perPicture)) : plainXml);
      }
      if (detail) x = tagPictureViews(x, shapesByPara.map((q) => q.perPicture));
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
        const vt = VIEW_TOKEN.exec(alt);
        if (vt) {
          rec.view = parseViewToken(vt[1]);
          alt = alt.slice(vt[0].length);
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
          blocks2.push({ kind: "note", text: "Text box: " + norm2(t), anchor });
        }
      };
      for (const it of its) {
        if (!it.block) {
          for (const h of it.imgs ?? []) placed2.push({ n: h.n, blockIndex: blocks2.length - 1, pidx: h.pidx, ...page2 !== void 0 ? { page: page2 } : {} });
          continue;
        }
        let hostBoxes = null;
        const k = norm2(it.key).slice(0, 40);
        if (k && ptr < paras.length) {
          let j = -1;
          for (let q = ptr; q < Math.min(paras.length, ptr + 80); q++) if (norm2(paras[q].text).startsWith(k)) {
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
    if (wantImages) {
      const c = await collectImages(ctx, entries, mediaNames, docXml, grabbed, placed, bodyCount, groups, unreadRids, warn);
      out.images = c.images;
      if (c.headerFooterImages) out.headerFooterImages = c.headerFooterImages;
    }
    if (detail) {
      const total = shapesByPara.reduce((a, q) => a + q.shapes, 0);
      const onPictures = (out.images ?? []).reduce((a, x) => a + (x.drawnShapes ?? 0), 0);
      const free = total - onPictures;
      if (free > 0) warn(`${free} drawn shape(s) or ink mark(s) (arrows, lines, outline boxes, pen strokes) in paragraphs with no returned picture are not carried`);
    }
    return out;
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
  EXTRACTORS,
  extractorForExtension,
  resolveExtractor
};
//# sourceMappingURL=chunk-KIJQ4NZT.js.map
