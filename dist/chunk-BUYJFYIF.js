import {
  DEFAULT_EXTRACT_CONFIG
} from "./chunk-3X6XY3NN.js";
import {
  BUILTIN_CORPUS_ID,
  LOC_RULE_VERSION,
  META_FILE_VERSION,
  PDF_COPY_FORMAT_VERSION,
  PDF_COPY_MAP_VERSION,
  buildIndexAsync,
  chunkText,
  configFiles,
  copyNameFor,
  forgetIndex,
  forgetMetaView,
  forgetPdfCopyView,
  formatGraphSummary,
  graphCorpus,
  indexPath,
  isInside,
  isUnderDir,
  listFiles,
  loadConfig,
  metaPath,
  metaSrcPath,
  pageKeyOf,
  pdfCopyDir,
  pdfCopyJsonPath,
  pdfCopyPathFor,
  readIndexFile,
  readMetaFile,
  readPdfCopyFile,
  readSrcFile,
  removeCopyFile,
  resetCaches,
  resolvePdfCopy,
  resolveScope,
  resolveVision,
  restrictConfig,
  storeRoot,
  sweepCopies,
  writeIndexFile,
  writePdfCopyFile,
  writePrivateBytes,
  writePrivateJson
} from "./chunk-TYLWZCQR.js";
import {
  normalize
} from "./chunk-RRHMZRWC.js";
import {
  DEFAULT_EXCLUDES,
  LEGACY_SETUP_EXTENSIONS,
  MAX_CANDIDATE_BYTES,
  MAX_CANDIDATE_FILES,
  MAX_FILE_BYTES,
  READER_VERSION,
  SETUP_DEFAULT_EXTENSIONS,
  interpretSources,
  isSecretLike,
  resolveMetadata,
  scanDirectory
} from "./chunk-GWO4SI2K.js";
import {
  bytesToText,
  decodeEntities,
  makeParser,
  parseXml
} from "./chunk-6L7YXRPE.js";
import {
  isExtractExt,
  resolveExtractConfig
} from "./chunk-5BM2ABLE.js";
import {
  readZipSafe
} from "./chunk-KMMJQDIJ.js";
import {
  sha256Hex
} from "./chunk-3SYJYB7Y.js";

// src/version.ts
var VERSION = "0.14.2";

// src/extractPhase.ts
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
var entryBytes = (e) => e.chunks.reduce((n, c) => n + c.text.length, 0);
var inside = (dir, p) => {
  const r = path.relative(dir, p);
  return r !== "" && !r.startsWith("..") && !path.isAbsolute(r);
};
function mirrorPathFor(corpus, storeDir, file) {
  const mirrorDir = path.join(path.dirname(indexPath(storeDir, corpus.id)), "mirror");
  for (const root of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) {
    const rel = path.relative(root, file);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      const out = path.join(mirrorDir, rel + ".md");
      if (inside(mirrorDir, out)) return out;
    }
  }
  return path.join(mirrorDir, "_external", createHash("sha256").update(file).digest("hex").slice(0, 12) + "-" + path.basename(file) + ".md");
}
function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.tmp`;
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
async function extractCorpus(corpus, storeDir, o = {}) {
  const t0 = Date.now();
  const cfg = resolveExtractConfig(corpus);
  const file = indexPath(storeDir, corpus.id);
  const mirrorDir = path.join(path.dirname(file), "mirror");
  const cacheDir = path.join(path.dirname(file), "extract");
  const copies = pdfCopyDir(storeDir, corpus.id);
  const list = listFiles(corpus).filter((f) => !isUnderDir(copies, f));
  const xs = list.filter((f) => isExtractExt(path.extname(f)));
  const empty = { corpus: corpus.id, total: xs.length, processed: 0, unchanged: 0, cacheHits: 0, byStatus: {}, ms: 0, mirrorDir };
  if (!xs.length) return { ...empty, ms: Date.now() - t0 };
  let prev = readIndexFile(file);
  if (prev && corpus.indexKey && prev.key !== corpus.indexKey) prev = null;
  const files = {};
  const listed = new Set(list);
  for (const f of list) {
    const e = prev?.files[f];
    if (e) files[f] = e;
  }
  const reg = await import("./registry-KGTTPAPL.js");
  const { extractFile } = await import("./extract-F3HNUPCL.js");
  let textBytes = Object.entries(files).reduce((n, [, e]) => n + entryBytes(e), 0);
  const summary = { ...empty };
  const flushEvery = Math.max(1, o.flushEvery ?? 20);
  let sinceFlush = 0;
  let done = 0;
  const flush = () => {
    writeIndexFile(file, corpus, files);
    forgetIndex(storeDir, corpus.id);
    sinceFlush = 0;
  };
  const report = (f, status, cached, ms) => {
    done++;
    o.onProgress?.({ done, total: xs.length, file: f, rel: relOf(corpus, f), status, cached, ms });
  };
  for (const f of xs) {
    const t1 = Date.now();
    const ext = path.extname(f).toLowerCase();
    let st;
    try {
      st = fs.lstatSync(f);
    } catch {
      delete files[f];
      report(f, "vanished", false, 0);
      continue;
    }
    if (st.isSymbolicLink() || !st.isFile() || isSecretLike(path.basename(f))) {
      const reason = st.isSymbolicLink() ? "symbolic link; never followed" : !st.isFile() ? "not a regular file" : "secret-looking file name; never read";
      files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: [], status: "skipped", reason };
      summary.processed++;
      report(f, "skipped", false, 0);
      sinceFlush++;
      continue;
    }
    const old = files[f];
    const version = reg.extractorForExtension(ext)?.version;
    if (!o.force && old && old.status && old.status !== "unsupported" && old.mtimeMs === st.mtimeMs && old.size === st.size && (!old.extractor || old.extractor.version === version) && (old.status !== "ok" && old.status !== "partial" || old.locv === LOC_RULE_VERSION)) {
      summary.unchanged++;
      report(f, old.status, true, 0);
      continue;
    }
    if (!o.force && textBytes > MAX_CANDIDATE_BYTES && !old?.status) {
      summary.overCap = `extracted text passed ${Math.round(MAX_CANDIDATE_BYTES / 1024 / 1024)} MB; the remaining files were not extracted (narrow the folder, or confirm with force)`;
      break;
    }
    const r = await extractFile(f, cfg, cacheDir);
    let mirror;
    let chunks = [];
    if (r.markdown && r.markdown.trim()) {
      mirror = mirrorPathFor(corpus, storeDir, f);
      try {
        writePrivate(mirror, r.markdown);
        chunks = chunkText(mirror, r.markdown, ".md", void 0, { src: f });
      } catch (e) {
        r.warnings.push("mirror write failed: " + e.message.slice(0, 80));
        mirror = void 0;
      }
    }
    textBytes += chunks.reduce((n, c) => n + c.text.length, 0) - (old ? entryBytes(old) : 0);
    const ps = r.pageStatus;
    const pages = ps ? { total: r.meta?.pages ?? ps.length, noText: ps.filter((p) => p.status === "empty").length, ...ps.some((p) => p.status === "sparse") ? { sparse: ps.filter((p) => p.status === "sparse").length } : {}, ...(r.meta?.pages ?? ps.length) > ps.length ? { cut: (r.meta?.pages ?? ps.length) - ps.length } : {} } : void 0;
    files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks, locv: LOC_RULE_VERSION, ...r.extractor ? { extractor: r.extractor } : {}, ...r.sha256 ? { hash: r.sha256 } : {}, status: r.status, ...r.reason ? { reason: r.reason } : {}, ...mirror ? { mirror } : {}, ...pages ? { pages } : {}, ...r.textTruncated ? { textTruncated: true } : {} };
    summary.processed++;
    if (r.cached) summary.cacheHits++;
    report(f, r.status, r.cached, Date.now() - t1);
    if (++sinceFlush >= flushEvery) flush();
  }
  for (const [f, e] of Object.entries(prev?.files ?? {})) if (!listed.has(f) && e.mirror && inside(mirrorDir, e.mirror)) {
    try {
      fs.unlinkSync(e.mirror);
    } catch {
    }
  }
  flush();
  for (const f of xs) {
    const s = files[f]?.status;
    if (s) summary.byStatus[s] = (summary.byStatus[s] ?? 0) + 1;
  }
  return { ...summary, ms: Date.now() - t0 };
}
function relOf(corpus, f) {
  for (const r of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) {
    const x = path.relative(r, f);
    if (x && !x.startsWith("..") && !path.isAbsolute(x)) return x;
  }
  return path.basename(f);
}
function formatExtractSummary(s) {
  const parts = Object.entries(s.byStatus).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`);
  return `${s.corpus}: extracted ${s.processed} of ${s.total} document files (${s.unchanged} unchanged, ${s.cacheHits} from the cache) in ${s.ms} ms${parts.length ? ` \u2014 ${parts.join(", ")}` : ""}${s.overCap ? `. ${s.overCap}` : ""}`;
}

// src/metaPhase.ts
import { createHash as createHash2 } from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
var metaPerf = { sourceReads: 0, interpretations: 0 };
var sha = (s) => createHash2("sha256").update(s).digest("hex").slice(0, 24);
var unlinkQuiet = (f) => {
  try {
    fs2.unlinkSync(f);
  } catch {
  }
};
async function metaCorpus(corpus, cfg, store, o = {}) {
  const t0 = Date.now();
  const rm = resolveMetadata(cfg, corpus);
  const mfile = metaPath(store, corpus.id);
  const sfile = metaSrcPath(store, corpus.id);
  if (!rm) {
    if (fs2.existsSync(mfile) || fs2.existsSync(sfile)) {
      unlinkQuiet(mfile);
      unlinkQuiet(sfile);
      forgetMetaView(store, corpus.id);
    }
    return null;
  }
  const { SidecarReader, readSource } = await import("./metaSource-NJ742ZBO.js");
  const idx = readIndexFile(indexPath(store, corpus.id));
  const files = listFiles(corpus);
  const prev = readMetaFile(mfile, corpus.id);
  const prevSrc = readSrcFile(sfile, corpus.id);
  const roots = [.../* @__PURE__ */ new Set([...corpus.root ? [corpus.root] : [], ...corpus.paths])];
  const sc = new SidecarReader(roots);
  const maxBytes = resolveExtractConfig(corpus).maxFileMB * 1024 * 1024;
  const needSource = rm.sources.some((s) => s !== "sidecar");
  const docs = {};
  const srcs = {};
  let unchanged = 0;
  let opened = 0;
  let made = 0;
  let sinceYield = 0;
  const declared = new Set(rm.fields.map((f) => f.name.toLowerCase()));
  const ignored = /* @__PURE__ */ new Set();
  const held2 = /* @__PURE__ */ new Set();
  let heldObjects = false;
  const useSidecar = rm.sources.includes("sidecar");
  for (const f of files) {
    let st;
    try {
      st = fs2.lstatSync(f);
    } catch {
      continue;
    }
    if (st.isSymbolicLink() || !st.isFile() || isSecretLike(path2.basename(f))) continue;
    const entry = idx?.files[f];
    const old = prev?.docs[f];
    const oldSrc = o.force ? void 0 : prevSrc?.docs[f];
    if (!entry || entry.mtimeMs !== st.mtimeMs || entry.size !== st.size || entry.status === "skipped") {
      if (old) docs[f] = old;
      if (oldSrc) srcs[f] = oldSrc;
      continue;
    }
    const key = isExtractExt(path2.extname(f)) && entry.hash ? entry.hash : `${st.mtimeMs}:${st.size}`;
    const side = sc.for(f);
    const sig = sha([rm.sig, key, side.sig].join("|"));
    if (useSidecar) {
      for (const [k, v] of Object.entries(side.obj ?? {})) if (!declared.has(k.toLowerCase())) {
        if (v !== null && typeof v === "object") {
          held2.add(k);
          if (!Array.isArray(v)) heldObjects = true;
        } else ignored.add(k);
      }
    }
    if (!o.force && old && old.sig === sig) {
      docs[f] = old;
      if (oldSrc) srcs[f] = oldSrc;
      unchanged++;
      continue;
    }
    let src = needSource && oldSrc && oldSrc.key === key ? oldSrc.src : void 0;
    if (needSource && !src) {
      src = await readSource(f, rm, maxBytes);
      metaPerf.sourceReads++;
      opened++;
      if (++sinceYield % 10 === 0) await new Promise((r) => setImmediate(r));
    }
    if (needSource && src) srcs[f] = { key, src };
    const { meta, found } = interpretSources(rm, { sidecar: side.obj, ...src?.header ? { header: src.header } : {}, ...src?.page1 ? { page1: src.page1, page1Pdf: path2.extname(f).toLowerCase() === ".pdf" } : {} });
    metaPerf.interpretations++;
    made++;
    docs[f] = { key, sig, found, meta };
  }
  const undeclared = [...ignored].sort();
  const lists = [...held2].filter((k) => !ignored.has(k)).sort();
  const keyNotes = { ...undeclared.length ? { undeclared } : {}, ...lists.length ? { lists, ...heldObjects ? { listsHoldObjects: true } : {} } : {} };
  const same2 = !!prev && prev.cfg === rm.sig && JSON.stringify([prev.undeclared ?? [], prev.lists ?? [], !!prev.listsHoldObjects]) === JSON.stringify([undeclared, lists, lists.length > 0 && heldObjects]) && Object.keys(prev.docs).length === Object.keys(docs).length && Object.keys(docs).every((f) => prev.docs[f] !== void 0);
  if (made > 0 || !same2) {
    const file = { version: META_FILE_VERSION, corpus: corpus.id, builtAt: Date.now(), cfg: rm.sig, docs, ...keyNotes };
    writePrivateJson(mfile, file);
    if (needSource) {
      const sf = { version: META_FILE_VERSION, reader: READER_VERSION, corpus: corpus.id, docs: srcs };
      writePrivateJson(sfile, sf);
    } else unlinkQuiet(sfile);
    forgetMetaView(store, corpus.id);
  }
  const have = files.filter((f) => docs[f]);
  const read = have.filter((f) => docs[f].found).length;
  const withPlaceholders = have.filter((f) => docs[f].meta.placeholders.length > 0).length;
  const problems = [.../* @__PURE__ */ new Set([...rm.problems, ...sc.problems])].slice(0, 10);
  return { corpus: corpus.id, documents: files.length, read, withPlaceholders, withoutBlock: files.length - read, unchanged, opened, ...problems.length ? { problems } : {}, ms: Date.now() - t0 };
}
function formatMetaSummary(s) {
  const line = `${s.corpus}: metadata read for ${s.read} of ${s.documents} documents (${s.withPlaceholders} with placeholders, ${s.withoutBlock} without a block)`;
  return s.problems?.length ? `${line}
${s.problems.map((p) => `  metadata: ${p}`).join("\n")}` : line;
}
function unreadFiles(store, corpus, docs) {
  let n = 0;
  for (const [f, e] of Object.entries(readIndexFile(indexPath(store, corpus.id))?.files ?? {})) {
    if (!e.chunks.length || e.status === "skipped" || isSecretLike(path2.basename(f))) continue;
    let st;
    try {
      st = fs2.lstatSync(f);
    } catch {
      continue;
    }
    if (st.isSymbolicLink() || !st.isFile()) continue;
    const extracted = isExtractExt(path2.extname(f)) && !!e.hash;
    if (extracted && (st.mtimeMs !== e.mtimeMs || st.size !== e.size)) continue;
    if (docs[f]?.key !== (extracted ? e.hash : `${st.mtimeMs}:${st.size}`)) n++;
  }
  return n;
}
function newFiles(store, corpus) {
  const stored = readIndexFile(indexPath(store, corpus.id))?.files;
  if (!stored) return 0;
  const copies = pdfCopyDir(store, corpus.id);
  let n = 0;
  let files;
  try {
    files = listFiles(corpus);
  } catch {
    return 0;
  }
  for (const f of files) {
    const ext = path2.extname(f).toLowerCase();
    if (stored[f] || isExtractExt(ext) || isUnderDir(copies, f) || isSecretLike(path2.basename(f))) continue;
    try {
      if (fs2.lstatSync(f).isFile() && chunkText(f, fs2.readFileSync(f, "utf8"), ext, void 0, { hygiene: true }).length) n++;
    } catch {
    }
  }
  return n;
}
function metaUnread(cfg, corpus, store) {
  return resolveMetadata(cfg, corpus) ? unreadFiles(store, corpus, readMetaFile(metaPath(store, corpus.id), corpus.id)?.docs ?? {}) + newFiles(store, corpus) : 0;
}
var formatUnread = (id, n) => `${n} ${n === 1 ? "file is found but its metadata is" : "files are found but their metadata is"} not read yet: run nexus-librarian index ${id}`;
function metaReport(cfg, corpus, store, documents) {
  const rm = resolveMetadata(cfg, corpus);
  if (!rm) return void 0;
  const mf = readMetaFile(metaPath(store, corpus.id), corpus.id);
  const e = Object.values(mf?.docs ?? {});
  const read = Math.min(documents, e.filter((x) => x.found).length);
  const withPlaceholders = Math.min(read, e.filter((x) => x.meta.placeholders.length > 0).length);
  const outOfDate = !mf || mf.cfg !== rm.sig;
  const unread = outOfDate ? 0 : unreadFiles(store, corpus, mf.docs);
  return { documents, read, withPlaceholders, withoutBlock: Math.max(0, documents - read), ...outOfDate ? { outOfDate: true } : {}, ...unread ? { unread } : {}, ...mf?.undeclared?.length ? { undeclaredKeys: mf.undeclared } : {}, ...mf?.lists?.length ? { listKeys: mf.lists, ...mf.listsHoldObjects ? { listKeysHoldObjects: true } : {} } : {}, ...rm.problems.length ? { problems: rm.problems.slice(0, 10) } : {} };
}
function formatMetaReport(id, r) {
  const lines = [`metadata: ${r.read} of ${r.documents} documents have a header block (${r.withPlaceholders} with placeholders, ${r.withoutBlock} without a block)${r.outOfDate ? `; not read with the current settings: run nexus-librarian index ${id}` : ""}`];
  if (r.unread) lines.push(formatUnread(id, r.unread));
  const keys = r.undeclaredKeys ?? [];
  if (keys.length) lines.push(`${keys.length} sidecar ${keys.length === 1 ? "key is not declared and was" : "keys are not declared and were"} ignored: ${keys.slice(0, 10).map((k) => k.slice(0, 40)).join(", ")}${keys.length > 10 ? `, and ${keys.length - 10} more` : ""} (declare a field under metadata.fields to read it)`);
  const lk = r.listKeys ?? [];
  const what = r.listKeysHoldObjects ? "lists or objects" : "lists";
  if (lk.length) lines.push(`${lk.length} ${lk.length === 1 ? `key holds ${r.listKeysHoldObjects ? "a list or an object" : "a list"} and is not read as a field` : `keys hold ${what} and are not read as fields`}: ${lk.slice(0, 10).map((k) => k.slice(0, 40)).join(", ")}${lk.length > 10 ? `, and ${lk.length - 10} more` : ""}`);
  for (const p of r.problems ?? []) lines.push(`  metadata: ${p}`);
  return lines.join("\n");
}

