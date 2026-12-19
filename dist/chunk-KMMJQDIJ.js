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

export {
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
  ExtractError,
  DEFAULT_ZIP_LIMITS,
  inspectZip,
  oneLine,
  readZipSafe
};
//# sourceMappingURL=chunk-KMMJQDIJ.js.map
