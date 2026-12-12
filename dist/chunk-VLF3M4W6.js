import {
  locForLine,
  locForRange
} from "./chunk-QNEDIRYQ.js";

// src/config.ts
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// src/extractFormats.ts
var EXTRACT_EXTENSIONS = [".docx", ".docm", ".dotx", ".dotm", ".xlsx", ".xlsm", ".xltx", ".xltm", ".pdf", ".csv", ".tsv"];
var REPORT_ONLY_EXTENSIONS = [".doc", ".xls", ".ppt", ".pptx"];
function formatOfExt(ext) {
  const e = ext.toLowerCase();
  if ([".docx", ".docm", ".dotx", ".dotm"].includes(e)) return "docx";
  if ([".xlsx", ".xlsm", ".xltx", ".xltm"].includes(e)) return "xlsx";
  if (e === ".pdf") return "pdf";
  if (e === ".csv" || e === ".tsv") return "csv";
  return null;
}
function isExtractExt(ext) {
  const e = ext.toLowerCase();
  return EXTRACT_EXTENSIONS.includes(e) || REPORT_ONLY_EXTENSIONS.includes(e);
}
var DEFAULT_EXTRACT_SETTINGS = { maxFileMB: 100, maxPages: 400, maxTextKB: 2e3, timeoutSec: 120, concurrency: 2 };
var posNum = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : void 0;
function cleanExtractSettings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const r = raw;
  const out = {};
  for (const f of ["docx", "xlsx", "pdf", "csv"]) if (typeof r[f] === "boolean") out[f] = r[f];
  for (const n of ["maxFileMB", "maxPages", "maxTextKB", "timeoutSec", "concurrency"]) {
    const v = posNum(r[n]);
    if (v !== void 0) out[n] = v;
  }
  return out;
}
function resolveExtractConfig(corpus) {
  const s = corpus.extract ?? {};
  return {
    maxFileMB: s.maxFileMB ?? DEFAULT_EXTRACT_SETTINGS.maxFileMB,
    maxPages: s.maxPages ?? DEFAULT_EXTRACT_SETTINGS.maxPages,
    maxTextKB: s.maxTextKB ?? DEFAULT_EXTRACT_SETTINGS.maxTextKB,
    timeoutSec: s.timeoutSec ?? DEFAULT_EXTRACT_SETTINGS.timeoutSec,
    maxRows: 5e4,
    maxGroupChars: 1e3,
    concurrency: s.concurrency ?? DEFAULT_EXTRACT_SETTINGS.concurrency,
    ...s.docx !== void 0 ? { docx: s.docx } : {},
    ...s.xlsx !== void 0 ? { xlsx: s.xlsx } : {},
    ...s.pdf !== void 0 ? { pdf: s.pdf } : {},
    ...s.csv !== void 0 ? { csv: s.csv } : {}
  };
}
function formatSwitchedOff(ext, corpus) {
  const f = formatOfExt(ext);
  return f !== null && corpus.extract?.[f] === false;
}

// src/config.ts
var DEFAULT_EXTENSIONS = [".md", ".mdx", ".txt", ".rst", ".html", ".htm"];
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
function configFiles(env = process.env, cwd = process.cwd()) {
  const home = env.CORTEX_HOME || env.HOME || os.homedir();
  const files = [path.join(home, ".cortex", "corpora.json"), path.join(cwd, ".cortex", "corpora.json")];
  if (env.LIBRARIAN_CONFIG) files.push(env.LIBRARIAN_CONFIG);
  const real = (f) => {
    try {
      return fs.realpathSync(f);
    } catch {
      return path.resolve(f);
    }
  };
  return files.filter((f, i) => !files.slice(i + 1).some((g) => real(g) === real(f)));
}
var BUILTIN_CORPUS_ID = "cortex-docs";
var PACKAGE_NAME = "@nexus-cortex/librarian";
function packageDir(fromUrl = import.meta.url) {
  let dir = path.dirname(fileURLToPath(fromUrl));
  for (let i = 0; i < 6; i++) {
    try {
      if (JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).name === PACKAGE_NAME) return dir;
    } catch {
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}
function builtinCorpusDir(pkgDir = packageDir()) {
  if (!pkgDir) return null;
  const dir = path.join(pkgDir, "corpus", BUILTIN_CORPUS_ID);
  try {
    return fs.statSync(path.join(dir, "MANIFEST.json")).isFile() ? dir : null;
  } catch {
    return null;
  }
}
function builtinCorpus(dir) {
  let key = "";
  try {
    key = crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, "MANIFEST.json"))).digest("hex");
  } catch {
  }
  return { id: BUILTIN_CORPUS_ID, title: "nexus-cortex documentation", paths: [dir], extensions: [".md"], builtin: true, ...key ? { indexKey: key } : {} };
}
function loadConfig(env = process.env, cwd = process.cwd(), builtinDir = void 0) {
  const byId = /* @__PURE__ */ new Map();
  let answer2;
  let storeDir;
  let builtin;
  for (const f of configFiles(env, cwd)) {
    const c = readJson(f);
    if (!c) continue;
    for (const corpus of c.corpora ?? []) {
      if (!corpus || typeof corpus.id !== "string" || !Array.isArray(corpus.paths)) continue;
      const prose = typeof corpus.root === "string" && corpus.root ? { ...corpus.stem === void 0 ? { stem: true } : {}, ...corpus.minMass === void 0 ? { minMass: 0.35 } : {} } : {};
      const extract = cleanExtractSettings(corpus.extract);
      const { extract: _x, sensitive: _s, ...rest } = corpus;
      void _x;
      void _s;
      byId.set(corpus.id, { ...prose, ...rest, ...extract ? { extract } : {}, ...corpus.sensitive === true ? { sensitive: true } : {}, paths: corpus.paths.map((p) => path.resolve(path.dirname(f), p)), ...typeof corpus.root === "string" && corpus.root ? { root: path.resolve(path.dirname(f), corpus.root) } : {} });
    }
    if (c.answer) answer2 = { ...answer2, ...c.answer };
    if (c.storeDir) storeDir = c.storeDir;
    if (typeof c.builtin === "boolean") builtin = c.builtin;
  }
  const dir = builtin === false ? null : builtinDir === void 0 ? builtinCorpusDir() : builtinDir;
  const corpora = [...byId.values()];
  if (dir && !byId.has(BUILTIN_CORPUS_ID)) corpora.push(builtinCorpus(dir));
  return { corpora, ...answer2 ? { answer: answer2 } : {}, ...storeDir ? { storeDir } : {}, ...builtin !== void 0 ? { builtin } : {} };
}
function storeRoot(cfg, env = process.env) {
  return cfg.storeDir ?? path.join(env.CORTEX_HOME || env.HOME || os.homedir(), ".cortex", "librarian");
}

