// src/extract/xmlUtil.ts
import { XMLParser } from "fast-xml-parser";
function bytesToText(b) {
  if (b.length >= 2 && b[0] === 255 && b[1] === 254) return new TextDecoder("utf-16le").decode(b.subarray(2));
  return new TextDecoder("utf-8").decode(b).replace(/^\uFEFF/, "");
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

export {
  bytesToText,
  stripDoctype,
  decodeEntities,
  makeParser,
  parseXml,
  arr,
  textOf
};
//# sourceMappingURL=chunk-6L7YXRPE.js.map