// src/pdfCopyConvert.ts
import { spawn, spawnSync } from "node:child_process";
import fs3 from "node:fs";
import os from "node:os";
import path3 from "node:path";
import { pathToFileURL } from "node:url";
var isRunnable = (p) => {
  try {
    if (!fs3.statSync(p).isFile()) return false;
    fs3.accessSync(p, fs3.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};
function onPath(name, env) {
  const dirs = String(env.PATH ?? env.Path ?? "").split(path3.delimiter).filter(Boolean);
  const names = process.platform === "win32" ? [name + ".exe", name + ".com", name + ".cmd", name] : [name];
  for (const d of dirs) for (const n of names) {
    const p = path3.join(d, n);
    if (isRunnable(p)) return p;
  }
  return void 0;
}
function installPlaces() {
  const out = [];
  if (process.platform === "darwin") out.push("/Applications/LibreOffice.app/Contents/MacOS/soffice");
  else if (process.platform === "win32") for (const base of [process.env["ProgramFiles"], process.env["ProgramFiles(x86)"], "C:\\Program Files", "C:\\Program Files (x86)"]) if (base) out.push(path3.join(base, "LibreOffice", "program", "soffice.exe"));
  else {
    out.push("/usr/bin/soffice", "/usr/local/bin/soffice", "/usr/lib/libreoffice/program/soffice", "/usr/lib64/libreoffice/program/soffice", "/snap/bin/libreoffice", "/var/lib/flatpak/exports/bin/org.libreoffice.LibreOffice");
    try {
      for (const e of fs3.readdirSync("/opt").sort().reverse()) if (/^libreoffice/i.test(e)) out.push(path3.join("/opt", e, "program", "soffice"));
    } catch {
    }
  }
  return out;
}
function findSoffice(settings, env = process.env) {
  if (settings.soffice) {
    const s = settings.soffice;
    if (/[\\/]/.test(s)) return isRunnable(s) ? { ok: true, path: s, via: "configured" } : { ok: false, reason: "the soffice path in the configuration does not exist or is not runnable" };
    const p = onPath(s, env);
    return p ? { ok: true, path: p, via: "configured" } : { ok: false, reason: `"${s.slice(0, 40)}" (the soffice setting) is not on PATH` };
  }
  for (const n of ["soffice", "libreoffice"]) {
    const p = onPath(n, env);
    if (p) return { ok: true, path: p, via: "PATH" };
  }
  for (const p of installPlaces()) if (isRunnable(p)) return { ok: true, path: p, via: "install place" };
  return { ok: false, reason: "soffice (LibreOffice) was not found on PATH or in the usual install places" };
}
var oneLine = (s, n = 160) => {
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "\u2026" : t;
};
var versions = /* @__PURE__ */ new Map();
function sofficeVersion(bin, env = process.env, timeoutMs = 5e3) {
  let mt = 0;
  try {
    mt = fs3.statSync(bin).mtimeMs;
  } catch {
    return void 0;
  }
  const k = `${bin}|${mt}`;
  if (versions.has(k)) return versions.get(k);
  let profile;
  try {
    profile = fs3.mkdtempSync(path3.join(os.tmpdir(), "librarian-ver-"));
    const r = spawnSync(bin, ["--headless", "--norestore", "--nologo", "--nodefault", `-env:UserInstallation=${pathToFileURL(path3.join(profile, "profile")).href}`, "--version"], { encoding: "utf8", timeout: timeoutMs, env, windowsHide: true, killSignal: "SIGKILL" });
    const line = r.status === 0 ? oneLine(String(r.stdout ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "", 100) : "";
    const v = line || void 0;
    versions.set(k, v);
    return v;
  } catch {
    return void 0;
  } finally {
    if (profile) try {
      fs3.rmSync(profile, { recursive: true, force: true });
    } catch {
    }
  }
}
var PROXY_VAR = /^(?:https?_proxy|all_proxy|ftp_proxy|socks_proxy|no_proxy)$/i;
var SECRET_VAR = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;
function converterEnv(env, fontconfig) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === void 0 || PROXY_VAR.test(k) || SECRET_VAR.test(k)) continue;
    out[k] = v;
  }
  if (fontconfig) out["FONTCONFIG_FILE"] = fontconfig;
  return out;
}
var MAX_COPY_BYTES = 300 * 1024 * 1024;
var BATCH_MAX = 25;
var BATCH_CAP_SEC = 30 * 60;
function runProc(bin, args, seconds, env) {
  return new Promise((resolve) => {
    let out = "";
    let timedOut = false;
    let done = false;
    const add = (b) => {
      if (out.length < 4e3) out += b.toString("utf8");
    };
    let child2;
    try {
      child2 = spawn(bin, args, { detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"], env, windowsHide: true, shell: false });
    } catch (e) {
      resolve({ code: null, signal: null, timedOut: false, out, error: e.message });
      return;
    }
    const kill = () => {
      const pid = child2.pid;
      if (!pid) return;
      try {
        if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
        else process.kill(-pid, "SIGKILL");
      } catch {
        try {
          child2.kill("SIGKILL");
        } catch {
        }
      }
    };
    const finish = (code, signal, error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, signal, timedOut, out, ...error ? { error } : {} });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
      setTimeout(() => finish(null, "SIGKILL"), 3e3).unref?.();
    }, Math.max(1, seconds) * 1e3);
    child2.stdout?.on("data", add);
    child2.stderr?.on("data", add);
    child2.on("error", (e) => finish(null, null, e.message));
    child2.on("close", (code, signal) => finish(code, signal));
  });
}
async function runOnce(bin, files, o) {
  const t0 = Date.now();
  const env = o.env ?? process.env;
  let work;
  const n = files.length;
  const mk = (reason, extra = {}) => ({ ok: false, reason: oneLine(work ? reason.split(work).join("<tmp>") : reason, 220), ms: Date.now() - t0, ...extra });
  const dead = (proc, reason, extra = {}) => ({ proc, results: files.map(() => mk(reason, extra)) });
  const empty = { code: null, signal: null, timedOut: false, out: "" };
  try {
    work = fs3.mkdtempSync(path3.join(os.tmpdir(), "librarian-pdf-"));
    const inDir = path3.join(work, "in");
    const outDir = path3.join(work, "out");
    const profile = path3.join(work, "profile");
    fs3.mkdirSync(inDir);
    fs3.mkdirSync(outDir);
    const inputs = [];
    for (let i = 0; i < n; i++) {
      const ext = path3.extname(files[i]).toLowerCase() || ".docx";
      const input = path3.join(inDir, `document-${i + 1}${ext}`);
      try {
        fs3.copyFileSync(files[i], input);
      } catch (e) {
        return dead(empty, "the Word file could not be copied for the converter: " + (e.code ?? "error"));
      }
      inputs.push(input);
    }
    const args = ["--headless", "--norestore", "--nologo", "--nodefault", "--nofirststartwizard", `-env:UserInstallation=${pathToFileURL(profile).href}`, "--convert-to", "pdf", "--outdir", outDir, ...inputs];
    const seconds = Math.min(BATCH_CAP_SEC, Math.max(1, o.timeoutSec) * n);
    const proc = await runProc(bin, args, seconds, env);
    const why = proc.error ? `the converter could not be started: ${proc.error}` : proc.timedOut ? `the converter did not finish in ${seconds} s and was stopped` : proc.code !== 0 ? `the converter exited with ${proc.signal ? "signal " + proc.signal : "code " + proc.code}${proc.out.trim() ? ": " + oneLine(proc.out.split(/\r?\n/).filter((l) => l.trim()).slice(-2).join(" / "), 120) : ""}` : "";
    const results = inputs.map((input) => {
      const produced = path3.join(outDir, path3.basename(input).replace(/\.[^.]+$/, "") + ".pdf");
      if (!fs3.existsSync(produced)) return mk(why || "the converter finished but wrote no PDF", proc.timedOut ? { timedOut: true } : {});
      const size = fs3.statSync(produced).size;
      if (size < 8) return mk("the converter wrote an empty file");
      if (size > MAX_COPY_BYTES) return mk(`the PDF is larger than ${Math.round(MAX_COPY_BYTES / 1024 / 1024)} MB`);
      const pdf = new Uint8Array(fs3.readFileSync(produced));
      if (!(pdf[0] === 37 && pdf[1] === 80 && pdf[2] === 68 && pdf[3] === 70)) return mk("the converter wrote a file that is not a PDF");
      return { ok: true, pdf, ms: Math.round((Date.now() - t0) / n), via: n > 1 ? "batch" : "single" };
    });
    return { proc, results };
  } catch (e) {
    return dead(empty, "the conversion failed: " + (e.message ?? String(e)));
  } finally {
    if (work) try {
      fs3.rmSync(work, { recursive: true, force: true });
    } catch {
    }
  }
}
async function convertToPdf(bin, file, o) {
  const r = await runOnce(bin, [file], o);
  return { ...r.results[0], via: "single" };
}
async function convertMany(bin, files, o) {
  if (files.length === 0) return [];
  if (files.length === 1) return [await convertToPdf(bin, files[0], o)];
  const first = await runOnce(bin, files, o);
  const ended = !first.proc.error && !first.proc.timedOut && first.proc.code === 0;
  const out = [];
  for (let i = 0; i < files.length; i++) {
    const r = first.results[i];
    out.push(ended && r.ok ? r : await convertToPdf(bin, files[i], o));
  }
  return out;
}

// src/pdfCopyFonts.ts
import { execFileSync } from "node:child_process";
import { createHash as createHash3 } from "node:crypto";
var METRIC_COMPATIBLE = {
  "arial": ["Liberation Sans", "Arimo"],
  "helvetica": ["Liberation Sans", "Arimo", "Nimbus Sans"],
  "arial narrow": ["Liberation Sans Narrow"],
  "times new roman": ["Liberation Serif", "Tinos"],
  "times": ["Liberation Serif", "Tinos", "Nimbus Roman"],
  "courier new": ["Liberation Mono", "Cousine"],
  "courier": ["Liberation Mono", "Cousine", "Nimbus Mono PS", "Nimbus Mono"],
  "calibri": ["Carlito"],
  "calibri light": ["Carlito"],
  "cambria": ["Caladea"],
  "cambria math": ["Caladea"]
  // (Carlito has the widths of Calibri but no Light weight; Caladea those of Cambria)
};
var NO_FREE_EQUIVALENT = ["tahoma", "segoe ui", "segoe ui light", "segoe ui semilight", "segoe ui semibold", "segoe ui black", "segoe ui symbol"];
var IGNORED = /^(?:symbol|wingdings(?: \d)?|webdings|marlett|mt extra|zapfdingbats|opensymbol|\+m[nj]-[a-z]+)$/i;
var normFont = (s) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
var MAX_NAMES = 64;
var MAX_SCAN = 16 * 1024 * 1024;
var FONT_RULE_VERSION = 2;
var keyOf = (n) => {
  for (const k in n) if (k !== ":@") return k;
  return "";
};
var kidsOf = (n) => {
  const k = keyOf(n);
  return Array.isArray(n?.[k]) ? n[k] : [];
};
var attr = (n, name) => {
  const v = n?.[":@"]?.["@_" + name];
  return typeof v === "string" ? v : void 0;
};
var child = (n, name) => n ? kidsOf(n).find((c) => keyOf(c) === name) : void 0;
function fontsOf(rPr) {
  const rf = child(rPr, "rFonts");
  if (!rf) return void 0;
  const out = {};
  for (const [slot, themeAttr] of [["ascii", "asciiTheme"], ["hAnsi", "hAnsiTheme"], ["eastAsia", "eastAsiaTheme"], ["cs", "cstheme"]]) {
    const theme = attr(rf, themeAttr);
    const name = attr(rf, slot);
    if (theme) out[slot] = { theme };
    else if (name) out[slot] = { name: decodeEntities(name).trim() };
  }
  return out;
}
var overlay = (base, over) => over ? { ...base, ...over } : base;
function readTheme(xml) {
  const slot = (tag) => {
    const m = new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`).exec(xml);
    if (!m) return void 0;
    const body = m[1];
    const face = (t) => {
      const x = new RegExp(`<a:${t}\\s+[^>]*?typeface="([^"]*)"`).exec(body);
      return x ? decodeEntities(x[1]).trim() : "";
    };
    const scripts = /* @__PURE__ */ new Map();
    for (const x of body.matchAll(/<a:font\s+script="([^"]+)"\s+typeface="([^"]*)"/g)) if (x[2]) scripts.set(x[1], decodeEntities(x[2]).trim());
    return { latin: face("latin"), ea: face("ea"), cs: face("cs"), scripts };
  };
  const major = slot("majorFont");
  const minor = slot("minorFont");
  return major && minor ? { major, minor } : void 0;
}
var EA_SCRIPTS = [[/[\u3040-\u30FF\u31F0-\u31FF\uFF66-\uFF9F]/, ["Jpan"]], [/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7FF]/, ["Hang"]], [/./su, ["Hans", "Hant", "Jpan"]]];
var CS_SCRIPTS = [[/[\u0590-\u05FF\uFB1D-\uFB4F]/, ["Hebr"]], [/[\u0600-\u08FF\uFB50-\uFDFF\uFE70-\uFEFE]/, ["Arab"]], [/[\u0E00-\u0E7F]/, ["Thai"]], [/[\u0900-\u0DFF]/, ["Deva", "Beng", "Guru", "Gujr", "Orya", "Taml", "Telu", "Knda", "Mlym", "Sinh"]]];
function themeFace(t, key, sample) {
  if (!t) return void 0;
  const s = key.startsWith("major") ? t.major : key.startsWith("minor") ? t.minor : void 0;
  if (!s) return void 0;
  if (/Ascii$|HAnsi$/.test(key)) return s.latin || void 0;
  const ea = /EastAsia$/.test(key);
  const direct = ea ? s.ea : s.cs;
  if (direct) return direct;
  for (const [re, tags] of ea ? EA_SCRIPTS : CS_SCRIPTS) if (re.test(sample)) for (const tag of tags) {
    const f = s.scripts.get(tag);
    if (f) return f;
  }
  return void 0;
}
var EA_CHARS = /[\u1100-\u11FF\u2E80-\u2FDF\u3000-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]|[\u{20000}-\u{3134F}]/u;
var CS_CHARS = /[\u0590-\u109F\u1780-\u17FF\uFB1D-\uFDFF\uFE70-\uFEFE]/;
var OUTSIDE_LATIN = /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20CF]/;
function scriptsOf(text) {
  if (!OUTSIDE_LATIN.test(text)) return { latin: true, ea: false, cs: false };
  let ea = false;
  let cs = false;
  let latin = false;
  for (const ch of text) {
    if (EA_CHARS.test(ch)) ea = true;
    else if (CS_CHARS.test(ch)) cs = true;
    else if (/[\p{L}\p{N}]/u.test(ch)) latin = true;
  }
  return { latin: latin || !(ea || cs), ea, cs };
}
function fontNamesOfDocx(bytes) {
  const names = /* @__PURE__ */ new Set();
  try {
    const e = readZipSafe(bytes);
    const text = (n) => {
      const b = e.get(n);
      return b && b.length <= MAX_SCAN ? bytesToText(b) : "";
    };
    const parser = makeParser({ preserveOrder: true });
    const body = text("word/document.xml");
    if (!body) return [];
    const styles = /* @__PURE__ */ new Map();
    let defaults = {};
    let defaultPara;
    const stylesXml = text("word/styles.xml");
    if (stylesXml) {
      for (const r of parseXml(stylesXml, parser)) if (keyOf(r) === "styles") for (const s of kidsOf(r)) {
        const k = keyOf(s);
        if (k === "docDefaults") defaults = fontsOf(child(child(s, "rPrDefault"), "rPr")) ?? {};
        else if (k === "style") {
          const id = attr(s, "styleId");
          if (!id) continue;
          const type = attr(s, "type");
          const f = fontsOf(child(s, "rPr"));
          const basedOn = attr(child(s, "basedOn"), "val");
          styles.set(id, { ...type ? { type } : {}, ...basedOn ? { basedOn } : {}, ...f ? { fonts: f } : {} });
          if (type === "paragraph" && /^(?:1|true)$/i.test(attr(s, "default") ?? "")) defaultPara = id;
        }
      }
    }
    const chain = /* @__PURE__ */ new Map();
    const styleFonts = (id) => {
      if (!id) return {};
      const got = chain.get(id);
      if (got) return got;
      const list = [];
      const seen = /* @__PURE__ */ new Set();
      for (let cur = id; cur && !seen.has(cur); cur = styles.get(cur)?.basedOn) {
        seen.add(cur);
        const f = styles.get(cur)?.fonts;
        if (f) list.unshift(f);
      }
      const out = list.reduce(overlay, {});
      chain.set(id, out);
      return out;
    };
    const themeXml = text("word/theme/theme1.xml");
    const theme = themeXml ? readTheme(themeXml) : void 0;
    const add = (v, sample) => {
      if (!v) return;
      const n = v.name ?? (v.theme ? themeFace(theme, v.theme, sample) : void 0);
      if (n) names.add(n);
    };
    const base = /* @__PURE__ */ new Map();
    const baseOf = (tbl, para) => {
      const k = `${tbl ?? ""}\0${para ?? ""}`;
      let b = base.get(k);
      if (!b) {
        b = overlay(overlay(defaults, styleFonts(tbl)), styleFonts(para ?? defaultPara));
        base.set(k, b);
      }
      return b;
    };
    const run = (r, tbl, para) => {
      let t = "";
      for (const c of kidsOf(r)) if (keyOf(c) === "t") {
        for (const x of kidsOf(c)) if (typeof x["#text"] === "string") t += x["#text"];
      }
      if (!t) return;
      t = decodeEntities(t);
      const rPr = child(r, "rPr");
      const f = overlay(overlay(baseOf(tbl, para), styleFonts(attr(child(rPr, "rStyle"), "val"))), fontsOf(rPr));
      const sc = scriptsOf(t);
      if (sc.latin) {
        add(f.ascii, t);
        add(f.hAnsi, t);
      }
      if (sc.ea) add(f.eastAsia, t);
      if (sc.cs) add(f.cs, t);
    };
    const SKIP = /* @__PURE__ */ new Set(["pPr", "rPr", "sectPr", "tblPr", "trPr", "tcPr", "tblGrid"]);
    const walk = (nodes, tbl, para) => {
      for (const n of nodes) {
        const k = keyOf(n);
        if (!k || k === "#text" || SKIP.has(k)) continue;
        const ks = kidsOf(n);
        if (k === "p") walk(ks, tbl, attr(child(child(n, "pPr"), "pStyle"), "val"));
        else if (k === "tbl") walk(ks, attr(child(child(n, "tblPr"), "tblStyle"), "val"), para);
        else if (k === "r") {
          run(n, tbl, para);
          walk(ks, tbl, para);
        } else walk(ks, tbl, para);
      }
    };
    for (const r of parseXml(body, parser)) if (keyOf(r) === "document") {
      for (const b of kidsOf(r)) if (keyOf(b) === "body") walk(kidsOf(b), void 0, void 0);
    }
  } catch {
    return [];
  }
  return [...names].filter((n) => n && !IGNORED.test(n) && n.length <= 80).sort().slice(0, MAX_NAMES);
}
var cache = /* @__PURE__ */ new Map();
var fcMatchPath = (env) => onPath("fc-match", env);
function resolveFont(name, env) {
  const bin = fcMatchPath(env);
  if (!bin) return { available: false, families: [] };
  const k = `${bin}|${env["FONTCONFIG_FILE"] ?? ""}|${env["FONTCONFIG_PATH"] ?? ""}|${name}`;
  const got = cache.get(k);
  if (got) return got;
  let r;
  try {
    const out = execFileSync(bin, ["-f", "%{family}\\n", name], { env, encoding: "utf8", timeout: 5e3, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    r = { available: true, families: out.split(/\r?\n/)[0].split(",").map((x) => x.trim()).filter(Boolean) };
  } catch {
    r = { available: false, families: [] };
  }
  cache.set(k, r);
  return r;
}
function isResolved(name, families) {
  const have = new Set(families.map(normFont));
  if (have.has(normFont(name))) return true;
  return (METRIC_COMPATIBLE[normFont(name)] ?? []).some((f) => have.has(normFont(f)));
}
function fontReport(perDocument, env) {
  const counts = /* @__PURE__ */ new Map();
  for (const l of perDocument) for (const n of new Set(l)) counts.set(n, (counts.get(n) ?? 0) + 1);
  if (!counts.size) return void 0;
  if (!fcMatchPath(env)) return { state: "unavailable", checked: counts.size, unresolved: [], reason: "fc-match not found" };
  const unresolved = [];
  for (const [name, documents] of counts) {
    const r = resolveFont(name, env);
    if (!r.available) return { state: "unavailable", checked: counts.size, unresolved: [], reason: "fc-match could not be run" };
    if (!isResolved(name, r.families)) unresolved.push({ name, documents, ...r.families[0] ? { resolvedTo: r.families[0] } : {} });
  }
  unresolved.sort((a, b) => b.documents - a.documents || (a.name < b.name ? -1 : 1));
  if (!unresolved.length) return { state: "ok", checked: counts.size, unresolved };
  const equivalent = (n) => METRIC_COMPATIBLE[normFont(n)]?.[0];
  const have = (face) => resolveFont(face, env).families.some((f) => normFont(f) === normFont(face));
  const withFace = unresolved.flatMap((u) => {
    const e = equivalent(u.name);
    return e ? [{ ...u, equivalent: e }] : [];
  });
  const needsAlias = withFace.filter((u) => have(u.equivalent));
  const installable = withFace.filter((u) => !have(u.equivalent));
  const noFreeEquivalent = unresolved.filter((u) => !equivalent(u.name) && NO_FREE_EQUIVALENT.includes(normFont(u.name)));
  const notKnown = unresolved.filter((u) => !equivalent(u.name) && !NO_FREE_EQUIVALENT.includes(normFont(u.name)));
  return { state: "unresolved", checked: counts.size, unresolved, installable, ...needsAlias.length ? { needsAlias } : {}, noFreeEquivalent, notKnown };
}
var fontList = (a) => a.slice(0, 8).map((u) => `${u.name} x${u.documents}`).join(", ") + (a.length > 8 ? `, and ${a.length - 8} more` : "");
function formatFontReportLines(r, o = {}) {
  if (!r) return [];
  if (r.state === "unavailable") return [`pdf copies: font check not possible (${r.reason ?? "fc-match not found"})`];
  if (r.state === "ok") return o.quiet ? [] : [`pdf copies: fonts: all ${r.checked} named font${r.checked === 1 ? "" : "s"} have a metric-compatible face here`];
  const grouped = r.installable !== void 0 || r.noFreeEquivalent !== void 0 || r.notKnown !== void 0;
  const out = [];
  const alias = r.needsAlias ?? [];
  const inst = grouped ? r.installable ?? [] : r.unresolved;
  const nofree = r.noFreeEquivalent ?? [];
  const unknown = r.notKnown ?? [];
  if (inst.length) {
    const n = inst.length;
    const faces = [...new Set(inst.flatMap((u) => u.equivalent ? [`${u.equivalent} for ${u.name}`] : []))].slice(0, 6);
    out.push(`pdf copies: fonts: ${n} named font${n === 1 ? "" : "s"} ${n === 1 ? "has" : "have"} no metric-compatible face here (${fontList(inst)}): page numbers may differ from Word${faces.length ? `; install ${faces.join(", ")}` : ""}`);
  }
  if (alias.length) {
    const faces = [...new Set(alias.map((u) => u.equivalent))].join(", ");
    out.push(`pdf copies: fonts: ${fontList(alias)}: ${faces} ${new Set(alias.map((u) => u.equivalent)).size === 1 ? "is" : "are"} installed, but fontconfig has no alias from ${alias.length === 1 ? "this name" : "these names"} to ${alias.length === 1 ? "it" : "them"}: add an alias to the fonts.conf (pdfCopy.fontconfig), see the README; installing nothing more helps`);
  }
  if (nofree.length) out.push(`pdf copies: fonts: ${fontList(nofree)}: no free metric-compatible face exists: page numbers for these documents may differ from Word whatever fonts the server has`);
  if (unknown.length) out.push(`pdf copies: fonts: ${fontList(unknown)}: not available here, and whether a free metric-compatible face exists is not known: page numbers may differ from Word`);
  return out;
}
function formatFontReport(r, o = {}) {
  const l = formatFontReportLines(r, o);
  return l.length ? l.join("\n") : void 0;
}
function fontSignature(names, env) {
  if (!names.length || !fcMatchPath(env)) return "";
  const h = createHash3("sha256");
  for (const n of names) {
    const r = resolveFont(n, env);
    h.update(`${n}=${r.families.join(",")};`);
  }
  return h.digest("hex").slice(0, 16);
}
function pdfFontNames(bytes) {
  const s = Buffer.from(bytes).toString("latin1");
  const out = /* @__PURE__ */ new Set();
  for (const m of s.matchAll(/\/BaseFont\s*\/([^\s/[\]<>()]+)/g)) out.add(m[1].replace(/^[A-Z]{6}\+/, ""));
  return [...out];
}
var squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function embeddedStandsFor(asked, embedded) {
  const want = [asked, ...METRIC_COMPATIBLE[normFont(asked)] ?? []].map(squash).filter(Boolean);
  const alias = { arial: ["arialmt"], timesnewroman: ["timesnewromanpsmt", "timesnewromanps"], couriernew: ["couriernewpsmt", "couriernewps"] };
  const all = want.flatMap((w) => [w, ...alias[w] ?? []]);
  return embedded.some((e) => {
    const x = squash(e);
    return all.some((w) => x.startsWith(w));
  });
}

// src/pdfCopyRead.ts
var COPY_MAX_PAGES = 5e3;
async function readPdfPages(bytes, o = {}) {
  const { pdfExtractor } = await import("./pdf-U7OUSOOK.js");
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Math.max(1, o.timeoutSec ?? 300) * 1e3);
  timer.unref?.();
  try {
    const doc = await pdfExtractor.extract({ file: "copy.pdf", size: bytes.length, sha256: await sha256Hex(bytes), bytes, config: { ...DEFAULT_EXTRACT_CONFIG, maxPages: o.maxPages ?? COPY_MAX_PAGES, timeoutSec: o.timeoutSec ?? 300, keepRepeatedLines: true }, signal: ac.signal, tools: {}, log: () => void 0 });
    const total = doc.meta.pages ?? doc.pageStatus?.length ?? 0;
    const parts = Array.from({ length: Math.max(total, doc.pageStatus?.length ?? 0) }, () => []);
    for (const b of doc.blocks) {
      if (b.kind !== "para" && b.kind !== "heading" || b.anchor.page === void 0) continue;
      const p = b.anchor.page - 1;
      if (p >= 0) (parts[p] ??= []).push(b.text);
    }
    return { pages: parts.map((x) => x.join("\n")), total, truncated: doc.truncated !== void 0 };
  } finally {
    clearTimeout(timer);
  }
}
function tinyPdf() {
  const stream = "BT /F1 12 Tf 72 700 Td (probe page with a few words on it) Tj ET";
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [4 0 R] /Count 1 >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>", `<< /Length ${stream.length} >>
stream
${stream}
endstream`];
  let out = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj
${o}
endobj
`;
  });
  const xref = out.length;
  out += `xref
0 ${objs.length + 1}
0000000000 65535 f 
` + offs.map((x) => String(x).padStart(10, "0") + " 00000 n \n").join("") + `trailer
<< /Size ${objs.length + 1} /Root 1 0 R >>
startxref
${xref}
%%EOF
`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
var probe;
function canReadPdf() {
  probe ??= readPdfPages(tinyPdf(), { timeoutSec: 20 }).then((r) => r.pages.some((p) => /probe page/.test(p)) ? { ok: true } : { ok: false, reason: "the PDF reader returned no text for a test page" }, (e) => ({ ok: false, reason: String(e?.message ?? e).slice(0, 160) }));
  return probe;
}

