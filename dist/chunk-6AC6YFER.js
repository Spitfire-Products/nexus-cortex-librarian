import {
  formatOfExt
} from "./chunk-5BM2ABLE.js";
import {
  extname
} from "./chunk-KZNICVLK.js";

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

export {
  sniffFormat,
  hasEncryptedPackage,
  resolveFormat
};
//# sourceMappingURL=chunk-6AC6YFER.js.map
