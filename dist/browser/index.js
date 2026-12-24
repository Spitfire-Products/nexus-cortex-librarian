import {
  sniffImage
} from "./chunks/chunk-6XRMZG7W.js";
import {
  sha256Hex
} from "./chunks/chunk-L4HUR2IH.js";
import {
  extname,
  utf8Length
} from "./chunks/chunk-ZDURI5JS.js";
import {
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
  ExtractError,
  oneLine
} from "./chunks/chunk-T4LME6UV.js";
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
    out.push({ text: head + "\n" + lines.join("\n"), from: dataStart + first, to: dataStart + end, ...r ? { range: r } : {} });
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
  let lc = 0;
  let lastPage;
  let lastOcr = false;
  let lastSheet = "";
  const put = (...xs) => {
    for (const x of xs) {
      out.push(x);
      lc += 1 + (x.includes("\n") ? x.split("\n").length - 1 : 0);
    }
  };
  const mark = (page, ocr) => {
    const o = ocr === true && page !== void 0;
    if (page !== void 0 && (page !== lastPage || o !== lastOcr)) {
      put(`<!-- p:${page}${o ? " ocr" : ""} -->`);
      lastPage = page;
      lastOcr = o;
    } else if (page === void 0 && lastPage !== void 0) {
      put("<!-- p:- -->");
      lastPage = void 0;
      lastOcr = false;
    }
  };
  const sheetMark = (sheet, range) => {
    const k = sheet + "\0" + (range ?? "");
    if (k === lastSheet) return;
    lastSheet = k;
    put(`<!-- sheet:${safeName(sheet)} range:${range ?? "A1"} -->`);
  };
  const para = (lines) => {
    put(...lines);
    put("");
  };
  const listRun = { at: -2, top: 0 };
  for (const [bi, b] of doc.blocks.entries()) {
    const done = (first, rows) => {
      if (opts.lines) opts.lines[bi] = { first, last: Math.max(lc - 1, first), ...rows ? { rows } : {} };
    };
    if (b.kind === "heading") {
      mark(b.anchor.page, b.anchor.ocr);
      if (b.anchor.sheet) sheetMark(b.anchor.sheet, b.anchor.range);
      const f = lc + 1;
      para(["#".repeat(b.level) + " " + oneLine2(b.text)]);
      done(f);
    } else if (b.kind === "para") {
      mark(b.anchor.page, b.anchor.ocr);
      const f = lc + 1;
      para(b.text.split(/\r?\n+/).map((l) => guard(l.trimEnd())).filter(Boolean));
      done(f);
    } else if (b.kind === "note") {
      mark(b.anchor.page, b.anchor.ocr);
      const f = lc + 1;
      para(b.text.split(/\r?\n+/).map((l) => "> " + l.trimEnd()).filter((l) => l !== "> "));
      done(f);
    } else if (b.kind === "list") {
      mark(b.anchor.page, b.anchor.ocr);
      const f = lc + 1;
      const counters = [];
      const lines = [];
      const prev = bi > 0 ? doc.blocks[bi - 1] : void 0;
      if (b.ordered && prev && prev.kind === "list" && prev.ordered && listRun.at === bi - 1) counters[0] = listRun.top;
      for (const raw of b.items) {
        const lead = raw.length - raw.trimStart().length;
        const depth = Math.floor(lead / 2);
        counters.length = depth + 1;
        counters[depth] = (counters[depth] ?? 0) + 1;
        lines.push(" ".repeat(depth * 2) + (b.ordered ? `${counters[depth]}. ` : "- ") + oneLine2(raw));
      }
      if (b.ordered) {
        listRun.at = bi;
        listRun.top = counters[0] ?? 0;
      }
      para(lines);
      done(f, lines.map((_, k) => f + k));
    } else if (b.kind === "table") {
      let f = 0;
      const rows = [];
      for (const g of groupTable(b, maxChars)) {
        mark(b.anchor.page, b.anchor.ocr);
        if (b.anchor.sheet) {
          lastSheet = "";
          sheetMark(b.anchor.sheet, g.range ?? b.anchor.range);
        }
        const start = lc + 1;
        if (!f) f = start;
        put(g.text, "");
        if (g.from !== void 0 && g.to !== void 0) {
          if (rows[0] === void 0) rows[0] = start;
          for (let r = g.from; r <= g.to; r++) rows[r] = start + 2 + (r - g.from);
        }
      }
      if (f) done(f, rows.length ? rows : void 0);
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
  let anyOcr = first.ocr === true;
  for (let i = s; i < e; i++) {
    const l = locs[i];
    if (noText(l)) continue;
    if (l.ocr) anyOcr = true;
    if (l.page !== void 0 && (maxPage === void 0 || l.page > maxPage)) maxPage = l.page;
    if (l.sheet === first.sheet && l.range) {
      const r = parseRange(l.range);
      if (r) box = box ? { r1: Math.min(box.r1, r.r1), c1: Math.min(box.c1, r.c1), r2: Math.max(box.r2, r.r2), c2: Math.max(box.c2, r.c2) } : r;
    }
  }
  if (anyOcr) out.ocr = true;
  if (first.page !== void 0 && maxPage !== void 0 && maxPage > first.page) out.pageEnd = maxPage;
  if (box && first.sheet !== void 0) out.range = rangeText(box.r1, box.c1, box.r2, box.c2);
  return out;
}

// src/mdHygiene.ts
var isMarkdownExt = (ext) => ext === ".md" || ext === ".mdx" || ext === ".markdown";
var FRONT_MATTER_MAX_LINES = 100;
var RULE_LINE = /^---[ \t]*$/;
var CLOSE_LINE = /^(?:---|\.\.\.)[ \t]*$/;
var PLAIN_KEY = "[\\p{L}_][\\p{L}\\p{N}_ .\\-()/'\u2019]{0,63}";
var KEY_LINE = new RegExp(`^(?:${PLAIN_KEY}(?::${PLAIN_KEY})*|(?:"(?:[^"\\\\]|\\\\.){1,64}"|'(?:[^']|''){1,64}')[ \\t]*):(?:[ \\t]|$)`, "u");
var COMMENT_LINE = /^#/;
var MORE_LINE = /^(?:[ \t]*$|[ \t]+\S|-(?:[ \t]|$))/;
var LEFT_LIST_ITEM = /^-(?:[ \t]|$)/;
var OPENS_A_VALUE = /^(?:$|[#&!])/;
var READER_WORDS = ["Note", "Warning", "Caution", "Danger", "Important", "Attention", "Notice", "Tip", "Hint", "Remember", "NB"];
var TO_THE_READER = new RegExp(`^(?:${[...new Set(READER_WORDS.flatMap((x) => [x, x.toUpperCase()]))].join("|")})(?: \\d{1,3})?[ \\t]*:`);
function frontMatterLines(lines) {
  if (!RULE_LINE.test((lines[0] ?? "").replace(/^\uFEFF/, ""))) return 0;
  const end = Math.min(lines.length, FRONT_MATTER_MAX_LINES);
  let i = 1;
  while (i < end && COMMENT_LINE.test(lines[i])) i++;
  if (i >= end || !KEY_LINE.test(lines[i]) || TO_THE_READER.test(lines[i])) return 0;
  let listMayFollow = false;
  for (; i < end; i++) {
    const l = lines[i];
    if (CLOSE_LINE.test(l)) return i + 1;
    const key = KEY_LINE.exec(l);
    if (key) {
      listMayFollow = OPENS_A_VALUE.test(l.slice(key[0].length).trim());
      continue;
    }
    if (!MORE_LINE.test(l) && !COMMENT_LINE.test(l)) return 0;
    if (LEFT_LIST_ITEM.test(l) && !listMayFollow) return 0;
  }
  return 0;
}
var FENCE_OPEN = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]*)*(`{3,}(?=[^`]*$)|~{3,})/;
var INDENTED = /^(?: {4}| {0,3}\t)/;
var LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
var PARAGRAPH_END = /\n(?=[ \t]*(?:\n|$)|[ \t]*(?:`{3}|~{3})|#{1,6}[ \t])/g;
var BLANK = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]+)*$/;
var ANCHOR = /<a(?=\s)[^<>]*?(?:\/>|>[ \t]*\n?[ \t]*<\/a[ \t]*>)/iy;
function noiseRanges(text) {
  const out = [];
  const special = /\\[^\n]|`+|<!--|<a(?=\s)|\n/gi;
  let lineStart = 0;
  let blankUpTo = 0;
  let atLineStart = true;
  let previousBlank = true;
  let inCode = false;
  let inList = false;
  let noCommentEnd = false;
  const unpaired = /* @__PURE__ */ new Map();
  let ends = -1;
  const paragraphEnd = (from) => {
    if (from > ends) {
      PARAGRAPH_END.lastIndex = from;
      const m = PARAGRAPH_END.exec(text);
      ends = m ? m.index : text.length;
    }
    return ends;
  };
  let pos = 0;
  while (pos < text.length) {
    if (atLineStart) {
      atLineStart = false;
      lineStart = pos;
      blankUpTo = pos;
      let eol = text.indexOf("\n", pos);
      if (eol < 0) eol = text.length;
      const line = text.slice(pos, eol);
      const blank = line.trim() === "";
      const indented = INDENTED.test(line);
      inCode = !blank && indented && !inList && (previousBlank || inCode);
      previousBlank = blank;
      if (!blank && !indented) inList = LIST_ITEM.test(line);
      const fence = inCode ? null : FENCE_OPEN.exec(line);
      if (fence) {
        const close = new RegExp(`\\n[ \\t]*(?:>[ \\t]*)*${fence[1][0]}{${fence[1].length},}[ \\t]*(?=\\n|$)`, "g");
        close.lastIndex = eol;
        const m2 = close.exec(text);
        pos = m2 ? m2.index + m2[0].length + 1 : text.length;
        atLineStart = true;
        previousBlank = false;
        continue;
      }
      if (inCode || blank) {
        pos = eol + 1;
        atLineStart = true;
        continue;
      }
    }
    special.lastIndex = pos;
    const m = special.exec(text);
    if (!m) break;
    const at = m.index;
    const tok = m[0];
    pos = at + tok.length;
    if (tok === "\n") {
      atLineStart = true;
      continue;
    }
    if (tok[0] === "\\") continue;
    if (tok[0] === "`") {
      const n = tok.length;
      if (pos < (unpaired.get(n) ?? 0)) continue;
      const end = paragraphEnd(pos);
      const run = new RegExp(`(?<!\`)\`{${n}}(?!\`)`, "g");
      run.lastIndex = pos;
      const c = run.exec(text.slice(0, end));
      if (!c) {
        unpaired.set(n, end);
        continue;
      }
      const nl2 = text.slice(pos, c.index).lastIndexOf("\n");
      if (nl2 >= 0) {
        lineStart = pos + nl2 + 1;
        blankUpTo = lineStart;
      }
      pos = c.index + n;
      blankUpTo = Math.min(blankUpTo, lineStart);
      continue;
    }
    let stop = -1;
    if (tok === "<!--") {
      if (noCommentEnd) continue;
      const close = text.indexOf("-->", at + 2);
      if (close < 0) {
        noCommentEnd = true;
        continue;
      }
      if (!BLANK.test(text.slice(blankUpTo, at)) && close >= paragraphEnd(at)) continue;
      stop = close + 3;
    } else {
      ANCHOR.lastIndex = at;
      const a = ANCHOR.exec(text);
      if (!a || !/\s(?:id|name)\s*=/i.test(a[0]) || /\shref\s*=/i.test(a[0])) continue;
      stop = at + a[0].length;
    }
    out.push([at, stop]);
    const startsLine = BLANK.test(text.slice(blankUpTo, at));
    const nl = text.slice(at, stop).lastIndexOf("\n");
    if (nl >= 0) {
      lineStart = at + nl + 1;
      blankUpTo = startsLine ? stop : lineStart;
    } else if (startsLine) blankUpTo = stop;
    pos = stop;
  }
  return out;
}
function markdownLines(lines) {
  const front = frontMatterLines(lines);
  const body = front ? lines.slice(front) : lines.slice();
  const head = new Array(front).fill(null);
  const text = body.join("\n");
  if (!/<!--|<a\s/i.test(text)) return [...head, ...body];
  const ranges = noiseRanges(text);
  const out = head;
  let from = 0;
  let r = 0;
  for (const line of body) {
    const to = from + line.length;
    while (r < ranges.length && ranges[r][1] <= from) r++;
    const pieces = [];
    let cursor = from;
    let touched = false;
    for (let i = r; i < ranges.length; i++) {
      const [a, b] = ranges[i];
      if (a > to || a === to && b > a) break;
      touched = true;
      if (a > cursor) addPiece(pieces, text.slice(cursor, a));
      cursor = Math.max(cursor, Math.min(b, to));
    }
    if (!touched) out.push(line);
    else {
      if (cursor < to) addPiece(pieces, text.slice(cursor, to));
      const kept = pieces.join("");
      if (!kept.trim()) out.push(null);
      else out.push((/^\s/.test(line) ? kept : kept.trimStart()).trimEnd());
    }
    from = to + 1;
  }
  return out;
}
function addPiece(pieces, next) {
  const last = pieces[pieces.length - 1];
  const piece = last !== void 0 && (last.endsWith(" ") || last.endsWith("	")) ? next.replace(/^[ \t]+/, "") : next;
  if (piece) pieces.push(piece);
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
  const written = src.split(/\r?\n/);
  const out = [];
  const trail = [];
  const lines = opts.hygiene === true && opts.src === void 0 && isMarkdownExt(ext) ? markdownLines(written) : written;
  let buf = [];
  let start = 1;
  let heading = "";
  const flush = (endLine) => {
    const sec = buf;
    const base = start;
    buf = [];
    start = endLine + 1;
    const text = sec.filter((l) => l !== null).join("\n").trim();
    if (text.length < 20 && !(written.slice(base - 1, endLine).join("\n").trim().length >= 20 && sec.some((l) => !!l?.trim() && !MD_HEADING2.test(l)))) return;
    const paras = [];
    let run = [];
    const close = () => {
      if (!run.length) return;
      let s;
      let e;
      for (const i of run) if (sec[i].trim()) {
        if (s === void 0) s = base + i;
        e = base + i;
      }
      paras.push({ text: run.map((i) => sec[i]).join("\n"), ...s !== void 0 ? { s, e } : {} });
      run = [];
    };
    sec.forEach((l, i) => {
      if (l === null) return;
      if (l === "") close();
      else run.push(i);
    });
    close();
    if (!paras.length) return;
    paras[0].text = paras[0].text.replace(/^\s+/, "");
    paras[paras.length - 1].text = paras[paras.length - 1].text.replace(/\s+$/, "");
    let cur = [];
    let len = 0;
    const push = () => {
      const t = cur.map((p) => p.text).join("\n\n").trim();
      const first = cur.find((p) => p.s !== void 0);
      const last = [...cur].reverse().find((p) => p.e !== void 0);
      if (t && first && last) out.push({ id: "", file, heading, start: first.s, end: last.e, text: t });
    };
    for (const p of paras) {
      if (cur.length && len + p.text.length + 2 > maxChars) {
        push();
        cur = [];
        len = 0;
      }
      len = cur.length ? len + 2 + p.text.length : p.text.length;
      cur.push(p);
    }
    push();
  };
  lines.forEach((line, i) => {
    const m = line === null ? null : (ext === ".adoc" ? ADOC_HEADING : MD_HEADING2).exec(line);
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
  const s = new TextDecoder("utf-8").decode(head.subarray(0, 256)).replace(/^\uFEFF/, "").trimStart().toLowerCase();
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

// src/extract/browser.ts
var LOADERS = {
  "docx-mammoth": async () => (await import("./chunks/docx-2RVVFR3K.js")).docxExtractor,
  "xlsx-own": async () => (await import("./chunks/xlsx-T664FV7B.js")).xlsxExtractor,
  "pdf-pdfjs": async () => (await import("./chunks/pdf-CQHG6UQQ.js")).pdfExtractor,
  "csv-table": async () => (await import("./chunks/csv-ISQJQJXU.js")).csvExtractor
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
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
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
  sniffImage,
  truncateText
};