// src/pdfPageMap.ts
function normalizeForMatch(s) {
  return s.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[\u2018\u2019\u201A\u201B\u2032\u00B4`]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u2022\u2023\u25E6\u2043\u2219\u25AA\u25AB\u25CF\u25CB\u25A0\u25A1\u25B6\u25BA\u27A2\u2192\uF0B7\uF0A7\uF076\uF0D8\uF0FC]/g, " ").toLowerCase();
}
var joinHyphenation = (s) => s.replace(new RegExp("(\\p{L})-\\s+(\\p{Ll})", "gu"), "$1$2");
var WORD = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu;
var tokenize = (s) => normalizeForMatch(s).match(WORD) ?? [];
var MAX_EDGE = 60;
function stripRepeatedEdges(pages) {
  const n = pages.length;
  if (n < 2) return pages.map((p) => [...p]);
  const out = pages.map((p) => [...p]);
  const keyOf4 = (t, page) => t.map((x) => /^\d+$/.test(x) && (Number(x) === page || Number(x) === page - 1 || Number(x) === n) ? "#" : x).join(" ");
  const edge = (p, i, side, k) => keyOf4(side === "head" ? p.slice(0, k) : p.slice(p.length - k), i + 1);
  const best = (side, k) => {
    const counts = /* @__PURE__ */ new Map();
    out.forEach((p, i) => {
      if (p.length < k + 5) return;
      const key = edge(p, i, side, k);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    let top;
    for (const [key, count] of counts) if (!top || count > top.count) top = { key, count };
    return top;
  };
  for (const side of ["head", "tail"]) {
    let k = 0;
    let base = 0;
    let chosen;
    for (let j = 1; j <= MAX_EDGE; j++) {
      const t = best(side, j);
      if (!t || t.count <= n / 2) continue;
      if (chosen === void 0) {
        if (j >= 2 || t.key.includes("#")) {
          chosen = t.key;
          k = j;
          base = t.count;
        }
        continue;
      }
      if (t.count >= 0.9 * base && (side === "head" ? t.key.startsWith(chosen + " ") : t.key.endsWith(" " + chosen))) {
        chosen = t.key;
        k = j;
      } else break;
    }
    if (chosen === void 0 || chosen.split(" ").filter((w) => w === "#").length > 2) continue;
    out.forEach((p, i) => {
      if (p.length < k + 5) return;
      if (edge(p, i, side, k) === chosen) {
        if (side === "head") p.splice(0, k);
        else p.splice(p.length - k, k);
      }
    });
  }
  return out;
}
function uniqueAnchors(W, T, i0, i1, j0, j1, s) {
  if (i1 - i0 < s || j1 - j0 < s) return [];
  const seen = /* @__PURE__ */ new Map();
  const key = (A, p) => {
    let k = A[p];
    for (let t = 1; t < s; t++) k += "" + A[p + t];
    return k;
  };
  for (let i = i0; i + s <= i1; i++) {
    const k = key(W, i);
    const e = seen.get(k);
    if (e) e.ic++;
    else seen.set(k, { ic: 1, i, jc: 0, j: -1 });
  }
  for (let j = j0; j + s <= j1; j++) {
    const e = seen.get(key(T, j));
    if (e) {
      e.jc++;
      e.j = j;
    }
  }
  const out = [];
  for (const e of seen.values()) if (e.ic === 1 && e.jc === 1) out.push({ i: e.i, j: e.j, len: s });
  return out.sort((a, b) => a.i - b.i);
}
function chainOf(anchors) {
  const tails = [];
  const parent = new Array(anchors.length).fill(-1);
  for (let x = 0; x < anchors.length; x++) {
    let lo = 0, hi = tails.length;
    const j = anchors[x].j;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (anchors[tails[mid]].j < j) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) parent[x] = tails[lo - 1];
    tails[lo] = x;
  }
  const out = [];
  for (let x = tails.length ? tails[tails.length - 1] : -1; x >= 0; x = parent[x]) out.push(anchors[x]);
  return out.reverse();
}
function greedy(W, T, i0, i1, j0, j1, mw) {
  const LOOK = 40;
  let j = j0;
  for (let i = i0; i < i1; i++) {
    const end = Math.min(j1, j + LOOK);
    for (let q = j; q < end; q++) {
      if (T[q] !== W[i]) continue;
      if (i + 1 < i1 && q + 1 < j1 && T[q + 1] !== W[i + 1]) continue;
      mw[i] = q;
      j = q + 1;
      break;
    }
  }
}
function alignWords(W, T) {
  const mw = new Int32Array(W.length).fill(-1);
  const stack = [[0, W.length, 0, T.length]];
  let guard = 0;
  while (stack.length && guard++ < 2e6) {
    let [i0, i1, j0, j1] = stack.pop();
    while (i0 < i1 && j0 < j1 && W[i0] === T[j0]) {
      mw[i0] = j0;
      i0++;
      j0++;
    }
    while (i0 < i1 && j0 < j1 && W[i1 - 1] === T[j1 - 1]) {
      mw[i1 - 1] = j1 - 1;
      i1--;
      j1--;
    }
    if (i0 >= i1 || j0 >= j1) continue;
    const n = Math.min(i1 - i0, j1 - j0);
    const sizes = n >= 400 ? [4, 3, 2] : n >= 60 ? [3, 2] : n >= 12 ? [2, 1] : [1];
    let chain = [];
    for (const s of sizes) {
      chain = chainOf(uniqueAnchors(W, T, i0, i1, j0, j1, s));
      if (chain.length) break;
    }
    if (!chain.length) {
      greedy(W, T, i0, i1, j0, j1, mw);
      continue;
    }
    let pi = i0, pj = j0;
    for (const a of chain) {
      if (a.i < pi || a.j < pj) {
        if (!(a.i - a.j === pi - pj && a.i + a.len > pi)) continue;
      }
      if (a.i > pi && a.j > pj) stack.push([pi, a.i, pj, a.j]);
      for (let t = 0; t < a.len; t++) mw[a.i + t] = a.j + t;
      pi = Math.max(pi, a.i + a.len);
      pj = Math.max(pj, a.j + a.len);
    }
    if (pi < i1 && pj < j1) stack.push([pi, i1, pj, j1]);
  }
  return mw;
}
var HF_LINE = /^\s*>\s*(?:header|footer):/i;
var BOX_LINE = /^\s*>\s*text box:/i;
var isRule = (cells) => cells.length > 0 && cells.every((c) => /^\s*:?-{2,}:?\s*$/.test(c));
var cellsOf = (line) => {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split(/(?<!\\)\|/).map((c) => c.trim());
};
function prepare(text, at) {
  const lines = text.split(/\r?\n/);
  const noHf = lines.filter((l) => !HF_LINE.test(l));
  const hadNote = noHf.length !== lines.length;
  if (hadNote && noHf.every((l) => !l.trim())) return { tokens: [], header: true };
  const noBox = noHf.filter((l) => !BOX_LINE.test(l));
  const body = noBox.some((l) => l.trim()) ? noBox : noHf.map((l) => l.replace(BOX_LINE, "> "));
  const tokens = [];
  const units = [];
  let table = false;
  let hasTable = false;
  let headKey;
  let firstRowOfTable = false;
  let rowNo = 0;
  let prevCols = /* @__PURE__ */ new Map();
  for (const line of body) {
    if (/^\s*\|/.test(line)) {
      const cells = cellsOf(line);
      if (isRule(cells)) continue;
      if (!table) {
        table = true;
        firstRowOfTable = true;
      }
      hasTable = true;
      const spanRow = cells.length >= 3 && cells.filter((c) => tokenize(c).length > 0).length === 1;
      const rowTokens = [];
      const row = rowNo;
      const mine = /* @__PURE__ */ new Map();
      cells.forEach((c, col) => {
        const t = tokenize(c);
        if (!t.length) {
          const up = prevCols.get(col);
          if (up) up.merged = true;
          return;
        }
        const wa = at + tokens.length;
        tokens.push(...t);
        rowTokens.push(...t);
        const u = { row, tokens: t, wa, wb: at + tokens.length, ...firstRowOfTable ? { headerRow: true } : {}, ...spanRow ? { span: true } : {} };
        units.push(u);
        mine.set(col, u);
      });
      prevCols = mine;
      if (firstRowOfTable && headKey === void 0) headKey = rowTokens.join(" ");
      firstRowOfTable = false;
      rowNo++;
    } else {
      table = false;
      prevCols = /* @__PURE__ */ new Map();
      const t = tokenize(line);
      if (!t.length) continue;
      const wa = at + tokens.length;
      tokens.push(...t);
      units.push({ row: rowNo++, tokens: t, wa, wb: at + tokens.length });
    }
  }
  return { tokens, header: false, ...hasTable ? { units, ...headKey !== void 0 ? { headKey } : {} } : {} };
}
function find(T, seq, from, to, last) {
  const n = seq.length;
  if (!n) return -1;
  const end = Math.min(to, T.length) - n;
  const at = (i) => {
    for (let k = 0; k < n; k++) if (T[i + k] !== seq[k]) return false;
    return true;
  };
  if (last) {
    for (let i = end; i >= from; i--) if (at(i)) return i;
  } else {
    for (let i = Math.max(0, from); i <= end; i++) if (at(i)) return i;
  }
  return -1;
}
function mapPassagesToPages(pages, passages, opts = {}) {
  const minCoverage = opts.minCoverage ?? 0.5;
  const pageTokens = stripRepeatedEdges(pages.map((p) => tokenize(joinHyphenation(p))));
  const T = [];
  const pageOfT = [];
  pageTokens.forEach((p, i) => {
    for (const t of p) {
      T.push(t);
      pageOfT.push(i + 1);
    }
  });
  const W = [];
  const spans = [];
  const preps = [];
  for (const p of passages) {
    const a = W.length;
    const pr = prepare(p, a);
    preps.push(pr);
    for (const t of pr.tokens) W.push(t);
    spans.push([a, W.length]);
  }
  const mw = W.length && T.length ? alignWords(W, T) : new Int32Array(W.length).fill(-1);
  const before = new Int32Array(W.length + 1).fill(-1);
  for (let i = 0; i < W.length; i++) before[i + 1] = mw[i] >= 0 ? mw[i] : before[i];
  const after = new Int32Array(W.length + 1).fill(T.length);
  for (let i = W.length - 1; i >= 0; i--) after[i] = mw[i] >= 0 ? mw[i] : after[i + 1];
  let cursor = 0;
  let prevHead;
  const res = spans.map(([a, b], k) => {
    const pr = preps[k];
    if (pr.header) {
      prevHead = void 0;
      return pages.length ? { page: 1, approx: false, located: true, coverage: 1, kind: "header" } : { approx: true, located: false, coverage: 0 };
    }
    if (pr.units) {
      const t = tablePassage(pr, pageOfT, T, mw, Math.max(before[a] + 1, cursor), after[b], prevHead);
      prevHead = pr.headKey;
      if (t.end >= 0) cursor = t.end + 1;
      if (t.page !== void 0) return { page: t.page, ...t.pageEnd !== void 0 && t.pageEnd > t.page ? { pageEnd: t.pageEnd } : {}, approx: t.approx, located: true, coverage: t.coverage };
    } else prevHead = void 0;
    const total = b - a;
    const hit = [];
    for (let i = a; i < b; i++) if (mw[i] >= 0) hit.push(i);
    if (!hit.length) return { approx: true, located: false, coverage: 0 };
    const far = (x, y) => mw[y] - mw[x] > Math.max(40, 4 * (y - x));
    let lo = 0, hi = hit.length - 1;
    while (hi - lo >= 1 && far(hit[lo], hit[lo + 1])) lo++;
    while (hi - lo >= 1 && far(hit[hi - 1], hit[hi])) hi--;
    const first = hit[lo], last = hit[hi];
    const page = pageOfT[mw[first]];
    const end = pageOfT[mw[last]];
    const coverage = (hi - lo + 1) / Math.max(1, total);
    const slack = Math.max(6, Math.ceil(0.25 * total));
    const weak = coverage < minCoverage || first - a > slack || b - 1 - last > slack || pr.units !== void 0;
    cursor = Math.max(cursor, mw[last] + 1);
    return { page, ...end > page ? { pageEnd: end } : {}, approx: weak, located: true, coverage: Math.round(coverage * 1e3) / 1e3 };
  });
  const N = pages.length;
  const body = (r) => r.kind !== "header";
  if (N === 1) res.forEach((r, k) => {
    if (body(r)) res[k] = { page: 1, approx: false, located: true, coverage: r.coverage };
  });
  else if (N > 1) {
    const conf = res.map((r) => r.located && !r.approx && body(r));
    const before2 = [];
    const after2 = [];
    let cur = 1;
    res.forEach((r, k) => {
      before2[k] = cur;
      if (conf[k]) cur = r.pageEnd ?? r.page;
    });
    cur = N;
    for (let k = res.length - 1; k >= 0; k--) {
      after2[k] = cur;
      if (conf[k]) cur = res[k].page;
    }
    res.forEach((r, k) => {
      if (conf[k] || !body(r)) return;
      const L = before2[k];
      const U = Math.max(L, after2[k]);
      if (L === U) res[k] = { page: L, approx: false, located: true, coverage: r.coverage };
      else if (!r.located || r.page === void 0) res[k] = { page: L, pageEnd: U, approx: true, located: false, coverage: 0 };
      else {
        const page = Math.min(U, Math.max(L, r.page));
        const end = Math.min(U, Math.max(page, r.pageEnd ?? page));
        res[k] = { page, ...end > page ? { pageEnd: end } : {}, approx: true, located: true, coverage: r.coverage };
      }
    });
  }
  const mapped = res.filter((r) => r.located && !r.approx).length;
  const approx = res.filter((r) => r.page !== void 0 && r.approx).length;
  const none = res.filter((r) => r.page === void 0).length;
  return { passages: res, mapped, approx, none, pages: pages.length };
}
var distinctive = (t) => t.filter((x) => /[a-z]/.test(x) && x.length >= 2).length >= 3 || t.some((x) => x.length >= 8);
function tablePassage(pr, pageOfT, T, mw, from, to0, prevHead) {
  const to = to0 > from ? to0 : T.length;
  let units = pr.units;
  if (pr.headKey !== void 0 && pr.headKey === prevHead) units = units.filter((u) => !u.headerRow);
  const base = tableByCells(units, pageOfT, T, mw, from, to);
  if (!base.approx) return base;
  const size = units.reduce((n, u) => n + (u.span ? 0 : u.tokens.length), 0);
  if (to - from < 0.5 * size || to - from > 2.5 * size + 40) return base;
  const w = tableByWindow(units, pageOfT, T, from, to);
  if (!w) return base;
  for (const u of units) if (!u.span) for (let i = u.wa; i < u.wb; i++) {
    const m = mw[i];
    if (m >= 0 && (pageOfT[m] < w.page || pageOfT[m] > w.pageEnd)) return base;
  }
  return { page: w.page, ...w.pageEnd > w.page ? { pageEnd: w.pageEnd } : {}, approx: false, coverage: base.coverage, end: w.end };
}
function tableByWindow(units, pageOfT, T, from, to) {
  const all = (seq) => {
    const out = [];
    for (let i = from; ; ) {
      const x = find(T, seq, i, to, false);
      if (x < 0) break;
      out.push(x);
      i = x + seq.length;
    }
    return out;
  };
  const eligible = (t) => t.length >= 2 && t.some((x) => /[a-z]/.test(x) && x.length >= 2);
  const cellPage = (u, last) => {
    const t = u.tokens;
    const seqs = [last ? t.slice(Math.max(0, t.length - 8)) : t.slice(0, 8), ...t.length > 3 ? [last ? t.slice(t.length - 3) : t.slice(0, 3)] : []];
    for (const seq of seqs) {
      const at = all(seq);
      if (!at.length) continue;
      const pos = at.map((i) => last ? i + seq.length - 1 : i);
      const ps = [...new Set(pos.map((i) => pageOfT[i]))];
      return ps.length === 1 ? { page: ps[0], pos: last ? Math.max(...pos) : Math.min(...pos) } : null;
    }
    return null;
  };
  const rowOf = (row, last) => {
    const hits = units.filter((u) => u.row === row && !u.span && !u.merged && eligible(u.tokens)).map((u) => cellPage(u, last)).filter((x) => x !== null);
    if (!hits.length) return null;
    if (new Set(hits.map((h) => h.page)).size > 1) return "conflict";
    return { page: hits[0].page, pos: last ? Math.max(...hits.map((h) => h.pos)) : Math.min(...hits.map((h) => h.pos)) };
  };
  const rows = [...new Set(units.map((u) => u.row))].filter((r) => units.some((u) => u.row === r && !u.span));
  const side = (order, last) => {
    for (let i = 0; i < order.length; i++) {
      const r = rowOf(order[i], last);
      if (r === "conflict") return null;
      if (r === null) {
        if (units.some((u) => u.row === order[i] && u.headerRow) && !units.some((u) => u.row === order[i] && u.merged && eligible(u.tokens))) continue;
        return null;
      }
      for (let k = i + 1, seen = 0; k < order.length && seen < 3; k++) {
        const nx = rowOf(order[k], last);
        if (nx === null) continue;
        if (nx === "conflict") return null;
        seen++;
        if (last ? nx.page > r.page : nx.page < r.page) return null;
        break;
      }
      return r;
    }
    return null;
  };
  if (!rows.length) return null;
  const a = side(rows, false);
  if (!a) return null;
  const b = side([...rows].reverse(), true);
  if (!b || b.page < a.page) return null;
  return { page: a.page, pageEnd: b.page, end: Math.max(a.pos, b.pos) };
}
function tableByCells(units0, pageOfT, T, mw, from, to) {
  const units = units0;
  const head = (t) => {
    const c = [t.slice(0, Math.min(t.length, 8))];
    if (t.length > 3) c.push(t.slice(0, 3));
    return c;
  };
  const tail = (t) => {
    const c = [t.slice(Math.max(0, t.length - 8))];
    if (t.length > 3) c.push(t.slice(t.length - 3));
    return c;
  };
  const all = (seq, lo, hi) => {
    const out = [];
    for (let i = lo; ; ) {
      const x = find(T, seq, i, hi, false);
      if (x < 0) break;
      out.push(x);
      i = x + seq.length;
    }
    return out;
  };
  const pagesIn = (pos) => [...new Set(pos.map((i) => pageOfT[i]))].sort((x, y) => x - y);
  const cache2 = /* @__PURE__ */ new Map();
  const look = (u, last) => {
    const key = `${u.wa}:${last ? 1 : 0}`;
    if (cache2.has(key)) return cache2.get(key);
    const long = u.tokens.reduce((m, x) => x.length > m.length ? x : m, "");
    const t = u.tokens;
    const strong = last ? tail(t) : head(t);
    const short = t.length > 2 ? [last ? t.slice(t.length - 2) : t.slice(0, 2)] : [];
    let out = null;
    const probes = [...strong.map((q) => [q, false]), ...short.map((q) => [q, true]), ...long.length >= 8 ? [[[long], true]] : []];
    for (const [seq, weak] of probes) {
      let at = all(seq, from, to);
      if (!at.length) at = all(seq, 0, T.length);
      if (!at.length) continue;
      const agree = (i) => {
        let k = 0;
        if (last) {
          const e = i + seq.length - 1;
          while (k < t.length && e - k >= 0 && T[e - k] === t[t.length - 1 - k]) k++;
        } else while (k < t.length && T[i + k] === t[k]) k++;
        return k;
      };
      if (at.length > 1) {
        const sc = at.map(agree);
        const best = Math.max(...sc);
        if (best > seq.length) at = at.filter((_, x) => sc[x] === best);
      }
      const pos = at.map((i) => last ? i + seq.length - 1 : i);
      const pages = pagesIn(pos);
      if (weak && pages.length > 1) continue;
      const text = t.join(" ");
      const identifier = /\d/.test(text) && /[a-z]/.test(text);
      const placing = distinctive(t) || identifier && pagesIn(all(seq, 0, T.length)).length === 1;
      out = { pages, pos, placing, ambiguous: pages.length > 1 };
      break;
    }
    cache2.set(key, out);
    return out;
  };
  const rowOf = (row, last) => {
    const mine = units.filter((x) => x.row === row);
    const ps = [];
    const pos = [];
    let ambiguous = false;
    for (const u of mine) {
      const f = look(u, last);
      if (!f || u.merged || u.span) continue;
      if (!f.placing) continue;
      if (f.ambiguous) ambiguous = true;
      ps.push(...f.pages);
      pos.push(...f.pos);
    }
    if (ps.length) return { pages: ps, pos, ambiguous };
    return mine.some((x) => !x.span && distinctive(x.tokens)) ? "none" : "weak";
  };
  const rows = [...new Set(units.map((u) => u.row))];
  let approx = false;
  const side = (order, last) => {
    let skipped = false;
    let blank = 0;
    const fm = last ? Math.max : Math.min;
    for (let i = 0; i < order.length; i++) {
      const r = rowOf(order[i], last);
      if (r === "none") {
        skipped = true;
        continue;
      }
      if (r === "weak") {
        blank++;
        continue;
      }
      let page = fm(...r.pages);
      let flag = skipped || blank > 2 || r.ambiguous || new Set(r.pages).size > 1;
      for (let k = i + 1, seen = 0; k < order.length && seen < 3; k++) {
        const nx = rowOf(order[k], last);
        if (typeof nx === "string") continue;
        seen++;
        const np = fm(...nx.pages);
        if (last ? np > page : np < page) {
          page = np;
          flag = true;
        }
        break;
      }
      if (flag) approx = true;
      return { page, pos: fm(...r.pos) };
    }
    return null;
  };
  const sp = side(rows, false);
  if (!sp) return { approx: true, coverage: 0, end: -1 };
  const ep = side([...rows].reverse(), true);
  const p1 = sp.page;
  let p2 = ep ? ep.page : sp.page;
  if (!ep) approx = true;
  if (p2 < p1) {
    p2 = p1;
    approx = true;
  }
  return { page: p1, pageEnd: p2, approx, coverage: Math.round(units.filter((u) => mw[u.wa] >= 0 || mw[u.wb - 1] >= 0).length / Math.max(1, units.length) * 1e3) / 1e3, end: Math.max(sp.pos, ep ? ep.pos : sp.pos) };
}

// src/pdfCopyPhase.ts
import { createHash as createHash4 } from "node:crypto";
import fs4 from "node:fs";
import path4 from "node:path";
var sha2 = (s) => createHash4("sha256").update(s).digest("hex").slice(0, 32);
var unlinkQuiet2 = (f) => {
  try {
    fs4.unlinkSync(f);
  } catch {
  }
};
var MAX_ATTEMPTS = 3;
var settled = (e) => e.status === "failed" && (e.permanent === true || (e.attempts ?? 1) >= MAX_ATTEMPTS);
function wordFileProblem(bytes) {
  if (bytes.length < 4 || bytes[0] !== 80 || bytes[1] !== 75) return "not a Word document: the file is not a zip package (a password-protected or legacy file saved under a .docx name?)";
  try {
    const e = readZipSafe(bytes);
    if (!e.has("word/document.xml")) return "not a Word document: the package has no word/document.xml";
  } catch (e) {
    return `corrupt Word file: the zip package cannot be read (${String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 80)})`;
  }
  return void 0;
}
var stampOf = (e, pages) => sha2(`${e.key}|${pages}|${PDF_COPY_MAP_VERSION}`);
var keyOf2 = (fileSha, version, fonts) => sha2(`${fileSha}\0libreoffice\0${version ?? ""}\0${PDF_COPY_FORMAT_VERSION}\0${fonts}`);
function plainChunks(f, fe) {
  if (!fe.pdfStamp) return fe.chunks;
  if (fe.mirror) {
    try {
      return chunkText(fe.mirror, fs4.readFileSync(fe.mirror, "utf8"), ".md", void 0, { src: f });
    } catch {
    }
  }
  return fe.chunks.map((c) => {
    if (!c.loc) return c;
    const { pageSource: _s, pageApprox: _a, kind: _k, ...loc } = c.loc;
    void _s;
    void _a;
    void _k;
    return { ...c, loc };
  });
}
function stampChunks(base, r, mode) {
  return base.map((c, i) => {
    const p = r.passages[i];
    if (!c.loc || !p || p.page === void 0) return c;
    if (mode === "fallback" && c.loc.page !== void 0) return { ...c, loc: { ...c.loc, pageSource: "word" } };
    const { page: _p, pageEnd: _e, pageSource: _s, pageApprox: _a, kind: _k, ...rest } = c.loc;
    void _p;
    void _e;
    void _s;
    void _a;
    void _k;
    return { ...c, loc: { ...rest, page: p.page, ...p.pageEnd !== void 0 ? { pageEnd: p.pageEnd } : {}, pageSource: "pdf-copy", ...p.approx ? { pageApprox: true } : {}, ...p.kind ? { kind: p.kind } : {} } };
  });
}
function dropPdfCopies(corpus, store) {
  const dir = pdfCopyDir(store, corpus.id);
  const jfile = pdfCopyJsonPath(store, corpus.id);
  if (!fs4.existsSync(jfile) && !fs4.existsSync(dir)) return;
  const ifile = indexPath(store, corpus.id);
  const idx = readIndexFile(ifile);
  if (idx) {
    let dirty = false;
    for (const [f, fe] of Object.entries(idx.files)) if (fe.pdfStamp) {
      const { pdfStamp: _s, ...rest } = fe;
      void _s;
      idx.files[f] = { ...rest, chunks: plainChunks(f, fe) };
      dirty = true;
    }
    if (dirty) {
      writeIndexFile(ifile, corpus, idx.files);
      forgetIndex(store, corpus.id);
    }
  }
  unlinkQuiet2(jfile);
  if (path4.dirname(path4.resolve(dir)) === path4.resolve(path4.dirname(indexPath(store, corpus.id)))) {
    try {
      fs4.rmSync(dir, { recursive: true, force: true });
    } catch {
    }
  }
  forgetPdfCopyView(store, corpus.id);
}
var wordFiles = (corpus, store, rc) => {
  const dir = pdfCopyDir(store, corpus.id);
  return listFiles(corpus).filter((f) => rc.extensions.includes(path4.extname(f).toLowerCase()) && !isUnderDir(dir, f));
};
async function pdfCopyCorpus(corpus, cfg, store, o = {}) {
  const t0 = Date.now();
  const env = o.env ?? process.env;
  const rc = resolvePdfCopy(cfg, corpus);
  if (!rc) {
    dropPdfCopies(corpus, store);
    return null;
  }
  const dir = pdfCopyDir(store, corpus.id);
  const jfile = pdfCopyJsonPath(store, corpus.id);
  const ifile = indexPath(store, corpus.id);
  const idx = readIndexFile(ifile);
  const files = wordFiles(corpus, store, rc);
  const prev = readPdfCopyFile(jfile, corpus.id);
  const cenv = converterEnv(env, rc.fontconfig);
  const problems = [...rc.problems, ...rc.fontconfig && !fs4.existsSync(rc.fontconfig) ? [`"fontconfig": ${path4.basename(rc.fontconfig)} was not found (the converter gets FONTCONFIG_FILE all the same)`] : []];
  const found = findSoffice(rc, cenv);
  const version = found.ok ? sofficeVersion(found.path, cenv) : void 0;
  const read = found.ok ? await canReadPdf() : { ok: true };
  const can = found.ok && read.ok;
  const converter = found.ok ? { state: "present", path: found.path, ...version ? { version } : {}, reading: read.ok ? "ok" : "unsupported", ...read.ok ? {} : { readingReason: read.reason ?? "the PDF reader is not available" } } : { state: "absent", reason: found.reason };
  const sum = { corpus: corpus.id, words: files.length, rendered: 0, converted: 0, unchanged: 0, failed: 0, gaveUp: 0, absent: 0, pending: 0, mapped: 0, passages: 0, approx: 0, batches: 0, converter, ...problems.length ? { problems: problems.slice(0, 10) } : {}, ms: 0 };
  if (!idx) {
    sum.ms = Date.now() - t0;
    return { ...sum, pending: files.length };
  }
  const entries = {};
  let indexDirty = false;
  let done = 0;
  const listed = /* @__PURE__ */ new Set();
  const drop = (rel) => {
    const old = prev?.entries[rel];
    if (old?.pdf) removeCopyFile(dir, path4.join(dir, old.pdf));
  };
  const readFonts = (f) => {
    try {
      return fontNamesOfDocx(new Uint8Array(fs4.readFileSync(f)));
    } catch {
      return [];
    }
  };
  const plans = /* @__PURE__ */ new Map();
  const todo = [];
  for (const f of files) {
    const { rel, pdf } = copyNameFor(corpus, f);
    listed.add(rel);
    const fe = idx.files[f];
    const old = prev?.entries[rel];
    let st;
    try {
      st = fs4.lstatSync(f);
    } catch {
      continue;
    }
    const current = !!fe && (fe.status === "ok" || fe.status === "partial") && !!fe.hash && fe.mtimeMs === st.mtimeMs && fe.size === st.size;
    if (!current) {
      if (old) entries[rel] = old;
      continue;
    }
    const fileSha = fe.hash;
    const stored = old && old.sha === fileSha ? old : void 0;
    let bytes;
    const read1 = () => bytes ??= new Uint8Array(fs4.readFileSync(f));
    const oldRule = !!stored && stored.fontsRule !== FONT_RULE_VERSION && can;
    const names = stored && !oldRule ? stored.fonts ?? (can ? readFonts(f) : []) : can ? readFonts(f) : stored?.fonts ?? [];
    const key = keyOf2(fileSha, version, can ? fontSignature(names, cenv) : "");
    const known = stored && oldRule && stored.key === keyOf2(fileSha, version, fontSignature(stored.fonts ?? [], cenv)) ? { ...stored, key, fonts: names, fontsRule: FONT_RULE_VERSION } : stored;
    const reuse = known && !o.force && (known.status === "ok" ? !!known.pdf && fs4.existsSync(path4.join(dir, known.pdf)) : settled(known) || !can) && (!can || known.key === key) ? known : void 0;
    const tried = known && known.status === "failed" && known.key === key && !o.force ? known.attempts ?? 1 : 0;
    let permanent;
    if (!reuse && can) {
      try {
        permanent = wordFileProblem(read1());
      } catch {
        permanent = void 0;
      }
    }
    plans.set(f, { rel, pdf, fe, fileSha, names, key, tried, ...permanent ? { permanent } : {}, ...reuse ? { reuse } : {} });
    if (!reuse && can && !permanent) todo.push(f);
  }
  const results = /* @__PURE__ */ new Map();
  const ensure = async (f) => {
    if (!results.has(f)) {
      const chunk = todo.slice(todo.indexOf(f), todo.indexOf(f) + BATCH_MAX);
      sum.batches++;
      const rs = await convertMany(found.ok ? found.path : "", chunk, { timeoutSec: rc.timeoutSec, env: cenv });
      chunk.forEach((x, j) => results.set(x, rs[j]));
    }
    return results.get(f);
  };
  for (const f of files) {
    const pl = plans.get(f);
    if (!pl) {
      done++;
      continue;
    }
    const { rel, pdf, fe, fileSha, names, key, tried: tries } = pl;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const copyAbs = pdfCopyPathFor(corpus, store, f);
    let entry;
    let pagesText;
    const t1 = Date.now();
    if (pl.reuse) {
      entry = pl.reuse;
      sum.unchanged++;
      o.onProgress?.({ done: ++done, total: files.length, rel, status: entry.status === "ok" ? "unchanged" : "failed", ms: 0, ...entry.reason ? { reason: entry.reason } : {} });
    } else if (pl.permanent) {
      drop(rel);
      entry = { sha: fileSha, key, status: "failed", reason: pl.permanent, permanent: true, attempts: tries + 1, lastAttempt: now, mapped: 0, passages: fe.chunks.length, fonts: names, fontsRule: FONT_RULE_VERSION };
      o.onProgress?.({ done: ++done, total: files.length, rel, status: "failed", ms: 0, reason: pl.permanent });
    } else if (!can) {
      drop(rel);
      done++;
    } else {
      const r = await ensure(f);
      let reason = r.reason;
      let read2;
      if (r.ok && r.pdf) {
        try {
          read2 = await readPdfPages(r.pdf, { timeoutSec: Math.max(60, rc.timeoutSec) });
        } catch (e) {
          reason = `the converter wrote a PDF that could not be read (${String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 100)})`;
        }
      }
      if (r.ok && r.pdf && read2) {
        writePrivateBytes(copyAbs, r.pdf);
        entry = { sha: fileSha, key, status: "ok", pdf, pages: read2.total, mapped: 0, passages: 0, fonts: names, fontsRule: FONT_RULE_VERSION, ...read2.truncated ? { reason: `only the first ${read2.pages.length} of ${read2.total} pages were read for the page map` } : {} };
        pagesText = read2.pages;
        sum.converted++;
      } else {
        drop(rel);
        entry = { sha: fileSha, key, status: "failed", reason: reason ?? "the conversion failed", attempts: tries + 1, lastAttempt: now, mapped: 0, passages: fe.chunks.length, fonts: names, fontsRule: FONT_RULE_VERSION };
      }
      o.onProgress?.({ done: ++done, total: files.length, rel, status: entry.status === "ok" ? "ok" : "failed", ms: r.ms || Date.now() - t1, ...entry.status === "failed" && entry.reason ? { reason: entry.reason } : {} });
    }
    if (entry && entry.status === "ok") {
      const want = stampOf(entry, rc.pages);
      if (pagesText || fe.pdfStamp !== want) {
        if (!pagesText) {
          try {
            pagesText = (await readPdfPages(new Uint8Array(fs4.readFileSync(path4.join(dir, entry.pdf))), { timeoutSec: Math.max(60, rc.timeoutSec) })).pages;
          } catch (e) {
            entry = { sha: fileSha, key: entry.key, status: "failed", reason: `the stored copy could not be read (${String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 100)}); it is made again by the next run`, attempts: tries + 1, lastAttempt: now, mapped: 0, passages: fe.chunks.length, fonts: names, fontsRule: FONT_RULE_VERSION };
            drop(rel);
          }
        }
        if (entry.status === "ok" && pagesText) {
          const base = plainChunks(f, fe);
          const r = mapPassagesToPages(pagesText, base.map((c) => c.text));
          idx.files[f] = { ...fe, chunks: stampChunks(base, r, rc.pages), pdfStamp: want };
          indexDirty = true;
          const { approx: _o, ...kept } = entry;
          void _o;
          entry = { ...kept, mapped: r.mapped, passages: base.length, ...r.approx ? { approx: r.approx } : {} };
        }
      }
    }
    if (entry && entry.status !== "ok" && fe.pdfStamp) {
      const { pdfStamp: _s, ...rest } = fe;
      void _s;
      idx.files[f] = { ...rest, chunks: plainChunks(f, fe) };
      indexDirty = true;
    }
    if (entry) {
      entries[rel] = entry;
      if (entry.status === "ok") {
        sum.rendered++;
        sum.mapped += entry.mapped;
        sum.passages += entry.passages;
        sum.approx += entry.approx ?? 0;
      } else {
        sum.failed++;
        if (settled(entry)) sum.gaveUp++;
      }
    } else if (fe.pdfStamp) {
      const { pdfStamp: _s, ...rest } = fe;
      void _s;
      idx.files[f] = { ...rest, chunks: plainChunks(f, fe) };
      indexDirty = true;
    }
  }
  for (const [f, fe] of Object.entries(idx.files)) if (fe.pdfStamp && !files.includes(f)) {
    const { pdfStamp: _s, ...rest } = fe;
    void _s;
    idx.files[f] = { ...rest, chunks: plainChunks(f, fe) };
    indexDirty = true;
  }
  for (const [rel, e] of Object.entries(prev?.entries ?? {})) if (!listed.has(rel) && e.pdf) removeCopyFile(dir, path4.join(dir, e.pdf));
  {
    const left = Math.max(0, files.length - sum.rendered - sum.failed);
    if (can) sum.pending = left;
    else sum.absent = left;
  }
  if (found.ok) {
    const fr = fontReport(Object.values(entries).flatMap((e) => e.fonts ? [e.fonts] : []), cenv);
    if (fr) sum.fonts = fr;
  }
  if (indexDirty) {
    writeIndexFile(ifile, corpus, idx.files);
    forgetIndex(store, corpus.id);
  }
  if (Object.keys(entries).length || prev) {
    const sv = found.ok ? version : prev?.sofficeVersion;
    const file = { version: 1, corpus: corpus.id, builtAt: Date.now(), converter: "libreoffice", ...sv ? { sofficeVersion: sv } : {}, pages: rc.pages, entries };
    writePdfCopyFile(jfile, file);
    forgetPdfCopyView(store, corpus.id);
    sweepCopies(dir, new Set(Object.values(entries).flatMap((e) => e.pdf ? [e.pdf] : [])));
  }
  sum.ms = Date.now() - t0;
  return sum;
}
function formatPdfCopySummary(s) {
  const head = `${s.corpus}: pdf copies: ${s.rendered} of ${s.words} Word files rendered (${s.converted} made now, ${s.unchanged} unchanged, ${s.failed} failed${s.gaveUp ? ` (${s.gaveUp} gave up after ${MAX_ATTEMPTS} attempts or cannot be read)` : ""}, ${s.absent} absent converter)`;
  const tail = s.rendered ? `; ${s.mapped} of ${s.passages} passages located${s.approx ? `, ${s.approx} with an approximate page` : ""}` : "";
  const fontLines = formatFontReportLines(s.fonts, { quiet: true });
  const why = s.converter.state === "absent" ? `
  ${s.converter.reason ?? "soffice not found"}: pdf copies are off for this library` : s.converter.reading === "unsupported" ? `
  this runtime cannot read PDF files (${s.converter.readingReason ?? "Node.js 22 or newer is needed"}): nothing was converted` : "";
  return head + tail + (s.pending ? `; ${s.pending} not rendered yet (run nexus-librarian index ${s.corpus} again)` : "") + why + fontLines.map((l) => `
  ${l}`).join("") + (s.problems?.length ? `
