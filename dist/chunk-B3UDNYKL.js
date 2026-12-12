// src/extract/tableRender.ts
function escCell(s) {
  return s.replace(/\r?\n|\r/g, " ").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}
function renderRow(r, cols) {
  return "| " + Array.from({ length: cols }, (_, i) => escCell(r[i] ?? "")).join(" | ") + " |";
}
function separatorRow(cols) {
  return "|" + " --- |".repeat(cols);
}
function renderTable(grid, header = true) {
  const cols = Math.max(1, ...grid.map((r) => r.length));
  const lines = [];
  if (header && grid.length) {
    lines.push(renderRow(grid[0], cols), separatorRow(cols));
    for (const r of grid.slice(1)) lines.push(renderRow(r, cols));
  } else {
    lines.push(renderRow([], cols), separatorRow(cols));
    for (const r of grid) lines.push(renderRow(r, cols));
  }
  return lines.join("\n");
}
function colLetters(n) {
  let s = "";
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s || "A";
}
function colNumber(letters) {
  let n = 0;
  for (const c of letters.toUpperCase()) {
    const v = c.charCodeAt(0) - 64;
    if (v < 1 || v > 26) return 0;
    n = n * 26 + v;
  }
  return n;
}
function a1(row, col) {
  return colLetters(col) + row;
}
function parseA1(ref) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref.trim());
  if (!m) return null;
  const col = colNumber(m[1]);
  const row = parseInt(m[2], 10);
  return col && row ? { row, col } : null;
}
function parseRange(range) {
  const [x, y] = range.split(":");
  const a = parseA1(x ?? "");
  const b = parseA1(y ?? x ?? "");
  if (!a || !b) return null;
  return { r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) };
}
function rangeText(r1, c1, r2, c2) {
  return `${a1(r1, c1)}:${a1(r2, c2)}`;
}

export {
  renderRow,
  separatorRow,
  renderTable,
  a1,
  parseA1,
  parseRange,
  rangeText
};
//# sourceMappingURL=chunk-B3UDNYKL.js.map
