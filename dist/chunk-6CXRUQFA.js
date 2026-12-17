import {
  BUILTIN_CORPUS_ID,
  LOC_RULE_VERSION,
  META_FILE_VERSION,
  buildIndexAsync,
  chunkText,
  configFiles,
  forgetIndex,
  forgetMetaView,
  indexPath,
  isInside,
  listFiles,
  loadConfig,
  metaPath,
  metaSrcPath,
  readIndexFile,
  readMetaFile,
  readSrcFile,
  resetCaches,
  resolveScope,
  restrictConfig,
  storeRoot,
  writeIndexFile,
  writePrivateJson
} from "./chunk-MYCOTHX3.js";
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
} from "./chunk-5NNZE6JE.js";
import {
  isExtractExt,
  resolveExtractConfig
} from "./chunk-5BM2ABLE.js";

// src/version.ts
var VERSION = "0.5.0";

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
  const list = listFiles(corpus);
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
  const reg = await import("./registry-V5FB2XHL.js");
  const { extractFile } = await import("./extract-56EDSJLS.js");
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
  const { SidecarReader, readSource } = await import("./metaSource-D36SD3SD.js");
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
    const { meta, found } = interpretSources(rm, { sidecar: side.obj, ...src?.header ? { header: src.header } : {}, ...src?.page1 ? { page1: src.page1 } : {} });
    metaPerf.interpretations++;
    made++;
    docs[f] = { key, sig, found, meta };
  }
  const same2 = !!prev && prev.cfg === rm.sig && Object.keys(prev.docs).length === Object.keys(docs).length && Object.keys(docs).every((f) => prev.docs[f] !== void 0);
  if (made > 0 || !same2) {
    const file = { version: META_FILE_VERSION, corpus: corpus.id, builtAt: Date.now(), cfg: rm.sig, docs };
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
function metaReport(cfg, corpus, store, documents) {
  const rm = resolveMetadata(cfg, corpus);
  if (!rm) return void 0;
  const mf = readMetaFile(metaPath(store, corpus.id), corpus.id);
  const e = Object.values(mf?.docs ?? {});
  const read = Math.min(documents, e.filter((x) => x.found).length);
  const withPlaceholders = Math.min(read, e.filter((x) => x.meta.placeholders.length > 0).length);
  return { documents, read, withPlaceholders, withoutBlock: Math.max(0, documents - read), ...!mf || mf.cfg !== rm.sig ? { outOfDate: true } : {}, ...rm.problems.length ? { problems: rm.problems.slice(0, 10) } : {} };
}
function formatMetaReport(id, r) {
  return `metadata: ${r.read} of ${r.documents} documents have a header block (${r.withPlaceholders} with placeholders, ${r.withoutBlock} without a block)${r.outOfDate ? `; not read with the current settings: run nexus-librarian index ${id}` : ""}${r.problems?.length ? `
${r.problems.map((p) => `  metadata: ${p}`).join("\n")}` : ""}`;
}

// src/setup.ts
import fs3 from "node:fs";
import os from "node:os";
import path3 from "node:path";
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
var homeDir = (env) => env.CORTEX_HOME || env.HOME || os.homedir();
var canon = (p) => {
  try {
    return fs3.realpathSync(p);
  } catch {
    return path3.resolve(p);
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
var HOME_SENSITIVE = [".ssh", ".gnupg", ".aws", ".kube", ".docker", ".azure", ".password-store", path3.join(".config", "gcloud"), ".cortex"];
function refusalFor(real, homes) {
  if (path3.parse(real).root === real) return "that is the filesystem root: far too broad (it would index the whole machine). Pick the folder that holds the documents.";
  for (const h of homes) {
    if (same(h, real)) return "that is your home directory itself: too broad and full of private files. Pick a folder inside it, for example the one that holds the documents.";
    if (inside2(real, h)) return "that directory contains your home directory: too broad. Pick the folder that holds the documents.";
  }
  const underHome = homes.some((h) => inside2(h, real));
  for (const h of homes) for (const s of HOME_SENSITIVE) {
    if (inside2(path3.join(h, s), real)) return `${path3.join("~", s)} holds credentials or the harness's own data; it is never indexed.`;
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
  if (p === "~" || p.startsWith("~/") || p.startsWith("~" + path3.sep)) p = path3.join(homeDir(env), p.slice(1));
  const abs = path3.resolve(cwd, p);
  let real;
  try {
    real = fs3.realpathSync(abs);
  } catch (e) {
    throw new SetupError("bad-path", e.code === "ENOENT" ? `${abs} does not exist.` : `${abs} cannot be read (${e.code ?? "error"}).`);
  }
  let st;
  try {
    st = fs3.statSync(real);
  } catch {
    throw new SetupError("bad-path", `${real} cannot be read.`);
  }
  if (!st.isDirectory()) throw new SetupError("bad-path", `${real} is not a directory. Give the folder that holds the documents.`);
  try {
    fs3.accessSync(real, fs3.constants.R_OK | fs3.constants.X_OK);
    fs3.readdirSync(real);
  } catch {
    throw new SetupError("bad-path", `${real} is not readable by this user.`);
  }
  const homes = [.../* @__PURE__ */ new Set([canon(homeDir(env)), canon(os.homedir())])];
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
  const base = kebab(path3.basename(root));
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
  return scope === "project" ? path3.join(root, ".cortex", "corpora.json") : path3.join(homeDir(env), ".cortex", "corpora.json");
}
function readRegistry(file) {
  let text;
  try {
    text = fs3.readFileSync(file, "utf8");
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
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withLock(file, fn) {
  const lock = file + ".lock";
  fs3.mkdirSync(path3.dirname(file), { recursive: true });
  let fd = -1;
  const until = Date.now() + 5e3;
  for (; ; ) {
    try {
      fd = fs3.openSync(lock, "wx");
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw new SetupError("write-failed", `Cannot lock ${file} (${e.code ?? "error"}).`);
      try {
        if (Date.now() - fs3.statSync(lock).mtimeMs > 3e4) {
          fs3.unlinkSync(lock);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() > until) throw new SetupError("write-failed", `${file} is being changed by another process (lock ${lock}); try again in a moment.`);
      await sleep(25);
    }
  }
  try {
    return await fn();
  } finally {
    try {
      fs3.closeSync(fd);
    } catch {
    }
    try {
      fs3.unlinkSync(lock);
    } catch {
    }
  }
}
function writeAtomic(file, doc) {
  let target = file;
  try {
    if (fs3.lstatSync(file).isSymbolicLink()) target = fs3.realpathSync(file);
  } catch {
  }
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const fd = fs3.openSync(tmp, "w", 420);
    try {
      fs3.writeFileSync(fd, JSON.stringify(doc, null, 2) + "\n");
      fs3.fsyncSync(fd);
    } finally {
      fs3.closeSync(fd);
    }
    fs3.renameSync(tmp, target);
  } catch (e) {
    try {
      fs3.unlinkSync(tmp);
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
    if (isExtractExt(path3.extname(f))) continue;
    let raw = "";
    try {
      raw = fs3.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    n += chunkText(f, raw, path3.extname(f).toLowerCase()).length;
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
  const title = cleanText(o.title ?? "", 120) || path3.basename(root) || id;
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
  const indexDir = path3.dirname(indexPath(store, id));
  const hadIndex = fs3.existsSync(indexDir);
  let idx;
  let extraction;
  let metadata = null;
  try {
    if (scan.files.some((f) => isExtractExt(path3.extname(f)))) extraction = await extractCorpus(entry, store, o.onProgress ? { onProgress: o.onProgress } : {});
    idx = await buildIndexAsync(entry, store);
    metadata = await metaCorpus(entry, cfg, store);
  } catch (e) {
    if (!hadIndex) fs3.rmSync(indexDir, { recursive: true, force: true });
    throw new SetupError("write-failed", `Could not build the index (${e.message}); nothing was registered.`);
  }
  try {
    await updateRegistry(registry, (doc) => {
      const list = doc.corpora ?? [];
      if (list.some((x) => x && typeof x === "object" && String(x.id ?? "").toLowerCase() === id.toLowerCase())) throw new SetupError("id-in-use", `The id "${id}" was just taken in ${registry}; try again.`);
      return { ...doc, corpora: [...list, entry] };
    });
  } catch (e) {
    if (!hadIndex) fs3.rmSync(indexDir, { recursive: true, force: true });
    resetCaches();
    throw e;
  }
  return { ...base, dryRun: false, files: scan.files.length, chunks: idx.chunks.length, bytes: scan.bytes, ms: Date.now() - t0, ...extraction && extraction.total ? { extraction } : {}, ...metadata ? { metadata } : {} };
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
    const dir = path3.dirname(indexPath(store, want));
    if (path3.dirname(path3.resolve(dir)) === path3.resolve(store) && fs3.existsSync(dir)) {
      fs3.rmSync(dir, { recursive: true, force: true });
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
      let skipped;
      let otherTypes;
      if (c.root) {
        let isDir = false;
        try {
          isDir = fs3.statSync(c.root).isDirectory();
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
      out.push({ ...ex.total ? { extraction: ex } : {}, ...mx ? { metadata: mx } : {}, id: c.id, ...c.root ? { root: c.root } : {}, files: idx.reused + idx.reparsed, chunks: idx.chunks.length, reparsed: idx.reparsed, reused: idx.reused, removed: idx.removed, ms: Date.now() - t0, ...skipped ? { skipped } : {}, ...otherTypes ? { otherTypes } : {} });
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
  ${formatMetaSummary(r.metadata).split("\n").join("\n  ")}` : ""}${ot ? `
  ${ot}` : ""}`;
}
function formatScope(d) {
  return [d.message, ...d.corpora.map((c) => `  ${c.inScope ? "*" : " "} ${c.id}${c.builtin ? " (built-in)" : ""}${c.root ? `  ${c.root}` : ""}${c.everywhere ? "  (searched from every directory)" : c.root && !c.builtin ? "  (only from inside that folder)" : !c.root && !c.builtin ? "  (hand-written entry: searched from every directory)" : ""}`)].join("\n");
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
  metaReport,
  formatMetaReport,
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
//# sourceMappingURL=chunk-6CXRUQFA.js.map