${s.problems.map((p) => `  pdfCopy: ${p}`).join("\n")}` : "");
}
function pdfCopyReport(cfg, corpus, store, env = process.env, probe2 = false) {
  const rc = resolvePdfCopy(cfg, corpus);
  if (!rc) return void 0;
  const idx = readIndexFile(indexPath(store, corpus.id));
  const dir = pdfCopyDir(store, corpus.id);
  const words = Object.keys(idx?.files ?? {}).filter((f) => rc.extensions.includes(path4.extname(f).toLowerCase()) && !isUnderDir(dir, f));
  const have = readPdfCopyFile(pdfCopyJsonPath(store, corpus.id), corpus.id);
  let rendered = 0, failed = 0, gaveUp = 0, unreadable = 0;
  for (const f of words) {
    const e = have?.entries[copyNameFor(corpus, f).rel];
    if (!e) continue;
    if (e.status === "failed") {
      failed++;
      if (e.permanent) unreadable++;
      else if ((e.attempts ?? 1) >= MAX_ATTEMPTS) gaveUp++;
    } else if (e.pdf && fs4.existsSync(path4.join(dir, e.pdf))) rendered++;
  }
  const cenv = converterEnv(env, rc.fontconfig);
  const found = findSoffice(rc, cenv);
  const version = found.ok && probe2 ? sofficeVersion(found.path, cenv) : void 0;
  const fonts = probe2 && found.ok ? fontReport(Object.values(have?.entries ?? {}).flatMap((e) => e.fonts ? [e.fonts] : []), cenv) : void 0;
  const converter = found.ok ? { state: "present", path: found.path, ...version ? { version } : {} } : { state: "absent", reason: found.reason };
  const left = Math.max(0, words.length - rendered - failed);
  return { converter, words: words.length, rendered, failed, gaveUp, unreadable, absent: found.ok ? 0 : left, pending: found.ok ? left : 0, pages: rc.pages, ...rc.fontconfig ? { fontconfig: rc.fontconfig } : {}, ...fonts ? { fonts } : {}, ...rc.problems.length ? { problems: rc.problems.slice(0, 10) } : {} };
}
function formatPdfCopyReport(id, r, o = {}) {
  const why = [...r.gaveUp ? [`${r.gaveUp} gave up after ${MAX_ATTEMPTS} attempts`] : [], ...r.unreadable ? [`${r.unreadable} not retried: the Word file cannot be read`] : []];
  const lines = [`pdf copies: ${r.rendered} of ${r.words} Word files rendered (${r.failed} failed${why.length ? ` (${why.join(", ")})` : ""}, ${r.absent} absent converter)${r.pending ? `; ${r.pending} not rendered yet: run nexus-librarian index ${id}` : ""}`];
  if (o.converter !== false) lines.push(r.converter.state === "present" ? `soffice: ${r.converter.path}${r.converter.version ? ` (${r.converter.version})` : ""}` : `soffice not found: pdf copies are off for this library (${r.converter.reason ?? "not installed"})`);
  lines.push(...formatFontReportLines(r.fonts));
  for (const p of r.problems ?? []) lines.push(`pdfCopy: ${p}`);
  return lines;
}

// src/pageReadClient.ts
var isConnectionLevel = (e) => e instanceof PageReadError && e.kind === "noreply";
var PageReadError = class extends Error {
  constructor(kind, message, status, timedOut = false) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.timedOut = timedOut;
    this.name = "PageReadError";
  }
};
var PAGE_MAX_TOKENS = 4096;
var MAX_REPLY_BYTES = 4 * 1024 * 1024;
var isAbort = (e) => {
  const n = e?.name;
  return n === "TimeoutError" || n === "AbortError";
};
var redact = (msg, key) => {
  let m = msg;
  if (key && key.length >= 4) m = m.split(key).join("***");
  return m.replace(/Bearer\s+\S+/gi, "Bearer ***").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
};
var keyOf3 = (s, env) => s.apiKeyEnv ? env[s.apiKeyEnv] || void 0 : void 0;
async function askPage(s, png, o = {}) {
  const env = o.env ?? process.env;
  const fetchFn = o.fetchFn ?? fetch;
  const key = keyOf3(s, env);
  const promptPart = { type: "text", text: s.prompt };
  const imagePart = { type: "image_url", image_url: { url: `data:image/png;base64,${Buffer.from(png).toString("base64")}` } };
  const body = JSON.stringify({ model: s.model, temperature: 0, max_tokens: PAGE_MAX_TOKENS, stream: false, messages: [{ role: "user", content: s.imageFirst ? [imagePart, promptPart] : [promptPart, imagePart] }] });
  const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(s.timeoutSec * 1e3)]) : AbortSignal.timeout(s.timeoutSec * 1e3);
  let res;
  try {
    res = await fetchFn(s.chatUrl, { method: "POST", redirect: "error", signal, headers: { "content-type": "application/json", ...key ? { authorization: `Bearer ${key}` } : {} }, body });
  } catch (e) {
    if (isAbort(e)) throw new PageReadError("noreply", `no answer within ${s.timeoutSec} s; the request was stopped`, void 0, true);
    if (/redirect/i.test(String(e?.cause?.message ?? ""))) throw new PageReadError("http", "the endpoint answered with a redirect, which is not followed");
    throw new PageReadError("noreply", `the endpoint did not answer (${redact(String(e?.cause?.code ?? e?.message ?? e), key)})`);
  }
  if (res.status === 401 || res.status === 403) {
    void res.body?.cancel().catch(() => void 0);
    throw new PageReadError("auth", `the endpoint refused the request (HTTP ${res.status}): check apiKeyEnv`, res.status);
  }
  if (!res.ok) {
    void res.body?.cancel().catch(() => void 0);
    throw new PageReadError("http", `the endpoint answered HTTP ${res.status}`, res.status);
  }
  let text;
  try {
    text = await res.text();
  } catch (e) {
    throw isAbort(e) ? new PageReadError("timeout", `no complete answer within ${s.timeoutSec} s; the request was stopped`) : new PageReadError("format", "the reply could not be read (the connection ended before it was complete)");
  }
  if (text.length > MAX_REPLY_BYTES) throw new PageReadError("format", "the reply is larger than 4 MB");
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new PageReadError("format", "the reply is not JSON (is the endpoint an OpenAI-compatible chat server?)");
  }
  const c = j?.choices?.[0];
  if (!c) throw new PageReadError("format", "the reply has no choices");
  if (c.finish_reason === "length") throw new PageReadError("cut", `the reply stopped at the output limit (${PAGE_MAX_TOKENS} tokens): the page is not used`);
  const content = c.message?.content;
  const out = typeof content === "string" ? content : Array.isArray(content) ? content.map((p) => p && typeof p === "object" && typeof p.text === "string" ? p.text : "").join("") : void 0;
  if (out === void 0) throw new PageReadError("format", "the reply has no text");
  return out;
}
async function probeEndpoint(s, o = {}) {
  const env = o.env ?? process.env;
  const fetchFn = o.fetchFn ?? fetch;
  const key = keyOf3(s, env);
  const t0 = Date.now();
  const limit = o.timeoutMs ?? 3e3;
  try {
    const res = await fetchFn(s.modelsUrl, { method: "GET", redirect: "error", signal: AbortSignal.timeout(limit), headers: { ...key ? { authorization: `Bearer ${key}` } : {} } });
    void res.body?.cancel().catch(() => void 0);
    const ms = Date.now() - t0;
    if (res.status === 401 || res.status === 403) return { ok: false, answered: true, ms, message: `the server refused the key (HTTP ${res.status}): check apiKeyEnv` };
    if (res.status >= 500) return { ok: false, answered: true, ms, message: `the server answered HTTP ${res.status}` };
    return { ok: true, answered: true, ms, ...res.status === 404 ? { message: "answered (it has no model list)" } : {} };
  } catch (e) {
    const ms = Date.now() - t0;
    if (/redirect/i.test(String(e?.cause?.message ?? ""))) return { ok: false, answered: true, ms, message: "the server answered with a redirect, which is not followed" };
    return { ok: false, answered: false, ms, message: isAbort(e) ? `no answer within ${Math.round(limit / 100) / 10} s` : `did not answer (${redact(String(e?.cause?.code ?? e?.message ?? e), key)})` };
  }
}

// src/pageReadRender.ts
import { spawn as spawn2, spawnSync as spawnSync2 } from "node:child_process";
import fs5 from "node:fs";
import os2 from "node:os";
import path5 from "node:path";
var NO_RASTERISER = "no rasteriser: install poppler-utils (it provides pdftoppm; on Debian or Ubuntu: apt install poppler-utils, on macOS: brew install poppler)";
var MAX_PNG_BYTES = 25 * 1024 * 1024;
var PNG_SIGNATURE = [137, 80, 78, 71];
function findPdftoppm(env = process.env) {
  const p = onPath("pdftoppm", env);
  return p ? { ok: true, path: p } : { ok: false, reason: NO_RASTERISER };
}
var versions2 = /* @__PURE__ */ new Map();
function pdftoppmVersion(bin, env = process.env) {
  let mt = 0;
  try {
    mt = fs5.statSync(bin).mtimeMs;
  } catch {
    return void 0;
  }
  const k = `${bin}|${mt}`;
  if (versions2.has(k)) return versions2.get(k);
  const r = spawnSync2(bin, ["-v"], { encoding: "utf8", timeout: 5e3, env, windowsHide: true });
  const line = `${r.stderr ?? ""}
