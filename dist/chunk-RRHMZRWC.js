import {
  parseRange,
  rangeText,
  renderRow,
  renderTable,
  separatorRow
} from "./chunk-B3UDNYKL.js";

// src/extract/normalize.ts
var NORMALIZE_VERSION = "1";
var DEFAULT_GROUP_CHARS = 1e3;
var oneLine = (s) => s.replace(/\s+/g, " ").trim();
var safeName = (s) => oneLine(s).replace(/-->/g, "--&gt;");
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
      para(["#".repeat(b.level) + " " + oneLine(b.text)]);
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
        lines.push(" ".repeat(depth * 2) + (b.ordered ? `${counters[depth]}. ` : "- ") + oneLine(raw));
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

export {
  NORMALIZE_VERSION,
  normalize,
  locForLine,
  locForRange
};
//# sourceMappingURL=chunk-RRHMZRWC.js.map
