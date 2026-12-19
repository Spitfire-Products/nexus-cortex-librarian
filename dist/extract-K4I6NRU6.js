import {
  EXTRACTORS,
  resolveExtractor
} from "./chunk-ZX4OLI7S.js";
import "./chunk-7KO66BL4.js";
import "./chunk-KD5RGWPI.js";
import "./chunk-3SYJYB7Y.js";
import {
  DEFAULT_EXTRACT_CONFIG,
  configSlice,
  failure,
  planExtraction,
  runExtractor,
  truncateText
} from "./chunk-OLXVLXZK.js";
import {
  NORMALIZE_VERSION,
  locForLine,
  locForRange,
  normalize
} from "./chunk-RRHMZRWC.js";
import {
  sniffFormat
} from "./chunk-5N6NSZWG.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-KZNICVLK.js";
import {
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
  DEFAULT_ZIP_LIMITS,
  ExtractError,
  inspectZip,
  oneLine,
  readZipSafe
} from "./chunk-KMMJQDIJ.js";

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
async function extractFile(file, config = {}, cacheDir) {
  const cfg = { ...DEFAULT_EXTRACT_CONFIG, ...config };
  const base = { status: "failed:error", file, warnings: [], cached: false };
  const fail = (status, reason, extra = {}) => failure(base, status, reason, extra);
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
  const plan = planExtraction(file, bytes, cfg);
  if (plan.kind === "fail") return fail(plan.status, plan.reason, known);
  const x = EXTRACTORS.find((e) => e.id === plan.id);
  const key = cacheKey(sha256, x, configSlice(cfg));
  const useCache = !!cacheDir && cfg.images !== true && cfg.dedupeTextBoxes !== true;
  if (cacheDir && useCache) {
    const hit = cacheGet(cacheDir, key);
    if (hit && (hit.meta.status === "ok" || hit.meta.status === "partial" || hit.meta.status === "empty")) {
      return { ...base, ...hit.meta, file, markdown: hit.markdown, cached: true, cachePath: hit.mdPath, warnings: hit.meta.warnings ?? [] };
    }
  }
  const result = await runExtractor(x, plan.notes, file, bytes, sha256, cfg, base, known);
  if (cacheDir && useCache && (result.status === "ok" || result.status === "partial" || result.status === "empty")) {
    try {
      const { markdown: _m, cached: _c, cachePath: _p, file: _f, ...meta } = result;
      void _m;
      void _c;
      void _p;
      void _f;
      result.cachePath = cachePut(cacheDir, key, result.markdown ?? "", { ...meta, source: { name: path2.basename(file), sha256, size: bytes.length } });
    } catch (e) {
      result.warnings.push("cache write failed: " + oneLine(e));
    }
  }
  return result;
}
export {
  DEFAULT_EXTRACT_CONFIG,
  DEFAULT_MAX_IMAGES,
  DEFAULT_MAX_IMAGE_BYTES,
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
//# sourceMappingURL=extract-K4I6NRU6.js.map
