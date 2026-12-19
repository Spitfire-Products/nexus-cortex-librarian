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

export {
  tick,
  basename,
  extname,
  utf8Length
};
//# sourceMappingURL=chunk-KZNICVLK.js.map