// src/chunk.ts
var MARKER_LINE = /^<!-- (?:p:(?:\d+|-)(?: ocr)?|sheet:.* range:[A-Za-z]+\d+(?::[A-Za-z]+\d+)?|truncated:.*) -->$/;
var MAX = 1200;
var MD_HEADING = /^(#{1,6})\s+(.*\S)\s*#*\s*$/;
var ADOC_HEADING = /^(={1,6})\s+(.*\S)\s*$/;
function stripHtml(src) {
  return src.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, l, t) => "\n" + "#".repeat(Number(l)) + " " + String(t).replace(/<[^>]+>/g, "") + "\n").replace(/<\/(p|div|li|tr|br)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ");
}
function chunkText(file, raw, ext = ".md", maxChars = MAX, opts = {}) {
  const src = ext === ".html" || ext === ".htm" ? stripHtml(raw) : raw;
  const lines = src.split(/\r?\n/);
  const out = [];
  const trail = [];
  let buf = [];
  let start = 1;
  let heading = "";
  const flush = (endLine) => {
    const text = buf.join("\n").trim();
    buf = [];
    if (text.length < 20) {
      start = endLine + 1;
      return;
    }
    const paras = text.split(/\n{2,}/);
    let cur = "";
    let curStart = start;
    let used = 0;
    const push = () => {
      if (cur.trim()) out.push({ id: "", file, heading, start: curStart, end: Math.min(endLine, curStart + cur.split("\n").length - 1 + (opts.src === void 0 ? used : 0)), text: cur.trim() });
    };
    for (const p of paras) {
      if (cur && cur.length + p.length + 2 > maxChars) {
        push();
        used += cur.split("\n").length + 1;
        curStart = start + used;
        cur = "";
      }
      cur = cur ? cur + "\n\n" + p : p;
    }
    push();
    start = endLine + 1;
  };
  lines.forEach((line, i) => {
    const m = (ext === ".adoc" ? ADOC_HEADING : MD_HEADING).exec(line);
    if (m) {
      flush(i);
      const depth = m[1].length;
      trail.length = depth - 1;
      trail[depth - 1] = m[2].trim();
      heading = trail.filter(Boolean).join(" \u203A ");
    }
    buf.push(line);
  });
  flush(lines.length);
  if (opts.src === void 0) return out.map((c, n) => ({ ...c, id: file + "#" + n }));
  const locs = locForLine(src);
  const srcFile = opts.src;
  const stamped = [];
  for (const c of out) {
    const text = c.text.split("\n").filter((l2) => !MARKER_LINE.test(l2)).join("\n").trim();
    if (text.length < 20) continue;
    const l = locForRange(locs, c.start, c.end);
    const loc = { ...l.page !== void 0 ? { page: l.page } : {}, ...l.pageEnd !== void 0 ? { pageEnd: l.pageEnd } : {}, ...l.headingPath?.length ? { headingPath: l.headingPath } : {}, ...l.sheet !== void 0 ? { sheet: l.sheet } : {}, ...l.range ? { range: l.range } : {}, ...l.ocr ? { ocr: true } : {}, src: srcFile };
    stamped.push({ ...c, text, loc });
  }
  return stamped.map((c, n) => ({ ...c, id: file + "#" + n }));
}