${r.stdout ?? ""}`.split(/\r?\n/).find((l) => /version/i.test(l));
  const v = line ? line.replace(/\s+/g, " ").trim().slice(0, 80) : void 0;
  versions2.set(k, v);
  return v;
}
var RenderError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "RenderError";
  }
};
var oneLine2 = (s, n = 120) => {
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "\u2026" : t;
};
function draw(bin, pdf, page, size, prefix, o) {
  const scale = "dpi" in size ? ["-r", String(size.dpi)] : ["-scale-to", String(size.scaleTo)];
  return new Promise((resolve, reject) => {
    const child2 = spawn2(bin, ["-png", ...scale, "-f", String(page), "-l", String(page), "-singlefile", pdf, prefix], { env: o.env ?? process.env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    let done = false;
    child2.stderr?.on("data", (d) => {
      if (err.length < 400) err += d.toString("utf8");
    });
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      child2.kill("SIGKILL");
      reject(new RenderError(`drawing page ${page} took longer than ${o.timeoutSec ?? 120} s and was stopped`));
    }, Math.max(1, o.timeoutSec ?? 120) * 1e3);
    timer.unref();
    child2.on("error", (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new RenderError(`the rasteriser could not be started (${oneLine2(String(e.message))})`));
    });
    child2.on("close", (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new RenderError(`the rasteriser failed on page ${page} (exit ${code}${err ? ": " + oneLine2(err) : ""})`));
    });
  });
}
function pngSize(b) {
  if (b.length < 24 || !PNG_SIGNATURE.every((x, i) => b[i] === x) || String.fromCharCode(b[12], b[13], b[14], b[15]) !== "IHDR") return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return [dv.getUint32(16), dv.getUint32(20)];
}
async function renderPage(bin, pdf, page, dpi, o = {}) {
  const tmp = fs5.mkdtempSync(path5.join(os2.tmpdir(), "librarian-page-"));
  fs5.chmodSync(tmp, 448);
  try {
    const prefix = path5.join(tmp, "p");
    const file = path5.join(tmp, "p.png");
    const read = () => {
      let b;
      try {
        b = fs5.readFileSync(file);
      } catch {
        throw new RenderError(`the rasteriser wrote no picture for page ${page}`);
      }
      if (!PNG_SIGNATURE.every((x, i) => b[i] === x)) throw new RenderError(`the rasteriser wrote something that is not a PNG picture for page ${page}`);
      return b;
    };
    await draw(bin, pdf, page, { dpi }, prefix, o);
    let bytes = read();
    const sz = pngSize(bytes);
    if (o.maxPixels && sz && Math.max(sz[0], sz[1]) > o.maxPixels) {
      fs5.unlinkSync(file);
      await draw(bin, pdf, page, { scaleTo: o.maxPixels }, prefix, o);
      bytes = read();
    }
    if (bytes.length > MAX_PNG_BYTES) throw new RenderError(`page ${page} drawn at ${dpi} dpi is larger than ${Math.round(MAX_PNG_BYTES / 1024 / 1024)} MB: lower "dpi" or "maxPixels"`);
    return new Uint8Array(bytes);
  } finally {
    try {
      fs5.rmSync(tmp, { recursive: true, force: true });
    } catch {
    }
  }
}
async function pdfNoTextPages(bytes, o = {}) {
  const { pdfExtractor } = await import("./pdf-U7OUSOOK.js");
  const { DEFAULT_EXTRACT_CONFIG: DEFAULT_EXTRACT_CONFIG2 } = await import("./core-XXECX67Y.js");
  const { sha256Hex: sha256Hex2 } = await import("./sha256-KIZKRXLM.js");
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Math.max(1, o.timeoutSec ?? 300) * 1e3);
  timer.unref?.();
  try {
    const doc = await pdfExtractor.extract({ file: "pages.pdf", size: bytes.length, sha256: await sha256Hex2(bytes), bytes, config: { ...DEFAULT_EXTRACT_CONFIG2, maxPages: o.maxPages ?? DEFAULT_EXTRACT_CONFIG2.maxPages, timeoutSec: o.timeoutSec ?? 300 }, signal: ac.signal, tools: {}, log: () => void 0 });
    return { total: doc.meta.pages ?? doc.pageStatus?.length ?? 0, noText: (doc.pageStatus ?? []).filter((p) => p.status === "empty").map((p) => p.page).sort((a, b) => a - b) };
  } finally {
    clearTimeout(timer);
  }
}

// src/pageReadStore.ts
import { randomBytes } from "node:crypto";
import fs6 from "node:fs";
import path6 from "node:path";
var PAGE_READ_FILE_VERSION = 1;
var PAGE_MAX_ATTEMPTS = 3;
var pageReadDir = (storeDir, corpusId) => path6.join(path6.dirname(indexPath(storeDir, corpusId)), "pageread");
var isObj = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
var HASH = /^[0-9a-f]{64}$/;
var pageFilePath = (dir, hash) => HASH.test(hash) ? path6.join(dir, hash.slice(0, 2), hash + ".json") : null;
function readPageFile(dir, hash) {
  const f = pageFilePath(dir, hash);
  if (!f) return null;
  let j;
  try {
    j = JSON.parse(fs6.readFileSync(f, "utf8"));
  } catch {
    return null;
  }
  if (!isObj(j) || j["version"] !== PAGE_READ_FILE_VERSION || j["hash"] !== hash || !isObj(j["pages"]) || !Array.isArray(j["noText"]) || typeof j["total"] !== "number") return null;
  return j;
}
function writePageFile(dir, pf) {
  const f = pageFilePath(dir, pf.hash);
  if (!f) throw new Error("not a file hash");
  fs6.mkdirSync(path6.dirname(f), { recursive: true, mode: 448 });
  const tmp = `${f}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`;
  try {
    fs6.writeFileSync(tmp, JSON.stringify(pf), { mode: 384 });
    fs6.chmodSync(tmp, 384);
    fs6.renameSync(tmp, f);
  } catch (e) {
    try {
      fs6.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
function sweepPageFiles(dir, keep) {
  let n = 0;
  const walk = (d) => {
    let names;
    try {
      names = fs6.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of names) {
      const p = path6.join(d, e.name);
      if (e.isDirectory()) {
        walk(p);
        try {
          fs6.rmdirSync(p);
        } catch {
        }
      } else if (e.isFile()) {
        const m = /^([0-9a-f]{64})\.json$/.exec(e.name);
        if (m && keep.has(m[1])) continue;
        try {
          fs6.unlinkSync(p);
          n++;
        } catch {
        }
      }
    }
  };
  walk(dir);
  return n;
}
var readPagesOf = (pf, key) => {
  const out = /* @__PURE__ */ new Map();
  if (!pf) return out;
  for (const [k, e] of Object.entries(pf.pages)) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 1 && isObj(e) && e.key === key && e.status === "read") out.set(n, e);
  }
  return out;
};
var failedPagesOf = (pf, key) => {
  const out = /* @__PURE__ */ new Map();
  if (!pf) return out;
  for (const [k, e] of Object.entries(pf.pages)) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 1 && isObj(e) && e.key === key && e.status === "failed") out.set(n, e);
  }
  return out;
};

// src/pageReadPhase.ts
import { createHash as createHash5 } from "node:crypto";
import fs7 from "node:fs";
import path7 from "node:path";
var sha16 = (s) => createHash5("sha256").update(s).digest("hex").slice(0, 16);
var MAX_PAGE_CHARS = 6e4;
var STOP_AFTER_FAILURES = 3;
var NO_REPLY = "the reader did not answer; no page was counted as an attempt";
function cleanPageText(raw) {
  let t = raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  const fence = /^```[A-Za-z0-9_-]*\n([\s\S]*?)\n?```$/.exec(t);
  if (fence) t = fence[1].trim();
  return t.length > MAX_PAGE_CHARS ? t.slice(0, MAX_PAGE_CHARS) : t;
}
function ocrSection(page, text) {
  const paras = text.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  if (!paras.length) return [];
  const md = normalize({ blocks: paras.map((t) => ({ kind: "para", text: t, anchor: { page, ocr: true } })) });
  return md ? [...md.replace(/\n$/, "").split("\n"), ""] : [];
}
var P_MARK = /^<!-- p:(\d+|-)(?: ocr)? -->$/;
function mergeOcrPages(plain, pages) {
  let lines = plain.trim() === "" ? [] : plain.replace(/\n+$/, "").split("\n");
  for (const { page, text } of [...pages].sort((a, b) => a.page - b.page)) {
    const sec = ocrSection(page, text);
    if (!sec.length) continue;
    let at = lines.findIndex((l) => {
      const m = P_MARK.exec(l);
      return !!m && m[1] !== "-" && Number(m[1]) > page;
    });
    if (at < 0) at = lines.findIndex((l) => /^<!-- truncated:/.test(l));
    if (at >= 0) lines.splice(at, 0, ...sec);
    else {
      if (lines.length && lines[lines.length - 1] !== "") lines.push("");
      lines = lines.concat(sec.slice(0, -1));
    }
  }
  return lines.length ? lines.join("\n") + "\n" : "";
}
function stripOcrPages(md) {
  const out = [];
  let skipping = false;
  for (const l of md.split("\n")) {
    if (/^<!-- p:\d+ ocr -->$/.test(l)) {
      skipping = true;
      continue;
    }
    if (skipping && (/^<!-- p:/.test(l) || /^<!-- truncated:/.test(l))) skipping = false;
    if (!skipping) out.push(l);
  }
  const t = out.join("\n");
  return t.trim() === "" ? "" : t;
}
var zero = (corpus, state) => ({ corpus, state, files: 0, pagesNoText: 0, sent: 0, accepted: 0, read: 0, cached: 0, failed: 0, gaveUp: 0, skipped: 0, deferred: 0, blank: 0, unsure: 0, unreadable: 0, rasteriser: "present", seconds: 0 });
var isPdf = (f) => path7.extname(f).toLowerCase() === ".pdf";
var relOf2 = (corpus, f) => {
  for (const r of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) {
    const x = path7.relative(r, f);
    if (x && !x.startsWith("..") && !path7.isAbsolute(x)) return x;
  }
  return path7.basename(f);
};
async function planFiles(corpus, idx, vs, dir, o) {
  const key = pageKeyOf(vs);
  const maxPages = resolveExtractConfig(corpus).maxPages;
  const plans = [];
  for (const [f, fe] of Object.entries(idx.files).sort((a, b) => a[0] < b[0] ? -1 : 1)) {
    if (!isPdf(f) || !fe.hash || !fe.pages || fe.pages.noText <= 0 || !["ok", "partial", "empty"].includes(fe.status ?? "")) continue;
    let st;
    try {
      st = fs7.statSync(f);
    } catch {
      continue;
    }
    if (st.mtimeMs !== fe.mtimeMs || st.size !== fe.size) continue;
    let pf = readPageFile(dir, fe.hash);
    if (!pf || !pf.noText.length) {
      let found;
      try {
        found = await pdfNoTextPages(new Uint8Array(fs7.readFileSync(f)), { maxPages });
      } catch {
        o.unreadable.n++;
        continue;
      }
      pf = { version: 1, hash: fe.hash, total: found.total, noText: found.noText, pages: pf?.pages ?? {} };
      if (o.write && found.noText.length) writePageFile(dir, pf);
    }
    if (!pf.noText.length) continue;
    const eligible = pf.noText.slice(0, vs.maxPages);
    const read = readPagesOf(pf, key);
    const failed = failedPagesOf(pf, key);
    const cached = [];
    const gaveUp = [];
    const send = [];
    for (const p of eligible) {
      if (read.has(p)) cached.push(p);
      else if (!o.force && (failed.get(p)?.attempts ?? 0) >= PAGE_MAX_ATTEMPTS) gaveUp.push(p);
      else send.push(p);
    }
    plans.push({ f, rel: relOf2(corpus, f), fe, pf, eligible, cached, gaveUp, send, over: pf.noText.length - eligible.length });
  }
  return plans;
}
function restorePlain(corpus, store) {
  const dir = pageReadDir(store, corpus.id);
  if (!fs7.existsSync(dir)) return;
  const ifile = indexPath(store, corpus.id);
  const idx = readIndexFile(ifile);
  if (!idx) return;
  let dirty = false;
  for (const [f, fe] of Object.entries(idx.files)) if (fe.pageRead) {
    idx.files[f] = withoutRead(corpus, store, f, fe);
    dirty = true;
  }
  if (dirty) {
    writeIndexFile(ifile, corpus, idx.files);
    forgetIndex(store, corpus.id);
  }
}
function writePrivate2(file, data) {
  fs7.mkdirSync(path7.dirname(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs7.writeFileSync(tmp, data, { mode: 384 });
    fs7.chmodSync(tmp, 384);
    fs7.renameSync(tmp, file);
  } catch (e) {
    try {
      fs7.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
var readMirror = (fe) => {
  if (!fe.mirror) return "";
  try {
    return fs7.readFileSync(fe.mirror, "utf8");
  } catch {
    return "";
  }
};
function withoutRead(corpus, store, f, fe) {
  const { pageRead, mirror, reason: _r, status: _s, ...rest } = fe;
  void _r;
  void _s;
  const plain = stripOcrPages(readMirror(fe));
  const was = pageRead?.plain;
  const status = was?.status ?? fe.status;
  const base = { ...rest, ...status ? { status } : {}, ...was?.reason ? { reason: was.reason } : {} };
  if (!plain.trim()) {
    if (mirror) {
      const rel = path7.relative(path7.join(path7.dirname(indexPath(store, corpus.id)), "mirror"), mirror);
      if (rel && !rel.startsWith("..") && !path7.isAbsolute(rel)) {
        try {
          fs7.unlinkSync(mirror);
        } catch {
        }
      }
    }
    return { ...base, chunks: [] };
  }
  const target = mirror ?? mirrorPathFor(corpus, store, f);
  writePrivate2(target, plain);
  return { ...base, mirror: target, chunks: chunkText(target, plain, ".md", void 0, { src: f }) };
}
function withRead(corpus, store, f, fe, pages, covered, noText, vs, stamp) {
  const plain = stripOcrPages(readMirror(fe));
  const was = fe.pageRead?.plain ?? { status: fe.status ?? "ok", ...fe.reason ? { reason: fe.reason } : {} };
  const { reason: _r, status: _s, mirror: oldMirror, ...rest } = fe;
  void _r;
  void _s;
  const mark = { stamp, model: vs.model, done: covered, pages: pages.map((p) => p.page).sort((a, b) => a - b), plain: was };
  const merged = mergeOcrPages(plain, pages);
  if (!merged.trim()) return { ...rest, ...oldMirror ? { mirror: oldMirror } : {}, chunks: [], status: was.status, ...was.reason ? { reason: was.reason } : {}, pageRead: mark };
  const target = oldMirror ?? mirrorPathFor(corpus, store, f);
  writePrivate2(target, merged);
  const chunks = chunkText(target, merged, ".md", void 0, { src: f }).map((c) => c.loc?.ocr ? { ...c, loc: { ...c.loc, readBy: vs.model } } : c);
  const unread = Math.max(0, noText - covered);
  const keepsPartial = (fe.pages?.cut ?? 0) > 0 || fe.textTruncated === true;
  const status = unread > 0 || keepsPartial ? "partial" : "ok";
  const reason = unread > 0 ? `${unread} of ${noText} pages without a text layer were not read` : keepsPartial ? was.reason : void 0;
  return { ...rest, chunks, mirror: target, status, ...reason ? { reason } : {}, pageRead: mark };
}
async function pageReadCorpus(corpus, cfg, store, o = {}) {
  const t0 = Date.now();
  const env = o.env ?? process.env;
  const rv = resolveVision(cfg, corpus);
  if (rv.kind === "none" || rv.kind === "off") {
    restorePlain(corpus, store);
    return null;
  }
  if (rv.kind === "refused") return { ...zero(corpus.id, "refused"), reason: rv.reason, host: rv.host, private: rv.private, ...rv.model ? { model: rv.model } : {} };
  if (rv.kind === "invalid") return { ...zero(corpus.id, "invalid"), reason: rv.reason, problems: rv.problems };
  const vs = rv.s;
  const key = pageKeyOf(vs);
  const dir = pageReadDir(store, corpus.id);
  const ifile = indexPath(store, corpus.id);
  const sum = { ...zero(corpus.id, "on"), host: vs.host, model: vs.model, private: vs.private };
  const idx = readIndexFile(ifile);
  if (!idx) {
    sum.seconds = Math.round((Date.now() - t0) / 100) / 10;
    return sum;
  }
  const bin = findPdftoppm(env);
  sum.rasteriser = bin.ok ? "present" : "absent";
  const unreadable = { n: 0 };
  const plans = await planFiles(corpus, idx, vs, dir, { write: true, force: o.force === true, unreadable });
  sum.unreadable = unreadable.n;
  sum.files = plans.length;
  for (const p of plans) {
    sum.pagesNoText += p.pf.noText.length;
    sum.cached += p.cached.length;
    sum.gaveUp += p.gaveUp.length;
    sum.skipped += p.over;
  }
  let queue = [];
  for (const p of plans) for (const page of p.send) queue.push({ plan: p, page });
  if (queue.length > vs.maxPagesPerRun) {
    sum.deferred += queue.length - vs.maxPagesPerRun;
    queue = queue.slice(0, vs.maxPagesPerRun);
  }
  if (queue.length && !bin.ok) {
    sum.reason = bin.reason;
    sum.deferred += queue.length;
    queue = [];
  }
  const total = queue.length;
  let next = 0;
  let consecutive = 0;
  let stop;
  let done = 0;
  const attemptOf = (pf, page) => {
    const e = pf.pages[String(page)];
    return e && e.key === key && e.status === "failed" ? e.attempts ?? 1 : 0;
  };
  const run = async (j) => {
    const { plan, page } = j;
    const t1 = Date.now();
    let entry;
    try {
      const png = await renderPage(bin.ok ? bin.path : "", plan.f, page, vs.dpi, { env, timeoutSec: Math.max(60, vs.timeoutSec), maxPixels: vs.maxPixels });
      sum.sent++;
      let raw;
      try {
        raw = await askPage(vs, png, { env, ...o.fetchFn ? { fetchFn: o.fetchFn } : {} });
        sum.accepted++;
      } catch (e) {
        if (!isConnectionLevel(e)) sum.accepted++;
        throw e;
      }
      const text = cleanPageText(raw);
      const unsure = (text.match(/\[\?\]/g) ?? []).length;
      entry = { key, status: "read", text, at: (/* @__PURE__ */ new Date()).toISOString(), ms: Date.now() - t1, ...unsure ? { unsure } : {} };
      sum.read++;
      if (!text) sum.blank++;
      if (unsure) sum.unsure++;
      consecutive = 0;
    } catch (e) {
      let slow = false;
      if (isConnectionLevel(e) && e.timedOut) {
        const pr = await probeEndpoint(vs, { env, ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, timeoutMs: o.probeTimeoutMs ?? 5e3 });
        slow = pr.answered;
      }
      if (isConnectionLevel(e) && !slow) {
        stop ??= NO_REPLY;
        sum.deferred++;
        o.onProgress?.({ done: ++done, total, rel: plan.rel, page, status: "failed", ms: Date.now() - t1, reason: e.message });
        return;
      }
      if (slow) {
        sum.accepted++;
      }
      const reason = slow ? `no answer within ${vs.timeoutSec} s while the reader is running: the page needs longer than "timeoutSec" (raise it)` : e instanceof PageReadError || e instanceof RenderError ? e.message : `could not be read (${String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 80)})`;
      entry = { key, status: "failed", reason, attempts: attemptOf(plan.pf, page) + 1, at: (/* @__PURE__ */ new Date()).toISOString(), ms: Date.now() - t1 };
      sum.failed++;
      consecutive++;
      if (e instanceof PageReadError && e.kind === "auth") stop = reason;
      else if (consecutive >= STOP_AFTER_FAILURES) stop = `stopped after ${STOP_AFTER_FAILURES} failures in a row (the last: ${reason})`;
    }
    plan.pf.pages[String(page)] = entry;
    try {
      writePageFile(dir, plan.pf);
    } catch {
    }
    o.onProgress?.({ done: ++done, total, rel: plan.rel, page, status: entry.status, ms: entry.ms ?? 0, ...entry.reason ? { reason: entry.reason } : {} });
  };
  if (queue.length) {
    await run(queue[next++]);
    const worker = async () => {
      for (; ; ) {
        if (stop) return;
        const j = queue[next++];
        if (!j) return;
        await run(j);
      }
    };
    await Promise.all(Array.from({ length: vs.concurrency }, worker));
    if (stop) {
      sum.stopped = stop;
      sum.deferred += Math.max(0, queue.length - next);
    }
  }
  let dirty = false;
  for (const p of plans) {
    const read = readPagesOf(p.pf, key);
    const use = p.eligible.filter((n) => read.has(n));
    const pages = use.map((n) => ({ page: n, text: read.get(n).text ?? "" })).filter((x) => x.text.trim());
    const stamp = sha16(`${key}|${use.join(",")}|${pages.map((x) => `${x.page}:${sha16(x.text)}`).join(",")}`);
    const cur = idx.files[p.f];
    if (!use.length) {
      if (cur.pageRead) {
        idx.files[p.f] = withoutRead(corpus, store, p.f, cur);
        dirty = true;
      }
      continue;
    }
    if (cur.pageRead?.stamp === stamp && (!pages.length || cur.mirror && fs7.existsSync(cur.mirror))) continue;
    idx.files[p.f] = withRead(corpus, store, p.f, cur, pages, use.length, p.pf.noText.length, vs, stamp);
    dirty = true;
  }
  if (dirty) {
    writeIndexFile(ifile, corpus, idx.files);
    forgetIndex(store, corpus.id);
  }
  sweepPageFiles(dir, new Set(Object.values(idx.files).flatMap((fe) => fe.hash && fe.pages && fe.pages.noText > 0 ? [fe.hash] : [])));
  sum.seconds = Math.round((Date.now() - t0) / 100) / 10;
  return sum;
}
function formatPageReadSummary(s) {
  if (s.state === "refused") return `${s.corpus}: page reading REFUSED: ${s.reason}. Nothing was sent.`;
  if (s.state === "invalid") return `${s.corpus}: page reading: the vision settings are invalid (${s.reason}). Nothing was sent.`;
  if (!s.files) return `${s.corpus}: page reading: no PDF with pages that have no text layer`;
  const bits = [`${s.read} read now`, `${s.cached} already read`, ...s.failed ? [`${s.failed} failed`] : [], ...s.gaveUp ? [`${s.gaveUp} gave up after ${PAGE_MAX_ATTEMPTS} attempts`] : [], ...s.skipped ? [`${s.skipped} over the page limit`] : [], ...s.deferred ? [`${s.deferred} wait for the next run`] : []];
  const head = `${s.corpus}: page reading: ${s.pagesNoText} pages without a text layer in ${s.files} ${s.files === 1 ? "file" : "files"}: ${bits.join(", ")} (${s.sent > 0 && s.accepted === 0 ? `${s.sent} ${s.sent === 1 ? "request" : "requests"} to ${s.host}${s.private ? "" : " (a PUBLIC host)"} got no answer` : `${s.sent} sent to ${s.host}${s.private ? "" : " (a PUBLIC host)"}`}, ${s.seconds} s)`;
  const tail = [...s.read - s.blank > 0 ? [`  read by a model (${s.model}): about 5 percent of words can be wrong${s.unsure ? `; ${s.unsure} pages have [?] marks` : ""}; check the pages cited (OCR)`] : [], ...s.reason ? [`  ${s.reason}`] : [], ...s.stopped ? [`  ${s.stopped}`] : [], ...s.unreadable ? [`  ${s.unreadable} file(s) could not be looked at (unreadable PDF)`] : []];
  return [head, ...tail].join("\n");
}
async function pageReadPlan(corpus, cfg, store, o = {}) {
  const rv = resolveVision(cfg, corpus);
  const base = { corpus: corpus.id, files: 0, pagesNoText: 0, cached: 0, gaveUp: 0, skipped: 0, wouldSend: 0, deferred: 0, unreadable: 0 };
  if (rv.kind === "none") return { ...base, state: "none" };
  if (rv.kind === "off") return { ...base, state: "off", reason: rv.reason };
  if (rv.kind === "invalid") return { ...base, state: "invalid", reason: rv.reason };
  if (rv.kind === "refused") return { ...base, state: "refused", reason: rv.reason, host: rv.host, private: rv.private };
  const vs = rv.s;
  const idx = readIndexFile(indexPath(store, corpus.id));
  const bin = findPdftoppm(o.env ?? process.env);
  const out = { ...base, state: "on", host: vs.host, model: vs.model, private: vs.private, maxPages: vs.maxPages, maxPagesPerRun: vs.maxPagesPerRun, rasteriser: bin.ok ? "present" : "absent" };
  if (!idx) return { ...out, indexed: false };
  const unreadable = { n: 0 };
  const plans = await planFiles(corpus, idx, vs, pageReadDir(store, corpus.id), { write: false, force: o.force === true, unreadable });
  let send = 0;
  for (const p of plans) {
    out.pagesNoText += p.pf.noText.length;
    out.cached += p.cached.length;
    out.gaveUp += p.gaveUp.length;
    out.skipped += p.over;
    send += p.send.length;
  }
  out.files = plans.length;
  out.unreadable = unreadable.n;
  out.wouldSend = Math.min(send, vs.maxPagesPerRun);
  out.deferred = Math.max(0, send - vs.maxPagesPerRun);
  return out;
}
function formatPageReadPlan(p) {
  if (p.state === "none") return `${p.corpus}: page reading is not configured for this library (no "vision" block): 0 pages would be sent`;
  if (p.state === "off") return `${p.corpus}: page reading is off (${p.reason}): 0 pages would be sent`;
  if (p.state === "invalid") return `${p.corpus}: page reading: the vision settings are invalid (${p.reason}): 0 pages would be sent`;
  if (p.state === "refused") return `${p.corpus}: page reading REFUSED: ${p.reason}: 0 pages would be sent`;
  if (p.indexed === false) return `${p.corpus}: not indexed yet: run nexus-librarian index ${p.corpus} (the pages without a text layer are found when its PDF files are extracted). Nothing was sent.`;
  const why = [...p.cached ? [`${p.cached} already read`] : [], ...p.gaveUp ? [`${p.gaveUp} gave up after ${PAGE_MAX_ATTEMPTS} attempts`] : [], ...p.skipped ? [`${p.skipped} over the limit of ${p.maxPages} per file`] : [], ...p.deferred ? [`${p.deferred} wait for the next run (at most ${p.maxPagesPerRun} per run)`] : []];
  return `${p.corpus}: ${p.wouldSend} pages would be sent to ${p.host}${p.private ? "" : " (a PUBLIC host)"} (model ${p.model}); ${p.pagesNoText} pages without a text layer in ${p.files} ${p.files === 1 ? "file" : "files"}${why.length ? `: ${why.join(", ")}` : ""}. Nothing was sent.${p.rasteriser === "absent" ? ` ${NO_RASTERISER}.` : ""}${p.unreadable ? ` ${p.unreadable} file(s) could not be looked at.` : ""}`;
}
function pageReadReport(cfg, corpus, store, env = process.env, probe2 = false, counts = true) {
  const rv = resolveVision(cfg, corpus);
  if (rv.kind === "none") return void 0;
  const idx = counts ? readIndexFile(indexPath(store, corpus.id)) : null;
  const dir = pageReadDir(store, corpus.id);
  const vs = rv.kind === "on" ? rv.s : void 0;
  const key = vs ? pageKeyOf(vs) : void 0;
  const pages = { files: 0, noText: 0, read: 0, failed: 0, gaveUp: 0, overLimit: 0, wouldSend: 0, deferred: 0 };
  for (const [f, fe] of Object.entries(idx?.files ?? {})) {
    if (!isPdf(f) || !fe.pages || fe.pages.noText <= 0) continue;
    pages.files++;
    pages.noText += fe.pages.noText;
    const pf = vs && fe.hash ? readPageFile(dir, fe.hash) : null;
    const have = fe.pageRead?.done ?? 0;
    const read = pf && key ? readPagesOf(pf, key).size : have;
    const failedMap = pf && key ? failedPagesOf(pf, key) : /* @__PURE__ */ new Map();
    const gave = [...failedMap.values()].filter((e) => (e.attempts ?? 1) >= PAGE_MAX_ATTEMPTS).length;
    pages.read += Math.min(read, fe.pages.noText);
    pages.failed += failedMap.size - gave;
    pages.gaveUp += gave;
    if (vs) {
      const elig = Math.min(fe.pages.noText, vs.maxPages);
      pages.overLimit += fe.pages.noText - elig;
      pages.wouldSend += Math.max(0, elig - read - gave);
    }
  }
  if (vs) {
    pages.deferred = Math.max(0, pages.wouldSend - vs.maxPagesPerRun);
    pages.wouldSend = Math.min(pages.wouldSend, vs.maxPagesPerRun);
  }
  if (rv.kind === "invalid") return { state: "invalid", reason: rv.reason, problems: rv.problems, pages };
  if (rv.kind === "refused") return { state: "refused", reason: rv.reason, host: rv.host, private: rv.private, ...rv.model ? { model: rv.model } : {}, pages };
  if (rv.kind === "off") return { state: "off", reason: rv.reason, ...rv.host ? { host: rv.host, private: rv.private } : {}, ...rv.model ? { model: rv.model } : {}, pages };
  const bin = findPdftoppm(env);
  const version = bin.ok && probe2 ? pdftoppmVersion(bin.path, env) : void 0;
  return { state: "configured", host: vs.host, private: vs.private, model: vs.model, sensitive: vs.sensitive, limits: { maxPages: vs.maxPages, maxPagesPerRun: vs.maxPagesPerRun, dpi: vs.dpi, maxPixels: vs.maxPixels, imageFirst: vs.imageFirst, timeoutSec: vs.timeoutSec, concurrency: vs.concurrency }, rasteriser: bin.ok ? { state: "present", path: bin.path, ...version ? { version } : {} } : { state: "absent", reason: bin.reason }, pages };
}
async function probeVisionReport(cfg, corpus, r, o = {}) {
  if (r.state !== "configured") return r;
  const rv = resolveVision(cfg, corpus);
  if (rv.kind !== "on") return r;
  const p = await probeEndpoint(rv.s, { ...o.env ? { env: o.env } : {}, ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.timeoutMs ? { timeoutMs: o.timeoutMs } : {} });
  return { ...r, state: p.ok ? "ready" : "unreachable", probe: { ok: p.ok, ms: p.ms, ...p.message ? { message: p.message } : {} } };
}
function formatVisionReport(id, r, o = {}) {
  const lines = [];
  const pg = r.pages;
  const where = r.host ? `${r.host}${r.private ? " (this machine or a private network)" : " (a PUBLIC host: page images are sent there)"}` : "";
  if (pg.noText) lines.push(`scanned pages: ${pg.noText} with no text layer in ${pg.files} PDF ${pg.files === 1 ? "file" : "files"}; ${pg.read} read from the page image${pg.failed ? `, ${pg.failed} failed (tried again by the next run)` : ""}${pg.gaveUp ? `, ${pg.gaveUp} gave up after ${PAGE_MAX_ATTEMPTS} attempts` : ""}${pg.overLimit ? `, ${pg.overLimit} over the page limit` : ""}`);
  switch (r.state) {
    case "off":
      lines.push(`page reading: off (${r.reason ?? "vision.enabled is not true"}); nothing is read or sent`);
      break;
    case "invalid":
      lines.push(`page reading: the vision settings are invalid (${r.reason}); nothing is sent`);
      break;
    case "refused":
      lines.push(`page reading: REFUSED: ${r.reason}; nothing is sent`);
      break;
    case "configured":
      lines.push(`page reading: on, endpoint ${where}, model ${r.model}; the endpoint is not asked here (nexus-librarian doctor)`);
      break;
    case "ready":
      lines.push(`page reading: ready, ${where} answered in ${r.probe?.ms ?? 0} ms${r.probe?.message ? ` (${r.probe.message})` : ""}, model ${r.model}`);
      break;
    case "unreachable":
      lines.push(`page reading: NOT REACHABLE: ${where}: ${r.probe?.message ?? "no answer"}; pages wait, nothing is sent until it answers (model ${r.model})`);
      break;
  }
  if (r.state === "configured" || r.state === "ready" || r.state === "unreachable") {
    if (o.rasteriser !== false && r.rasteriser) lines.push(r.rasteriser.state === "present" ? `rasteriser: pdftoppm ${r.rasteriser.path}${r.rasteriser.version ? ` (${r.rasteriser.version})` : ""}` : `rasteriser: ${r.rasteriser.reason ?? NO_RASTERISER}`);
    if (r.limits) lines.push(`a refresh would send ${pg.wouldSend} ${pg.wouldSend === 1 ? "page" : "pages"} (at most ${r.limits.maxPagesPerRun} per run and ${r.limits.maxPages} per file)${pg.deferred ? `; ${pg.deferred} more wait for the next run` : ""}${pg.wouldSend ? `: run nexus-librarian index ${id}` : ""}`);
  }
  for (const p of r.problems ?? []) lines.push(`vision: ${p}`);
  return lines;
}

// src/lock.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import fs8 from "node:fs";
import path8 from "node:path";
var LOCK_FILE = ".lock";
var STALE_MS = 12e4;
var HEARTBEAT_MS = 1e4;
var DEFAULT_LOCK_WAIT_SEC = 120;
var lockPath = (storeDir, corpusId) => path8.join(path8.dirname(indexPath(storeDir, corpusId)), LOCK_FILE);
var LibraryBusyError = class extends Error {
  constructor(corpus, holder, waitedSec) {
    super(`library "${corpus}" is being indexed by pid ${holder?.pid ?? "unknown"} (started ${holder?.started ?? "unknown"}); waited ${Math.round(waitedSec * 10) / 10} s (LIBRARIAN_LOCK_WAIT_SEC sets the wait). Run it again when that has finished.`);
    this.corpus = corpus;
    this.holder = holder;
    this.waitedSec = waitedSec;
    this.name = "LibraryBusyError";
  }
  code = "busy";
};
function lockWaitSec(env = process.env) {
  const raw = env["LIBRARIAN_LOCK_WAIT_SEC"];
  if (raw === void 0 || raw.trim() === "") return DEFAULT_LOCK_WAIT_SEC;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_LOCK_WAIT_SEC;
}
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
var held = /* @__PURE__ */ new Map();
function readLock(file) {
  let st;
  try {
    st = fs8.statSync(file);
  } catch {
    return null;
  }
  try {
    const j = JSON.parse(fs8.readFileSync(file, "utf8"));
    if (j && typeof j.pid === "number" && typeof j.started === "string" && typeof j.token === "string") return { info: { pid: j.pid, started: j.started, token: j.token }, mtimeMs: st.mtimeMs };
  } catch {
  }
  return { mtimeMs: st.mtimeMs };
}
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
function isStale(r, now, staleMs) {
  if (!r.info) return now - r.mtimeMs > 5e3;
  if (r.info.pid === process.pid && !held.has(r.info.token)) return true;
  if (!pidAlive(r.info.pid)) return true;
  return now - r.mtimeMs > staleMs;
}
function takeOver(file, staleMs) {
  const guard = file + ".takeover";
  let fd;
  try {
    fd = fs8.openSync(guard, "wx", 384);
  } catch (e) {
    if (e.code === "EEXIST") {
      try {
        if (Date.now() - fs8.statSync(guard).mtimeMs > 15e3) fs8.unlinkSync(guard);
      } catch {
      }
    }
    return false;
  }
  try {
    const r = readLock(file);
    if (r && isStale(r, Date.now(), staleMs)) {
      try {
        fs8.unlinkSync(file);
      } catch {
      }
    }
    return true;
  } finally {
    try {
      fs8.closeSync(fd);
    } catch {
    }
    try {
      fs8.unlinkSync(guard);
    } catch {
    }
  }
}
function releaseSync(h) {
  clearInterval(h.timer);
  held.delete(h.token);
  try {
    const cur = readLock(h.file);
    if (cur?.info?.token === h.token) fs8.unlinkSync(h.file);
  } catch {
  }
  if (!held.size) uninstall();
}
var onSignal = (sig) => {
  for (const h of [...held.values()]) releaseSync(h);
  uninstall();
  if (process.listenerCount(sig) === 0) process.kill(process.pid, sig);
};
var onInt = () => onSignal("SIGINT");
var onTerm = () => onSignal("SIGTERM");
var onExit = () => {
  for (const h of [...held.values()]) releaseSync(h);
};
var installed = false;
function install() {
  if (installed) return;
  installed = true;
  process.on("SIGINT", onInt);
  process.on("SIGTERM", onTerm);
  process.on("exit", onExit);
}
function uninstall() {
  if (!installed) return;
  installed = false;
  process.removeListener("SIGINT", onInt);
  process.removeListener("SIGTERM", onTerm);
  process.removeListener("exit", onExit);
}
async function acquireLibraryLock(storeDir, corpusId, o = {}) {
  const file = lockPath(storeDir, corpusId);
  const waitSec = o.waitSec ?? lockWaitSec(o.env ?? process.env);
  const staleMs = o.staleMs ?? STALE_MS;
  const poll = o.pollMs ?? 200;
  try {
    fs8.mkdirSync(path8.dirname(file), { recursive: true });
  } catch {
    return null;
  }
  const t0 = Date.now();
  const deadline = t0 + waitSec * 1e3;
  let told = false;
  for (; ; ) {
    const token = randomBytes2(8).toString("hex");
    const info = { pid: process.pid, started: (/* @__PURE__ */ new Date()).toISOString(), token };
    try {
      const fd = fs8.openSync(file, "wx", 384);
      try {
        fs8.writeFileSync(fd, JSON.stringify(info));
      } finally {
        fs8.closeSync(fd);
      }
    } catch (e) {
      if (e.code !== "EEXIST") return null;
      const r = readLock(file);
      if (r) {
        if (isStale(r, Date.now(), staleMs)) {
          if (!takeOver(file, staleMs)) await sleep(Math.min(poll, 25));
          continue;
        }
        if (Date.now() >= deadline) throw new LibraryBusyError(corpusId, r.info, (Date.now() - t0) / 1e3);
        if (!told) {
          told = true;
          o.onWait?.(r.info, waitSec);
        }
        await sleep(Math.max(1, Math.min(poll, deadline - Date.now())));
      }
      continue;
    }
    const timer = setInterval(() => {
      try {
        const t = /* @__PURE__ */ new Date();
        fs8.utimesSync(file, t, t);
      } catch {
      }
    }, o.heartbeatMs ?? HEARTBEAT_MS);
    timer.unref();
    const h = { file, token, timer, release: () => releaseSync(h) };
    held.set(token, h);
    install();
    return h;
  }
}
async function withLibraryLock(storeDir, corpusId, fn, o = {}) {
  const h = await acquireLibraryLock(storeDir, corpusId, o);
  try {
    return await fn();
  } finally {
    h?.release();
  }
}

// src/setup.ts
import fs9 from "node:fs";
import os3 from "node:os";
import path9 from "node:path";
var SetupError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "SetupError";
  }
};
function isReadOnly(env = process.env) {
  const v = String(env.LIBRARIAN_READONLY ?? "").trim().toLowerCase();
  return v === "1" || v === "true";
}
var needWritable = (env, what, limited = false) => {
  if (limited) throw new SetupError("read-only", `The librarian is limited to a fixed set of libraries here, so it will not ${what}.`);
  if (isReadOnly(env)) throw new SetupError("read-only", `The librarian is read-only here (LIBRARIAN_READONLY is set), so it will not ${what}. Run it from your own terminal or session to change the library.`);
};
var homeDir = (env) => env.CORTEX_HOME || env.HOME || os3.homedir();
var canon = (p) => {
  try {
    return fs9.realpathSync(p);
  } catch {
    return path9.resolve(p);
  }
};
var foldCase = process.platform === "win32" || process.platform === "darwin";
var same = (a, b) => foldCase ? a.toLowerCase() === b.toLowerCase() : a === b;
var inside2 = (outer, inner) => foldCase ? isInside(outer.toLowerCase(), inner.toLowerCase()) : isInside(outer, inner);
var REFUSED_PATHS = [
  { what: "a path that does not exist, is not a directory, or cannot be read", why: "there is nothing to index" },
  { what: "the filesystem root (/ or a drive root)", why: "far too broad: it would index the whole machine" },
  { what: "your home directory itself, or any directory that contains it (/home, /Users, \u2026)", why: "too broad and full of private files; add a folder INSIDE it" },
  { what: "~/.ssh, ~/.gnupg, ~/.aws, ~/.kube, ~/.docker, ~/.azure, ~/.password-store, ~/.config/gcloud and ~/.cortex (and anything inside them)", why: "credentials, keys and the harness's own data (secrets vault, sessions, indexes)" },
  { what: "system directories: /etc /proc /sys /dev /boot /bin /sbin /lib* /run /root /usr/bin /usr/sbin /usr/lib* /var/lib /System /Library/Keychains /private/etc (and inside them), and the bare containers /usr /var /opt /tmp /mnt /media /srv /Applications /Volumes; on Windows the Windows, Program Files and ProgramData directories", why: "not documents, and some hold credentials" }
];
var POSIX_INSIDE = ["/etc", "/proc", "/sys", "/dev", "/boot", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/run", "/root", "/usr/bin", "/usr/sbin", "/usr/lib", "/usr/lib32", "/usr/lib64", "/usr/libexec", "/usr/local/bin", "/usr/local/sbin", "/var/run", "/var/lib", "/System", "/Library/Keychains", "/private/etc"];
var POSIX_EXACT = ["/usr", "/var", "/opt", "/tmp", "/mnt", "/media", "/srv", "/home", "/Users", "/Volumes", "/Applications", "/Library", "/private", "/private/var", "/private/tmp", "/usr/local", "/usr/share", "/var/log"];
var HOME_SENSITIVE = [".ssh", ".gnupg", ".aws", ".kube", ".docker", ".azure", ".password-store", path9.join(".config", "gcloud"), ".cortex"];
function refusalFor(real, homes) {
  if (path9.parse(real).root === real) return "that is the filesystem root: far too broad (it would index the whole machine). Pick the folder that holds the documents.";
  for (const h of homes) {
    if (same(h, real)) return "that is your home directory itself: too broad and full of private files. Pick a folder inside it, for example the one that holds the documents.";
    if (inside2(real, h)) return "that directory contains your home directory: too broad. Pick the folder that holds the documents.";
  }
  const underHome = homes.some((h) => inside2(h, real));
  for (const h of homes) for (const s of HOME_SENSITIVE) {
    if (inside2(path9.join(h, s), real)) return `${path9.join("~", s)} holds credentials or the harness's own data; it is never indexed.`;
  }
  if (process.platform === "win32") {
    const win = [process.env.SystemRoot, process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramData].filter((x) => !!x);
    for (const w of win) if (inside2(w, real)) return `${w} is a system directory, not documents.`;
    return null;
  }
  if (!underHome) {
    for (const d of POSIX_EXACT) if (same(d, real)) return `${d} is a system directory that holds everything under it: pick the specific folder of documents instead.`;
    for (const d of POSIX_INSIDE) if (inside2(d, real)) return `${d} is a system directory, not documents.`;
  }
  return null;
}
function validateRoot(input, opts = {}) {
  const env = opts.env ?? process.env;
  const cwd = opts.cwd ?? process.cwd();
  if (typeof input !== "string" || !input.trim()) throw new SetupError("bad-path", "A directory path is required.");
  let p = input.trim();
  if (p.includes("\0") || p.length > 4096) throw new SetupError("bad-path", "That is not a usable path.");
  if (p === "~" || p.startsWith("~/") || p.startsWith("~" + path9.sep)) p = path9.join(homeDir(env), p.slice(1));
  const abs = path9.resolve(cwd, p);
  let real;
  try {
    real = fs9.realpathSync(abs);
  } catch (e) {
    throw new SetupError("bad-path", e.code === "ENOENT" ? `${abs} does not exist.` : `${abs} cannot be read (${e.code ?? "error"}).`);
  }
  let st;
  try {
    st = fs9.statSync(real);
  } catch {
    throw new SetupError("bad-path", `${real} cannot be read.`);
  }
  if (!st.isDirectory()) throw new SetupError("bad-path", `${real} is not a directory. Give the folder that holds the documents.`);
  try {
    fs9.accessSync(real, fs9.constants.R_OK | fs9.constants.X_OK);
    fs9.readdirSync(real);
  } catch {
    throw new SetupError("bad-path", `${real} is not readable by this user.`);
  }
  const homes = [.../* @__PURE__ */ new Set([canon(homeDir(env)), canon(os3.homedir())])];
  const why = refusalFor(real, homes);
  if (why) throw new SetupError("refused-path", `Refusing ${real}: ${why}`);
  return real;
}
function kebab(name) {
  const k = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
  return k || "docs";
}
function deriveId(root, taken) {
  const used = new Set([...taken].map((x) => x.toLowerCase()));
  used.add(BUILTIN_CORPUS_ID);
  const base = kebab(path9.basename(root));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const c = `${base}-${n}`;
    if (!used.has(c)) return c;
  }
}
var ID_RE = /^[a-z0-9][a-z0-9._-]{0,62}$/;
var cleanText = (s, max) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
function normalizeExtensions(input) {
  if (input === void 0 || input === null) return [...SETUP_DEFAULT_EXTENSIONS];
  const list = (Array.isArray(input) ? input : String(input).split(",")).map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  if (!list.length) return [...SETUP_DEFAULT_EXTENSIONS];
  const out = [];
  for (const e of list) {
    const x = e.startsWith(".") ? e : "." + e;
    if (!/^\.[a-z0-9]{1,10}$/.test(x)) throw new SetupError("bad-argument", `"${e}" is not a file extension (use something like .md,.txt).`);
    if (!out.includes(x)) out.push(x);
  }
  return out;
}
function normalizeExcludes(input) {
  if (input === void 0 || input === null) return [];
  const list = (Array.isArray(input) ? input : String(input).split(",")).map((e) => String(e).trim()).filter(Boolean);
  for (const e of list) if (e.includes("\0") || e.length > 200) throw new SetupError("bad-argument", "An exclude entry is not usable.");
  return [...new Set(list)];
}
function registryPath(scope, root, env = process.env) {
  return scope === "project" ? path9.join(root, ".cortex", "corpora.json") : path9.join(homeDir(env), ".cortex", "corpora.json");
}
function readRegistry(file) {
  let text;
  try {
    text = fs9.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw new SetupError("corrupt-registry", `Cannot read ${file} (${e.code ?? "error"}); nothing was changed.`);
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new SetupError("corrupt-registry", `${file} is not valid JSON (${e.message}); it was left untouched. Fix or move it, then try again.`);
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new SetupError("corrupt-registry", `${file} is not a JSON object; it was left untouched.`);
  const d = doc;
  if (d.corpora !== void 0 && !Array.isArray(d.corpora)) throw new SetupError("corrupt-registry", `${file} has a "corpora" value that is not a list; it was left untouched.`);
  return d;
}
async function locked(store, id, o, fn) {
  try {
    return await withLibraryLock(store, id, fn, o);
  } catch (e) {
    if (e instanceof LibraryBusyError) throw new SetupError("busy", e.message);
    throw e;
  }
}
var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
async function withLock(file, fn) {
  const lock = file + ".lock";
  fs9.mkdirSync(path9.dirname(file), { recursive: true });
  let fd = -1;
  const until = Date.now() + 5e3;
  for (; ; ) {
    try {
      fd = fs9.openSync(lock, "wx");
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw new SetupError("write-failed", `Cannot lock ${file} (${e.code ?? "error"}).`);
      try {
        if (Date.now() - fs9.statSync(lock).mtimeMs > 3e4) {
          fs9.unlinkSync(lock);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() > until) throw new SetupError("write-failed", `${file} is being changed by another process (lock ${lock}); try again in a moment.`);
      await sleep2(25);
    }
  }
  try {
    return await fn();
  } finally {
    try {
      fs9.closeSync(fd);
    } catch {
    }
    try {
      fs9.unlinkSync(lock);
    } catch {
    }
  }
}
function writeAtomic(file, doc) {
  let target = file;
  try {
    if (fs9.lstatSync(file).isSymbolicLink()) target = fs9.realpathSync(file);
  } catch {
  }
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const fd = fs9.openSync(tmp, "w", 420);
    try {
      fs9.writeFileSync(fd, JSON.stringify(doc, null, 2) + "\n");
      fs9.fsyncSync(fd);
    } finally {
      fs9.closeSync(fd);
    }
    fs9.renameSync(tmp, target);
  } catch (e) {
    try {
      fs9.unlinkSync(tmp);
    } catch {
    }
    throw new SetupError("write-failed", `Could not write ${file} (${e.code ?? e.message}); nothing was changed.`);
  }
}
async function updateRegistry(file, mutate) {
  return withLock(file, () => {
    const next = mutate(readRegistry(file));
    if (!next) return false;
    writeAtomic(file, next);
    return true;
  });
}
var cfgOf = (o) => restrictConfig(o.config ?? loadConfig(o.env ?? process.env, o.cwd ?? process.cwd(), o.builtinDir), o.allowedCorpora);
var capText = () => `${MAX_CANDIDATE_FILES.toLocaleString("en-US")} files or ${Math.round(MAX_CANDIDATE_BYTES / 1024 / 1024)} MB of text`;
async function countChunks(files) {
  let n = 0;
  let t = Date.now();
  for (const f of files) {
    if (isExtractExt(path9.extname(f))) continue;
    let raw = "";
    try {
      raw = fs9.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    n += chunkText(f, raw, path9.extname(f).toLowerCase(), void 0, { hygiene: true }).length;
    if (Date.now() - t >= 20) {
      await new Promise((r) => setImmediate(r));
      t = Date.now();
    }
  }
  return n;
}
async function addCorpus(o) {
  const env = o.env ?? process.env;
  const t0 = Date.now();
  needWritable(env, "add a corpus", o.allowedCorpora !== void 0);
  const scope = o.scope === "project" ? "project" : "global";
  const root = validateRoot(o.path, { ...o.cwd ? { cwd: o.cwd } : {}, env });
  const cfg = cfgOf(o);
  const taken = cfg.corpora.map((c) => c.id);
  const existing = cfg.corpora.find((c) => !c.builtin && c.root && same(canon(c.root), root));
  if (existing) throw new SetupError("already-added", `${root} is already set up as "${existing.id}". Use refresh to re-index it, or remove it first. To change which file types it reads (for example to add .docx, .xlsx or .pdf): nexus-librarian remove ${existing.id}, then add the folder again with --id ${existing.id} --ext <list>; only the index is rebuilt, the documents are never touched.`);
  let id;
  if (o.id !== void 0 && String(o.id).trim()) {
    id = String(o.id).trim().toLowerCase();
    if (!ID_RE.test(id)) throw new SetupError("bad-argument", `"${o.id}" is not a usable id (letters, digits, . _ - ; at most 63 characters).`);
    if (id === BUILTIN_CORPUS_ID) throw new SetupError("id-in-use", `"${BUILTIN_CORPUS_ID}" is the built-in nexus-cortex documentation; choose another id.`);
    if (taken.some((x) => x.toLowerCase() === id)) throw new SetupError("id-in-use", `The id "${id}" is already used by another corpus; choose another id.`);
  } else id = deriveId(root, taken);
  const title = cleanText(o.title ?? "", 120) || path9.basename(root) || id;
  const extensions = normalizeExtensions(o.extensions);
  const userExclude = normalizeExcludes(o.exclude);
  const exclude = [.../* @__PURE__ */ new Set([...DEFAULT_EXCLUDES, ...userExclude])];
  const registry = registryPath(scope, root, env);
  const scan = scanDirectory(root, { extensions, exclude: userExclude, enforceCaps: o.force !== true });
  const extractable = scan.extractable;
  const cwdHere = canon(o.cwd ?? process.cwd());
  const coversHere = o.everywhere === true || scope === "global" && inside2(root, cwdHere);
  const fromHere = coversHere ? void 0 : { cwd: cwdHere, searches: resolveScope(cfg, cwdHere).corpora.map((c) => c.id) };
  const base = { id, title, root, scope, registry, extensions, exclude, gitWorkTree: scan.gitWorkTree, skipped: scan.skipped, otherTypes: scan.otherTypes, extractable, everywhere: o.everywhere === true, ...fromHere ? { fromHere } : {} };
  if (o.dryRun) {
    if (scan.overCap) return { ...base, dryRun: true, files: scan.files.length, chunks: 0, bytes: scan.bytes, ms: Date.now() - t0, overCap: `${scan.overCap} (limit ${capText()}); a real add needs force` };
    const chunks = await countChunks(scan.files);
    return { ...base, dryRun: true, files: scan.files.length, chunks, bytes: scan.bytes, ms: Date.now() - t0 };
  }
  if (scan.overCap) throw new SetupError("too-large", `${root} holds ${scan.overCap} \u2014 over the limit of ${capText()}. Nothing was added. Narrow it (a sub-folder, or --exclude), or confirm with force.`);
  if (!scan.files.length && o.force !== true) throw new SetupError("bad-argument", `NOTHING TO INDEX: ${root} holds no ${extensions.join(" ")} files that can be indexed (${scan.skipped.ignored} ignored, ${scan.skipped.secretLike} secret-looking, ${scan.skipped.tooLarge} too large). ${formatOtherTypes(scan.otherTypes, extensions) ? formatOtherTypes(scan.otherTypes, extensions) + ". " : ""}Nothing was added; no empty library was registered (use --force to register it anyway).`);
  readRegistry(registry);
  const entry = { id, title, paths: [root], root, ...o.everywhere ? { everywhere: true } : {}, extensions, exclude, addedAt: (/* @__PURE__ */ new Date()).toISOString() };
  const store = storeRoot(cfg, env);
  const indexDir = path9.dirname(indexPath(store, id));
  const hadIndex = fs9.existsSync(indexDir);
  let idx;
  let extraction;
  let metadata = null;
  let pdfCopy = null;
  let graph = null;
  try {
    await locked(store, id, { env }, async () => {
      if (scan.files.some((f) => isExtractExt(path9.extname(f)))) extraction = await extractCorpus(entry, store, o.onProgress ? { onProgress: o.onProgress } : {});
      idx = await buildIndexAsync(entry, store);
      metadata = await metaCorpus(entry, cfg, store);
      pdfCopy = await pdfCopyCorpus(entry, cfg, store, { env, ...o.onPdfCopyProgress ? { onProgress: o.onPdfCopyProgress } : {} });
      graph = await graphCorpus(entry, cfg, store, env);
    });
  } catch (e) {
    if (e instanceof SetupError && e.code === "busy") throw e;
    if (!hadIndex) fs9.rmSync(indexDir, { recursive: true, force: true });
    throw new SetupError("write-failed", `Could not build the index (${e.message}); nothing was registered.`);
  }
  try {
    await updateRegistry(registry, (doc) => {
      const list = doc.corpora ?? [];
      if (list.some((x) => x && typeof x === "object" && String(x.id ?? "").toLowerCase() === id.toLowerCase())) throw new SetupError("id-in-use", `The id "${id}" was just taken in ${registry}; try again.`);
      return { ...doc, corpora: [...list, entry] };
    });
  } catch (e) {
    if (!hadIndex) fs9.rmSync(indexDir, { recursive: true, force: true });
    resetCaches();
    throw e;
  }
  return { ...base, dryRun: false, files: scan.files.length, chunks: idx.chunks.length, bytes: scan.bytes, ms: Date.now() - t0, ...extraction && extraction.total ? { extraction } : {}, ...metadata ? { metadata } : {}, ...pdfCopy ? { pdfCopy } : {}, ...graph ? { graph } : {} };
}
async function removeCorpus(id, o = {}) {
  const env = o.env ?? process.env;
  const cwd = o.cwd ?? process.cwd();
  needWritable(env, "remove a corpus", o.allowedCorpora !== void 0);
  const want = String(id ?? "").trim().toLowerCase();
  if (!want) throw new SetupError("bad-argument", "A corpus id is required.");
  const removedFrom = [];
  for (const file of configFiles(env, cwd)) {
    let doc;
    try {
      doc = readRegistry(file);
    } catch {
      continue;
    }
    const has = (doc.corpora ?? []).some((x) => x && typeof x === "object" && String(x.id ?? "").toLowerCase() === want);
    if (!has) continue;
    await updateRegistry(file, (d) => ({ ...d, corpora: (d.corpora ?? []).filter((x) => !(x && typeof x === "object" && String(x.id ?? "").toLowerCase() === want)) }));
    removedFrom.push(file);
  }
  if (!removedFrom.length) {
    if (want === BUILTIN_CORPUS_ID) throw new SetupError("builtin", `"${BUILTIN_CORPUS_ID}" is the built-in nexus-cortex documentation and cannot be removed. To switch it off, put "builtin": false at the top level of ${registryPath("global", "", env)}.`);
    const known = cfgOf(o).corpora.map((c) => c.id).join(", ") || "(none)";
    throw new SetupError("not-found", `No corpus "${id}" is registered. Known: ${known}.`);
  }
  let indexDeleted = false;
  if (o.deleteIndex) {
    const store = storeRoot(cfgOf(o), env);
    const dir = path9.dirname(indexPath(store, want));
    if (path9.dirname(path9.resolve(dir)) === path9.resolve(store) && fs9.existsSync(dir)) {
      fs9.rmSync(dir, { recursive: true, force: true });
      indexDeleted = true;
    }
  }
  resetCaches();
  return { id: want, removedFrom, indexDeleted };
}
async function refreshCorpus(id, o = {}) {
  const env = o.env ?? process.env;
  needWritable(env, "refresh an index");
  const cfg = cfgOf(o);
  const want = id ? String(id).trim().toLowerCase() : "";
  const targets = want ? cfg.corpora.filter((c) => c.id.toLowerCase() === want) : cfg.corpora;
  if (want && !targets.length) throw new SetupError("not-found", `No corpus "${id}" is registered. Known: ${cfg.corpora.map((c) => c.id).join(", ") || "(none)"}.`);
  const store = storeRoot(cfg, env);
  const out = [];
  for (const c of targets) {
    const t0 = Date.now();
    try {
      out.push(await locked(store, c.id, { env, ...o.onLockWait ? { onWait: o.onLockWait } : {} }, async () => {
        let skipped;
        let otherTypes;
        if (c.root) {
          let isDir = false;
          try {
            isDir = fs9.statSync(c.root).isDirectory();
          } catch {
          }
          if (!isDir) throw new SetupError("bad-path", `${c.root} no longer exists or is not a directory.`);
          const scan = scanDirectory(c.root, { extensions: c.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: c.exclude ?? [], enforceCaps: o.force !== true, ...c.extract ? { extract: c.extract } : {} });
          if (scan.overCap) throw new SetupError("too-large", `${c.root} now holds ${scan.overCap} \u2014 over the limit of ${capText()}; confirm with force.`);
          skipped = scan.skipped;
          otherTypes = scan.otherTypes;
        }
        const ex = await extractCorpus(c, store, o.force ? { force: true } : {});
        const idx = await buildIndexAsync(c, store);
        const mx = await metaCorpus(c, cfg, store, o.force ? { force: true } : {});
        const pc = await pdfCopyCorpus(c, cfg, store, { env, ...o.force ? { force: true } : {}, ...o.onPdfCopyProgress ? { onProgress: o.onPdfCopyProgress } : {} });
        const ixAt = () => {
          try {
            return fs9.statSync(indexPath(store, c.id)).mtimeMs;
          } catch {
            return 0;
          }
        };
        const ixBefore = ixAt();
        const pr = await pageReadCorpus(c, cfg, store, { env, ...o.force ? { force: true } : {}, ...o.onPageReadProgress ? { onProgress: o.onPageReadProgress } : {} });
        const chunksNow = ixAt() !== ixBefore ? (await buildIndexAsync(c, store)).chunks.length : idx.chunks.length;
        const gx = await graphCorpus(c, cfg, store, env, o.force ? { force: true } : {});
        return { ...gx ? { graph: gx } : {}, ...ex.total ? { extraction: ex } : {}, ...mx ? { metadata: mx } : {}, ...pc ? { pdfCopy: pc } : {}, ...pr ? { pageRead: pr } : {}, id: c.id, ...c.root ? { root: c.root } : {}, files: idx.reused + idx.reparsed, chunks: chunksNow, reparsed: idx.reparsed, reused: idx.reused, removed: idx.removed, ms: Date.now() - t0, ...skipped ? { skipped } : {}, ...otherTypes ? { otherTypes } : {} };
      }));
    } catch (e) {
      if (want) throw e;
      out.push({ id: c.id, files: 0, chunks: 0, reparsed: 0, reused: 0, removed: 0, ms: Date.now() - t0, error: e.message });
    }
  }
  return out;
}
function describeScope(cwd = process.cwd(), o = {}) {
  const cfg = cfgOf({ ...o, cwd });
  const scope = resolveScope(cfg, cwd);
  const ids = new Set(scope.corpora.map((c) => c.id));
  const corpora = cfg.corpora.map((c) => ({ id: c.id, title: c.title ?? c.id, ...c.root ? { root: c.root } : {}, ...c.builtin ? { builtin: true } : {}, ...c.everywhere ? { everywhere: true } : {}, inScope: ids.has(c.id) }));
  const out = corpora.filter((c) => !c.inScope).map((c) => c.id + (c.builtin ? " (built-in)" : ""));
  const lead = scope.reason === "directory" ? `From ${cwd}, a question searches: ${scope.corpora.map((c) => c.id).join(", ")}.` : scope.reason === "all" ? "All of your corpora." : scope.corpora.length ? `None of your corpora covers ${cwd}, so a question searches only the built-in docs.` : `None of your corpora covers ${cwd}, and there are no built-in docs: a question has nothing to search.`;
  const reach = out.length ? ` Not searched from here: ${out.join(", ")} (out of scope: --all, --corpus <id>${out.some((x) => !x.endsWith("(built-in)")) ? ", or nexus-librarian scope <id> --everywhere" : ""}).` : "";
  return { cwd, reason: scope.reason, corpora, message: lead + reach };
}
async function setCorpusScope(id, everywhere, o = {}) {
  const env = o.env ?? process.env;
  const cwd = o.cwd ?? process.cwd();
  needWritable(env, "change where a corpus is searched from", o.allowedCorpora !== void 0);
  const want = String(id ?? "").trim().toLowerCase();
  if (!want) throw new SetupError("bad-argument", "A corpus id is required.");
  const cfg = cfgOf(o);
  const known = cfg.corpora.find((c) => c.id.toLowerCase() === want);
  if (known?.builtin && !cfg.corpora.some((c) => c.id === known.id && !c.builtin)) throw new SetupError("builtin", `"${BUILTIN_CORPUS_ID}" is the built-in nexus-cortex documentation: it is searched only when none of your own libraries covers the directory, or when you name it with --corpus.`);
  if (!known) throw new SetupError("not-found", `No corpus "${id}" is registered. Known: ${cfg.corpora.map((c) => c.id).join(", ") || "(none)"}.`);
  if (!known.root) {
    if (everywhere) return { id: known.id, everywhere: true, changed: false, registry: [], message: `"${known.id}" is already searched from every directory (it was written by hand and has no folder to be limited to).` };
    throw new SetupError("bad-argument", `"${known.id}" has no folder of its own (it was written by hand), so it is always searched from every directory. To limit it, add the folder again with: nexus-librarian add <dir> (and remove this entry).`);
  }
  const edited = [];
  let changed = false;
  for (const file of configFiles(env, cwd)) {
    let doc;
    try {
      doc = readRegistry(file);
    } catch {
      continue;
    }
    const idx = (doc.corpora ?? []).findIndex((x) => x && typeof x === "object" && String(x.id ?? "").toLowerCase() === want);
    if (idx < 0) continue;
    const did = await updateRegistry(file, (d) => {
      const list = [...d.corpora ?? []];
      const cur = { ...list[idx] };
      if (cur.everywhere === true === everywhere) return null;
      if (everywhere) cur.everywhere = true;
      else delete cur.everywhere;
      list[idx] = cur;
      return { ...d, corpora: list };
    });
    edited.push(file);
    if (did) changed = true;
  }
  if (!edited.length) throw new SetupError("not-found", `No registry file lists "${id}".`);
  resetCaches();
  const where = everywhere ? `"${known.id}" is now searched from every directory.` : `"${known.id}" is now searched only from inside ${known.root}.`;
  return { id: known.id, everywhere, changed, ...known.root ? { root: known.root } : {}, registry: edited, message: changed ? where : `${where.replace("is now", "is already")} (nothing to change)` };
}
var mb = (n) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
function formatSetupSummary(s) {
  const k = s.skipped;
  const skippedText = `${k.ignored} ignored, ${k.secretLike} secret-looking, ${k.tooLarge} over ${Math.round(MAX_FILE_BYTES / 1e6)} MB${k.sourceTooLarge ? `, ${k.sourceTooLarge} documents over the source size limit` : ""}${k.symlinks ? `, ${k.symlinks} symlinks` : ""}${k.unreadable ? `, ${k.unreadable} unreadable` : ""}`;
  const head = s.dryRun ? `Preview (nothing written): ${s.root} would become corpus "${s.id}"` : `Added corpus "${s.id}" from ${s.root}`;
  const lines = [head, `  ${s.files}${s.overCap ? "+" : ""} files, ${s.overCap ? "?" : s.chunks} passages, ${mb(s.bytes)}   (types ${s.extensions.join(" ")}${s.gitWorkTree ? "; git ignore rules applied" : ""})`, `  skipped: ${skippedText}`];
  if (s.overCap) lines.push(`  OVER THE LIMIT: ${s.overCap}`);
  lines.push(s.dryRun ? `  would register in ${s.registry} (${s.scope})` : `  registered in ${s.registry} (${s.scope}) in ${s.ms} ms`);
  const ex = Object.entries(s.extractable ?? {}).sort((a, b) => b[1] - a[1]).map(([x, n]) => `${n} ${x}`).join(", ");
  if (ex) lines.push(s.dryRun ? `  document files to extract: ${ex} (read once, on add or by nexus-librarian index; text only, no OCR: a scanned PDF page without a text layer is not indexed)` : `  document files: ${ex}`);
  if (s.extraction) lines.push(`  ${formatExtractSummary(s.extraction)}`);
  if (s.metadata) lines.push(`  ${formatMetaSummary(s.metadata).split("\n").join("\n  ")}`);
  if (s.pdfCopy) lines.push(`  ${formatPdfCopySummary(s.pdfCopy).split("\n").join("\n  ")}`);
  if (s.graph) lines.push(`  ${formatGraphSummary(s.id, s.graph).split("\n").join("\n  ")}`);
  const ot = formatOtherTypes(s.otherTypes, s.extensions);
  if (ot) lines.push(`  ${ot}`);
  if (s.files === 0 && !s.overCap) lines.push(`  NOTHING TO INDEX: this folder holds no ${s.extensions.join(" ")} files${Object.keys(s.otherTypes).length ? " (every file in it is of an unsupported type, listed above)" : ""}. ${s.dryRun ? "A real add would be refused" : "The library was registered empty because of --force"}${s.dryRun ? " (exit code 3); nothing is registered unless you use --force." : "."}`);
  lines.push(...scopeNote(s));
  return lines.join("\n");
}
function formatOtherTypes(t, readTypes = SETUP_DEFAULT_EXTENSIONS) {
  const e = Object.entries(t ?? {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (!e.length) return "";
  const shown = e.slice(0, 6).map(([x, n]) => `${n} ${x}`).join(", ") + (e.length > 6 ? `, \u2026 +${e.length - 6} more types` : "");
  const readable = e.some(([x]) => isExtractExt(x) && ![".doc", ".xls", ".ppt", ".pptx"].includes(x));
  const legacy = e.some(([x]) => [".doc", ".xls", ".ppt", ".pptx", ".odt"].includes(x));
  const hint = [readable ? "Word, Excel, PDF and CSV files are read when their type is listed: add it with --ext, for example --ext .md,.txt,.docx,.pdf" : "", legacy ? "legacy Office, PowerPoint and OpenDocument files are not read: save them as .docx, .xlsx or .pdf" : ""].filter(Boolean).join("; ");
  return `not indexed \u2014 unsupported type: ${shown}; this version reads ${readTypes.join(" ")}${hint ? ` (${hint})` : ""}`;
}
function scopeNote(s) {
  const tense = s.dryRun ? "would be searched from" : "searched from";
  const here = s.fromHere ? ` \u2014 from ${s.fromHere.cwd} a question ${s.fromHere.searches.length ? `still searches: ${s.fromHere.searches.join(", ")}` : "searches nothing yet"}` : "";
  if (s.everywhere) return [`  ${tense}: every directory (added with --everywhere)`, `  to limit it to this folder: nexus-librarian scope ${s.id} --local`];
  if (s.scope === "project") return [`  ${tense}: only when you work from ${s.root} itself (it is registered in that folder's own .cortex/corpora.json)${here}`, `  from elsewhere: re-add it with --everywhere (not --project), or name it per question with --corpus ${s.id}`];
  return [`  ${tense}: only from inside ${s.root} (a question asked from another directory skips it)${here}`, `  from elsewhere: --everywhere at add time (or later: nexus-librarian scope ${s.id} --everywhere), --corpus ${s.id} for one question, or --all`];
}
function formatRefresh(r) {
  const ot = formatOtherTypes(r.otherTypes, SETUP_DEFAULT_EXTENSIONS);
  return r.error ? `${r.id}: FAILED \u2014 ${r.error}` : `${r.id}: ${r.chunks} passages in ${r.files} files (${r.reparsed} re-read, ${r.reused} unchanged, ${r.removed} gone) in ${r.ms} ms${r.extraction ? `
  ${formatExtractSummary(r.extraction)}` : ""}${r.metadata ? `
  ${formatMetaSummary(r.metadata).split("\n").join("\n  ")}` : ""}${r.pdfCopy ? `
  ${formatPdfCopySummary(r.pdfCopy).split("\n").join("\n  ")}` : ""}${r.pageRead ? `
  ${formatPageReadSummary(r.pageRead).split("\n").join("\n  ")}` : ""}${r.graph ? `
  ${formatGraphSummary(r.id, r.graph).split("\n").join("\n  ")}` : ""}${ot ? `
  ${ot}` : ""}`;
}
function formatScope(d) {
  return [d.message, ...d.corpora.map((c) => c.sensitive ? `  ${c.inScope ? "*" : " "} ${c.id}  sensitive` : `  ${c.inScope ? "*" : " "} ${c.id}${c.builtin ? " (built-in)" : ""}${c.root ? `  ${c.root}` : ""}${c.everywhere ? "  (searched from every directory)" : c.root && !c.builtin ? "  (only from inside that folder)" : !c.root && !c.builtin ? "  (hand-written entry: searched from every directory)" : ""}`)].join("\n");
}
function formatScopeChange(r) {
  return r.message + (r.registry.length ? `
  registry: ${r.registry.join(", ")}` : "");
}

export {
  VERSION,
  extractCorpus,
  formatExtractSummary,
  metaCorpus,
  formatMetaSummary,
  metaUnread,
  formatUnread,
  metaReport,
  formatMetaReport,
  installPlaces,
  findSoffice,
  sofficeVersion,
  converterEnv,
  BATCH_MAX,
  convertToPdf,
  convertMany,
  METRIC_COMPATIBLE,
  NO_FREE_EQUIVALENT,
  fontNamesOfDocx,
  resolveFont,
  isResolved,
  fontReport,
  formatFontReportLines,
  formatFontReport,
  pdfFontNames,
  embeddedStandsFor,
  readPdfPages,
  canReadPdf,
  normalizeForMatch,
  tokenize,
  mapPassagesToPages,
  pdfCopyCorpus,
  formatPdfCopySummary,
  pdfCopyReport,
  formatPdfCopyReport,
  isConnectionLevel,
  PageReadError,
  PAGE_MAX_TOKENS,
  askPage,
  probeEndpoint,
  NO_RASTERISER,
  findPdftoppm,
  pdftoppmVersion,
  RenderError,
  pngSize,
  renderPage,
  pdfNoTextPages,
  PAGE_MAX_ATTEMPTS,
  pageReadDir,
  readPageFile,
  NO_REPLY,
  cleanPageText,
  ocrSection,
  mergeOcrPages,
  stripOcrPages,
  pageReadCorpus,
  formatPageReadSummary,
  pageReadPlan,
  formatPageReadPlan,
  pageReadReport,
  probeVisionReport,
  formatVisionReport,
  LOCK_FILE,
  STALE_MS,
  HEARTBEAT_MS,
  DEFAULT_LOCK_WAIT_SEC,
  lockPath,
  LibraryBusyError,
  lockWaitSec,
  acquireLibraryLock,
  withLibraryLock,
  SetupError,
  isReadOnly,
  REFUSED_PATHS,
  validateRoot,
  deriveId,
  registryPath,
  addCorpus,
  removeCorpus,
  refreshCorpus,
  describeScope,
  setCorpusScope,
  formatSetupSummary,
  formatOtherTypes,
  scopeNote,
  formatRefresh,
  formatScope,
  formatScopeChange
};
//# sourceMappingURL=chunk-BUYJFYIF.js.map
