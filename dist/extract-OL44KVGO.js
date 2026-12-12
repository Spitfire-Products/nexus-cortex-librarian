import {
  NORMALIZE_VERSION,
  locForLine,
  locForRange,
  normalize
} from "./chunk-QNEDIRYQ.js";
import {
  DEFAULT_ZIP_LIMITS,
  EXTRACTORS,
  ExtractError,
  inspectZip,
  oneLine,
  readZipSafe,
  resolveExtractor,
  sniffFormat
} from "./chunk-YUNSEKTK.js";
import "./chunk-B3UDNYKL.js";

// src/extract/index.ts
import { createHash as createHash2 } from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";

// src/extract/cache.ts
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
function stableJson(v) {
  if (Array.isArray(v)) return "[" + v.map(stableJson).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stableJson(v[k])).join(",") + "}";
  return JSON.stringify(v) ?? "null";
}
function cacheKey(sourceSha256, extractor, configSlice2) {
  return createHash("sha256").update(sourceSha256).update("\0").update(`${extractor.id}@${extractor.version}`).update("\0").update(stableJson(configSlice2)).digest("hex");
}
function cachePaths(dir, key) {
  const shard = path.join(dir, key.slice(0, 2));
  return { shard, md: path.join(shard, key + ".md"), json: path.join(shard, key + ".json") };
}
function cacheGet(dir, key) {
  const p = cachePaths(dir, key);
  try {
    const meta = JSON.parse(fs.readFileSync(p.json, "utf8"));
    return { markdown: fs.readFileSync(p.md, "utf8"), meta, mdPath: p.md };
  } catch {
    return null;
  }
}
function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { mode: 384 });
    fs.chmodSync(tmp, 384);
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
function cachePut(dir, key, markdown, meta) {
  const p = cachePaths(dir, key);
  fs.mkdirSync(dir, { recursive: true, mode: 448 });
  fs.chmodSync(dir, 448);
  fs.mkdirSync(p.shard, { recursive: true, mode: 448 });
  fs.chmodSync(p.shard, 448);
  writeAtomic(p.md, markdown);
  writeAtomic(p.json, JSON.stringify(meta));
  return p.md;
}

// src/extract/index.ts
var TIMEOUT_GRACE_MS = 3e3;
var DEFAULT_EXTRACT_CONFIG = { maxFileMB: 100, maxPages: 400, maxTextKB: 2e3, timeoutSec: 120, maxRows: 5e4, maxGroupChars: 1e3 };
function configSlice(c) {
  return { maxPages: c.maxPages, maxTextKB: c.maxTextKB, maxRows: c.maxRows, maxGroupChars: c.maxGroupChars, normalize: NORMALIZE_VERSION };
}
function truncateText(md, maxTextKB) {
  const limit = Math.max(1, maxTextKB) * 1024;
  if (Buffer.byteLength(md, "utf8") <= limit) return { text: md, cut: false };
  let end = Math.min(md.length, limit);
  while (end > 0 && Buffer.byteLength(md.slice(0, end), "utf8") > limit) end = Math.floor(end * 0.95);
  const nl = md.lastIndexOf("\n", end);
  const text = md.slice(0, nl > 0 ? nl : end);
  return { text: text + `

<!-- truncated: extracted text limit of ${maxTextKB} KB reached -->
`, cut: true };
}
var formatFlag = (id, c) => (id.startsWith("docx") ? c.docx : id.startsWith("xlsx") ? c.xlsx : id.startsWith("pdf") ? c.pdf : id.startsWith("csv") ? c.csv : true) !== false;
async function extractFile(file, config = {}, cacheDir) {
  const cfg = { ...DEFAULT_EXTRACT_CONFIG, ...config };
  const base = { status: "failed:error", file, warnings: [], cached: false };
  const fail = (status2, reason2, extra2 = {}) => ({ ...base, ...extra2, status: status2, reason: reason2 });
  let st;
  try {
    st = fs2.statSync(file);
  } catch (e) {
    return fail("failed:error", "cannot read the file: " + oneLine(e));
  }
  if (!st.isFile()) return fail("failed:error", "not a regular file");
  if (st.size > cfg.maxFileMB * 1024 * 1024) return fail("sourceTooLarge", `larger than ${cfg.maxFileMB} MB (maxFileMB)`, { size: st.size });
  let bytes;
  try {
    bytes = new Uint8Array(fs2.readFileSync(file));
  } catch (e) {
    return fail("failed:error", "cannot read the file: " + oneLine(e));
  }
  const sha256 = createHash2("sha256").update(bytes).digest("hex");
  const known = { sha256, size: bytes.length };
  const res = resolveExtractor(file, bytes.subarray(0, 4096), bytes);
  if (!res) return fail("unsupported", "unknown file type (no extractor); the plain-text path applies", known);
  if (res.kind === "unsupported") return fail("unsupported", res.reason, known);
  if (res.kind === "protected") return fail("protected", res.reason, known);
  const x = res.extractor;
  if (!formatFlag(x.id, cfg)) return fail("unsupported", `${path2.extname(file).toLowerCase()} extraction is switched off in the configuration`, known);
  const key = cacheKey(sha256, x, configSlice(cfg));
  if (cacheDir) {
    const hit = cacheGet(cacheDir, key);
    if (hit && (hit.meta.status === "ok" || hit.meta.status === "partial" || hit.meta.status === "empty")) {
      return { ...base, ...hit.meta, file, markdown: hit.markdown, cached: true, cachePath: hit.mdPath, warnings: hit.meta.warnings ?? [] };
    }
  }
  const ac = new AbortController();
  const timers = [];
  const timedOut = new Promise((_, rej) => {
    const t1 = setTimeout(() => {
      ac.abort();
      const t2 = setTimeout(() => rej(new ExtractError("timeout", `exceeded the per-file time limit of ${cfg.timeoutSec}s`)), TIMEOUT_GRACE_MS);
      t2.unref?.();
      timers.push(t2);
    }, Math.max(1e-3, cfg.timeoutSec) * 1e3);
    t1.unref?.();
    timers.push(t1);
  });
  timedOut.catch(() => void 0);
  const extra = [...res.notes];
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
  let markdown = normalize(doc, { maxGroupChars: cfg.maxGroupChars });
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
  const result = { ...base, ...known, status, ...reason ? { reason } : {}, extractor: doc.extractor, markdown, meta: doc.meta, quality: doc.quality, warnings, ...doc.pageStatus ? { pageStatus: doc.pageStatus } : {}, ...cut.cut ? { textTruncated: true } : {} };
  if (cacheDir && status !== "timeout") {
    try {
      const { markdown: _m, cached: _c, cachePath: _p, file: _f, ...meta } = result;
      void _m;
      void _c;
      void _p;
      void _f;
      result.cachePath = cachePut(cacheDir, key, markdown, { ...meta, source: { name: path2.basename(file), sha256, size: bytes.length } });
    } catch (e) {
      result.warnings.push("cache write failed: " + oneLine(e));
    }
  }
  return result;
}
export {
  DEFAULT_EXTRACT_CONFIG,
  DEFAULT_ZIP_LIMITS,
  EXTRACTORS,
  ExtractError,
  NORMALIZE_VERSION,
  cacheGet,
  cacheKey,
  cachePut,
  extractFile,
  inspectZip,
  locForLine,
  locForRange,
  normalize,
  readZipSafe,
  resolveExtractor,
  sniffFormat,
  truncateText
};
//# sourceMappingURL=extract-OL44KVGO.js.map