// src/bm25.ts
var STOP = /* @__PURE__ */ new Set(["is", "of", "to", "in", "on", "at", "be", "it", "as", "by", "or", "an", "do", "if", "we", "my", "me", "so", "no", "the", "and", "for", "are", "but", "not", "you", "all", "can", "was", "with", "this", "that", "from", "have", "what", "how", "does", "into", "its", "our", "out", "who", "where", "which", "when", "there", "their", "than", "then", "them", "been", "will", "would", "should", "could"]);
var MIN_MASS = Number(process.env["LIBRARIAN_MIN_MASS"] ?? 0.5);
var stemWord = (w) => {
  if (!/^[a-z]{5,}$/.test(w)) return w;
  if (w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.endsWith("sses")) return w.slice(0, -2);
  if (w.endsWith("ing") && w.length > 6) {
    const r = w.slice(0, -3);
    return /([^aeiou])\1$/.test(r) ? r.slice(0, -1) : r;
  }
  if (w.endsWith("ed") && w.length > 5) return w.slice(0, -2);
  if (w.endsWith("es") && w.length > 5 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) return w.slice(0, -1);
  return w;
};
var tokenize = (s, stem = false) => {
  const st = (w) => stem ? stemWord(w) : w;
  const out = [];
  for (const raw of s.match(/[A-Za-z0-9_][A-Za-z0-9_.-]*[A-Za-z0-9_]|[A-Za-z0-9_]/g) ?? []) {
    const whole = raw.toLowerCase();
    if (whole.length >= 2 && !STOP.has(whole)) out.push(st(whole));
    if (!/[_]|[a-z][A-Z]/.test(raw)) continue;
    for (const part of raw.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[_.-]+/)) if (part.length >= 2 && part !== whole && !STOP.has(part)) out.push(st(part));
  }
  return out;
};
var FORM_TAIL = /^(?:please\s+)?(?:answer|reply|respond|give|return|output|state|say|write|keep|be)\b[^.?!]*\b(?:only|just|one|single|short|brief|briefly|concise|word|words|sentence|sentences|number|name|yes or no|format|json)\b[^.?!]*[.!]?$/i;
function stripAnswerInstruction(query) {
  const parts = query.trim().split(/(?<=[.?!])\s+/);
  while (parts.length > 1 && FORM_TAIL.test(parts[parts.length - 1].trim())) parts.pop();
  return parts.join(" ");
}
var Bm25 = class {
  constructor(chunks, k1 = 1.2, b = 0.75, minMass = MIN_MASS, stem = false) {
    this.chunks = chunks;
    this.k1 = k1;
    this.b = b;
    this.minMass = minMass;
    this.stem = stem;
    let total = 0;
    for (const c of chunks) {
      const toks = tokenize(c.heading + " " + c.heading + " " + c.text, stem);
      const m = /* @__PURE__ */ new Map();
      for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1);
      this.tf.push(m);
      this.len.push(toks.length);
      total += toks.length;
      for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    }
    this.avg = chunks.length ? total / chunks.length : 0;
  }
  tf = [];
  len = [];
  df = /* @__PURE__ */ new Map();
  avg = 0;
  search(query, k = 10) {
    const q = [...new Set(tokenize(query, this.stem))];
    const N = this.chunks.length;
    const out = [];
    if (!N || !q.length) return out;
    const idfOf = (t) => Math.log(1 + (N - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
    const idfAll = q.reduce((a, t) => a + idfOf(t), 0);
    for (let i = 0; i < N; i++) {
      let s = 0;
      let matched = 0;
      let idfHit = 0;
      for (const t of q) {
        const f = this.tf[i].get(t);
        if (!f) continue;
        matched++;
        idfHit += idfOf(t);
        const idf = Math.log(1 + (N - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
        s += idf * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * this.len[i] / (this.avg || 1)));
      }
      if (s > 0 && (q.length < 2 || matched >= (q.length < 3 ? 1 : 2) && idfHit / idfAll >= this.minMass)) out.push({ chunk: this.chunks[i], score: s, cover: idfAll > 0 ? Math.round(idfHit / idfAll * 1e3) / 1e3 : 1 });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, k);
  }
};

// src/scan.ts
import fs2 from "node:fs";
import path2 from "node:path";
var MAX_FILE_BYTES = 2e6;
var MAX_CANDIDATE_FILES = 5e3;
var MAX_CANDIDATE_BYTES = 200 * 1024 * 1024;
var MAX_WALK_ENTRIES = 25e4;
var MAX_WALK_DEPTH = 40;
var DEFAULT_EXCLUDES = ["node_modules", ".git", "dist", "build", ".venv", "venv", "__pycache__", ".cortex"];
var LEGACY_SETUP_EXTENSIONS = [".md", ".mdx", ".txt", ".rst", ".adoc", ".html", ".htm"];
var SETUP_DEFAULT_EXTENSIONS = [...LEGACY_SETUP_EXTENSIONS, ".docx", ".xlsx", ".pdf", ".csv", ".tsv"];
var SECRET_NAME_PATTERNS = [
  /^\.env/i,
  /\.env$/i,
  /\.pem$/i,
  /\.key$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)/i,
  /^credentials/i,
  /^secrets/i,
  /^secret[.\-_]/i,
  /\.secrets?$/i,
  /\.(p12|pfx|jks|keystore|kdbx|ppk|gpg)$/i,
  /^\.(netrc|npmrc|pypirc|pgpass|htpasswd)$/i
];
function isSecretLike(basename) {
  return SECRET_NAME_PATTERNS.some((re) => re.test(basename));
}
function globToRegexSource(glob) {
  let out = "";
  let i = 0;
  while (i < glob.length) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const prevSlash = i === 0 || glob[i - 1] === "/";
        const nextSlash = glob[i + 2] === "/";
        const atEnd = i + 2 >= glob.length;
        if (prevSlash && nextSlash) {
          out += "(?:.*/)?";
          i += 3;
          continue;
        }
        if (prevSlash && atEnd) {
          out += ".*";
          i += 2;
          continue;
        }
        out += "[^/]*";
        i += 2;
        continue;
      }
      out += "[^/]*";
      i++;
      continue;
    }
    if (c === "?") {
      out += "[^/]";
      i++;
      continue;
    }
    if (c === "[") {
      const close = glob.indexOf("]", i + 2);
      if (close > i) {
        let cls = glob.slice(i + 1, close);
        if (cls[0] === "!") cls = "^" + cls.slice(1);
        out += "[" + cls.replace(/\\/g, "\\\\") + "]";
        i = close + 1;
        continue;
      }
      out += "\\[";
      i++;
      continue;
    }
    if (c === "\\" && i + 1 < glob.length) {
      out += glob[i + 1].replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
      i += 2;
      continue;
    }
    out += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    i++;
  }
  return out;
}
function compileGitignore(text) {
  const rules = [];
  for (let line of text.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    line = line.replace(/(?<!\\)\s+$/, "");
    if (!line) continue;
    let neg = false;
    if (line.startsWith("!")) {
      neg = true;
      line = line.slice(1);
    } else if (line.startsWith("\\!") || line.startsWith("\\#")) line = line.slice(1);
    let dirOnly = false;
    if (line.endsWith("/")) {
      dirOnly = true;
      line = line.slice(0, -1);
    }
    if (!line) continue;
    const anchored = line.includes("/");
    if (line.startsWith("/")) line = line.slice(1);
    try {
      rules.push({ neg, dirOnly, anchored, re: new RegExp("^" + globToRegexSource(line) + "$") });
    } catch {
    }
  }
  return rules;
}
function ignoredBy(layers, abs, isDir) {
  let verdict = false;
  for (const layer of layers) {
    const rel = path2.relative(layer.base, abs).split(path2.sep).join("/");
    if (!rel || rel.startsWith("..")) continue;
    const base = rel.slice(rel.lastIndexOf("/") + 1);
    for (const r of layer.rules) {
      if (r.dirOnly && !isDir) continue;
      if (r.re.test(r.anchored ? rel : base)) verdict = !r.neg;
    }
  }
  return verdict;
}
function readText(file) {
  try {
    const st = fs2.lstatSync(file);
    return st.isFile() && st.size < 1e6 ? fs2.readFileSync(file, "utf8") : null;
  } catch {
    return null;
  }
}
function gitTopOf(dir) {
  let d = dir;
  for (let i = 0; i < 64; i++) {
    try {
      fs2.lstatSync(path2.join(d, ".git"));
      return d;
    } catch {
    }
    const up = path2.dirname(d);
    if (up === d) return null;
    d = up;
  }
  return null;
}
function initialIgnoreLayers(root) {
  const top = gitTopOf(root);
  if (!top) return { layers: [], gitTop: null };
  const layers = [];
  const exclude = readText(path2.join(top, ".git", "info", "exclude"));
  if (exclude) layers.push({ base: top, rules: compileGitignore(exclude) });
  const chain = [];
  for (let d = root; ; d = path2.dirname(d)) {
    chain.unshift(d);
    if (d === top || path2.dirname(d) === d) break;
  }
  for (const d of chain) {
    const t = readText(path2.join(d, ".gitignore"));
    if (t) layers.push({ base: d, rules: compileGitignore(t) });
  }
  return { layers, gitTop: top };
}
function matchesExclude(rel, name, excl) {
  const low = rel.toLowerCase();
  return excl.some((e) => {
    const x = e.toLowerCase().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    if (!x) return false;
    if (/[*?]/.test(x)) {
      const re = new RegExp("^" + globToRegexSource(x) + "$", "i");
      return re.test(low) || re.test(name.toLowerCase());
    }
    return name.toLowerCase() === x || low === x || low.startsWith(x + "/");
  });
}
function scanDirectory(root, opts) {
  const exts = new Set(opts.extensions.map((e) => e.toLowerCase()));
  const excl = [...DEFAULT_EXCLUDES, ...opts.exclude ?? []];
  const enforce = opts.enforceCaps !== false;
  const skipped = { ignored: 0, secretLike: 0, tooLarge: 0, symlinks: 0, unreadable: 0, sourceTooLarge: 0 };
  const files = [];
  let bytes = 0;
  let visited = 0;
  let overCap;
  const otherTypes = {};
  const extractable = {};
  const switchedOff = {};
  let extractBytes = 0;
  const maxSourceBytes = resolveExtractConfig({ ...opts.extract ? { extract: opts.extract } : {} }).maxFileMB * 1024 * 1024;
  const empty = () => ({ files, bytes, skipped, otherTypes, extractable, extractBytes, switchedOff, gitWorkTree: false });
  const { layers: top, gitTop } = initialIgnoreLayers(root);
  try {
    if (fs2.lstatSync(root).isSymbolicLink()) {
      skipped.symlinks++;
      return empty();
    }
  } catch {
    skipped.unreadable++;
    return empty();
  }
  const walk = (dir, layers, depth) => {
    if (overCap) return;
    if (enforce && depth > MAX_WALK_DEPTH) {
      overCap = `directories nested deeper than ${MAX_WALK_DEPTH} levels`;
      return;
    }
    let entries;
    try {
      entries = fs2.readdirSync(dir, { withFileTypes: true });
    } catch {
      skipped.unreadable++;
      return;
    }
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    let here = layers;
    if (gitTop && dir !== root) {
      const t = readText(path2.join(dir, ".gitignore"));
      if (t) here = [...layers, { base: dir, rules: compileGitignore(t) }];
    }
    for (const e of entries) {
      if (overCap) return;
      if (enforce && ++visited > MAX_WALK_ENTRIES) {
        overCap = `more than ${MAX_WALK_ENTRIES.toLocaleString("en-US")} directory entries`;
        return;
      }
      const abs = path2.join(dir, e.name);
      const rel = path2.relative(root, abs).split(path2.sep).join("/");
      if (e.isSymbolicLink()) {
        skipped.symlinks++;
        continue;
      }
      if (e.isDirectory()) {
        if (e.name.startsWith(".") || matchesExclude(rel, e.name, excl) || gitTop && ignoredBy(here, abs, true)) {
          skipped.ignored++;
          continue;
        }
        walk(abs, here, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      if (matchesExclude(rel, e.name, excl) || gitTop && ignoredBy(here, abs, false)) {
        skipped.ignored++;
        continue;
      }
      if (isSecretLike(e.name)) {
        skipped.secretLike++;
        continue;
      }
      if (e.name.startsWith("~$")) continue;
      if (!exts.has(path2.extname(e.name).toLowerCase())) {
        if (!e.name.startsWith(".")) {
          const x = path2.extname(e.name).toLowerCase() || "(none)";
          otherTypes[x] = (otherTypes[x] ?? 0) + 1;
        }
        continue;
      }
      let st;
      try {
        st = fs2.lstatSync(abs);
      } catch {
        skipped.unreadable++;
        continue;
      }
      const ext = path2.extname(e.name).toLowerCase();
      if (isExtractExt(ext)) {
        if (opts.extract && formatSwitchedOff(ext, { extract: opts.extract })) {
          switchedOff[ext] = (switchedOff[ext] ?? 0) + 1;
          continue;
        }
        if (formatOfExt(ext) === null) {
          otherTypes[ext] = (otherTypes[ext] ?? 0) + 1;
          continue;
        }
        if (st.size > maxSourceBytes) {
          skipped.sourceTooLarge++;
          continue;
        }
        files.push(abs);
        extractBytes += st.size;
        extractable[ext] = (extractable[ext] ?? 0) + 1;
        if (enforce && files.length > MAX_CANDIDATE_FILES) {
          overCap = `more than ${MAX_CANDIDATE_FILES.toLocaleString("en-US")} files`;
          return;
        }
        continue;
      }
      if (st.size > MAX_FILE_BYTES) {
        skipped.tooLarge++;
        continue;
      }
      files.push(abs);
      bytes += st.size;
      if (enforce && files.length > MAX_CANDIDATE_FILES) {
        overCap = `more than ${MAX_CANDIDATE_FILES.toLocaleString("en-US")} files`;
        return;
      }
      if (enforce && bytes > MAX_CANDIDATE_BYTES) {
        overCap = `more than ${Math.round(MAX_CANDIDATE_BYTES / 1024 / 1024)} MB of text`;
        return;
      }
    }
  };
  walk(root, top, 0);
  return { files, bytes, skipped, otherTypes, extractable, extractBytes, switchedOff, ...overCap ? { overCap } : {}, gitWorkTree: gitTop !== null };
}

// src/store.ts
import fs3 from "node:fs";
import path3 from "node:path";
var LOC_RULE_VERSION = 2;
var INDEX_VERSION = 2;
var SKIP_DIRS = /* @__PURE__ */ new Set(["node_modules", ".git", ".hg", ".svn", "dist", ".cache"]);
function listFiles(corpus) {
  if (corpus.root) return scanDirectory(corpus.root, { extensions: corpus.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: corpus.exclude ?? [], enforceCaps: false, ...corpus.extract ? { extract: corpus.extract } : {} }).files;
  const exts = new Set((corpus.extensions ?? DEFAULT_EXTENSIONS).map((e) => e.toLowerCase()));
  const excl = (corpus.exclude ?? []).map((e) => e.toLowerCase());
  const out = [];
  const walk = (p) => {
    let st;
    try {
      st = fs3.statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(path3.basename(p))) return;
      let names = [];
      try {
        names = fs3.readdirSync(p).sort();
      } catch {
        return;
      }
      for (const n of names) walk(path3.join(p, n));
    } else if (st.isFile() && exts.has(path3.extname(p).toLowerCase()) && (isExtractExt(path3.extname(p)) ? st.size <= resolveExtractConfig(corpus).maxFileMB * 1024 * 1024 && !formatSwitchedOff(path3.extname(p), corpus) : st.size <= MAX_FILE_BYTES)) {
      const low = p.toLowerCase();
      if (!excl.some((e) => low.includes(path3.sep + e + path3.sep) || low.endsWith(path3.sep + e))) out.push(p);
    }
  };
  for (const root of corpus.paths) walk(root);
  return out;
}
function indexPath(storeDir, corpusId) {
  return path3.join(storeDir, corpusId.replace(/[^A-Za-z0-9_.-]/g, "_"), "index.json");
}
var perf = { indexReads: 0, indexWrites: 0, bm25Builds: 0 };
var memo = /* @__PURE__ */ new Map();
function forgetIndex(storeDir, corpusId) {
  memo.delete(indexPath(storeDir, corpusId));
}
function resetCaches() {
  memo.clear();
  perf.indexReads = 0;
  perf.indexWrites = 0;
  perf.bm25Builds = 0;
}
function readIndexFile(file) {
  try {
    const j = JSON.parse(fs3.readFileSync(file, "utf8"));
    return j && j.version === INDEX_VERSION && j.files && typeof j.files === "object" ? j : null;
  } catch {
    return null;
  }
}
function writeIndexFile(file, corpus, files) {
  fs3.mkdirSync(path3.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs3.writeFileSync(tmp, JSON.stringify({ version: INDEX_VERSION, corpus: corpus.id, builtAt: Date.now(), files, ...corpus.indexKey ? { key: corpus.indexKey } : {} }), { mode: 384 });
  fs3.renameSync(tmp, file);
}
function* buildSteps(corpus, storeDir) {
  const file = indexPath(storeDir, corpus.id);
  const key = file;
  const list = listFiles(corpus);
  const stats = /* @__PURE__ */ new Map();
  for (const f of list) {
    try {
      const st = corpus.root ? fs3.lstatSync(f) : fs3.statSync(f);
      if (corpus.root && !st.isFile()) continue;
      stats.set(f, st);
    } catch {
    }
  }
  const isX = (f) => isExtractExt(path3.extname(f));
  const extractTotal = [...stats.keys()].filter(isX).length;
  const sigBase = [...stats].map(([f, st]) => `${f}|${st.mtimeMs}|${st.size}`).join("\n") + "\n#" + JSON.stringify([corpus.paths, corpus.extensions, corpus.exclude, corpus.indexKey ?? null]);
  const ixSig = () => {
    if (!extractTotal) return "";
    try {
      return "|ix" + fs3.statSync(file).mtimeMs;
    } catch {
      return "|ix-";
    }
  };
  const sig = sigBase + ixSig();
  const hit = memo.get(key);
  if (hit && hit.sig === sig) return { ...hit.index, reused: hit.index.chunks.length ? stats.size - hit.index.pending : 0, reparsed: 0, removed: 0 };
  let prev = readIndexFile(file);
  if (prev) perf.indexReads++;
  if (prev && corpus.indexKey && prev.key !== corpus.indexKey) prev = null;
  const files = {};
  const stale = /* @__PURE__ */ new Set();
  let reused = 0;
  let reparsed = 0;
  for (const [f, st] of stats) {
    const old = prev?.files[f];
    const current = !!old && old.mtimeMs === st.mtimeMs && old.size === st.size;
    if (isX(f)) {
      if (current) {
        files[f] = old;
        reused++;
      } else if (old) {
        files[f] = old;
        stale.add(f);
      }
      continue;
    }
    if (current) {
      files[f] = old;
      reused++;
      continue;
    }
    let raw = "";
    try {
      raw = fs3.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: chunkText(f, raw, path3.extname(f).toLowerCase()) };
    reparsed++;
    yield;
  }
  const removed = prev ? Object.keys(prev.files).filter((f) => !(f in files)).length : 0;
  if (!prev || reparsed > 0 || removed > 0) {
    writeIndexFile(file, corpus, files);
    perf.indexWrites++;
  }
  const pending = [...stats.keys()].filter((f) => isX(f) && !(f in files && !stale.has(f))).length;
  const chunks = Object.entries(files).filter(([f]) => !stale.has(f)).flatMap(([, e]) => e.chunks);
  const index = { corpus, chunks, reused, reparsed, removed, extractTotal, pending };
  memo.set(key, { sig: sigBase + ixSig(), index });
  return index;
}
function buildIndex(corpus, storeDir) {
  const g = buildSteps(corpus, storeDir);
  for (; ; ) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
async function buildIndexAsync(corpus, storeDir, sliceMs = 20) {
  const g = buildSteps(corpus, storeDir);
  let t = Date.now();
  for (; ; ) {
    const r = g.next();
    if (r.done) return r.value;
    if (Date.now() - t >= sliceMs) {
      await new Promise((res) => setImmediate(res));
      t = Date.now();
    }
  }
}

// src/sgrep.ts
import { execFileSync } from "node:child_process";
import fs4 from "node:fs";
import os2 from "node:os";
import path4 from "node:path";
function sgrepBinary(env = process.env) {
  const home = env.CORTEX_HOME || env.HOME || os2.homedir();
  for (const c of [env.SGREP, path4.join(home, ".cortex", "bin", "sgrep"), path4.join(home, ".local", "bin", "sgrep"), "/usr/local/bin/sgrep"]) {
    try {
      if (c && fs4.statSync(c).isFile()) {
        fs4.accessSync(c, fs4.constants.X_OK);
        return c;
      }
    } catch {
    }
  }
  return null;
}
function parseRows(stdout) {
  let rows;
  try {
    rows = JSON.parse(stdout || "[]");
  } catch {
    return null;
  }
  return Array.isArray(rows) ? rows : null;
}
function toHits(rows, root) {
  return rows.filter((r) => r && typeof r.path === "string").map((r) => ({
    file: path4.isAbsolute(r.path) ? r.path : path4.join(root, r.path),
    start: Number(r.start) || 0,
    end: Number(r.end) || 0,
    score: Number(r.scores?.semantic ?? r.scores?.fused ?? 0)
  }));
}
var MAX_ROOTS = 50;
var health = /* @__PURE__ */ new Map();
function record(root, o) {
  health.delete(root);
  health.set(root, { ...o, at: (/* @__PURE__ */ new Date()).toISOString() });
  while (health.size > MAX_ROOTS) {
    const oldest = health.keys().next().value;
    if (oldest === void 0) break;
    health.delete(oldest);
  }
}
function semanticHealth() {
  return Object.fromEntries([...health].map(([k, v]) => [k, { ...v }]));
}
function resetSemanticHealth() {
  health.clear();
}
var DEFAULT_SGREP_TIMEOUT_MS = 8e3;
function sgrepTimeoutMs(env = process.env) {
  const n = Number(env["LIBRARIAN_SGREP_TIMEOUT_MS"]);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : DEFAULT_SGREP_TIMEOUT_MS;
}
function sgrepSearch(query, root, k, cacheDir, env = process.env) {
  const bin = sgrepBinary(env);
  if (!bin) {
    record(root, { state: "absent", ms: 0, hits: 0, binary: null });
    return [];
  }
  const t0 = Date.now();
  try {
    fs4.mkdirSync(cacheDir, { recursive: true });
    const out = execFileSync(bin, ["--json", "--explain", "--cache-dir", cacheDir, "-n", String(k), query, root], { timeout: sgrepTimeoutMs(env), maxBuffer: 8 * 1024 * 1024, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const rows = parseRows(out);
    if (!rows) {
      record(root, { state: "error", ms: Date.now() - t0, hits: 0, binary: bin });
      return [];
    }
    record(root, { state: "ok", ms: Date.now() - t0, hits: rows.length, binary: bin });
    return toHits(rows, root);
  } catch (e) {
    const x = e;
    const timedOut = x.code === "ETIMEDOUT" || x.killed === true && x.signal === "SIGTERM";
    record(root, { state: timedOut ? "timeout" : "error", ms: Date.now() - t0, hits: 0, binary: bin });
    return [];
  }
}

// src/retrieve.ts
import fs5 from "node:fs";
import path6 from "node:path";

// src/cite.ts
import path5 from "node:path";
var isPdf = (loc) => path5.extname(loc.src).toLowerCase() === ".pdf";
function formatCite(rel, loc) {
  if (loc.sheet !== void 0) return `${rel} \u203A ${loc.sheet}${loc.range ? "!" + loc.range : ""}`;
  if (isPdf(loc) && loc.page !== void 0) return `${rel}, p.${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? "-" + loc.pageEnd : ""}${loc.ocr ? " (OCR)" : ""}`;
  const trail = (loc.headingPath ?? []).filter(Boolean);
  return `${rel}${trail.length ? " \u203A " + trail.join(" \u203A ") : ""}${loc.page !== void 0 ? ` (p.${loc.page} approx.)` : ""}`;
}
function openAt(loc) {
  const name = path5.basename(loc.src);
  if (loc.sheet !== void 0) return { path: loc.src, sheet: loc.sheet, ...loc.range ? { range: loc.range } : {}, hint: `Open ${name}, go to sheet "${loc.sheet}"${loc.range ? ` and select ${loc.range} (Ctrl+G / Go To)` : ""}.` };
  if (isPdf(loc) && loc.page !== void 0) return { path: loc.src, page: loc.page, hint: `Open ${name} at page ${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? ` (the passage continues to page ${loc.pageEnd})` : ""}.` };
  const trail = (loc.headingPath ?? []).filter(Boolean);
  const last = trail[trail.length - 1];
  return { path: loc.src, ...loc.page !== void 0 ? { page: loc.page } : {}, hint: `Open ${name}${last ? ` and find the heading "${last}"` : ""}${loc.page !== void 0 ? ` (around page ${loc.page}; page numbers in Word documents are approximate)` : ""}.` };
}

// src/retrieve.ts
var headCache = /* @__PURE__ */ new Map();
function headerMatches(file, pattern) {
  const k = file + "|" + pattern;
  const got = headCache.get(k);
  if (got !== void 0) return got;
  let hit = false;
  try {
    const fd = fs5.openSync(file, "r");
    try {
      const buf = Buffer.alloc(1500);
      const n = fs5.readSync(fd, buf, 0, 1500, 0);
      hit = new RegExp(pattern).test(buf.toString("utf8", 0, n));
    } finally {
      fs5.closeSync(fd);
    }
  } catch {
    hit = false;
  }
  headCache.set(k, hit);
  return hit;
}
var bm25Cache = /* @__PURE__ */ new WeakMap();
function bm25For(chunks, corpus) {
  const k = `${corpus.minMass ?? ""}|${corpus.stem === true}`;
  const m = bm25Cache.get(chunks) ?? bm25Cache.set(chunks, /* @__PURE__ */ new Map()).get(chunks);
  const got = m.get(k);
  if (got) return got;
  const b = new Bm25(chunks, 1.2, 0.75, corpus.minMass, corpus.stem === true);
  m.set(k, b);
  perf.bm25Builds++;
  return b;
}
var RRF_K = 60;
function search(corpus, query, k, storeDir, env = process.env) {
  const idx = buildIndex(corpus, storeDir);
  if (!idx.chunks.length) return [];
  const LEX = Number(env["LIBRARIAN_LEX_DEPTH"] ?? 12), SEM = Number(env["LIBRARIAN_SEM_DEPTH"] ?? 8);
  const lex = bm25For(idx.chunks, corpus).search(stripAnswerInstruction(query), LEX);
  const score = /* @__PURE__ */ new Map();
  const LEXW = corpus.lexWeight ?? Number(env["LIBRARIAN_LEX_W"] ?? 2);
  const add = (c, rank, via, sem = 0, cover = 0) => {
    const e = score.get(c.id) ?? { chunk: c, s: 0, via: /* @__PURE__ */ new Set(), sem: 0, cover: 0 };
    e.sem = Math.max(e.sem, sem);
    e.cover = Math.max(e.cover, cover);
    e.s += (via === "bm25" ? LEXW : 1) / (RRF_K + rank);
    e.via.add(via);
    score.set(c.id, e);
  };
  lex.forEach((h, i) => add(h.chunk, i + 1, "bm25", 0, h.cover));
  if (corpus.semantic !== false) {
    const byFile = /* @__PURE__ */ new Map();
    for (const c of idx.chunks) (byFile.get(c.file) ?? byFile.set(c.file, []).get(c.file)).push(c);
    const floor = corpus.semanticMin ?? 0.3;
    const ASK = Math.max(SEM * 5, 40);
    const mirror = path6.join(path6.dirname(indexPath(storeDir, corpus.id)), "mirror");
    const semRoots = fs5.existsSync(mirror) ? [...corpus.paths, mirror] : corpus.paths;
    const semHits = semRoots.flatMap((root) => sgrepSearch(query, root, ASK, path6.join(storeDir, ".sgrep-cache"), env));
    rankSemantic(semHits, floor, SEM).forEach((h, i) => {
      const cs = byFile.get(h.file);
      if (!cs) return;
      const best = cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0];
      add(best, i + 1, "semantic", h.score);
    });
  }
  const wt = (c) => {
    let m = 1;
    const file = c.file;
    const base = path6.basename(c.loc?.src ?? file);
    for (const x of corpus.weights ?? []) {
      try {
        if (new RegExp(x.match).test(base)) {
          m = x.w;
          break;
        }
      } catch {
      }
    }
    if (corpus.demoteHeader) {
      try {
        if (headerMatches(file, corpus.demoteHeader.pattern)) m *= corpus.demoteHeader.w;
      } catch {
      }
    }
    return m;
  };
  const roots = corpus.paths;
  const semOnlyMin = corpus.semanticOnlyMin ?? Number(env["LIBRARIAN_SEM_ONLY_MIN"] ?? 0.5);
  return [...score.values()].filter((e) => e.via.has("bm25") || e.sem >= semOnlyMin).map((e) => ({ ...e, s: e.s * wt(e.chunk) })).sort((a, b) => b.s - a.s).slice(0, k).map((e, i) => ({
    n: i + 1,
    corpus: corpus.id,
    file: e.chunk.loc?.src ?? e.chunk.file,
    rel: relTo(roots, e.chunk.loc?.src ?? e.chunk.file),
    heading: e.chunk.heading,
    start: e.chunk.start,
    end: e.chunk.end,
    text: e.chunk.text,
    score: Math.round(e.s * 1e5) / 1e5,
    via: [...e.via],
    cover: e.cover,
    ...e.chunk.loc ? { loc: e.chunk.loc, cite: formatCite(relTo(roots, e.chunk.loc.src), e.chunk.loc), open: openAt(e.chunk.loc) } : {}
  }));
}
function rankSemantic(hits, floor, keep) {
  const seen = /* @__PURE__ */ new Set();
  return hits.filter((h) => h.score >= floor).sort((a, b) => b.score - a.score).filter((h) => {
    const k = `${h.file}:${h.start}:${h.end}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, keep);
}
var relTo = (roots, f) => {
  for (const r of roots) {
    const x = path6.relative(r, f);
    if (!x.startsWith("..")) return x;
  }
  return f;
};

// src/answer.ts
function isPrivateEndpoint(baseUrl) {
  let h;
  try {
    h = new URL(baseUrl ?? "").hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (h === "localhost" || h === "::1" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    return a === 127 || a === 10 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31 || a === 169 && b === 254;
  }
  return /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h);
}
var sources = (hits) => hits.map((h) => ({ n: h.n, rel: h.rel, heading: h.heading, start: h.start, end: h.end, ...h.loc ? { loc: h.loc } : {}, ...h.cite ? { cite: h.cite } : {}, ...h.open ? { open: h.open } : {} }));
function extractiveAnswer(query, hits, searched) {
  if (!hits.length) return { text: searched?.length ? `No passage in ${searched.join(", ")} matches that question. The search matches the question's own words and close meanings, so try other words; a passages-only search uses the same engine.` : "No passage in the library matches that question.", mode: "extractive", sources: [] };
  const q = new Set(tokenize(query));
  const lines = [];
  const top = hits[0].score;
  for (const h of hits.slice(0, 3).filter((x, i) => i === 0 || x.score >= top * 0.5)) {
    const sentences = h.text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).filter((s) => s.length > 20);
    const ranked = sentences.map((s, i) => ({ s, i, hit: tokenize(s).filter((t) => q.has(t)).length })).sort((a, b) => b.hit - a.hit || a.i - b.i);
    const take = ranked.filter((r) => r.hit > 0).slice(0, 2).sort((a, b) => a.i - b.i).map((r) => r.s);
    const body = (take.length ? take : sentences.slice(0, 1)).join(" ").slice(0, 420);
    if (body) lines.push(`${body} [${h.n}]`);
  }
  return { text: lines.join("\n\n"), mode: "extractive", sources: sources(hits) };
}
async function answer(query, hits, cfg, env = process.env, fetchFn = fetch, searched) {
  const base = extractiveAnswer(query, hits, searched);
  if (!hits.length || cfg?.provider !== "openai-compatible" || !cfg.baseUrl || !cfg.model) return base;
  const max = cfg.maxContextChars ?? 9e3;
  let used = 0;
  const ctx = [];
  for (const h of hits) {
    const block = `[${h.n}] ${h.cite ?? `${h.rel}${h.heading ? " \u203A " + h.heading : ""}`}
${h.text}`;
    if (used + block.length > max) break;
    ctx.push(block);
    used += block.length;
  }
  try {
    const key = cfg.apiKeyEnv ? env[cfg.apiKeyEnv] : void 0;
    const res = await fetchFn(cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(6e4),
      headers: { "content-type": "application/json", ...key ? { authorization: `Bearer ${key}` } : {} },
      body: JSON.stringify({ model: cfg.model, temperature: 0.1, messages: [
        { role: "system", content: "Answer the question using ONLY the numbered passages. Cite every claim as [n]. If the passages do not contain the answer, say so. Be brief." },
        { role: "user", content: `Passages:

${ctx.join("\n\n")}

Question: ${query}` }
      ] })
    });
    if (!res.ok) return { ...base, note: `answer model returned HTTP ${res.status}; showing the extracted passages` };
    const body = await res.json();
    const text = body.choices?.[0]?.message?.content?.trim();
    return text ? { text, mode: "model", sources: sources(hits) } : { ...base, note: "answer model returned no text; showing the extracted passages" };
  } catch (e) {
    return { ...base, note: `answer model unreachable (${String(e?.message ?? e).slice(0, 80)}); showing the extracted passages` };
  }
}

// src/library.ts
import fs6 from "node:fs";
import path7 from "node:path";
var canon = (p) => {
  try {
    return fs6.realpathSync(p);
  } catch {
    return path7.resolve(p);
  }
};
function isInside(outer, inner) {
  const rel = path7.relative(outer, inner);
  return rel === "" || !rel.startsWith("..") && !path7.isAbsolute(rel);
}
function resolveScope(cfg, cwd = process.cwd(), all = false) {
  const own = cfg.corpora.filter((c) => !c.builtin);
  if (all) return { corpora: cfg.corpora, reason: "all" };
  const here = canon(cwd);
  const rooted = own.filter((c) => c.root && !c.everywhere && isInside(canon(c.root), here)).sort((a, b) => canon(b.root).length - canon(a.root).length);
  const scoped = [...rooted, ...own.filter((c) => !c.root || c.everywhere)];
  return scoped.length ? { corpora: scoped, reason: "directory" } : { corpora: cfg.corpora.filter((c) => c.builtin), reason: "builtin" };
}
var entry = (c) => ({ id: c.id, title: c.title ?? c.id, ...c.root ? { root: c.root } : {}, ...c.builtin ? { builtin: true } : {}, ...c.everywhere ? { everywhere: true } : {} });
function planSearch(cfg, opts = {}) {
  if (opts.corpus) return { searched: cfg.corpora.filter((c) => c.id === opts.corpus).map(entry), notSearched: [], reason: "corpus" };
  const scope = resolveScope(cfg, opts.cwd ?? process.cwd(), opts.all === true);
  const ids = new Set(scope.corpora.map((c) => c.id));
  return { searched: scope.corpora.map(entry), notSearched: cfg.corpora.filter((c) => !ids.has(c.id)).map(entry), reason: scope.reason };
}
function describePlan(plan, how = "cli", better = null, pending = []) {
  const ids = plan.searched.map((c) => c.id);
  const lines = [ids.length ? `Searched: ${ids.join(", ")}.` : "Searched: nothing (no library covers this directory)."];
  if (plan.notSearched.length) {
    const names = plan.notSearched.map((c) => c.id + (c.builtin ? " (built-in)" : "")).join(", ");
    const userOnes = plan.notSearched.filter((c) => !c.builtin);
    const first = (userOnes[0] ?? plan.notSearched[0]).id;
    lines.push(how === "cli" ? `Not searched from here (out of scope): ${names}. Include them with --all, or name one with --corpus <id>${userOnes.length ? "; to search one from every directory: nexus-librarian scope <id> --everywhere" : ""}.` : `Not searched from here (out of scope): ${names}. Pass all: true to include every library, or corpus: "${first}" to name one${userOnes.length ? "; corpus_scope with everywhere: true makes one searchable from every directory (ask the user first)" : ""}.`);
  }
  for (const p of pending) lines.push(`${p.pending} of ${p.total} document files in ${p.corpus} are not extracted yet, so a search cannot find what is in them: ${how === "cli" ? `run \`nexus-librarian index ${p.corpus}\`` : `run corpus_refresh with id: "${p.corpus}" (or \`nexus-librarian index ${p.corpus}\` in a terminal)`}.`);
  if (better) lines.push(better.also ? how === "cli" ? `The built-in nexus-cortex docs also match this question (${better.rel}): ask them with --corpus ${better.corpus}.` : `The built-in nexus-cortex docs also match this question (${better.rel}): ask again with corpus: "${better.corpus}".` : how === "cli" ? `A better match for this question may be in ${better.corpus} (${better.rel}): ask it with --corpus ${better.corpus}.` : `A better match for this question may be in ${better.corpus} (${better.rel}): ask again with corpus: "${better.corpus}".`);
  return lines;
}
function planJson(plan) {
  return { searched: plan.searched.map((c) => c.id), notSearched: plan.notSearched.map((c) => ({ id: c.id, ...c.root ? { root: c.root } : {}, ...c.builtin ? { builtin: true } : {} })) };
}
var WEAK_COVER = 0.9;
var BETTER_MARGIN = 0.15;
var BETTER_MIN_COVER = 0.6;
var ALSO_MIN_COVER = 0.9;
function betterElsewhere(cfg, store, env, query, hits, plan) {
  if (plan.reason === "corpus") return null;
  const top = hits.reduce((m, h) => Math.max(m, h.cover), 0);
  const weak = top < WEAK_COVER;
  const searched = new Set(plan.searched.map((c) => c.id));
  let best = null;
  let also = null;
  for (const c of cfg.corpora) {
    if (searched.has(c.id)) continue;
    if (!weak && !c.builtin) continue;
    let h;
    try {
      h = search({ ...c, semantic: false }, query, 3, store, env)[0];
    } catch {
      continue;
    }
    if (!h) continue;
    if (weak && h.cover >= BETTER_MIN_COVER && h.cover >= top + BETTER_MARGIN && (!best || h.cover > best.cover)) best = { corpus: c.id, title: c.title ?? c.id, rel: h.rel, cover: h.cover };
    else if (c.builtin && hits.length && h.cover >= ALSO_MIN_COVER) also = { corpus: c.id, title: c.title ?? c.id, rel: h.rel, cover: h.cover, also: true };
  }
  return best ?? also;
}
function openLibrary(cfg = loadConfig(), env = process.env) {
  const store = storeRoot(cfg, env);
  const pick = (opts = {}) => opts.corpus ? cfg.corpora.filter((c) => c.id === opts.corpus) : resolveScope(cfg, opts.cwd ?? process.cwd(), opts.all === true).corpora;
  const search2 = (query, opts = {}) => {
    const k = Math.max(1, Math.min(opts.k ?? 6, 20));
    const merged = [];
    for (const c of pick(opts)) merged.push(...search(opts.lexical ? { ...c, semantic: false } : c, query, opts.perFile ? k * 4 : k, store, env));
    const sorted = merged.sort((a, b) => b.score - a.score);
    const kept = opts.perFile ? sorted.filter((h, i) => sorted.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile) : sorted;
    return kept.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
  };
  return {
    cfg,
    list: (o = {}) => {
      const anyRoot = cfg.corpora.some((c) => c.root);
      const scoped = anyRoot ? new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id)) : null;
      return cfg.corpora.map((c) => ({ id: c.id, title: (c.title ?? c.id) + (c.builtin ? " (built-in)" : ""), paths: c.paths, ...c.builtin ? { builtin: true } : {}, ...scoped ? { ...c.root ? { root: c.root } : {}, inScope: scoped.has(c.id), everywhere: c.everywhere === true } : {} }));
    },
    search: search2,
    plan: (opts = {}) => planSearch(cfg, opts),
    better: (query, hits, plan) => betterElsewhere(cfg, store, env, query, hits, plan),
    pending: (plan) => plan.searched.flatMap((p) => {
      const c = cfg.corpora.find((x) => x.id === p.id);
      if (!c) return [];
      const idx = buildIndex(c, store);
      return idx.pending > 0 ? [{ corpus: c.id, pending: idx.pending, total: idx.extractTotal }] : [];
    }),
    ask: async (query, opts) => {
      const hits = search2(query, opts);
      const plan = planSearch(cfg, opts ?? {});
      const better = betterElsewhere(cfg, store, env, query, hits, plan);
      const sens = plan.searched.some((p) => cfg.corpora.find((c) => c.id === p.id)?.sensitive === true);
      const blocked = sens && cfg.answer?.provider === "openai-compatible" && !isPrivateEndpoint(cfg.answer.baseUrl);
      const answer2 = await answer(query, hits, blocked ? { ...cfg.answer, provider: "extractive" } : cfg.answer, env, fetch, plan.searched.map((c) => c.id));
      return { hits, plan, better, answer: blocked ? { ...answer2, note: "a library searched here is marked sensitive and the answer model is not on this machine or a private network, so no passage was sent to it; showing the extracted passages" } : answer2 };
    }
  };
}
function formatAnswer(a) {
  const src = a.sources.map((s) => s.cite ? `[${s.n}] ${s.cite}` : `[${s.n}] ${s.rel}${s.heading ? " \u203A " + s.heading : ""}:${s.start}-${s.end}`).join("\n");
  return `${a.text}${a.note ? `

(${a.note})` : ""}${src ? `

Sources
${src}` : ""}`;
}

export {
  isExtractExt,
  resolveExtractConfig,
  configFiles,
  BUILTIN_CORPUS_ID,
  packageDir,
  builtinCorpusDir,
  builtinCorpus,
  loadConfig,
  storeRoot,
  chunkText,
  tokenize,
  Bm25,
  MAX_FILE_BYTES,
  MAX_CANDIDATE_FILES,
  MAX_CANDIDATE_BYTES,
  DEFAULT_EXCLUDES,
  LEGACY_SETUP_EXTENSIONS,
  SETUP_DEFAULT_EXTENSIONS,
  isSecretLike,
  compileGitignore,
  scanDirectory,
  LOC_RULE_VERSION,
  listFiles,
  indexPath,
  forgetIndex,
  resetCaches,
  readIndexFile,
  writeIndexFile,
  buildIndex,
  buildIndexAsync,
  openAt,
  sgrepBinary,
  semanticHealth,
  resetSemanticHealth,
  DEFAULT_SGREP_TIMEOUT_MS,
  sgrepTimeoutMs,
  sgrepSearch,
  search,
  extractiveAnswer,
  answer,
  isInside,
  resolveScope,
  planSearch,
  describePlan,
  planJson,
  openLibrary,
  formatAnswer
};
//# sourceMappingURL=chunk-VLF3M4W6.js.map
